CREATE TABLE IF NOT EXISTS telemetry_auth.bug_reports (
    id BIGSERIAL PRIMARY KEY,
    report_code VARCHAR(24) NOT NULL UNIQUE,
    client_hash CHAR(64) NOT NULL REFERENCES telemetry_auth.client_instances(client_hash) ON DELETE CASCADE,
    app_version VARCHAR(32) NOT NULL,
    category VARCHAR(24) NOT NULL CHECK (category IN ('schedules', 'map', 'alerts', 'ui', 'other')),
    description VARCHAR(500) NOT NULL CHECK (char_length(description) BETWEEN 10 AND 500),
    route VARCHAR(32) NOT NULL CHECK (route IN ('/', '/schedules', '/map', '/alerts', '/privacy', '/developers', '/report')),
    browser_family VARCHAR(24) NOT NULL CHECK (browser_family IN ('chrome', 'safari', 'firefox', 'edge', 'other')),
    os_family VARCHAR(24) NOT NULL CHECK (os_family IN ('android', 'ios', 'windows', 'macos', 'linux', 'other')),
    device_form_factor VARCHAR(16) NOT NULL CHECK (device_form_factor IN ('mobile', 'tablet', 'desktop')),
    ip_hash CHAR(64) NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bug_reports_created_at
    ON telemetry_auth.bug_reports (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bug_reports_client_hash
    ON telemetry_auth.bug_reports (client_hash, created_at DESC);
