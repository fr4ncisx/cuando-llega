package postgres_test

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/postgres"
	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pquerna/otp/totp"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestTelemetryAuthIntegration_WithRealPostgres(t *testing.T) {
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
		t.Fatal(err)
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	if err := postgres.RunMigrationsAndDevBootstrap(ctx, pool, domain.ProfileProduction, "", ""); err != nil {
		t.Fatalf("production migration must not fail without dev credentials: %v", err)
	}

	store := postgres.NewStore(pool)
	acct, err := store.FindByUsername(ctx, "admin")
	if err != nil || acct != nil {
		t.Fatalf("production profile must not seed dev admin, got acct=%v err=%v", acct, err)
	}

	encKey := "production-32-byte-aes-encryption-key!!"
	key, _ := totp.Generate(totp.GenerateOpts{Issuer: "CuandoLlega", AccountName: "prodadmin"})
	encSecret, _ := security.EncryptTOTPSecret(encKey, key.Secret())
	hash, _ := security.HashPassword("prod-password-123")
	if err := store.UpsertProductionAdmin(ctx, "prodadmin", hash, encSecret); err != nil {
		t.Fatal(err)
	}

	totpVerifier, _ := security.NewProductionTOTPVerifier(encKey, store)
	loaded, err := store.FindByUsername(ctx, "prodadmin")
	if err != nil || loaded == nil {
		t.Fatalf("expected seeded production admin, got %v %v", loaded, err)
	}

	now := time.Now().UTC()
	code, _ := totp.GenerateCode(key.Secret(), now)
	ok, err := totpVerifier.VerifyAndConsume(ctx, *loaded, code, now)
	if err != nil || !ok {
		t.Fatalf("expected valid TOTP first verify, got ok=%v err=%v", ok, err)
	}

	loadedAfter, _ := store.FindByUsername(ctx, "prodadmin")
	okReplay, errReplay := totpVerifier.VerifyAndConsume(ctx, *loadedAfter, code, now)
	if errReplay != domain.ErrOTPReplay || okReplay {
		t.Fatalf("expected ErrOTPReplay from persisted step in real postgres, got ok=%v err=%v", okReplay, errReplay)
	}

	flusher := postgres.NewBatchFlusher(store, 64, 10, 50*time.Millisecond, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	ev1, _ := domain.ValidateAndNormalizeUsageEvent(domain.UsageEvent{
		EventType:        "app_open",
		Origin:           "santa_fe",
		CarrierFilter:    "etacer",
		ModeFilter:       "direct",
		Theme:            "dark",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		ViewportBucket:   "sm_375_430",
		OccurredAt:       now,
	})
	if err := flusher.Enqueue(ev1); err != nil {
		t.Fatal(err)
	}
	if err := flusher.Shutdown(ctx); err != nil {
		t.Fatal(err)
	}

	peaks, err := store.QueryPeaks(ctx, now.Add(-24*time.Hour), now.Add(24*time.Hour), "santa_fe")
	if err != nil {
		t.Fatal(err)
	}
	if peaks.TotalEvents != 1 || peaks.ByOrigin["santa_fe"] != 1 {
		t.Fatalf("expected 1 flushed telemetry event in peaks, got %+v", peaks)
	}

	testDeveloperAccountAndKeyQuotaPostgres(ctx, t, store, pool, now)
}

