package httpadapter

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

const (
	CookieDeveloperSession = "cl_dev_session"
	DeveloperAPIKeyLimit   = 60
)

type developerController struct {
	h         *Handler
	devAuthRL *RateLimiter
	regRL     *RateLimiter
	apiKeyRL  *apiKeyQuotaLimiter
	abuse     *abuseDetector
}

func newDeveloperController(h *Handler) *developerController {
	return &developerController{
		h:         h,
		devAuthRL: NewRateLimiter(20, time.Minute),
		regRL:     NewRateLimiter(10, 15*time.Minute),
		apiKeyRL:  newAPIKeyQuotaLimiter(DeveloperAPIKeyLimit, time.Minute),
		abuse:     newAbuseDetector(),
	}
}

type devAccountDTO struct {
	ID               string     `json:"id"`
	Email            string     `json:"email"`
	DisplayName      string     `json:"displayName"`
	Organization     string     `json:"organization"`
	IntendedUse      string     `json:"intendedUse"`
	AcceptedTermsAt  time.Time  `json:"acceptedTermsAt"`
	StrikeCount      int        `json:"strikeCount"`
	LastStrikeReason string     `json:"lastStrikeReason,omitempty"`
	LastStrikeAt     *time.Time `json:"lastStrikeAt,omitempty"`
	CooldownUntil    *time.Time `json:"cooldownUntil,omitempty"`
	SuspendedAt      *time.Time `json:"suspendedAt,omitempty"`
	SuspensionReason string     `json:"suspensionReason,omitempty"`
	CreatedAt        time.Time  `json:"createdAt"`
}

func toDevAccountDTO(a domain.DeveloperAccount) devAccountDTO {
	return devAccountDTO{
		ID:               a.ID,
		Email:            a.Email,
		DisplayName:      a.DisplayName,
		Organization:     a.Organization,
		IntendedUse:      a.IntendedUse,
		AcceptedTermsAt:  a.AcceptedTermsAt,
		StrikeCount:      a.StrikeCount,
		LastStrikeReason: a.LastStrikeReason,
		LastStrikeAt:     a.LastStrikeAt,
		CooldownUntil:    a.CooldownUntil,
		SuspendedAt:      a.SuspendedAt,
		SuspensionReason: a.SuspensionReason,
		CreatedAt:        a.CreatedAt,
	}
}

func (c *developerController) register(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/developer/challenge", c.handleChallenge)
	mux.HandleFunc("POST /v1/developer/register", c.handleRegister)
	mux.HandleFunc("POST /v1/developer/auth/login", c.handleLogin)
	mux.HandleFunc("POST /v1/developer/auth/logout", c.handleLogout)
	mux.HandleFunc("GET /v1/developer/me", c.handleMe)
	mux.HandleFunc("GET /v1/developer/keys", c.handleListKeys)
	mux.HandleFunc("POST /v1/developer/keys", c.handleCreateKey)
	mux.HandleFunc("DELETE /v1/developer/keys/{id}", c.handleRevokeKey)
	mux.HandleFunc("POST /v1/developer/keys/verify", c.handleVerifyKey)
}

func (c *developerController) handleChallenge(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	if !c.devAuthRL.Allow(ClientIPKey(r), now) {
		writeJSONError(w, http.StatusTooManyRequests, "too many challenge requests")
		return
	}
	token, salt, diff, exp, err := c.h.pow.Issue(now)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "could not generate anti-bot challenge")
		return
	}
	turnstileRequired := c.h.profile == domain.ProfileProduction || (c.h.turnstile != nil && c.h.turnstile.Enabled())
	writeJSONPayload(w, http.StatusOK, map[string]any{
		"token":             token,
		"salt":              salt,
		"difficulty":        diff,
		"expiresAt":         exp,
		"turnstileRequired": turnstileRequired,
	})
}

