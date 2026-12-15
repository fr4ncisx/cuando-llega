package postgres

import (
	"context"
	"errors"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool *pgxpool.Pool
	loc  *time.Location
}

func NewStore(pool *pgxpool.Pool) *Store {
	loc, err := time.LoadLocation("America/Argentina/Cordoba")
	if err != nil {
		loc = time.FixedZone("ART", -3*3600)
	}
	return &Store{pool: pool, loc: loc}
}

func (s *Store) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

func (s *Store) InsertBatch(ctx context.Context, events []domain.UsageEvent) error {
	if len(events) == 0 {
		return nil
	}
	batch := &pgx.Batch{}
	const insertSQL = `
		INSERT INTO telemetry_auth.usage_events (
			event_type, origin, carrier_filter, mode_filter, theme,
			browser_family, os_family, device_form_factor, viewport_bucket,
			occurred_at, local_hour, local_date
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`

	for _, ev := range events {
		localTime := ev.OccurredAt.In(s.loc)
		localDate := localTime.Format("2006-01-02")
		batch.Queue(
			insertSQL,
			ev.EventType,
			ev.Origin,
			ev.CarrierFilter,
			ev.ModeFilter,
			ev.Theme,
			ev.BrowserFamily,
			ev.OsFamily,
			ev.DeviceFormFactor,
			ev.ViewportBucket,
			ev.OccurredAt.UTC(),
			localTime.Hour(),
			localDate,
		)
	}

	br := s.pool.SendBatch(ctx, batch)
	defer br.Close()
	for range events {
		if _, err := br.Exec(); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) PurgeExpiredEvents(ctx context.Context, retentionDays int, now time.Time) error {
	cutoff := now.UTC().Add(-time.Duration(retentionDays) * 24 * time.Hour)
	_, err := s.pool.Exec(ctx, "DELETE FROM telemetry_auth.usage_events WHERE occurred_at < $1", cutoff)
	return err
}

func (s *Store) QueryPeaks(ctx context.Context, fromDate, toDate time.Time, originFilter string) (domain.DemandPeaks, error) {
	fromStr := fromDate.Format("2006-01-02")
	toStr := toDate.Format("2006-01-02")

	buckets := make([]domain.HourlyBucket, 24)
	for h := range 24 {
		buckets[h] = domain.HourlyBucket{Hour: h, Count: 0}
	}

	out := domain.DemandPeaks{
		From:               fromStr,
		To:                 toStr,
		Timezone:           "America/Argentina/Cordoba",
		TotalEvents:        0,
		HourlyBuckets:      buckets,
		ByOrigin:           map[string]int{},
		ByCarrier:          map[string]int{},
		ByMode:             map[string]int{},
		ByDeviceFormFactor: map[string]int{},
		ByBrowserFamily:    map[string]int{},
	}

	const query = `
		SELECT local_hour, origin, carrier_filter, mode_filter, device_form_factor, browser_family, COUNT(*)
		FROM telemetry_auth.usage_events
		WHERE local_date >= $1::date AND local_date <= $2::date
		  AND ($3 = 'all' OR origin = $3)
		GROUP BY local_hour, origin, carrier_filter, mode_filter, device_form_factor, browser_family`

	rows, err := s.pool.Query(ctx, query, fromStr, toStr, originFilter)
	if err != nil {
		return domain.DemandPeaks{}, err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			hour    int
			origin  string
			carrier string
			mode    string
			device  string
			browser string
			cnt     int
		)
		if err := rows.Scan(&hour, &origin, &carrier, &mode, &device, &browser, &cnt); err != nil {
			return domain.DemandPeaks{}, err
		}
		out.TotalEvents += cnt
		if hour >= 0 && hour < 24 {
			out.HourlyBuckets[hour].Count += cnt
		}
		out.ByOrigin[origin] += cnt
		out.ByCarrier[carrier] += cnt
		out.ByMode[mode] += cnt
		out.ByDeviceFormFactor[device] += cnt
		out.ByBrowserFamily[browser] += cnt
	}
	return out, rows.Err()
}

func (s *Store) FindByUsername(ctx context.Context, username string) (*domain.AdminAccount, error) {
	const query = `
		SELECT username, password_hash, encrypted_totp_secret, last_totp_step
		FROM telemetry_auth.admin_accounts
		WHERE username = $1`

	var (
		acct   domain.AdminAccount
		secret []byte
		step   *int64
	)
	err := s.pool.QueryRow(ctx, query, username).Scan(&acct.Username, &acct.PasswordHash, &secret, &step)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	acct.EncryptedTOTPSec = secret
	acct.LastTOTPStepUsed = step
	return &acct, nil
}

func (s *Store) TryMarkTOTPStepUsed(ctx context.Context, username string, step int64) (bool, error) {
	const query = `
		UPDATE telemetry_auth.admin_accounts
		SET last_totp_step = $2
		WHERE username = $1 AND (last_totp_step IS NULL OR last_totp_step < $2)`

	tag, err := s.pool.Exec(ctx, query, username, step)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

func (s *Store) UpsertProductionAdmin(ctx context.Context, username, passwordHash string, encryptedTOTP []byte) error {
	const query = `
		INSERT INTO telemetry_auth.admin_accounts (username, password_hash, encrypted_totp_secret)
		VALUES ($1, $2, $3)
		ON CONFLICT (username) DO UPDATE SET
			password_hash = EXCLUDED.password_hash,
			encrypted_totp_secret = EXCLUDED.encrypted_totp_secret,
			last_totp_step = NULL`

	_, err := s.pool.Exec(ctx, query, username, passwordHash, encryptedTOTP)
	return err
}
