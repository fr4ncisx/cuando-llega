package application

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"cuandollega/transit/internal/domain"
	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"
)

type CarrierMode string

const (
	CarrierModeSimulator    CarrierMode = "simulator"
	CarrierModeLive         CarrierMode = "live"
	CarrierModeScheduleOnly CarrierMode = "schedule_only"
)

type TransitService struct {
	clock          domain.Clock
	schedules      ScheduleStore
	telemetry      TelemetryStore
	alerts         AlertStore
	externalAlerts ExternalAlertFeed
	pullClient     CarrierPullClient
	simulator      CarrierPullClient
	cache          SnapshotCache
	mode           CarrierMode
	staleTTLSec    int
	pullTimeout    time.Duration
	snapshotMaxAge time.Duration
	sfGroup        singleflight.Group
}

func (s *TransitService) WithExternalAlertFeed(feed ExternalAlertFeed) *TransitService {
	s.externalAlerts = feed
	return s
}

func NewTransitService(
	clock domain.Clock,
	schedules ScheduleStore,
	telemetry TelemetryStore,
	pullClient CarrierPullClient,
	simulator CarrierPullClient,
	cache SnapshotCache,
	mode CarrierMode,
	staleTTLSec int,
	pullTimeout time.Duration,
	alertStores ...AlertStore,
) *TransitService {
	if staleTTLSec <= 0 {
		staleTTLSec = 90
	}
	if pullTimeout <= 0 {
		pullTimeout = 2500 * time.Millisecond
	}
	var alertStore AlertStore
	if len(alertStores) > 0 {
		alertStore = alertStores[0]
	}
	snapshotTTL := 5 * time.Second
	if mode == CarrierModeSimulator {
		snapshotTTL = 3 * time.Second
	}
	return &TransitService{
		clock:          clock,
		schedules:      schedules,
		telemetry:      telemetry,
		alerts:         alertStore,
		pullClient:     pullClient,
		simulator:      simulator,
		cache:          cache,
		mode:           mode,
		staleTTLSec:    staleTTLSec,
		pullTimeout:    pullTimeout,
		snapshotMaxAge: snapshotTTL,
	}
}

func (s *TransitService) GetNextArrivals(
	ctx context.Context,
	origin domain.TerminalID,
	carrierFilter string,
	modeFilter string,
	limit int,
) (domain.ArrivalsResult, error) {
	_, _, direction, err := domain.ResolveOriginDestination(origin)
	if err != nil {
		return domain.ArrivalsResult{}, err
	}
	if carrierFilter != "" && carrierFilter != "all" {
		if err := domain.ValidateCarrier(domain.Carrier(carrierFilter)); err != nil {
			return domain.ArrivalsResult{}, err
		}
	}
	if modeFilter != "" && modeFilter != "all" {
		if err := domain.ValidateServiceMode(domain.ServiceMode(modeFilter)); err != nil {
			return domain.ArrivalsResult{}, err
		}
	}

	now := s.clock.Now()
	snap := s.cache.Load(direction)
	if snap == nil || now.Sub(snap.FetchedAt) > s.snapshotMaxAge {
		val, sfErr, _ := s.sfGroup.Do(string(direction), func() (any, error) {
			return s.refreshSnapshot(ctx, direction, now)
		})
		if sfErr != nil {
			if snap == nil {
				return domain.ArrivalsResult{}, sfErr
			}
		} else if loaded, ok := val.(*DirectionSnapshot); ok {
			snap = loaded
		}
	}

	if carrierFilter != "" && carrierFilter != "all" {
		if !carrierEnabledInSnapshot(snap.Carriers, domain.Carrier(carrierFilter)) {
			return domain.ArrivalsResult{}, domain.ErrInvalidCarrier
		}
	}

	return domain.SelectFromRanked(
		now,
		snap.FetchedAt,
		s.staleTTLSec,
		origin,
		snap.RankedItems,
		snap.Carriers,
		carrierFilter,
		modeFilter,
		limit,
		snap.Alerts,
	)
}

