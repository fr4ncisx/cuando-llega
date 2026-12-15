package postgres_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	httpadapter "cuandollega/transit/internal/adapters/inbound/http"
	"cuandollega/transit/internal/adapters/outbound/cache"
	"cuandollega/transit/internal/adapters/outbound/carriers"
	"cuandollega/transit/internal/adapters/outbound/postgres"
	"cuandollega/transit/internal/application"
	"cuandollega/transit/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestTransitIntegration_WithRealPostgres(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping Testcontainers-go Postgres integration in -short mode")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	pgContainer, err := tcpostgres.Run(
		ctx,
		"postgres:19.0-alpine3.25",
		tcpostgres.WithDatabase("cuandollega"),
		tcpostgres.WithUsername("cuandollega"),
		tcpostgres.WithPassword("testpass"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = pgContainer.Terminate(context.Background()) })

	dsn, err := pgContainer.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("connection string: %v", err)
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool new: %v", err)
	}
	t.Cleanup(pool.Close)

	if err := postgres.RunMigrationsAndSeed(ctx, pool); err != nil {
		t.Fatalf("migrations and seed: %v", err)
	}

	var dailyCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM transit.scheduled_services WHERE direction = 'santa_fe_to_parana'`).Scan(&dailyCount); err != nil {
		t.Fatal(err)
	}
	if dailyCount < 100 {
		t.Fatalf("expected realistic >= 100 daily scheduled services per direction, got %d", dailyCount)
	}

	store, err := postgres.NewStore(pool)
	if err != nil {
		t.Fatalf("new store: %v", err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	mockCarrierAPI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]map[string]any{
			{
				"vehicleId":  "ET-REAL-1",
				"mode":       "direct",
				"direction":  "santa_fe_to_parana",
				"latitude":   -31.651,
				"longitude":  -60.691,
				"etaSeconds": 240,
				"platform":   "12",
				"observedAt": now.Add(-10 * time.Second).Format(time.RFC3339),
			},
		})
	}))
	defer mockCarrierAPI.Close()

	pullClient := carriers.NewHTTPCarrierPullClient(2*time.Second, map[domain.Carrier]carriers.PullEndpoint{
		domain.CarrierEtacer: {URL: mockCarrierAPI.URL, APIKey: "demo"},
	})
	svc := application.NewTransitService(
		domain.RealClock{},
		store,
		store,
		pullClient,
		carriers.NewSimulatorAdapter(),
		cache.NewAtomicSnapshotCache(),
		application.CarrierModeLive,
		90,
		2*time.Second,
		store,
	)

	if err := svc.IngestBusTelemetry(ctx, domain.TelemetryPing{
		VehicleID:  "FL-INGEST-1",
		Carrier:    domain.CarrierFluviales,
		Mode:       domain.ServiceModeRoute,
		Direction:  domain.DirectionParanaToSantaFe,
		Latitude:   -31.71,
		Longitude:  -60.52,
		ETASeconds: 360,
		ObservedAt: now,
	}); err != nil {
		t.Fatalf("ingest ping to real postgres: %v", err)
	}

	h := httpadapter.NewHandler(
		svc,
		httpadapter.NewCarrierAuthenticator(nil, nil, domain.RealClock{}),
		domain.RealClock{},
		slog.New(slog.NewJSONHandler(io.Discard, nil)),
	).Routes()

	req := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=parana&carrier=fluviales&mode=route&limit=4", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var res domain.ArrivalsResult
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if len(res.Items) == 0 || res.Items[0].PrecisionSource != domain.PrecisionLiveGPS {
		t.Fatalf("expected live ingested fluviales ping from real postgres, got %+v", res.Items)
	}

	_, err = pool.Exec(
		ctx,
		`INSERT INTO transit.carriers (slug, display_name, logo_path, enabled, priority)
		 VALUES ('expreso_litoral', 'Expreso Litoral', '/logos/fluviales.svg', TRUE, 30)
		 ON CONFLICT (slug) DO NOTHING`,
	)
	if err != nil {
		t.Fatalf("insert 3rd carrier dynamically: %v", err)
	}

	batchPings := make([]domain.TelemetryPing, 0, 602)
	for i := range 600 {
		carrier := domain.CarrierEtacer
		if i%3 == 1 {
			carrier = domain.CarrierFluviales
		} else if i%3 == 2 {
			carrier = "expreso_litoral"
		}
		dir := domain.DirectionSantaFeToParana
		if i%2 == 1 {
			dir = domain.DirectionParanaToSantaFe
		}
		batchPings = append(batchPings, domain.TelemetryPing{
			VehicleID:  fmt.Sprintf("FLEET-%04d", i),
			Carrier:    carrier,
			Mode:       domain.ServiceModeDirect,
			Direction:  dir,
			Latitude:   -31.65,
			Longitude:  -60.68,
			ETASeconds: 90 + (i%120)*10,
			ObservedAt: now.Add(-5 * time.Second),
		})
	}
	batchPings = append(batchPings, domain.TelemetryPing{
		VehicleID:  "EXPIRED-OLD-1",
		Carrier:    domain.CarrierEtacer,
		Mode:       domain.ServiceModeDirect,
		Direction:  domain.DirectionSantaFeToParana,
		Latitude:   -31.65,
		Longitude:  -60.68,
		ETASeconds: 120,
		ObservedAt: now.Add(-15 * time.Minute),
	})
	if err := svc.IngestBusTelemetryBatch(ctx, batchPings); err != nil {
		t.Fatalf("ingest 600 vehicle batch: %v", err)
	}

	thirdCarrierReq := httptest.NewRequest(http.MethodGet, "/v1/arrivals?origin=santa_fe&carrier=expreso_litoral&limit=6", nil)
	thirdRec := httptest.NewRecorder()
	h.ServeHTTP(thirdRec, thirdCarrierReq)
	if thirdRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for dynamic 3rd carrier, got %d: %s", thirdRec.Code, thirdRec.Body.String())
	}
	var thirdRes domain.ArrivalsResult
	if err := json.Unmarshal(thirdRec.Body.Bytes(), &thirdRes); err != nil {
		t.Fatal(err)
	}
	if len(thirdRes.Items) != 6 || len(thirdRes.Carriers) != 3 {
		t.Fatalf("expected 6 arrivals and 3 enabled carriers, got items=%d carriers=%d", len(thirdRes.Items), len(thirdRes.Carriers))
	}

	var staleCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM transit.carrier_telemetry_latest WHERE vehicle_id = 'EXPIRED-OLD-1'`).Scan(&staleCount); err != nil {
		t.Fatal(err)
	}
	if staleCount != 0 {
		t.Fatalf("expected expired ping to be pruned during snapshot refresh, got %d", staleCount)
	}

	exp := now.Add(30 * time.Minute)
	if err := svc.IngestCorridorAlert(ctx, domain.CorridorAlert{
		ID:                "pg-alert-rn168",
		Title:             "Corte parcial RN 168",
		Description:       "Demora de 6 minutos altura Colastiné",
		Severity:          domain.AlertSevere,
		Category:          domain.CategoryAccident,
		Direction:         domain.AlertDirBoth,
		Segment:           string(domain.SegmentRN168),
		LocationLabel:     "RN 168 Colastiné",
		Latitude:          -31.656,
		Longitude:         -60.618,
		SpeedFactor:       0.4,
		ExtraDelayMinutes: 6,
		StartedAt:         now,
		ExpiresAt:         &exp,
	}); err != nil {
		t.Fatalf("persist corridor alert in real postgres: %v", err)
	}

	alertReq := httptest.NewRequest(http.MethodGet, "/v1/alerts?origin=santa_fe", nil)
	alertRec := httptest.NewRecorder()
	h.ServeHTTP(alertRec, alertReq)
	if alertRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /v1/alerts, got %d", alertRec.Code)
	}
	var alertsRes domain.CorridorAlertsResult
	if err := json.Unmarshal(alertRec.Body.Bytes(), &alertsRes); err != nil {
		t.Fatal(err)
	}
	if len(alertsRes.Alerts) != 1 || alertsRes.Alerts[0].ID != "pg-alert-rn168" {
		t.Fatalf("expected persisted alert pg-alert-rn168, got %+v", alertsRes.Alerts)
	}
}
