package httpadapter

import (
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

const (
	CookieDeveloperSession = "cl_dev_session"
	DeveloperAPIKeyLimit   = 60
)

type apiKeyWindow struct {
	count   int
	resetAt time.Time
}

type apiKeyQuotaLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]apiKeyWindow
}

func newAPIKeyQuotaLimiter(limit int, window time.Duration) *apiKeyQuotaLimiter {
	return &apiKeyQuotaLimiter{
		limit:   limit,
		window:  window,
		entries: make(map[string]apiKeyWindow),
	}
}

func (l *apiKeyQuotaLimiter) Consume(keyID string, now time.Time) (allowed bool, remaining int, retryAfterSec int, resetAt time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.entries) >= maxRateLimiterBuckets {
		for k, v := range l.entries {
			if !now.Before(v.resetAt) {
				delete(l.entries, k)
			}
		}
		for k := range l.entries {
			if len(l.entries) < maxRateLimiterBuckets {
				break
			}
			delete(l.entries, k)
		}
	}

	cur, ok := l.entries[keyID]
	if !ok || !now.Before(cur.resetAt) {
		cur = apiKeyWindow{
			count:   0,
			resetAt: now.Add(l.window),
		}
	}
	if cur.count >= l.limit {
		waitSec := int(math.Ceil(cur.resetAt.Sub(now).Seconds()))
		if waitSec < 1 {
			waitSec = 1
		}
		return false, 0, waitSec, cur.resetAt
	}
	cur.count++
	l.entries[keyID] = cur
	rem := l.limit - cur.count
	if rem < 0 {
		rem = 0
	}
	return true, rem, 0, cur.resetAt
}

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

func (c *developerController) handleListKeys(w http.ResponseWriter, r *http.Request) {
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
		"keys":            keys,
		"maxActiveKeys":   domain.MaxActiveDeveloperKeys,
		"rateLimitPerMin": DeveloperAPIKeyLimit,
	})
}

func (c *developerController) handleCreateKey(w http.ResponseWriter, r *http.Request) {
	acct, ok := c.requireSession(w, r)
	if !ok {
		return
	}
	if acct.SuspendedAt != nil {
		writeJSONError(w, http.StatusForbidden, "tu cuenta fue suspendida por reincidencia de abuso en la API")
		return
	}
	if c.rejectIfAbuseBanned(w, r, c.extractRequestFingerprint(r, "", "", "", "", "")) {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := decodeStrictDevJSON(r, &req, 4<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid api key payload")
		return
	}
	created, err := c.h.service.CreateDeveloperAPIKey(r.Context(), acct.ID, req.Name)
	if err != nil {
		c.writeDomainError(w, err)
		return
	}
	writeJSONPayload(w, http.StatusCreated, created)
}

func (c *developerController) handleRevokeKey(w http.ResponseWriter, r *http.Request) {
	acct, ok := c.requireSession(w, r)
	if !ok {
		return
	}
	keyID := strings.TrimSpace(r.PathValue("id"))
	if err := c.h.service.RevokeDeveloperAPIKey(r.Context(), acct.ID, keyID); err != nil {
		c.writeDomainError(w, err)
		return
	}
	writeJSONPayload(w, http.StatusOK, map[string]any{
		"revoked": true,
		"id":      keyID,
	})
}

func (c *developerController) handleVerifyKey(w http.ResponseWriter, r *http.Request) {
	if c.h.internalToken != "" || c.h.profile == domain.ProfileProduction {
		if !c.h.hasValidInternalToken(r) {
			c.h.logger.Warn("unauthorized internal key verification attempt")
			writeJSONError(w, http.StatusForbidden, "forbidden internal endpoint")
			return
		}
	}
	var req struct {
		APIKey            string `json:"apiKey"`
		ClientIP          string `json:"clientIp"`
		UserAgent         string `json:"userAgent"`
		AcceptLanguage    string `json:"acceptLanguage"`
		DeviceFingerprint string `json:"deviceFingerprint"`
		ClientHash        string `json:"clientHash"`
	}
	if err := decodeStrictDevJSON(r, &req, 8<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid api key verify payload")
		return
	}
	now := c.h.clock.Now().UTC()
	trustedIP := ""
	if c.h.internalToken == "" || c.h.hasValidInternalToken(r) {
		trustedIP = req.ClientIP
	}
	fp := c.extractRequestFingerprint(r, trustedIP, req.UserAgent, req.AcceptLanguage, req.DeviceFingerprint, req.ClientHash)
	if c.rejectIfAbuseBanned(w, r, fp) {
		return
	}
	key, err := c.h.service.VerifyDeveloperAPIKey(r.Context(), req.APIKey)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidAPIKey) {
			c.handleInvalidKeyAbuse(w, r, fp, now)
			return
		}
		c.writeDomainError(w, err)
		return
	}
	if cooldownActive, waitSec := c.h.service.IsDeveloperCooldownActive(r.Context(), key.DeveloperID); cooldownActive {
		c.writeRetryLater(w, "acceso en pausa temporal tras primer aviso por actividad anómala", waitSec, 1)
		return
	}
	if signal, reason, triggered := c.abuse.ObserveKeyRequest(key.ID, fp.IPHash, fp.UALangHash, now); triggered {
		c.applyAccountAbuseStrike(w, r, key, signal, reason, fp)
		return
	}
	allowed, remaining, retryAfter, resetAt := c.apiKeyRL.Consume(key.ID, now)
	if !allowed {
		if signal, reason, triggered := c.abuse.ObserveKey429(key.ID, resetAt.Unix(), now); triggered {
			c.applyAccountAbuseStrike(w, r, key, signal, reason, fp)
			return
		}
		c.writeRetryLater(w, "api key rate limit exceeded", retryAfter, 0)
		return
	}
	writeJSONPayload(w, http.StatusOK, domain.APIKeyVerification{
		DeveloperID: key.DeveloperID,
		KeyID:       key.ID,
		KeyPrefix:   key.KeyPrefix,
		RateLimit:   DeveloperAPIKeyLimit,
		Remaining:   remaining,
	})
}

