package application

import (
	"context"
	"time"

	"cuandollega/transit/internal/domain"
)

type ScheduleStore interface {
	ListEnabledCarriers(ctx context.Context) ([]domain.CarrierSummary, error)
	ListUpcoming(ctx context.Context, direction domain.CorridorDirection, from time.Time) ([]domain.ScheduledService, error)
}

type TelemetryStore interface {
	UpsertPing(ctx context.Context, ping domain.TelemetryPing) error
	UpsertPingsBatch(ctx context.Context, pings []domain.TelemetryPing) error
	ListRecentPings(ctx context.Context, direction domain.CorridorDirection, since time.Time) ([]domain.TelemetryPing, error)
	PruneStalePings(ctx context.Context, olderThan time.Time) (int64, error)
}

type AlertStore interface {
	UpsertAlert(ctx context.Context, alert domain.CorridorAlert) error
	ListActiveAlerts(ctx context.Context, now time.Time) ([]domain.CorridorAlert, error)
}

type CarrierPullClient interface {
	FetchPings(ctx context.Context, carrier domain.Carrier, direction domain.CorridorDirection, now time.Time) ([]domain.TelemetryPing, error)
}

type AlertSimulator interface {
	FetchAlerts(now time.Time) []domain.CorridorAlert
}

type ExternalAlertFeed interface {
	FetchExternalAlerts(ctx context.Context, now time.Time) []domain.CorridorAlert
}

type DirectionSnapshot struct {
	FetchedAt   time.Time
	Carriers    []domain.CarrierSummary
	RankedItems []domain.ArrivalItem
	Schedules   []domain.ScheduledService
	LivePings   []domain.TelemetryPing
	Alerts      []domain.CorridorAlert
	FeedHealthy map[domain.Carrier]bool
}

type SnapshotCache interface {
	Load(direction domain.CorridorDirection) *DirectionSnapshot
	Store(direction domain.CorridorDirection, snapshot *DirectionSnapshot)
	Invalidate(direction domain.CorridorDirection)
}
