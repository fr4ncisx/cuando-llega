package postgres

import (
	"context"
	"time"

	"cuandollega/transit/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool *pgxpool.Pool
	loc  *time.Location
}

func NewStore(pool *pgxpool.Pool) (*Store, error) {
	loc, err := time.LoadLocation("America/Argentina/Cordoba")
	if err != nil {
		loc = time.FixedZone("ART", -3*3600)
	}
	return &Store{pool: pool, loc: loc}, nil
}

func (s *Store) ListEnabledCarriers(ctx context.Context) ([]domain.CarrierSummary, error) {
	const query = `
		SELECT slug, display_name, logo_path
		FROM transit.carriers
		WHERE enabled = TRUE
		ORDER BY priority ASC, slug ASC`

	rows, err := s.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	carriers := make([]domain.CarrierSummary, 0, 4)
	for rows.Next() {
		var (
			slug        string
			displayName string
			logoPath    string
		)
		if err := rows.Scan(&slug, &displayName, &logoPath); err != nil {
			return nil, err
		}
		carriers = append(carriers, domain.CarrierSummary{
			Slug:        domain.Carrier(slug),
			DisplayName: displayName,
			LogoPath:    logoPath,
		})
	}
	return carriers, rows.Err()
}

func (s *Store) ListUpcoming(ctx context.Context, direction domain.CorridorDirection, from time.Time) ([]domain.ScheduledService, error) {
	dayStart, currentMinute := resolveDayMinutesWindow(s.loc, from)

	const query = `
		SELECT id, carrier, mode, direction, departure_minute_of_day, platform
		FROM transit.scheduled_services
		WHERE direction = $1
		ORDER BY CASE WHEN departure_minute_of_day >= $2 THEN departure_minute_of_day ELSE departure_minute_of_day + 1440 END ASC
		LIMIT 20`

	rows, err := s.pool.Query(ctx, query, string(direction), currentMinute)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	services := make([]domain.ScheduledService, 0, 20)
	for rows.Next() {
		var (
			id      string
			carrier string
			mode    string
			dir     string
			depMin  int
			plat    *string
		)
		if err := rows.Scan(&id, &carrier, &mode, &dir, &depMin, &plat); err != nil {
			return nil, err
		}
		baseDay := dayStart
		if depMin < currentMinute {
			baseDay = baseDay.Add(24 * time.Hour)
		}
		schedTime := baseDay.Add(time.Duration(depMin) * time.Minute).UTC()
		services = append(services, domain.ScheduledService{
			ID:            id,
			Carrier:       domain.Carrier(carrier),
			Mode:          domain.ServiceMode(mode),
			Direction:     domain.CorridorDirection(dir),
			ScheduledTime: schedTime,
			Platform:      plat,
		})
	}
	return services, rows.Err()
}

func (s *Store) UpsertPing(ctx context.Context, ping domain.TelemetryPing) error {
	const query = `
		INSERT INTO transit.carrier_telemetry_latest (
			vehicle_id, carrier, mode, direction, latitude, longitude, eta_seconds, speed_kmh, platform, observed_at, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
		ON CONFLICT (vehicle_id) DO UPDATE SET
			carrier = EXCLUDED.carrier,
			mode = EXCLUDED.mode,
			direction = EXCLUDED.direction,
			latitude = EXCLUDED.latitude,
			longitude = EXCLUDED.longitude,
			eta_seconds = EXCLUDED.eta_seconds,
			speed_kmh = EXCLUDED.speed_kmh,
			platform = EXCLUDED.platform,
			observed_at = EXCLUDED.observed_at,
			updated_at = NOW()`

	_, err := s.pool.Exec(
		ctx,
		query,
		ping.VehicleID,
		string(ping.Carrier),
		string(ping.Mode),
		string(ping.Direction),
		ping.Latitude,
		ping.Longitude,
		ping.ETASeconds,
		ping.SpeedKmh,
		ping.Platform,
		ping.ObservedAt.UTC(),
	)
	return err
}

func (s *Store) UpsertPingsBatch(ctx context.Context, pings []domain.TelemetryPing) error {
	if len(pings) == 0 {
		return nil
	}

	deduped := make([]domain.TelemetryPing, 0, len(pings))
	seenIdx := make(map[string]int, len(pings))
	for _, p := range pings {
		if idx, exists := seenIdx[p.VehicleID]; exists {
			if p.ObservedAt.After(deduped[idx].ObservedAt) {
				deduped[idx] = p
			}
			continue
		}
		seenIdx[p.VehicleID] = len(deduped)
		deduped = append(deduped, p)
	}

	n := len(deduped)
	vehicleIDs := make([]string, n)
	carriers := make([]string, n)
	modes := make([]string, n)
	directions := make([]string, n)
	lats := make([]float64, n)
	lngs := make([]float64, n)
	etas := make([]int32, n)
	speeds := make([]*float64, n)
	platforms := make([]*string, n)
	observedAts := make([]time.Time, n)

	for i, p := range deduped {
		vehicleIDs[i] = p.VehicleID
		carriers[i] = string(p.Carrier)
		modes[i] = string(p.Mode)
		directions[i] = string(p.Direction)
		lats[i] = p.Latitude
		lngs[i] = p.Longitude
		etas[i] = int32(p.ETASeconds)
		speeds[i] = p.SpeedKmh
		platforms[i] = p.Platform
		observedAts[i] = p.ObservedAt.UTC()
	}

	const query = `
		INSERT INTO transit.carrier_telemetry_latest (
			vehicle_id, carrier, mode, direction, latitude, longitude, eta_seconds, speed_kmh, platform, observed_at, updated_at
		)
		SELECT
			u.vehicle_id, u.carrier, u.mode, u.direction, u.latitude, u.longitude, u.eta_seconds, u.speed_kmh, u.platform, u.observed_at, NOW()
		FROM UNNEST(
			$1::text[], $2::text[], $3::text[], $4::text[], $5::double precision[], $6::double precision[], $7::integer[], $8::double precision[], $9::text[], $10::timestamptz[]
		) AS u(vehicle_id, carrier, mode, direction, latitude, longitude, eta_seconds, speed_kmh, platform, observed_at)
		ON CONFLICT (vehicle_id) DO UPDATE SET
			carrier = EXCLUDED.carrier,
			mode = EXCLUDED.mode,
			direction = EXCLUDED.direction,
			latitude = EXCLUDED.latitude,
			longitude = EXCLUDED.longitude,
			eta_seconds = EXCLUDED.eta_seconds,
			speed_kmh = EXCLUDED.speed_kmh,
			platform = EXCLUDED.platform,
			observed_at = EXCLUDED.observed_at,
			updated_at = NOW()`

	_, err := s.pool.Exec(ctx, query, vehicleIDs, carriers, modes, directions, lats, lngs, etas, speeds, platforms, observedAts)
	return err
}

