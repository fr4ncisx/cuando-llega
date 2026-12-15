package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5"
)

func (s *Store) FindActiveAbuseBan(ctx context.Context, fp domain.AbuseFingerprint, now time.Time) (*domain.AbuseBanRecord, error) {
	if fp.IPHash == "" && fp.DeviceFPHash == "" && fp.ClientHash == "" && fp.SubnetUAHash == "" {
		return nil, nil
	}
	row := s.pool.QueryRow(
		ctx,
		`SELECT id, COALESCE(developer_id, ''), ip_hash, subnet_ua_hash, ua_lang_hash,
		        device_fp_hash, client_hash, reason, strike_level, persistent_fp, ip_expires_at, revoked_at, created_at
		 FROM telemetry_auth.abuse_bans
		 WHERE revoked_at IS NULL
		   AND (
		     (ip_hash <> '' AND ip_hash = $1 AND ip_expires_at > $5)
		     OR (subnet_ua_hash <> '' AND subnet_ua_hash = $4 AND ip_expires_at > $5)
		     OR (persistent_fp AND device_fp_hash <> '' AND device_fp_hash = $2)
		     OR (persistent_fp AND client_hash <> '' AND client_hash = $3)
		   )
		 ORDER BY created_at DESC
		 LIMIT 1`,
		fp.IPHash,
		fp.DeviceFPHash,
		fp.ClientHash,
		fp.SubnetUAHash,
		now.UTC(),
	)
	var b domain.AbuseBanRecord
	err := row.Scan(
		&b.ID,
		&b.DeveloperID,
		&b.IPHash,
		&b.SubnetUAHash,
		&b.UALangHash,
		&b.DeviceFPHash,
		&b.ClientHash,
		&b.Reason,
		&b.StrikeLevel,
		&b.PersistentFP,
		&b.IPExpiresAt,
		&b.RevokedAt,
		&b.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("find active abuse ban: %w", err)
	}
	return &b, nil
}

