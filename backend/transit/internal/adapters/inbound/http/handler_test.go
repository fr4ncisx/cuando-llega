package httpadapter

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cuandollega/transit/internal/adapters/outbound/cache"
	"cuandollega/transit/internal/adapters/outbound/carriers"
	"cuandollega/transit/internal/application"
	"cuandollega/transit/internal/domain"
)

type fixedClock struct {
	now time.Time
}

func (c fixedClock) Now() time.Time { return c.now }

type memScheduleStore struct {
	calls    atomic.Int32
	carriers []domain.CarrierSummary
	items    []domain.ScheduledService
}

func (m *memScheduleStore) ListEnabledCarriers(_ context.Context) ([]domain.CarrierSummary, error) {
	if len(m.carriers) > 0 {
		return m.carriers, nil
	}
	return []domain.CarrierSummary{
		{Slug: domain.CarrierEtacer, DisplayName: "Etacer", LogoPath: "/logos/etacer.svg"},
		{Slug: domain.CarrierFluviales, DisplayName: "Fluviales", LogoPath: "/logos/fluviales.svg"},
	}, nil
}

func (m *memScheduleStore) ListUpcoming(_ context.Context, _ domain.CorridorDirection, _ time.Time) ([]domain.ScheduledService, error) {
	m.calls.Add(1)
	return m.items, nil
}

type memTelemetryStore struct {
	pings []domain.TelemetryPing
}

func (m *memTelemetryStore) UpsertPing(_ context.Context, ping domain.TelemetryPing) error {
	m.pings = append(m.pings, ping)
	return nil
}

func (m *memTelemetryStore) UpsertPingsBatch(_ context.Context, pings []domain.TelemetryPing) error {
	m.pings = append(m.pings, pings...)
	return nil
}

func (m *memTelemetryStore) ListRecentPings(_ context.Context, _ domain.CorridorDirection, _ time.Time) ([]domain.TelemetryPing, error) {
	return m.pings, nil
}

func (m *memTelemetryStore) PruneStalePings(_ context.Context, _ time.Time) (int64, error) {
	return 0, nil
}

type failingPullClient struct{}

func (f failingPullClient) FetchPings(_ context.Context, _ domain.Carrier, _ domain.CorridorDirection, _ time.Time) ([]domain.TelemetryPing, error) {
	return nil, errors.New("upstream carrier unreachable")
}

func signBody(secret, ts string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(ts))
	_, _ = mac.Write([]byte("."))
	_, _ = mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func TestHTTPContract_ArrivalsConcurrencyAndSingleflight(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	schedStore := &memScheduleStore{
		items: []domain.ScheduledService{
			{
				ID:            "sched-1",
				Carrier:       domain.CarrierEtacer,
				Mode:          domain.ServiceModeDirect,
				Direction:     domain.DirectionSantaFeToParana,
				ScheduledTime: now.Add(10 * time.Minute),
			},
		},
	}
	telStore := &memTelemetryStore{}
	svc := application.NewTransitService(
		fixedClock{now: now},
		schedStore,
		telStore,
		failingPullClient{},
		carriers.NewSimulatorAdapter(),
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeSimulator,
		90,
		time.Second,
	)
	auth := NewCarrierAuthenticator(nil, nil, fixedClock{now: now})
	h := NewHandler(svc, auth, fixedClock{now: now}, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			req := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=santa_fe&carrier=all&mode=all&limit=4", nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("expected 200, got %d", rec.Code)
			}
		})
	}
	wg.Wait()

	if calls := schedStore.calls.Load(); calls != 1 {
		t.Fatalf("expected singleflight to coalesce 32 concurrent reads into 1 store call, got %d", calls)
	}
}

