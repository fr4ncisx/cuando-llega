package httpadapter

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

const (
	CookiePreAuth      = "cl_preauth"
	CookieAdminSession = "cl_admin_session"
)

type DBPinger interface {
	Ping(ctx context.Context) error
}

type Handler struct {
	service       *application.Service
	dbPinger      DBPinger
	clock         domain.Clock
	profile       domain.RuntimeProfile
	telemetryRL   *RateLimiter
	authRL        *RateLimiter
	pow           *powGate
	turnstile     TurnstileVerifier
	internalToken string
	logger        *slog.Logger
}

func NewHandler(
	service *application.Service,
	dbPinger DBPinger,
	clock domain.Clock,
	profile domain.RuntimeProfile,
	logger *slog.Logger,
) *Handler {
	return &Handler{
		service:     service,
		dbPinger:    dbPinger,
		clock:       clock,
		profile:     profile,
		telemetryRL: NewRateLimiter(120, time.Minute),
		authRL:      NewRateLimiter(10, time.Minute),
		pow:         newPowGate(),
		logger:      logger,
	}
}

func (h *Handler) WithTurnstile(v TurnstileVerifier) *Handler {
	h.turnstile = v
	return h
}

func (h *Handler) WithInternalToken(token string) *Handler {
	h.internalToken = strings.TrimSpace(token)
	return h
}

func (h *Handler) hasValidInternalToken(r *http.Request) bool {
	if h.internalToken == "" {
		return false
	}
	provided := strings.TrimSpace(r.Header.Get("X-Internal-Service-Token"))
	return subtle.ConstantTimeCompare([]byte(provided), []byte(h.internalToken)) == 1
}

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/telemetry", h.handleRecordTelemetry)
	mux.HandleFunc("POST /v1/admin/auth/login", h.handleAdminLogin)
	mux.HandleFunc("POST /v1/admin/auth/verify-otp", h.handleVerifyOTP)
	mux.HandleFunc("POST /v1/admin/auth/logout", h.handleLogout)
	mux.HandleFunc("GET /v1/admin/telemetry/peaks", h.handleGetPeaks)
	mux.HandleFunc("GET /v1/admin/abuse/overview", h.handleGetAdminAbuseOverview)
	mux.HandleFunc("POST /v1/admin/abuse/accounts/{id}/unsuspend", h.handleUnsuspendDeveloper)
	mux.HandleFunc("DELETE /v1/admin/abuse/bans/{id}", h.handleRevokeAbuseBan)
	mux.HandleFunc("GET /v1/health", h.handleHealth)
	newDeveloperController(h).register(mux)
	newClientController(h).register(mux)
	return h.withSecurityAndRecovery(mux)
}

