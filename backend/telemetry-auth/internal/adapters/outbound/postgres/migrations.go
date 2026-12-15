package postgres

import (
	"context"
	_ "embed"
	"fmt"

	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed 001_init.sql
var initSQL string

//go:embed 002_developer_api_keys.sql
var developerKeysSQL string

//go:embed 003_client_instances.sql
var clientInstancesSQL string

//go:embed 004_client_copy_events.sql
var clientCopyEventsSQL string

//go:embed 005_bug_reports.sql
var bugReportsSQL string

//go:embed 006_developer_strict_signup.sql
var developerStrictSignupSQL string

//go:embed 007_developer_abuse_detection.sql
var developerAbuseDetectionSQL string

func RunMigrationsAndDevBootstrap(
	ctx context.Context,
	pool *pgxpool.Pool,
	profile domain.RuntimeProfile,
	devUser string,
	devPassword string,
) error {
	if _, err := pool.Exec(ctx, initSQL); err != nil {
		return fmt.Errorf("run telemetry_auth migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, developerKeysSQL); err != nil {
		return fmt.Errorf("run telemetry_auth developer migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, clientInstancesSQL); err != nil {
		return fmt.Errorf("run telemetry_auth client migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, clientCopyEventsSQL); err != nil {
		return fmt.Errorf("run telemetry_auth client copy migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, bugReportsSQL); err != nil {
		return fmt.Errorf("run telemetry_auth bug reports migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, developerStrictSignupSQL); err != nil {
		return fmt.Errorf("run telemetry_auth developer strict signup migrations: %w", err)
	}
	if _, err := pool.Exec(ctx, developerAbuseDetectionSQL); err != nil {
		return fmt.Errorf("run telemetry_auth developer abuse detection migrations: %w", err)
	}

	if profile != domain.ProfileDevelopment {
		return nil
	}
	if devUser == "" || devPassword == "" {
		return fmt.Errorf("DEV_ADMIN_USER and DEV_ADMIN_PASSWORD required in development profile")
	}

	var count int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM telemetry_auth.admin_accounts").Scan(&count); err != nil {
		return fmt.Errorf("count admin_accounts: %w", err)
	}
	if count == 0 {
		hash, err := security.HashPassword(devPassword)
		if err != nil {
			return err
		}
		if _, err := pool.Exec(
			ctx,
			"INSERT INTO telemetry_auth.admin_accounts (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING",
			devUser,
			hash,
		); err != nil {
			return err
		}
	}

	var devCount int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM telemetry_auth.developer_accounts").Scan(&devCount); err != nil {
		return fmt.Errorf("count developer_accounts: %w", err)
	}
	if devCount == 0 {
		devHash, err := security.HashPassword("DevPassword!2026")
		if err != nil {
			return err
		}
		if _, err := pool.Exec(
			ctx,
			`INSERT INTO telemetry_auth.developer_accounts (id, email, display_name, password_hash, organization, intended_use)
			 VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING`,
			"dev-bootstrap-local",
			"dev@cuandollega.local",
			"Desarrollador Demo",
			devHash,
			"CuandoLlega Dev",
			"Pruebas locales de integracion API",
		); err != nil {
			return err
		}
	}
	return nil
}
