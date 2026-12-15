package httpadapter

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"cuandollega/transit/internal/application"
	"cuandollega/transit/internal/domain"
)

const (
	headerCacheControl = "Cache-Control"
	cacheNoStore       = "no-store"
	headerCarrierKey   = "X-Carrier-Key"
	headerSignature256 = "X-Signature-256"
	headerTimestamp    = "X-Timestamp"
	errBodyUnreadable  = "request body unreadable or exceeds size limit"
	errTrailingJSON    = "unexpected trailing json payload"
	errSignatureFailed = "carrier signature verification failed"
)

type Handler struct {
	service *application.TransitService
	auth    *CarrierAuthenticator
	clock   domain.Clock
	logger  *slog.Logger
}

func NewHandler(
	service *application.TransitService,
	auth *CarrierAuthenticator,
	clock domain.Clock,
	logger *slog.Logger,
) *Handler {
	return &Handler{
		service: service,
		auth:    auth,
		clock:   clock,
		logger:  logger,
	}
}

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/arrivals", h.handleGetArrivals)
	mux.HandleFunc("GET /v1/alerts", h.handleGetAlerts)
	mux.HandleFunc("POST /v1/ingest/telemetry", h.handleIngestTelemetry)
	mux.HandleFunc("POST /v1/ingest/telemetry/batch", h.handleIngestTelemetryBatch)
	mux.HandleFunc("POST /v1/ingest/alerts", h.handleIngestAlert)
	mux.HandleFunc("GET /v1/health", h.handleHealth)
	return h.withSecurityAndRecovery(mux)
}

func (h *Handler) withSecurityAndRecovery(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		defer func() {
			if rec := recover(); rec != nil {
				h.logger.Error("panic recovered", "path", r.URL.Path)
				writeError(w, http.StatusInternalServerError, "internal_error", "unexpected server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) handleGetArrivals(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	origin := domain.TerminalID(q.Get("origin"))
	if origin == "" {
		origin = domain.TerminalSantaFe
	}
	carrier := q.Get("carrier")
	if carrier == "" {
		carrier = "all"
	}
	mode := q.Get("mode")
	if mode == "" {
		mode = "all"
	}
	limit := 6
	if rawLimit := q.Get("limit"); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed < 1 || parsed > 20 {
			writeError(w, http.StatusBadRequest, "invalid_limit", "limit must be between 1 and 20")
			return
		}
		limit = parsed
	}

	res, err := h.service.GetNextArrivals(r.Context(), origin, carrier, mode, limit)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_query", safeTransitDomainMessage(err, "invalid query parameters"))
		return
	}

	w.Header().Set(headerCacheControl, "public, max-age=5")
	writeJSON(w, http.StatusOK, res)
}

type ingestRequest struct {
	VehicleID  string   `json:"vehicleId"`
	Carrier    string   `json:"carrier"`
	Mode       string   `json:"mode"`
	Direction  string   `json:"direction"`
	Latitude   float64  `json:"latitude"`
	Longitude  float64  `json:"longitude"`
	ETASeconds int      `json:"etaSeconds"`
	SpeedKmh   *float64 `json:"speedKmh"`
	Platform   *string  `json:"platform"`
	ObservedAt string   `json:"observedAt"`
}

func (h *Handler) handleIngestTelemetry(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", errBodyUnreadable)
		return
	}

	var req ingestRequest
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "malformed json or unknown fields")
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid_json", errTrailingJSON)
		return
	}

	carrier := domain.Carrier(req.Carrier)
	if err := domain.ValidateCarrier(carrier); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_carrier", safeTransitDomainMessage(err, "invalid carrier"))
		return
	}

	if err := h.auth.Verify(
		carrier,
		r.Header.Get(headerCarrierKey),
		r.Header.Get(headerSignature256),
		r.Header.Get(headerTimestamp),
		body,
	); err != nil {
		h.logger.Warn("carrier ingest unauthorized", "carrier", carrier)
		writeError(w, http.StatusUnauthorized, "unauthorized", errSignatureFailed)
		return
	}

	obs, err := time.Parse(time.RFC3339, req.ObservedAt)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_observed_at", "observedAt must be RFC3339")
		return
	}

	ping := domain.TelemetryPing{
		VehicleID:  req.VehicleID,
		Carrier:    carrier,
		Mode:       domain.ServiceMode(req.Mode),
		Direction:  domain.CorridorDirection(req.Direction),
		Latitude:   req.Latitude,
		Longitude:  req.Longitude,
		ETASeconds: req.ETASeconds,
		SpeedKmh:   req.SpeedKmh,
		Platform:   req.Platform,
		ObservedAt: obs.UTC(),
	}
	if err := h.service.IngestBusTelemetry(r.Context(), ping); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_telemetry", safeTransitDomainMessage(err, "invalid telemetry payload"))
		return
	}
	w.Header().Set(headerCacheControl, cacheNoStore)
	w.WriteHeader(http.StatusAccepted)
}

