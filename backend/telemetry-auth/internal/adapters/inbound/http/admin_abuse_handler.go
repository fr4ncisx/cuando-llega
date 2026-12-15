package httpadapter

import (
	"errors"
	"net/http"
	"strings"

	"cuandollega/telemetry-auth/internal/domain"
)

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
