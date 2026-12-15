ALTER TABLE transit.carrier_telemetry_latest
    ADD COLUMN IF NOT EXISTS speed_kmh DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS transit.corridor_alerts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'moderate', 'severe')),
    category TEXT NOT NULL CHECK (category IN ('accident', 'roadwork', 'weather', 'traffic')),
    direction TEXT NOT NULL CHECK (direction IN ('both', 'santa_fe_to_parana', 'parana_to_santa_fe')),
    segment TEXT NOT NULL,
    location_label TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    extra_delay_minutes INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_transit_alerts_active
    ON transit.corridor_alerts (expires_at, started_at DESC);