func (h *Handler) handleIngestTelemetryBatch(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1024*1024)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", errBodyUnreadable)
		return
	}

	var items []ingestRequest
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&items); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "malformed json array or unknown fields")
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid_json", errTrailingJSON)
		return
	}
	if len(items) == 0 || len(items) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_batch_size", "batch must contain 1..500 items")
		return
	}

	carrier := domain.Carrier(items[0].Carrier)
	if err := domain.ValidateCarrier(carrier); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_carrier", safeTransitDomainMessage(err, "invalid carrier"))
		return
	}
	if err := h.auth.Verify(
		carrier,
		r.Header.Get(headerCarrierKey),
		r.Header.Get(headerSignature256),
		r.Header.Get(headerTimestamp),
		body,
	); err != nil {
		h.logger.Warn("carrier batch ingest unauthorized", "carrier", carrier)
		writeError(w, http.StatusUnauthorized, "unauthorized", errSignatureFailed)
		return
	}

	pings := make([]domain.TelemetryPing, 0, len(items))
	for _, req := range items {
		if domain.Carrier(req.Carrier) != carrier {
			writeError(w, http.StatusBadRequest, "mixed_batch_carrier", "all batch items must belong to authenticated carrier")
			return
		}
		obs, obsErr := time.Parse(time.RFC3339, req.ObservedAt)
		if obsErr != nil {
			writeError(w, http.StatusBadRequest, "invalid_observed_at", "observedAt must be RFC3339")
			return
		}
		pings = append(pings, domain.TelemetryPing{
			VehicleID:  req.VehicleID,
			Carrier:    carrier,
			Mode:       domain.ServiceMode(req.Mode),
			Direction:  domain.CorridorDirection(req.Direction),
			Latitude:   req.Latitude,
			Longitude:  req.Longitude,
			ETASeconds: req.ETASeconds,
			SpeedKmh:   req.SpeedKmh,
			Platform:   req.Platform,
			ObservedAt: obs.UTC(),
		})
	}
	if err := h.service.IngestBusTelemetryBatch(r.Context(), pings); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_telemetry", safeTransitDomainMessage(err, "invalid telemetry batch"))
		return
	}
	w.Header().Set(headerCacheControl, cacheNoStore)
	w.WriteHeader(http.StatusAccepted)
}

func (h *Handler) handleGetAlerts(w http.ResponseWriter, r *http.Request) {
	origin := r.URL.Query().Get("origin")
	if origin == "" {
		origin = "all"
	}
	res, err := h.service.GetCorridorAlerts(r.Context(), origin)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_origin", safeTransitDomainMessage(err, "invalid origin filter"))
		return
	}
	w.Header().Set(headerCacheControl, "public, max-age=5")
	writeJSON(w, http.StatusOK, res)
}

type ingestAlertRequest struct {
	ID                string  `json:"id"`
	Carrier           string  `json:"carrier"`
	Title             string  `json:"title"`
	Description       string  `json:"description"`
	Severity          string  `json:"severity"`
	Category          string  `json:"category"`
	Direction         string  `json:"direction"`
	Segment           string  `json:"segment"`
	LocationLabel     string  `json:"locationLabel"`
	Latitude          float64 `json:"latitude"`
	Longitude         float64 `json:"longitude"`
	SpeedFactor       float64 `json:"speedFactor"`
	ExtraDelayMinutes int     `json:"extraDelayMinutes"`
	ExpiresAt         string  `json:"expiresAt"`
}

