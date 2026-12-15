package domain

import (
	"errors"
	"math"
	"sort"
	"time"
)

const (
	MinCorridorLat = -31.80
	MaxCorridorLat = -31.55
	MinCorridorLng = -60.75
	MaxCorridorLng = -60.45
	MaxETASeconds  = 14400
	MaxResultLimit = 20
)

var (
	ErrInvalidOrigin      = errors.New("invalid origin terminal")
	ErrInvalidCarrier     = errors.New("invalid carrier")
	ErrInvalidServiceMode = errors.New("invalid service mode")
	ErrInvalidDirection   = errors.New("invalid corridor direction")
	ErrOutOfCorridor      = errors.New("coordinates outside santa fe parana corridor")
	ErrInvalidETA         = errors.New("eta seconds out of allowed bounds")
	ErrInvalidVehicleID   = errors.New("vehicle id must be 1..32 characters")
)

func ResolveOriginDestination(origin TerminalID) (TerminalID, TerminalID, CorridorDirection, error) {
	switch origin {
	case TerminalSantaFe:
		return TerminalSantaFe, TerminalParana, DirectionSantaFeToParana, nil
	case TerminalParana:
		return TerminalParana, TerminalSantaFe, DirectionParanaToSantaFe, nil
	default:
		return "", "", "", ErrInvalidOrigin
	}
}

func ValidateCarrier(c Carrier) error {
	s := string(c)
	if len(s) < 2 || len(s) > 32 {
		return ErrInvalidCarrier
	}
	for i := 0; i < len(s); i++ {
		ch := s[i]
		isLower := ch >= 'a' && ch <= 'z'
		isDigit := ch >= '0' && ch <= '9'
		isSep := ch == '-' || ch == '_'
		if i == 0 && !isLower && !isDigit {
			return ErrInvalidCarrier
		}
		if !isLower && !isDigit && !isSep {
			return ErrInvalidCarrier
		}
	}
	return nil
}

func ValidateServiceMode(m ServiceMode) error {
	if m != ServiceModeDirect && m != ServiceModeRoute {
		return ErrInvalidServiceMode
	}
	return nil
}

func ValidateDirection(d CorridorDirection) error {
	if d != DirectionSantaFeToParana && d != DirectionParanaToSantaFe {
		return ErrInvalidDirection
	}
	return nil
}

func ValidateTelemetryPing(p TelemetryPing) error {
	if len(p.VehicleID) == 0 || len(p.VehicleID) > 32 {
		return ErrInvalidVehicleID
	}
	if err := ValidateCarrier(p.Carrier); err != nil {
		return err
	}
	if err := ValidateServiceMode(p.Mode); err != nil {
		return err
	}
	if err := ValidateDirection(p.Direction); err != nil {
		return err
	}
	if p.Latitude < MinCorridorLat || p.Latitude > MaxCorridorLat || p.Longitude < MinCorridorLng || p.Longitude > MaxCorridorLng {
		return ErrOutOfCorridor
	}
	if p.ETASeconds < 0 || p.ETASeconds > MaxETASeconds {
		return ErrInvalidETA
	}
	if p.SpeedKmh != nil && (*p.SpeedKmh < 0 || *p.SpeedKmh > 130) {
		return ErrInvalidETA
	}
	return nil
}

