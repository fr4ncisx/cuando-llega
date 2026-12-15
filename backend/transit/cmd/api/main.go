package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"

	httpadapter "cuandollega/transit/internal/adapters/inbound/http"
	"cuandollega/transit/internal/adapters/outbound/alerts"
	"cuandollega/transit/internal/adapters/outbound/cache"
	"cuandollega/transit/internal/adapters/outbound/carriers"
	"cuandollega/transit/internal/adapters/outbound/postgres"
	"cuandollega/transit/internal/application"
	"cuandollega/transit/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "probe local transit health endpoint")
	flag.Parse()

	port := getenvDefault("TRANSIT_PORT", "8081")
	if *healthcheck {
		client := &http.Client{Timeout: 2 * time.Second}
		resp, err := client.Get("http://127.0.0.1:" + port + "/v1/health")
		if err != nil || resp.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		os.Exit(0)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	appEnv := os.Getenv("APP_ENV")
	if appEnv != "development" {
		appEnv = "production"
	}

	mode := application.CarrierMode(getenvDefault("CARRIER_DATA_MODE", "schedule_only"))
	if appEnv == "production" && mode == application.CarrierModeSimulator {
		logger.Error("simulator mode forbidden in production profile")
		os.Exit(1)
	}

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		logger.Error("DATABASE_URL is required")
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		logger.Error("connect postgres", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := postgres.RunMigrationsAndSeed(ctx, pool); err != nil {
		logger.Error("run migrations", "error", err)
		os.Exit(1)
	}

	store, err := postgres.NewStore(pool)
	if err != nil {
		logger.Error("init store", "error", err)
		os.Exit(1)
	}

	ttlSec, _ := strconv.Atoi(getenvDefault("GPS_STALE_TTL_SECONDS", "90"))
	timeoutMs, _ := strconv.Atoi(getenvDefault("CARRIER_HTTP_TIMEOUT_MS", "2500"))
	timeout := time.Duration(timeoutMs) * time.Millisecond

	enabledCarriers, err := store.ListEnabledCarriers(ctx)
	if err != nil {
		logger.Error("load carriers", "error", err)
		os.Exit(1)
	}

	pullEndpoints := make(map[domain.Carrier]carriers.PullEndpoint, len(enabledCarriers))
	carrierKeys := make(map[domain.Carrier]string, len(enabledCarriers))
	carrierSecrets := make(map[domain.Carrier]string, len(enabledCarriers))
	for _, c := range enabledCarriers {
		prefix := strings.ToUpper(strings.ReplaceAll(string(c.Slug), "-", "_"))
		apiKey := os.Getenv(prefix + "_API_KEY")
		pullEndpoints[c.Slug] = carriers.PullEndpoint{
			URL:    os.Getenv(prefix + "_PULL_URL"),
			APIKey: apiKey,
		}
		carrierKeys[c.Slug] = apiKey
		carrierSecrets[c.Slug] = os.Getenv(prefix + "_WEBHOOK_SECRET")
	}

	pullClient := carriers.NewHTTPCarrierPullClient(timeout, pullEndpoints)

	svc := application.NewTransitService(
		domain.RealClock{},
		store,
		store,
		pullClient,
		carriers.NewSimulatorAdapter(),
		cache.NewAtomicSnapshotCache(),
		mode,
		ttlSec,
		timeout,
		store,
	).WithExternalAlertFeed(alerts.NewHybridAlertFeed(os.Getenv("TOMTOM_TRAFFIC_API_KEY")))

	auth := httpadapter.NewCarrierAuthenticator(
		carrierKeys,
		carrierSecrets,
		domain.RealClock{},
	)

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           httpadapter.NewHandler(svc, auth, domain.RealClock{}, logger).Routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	logger.Info("transit service listening", "port", port, "mode", mode)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("http server error", "error", err)
		os.Exit(1)
	}
}

func getenvDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