func (s *Store) RecordAbuseStrike(
	ctx context.Context,
	eventID string,
	banID string,
	developerID string,
	keyID string,
	signal string,
	reason string,
	fp domain.AbuseFingerprint,
	cooldownDuration time.Duration,
	banIPDuration time.Duration,
	now time.Time,
) (int, *domain.AbuseBanRecord, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, nil, fmt.Errorf("begin abuse strike tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var strikeCount int
	var lastStrikeAt *time.Time
	var suspendedAt *time.Time
	if err := tx.QueryRow(
		ctx,
		`SELECT strike_count, last_strike_at, suspended_at
		 FROM telemetry_auth.developer_accounts
		 WHERE id = $1 FOR UPDATE`,
		developerID,
	).Scan(&strikeCount, &lastStrikeAt, &suspendedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil, domain.ErrInvalidCredentials
		}
		return 0, nil, fmt.Errorf("lock developer for strike: %w", err)
	}

	utcNow := now.UTC()
	if suspendedAt != nil {
		return 2, nil, nil
	}
	if lastStrikeAt != nil && utcNow.Before(lastStrikeAt.Add(cooldownDuration)) {
		return strikeCount, nil, nil
	}

	nextStrike := strikeCount + 1
	actionTaken := "strike_1_cooldown"
	var createdBan *domain.AbuseBanRecord

	if nextStrike == 1 {
		cooldownUntil := utcNow.Add(cooldownDuration)
		if _, err := tx.Exec(
			ctx,
			`UPDATE telemetry_auth.developer_accounts
			 SET strike_count = 1,
			     last_strike_at = $2,
			     last_strike_reason = $3,
			     cooldown_until = $4
			 WHERE id = $1`,
			developerID,
			utcNow,
			reason,
			cooldownUntil,
		); err != nil {
			return 0, nil, fmt.Errorf("record strike 1: %w", err)
		}
	} else {
		nextStrike = 2
		actionTaken = "strike_2_suspend_and_ban"
		if _, err := tx.Exec(
			ctx,
			`UPDATE telemetry_auth.developer_accounts
			 SET strike_count = 2,
			     last_strike_at = $2,
			     last_strike_reason = $3,
			     cooldown_until = NULL,
			     suspended_at = $2,
			     suspension_reason = $3
			 WHERE id = $1`,
			developerID,
			utcNow,
			reason,
		); err != nil {
			return 0, nil, fmt.Errorf("record strike 2 suspension: %w", err)
		}
		if _, err := tx.Exec(
			ctx,
			`UPDATE telemetry_auth.developer_api_keys
			 SET revoked_at = $2
			 WHERE developer_id = $1 AND revoked_at IS NULL`,
			developerID,
			utcNow,
		); err != nil {
			return 0, nil, fmt.Errorf("revoke keys on strike 2: %w", err)
		}
		ipExp := utcNow.Add(banIPDuration)
		if _, err := tx.Exec(
			ctx,
			`INSERT INTO telemetry_auth.abuse_bans (
			   id, developer_id, ip_hash, subnet_ua_hash, ua_lang_hash, device_fp_hash, client_hash,
			   reason, strike_level, persistent_fp, ip_expires_at, created_at
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 2, TRUE, $9, $10)`,
			banID,
			developerID,
			fp.IPHash,
			fp.SubnetUAHash,
			fp.UALangHash,
			fp.DeviceFPHash,
			fp.ClientHash,
			reason,
			ipExp,
			utcNow,
		); err != nil {
			return 0, nil, fmt.Errorf("insert strike 2 ban: %w", err)
		}
		createdBan = &domain.AbuseBanRecord{
			ID:           banID,
			DeveloperID:  developerID,
			IPHash:       fp.IPHash,
			SubnetUAHash: fp.SubnetUAHash,
			UALangHash:   fp.UALangHash,
			DeviceFPHash: fp.DeviceFPHash,
			ClientHash:   fp.ClientHash,
			Reason:       reason,
			StrikeLevel:  2,
			PersistentFP: true,
			IPExpiresAt:  ipExp,
			CreatedAt:    utcNow,
		}
	}

	if _, err := tx.Exec(
		ctx,
		`INSERT INTO telemetry_auth.developer_abuse_events (
		   id, developer_id, key_id, signal, action_taken, ip_hash, subnet_ua_hash, ua_lang_hash, device_fp_hash, client_hash, detail, created_at
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
		eventID,
		developerID,
		keyID,
		signal,
		actionTaken,
		fp.IPHash,
		fp.SubnetUAHash,
		fp.UALangHash,
		fp.DeviceFPHash,
		fp.ClientHash,
		reason,
		utcNow,
	); err != nil {
		return 0, nil, fmt.Errorf("insert abuse event: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, nil, fmt.Errorf("commit abuse strike tx: %w", err)
	}
	return nextStrike, createdBan, nil
}

func (s *Store) RecordAnonymousAbuseAction(
	ctx context.Context,
	eventID string,
	banID string,
	signal string,
	actionTaken string,
	reason string,
	fp domain.AbuseFingerprint,
	banIPDuration time.Duration,
	createBan bool,
	now time.Time,
) (*domain.AbuseBanRecord, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin anon abuse tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	utcNow := now.UTC()
	var createdBan *domain.AbuseBanRecord
	if createBan {
		ipExp := utcNow.Add(banIPDuration)
		if _, err := tx.Exec(
			ctx,
			`INSERT INTO telemetry_auth.abuse_bans (
			   id, developer_id, ip_hash, subnet_ua_hash, ua_lang_hash, device_fp_hash, client_hash,
			   reason, strike_level, persistent_fp, ip_expires_at, created_at
			 ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, 2, TRUE, $8, $9)`,
			banID,
			fp.IPHash,
			fp.SubnetUAHash,
			fp.UALangHash,
			fp.DeviceFPHash,
			fp.ClientHash,
			reason,
			ipExp,
			utcNow,
		); err != nil {
			return nil, fmt.Errorf("insert anon abuse ban: %w", err)
		}
		createdBan = &domain.AbuseBanRecord{
			ID:           banID,
			IPHash:       fp.IPHash,
			SubnetUAHash: fp.SubnetUAHash,
			UALangHash:   fp.UALangHash,
			DeviceFPHash: fp.DeviceFPHash,
			ClientHash:   fp.ClientHash,
			Reason:       reason,
			StrikeLevel:  2,
			PersistentFP: true,
			IPExpiresAt:  ipExp,
			CreatedAt:    utcNow,
		}
	}

	if _, err := tx.Exec(
		ctx,
		`INSERT INTO telemetry_auth.developer_abuse_events (
		   id, developer_id, key_id, signal, action_taken, ip_hash, subnet_ua_hash, ua_lang_hash, device_fp_hash, client_hash, detail, created_at
		 ) VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		eventID,
		signal,
		actionTaken,
		fp.IPHash,
		fp.SubnetUAHash,
		fp.UALangHash,
		fp.DeviceFPHash,
		fp.ClientHash,
		reason,
		utcNow,
	); err != nil {
		return nil, fmt.Errorf("insert anon abuse event: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit anon abuse tx: %w", err)
	}
	return createdBan, nil
}

func (s *Store) ListAdminAbuseOverview(ctx context.Context, now time.Time) (domain.AdminAbuseOverview, error) {
	accounts, err := s.listAbuseAccounts(ctx)
	if err != nil {
		return domain.AdminAbuseOverview{}, err
	}
	activeBans, err := s.listActiveAbuseBans(ctx, now)
	if err != nil {
		return domain.AdminAbuseOverview{}, err
	}
	recentEvents, err := s.listRecentAbuseEvents(ctx)
	if err != nil {
		return domain.AdminAbuseOverview{}, err
	}
	return domain.AdminAbuseOverview{
		Accounts:     accounts,
		ActiveBans:   activeBans,
		RecentEvents: recentEvents,
	}, nil
}

