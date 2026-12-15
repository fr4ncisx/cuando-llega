package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (s *Store) CreateDeveloper(ctx context.Context, account domain.DeveloperAccount) error {
	_, err := s.pool.Exec(
		ctx,
		`INSERT INTO telemetry_auth.developer_accounts (id, email, display_name, organization, intended_use, accepted_terms_at, password_hash, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
		account.ID,
		account.Email,
		account.DisplayName,
		account.Organization,
		account.IntendedUse,
		account.AcceptedTermsAt.UTC(),
		account.PasswordHash,
		account.CreatedAt.UTC(),
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return domain.ErrEmailAlreadyExists
		}
		return fmt.Errorf("insert developer account: %w", err)
	}
	return nil
}

func (s *Store) FindDeveloperByEmail(ctx context.Context, email string) (*domain.DeveloperAccount, error) {
	row := s.pool.QueryRow(
		ctx,
		`SELECT id, email, display_name, organization, intended_use, accepted_terms_at, password_hash,
		        strike_count, last_strike_at, last_strike_reason, cooldown_until, suspended_at, suspension_reason, created_at
		 FROM telemetry_auth.developer_accounts
		 WHERE email = $1`,
		email,
	)
	return scanDeveloperAccount(row)
}

func (s *Store) FindDeveloperByID(ctx context.Context, id string) (*domain.DeveloperAccount, error) {
	row := s.pool.QueryRow(
		ctx,
		`SELECT id, email, display_name, organization, intended_use, accepted_terms_at, password_hash,
		        strike_count, last_strike_at, last_strike_reason, cooldown_until, suspended_at, suspension_reason, created_at
		 FROM telemetry_auth.developer_accounts
		 WHERE id = $1`,
		id,
	)
	return scanDeveloperAccount(row)
}

func scanDeveloperAccount(row pgx.Row) (*domain.DeveloperAccount, error) {
	var acct domain.DeveloperAccount
	err := row.Scan(
		&acct.ID,
		&acct.Email,
		&acct.DisplayName,
		&acct.Organization,
		&acct.IntendedUse,
		&acct.AcceptedTermsAt,
		&acct.PasswordHash,
		&acct.StrikeCount,
		&acct.LastStrikeAt,
		&acct.LastStrikeReason,
		&acct.CooldownUntil,
		&acct.SuspendedAt,
		&acct.SuspensionReason,
		&acct.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("scan developer account: %w", err)
	}
	return &acct, nil
}

func (s *Store) ListDeveloperAPIKeys(ctx context.Context, developerID string) ([]domain.DeveloperAPIKey, error) {
	rows, err := s.pool.Query(
		ctx,
		`SELECT id, developer_id, name, key_prefix, created_at, last_used_at, revoked_at
		 FROM telemetry_auth.developer_api_keys
		 WHERE developer_id = $1
		 ORDER BY created_at DESC`,
		developerID,
	)
	if err != nil {
		return nil, fmt.Errorf("list developer api keys: %w", err)
	}
	defer rows.Close()

	keys := make([]domain.DeveloperAPIKey, 0)
	for rows.Next() {
		var k domain.DeveloperAPIKey
		if err := rows.Scan(
			&k.ID,
			&k.DeveloperID,
			&k.Name,
			&k.KeyPrefix,
			&k.CreatedAt,
			&k.LastUsedAt,
			&k.RevokedAt,
		); err != nil {
			return nil, fmt.Errorf("scan developer api key: %w", err)
		}
		keys = append(keys, k)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate developer api keys: %w", err)
	}
	return keys, nil
}

func (s *Store) CreateDeveloperAPIKey(ctx context.Context, key domain.DeveloperAPIKey, keyHash string, maxActive int) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin create developer api key tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var lockedID string
	var suspendedAt *time.Time
	if err := tx.QueryRow(
		ctx,
		`SELECT id, suspended_at FROM telemetry_auth.developer_accounts WHERE id = $1 FOR UPDATE`,
		key.DeveloperID,
	).Scan(&lockedID, &suspendedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrInvalidCredentials
		}
		return fmt.Errorf("lock developer account: %w", err)
	}
	if suspendedAt != nil {
		return domain.ErrAccountSuspended
	}

	var activeCount int
	if err := tx.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM telemetry_auth.developer_api_keys WHERE developer_id = $1 AND revoked_at IS NULL`,
		key.DeveloperID,
	).Scan(&activeCount); err != nil {
		return fmt.Errorf("count active developer api keys: %w", err)
	}
	if activeCount >= maxActive {
		return domain.ErrKeyLimitReached
	}

	if _, err := tx.Exec(
		ctx,
		`INSERT INTO telemetry_auth.developer_api_keys (id, developer_id, name, key_prefix, key_hash, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6)`,
		key.ID,
		key.DeveloperID,
		key.Name,
		key.KeyPrefix,
		keyHash,
		key.CreatedAt.UTC(),
	); err != nil {
		return fmt.Errorf("insert developer api key: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit create developer api key tx: %w", err)
	}
	return nil
}

func (s *Store) RevokeDeveloperAPIKey(ctx context.Context, developerID, keyID string, revokedAt time.Time) (bool, error) {
	tag, err := s.pool.Exec(
		ctx,
		`UPDATE telemetry_auth.developer_api_keys
		 SET revoked_at = $3
		 WHERE id = $1 AND developer_id = $2 AND revoked_at IS NULL`,
		keyID,
		developerID,
		revokedAt.UTC(),
	)
	if err != nil {
		return false, fmt.Errorf("revoke developer api key: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

func (s *Store) VerifyAndTouchAPIKey(ctx context.Context, keyHash string, usedAt time.Time) (*domain.DeveloperAPIKey, error) {
	row := s.pool.QueryRow(
		ctx,
		`UPDATE telemetry_auth.developer_api_keys k
		 SET last_used_at = $2
		 FROM telemetry_auth.developer_accounts a
		 WHERE k.key_hash = $1
		   AND k.revoked_at IS NULL
		   AND a.id = k.developer_id
		   AND a.suspended_at IS NULL
		 RETURNING k.id, k.developer_id, k.name, k.key_prefix, k.created_at, k.last_used_at`,
		keyHash,
		usedAt.UTC(),
	)
	var k domain.DeveloperAPIKey
	err := row.Scan(&k.ID, &k.DeveloperID, &k.Name, &k.KeyPrefix, &k.CreatedAt, &k.LastUsedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("verify and touch api key: %w", err)
	}
	return &k, nil
}