func TestHTTPContract_IngestHMACReplayAndUnknownFields(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	schedStore := &memScheduleStore{}
	telStore := &memTelemetryStore{}
	svc := application.NewTransitService(
		clk,
		schedStore,
		telStore,
		failingPullClient{},
		nil,
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeLive,
		90,
		time.Second,
	)
	auth := NewCarrierAuthenticator(
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-key-1"},
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-secret-1"},
		clk,
	)
	h := NewHandler(svc, auth, clk, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	validPayload, _ := json.Marshal(map[string]any{
		"vehicleId":  "ET-900",
		"carrier":    "etacer",
		"mode":       "direct",
		"direction":  "santa_fe_to_parana",
		"latitude":   -31.65,
		"longitude":  -60.68,
		"etaSeconds": 300,
		"observedAt": now.Format(time.RFC3339),
	})

	tsValid := now.Format(time.RFC3339)
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest/telemetry", bytes.NewReader(validPayload))
	req.Header.Set("X-Carrier-Key", "etacer-key-1")
	req.Header.Set("X-Timestamp", tsValid)
	req.Header.Set("X-Signature-256", signBody("etacer-secret-1", tsValid, validPayload))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 accepted, got %d: %s", rec.Code, rec.Body.String())
	}

	tsExpired := now.Add(-6 * time.Minute).Format(time.RFC3339)
	reqExpired := httptest.NewRequest(http.MethodPost, "/v1/ingest/telemetry", bytes.NewReader(validPayload))
	reqExpired.Header.Set("X-Carrier-Key", "etacer-key-1")
	reqExpired.Header.Set("X-Timestamp", tsExpired)
	reqExpired.Header.Set("X-Signature-256", signBody("etacer-secret-1", tsExpired, validPayload))
	recExpired := httptest.NewRecorder()
	h.ServeHTTP(recExpired, reqExpired)
	if recExpired.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on expired timestamp replay, got %d", recExpired.Code)
	}

	unknownFieldPayload := []byte(`{"vehicleId":"ET-1","unknown":"bad"}`)
	reqUnknown := httptest.NewRequest(http.MethodPost, "/v1/ingest/telemetry", bytes.NewReader(unknownFieldPayload))
	recUnknown := httptest.NewRecorder()
	h.ServeHTTP(recUnknown, reqUnknown)
	if recUnknown.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on unknown json field, got %d", recUnknown.Code)
	}
}

func TestHTTPContract_FallbackOnExternalCarrierFailure(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	schedStore := &memScheduleStore{
		items: []domain.ScheduledService{
			{
				ID:            "sched-fallback-1",
				Carrier:       domain.CarrierFluviales,
				Mode:          domain.ServiceModeRoute,
				Direction:     domain.DirectionParanaToSantaFe,
				ScheduledTime: now.Add(12 * time.Minute),
			},
		},
	}
	svc := application.NewTransitService(
		clk,
		schedStore,
		&memTelemetryStore{},
		failingPullClient{},
		nil,
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeLive,
		90,
		time.Second,
	)
	h := NewHandler(svc, NewCarrierAuthenticator(nil, nil, clk), clk, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	req := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=parana&carrier=fluviales&mode=route", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected graceful 200 fallback, got %d", rec.Code)
	}
	var body domain.ArrivalsResult
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.FeedMode != domain.FeedScheduleOnly || len(body.Items) != 1 || body.Items[0].PrecisionSource != domain.PrecisionScheduleFallback {
		t.Fatalf("expected schedule_fallback item, got %+v", body)
	}
}