func (s *TransitService) GetCorridorAlerts(ctx context.Context, originFilter string) (domain.CorridorAlertsResult, error) {
	now := s.clock.Now()
	alerts := s.loadActiveAlerts(ctx, now)
	if originFilter == "" || originFilter == "all" {
		return domain.CorridorAlertsResult{
			ServerTime: now.UTC(),
			Alerts:     alerts,
		}, nil
	}
	_, _, direction, err := domain.ResolveOriginDestination(domain.TerminalID(originFilter))
	if err != nil {
		return domain.CorridorAlertsResult{}, err
	}
	return domain.CorridorAlertsResult{
		ServerTime: now.UTC(),
		Alerts:     domain.FilterAlertsForDirection(now, direction, alerts),
	}, nil
}

func (s *TransitService) IngestBusTelemetry(ctx context.Context, ping domain.TelemetryPing) error {
	if err := domain.ValidateTelemetryPing(ping); err != nil {
		return err
	}
	if err := s.telemetry.UpsertPing(ctx, ping); err != nil {
		return err
	}
	s.cache.Invalidate(ping.Direction)
	return nil
}

func (s *TransitService) IngestBusTelemetryBatch(ctx context.Context, pings []domain.TelemetryPing) error {
	if len(pings) == 0 {
		return nil
	}
	directions := make(map[domain.CorridorDirection]struct{}, 2)
	for _, ping := range pings {
		if err := domain.ValidateTelemetryPing(ping); err != nil {
			return err
		}
		directions[ping.Direction] = struct{}{}
	}
	if err := s.telemetry.UpsertPingsBatch(ctx, pings); err != nil {
		return err
	}
	for dir := range directions {
		s.cache.Invalidate(dir)
	}
	return nil
}

func (s *TransitService) IngestCorridorAlert(ctx context.Context, alert domain.CorridorAlert) error {
	if s.alerts == nil {
		return nil
	}
	if alert.StartedAt.IsZero() {
		alert.StartedAt = s.clock.Now().UTC()
	}
	if err := s.alerts.UpsertAlert(ctx, alert); err != nil {
		return err
	}
	if alert.Direction == domain.AlertDirBoth || alert.Direction == domain.AlertDirSantaFeToParana {
		s.cache.Invalidate(domain.DirectionSantaFeToParana)
	}
	if alert.Direction == domain.AlertDirBoth || alert.Direction == domain.AlertDirParanaToSantaFe {
		s.cache.Invalidate(domain.DirectionParanaToSantaFe)
	}
	return nil
}

func (s *TransitService) HealthFeeds(ctx context.Context) map[domain.Carrier]string {
	now := s.clock.Now()
	carriers, err := s.schedules.ListEnabledCarriers(ctx)
	if err != nil || len(carriers) == 0 {
		carriers = defaultCarriers()
	}

	status := make(map[domain.Carrier]string, len(carriers))
	for _, c := range carriers {
		status[c.Slug] = "fallback"
	}
	if s.mode == CarrierModeScheduleOnly {
		return status
	}
	if s.mode == CarrierModeSimulator {
		for _, c := range carriers {
			status[c.Slug] = "live"
		}
		return status
	}
	for _, dir := range []domain.CorridorDirection{domain.DirectionSantaFeToParana, domain.DirectionParanaToSantaFe} {
		snap := s.cache.Load(dir)
		if snap == nil {
			var refreshErr error
			snap, refreshErr = s.refreshSnapshot(ctx, dir, now)
			if refreshErr != nil {
				continue
			}
		}
		for _, p := range snap.LivePings {
			if now.Sub(p.ObservedAt).Seconds() <= float64(s.staleTTLSec) {
				status[p.Carrier] = "live"
			}
		}
	}
	return status
}

func (s *TransitService) loadActiveAlerts(ctx context.Context, now time.Time) []domain.CorridorAlert {
	out := make([]domain.CorridorAlert, 0, 8)
	seen := make(map[string]struct{}, 8)
	appendUnique := func(items []domain.CorridorAlert) {
		for _, a := range items {
			if _, ok := seen[a.ID]; ok {
				continue
			}
			seen[a.ID] = struct{}{}
			out = append(out, a)
		}
	}

	if s.alerts != nil {
		dbAlerts, err := s.alerts.ListActiveAlerts(ctx, now)
		if err == nil {
			appendUnique(dbAlerts)
		}
	}
	if s.externalAlerts != nil {
		extCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		appendUnique(s.externalAlerts.FetchExternalAlerts(extCtx, now))
		cancel()
	}
	if s.mode == CarrierModeSimulator && s.simulator != nil {
		if alertSim, ok := s.simulator.(AlertSimulator); ok {
			appendUnique(alertSim.FetchAlerts(now))
		}
	}
	for _, dir := range []domain.CorridorDirection{domain.DirectionSantaFeToParana, domain.DirectionParanaToSantaFe} {
		if snap := s.cache.Load(dir); snap != nil && len(snap.LivePings) > 0 {
			appendUnique(domain.DetectCongestionAlertsFromPings(now, dir, snap.LivePings, out))
		}
	}
	slices.SortFunc(out, func(a, b domain.CorridorAlert) int {
		if cmp := b.StartedAt.Compare(a.StartedAt); cmp != 0 {
			return cmp
		}
		return strings.Compare(a.ID, b.ID)
	})
	return out
}

