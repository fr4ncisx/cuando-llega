CREATE SCHEMA IF NOT EXISTS transit;

CREATE TABLE IF NOT EXISTS transit.scheduled_services (
    id TEXT PRIMARY KEY,
    carrier TEXT NOT NULL CHECK (carrier IN ('etacer', 'fluviales')),
    mode TEXT NOT NULL CHECK (mode IN ('direct', 'route')),
    direction TEXT NOT NULL CHECK (direction IN ('santa_fe_to_parana', 'parana_to_santa_fe')),
    departure_minute_of_day INTEGER NOT NULL CHECK (departure_minute_of_day >= 0 AND departure_minute_of_day < 1440),
    platform TEXT
);

CREATE INDEX IF NOT EXISTS idx_transit_sched_dir_min
    ON transit.scheduled_services (direction, departure_minute_of_day);

CREATE TABLE IF NOT EXISTS transit.carrier_telemetry_latest (
    vehicle_id TEXT PRIMARY KEY,
    carrier TEXT NOT NULL CHECK (carrier IN ('etacer', 'fluviales')),
    mode TEXT NOT NULL CHECK (mode IN ('direct', 'route')),
    direction TEXT NOT NULL CHECK (direction IN ('santa_fe_to_parana', 'parana_to_santa_fe')),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    eta_seconds INTEGER NOT NULL,
    platform TEXT,
    observed_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transit_tel_dir_obs
    ON transit.carrier_telemetry_latest (direction, observed_at DESC);