func (c *developerController) handleRegister(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	if !c.regRL.Allow(ClientIPKey(r), now) {
		writeJSONError(w, http.StatusTooManyRequests, "demasiados intentos de registro desde tu conexión; esperá unos minutos")
		return
	}
	var req struct {
		Email           string `json:"email"`
		DisplayName     string `json:"displayName"`
		Organization    string `json:"organization"`
		IntendedUse     string `json:"intendedUse"`
		AcceptedTerms   bool   `json:"acceptedTerms"`
		Password        string `json:"password"`
		ConfirmPassword string `json:"confirmPassword"`
		ChallengeToken  string `json:"challengeToken"`
		ChallengeNonce  string `json:"challengeNonce"`
		TurnstileToken  string `json:"turnstileToken"`
		Website         string `json:"website"`
	}
	if err := decodeStrictDevJSON(r, &req, 8<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid registration payload")
		return
	}
	if strings.TrimSpace(req.Website) != "" {
		writeJSONError(w, http.StatusBadRequest, "invalid registration request")
		return
	}
	fp := c.extractRequestFingerprint(r, "", "", "", "", "")
	if c.rejectIfAbuseBanned(w, r, fp) {
		return
	}
	if req.Password != req.ConfirmPassword {
		writeJSONError(w, http.StatusBadRequest, "las contraseñas no coinciden")
		return
	}
	if !req.AcceptedTerms {
		writeJSONError(w, http.StatusBadRequest, "debés aceptar los términos de uso y el límite de 60 req/min")
		return
	}
	if !c.h.pow.VerifyAndConsume(req.ChallengeToken, req.ChallengeNonce, now) {
		c.h.logger.Warn("developer register pow rejected")
		writeJSONError(w, http.StatusBadRequest, "verificación anti-bot inválida o expirada; recargá e intentá nuevamente")
		return
	}
	if c.h.profile == domain.ProfileProduction && (c.h.turnstile == nil || !c.h.turnstile.Enabled()) {
		writeJSONError(w, http.StatusServiceUnavailable, "verificación Cloudflare Turnstile no configurada")
		return
	}
	if c.h.turnstile != nil && c.h.turnstile.Enabled() {
		if err := c.h.turnstile.Verify(r.Context(), req.TurnstileToken, ClientIPKey(r)); err != nil {
			c.h.logger.Warn("developer register turnstile rejected")
			writeJSONError(w, http.StatusBadRequest, "verificación Cloudflare Turnstile inválida o expirada; completá el captcha e intentá nuevamente")
			return
		}
	}
	res, err := c.h.service.RegisterDeveloper(
		r.Context(),
		req.Email,
		req.DisplayName,
		req.Organization,
		req.IntendedUse,
		req.AcceptedTerms,
		req.Password,
	)
	if err != nil {
		c.writeDomainError(w, err)
		return
	}
	http.SetCookie(w, c.buildDevCookie(res.Token, 8*time.Hour))
	writeJSONPayload(w, http.StatusCreated, map[string]any{
		"developer": toDevAccountDTO(res.Account),
	})
}

func (c *developerController) handleLogin(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	if !c.devAuthRL.Allow(ClientIPKey(r), now) {
		writeJSONError(w, http.StatusTooManyRequests, "too many login attempts")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeStrictDevJSON(r, &req, 8<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid login payload")
		return
	}
	acctKey := strings.ToLower(strings.TrimSpace(req.Email))
	if acctKey != "" && !c.devAuthRL.Allow("dev-acct:"+acctKey, now) {
		c.h.logger.Warn("developer login account rate limited")
		writeJSONError(w, http.StatusTooManyRequests, "too many login attempts")
		return
	}
	res, err := c.h.service.AuthenticateDeveloper(r.Context(), req.Email, req.Password)
	if err != nil {
		c.h.logger.Warn("developer login rejected")
		c.writeDomainError(w, err)
		return
	}
	http.SetCookie(w, c.buildDevCookie(res.Token, 8*time.Hour))
	writeJSONPayload(w, http.StatusOK, map[string]any{
		"developer": toDevAccountDTO(res.Account),
	})
}

func (c *developerController) handleLogout(w http.ResponseWriter, _ *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     CookieDeveloperSession,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   c.h.profile == domain.ProfileProduction,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
	})
	writeJSONPayload(w, http.StatusOK, map[string]any{"ok": true})
}