func TestHTTPContract_BatchIngestAndDisabledCarrierRejection(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	schedStore := &memScheduleStore{}
	telStore := &memTelemetryStore{}
	svc := application.NewTransitService(
		clk,
		schedStore,
		telStore,
		failingPullClient{},
		nil,
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeLive,
		90,
		time.Second,
	)
	auth := NewCarrierAuthenticator(
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-key-1"},
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-secret-1"},
		clk,
	)
	h := NewHandler(svc, auth, clk, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	batchPayload, _ := json.Marshal([]map[string]any{
		{
			"vehicleId":  "ET-B1",
			"carrier":    "etacer",
			"mode":       "direct",
			"direction":  "santa_fe_to_parana",
			"latitude":   -31.65,
			"longitude":  -60.68,
			"etaSeconds": 240,
			"observedAt": now.Format(time.RFC3339),
		},
		{
			"vehicleId":  "ET-B2",
			"carrier":    "etacer",
			"mode":       "route",
			"direction":  "santa_fe_to_parana",
			"latitude":   -31.66,
			"longitude":  -60.66,
			"etaSeconds": 480,
			"observedAt": now.Format(time.RFC3339),
		},
	})
	ts := now.Format(time.RFC3339)
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest/telemetry/batch", bytes.NewReader(batchPayload))
	req.Header.Set("X-Carrier-Key", "etacer-key-1")
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature-256", signBody("etacer-secret-1", ts, batchPayload))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusAccepted || len(telStore.pings) != 2 {
		t.Fatalf("expected 202 batch accepted with 2 pings, got code=%d pings=%d body=%s", rec.Code, len(telStore.pings), rec.Body.String())
	}

	if reqBadCarrier := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=santa_fe&carrier=unregistered_bus", nil); reqBadCarrier != nil {
		recBadCarrier := httptest.NewRecorder()
		h.ServeHTTP(recBadCarrier, reqBadCarrier)
		if recBadCarrier.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for unknown carrier, got %d", recBadCarrier.Code)
		}
	}
}

type memAlertStore struct {
	alerts []domain.CorridorAlert
}

func (m *memAlertStore) UpsertAlert(_ context.Context, alert domain.CorridorAlert) error {
	m.alerts = append(m.alerts, alert)
	return nil
}

func (m *memAlertStore) ListActiveAlerts(_ context.Context, now time.Time) ([]domain.CorridorAlert, error) {
	out := make([]domain.CorridorAlert, 0, len(m.alerts))
	for _, a := range m.alerts {
		if a.ExpiresAt == nil || !now.After(*a.ExpiresAt) {
			out = append(out, a)
		}
	}
	return out, nil
}

func TestHTTPContract_SimulatorCoordinatesVelocityDelayAndAlerts(t *testing.T) {
	t0 := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	sim := carriers.NewDeterministicSimulatorAdapter()
	assertDeterministicSimulatorMovementAndDelay(t, sim, t0)

	svc := application.NewTransitService(
		fixedClock{now: t0},
		&memScheduleStore{},
		&memTelemetryStore{},
		failingPullClient{},
		sim,
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeSimulator,
		90,
		time.Second,
	)
	h := NewHandler(svc, NewCarrierAuthenticator(nil, nil, fixedClock{now: t0}), fixedClock{now: t0}, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()
	assertSimulatorHTTPResponses(t, h)
	assertSignedAlertIngestPersists(t, t0)
}

func assertDeterministicSimulatorMovementAndDelay(t *testing.T, sim *carriers.SimulatorAdapter, t0 time.Time) {
	t.Helper()
	pingsT0, err := sim.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, t0)
	if err != nil || len(pingsT0) == 0 {
		t.Fatalf("expected simulator pings at t0: err=%v len=%d", err, len(pingsT0))
	}
	pingsT1, err := sim.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, t0.Add(15*time.Second))
	if err != nil || len(pingsT1) == 0 {
		t.Fatalf("expected simulator pings at t1: err=%v", err)
	}
	if pingsT0[0].Latitude == pingsT1[0].Latitude && pingsT0[0].Longitude == pingsT1[0].Longitude {
		t.Fatalf("expected simulated vehicle coordinates to move over 15s: %+v vs %+v", pingsT0[0], pingsT1[0])
	}

	delayedFound := false
	for _, p := range pingsT0 {
		if p.SpeedKmh == nil || *p.SpeedKmh <= 0 {
			t.Fatalf("expected positive speedKmh on simulated bus, got %+v", p)
		}
		if p.IsDelayed {
			delayedFound = true
		}
	}
	if !delayedFound {
		t.Fatalf("expected at least one upstream bus flagged delayed under RN 168 simulated accident: %+v", pingsT0)
	}
}

