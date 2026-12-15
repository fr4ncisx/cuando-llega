package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5"
)

func (s *Store) CreateClientInstance(ctx context.Context, instance domain.ClientInstance) error {
	_, err := s.pool.Exec(
		ctx,
		`INSERT INTO telemetry_auth.client_instances (client_hash, app_version, first_seen_at, last_seen_at)
		 VALUES ($1, $2, $3, $4)`,
		instance.ClientHash,
		instance.AppVersion,
		instance.FirstSeenAt.UTC(),
		instance.LastSeenAt.UTC(),
	)
	if err != nil {
		return fmt.Errorf("insert client instance: %w", err)
	}
	return nil
}

func (s *Store) TouchClientInstance(
	ctx context.Context,
	clientHash string,
	appVersion string,
	seenAt time.Time,
) (*domain.ClientInstance, error) {
	row := s.pool.QueryRow(
		ctx,
		`UPDATE telemetry_auth.client_instances
		 SET last_seen_at = $3
		 WHERE client_hash = $1 AND app_version = $2
		 RETURNING client_hash, app_version, first_seen_at, last_seen_at`,
		clientHash,
		appVersion,
		seenAt.UTC(),
	)
	var out domain.ClientInstance
	err := row.Scan(&out.ClientHash, &out.AppVersion, &out.FirstSeenAt, &out.LastSeenAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("touch client instance: %w", err)
	}
	return &out, nil
}

func (s *Store) InsertClientCopyBatch(ctx context.Context, events []domain.ClientCopyEvent) error {
	if len(events) == 0 {
		return nil
	}
	batch := &pgx.Batch{}
	for _, ev := range events {
		batch.Queue(
			`INSERT INTO telemetry_auth.client_copy_events (
				client_hash, app_version, route, browser_family, os_family, device_form_factor, ip_hash, copied_at
			)
			SELECT ci.client_hash, ci.app_version, $3::varchar, $4::varchar, $5::varchar, $6::varchar, $7::char(64), $8::timestamptz
			FROM telemetry_auth.client_instances ci
			WHERE ci.client_hash = $1::char(64) AND ci.app_version = $2::varchar`,
			ev.ClientHash,
			ev.AppVersion,
			ev.Route,
			ev.BrowserFamily,
			ev.OsFamily,
			ev.DeviceFormFactor,
			ev.IPHash,
			ev.CopiedAt.UTC(),
		)
	}
	results := s.pool.SendBatch(ctx, batch)
	defer func() { _ = results.Close() }()
	for range events {
		if _, err := results.Exec(); err != nil {
			return fmt.Errorf("exec client copy batch insert: %w", err)
		}
	}
	return nil
}

func (s *Store) CreateBugReport(ctx context.Context, report domain.BugReport) (domain.BugReportReceipt, error) {
	row := s.pool.QueryRow(
		ctx,
		`INSERT INTO telemetry_auth.bug_reports (
			report_code, client_hash, app_version, category, description, route,
			browser_family, os_family, device_form_factor, ip_hash, created_at
		)
		SELECT $1::varchar, ci.client_hash, ci.app_version, $4::varchar, $5::varchar, $6::varchar,
		       $7::varchar, $8::varchar, $9::varchar, $10::char(64), $11::timestamptz
		FROM telemetry_auth.client_instances ci
		WHERE ci.client_hash = $2::char(64) AND ci.app_version = $3::varchar
		RETURNING report_code, app_version, created_at`,
		report.ReportCode,
		report.ClientHash,
		report.AppVersion,
		report.Category,
		report.Description,
		report.Route,
		report.BrowserFamily,
		report.OsFamily,
		report.DeviceFormFactor,
		report.IPHash,
		report.CreatedAt.UTC(),
	)
	var out domain.BugReportReceipt
	err := row.Scan(&out.ReportCode, &out.AppVersion, &out.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.BugReportReceipt{}, domain.ErrClientInstanceNotFound
	}
	if err != nil {
		return domain.BugReportReceipt{}, fmt.Errorf("insert bug report: %w", err)
	}
	return out, nil
}