func BuildRankedTimeline(
	now time.Time,
	direction CorridorDirection,
	ttlSeconds int,
	schedules []ScheduledService,
	live []TelemetryPing,
	alerts ...[]CorridorAlert,
) []ArrivalItem {
	var activeAlerts []CorridorAlert
	if len(alerts) > 0 {
		activeAlerts = FilterAlertsForDirection(now, direction, alerts[0])
	}
	_, defaultTraffic := PeakTrafficFactor(now)

	items := make([]ArrivalItem, 0, len(schedules)+len(live))
	liveMatchedKeys := make(map[string]struct{}, len(live))

	for _, ping := range live {
		if ping.Direction != direction {
			continue
		}
		ageSeconds := int(math.Max(0, math.Round(now.Sub(ping.ObservedAt).Seconds())))
		if ageSeconds > ttlSeconds {
			continue
		}
		estArrival := ping.ObservedAt.Add(time.Duration(ping.ETASeconds) * time.Second)
		remainingSeconds := estArrival.Sub(now).Seconds()
		if remainingSeconds < -60 {
			continue
		}
		etaMinutes := int(math.Max(0, math.Round(remainingSeconds/60)))
		ageCopy := ageSeconds
		vid := ping.VehicleID
		lat := ping.Latitude
		lng := ping.Longitude
		seg := MatchNearestSegmentForCarrier(direction, ping.Carrier, ping.Mode, lat, lng)
		segLabel := ping.SegmentLabel
		if segLabel == "" {
			segLabel = SegmentDisplayName(seg)
		}

		traffic := ping.TrafficLevel
		if traffic == "" {
			traffic = defaultTraffic
		}
		delayMin := ping.DelayMinutes
		isDelayed := ping.IsDelayed || delayMin >= 4
		if !ping.IsDelayed && delayMin == 0 && len(activeAlerts) > 0 {
			aheadDelay, aheadTraffic, aheadDelayed := EvaluateAlertImpactAhead(now, direction, seg, activeAlerts)
			if aheadDelay > 0 {
				delayMin = aheadDelay
				isDelayed = aheadDelayed
				estArrival = estArrival.Add(time.Duration(aheadDelay) * time.Minute)
				etaMinutes = int(math.Max(0, math.Round(estArrival.Sub(now).Seconds()/60)))
				traffic = aheadTraffic
			}
		}

		items = append(items, ArrivalItem{
			ID:                   "live-" + string(ping.Carrier) + "-" + ping.VehicleID,
			VehicleID:            &vid,
			Carrier:              ping.Carrier,
			Mode:                 ping.Mode,
			ETAMinutes:           etaMinutes,
			ScheduledTime:        estArrival.Truncate(time.Minute),
			EstimatedArrivalTime: estArrival.UTC(),
			PrecisionSource:      PrecisionLiveGPS,
			ConfidenceSecondsAgo: &ageCopy,
			Platform:             ping.Platform,
			Latitude:             &lat,
			Longitude:            &lng,
			SpeedKmh:             ping.SpeedKmh,
			TrafficLevel:         traffic,
			DelayMinutes:         delayMin,
			IsDelayed:            isDelayed,
			SegmentLabel:         &segLabel,
		})
		liveMatchedKeys[string(ping.Carrier)+":"+string(ping.Mode)+":"+estArrival.Format("15:04")] = struct{}{}
	}

	for _, sched := range schedules {
		if sched.Direction != direction {
			continue
		}
		key := string(sched.Carrier) + ":" + string(sched.Mode) + ":" + sched.ScheduledTime.Format("15:04")
		if _, exists := liveMatchedKeys[key]; exists {
			continue
		}
		remainingSeconds := sched.ScheduledTime.Sub(now).Seconds()
		if remainingSeconds < 0 {
			continue
		}
		etaMinutes := int(math.Min(240, math.Max(0, math.Round(remainingSeconds/60))))
		items = append(items, ArrivalItem{
			ID:                   sched.ID,
			Carrier:              sched.Carrier,
			Mode:                 sched.Mode,
			ETAMinutes:           etaMinutes,
			ScheduledTime:        sched.ScheduledTime.UTC(),
			EstimatedArrivalTime: sched.ScheduledTime.UTC(),
			PrecisionSource:      PrecisionScheduleFallback,
			ConfidenceSecondsAgo: nil,
			Platform:             sched.Platform,
			TrafficLevel:         defaultTraffic,
			DelayMinutes:         0,
			IsDelayed:            false,
		})
	}

	sort.SliceStable(items, func(i, j int) bool {
		return items[i].EstimatedArrivalTime.Before(items[j].EstimatedArrivalTime)
	})

	bucketCounts := make(map[string]int, 8)
	bounded := make([]ArrivalItem, 0, min(len(items), 120))
	for _, item := range items {
		bucketKey := string(item.Carrier) + ":" + string(item.Mode)
		if bucketCounts[bucketKey] >= MaxResultLimit {
			continue
		}
		bucketCounts[bucketKey]++
		bounded = append(bounded, item)
		if len(bounded) >= 120 {
			break
		}
	}
	return bounded
}

