CREATE TABLE IF NOT EXISTS transit.carriers (
    slug TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    logo_path TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    priority SMALLINT NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO transit.carriers (slug, display_name, logo_path, enabled, priority) VALUES
    ('etacer', 'Etacer', '/logos/etacer.svg', TRUE, 10),
    ('fluviales', 'Fluviales', '/logos/fluviales.svg', TRUE, 20)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE transit.scheduled_services
    DROP CONSTRAINT IF EXISTS scheduled_services_carrier_check;

ALTER TABLE transit.carrier_telemetry_latest
    DROP CONSTRAINT IF EXISTS carrier_telemetry_latest_carrier_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_scheduled_services_carrier'
    ) THEN
        ALTER TABLE transit.scheduled_services
            ADD CONSTRAINT fk_scheduled_services_carrier
            FOREIGN KEY (carrier) REFERENCES transit.carriers(slug) ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_telemetry_latest_carrier'
    ) THEN
        ALTER TABLE transit.carrier_telemetry_latest
            ADD CONSTRAINT fk_telemetry_latest_carrier
            FOREIGN KEY (carrier) REFERENCES transit.carriers(slug) ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_transit_tel_dir_obs_eta
    ON transit.carrier_telemetry_latest (direction, observed_at DESC, eta_seconds ASC);