func (s *TransitService) refreshSnapshot(ctx context.Context, direction domain.CorridorDirection, now time.Time) (*DirectionSnapshot, error) {
	carriers, err := s.schedules.ListEnabledCarriers(ctx)
	if err != nil {
		return nil, err
	}
	if len(carriers) == 0 {
		carriers = defaultCarriers()
	}

	schedules, err := s.schedules.ListUpcoming(ctx, direction, now.Add(-1*time.Minute))
	if err != nil {
		return nil, err
	}

	activeAlerts := domain.FilterAlertsForDirection(now, direction, s.loadActiveAlerts(ctx, now))

	var mu sync.Mutex
	livePings := make([]domain.TelemetryPing, 0, 32)
	feedHealthy := make(map[domain.Carrier]bool, len(carriers))
	for _, c := range carriers {
		feedHealthy[c.Slug] = false
	}

	if s.mode == CarrierModeSimulator && s.simulator != nil {
		for _, c := range carriers {
			pings, simErr := s.simulator.FetchPings(ctx, c.Slug, direction, now)
			if simErr == nil {
				livePings = append(livePings, pings...)
				if len(pings) > 0 {
					feedHealthy[c.Slug] = true
				}
			}
		}
	} else if s.mode == CarrierModeLive {
		staleHorizon := time.Duration(s.staleTTLSec) * time.Second
		_, _ = s.telemetry.PruneStalePings(ctx, now.Add(-4*staleHorizon))
		dbPings, dbErr := s.telemetry.ListRecentPings(ctx, direction, now.Add(-staleHorizon))
		if dbErr == nil {
			livePings = append(livePings, dbPings...)
			for _, p := range dbPings {
				feedHealthy[p.Carrier] = true
			}
		}
		if s.pullClient != nil {
			pullCtx, cancel := context.WithTimeout(ctx, s.pullTimeout)
			g, gCtx := errgroup.WithContext(pullCtx)
			for _, carrier := range carriers {
				c := carrier.Slug
				g.Go(func() error {
					pings, pullErr := s.pullClient.FetchPings(gCtx, c, direction, now)
					if pullErr != nil {
						return nil
					}
					mu.Lock()
					livePings = append(livePings, pings...)
					feedHealthy[c] = true
					mu.Unlock()
					return nil
				})
			}
			_ = g.Wait()
			cancel()
		}
	}

	detectedCongestion := domain.DetectCongestionAlertsFromPings(now, direction, livePings, activeAlerts)
	if len(detectedCongestion) > 0 {
		activeAlerts = append(activeAlerts, detectedCongestion...)
	}

	ranked := domain.BuildRankedTimeline(now, direction, s.staleTTLSec, schedules, livePings, activeAlerts)
	snap := &DirectionSnapshot{
		FetchedAt:   now,
		Carriers:    carriers,
		RankedItems: ranked,
		Schedules:   schedules,
		LivePings:   livePings,
		Alerts:      activeAlerts,
		FeedHealthy: feedHealthy,
	}
	s.cache.Store(direction, snap)
	return snap, nil
}

func carrierEnabledInSnapshot(carriers []domain.CarrierSummary, target domain.Carrier) bool {
	for _, c := range carriers {
		if c.Slug == target {
			return true
		}
	}
	return false
}

func defaultCarriers() []domain.CarrierSummary {
	return []domain.CarrierSummary{
		{Slug: domain.CarrierEtacer, DisplayName: "Etacer", LogoPath: "/logos/etacer.svg"},
		{Slug: domain.CarrierFluviales, DisplayName: "Fluviales", LogoPath: "/logos/fluviales.svg"},
	}
}