func (h *Handler) handleIngestAlert(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", errBodyUnreadable)
		return
	}
	var req ingestAlertRequest
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "malformed json or unknown fields")
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid_json", errTrailingJSON)
		return
	}
	carrier := domain.Carrier(req.Carrier)
	if err := domain.ValidateCarrier(carrier); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_carrier", safeTransitDomainMessage(err, "invalid carrier"))
		return
	}
	if err := h.auth.Verify(
		carrier,
		r.Header.Get(headerCarrierKey),
		r.Header.Get(headerSignature256),
		r.Header.Get(headerTimestamp),
		body,
	); err != nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", errSignatureFailed)
		return
	}

	if len(req.ID) < 2 || len(req.ID) > 64 || len(req.Title) < 3 || len(req.Title) > 120 || len(req.Description) < 3 {
		writeError(w, http.StatusBadRequest, "invalid_alert", "invalid alert text fields")
		return
	}
	if req.Latitude < domain.MinCorridorLat || req.Latitude > domain.MaxCorridorLat || req.Longitude < domain.MinCorridorLng || req.Longitude > domain.MaxCorridorLng {
		writeError(w, http.StatusBadRequest, "invalid_coordinates", domain.ErrOutOfCorridor.Error())
		return
	}
	if req.SpeedFactor < 0.1 || req.SpeedFactor > 1.0 || req.ExtraDelayMinutes < 0 || req.ExtraDelayMinutes > 180 {
		writeError(w, http.StatusBadRequest, "invalid_delay", "invalid speedFactor or extraDelayMinutes")
		return
	}
	switch domain.AlertSeverity(req.Severity) {
	case domain.AlertInfo, domain.AlertModerate, domain.AlertSevere:
	default:
		writeError(w, http.StatusBadRequest, "invalid_severity", "unsupported severity")
		return
	}
	switch domain.AlertCategory(req.Category) {
	case domain.CategoryAccident, domain.CategoryRoadwork, domain.CategoryWeather, domain.CategoryTraffic, domain.CategoryBreakdown:
	default:
		writeError(w, http.StatusBadRequest, "invalid_category", "unsupported category")
		return
	}
	switch domain.AlertDirection(req.Direction) {
	case domain.AlertDirBoth, domain.AlertDirSantaFeToParana, domain.AlertDirParanaToSantaFe:
	default:
		writeError(w, http.StatusBadRequest, "invalid_direction", "unsupported alert direction")
		return
	}

	expiresAt, expErr := time.Parse(time.RFC3339, req.ExpiresAt)
	if expErr != nil {
		writeError(w, http.StatusBadRequest, "invalid_expires_at", "expiresAt must be RFC3339")
		return
	}
	expUTC := expiresAt.UTC()
	alert := domain.CorridorAlert{
		ID:                req.ID,
		Title:             req.Title,
		Description:       req.Description,
		Severity:          domain.AlertSeverity(req.Severity),
		Category:          domain.AlertCategory(req.Category),
		Direction:         domain.AlertDirection(req.Direction),
		Segment:           req.Segment,
		LocationLabel:     req.LocationLabel,
		Latitude:          req.Latitude,
		Longitude:         req.Longitude,
		SpeedFactor:       req.SpeedFactor,
		ExtraDelayMinutes: req.ExtraDelayMinutes,
		StartedAt:         h.clock.Now().UTC(),
		ExpiresAt:         &expUTC,
	}
	if err := h.service.IngestCorridorAlert(r.Context(), alert); err != nil {
		writeError(w, http.StatusInternalServerError, "alert_persist_failed", "unable to store corridor alert")
		return
	}
	w.Header().Set(headerCacheControl, cacheNoStore)
	w.WriteHeader(http.StatusAccepted)
}

type healthPayload struct {
	Status     string            `json:"status"`
	Service    string            `json:"service"`
	ServerTime time.Time         `json:"serverTime"`
	Feeds      map[string]string `json:"feeds"`
}

func (h *Handler) handleHealth(w http.ResponseWriter, r *http.Request) {
	rawFeeds := h.service.HealthFeeds(r.Context())
	feeds := make(map[string]string, len(rawFeeds))
	for carrier, feedStatus := range rawFeeds {
		feeds[string(carrier)] = feedStatus
	}
	w.Header().Set(headerCacheControl, cacheNoStore)
	writeJSON(w, http.StatusOK, healthPayload{
		Status:     "ok",
		Service:    "transit",
		ServerTime: h.clock.Now(),
		Feeds:      feeds,
	})
}

type errorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func safeTransitDomainMessage(err error, fallback string) string {
	switch {
	case errors.Is(err, domain.ErrInvalidOrigin),
		errors.Is(err, domain.ErrInvalidCarrier),
		errors.Is(err, domain.ErrInvalidServiceMode),
		errors.Is(err, domain.ErrInvalidDirection),
		errors.Is(err, domain.ErrOutOfCorridor),
		errors.Is(err, domain.ErrInvalidETA),
		errors.Is(err, domain.ErrInvalidVehicleID):
		return err.Error()
	default:
		return fallback
	}
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set(headerCacheControl, cacheNoStore)
	writeJSON(w, status, errorBody{Code: code, Message: message})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
