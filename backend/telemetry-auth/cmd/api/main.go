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

	httpadapter "cuandollega/telemetry-auth/internal/adapters/inbound/http"
	"cuandollega/telemetry-auth/internal/adapters/outbound/postgres"
	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "probe local telemetry-auth health endpoint")
	flag.Parse()

	port := getenvDefault("TELEMETRY_AUTH_PORT", "8082")
	if *healthcheck {
		client := &http.Client{Timeout: 2 * time.Second}
		resp, err := client.Get("http://127.0.0.1:" + port + "/v1/health")
		if err != nil || resp.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		os.Exit(0)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	profile := domain.ResolveProfile(os.Getenv("APP_ENV"))
	jwtKey := os.Getenv("JWT_SIGNING_KEY")
	otpKey := os.Getenv("OTP_ENCRYPTION_KEY")
	if jwtKey == "" || otpKey == "" {
		logger.Error("JWT_SIGNING_KEY and OTP_ENCRYPTION_KEY are required")
		os.Exit(1)
	}
	turnstileSecret := os.Getenv("TURNSTILE_SECRET_KEY")
	internalToken := strings.TrimSpace(os.Getenv("INTERNAL_SERVICE_TOKEN"))
	if err := domain.ValidateProductionSecrets(profile, jwtKey, otpKey); err != nil {
		logger.Error("invalid secrets for production profile", "error", err)
		os.Exit(1)
	}
	if err := domain.ValidateProductionTurnstileSecret(profile, turnstileSecret); err != nil {
		logger.Error("invalid turnstile secret for production profile", "error", err)
		os.Exit(1)
	}
	if err := domain.ValidateProductionInternalToken(profile, internalToken); err != nil {
		logger.Error("invalid internal service token for production profile", "error", err)
		os.Exit(1)
	}

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		logger.Error("DATABASE_URL is required")
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		logger.Error("parse postgres dsn", "error", err)
		os.Exit(1)
	}
	poolCfg.MaxConns = 15
	poolCfg.MinConns = 1

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		logger.Error("connect postgres", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := postgres.RunMigrationsAndDevBootstrap(
		ctx,
		pool,
		profile,
		os.Getenv("DEV_ADMIN_USER"),
		os.Getenv("DEV_ADMIN_PASSWORD"),
	); err != nil {
		logger.Error("migrations/bootstrap failed", "error", err)
		os.Exit(1)
	}

	store := postgres.NewStore(pool)

	var otpVerifier application.OTPVerifier
	if profile == domain.ProfileDevelopment {
		v, vErr := security.NewSimulatedOTPVerifier(profile, os.Getenv("DEV_OTP_PIN"))
		if vErr != nil {
			logger.Error("init dev otp verifier", "error", vErr)
			os.Exit(1)
		}
		otpVerifier = v
	} else {
		v, vErr := security.NewProductionTOTPVerifier(otpKey, store)
		if vErr != nil {
			logger.Error("init prod totp verifier", "error", vErr)
			os.Exit(1)
		}
		otpVerifier = v
	}

	bufCap, _ := strconv.Atoi(getenvDefault("TELEMETRY_BUFFER_CAPACITY", "2048"))
	batchSize, _ := strconv.Atoi(getenvDefault("TELEMETRY_BATCH_SIZE", "100"))
	flushMs, _ := strconv.Atoi(getenvDefault("TELEMETRY_FLUSH_INTERVAL_MS", "500"))
	flusher := postgres.NewBatchFlusher(store, bufCap, batchSize, time.Duration(flushMs)*time.Millisecond, logger)
	copyFlusher := postgres.NewCopyBatchFlusher(store, 1024, 100, 500*time.Millisecond, logger)

	issuer := security.NewJWTIssuer(
		jwtKey,
		getenvDefault("JWT_ISSUER", "cuandollega-api"),
		getenvDefault("JWT_AUDIENCE", "cuandollega-admin"),
		domain.RealClock{},
	)
	devCrypto := security.NewDeveloperCrypto(jwtKey)
	hasher := security.NewArgon2idHasher()
	banHours, err := strconv.Atoi(getenvDefault("ABUSE_IP_BAN_HOURS", "24"))
	if err != nil || banHours <= 0 {
		banHours = 24
	}
	svc := application.NewService(
		domain.RealClock{},
		flusher,
		store,
		store,
		hasher,
		otpVerifier,
		issuer,
	).WithDeveloperSupport(store, hasher, devCrypto).
		WithAbuseSupport(store, time.Duration(banHours)*time.Hour).
		WithClientSupport(store, devCrypto, copyFlusher)

	turnstileVerifier := httpadapter.NewCloudflareTurnstileVerifier(profile, turnstileSecret, "", nil)
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           httpadapter.NewHandler(svc, store, domain.RealClock{}, profile, logger).WithTurnstile(turnstileVerifier).WithInternalToken(internalToken).Routes(),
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
		_ = flusher.Shutdown(shutdownCtx)
		_ = copyFlusher.Shutdown(shutdownCtx)
	}()

	logger.Info("telemetry-auth service listening", "port", port, "profile", profile)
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