func (h *Handler) withSecurityAndRecovery(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		w.Header().Set("Cache-Control", "no-store")
		defer func() {
			if rec := recover(); rec != nil {
				h.logger.Error("panic recovered", "path", r.URL.Path)
				writeError(w, http.StatusInternalServerError, "internal_error", "unexpected server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) handleRecordTelemetry(w http.ResponseWriter, r *http.Request) {
	if !h.telemetryRL.Allow("tel:"+ClientIPKey(r), h.clock.Now()) {
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many telemetry requests")
		return
	}

	var ev domain.UsageEvent
	if !decodeStrictJSON(w, r, 4*1024, &ev) {
		return
	}

	err := h.service.RecordUsageEvent(ev)
	if errors.Is(err, application.ErrTelemetryBufferFull) {
		writeError(w, http.StatusTooManyRequests, "buffer_saturated", "telemetry queue full, retry later")
		return
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_telemetry", "invalid usage event field")
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (h *Handler) handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	if !h.authRL.Allow("auth:"+ClientIPKey(r), h.clock.Now()) {
		h.logger.Warn("admin login rate limited")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many authentication attempts")
		return
	}

	var req loginRequest
	if !decodeStrictJSON(w, r, 4*1024, &req) {
		return
	}
	acctKey := strings.ToLower(strings.TrimSpace(req.Username))
	if acctKey != "" && !h.authRL.Allow("auth-acct:"+acctKey, h.clock.Now()) {
		h.logger.Warn("admin login account rate limited")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many authentication attempts")
		return
	}

	preAuthToken, ttl, err := h.service.AuthenticateAdmin(r.Context(), req.Username, req.Password)
	if err != nil {
		h.logger.Warn("admin login rejected")
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "invalid username or password")
		return
	}

	http.SetCookie(w, h.buildCookie(CookiePreAuth, preAuthToken, int(ttl.Seconds())))
	writeJSON(w, http.StatusOK, map[string]any{
		"otpRequired":      true,
		"expiresInSeconds": int(ttl.Seconds()),
	})
}

type verifyOTPRequest struct {
	OTPCode string `json:"otpCode"`
}

func (h *Handler) handleVerifyOTP(w http.ResponseWriter, r *http.Request) {
	if !h.authRL.Allow("otp:"+ClientIPKey(r), h.clock.Now()) {
		h.logger.Warn("admin otp verification rate limited")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many otp attempts")
		return
	}

	token := extractToken(r, CookiePreAuth)
	if token == "" {
		writeError(w, http.StatusUnauthorized, "missing_preauth", "missing pre-authentication token")
		return
	}

	var req verifyOTPRequest
	if !decodeStrictJSON(w, r, 4*1024, &req) {
		return
	}

	accessToken, ttl, err := h.service.VerifyAdminOTP(r.Context(), token, req.OTPCode)
	if errors.Is(err, domain.ErrInvalidOTPFormat) {
		writeError(w, http.StatusBadRequest, "invalid_otp_format", "otp code must be 6 digits")
		return
	}
	if errors.Is(err, domain.ErrForbiddenScope) {
		writeError(w, http.StatusForbidden, "forbidden", "invalid token scope")
		return
	}
	if err != nil {
		h.logger.Warn("admin otp rejected")
		writeError(w, http.StatusUnauthorized, "invalid_otp", "invalid or expired otp code")
		return
	}

	http.SetCookie(w, h.buildCookie(CookiePreAuth, "", -1))
	http.SetCookie(w, h.buildCookie(CookieAdminSession, accessToken, int(ttl.Seconds())))
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated":    true,
		"expiresInSeconds": int(ttl.Seconds()),
	})
}

func (h *Handler) handleLogout(w http.ResponseWriter, _ *http.Request) {
	http.SetCookie(w, h.buildCookie(CookiePreAuth, "", -1))
	http.SetCookie(w, h.buildCookie(CookieAdminSession, "", -1))
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) requireAdminSession(w http.ResponseWriter, r *http.Request) bool {
	token := extractToken(r, CookieAdminSession)
	if token == "" {
		token = extractToken(r, CookiePreAuth)
	}
	if token == "" {
		writeError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
		return false
	}

	if _, err := h.service.ValidateAdminSession(token); err != nil {
		if errors.Is(err, domain.ErrForbiddenScope) {
			writeError(w, http.StatusForbidden, "forbidden", "otp verification required")
			return false
		}
		writeError(w, http.StatusUnauthorized, "unauthorized", "invalid or expired session")
		return false
	}
	return true
}

func (h *Handler) handleGetAdminAbuseOverview(w http.ResponseWriter, r *http.Request) {
	if !h.requireAdminSession(w, r) {
		return
	}
	overview, err := h.service.GetAdminAbuseOverview(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", "unable to query abuse overview")
		return
	}
	writeJSON(w, http.StatusOK, overview)
}

func (h *Handler) handleUnsuspendDeveloper(w http.ResponseWriter, r *http.Request) {
	if !h.requireAdminSession(w, r) {
		return
	}
	devID := strings.TrimSpace(r.PathValue("id"))
	err := h.service.UnsuspendDeveloperAccount(r.Context(), devID)
	if errors.Is(err, domain.ErrInvalidDevInput) {
		writeError(w, http.StatusBadRequest, "invalid_developer_id", "developer id is required")
		return
	}
	if errors.Is(err, domain.ErrAPIKeyNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "developer account not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "update_failed", "unable to unsuspend developer account")
		return
	}
	h.logger.Info("admin unsuspended developer", "developerId", devID)
	writeJSON(w, http.StatusOK, map[string]any{"unsuspended": true, "id": devID})
}

func (h *Handler) handleRevokeAbuseBan(w http.ResponseWriter, r *http.Request) {
	if !h.requireAdminSession(w, r) {
		return
	}
	banID := strings.TrimSpace(r.PathValue("id"))
	err := h.service.RevokeAbuseBan(r.Context(), banID)
	if errors.Is(err, domain.ErrInvalidDevInput) {
		writeError(w, http.StatusBadRequest, "invalid_ban_id", "ban id is required")
		return
	}
	if errors.Is(err, domain.ErrAPIKeyNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "abuse ban not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "update_failed", "unable to revoke abuse ban")
		return
	}
	h.logger.Info("admin revoked abuse ban", "banId", banID)
	writeJSON(w, http.StatusOK, map[string]any{"revoked": true, "id": banID})
}

func (h *Handler) handleGetPeaks(w http.ResponseWriter, r *http.Request) {
	if !h.requireAdminSession(w, r) {
		return
	}

	now := h.clock.Now()
	fromDate := now.Add(-7 * 24 * time.Hour).Truncate(24 * time.Hour)
	toDate := now.Truncate(24 * time.Hour)

	if rawFrom := r.URL.Query().Get("from"); rawFrom != "" {
		parsed, err := time.Parse("2006-01-02", rawFrom)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_from", "from must be YYYY-MM-DD")
			return
		}
		fromDate = parsed
	}
	if rawTo := r.URL.Query().Get("to"); rawTo != "" {
		parsed, err := time.Parse("2006-01-02", rawTo)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_to", "to must be YYYY-MM-DD")
			return
		}
		toDate = parsed
	}
	if toDate.Before(fromDate) {
		writeError(w, http.StatusBadRequest, "invalid_range", "to must not precede from")
		return
	}

	origin := r.URL.Query().Get("origin")
	peaks, err := h.service.GetDemandPeaks(r.Context(), fromDate, toDate, origin)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidUsageEvent) {
			writeError(w, http.StatusBadRequest, "invalid_origin", "invalid origin filter")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", "unable to query telemetry peaks")
		return
	}
	writeJSON(w, http.StatusOK, peaks)
}