func assertSimulatorHTTPResponses(t *testing.T, h http.Handler) {
	t.Helper()
	reqAlerts := httptest.NewRequest(http.MethodGet, "/v1/alerts?origin=santa_fe", nil)
	recAlerts := httptest.NewRecorder()
	h.ServeHTTP(recAlerts, reqAlerts)
	if recAlerts.Code != http.StatusOK {
		t.Fatalf("expected 200 on /v1/alerts, got %d", recAlerts.Code)
	}
	var alertsRes domain.CorridorAlertsResult
	if err := json.Unmarshal(recAlerts.Body.Bytes(), &alertsRes); err != nil {
		t.Fatal(err)
	}
	if len(alertsRes.Alerts) == 0 {
		t.Fatalf("expected active simulated corridor alerts")
	}
	for i := 1; i < len(alertsRes.Alerts); i++ {
		if alertsRes.Alerts[i-1].StartedAt.Before(alertsRes.Alerts[i].StartedAt) {
			t.Fatalf("expected alerts sorted newest-first, got %+v", alertsRes.Alerts)
		}
	}

	reqArr := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=santa_fe&limit=8", nil)
	recArr := httptest.NewRecorder()
	h.ServeHTTP(recArr, reqArr)
	if recArr.Code != http.StatusOK {
		t.Fatalf("expected 200 on /v1/arrivals, got %d", recArr.Code)
	}
	var arrRes domain.ArrivalsResult
	if err := json.Unmarshal(recArr.Body.Bytes(), &arrRes); err != nil {
		t.Fatal(err)
	}
	if len(arrRes.Alerts) == 0 || len(arrRes.Items) == 0 || arrRes.Items[0].Latitude == nil || arrRes.Items[0].SpeedKmh == nil {
		t.Fatalf("expected arrivals response to embed alerts, coordinates and velocity, got %+v", arrRes)
	}
	if arrRes.Terminals == nil || len(arrRes.Routes) != 4 || len(arrRes.Routes[0].Path) < 80 {
		t.Fatalf("expected terminals and 4 dense road routes in arrivals response, got terminals=%v routes=%d", arrRes.Terminals, len(arrRes.Routes))
	}
}

func assertSignedAlertIngestPersists(t *testing.T, t0 time.Time) {
	t.Helper()
	alertStore := &memAlertStore{}
	liveSvc := application.NewTransitService(
		fixedClock{now: t0},
		&memScheduleStore{},
		&memTelemetryStore{},
		failingPullClient{},
		nil,
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeLive,
		90,
		time.Second,
		alertStore,
	)
	auth := NewCarrierAuthenticator(
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-key-1"},
		map[domain.Carrier]string{domain.CarrierEtacer: "etacer-secret-1"},
		fixedClock{now: t0},
	)
	liveH := NewHandler(liveSvc, auth, fixedClock{now: t0}, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	alertBody, _ := json.Marshal(map[string]any{
		"id":                "live-rn168-cut",
		"carrier":           "etacer",
		"title":             "Accidente RN 168",
		"description":       "Demoras por choque en km 12",
		"severity":          "severe",
		"category":          "accident",
		"direction":         "both",
		"segment":           "rn168_la_guardia",
		"locationLabel":     "RN 168 km 12",
		"latitude":          -31.655,
		"longitude":         -60.625,
		"speedFactor":       0.35,
		"extraDelayMinutes": 8,
		"expiresAt":         t0.Add(time.Hour).Format(time.RFC3339),
	})
	ts := t0.Format(time.RFC3339)
	reqPostAlert := httptest.NewRequest(http.MethodPost, "/v1/ingest/alerts", bytes.NewReader(alertBody))
	reqPostAlert.Header.Set("X-Carrier-Key", "etacer-key-1")
	reqPostAlert.Header.Set("X-Timestamp", ts)
	reqPostAlert.Header.Set("X-Signature-256", signBody("etacer-secret-1", ts, alertBody))
	recPostAlert := httptest.NewRecorder()
	liveH.ServeHTTP(recPostAlert, reqPostAlert)
	if recPostAlert.Code != http.StatusAccepted || len(alertStore.alerts) != 1 {
		t.Fatalf("expected 202 and stored alert, got %d body=%s", recPostAlert.Code, recPostAlert.Body.String())
	}
}
