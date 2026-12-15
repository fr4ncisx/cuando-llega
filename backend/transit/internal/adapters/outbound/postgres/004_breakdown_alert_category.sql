ALTER TABLE transit.corridor_alerts
    DROP CONSTRAINT IF EXISTS corridor_alerts_category_check;

ALTER TABLE transit.corridor_alerts
    ADD CONSTRAINT corridor_alerts_category_check
    CHECK (category IN ('accident', 'roadwork', 'weather', 'traffic', 'breakdown'));