func (c *developerController) extractRequestFingerprint(
	r *http.Request,
	bodyIP string,
	bodyUA string,
	bodyLang string,
	bodyDeviceFP string,
	bodyClientHash string,
) domain.AbuseFingerprint {
	ip := strings.TrimSpace(bodyIP)
	if ip == "" {
		ip = ClientIPKey(r)
	}
	ua := strings.TrimSpace(bodyUA)
	if ua == "" {
		ua = r.Header.Get("User-Agent")
	}
	lang := strings.TrimSpace(bodyLang)
	if lang == "" {
		lang = r.Header.Get("Accept-Language")
	}
	deviceFP := strings.TrimSpace(bodyDeviceFP)
	if deviceFP == "" {
		deviceFP = r.Header.Get("X-Device-Fingerprint")
	}
	clientHash := strings.TrimSpace(bodyClientHash)
	if clientHash == "" {
		clientHash = r.Header.Get("X-Client-Hash")
	}
	return c.h.service.ComputeAbuseFingerprint(ip, ua, lang, deviceFP, clientHash)
}

func (c *developerController) rejectIfAbuseBanned(w http.ResponseWriter, r *http.Request, fp domain.AbuseFingerprint) bool {
	ban, err := c.h.service.CheckAbuseBan(r.Context(), fp)
	if err != nil || ban == nil {
		return false
	}
	writeJSONPayload(w, http.StatusForbidden, map[string]any{
		"error":       "acceso bloqueado por actividad abusiva detectada",
		"code":        "abuse_banned",
		"banId":       ban.ID,
		"reason":      ban.Reason,
		"ipExpiresAt": ban.IPExpiresAt,
	})
	return true
}

func (c *developerController) handleInvalidKeyAbuse(
	w http.ResponseWriter,
	r *http.Request,
	fp domain.AbuseFingerprint,
	now time.Time,
) {
	strikeLevel, signal, reason := c.abuse.ObserveInvalidKeyAttempt(fp.IPHash, now)
	if strikeLevel == 0 {
		writeJSONError(w, http.StatusUnauthorized, domain.ErrInvalidAPIKey.Error())
		return
	}
	if strikeLevel == 1 {
		_, _ = c.h.service.RecordAnonymousAbuseAction(r.Context(), signal, "ip_brute_cooldown", reason, fp, false)
		c.writeRetryLater(w, reason, 300, 1)
		return
	}
	ban, _ := c.h.service.RecordAnonymousAbuseAction(r.Context(), signal, "ip_brute_ban", reason, fp, true)
	payload := map[string]any{
		"error":  "origen bloqueado temporalmente por enumeración reiterada de API keys",
		"code":   "abuse_banned",
		"reason": reason,
	}
	if ban != nil {
		payload["banId"] = ban.ID
		payload["ipExpiresAt"] = ban.IPExpiresAt
	}
	writeJSONPayload(w, http.StatusForbidden, payload)
}

func (c *developerController) applyAccountAbuseStrike(
	w http.ResponseWriter,
	r *http.Request,
	key *domain.DeveloperAPIKey,
	signal string,
	reason string,
	fp domain.AbuseFingerprint,
) {
	strikeLevel, ban, err := c.h.service.RecordDeveloperAbuseStrike(r.Context(), key.DeveloperID, key.ID, signal, reason, fp)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "unable to record abuse strike")
		return
	}
	if strikeLevel >= 2 {
		payload := map[string]any{
			"error":       "cuenta suspendida e IPs bloqueadas por reincidencia de abuso",
			"code":        "account_suspended",
			"strikeCount": 2,
			"reason":      reason,
		}
		if ban != nil {
			payload["banId"] = ban.ID
			payload["ipExpiresAt"] = ban.IPExpiresAt
		}
		writeJSONPayload(w, http.StatusForbidden, payload)
		return
	}
	c.writeRetryLater(w, "Strike 1 aplicado: "+reason+". La próxima reincidencia suspenderá tu cuenta", 300, 1)
}

func (c *developerController) writeRetryLater(w http.ResponseWriter, msg string, retryAfter int, strikeCount int) {
	w.Header().Set("Retry-After", itoaInt(retryAfter))
	payload := map[string]any{
		"error":             msg,
		"limit":             DeveloperAPIKeyLimit,
		"remaining":         0,
		"retryAfterSeconds": retryAfter,
	}
	if strikeCount > 0 {
		payload["strikeCount"] = strikeCount
		payload["code"] = "abuse_strike_cooldown"
	}
	writeJSONPayload(w, http.StatusTooManyRequests, payload)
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