func SelectFromRanked(
	now time.Time,
	snapshotFetchedAt time.Time,
	ttlSeconds int,
	origin TerminalID,
	ranked []ArrivalItem,
	carriers []CarrierSummary,
	carrierFilter string,
	modeFilter string,
	limit int,
	alerts ...[]CorridorAlert,
) (ArrivalsResult, error) {
	resolvedOrigin, destination, direction, err := ResolveOriginDestination(origin)
	if err != nil {
		return ArrivalsResult{}, err
	}
	if limit <= 0 || limit > MaxResultLimit {
		limit = 6
	}

	elapsedSec := 0
	if !snapshotFetchedAt.IsZero() && now.After(snapshotFetchedAt) {
		elapsedSec = int(now.Sub(snapshotFetchedAt).Seconds())
	}

	selected := make([]ArrivalItem, 0, limit)
	liveCount := 0
	fallbackCount := 0

	for _, item := range ranked {
		if !matchesFilters(item.Carrier, item.Mode, carrierFilter, modeFilter) {
			continue
		}
		remainingSeconds := item.EstimatedArrivalTime.Sub(now).Seconds()
		if remainingSeconds < -60 {
			continue
		}
		adjusted := item
		adjusted.ETAMinutes = int(math.Min(240, math.Max(0, math.Round(remainingSeconds/60))))
		if adjusted.TrafficLevel == "" {
			adjusted.TrafficLevel = TrafficNormal
		}
		if item.ConfidenceSecondsAgo != nil {
			updatedAge := *item.ConfidenceSecondsAgo + elapsedSec
			ageCopy := updatedAge
			adjusted.ConfidenceSecondsAgo = &ageCopy
			if updatedAge > ttlSeconds {
				adjusted.PrecisionSource = PrecisionScheduleFallback
				adjusted.Latitude = nil
				adjusted.Longitude = nil
				adjusted.SpeedKmh = nil
			}
		}
		if adjusted.PrecisionSource == PrecisionLiveGPS {
			liveCount++
		} else {
			fallbackCount++
		}
		selected = append(selected, adjusted)
		if len(selected) >= limit {
			break
		}
	}

	feedMode := FeedScheduleOnly
	if liveCount > 0 && fallbackCount == 0 {
		feedMode = FeedLive
	} else if liveCount > 0 && fallbackCount > 0 {
		feedMode = FeedMixed
	}

	outAlerts := []CorridorAlert{}
	if len(alerts) > 0 {
		outAlerts = FilterAlertsForDirection(now, direction, alerts[0])
	}

	terms := CanonicalTerminalsCoordinates()
	routes := BuildRoutesForOrigin(resolvedOrigin, carriers, carrierFilter, modeFilter)

	return ArrivalsResult{
		ServerTime:  now.UTC(),
		Origin:      resolvedOrigin,
		Destination: destination,
		FeedMode:    feedMode,
		Carriers:    carriers,
		Terminals:   &terms,
		Routes:      routes,
		Alerts:      outAlerts,
		Items:       selected,
	}, nil
}

func MergeScheduleAndLive(
	now time.Time,
	origin TerminalID,
	ttlSeconds int,
	schedules []ScheduledService,
	live []TelemetryPing,
	carrierFilter string,
	modeFilter string,
	limit int,
) (ArrivalsResult, error) {
	_, _, direction, err := ResolveOriginDestination(origin)
	if err != nil {
		return ArrivalsResult{}, err
	}
	ranked := BuildRankedTimeline(now, direction, ttlSeconds, schedules, live)
	return SelectFromRanked(now, now, ttlSeconds, origin, ranked, nil, carrierFilter, modeFilter, limit)
}

func matchesFilters(c Carrier, m ServiceMode, carrierFilter, modeFilter string) bool {
	if carrierFilter != "" && carrierFilter != "all" && string(c) != carrierFilter {
		return false
	}
	if modeFilter != "" && modeFilter != "all" && string(m) != modeFilter {
		return false
	}
	return true
}