func testDeveloperAccountAndKeyQuotaPostgres(
	ctx context.Context,
	t *testing.T,
	store *postgres.Store,
	pool *pgxpool.Pool,
	now time.Time,
) {
	t.Helper()
	hash, err := security.HashPassword("dev-secret-password-2026")
	if err != nil {
		t.Fatal(err)
	}
	acct := domain.DeveloperAccount{
		ID:              "dev-pg-001",
		Email:           "integracion@cuandollega.test",
		DisplayName:     "Integracion Test",
		Organization:    "Proyecto Test",
		IntendedUse:     "Pruebas automatizadas de integracion con PostgreSQL",
		AcceptedTermsAt: now.UTC(),
		PasswordHash:    hash,
		CreatedAt:       now.UTC(),
	}
	if err := store.CreateDeveloper(ctx, acct); err != nil {
		t.Fatalf("create developer: %v", err)
	}
	if err := store.CreateDeveloper(ctx, acct); err != domain.ErrEmailAlreadyExists {
		t.Fatalf("expected ErrEmailAlreadyExists on duplicate email, got %v", err)
	}

	crypto := security.NewDeveloperCrypto()
	var firstPlaintext string
	var firstKeyID string
	var firstHash string
	for i := 0; i < domain.MaxActiveDeveloperKeys; i++ {
		plain, prefix, keyHash, genErr := crypto.GenerateDeveloperAPIKey()
		if genErr != nil {
			t.Fatal(genErr)
		}
		keyID, _ := crypto.NewOpaqueID()
		if i == 0 {
			firstPlaintext = plain
			firstKeyID = keyID
			firstHash = keyHash
		}
		err := store.CreateDeveloperAPIKey(ctx, domain.DeveloperAPIKey{
			ID:          keyID,
			DeveloperID: acct.ID,
			Name:        "Key",
			KeyPrefix:   prefix,
			CreatedAt:   now.Add(time.Duration(i) * time.Second).UTC(),
		}, keyHash, domain.MaxActiveDeveloperKeys)
		if err != nil {
			t.Fatalf("create active key %d: %v", i, err)
		}
	}

	_, extraPrefix, extraHash, _ := crypto.GenerateDeveloperAPIKey()
	if err := store.CreateDeveloperAPIKey(ctx, domain.DeveloperAPIKey{
		ID:          "dev-key-overflow",
		DeveloperID: acct.ID,
		Name:        "Overflow",
		KeyPrefix:   extraPrefix,
		CreatedAt:   now.UTC(),
	}, extraHash, domain.MaxActiveDeveloperKeys); err != domain.ErrKeyLimitReached {
		t.Fatalf("expected ErrKeyLimitReached exceeding active key cap, got %v", err)
	}

	var storedHash string
	if err := pool.QueryRow(ctx, `SELECT key_hash FROM telemetry_auth.developer_api_keys WHERE id = $1`, firstKeyID).Scan(&storedHash); err != nil {
		t.Fatal(err)
	}
	if storedHash == firstPlaintext || storedHash != firstHash {
		t.Fatalf("expected SHA-256 hash stored instead of plaintext key")
	}

	verified, err := store.VerifyAndTouchAPIKey(ctx, crypto.HashAPIKey(firstPlaintext), now.Add(time.Minute).UTC())
	if err != nil || verified == nil || verified.LastUsedAt == nil {
		t.Fatalf("expected valid key verification with updated last_used_at, got %+v err=%v", verified, err)
	}

	revoked, err := store.RevokeDeveloperAPIKey(ctx, acct.ID, firstKeyID, now.Add(2*time.Minute).UTC())
	if err != nil || !revoked {
		t.Fatalf("expected revoke success, got revoked=%v err=%v", revoked, err)
	}
	revokedVerify, err := store.VerifyAndTouchAPIKey(ctx, firstHash, now.Add(3*time.Minute).UTC())
	if err != nil || revokedVerify != nil {
		t.Fatalf("expected revoked key to fail verify, got %+v err=%v", revokedVerify, err)
	}

	replacementID, _ := crypto.NewOpaqueID()
	if err := store.CreateDeveloperAPIKey(ctx, domain.DeveloperAPIKey{
		ID:          replacementID,
		DeveloperID: acct.ID,
		Name:        "Replacement",
		KeyPrefix:   extraPrefix,
		CreatedAt:   now.Add(4 * time.Minute).UTC(),
	}, extraHash, domain.MaxActiveDeveloperKeys); err != nil {
		t.Fatalf("expected slot freed after revoke, got %v", err)
	}

	clientHash, err := crypto.NewClientSupportHash("V20261208")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.CreateClientInstance(ctx, domain.ClientInstance{
		ClientHash:  clientHash,
		AppVersion:  "V20261208",
		FirstSeenAt: now.UTC(),
		LastSeenAt:  now.UTC(),
	}); err != nil {
		t.Fatalf("create client instance: %v", err)
	}
	touched, err := store.TouchClientInstance(ctx, clientHash, "V20261208", now.Add(5*time.Minute).UTC())
	if err != nil || touched == nil || touched.AppVersion != "V20261208" {
		t.Fatalf("expected touched client instance preserved on same version, got %+v err=%v", touched, err)
	}
	staleVer, err := store.TouchClientInstance(ctx, clientHash, "V20261209", now.Add(6*time.Minute).UTC())
	if err != nil || staleVer != nil {
		t.Fatalf("expected nil when version changes so new version-bound hash is minted, got %+v err=%v", staleVer, err)
	}

	copyFlusher := postgres.NewCopyBatchFlusher(store, 64, 10, 50*time.Millisecond, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	if err := copyFlusher.EnqueueCopy(domain.ClientCopyEvent{
		ClientHash:       clientHash,
		AppVersion:       "V20261208",
		Route:            "/map",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           crypto.HashClientIP("190.10.20.30"),
		CopiedAt:         now.Add(7 * time.Minute).UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	if err := copyFlusher.Shutdown(ctx); err != nil {
		t.Fatal(err)
	}
	var copyCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM telemetry_auth.client_copy_events WHERE client_hash = $1 AND route = '/map'`, clientHash).Scan(&copyCount); err != nil {
		t.Fatal(err)
	}
	if copyCount != 1 {
		t.Fatalf("expected 1 flushed copy audit row in real postgres, got %d", copyCount)
	}

	receipt, err := store.CreateBugReport(ctx, domain.BugReport{
		ReportCode:       "RPT-TEST1234",
		ClientHash:       clientHash,
		AppVersion:       "V20261208",
		Category:         "map",
		Description:      "El icono del colectivo queda quieto sobre el puente.",
		Route:            "/map",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           crypto.HashClientIP("190.10.20.30"),
		CreatedAt:        now.Add(8 * time.Minute).UTC(),
	})
	if err != nil {
		t.Fatalf("create bug report failed: %v", err)
	}
	if receipt.ReportCode != "RPT-TEST1234" || receipt.AppVersion != "V20261208" {
		t.Fatalf("unexpected bug report receipt: %+v", receipt)
	}

	if _, err := store.CreateBugReport(ctx, domain.BugReport{
		ReportCode:       "RPT-STALE999",
		ClientHash:       clientHash,
		AppVersion:       "V20261299",
		Category:         "other",
		Description:      "Intento con version distinta no registrada.",
		Route:            "/report",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           crypto.HashClientIP("190.10.20.30"),
		CreatedAt:        now.Add(9 * time.Minute).UTC(),
	}); err != domain.ErrClientInstanceNotFound {
		t.Fatalf("expected ErrClientInstanceNotFound when appVersion mismatched, got %v", err)
	}
}
