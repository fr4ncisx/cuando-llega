package httpadapter

import (
	"net/http"
	"strings"

	"cuandollega/telemetry-auth/internal/domain"
)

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
