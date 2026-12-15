package httpadapter

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type clientController struct {
	h            *Handler
	clientRL     *RateLimiter
	copyIPRL     *RateLimiter
	copyHashRL   *RateLimiter
	reportIPRL   *RateLimiter
	reportHashRL *RateLimiter
}

func newClientController(h *Handler) *clientController {
	return &clientController{
		h:            h,
		clientRL:     NewRateLimiter(30, time.Minute),
		copyIPRL:     NewRateLimiter(12, time.Minute),
		copyHashRL:   NewRateLimiter(1, 30*time.Second),
		reportIPRL:   NewRateLimiter(5, 10*time.Minute),
		reportHashRL: NewRateLimiter(3, 10*time.Minute),
	}
}

func (c *clientController) register(mux *http.ServeMux) {
	mux.HandleFunc("POST /v1/clients/register", c.handleRegisterClient)
	mux.HandleFunc("POST /v1/clients/copy", c.handleRecordClientCopy)
	mux.HandleFunc("GET /v1/clients/challenge", c.handleReportChallenge)
	mux.HandleFunc("POST /v1/bug-reports", c.handleSubmitBugReport)
}

func (c *clientController) handleRegisterClient(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	if !c.clientRL.Allow(ClientIPKey(r), now) {
		writeJSONError(w, http.StatusTooManyRequests, "too many client registration requests")
		return
	}
	var req struct {
		AppVersion         string `json:"appVersion"`
		ExistingClientHash string `json:"existingClientHash"`
	}
	if err := decodeStrictDevJSON(r, &req, 4<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid client payload")
		return
	}
	instance, created, err := c.h.service.RegisterOrTouchClient(
		r.Context(),
		req.AppVersion,
		req.ExistingClientHash,
	)
	if err != nil {
		switch {
		case errors.Is(err, domain.ErrInvalidAppVersion):
			writeJSONError(w, http.StatusBadRequest, "invalid app version")
		case errors.Is(err, application.ErrClientSupportDisabled):
			writeJSONError(w, http.StatusServiceUnavailable, "client support unavailable")
		default:
			writeJSONError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSONPayload(w, status, instance)
}

func (c *clientController) handleRecordClientCopy(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	ip := ClientIPKey(r)
	if !c.copyIPRL.Allow(ip, now) {
		writeJSONError(w, http.StatusTooManyRequests, "copy rate limit exceeded")
		return
	}
	var req struct {
		ClientHash       string `json:"clientHash"`
		AppVersion       string `json:"appVersion"`
		Route            string `json:"route"`
		BrowserFamily    string `json:"browserFamily"`
		OsFamily         string `json:"osFamily"`
		DeviceFormFactor string `json:"deviceFormFactor"`
	}
	if err := decodeStrictDevJSON(r, &req, 2<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid copy audit payload")
		return
	}
	normHash, ok := domain.NormalizeClientHash(req.ClientHash)
	if !ok {
		writeJSONError(w, http.StatusBadRequest, "invalid client hash")
		return
	}
	if !c.copyHashRL.Allow(normHash, now) {
		writeJSONError(w, http.StatusTooManyRequests, "copy cooldown active")
		return
	}

	err := c.h.service.RecordClientCopy(ip, domain.ClientCopyEvent{
		ClientHash:       normHash,
		AppVersion:       req.AppVersion,
		Route:            req.Route,
		BrowserFamily:    req.BrowserFamily,
		OsFamily:         req.OsFamily,
		DeviceFormFactor: req.DeviceFormFactor,
	})
	if err != nil {
		switch {
		case errors.Is(err, domain.ErrInvalidCopyEvent):
			writeJSONError(w, http.StatusBadRequest, "invalid copy audit fields")
		case errors.Is(err, application.ErrCopyBufferFull):
			writeJSONError(w, http.StatusTooManyRequests, "copy audit buffer saturated")
		case errors.Is(err, application.ErrClientSupportDisabled):
			writeJSONError(w, http.StatusServiceUnavailable, "copy audit unavailable")
		default:
			writeJSONError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}
	writeJSONPayload(w, http.StatusAccepted, map[string]any{"recorded": true})
}

func (c *clientController) handleReportChallenge(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	if !c.clientRL.Allow("rpt-ch:"+ClientIPKey(r), now) {
		writeJSONError(w, http.StatusTooManyRequests, "demasiadas solicitudes; esperá unos minutos")
		return
	}
	token, salt, diff, exp, err := c.h.pow.Issue(now)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "could not generate anti-bot challenge")
		return
	}
	writeJSONPayload(w, http.StatusOK, map[string]any{
		"token":      token,
		"salt":       salt,
		"difficulty": diff,
		"expiresAt":  exp,
	})
}

func (c *clientController) handleSubmitBugReport(w http.ResponseWriter, r *http.Request) {
	now := c.h.clock.Now().UTC()
	ip := ClientIPKey(r)
	if !c.reportIPRL.Allow(ip, now) {
		writeJSONError(w, http.StatusTooManyRequests, "enviaste varios reportes seguidos; esperá unos minutos antes de enviar otro")
		return
	}
	var req struct {
		ClientHash       string `json:"clientHash"`
		AppVersion       string `json:"appVersion"`
		Category         string `json:"category"`
		Description      string `json:"description"`
		Route            string `json:"route"`
		BrowserFamily    string `json:"browserFamily"`
		OsFamily         string `json:"osFamily"`
		DeviceFormFactor string `json:"deviceFormFactor"`
		ChallengeToken   string `json:"challengeToken"`
		ChallengeNonce   string `json:"challengeNonce"`
		Website          string `json:"website"`
	}
	if err := decodeStrictDevJSON(r, &req, 4<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid bug report payload")
		return
	}
	if strings.TrimSpace(req.Website) != "" {
		writeJSONError(w, http.StatusBadRequest, "invalid bug report request")
		return
	}
	normHash, ok := domain.NormalizeClientHash(req.ClientHash)
	if !ok {
		writeJSONError(w, http.StatusBadRequest, "identificador de instalación inválido; recargá la página e intentá nuevamente")
		return
	}
	if !c.reportHashRL.Allow(normHash, now) {
		writeJSONError(w, http.StatusTooManyRequests, "ya registraste reportes recientes desde este dispositivo; esperá unos minutos")
		return
	}
	if !c.h.pow.VerifyAndConsume(req.ChallengeToken, req.ChallengeNonce, now) {
		writeJSONError(w, http.StatusBadRequest, "verificación anti-bot inválida o expirada; intentá nuevamente")
		return
	}

	receipt, err := c.h.service.SubmitBugReport(r.Context(), ip, domain.BugReport{
		ClientHash:       normHash,
		AppVersion:       req.AppVersion,
		Category:         req.Category,
		Description:      req.Description,
		Route:            req.Route,
		BrowserFamily:    req.BrowserFamily,
		OsFamily:         req.OsFamily,
		DeviceFormFactor: req.DeviceFormFactor,
	})
	if err != nil {
		switch {
		case errors.Is(err, domain.ErrInvalidBugReport):
			writeJSONError(w, http.StatusBadRequest, "revisá la categoría y una descripción entre 10 y 500 caracteres")
		case errors.Is(err, domain.ErrClientInstanceNotFound):
			writeJSONError(w, http.StatusBadRequest, "sesión de diagnóstico expirada o versión desactualizada; recargá la app")
		case errors.Is(err, application.ErrClientSupportDisabled):
			writeJSONError(w, http.StatusServiceUnavailable, "reporte de fallas no disponible")
		default:
			writeJSONError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}
	writeJSONPayload(w, http.StatusCreated, receipt)
}