func (h *Handler) handleHealth(w http.ResponseWriter, r *http.Request) {
	status := "ok"
	code := http.StatusOK
	if h.dbPinger != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 1500*time.Millisecond)
		defer cancel()
		if err := h.dbPinger.Ping(ctx); err != nil {
			status = "degraded"
			code = http.StatusServiceUnavailable
		}
	}
	writeJSON(w, code, map[string]any{
		"status":     status,
		"service":    "telemetry-auth",
		"serverTime": h.clock.Now(),
	})
}

func (h *Handler) buildCookie(name, value string, maxAge int) *http.Cookie {
	c := &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   h.profile == domain.ProfileProduction,
		MaxAge:   maxAge,
	}
	if maxAge < 0 {
		c.Expires = time.Unix(0, 0).UTC()
	}
	return c
}

func extractToken(r *http.Request, cookieName string) string {
	if c, err := r.Cookie(cookieName); err == nil && c.Value != "" {
		return c.Value
	}
	authz := r.Header.Get("Authorization")
	if strings.HasPrefix(authz, "Bearer ") {
		return strings.TrimSpace(strings.TrimPrefix(authz, "Bearer "))
	}
	return ""
}

func decodeStrictJSON(w http.ResponseWriter, r *http.Request, maxBytes int64, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "malformed json or unknown fields")
		return false
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid_json", "unexpected trailing json payload")
		return false
	}
	return true
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{
		"code":    code,
		"message": message,
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