func (s *Store) PruneStalePings(ctx context.Context, olderThan time.Time) (int64, error) {
	tag, err := s.pool.Exec(
		ctx,
		`DELETE FROM transit.carrier_telemetry_latest WHERE observed_at < $1`,
		olderThan.UTC(),
	)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (s *Store) ListRecentPings(ctx context.Context, direction domain.CorridorDirection, since time.Time) ([]domain.TelemetryPing, error) {
	const query = `
		SELECT vehicle_id, carrier, mode, direction, latitude, longitude, eta_seconds, speed_kmh, platform, observed_at
		FROM transit.carrier_telemetry_latest
		WHERE direction = $1 AND observed_at >= $2
		ORDER BY eta_seconds ASC, observed_at DESC
		LIMIT 2000`

	rows, err := s.pool.Query(ctx, query, string(direction), since.UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	pings := make([]domain.TelemetryPing, 0, 16)
	for rows.Next() {
		var (
			vehicleID  string
			carrier    string
			mode       string
			dir        string
			lat        float64
			lng        float64
			etaSec     int
			speedKmh   *float64
			plat       *string
			observedAt time.Time
		)
		if err := rows.Scan(&vehicleID, &carrier, &mode, &dir, &lat, &lng, &etaSec, &speedKmh, &plat, &observedAt); err != nil {
			return nil, err
		}
		pings = append(pings, domain.TelemetryPing{
			VehicleID:  vehicleID,
			Carrier:    domain.Carrier(carrier),
			Mode:       domain.ServiceMode(mode),
			Direction:  domain.CorridorDirection(dir),
			Latitude:   lat,
			Longitude:  lng,
			ETASeconds: etaSec,
			SpeedKmh:   speedKmh,
			Platform:   plat,
			ObservedAt: observedAt.UTC(),
		})
	}
	return pings, rows.Err()
}

func (s *Store) UpsertAlert(ctx context.Context, alert domain.CorridorAlert) error {
	const query = `
		INSERT INTO transit.corridor_alerts (
			id, title, description, severity, category, direction, segment, location_label, latitude, longitude, speed_factor, extra_delay_minutes, started_at, expires_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
		ON CONFLICT (id) DO UPDATE SET
			title = EXCLUDED.title,
			description = EXCLUDED.description,
			severity = EXCLUDED.severity,
			category = EXCLUDED.category,
			direction = EXCLUDED.direction,
			segment = EXCLUDED.segment,
			location_label = EXCLUDED.location_label,
			latitude = EXCLUDED.latitude,
			longitude = EXCLUDED.longitude,
			speed_factor = EXCLUDED.speed_factor,
			extra_delay_minutes = EXCLUDED.extra_delay_minutes,
			started_at = EXCLUDED.started_at,
			expires_at = EXCLUDED.expires_at`

	_, err := s.pool.Exec(
		ctx,
		query,
		alert.ID,
		alert.Title,
		alert.Description,
		string(alert.Severity),
		string(alert.Category),
		string(alert.Direction),
		alert.Segment,
		alert.LocationLabel,
		alert.Latitude,
		alert.Longitude,
		alert.SpeedFactor,
		alert.ExtraDelayMinutes,
		alert.StartedAt.UTC(),
		alert.ExpiresAt,
	)
	return err
}

func (s *Store) ListActiveAlerts(ctx context.Context, now time.Time) ([]domain.CorridorAlert, error) {
	const query = `
		SELECT id, title, description, severity, category, direction, segment, location_label, latitude, longitude, speed_factor, extra_delay_minutes, started_at, expires_at
		FROM transit.corridor_alerts
		WHERE expires_at IS NULL OR expires_at > $1
		ORDER BY started_at DESC
		LIMIT 50`

	rows, err := s.pool.Query(ctx, query, now.UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	alerts := make([]domain.CorridorAlert, 0, 8)
	for rows.Next() {
		var (
			a        domain.CorridorAlert
			severity string
			category string
			dir      string
		)
		if err := rows.Scan(
			&a.ID,
			&a.Title,
			&a.Description,
			&severity,
			&category,
			&dir,
			&a.Segment,
			&a.LocationLabel,
			&a.Latitude,
			&a.Longitude,
			&a.SpeedFactor,
			&a.ExtraDelayMinutes,
			&a.StartedAt,
			&a.ExpiresAt,
		); err != nil {
			return nil, err
		}
		a.Severity = domain.AlertSeverity(severity)
		a.Category = domain.AlertCategory(category)
		a.Direction = domain.AlertDirection(dir)
		a.StartedAt = a.StartedAt.UTC()
		alerts = append(alerts, a)
	}
	return alerts, rows.Err()
}