func (s *Store) listAbuseAccounts(ctx context.Context) ([]domain.DeveloperAbuseStatus, error) {
	rows, err := s.pool.Query(
		ctx,
		`SELECT id, email, display_name, organization, strike_count, last_strike_reason, last_strike_at,
		        cooldown_until, suspended_at, suspension_reason
		 FROM telemetry_auth.developer_accounts
		 WHERE strike_count > 0 OR suspended_at IS NOT NULL
		 ORDER BY COALESCE(suspended_at, last_strike_at, created_at) DESC
		 LIMIT 50`,
	)
	if err != nil {
		return nil, fmt.Errorf("list developer abuse status: %w", err)
	}
	defer rows.Close()
	accounts := make([]domain.DeveloperAbuseStatus, 0)
	for rows.Next() {
		var item domain.DeveloperAbuseStatus
		if scanErr := rows.Scan(
			&item.ID,
			&item.Email,
			&item.DisplayName,
			&item.Organization,
			&item.StrikeCount,
			&item.LastStrikeReason,
			&item.LastStrikeAt,
			&item.CooldownUntil,
			&item.SuspendedAt,
			&item.SuspensionReason,
		); scanErr != nil {
			return nil, fmt.Errorf("scan developer abuse status: %w", scanErr)
		}
		accounts = append(accounts, item)
	}
	return accounts, rows.Err()
}

func (s *Store) listActiveAbuseBans(ctx context.Context, now time.Time) ([]domain.AbuseBanRecord, error) {
	rows, err := s.pool.Query(
		ctx,
		`SELECT id, COALESCE(developer_id, ''), ip_hash, subnet_ua_hash, ua_lang_hash,
		        device_fp_hash, client_hash, reason, strike_level, persistent_fp, ip_expires_at, revoked_at, created_at
		 FROM telemetry_auth.abuse_bans
		 WHERE revoked_at IS NULL AND (ip_expires_at > $1 OR persistent_fp = TRUE)
		 ORDER BY created_at DESC
		 LIMIT 50`,
		now.UTC(),
	)
	if err != nil {
		return nil, fmt.Errorf("list active abuse bans: %w", err)
	}
	defer rows.Close()
	bans := make([]domain.AbuseBanRecord, 0)
	for rows.Next() {
		var b domain.AbuseBanRecord
		if scanErr := rows.Scan(
			&b.ID,
			&b.DeveloperID,
			&b.IPHash,
			&b.SubnetUAHash,
			&b.UALangHash,
			&b.DeviceFPHash,
			&b.ClientHash,
			&b.Reason,
			&b.StrikeLevel,
			&b.PersistentFP,
			&b.IPExpiresAt,
			&b.RevokedAt,
			&b.CreatedAt,
		); scanErr != nil {
			return nil, fmt.Errorf("scan active abuse ban: %w", scanErr)
		}
		bans = append(bans, b)
	}
	return bans, rows.Err()
}

func (s *Store) listRecentAbuseEvents(ctx context.Context) ([]domain.AbuseEventRecord, error) {
	rows, err := s.pool.Query(
		ctx,
		`SELECT id, COALESCE(developer_id, ''), COALESCE(key_id, ''), signal, action_taken,
		        ip_hash, device_fp_hash, detail, created_at
		 FROM telemetry_auth.developer_abuse_events
		 ORDER BY created_at DESC
		 LIMIT 50`,
	)
	if err != nil {
		return nil, fmt.Errorf("list recent abuse events: %w", err)
	}
	defer rows.Close()
	events := make([]domain.AbuseEventRecord, 0)
	for rows.Next() {
		var ev domain.AbuseEventRecord
		if scanErr := rows.Scan(
			&ev.ID,
			&ev.DeveloperID,
			&ev.KeyID,
			&ev.Signal,
			&ev.ActionTaken,
			&ev.IPHash,
			&ev.DeviceFPHash,
			&ev.Detail,
			&ev.CreatedAt,
		); scanErr != nil {
			return nil, fmt.Errorf("scan abuse event: %w", scanErr)
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

func (s *Store) UnsuspendDeveloperAccount(ctx context.Context, developerID string) (bool, error) {
	tag, err := s.pool.Exec(
		ctx,
		`UPDATE telemetry_auth.developer_accounts
		 SET strike_count = 0,
		     last_strike_at = NULL,
		     last_strike_reason = '',
		     cooldown_until = NULL,
		     suspended_at = NULL,
		     suspension_reason = ''
		 WHERE id = $1`,
		developerID,
	)
	if err != nil {
		return false, fmt.Errorf("unsuspend developer account: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

func (s *Store) RevokeAbuseBan(ctx context.Context, banID string, revokedAt time.Time) (bool, error) {
	tag, err := s.pool.Exec(
		ctx,
		`UPDATE telemetry_auth.abuse_bans
		 SET revoked_at = $2
		 WHERE id = $1 AND revoked_at IS NULL`,
		banID,
		revokedAt.UTC(),
	)
	if err != nil {
		return false, fmt.Errorf("revoke abuse ban: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}