func (c *developerController) handleMe(w http.ResponseWriter, r *http.Request) {
	acct, ok := c.requireSession(w, r)
	if !ok {
		return
	}
	keys, err := c.h.service.ListDeveloperAPIKeys(r.Context(), acct.ID)
	if err != nil {
		c.writeDomainError(w, err)
		return
	}
	writeJSONPayload(w, http.StatusOK, map[string]any{
		"developer":     toDevAccountDTO(*acct),
		"keys":          keys,
		"maxActiveKeys": domain.MaxActiveDeveloperKeys,
		"rateLimitPerMin": DeveloperAPIKeyLimit,
	})
}

func (c *developerController) requireSession(w http.ResponseWriter, r *http.Request) (*domain.DeveloperAccount, bool) {
	token := extractDevToken(r)
	if token == "" {
		writeJSONError(w, http.StatusUnauthorized, "authentication required")
		return nil, false
	}
	acct, err := c.h.service.ValidateDeveloperSession(r.Context(), token)
	if err != nil {
		c.writeDomainError(w, err)
		return nil, false
	}
	return acct, true
}

func (c *developerController) buildDevCookie(value string, maxAge time.Duration) *http.Cookie {
	return &http.Cookie{
		Name:     CookieDeveloperSession,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		Secure:   c.h.profile == domain.ProfileProduction,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int(maxAge.Seconds()),
	}
}

func (c *developerController) writeDomainError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, domain.ErrDisposableEmail):
		writeJSONError(w, http.StatusBadRequest, "no se admiten correos temporales o descartables; usá una dirección permanente")
	case errors.Is(err, domain.ErrInvalidDevInput):
		writeJSONError(w, http.StatusBadRequest, "datos inválidos: revisá email válido, nombre de 2 a 80 caracteres, organización de 2 a 100, motivo de uso de 15 a 240, aceptación de términos y contraseña fuerte de al menos 12 caracteres")
	case errors.Is(err, domain.ErrEmailAlreadyExists):
		writeJSONError(w, http.StatusConflict, "developer email already registered")
	case errors.Is(err, domain.ErrKeyLimitReached):
		writeJSONError(w, http.StatusConflict, "maximum of 1 active api key reached; revoke your existing key first")
	case errors.Is(err, domain.ErrAPIKeyNotFound):
		writeJSONError(w, http.StatusNotFound, "api key not found")
	case errors.Is(err, domain.ErrInvalidCredentials), errors.Is(err, domain.ErrInvalidAPIKey):
		writeJSONError(w, http.StatusUnauthorized, err.Error())
	case errors.Is(err, domain.ErrForbiddenScope):
		writeJSONError(w, http.StatusForbidden, "forbidden token scope")
	case errors.Is(err, domain.ErrAccountSuspended), errors.Is(err, domain.ErrAbuseBanned):
		writeJSONError(w, http.StatusForbidden, err.Error())
	case errors.Is(err, application.ErrDeveloperPortalDisabled):
		writeJSONError(w, http.StatusServiceUnavailable, "developer portal unavailable")
	default:
		writeJSONError(w, http.StatusInternalServerError, "internal server error")
	}
}

func extractDevToken(r *http.Request) string {
	cookie, err := r.Cookie(CookieDeveloperSession)
	if err == nil && strings.TrimSpace(cookie.Value) != "" {
		return strings.TrimSpace(cookie.Value)
	}
	adminCookie, errAdmin := r.Cookie(CookieAdminSession)
	if errAdmin == nil && strings.TrimSpace(adminCookie.Value) != "" {
		return strings.TrimSpace(adminCookie.Value)
	}
	return ""
}

func decodeStrictDevJSON(r *http.Request, dst any, maxBytes int64) error {
	r.Body = http.MaxBytesReader(nil, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("unexpected trailing json content")
	}
	return nil
}

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	writeJSONPayload(w, status, map[string]string{"error": msg})
}

func writeJSONPayload(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func itoaInt(n int) string {
	if n <= 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}
