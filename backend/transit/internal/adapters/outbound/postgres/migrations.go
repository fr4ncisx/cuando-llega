package postgres

import (
	"context"
	_ "embed"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed 001_init.sql
var initSQL string

//go:embed 002_carriers_scale.sql
var carriersScaleSQL string

//go:embed 003_corridor_alerts.sql
var corridorAlertsSQL string

//go:embed 004_breakdown_alert_category.sql
var breakdownAlertCategorySQL string

type slotSpec struct {
	carrier string
	mode    string
	offset  int
}

var (
	peakScheduleSlots = []slotSpec{
		{carrier: "etacer", mode: "direct", offset: 0},
		{carrier: "fluviales", mode: "direct", offset: 10},
		{carrier: "etacer", mode: "route", offset: 20},
		{carrier: "fluviales", mode: "direct", offset: 30},
		{carrier: "etacer", mode: "direct", offset: 40},
		{carrier: "fluviales", mode: "route", offset: 50},
	}
	earlyScheduleSlots = []slotSpec{
		{carrier: "etacer", mode: "direct", offset: 0},
		{carrier: "fluviales", mode: "direct", offset: 20},
		{carrier: "etacer", mode: "route", offset: 40},
	}
	nightScheduleSlots = []slotSpec{
		{carrier: "etacer", mode: "direct", offset: 0},
		{carrier: "fluviales", mode: "direct", offset: 15},
		{carrier: "etacer", mode: "route", offset: 30},
		{carrier: "fluviales", mode: "route", offset: 45},
	}
)

func applySchemaMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	migrations := []struct {
		name string
		sql  string
	}{
		{name: "transit", sql: initSQL},
		{name: "transit carrier scale", sql: carriersScaleSQL},
		{name: "transit corridor alerts", sql: corridorAlertsSQL},
		{name: "transit breakdown alert category", sql: breakdownAlertCategorySQL},
	}
	for _, m := range migrations {
		if _, err := pool.Exec(ctx, m.sql); err != nil {
			return fmt.Errorf("run %s migrations: %w", m.name, err)
		}
	}
	return nil
}

func slotsForHour(hour int) []slotSpec {
	if hour == 5 {
		return earlyScheduleSlots
	}
	if hour >= 21 {
		return nightScheduleSlots
	}
	return peakScheduleSlots
}

func platformForSlot(dir, carrier string) string {
	if dir == "parana_to_santa_fe" {
		if carrier == "etacer" {
			return "04"
		}
		return "07"
	}
	if carrier == "fluviales" {
		return "08"
	}
	return "12"
}

func RunMigrationsAndSeed(ctx context.Context, pool *pgxpool.Pool) error {
	if err := applySchemaMigrations(ctx, pool); err != nil {
		return err
	}

	var count int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM transit.scheduled_services WHERE id LIKE 'sched-v2-%'").Scan(&count); err != nil {
		return fmt.Errorf("count scheduled_services: %w", err)
	}
	if count >= 210 {
		return nil
	}

	return seedScheduledServices(ctx, pool)
}

func seedScheduledServices(ctx context.Context, pool *pgxpool.Pool) error {
	const insertSQL = `
		INSERT INTO transit.scheduled_services (id, carrier, mode, direction, departure_minute_of_day, platform)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (id) DO NOTHING`

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, "DELETE FROM transit.scheduled_services WHERE id LIKE 'sched-%' AND id NOT LIKE 'sched-v2-%'"); err != nil {
		return err
	}

	for _, dir := range []string{"santa_fe_to_parana", "parana_to_santa_fe"} {
		for hour := 5; hour <= 23; hour++ {
			for _, tmpl := range slotsForHour(hour) {
				minute := hour*60 + tmpl.offset
				id := fmt.Sprintf("sched-v2-%s-%s-%s-%04d", dir[:2], tmpl.carrier[:2], tmpl.mode[:1], minute)
				plat := platformForSlot(dir, tmpl.carrier)
				if _, err := tx.Exec(ctx, insertSQL, id, tmpl.carrier, tmpl.mode, dir, minute, plat); err != nil {
					return err
				}
			}
		}
	}
	return tx.Commit(ctx)
}

func resolveDayMinutesWindow(loc *time.Location, from time.Time) (time.Time, int) {
	local := from.In(loc)
	dayStart := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	return dayStart, local.Hour()*60 + local.Minute()
}
