ALTER TABLE telemetry_auth.bug_reports
    DROP CONSTRAINT IF EXISTS bug_reports_route_check;

ALTER TABLE telemetry_auth.bug_reports
    ADD CONSTRAINT bug_reports_route_check
    CHECK (route IN ('/', '/schedules', '/map', '/alerts', '/info', '/privacy', '/developers', '/report'));
