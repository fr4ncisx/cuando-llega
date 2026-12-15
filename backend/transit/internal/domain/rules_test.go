package domain

import (
	"testing"
	"time"
)

func TestResolveOriginDestination(t *testing.T) {
	orig, dest, dir, err := ResolveOriginDestination(TerminalSantaFe)
	if err != nil || orig != TerminalSantaFe || dest != TerminalParana || dir != DirectionSantaFeToParana {
		t.Fatalf("unexpected resolution for santa_fe: %v %v %v %v", orig, dest, dir, err)
	}
	orig, dest, dir, err = ResolveOriginDestination(TerminalParana)
	if err != nil || orig != TerminalParana || dest != TerminalSantaFe || dir != DirectionParanaToSantaFe {
		t.Fatalf("unexpected resolution for parana: %v %v %v %v", orig, dest, dir, err)
	}
	if _, _, _, err := ResolveOriginDestination("rosario"); err == nil {
		t.Fatal("expected error for unsupported origin")
	}
}

func TestValidateTelemetryPingBoundingBox(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	valid := TelemetryPing{
		VehicleID:  "ET-101",
		Carrier:    CarrierEtacer,
		Mode:       ServiceModeDirect,
		Direction:  DirectionSantaFeToParana,
		Latitude:   -31.648,
		Longitude:  -60.701,
		ETASeconds: 420,
		ObservedAt: now,
	}
	if err := ValidateTelemetryPing(valid); err != nil {
		t.Fatalf("expected valid corridor ping, got %v", err)
	}
	outOfBounds := valid
	outOfBounds.Latitude = -34.603
	if err := ValidateTelemetryPing(outOfBounds); err != ErrOutOfCorridor {
		t.Fatalf("expected ErrOutOfCorridor, got %v", err)
	}
}

func TestMergeScheduleAndLiveTTLAndSorting(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	platform := "14"
	live := []TelemetryPing{
		{
			VehicleID:  "ET-FRESH",
			Carrier:    CarrierEtacer,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.65,
			Longitude:  -60.68,
			ETASeconds: 600,
			Platform:   &platform,
			ObservedAt: now.Add(-89 * time.Second),
		},
		{
			VehicleID:  "FL-STALE",
			Carrier:    CarrierFluviales,
			Mode:       ServiceModeRoute,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.65,
			Longitude:  -60.68,
			ETASeconds: 300,
			ObservedAt: now.Add(-91 * time.Second),
		},
	}
	schedules := []ScheduledService{
		{
			ID:            "sched-fl-1",
			Carrier:       CarrierFluviales,
			Mode:          ServiceModeRoute,
			Direction:     DirectionSantaFeToParana,
			ScheduledTime: now.Add(5 * time.Minute),
		},
		{
			ID:            "sched-other-dir",
			Carrier:       CarrierEtacer,
			Mode:          ServiceModeDirect,
			Direction:     DirectionParanaToSantaFe,
			ScheduledTime: now.Add(2 * time.Minute),
		},
	}

	res, err := MergeScheduleAndLive(now, TerminalSantaFe, 90, schedules, live, "all", "all", 6)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.FeedMode != FeedMixed {
		t.Fatalf("expected mixed feed mode, got %s", res.FeedMode)
	}
	if len(res.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(res.Items))
	}
	if res.Items[0].ID != "sched-fl-1" || res.Items[0].PrecisionSource != PrecisionScheduleFallback {
		t.Fatalf("expected earliest fallback schedule first, got %+v", res.Items[0])
	}
	if res.Items[1].ID != "live-etacer-ET-FRESH" || res.Items[1].PrecisionSource != PrecisionLiveGPS {
		t.Fatalf("expected fresh live ping second, got %+v", res.Items[1])
	}
	if res.Items[1].ConfidenceSecondsAgo == nil || *res.Items[1].ConfidenceSecondsAgo != 89 {
		t.Fatalf("expected 89s confidence age, got %v", res.Items[1].ConfidenceSecondsAgo)
	}
}

func TestDynamicCarrierSlugAnd600VehicleBucketFairness(t *testing.T) {
	if err := ValidateCarrier("expreso_litoral"); err != nil {
		t.Fatalf("expected valid carrier slug, got %v", err)
	}
	if err := ValidateCarrier("Bad Carrier!"); err != ErrInvalidCarrier {
		t.Fatalf("expected ErrInvalidCarrier, got %v", err)
	}

	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	live := make([]TelemetryPing, 0, 600)
	for i := range 590 {
		live = append(live, TelemetryPing{
			VehicleID:  "ET-" + string(rune('A'+(i%26))) + string(rune('0'+(i%10))) + string(rune('a'+((i/10)%26))),
			Carrier:    CarrierEtacer,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.65,
			Longitude:  -60.68,
			ETASeconds: 60 + i*5,
			ObservedAt: now.Add(-10 * time.Second),
		})
	}
	for i := range 10 {
		live = append(live, TelemetryPing{
			VehicleID:  "EX-" + string(rune('0'+i)),
			Carrier:    "expreso_litoral",
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.66,
			Longitude:  -60.67,
			ETASeconds: 3600 + i*60,
			ObservedAt: now.Add(-10 * time.Second),
		})
	}

	ranked := BuildRankedTimeline(now, DirectionSantaFeToParana, 90, nil, live)
	res, err := SelectFromRanked(now, now, 90, TerminalSantaFe, ranked, []CarrierSummary{
		{Slug: CarrierEtacer, DisplayName: "Etacer", LogoPath: "/logos/etacer.svg"},
		{Slug: "expreso_litoral", DisplayName: "Expreso Litoral", LogoPath: "/logos/fluviales.svg"},
	}, "expreso_litoral", "all", 6)
	if err != nil {
		t.Fatalf("unexpected select error: %v", err)
	}
	if len(res.Items) != 6 || res.Items[0].Carrier != "expreso_litoral" {
		t.Fatalf("expected 6 items preserved for minority carrier under 600-vehicle load, got %d (%+v)", len(res.Items), res.Items)
	}
}

func BenchmarkSelectFromRanked_600Vehicles(b *testing.B) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	live := make([]TelemetryPing, 0, 600)
	for i := range 600 {
		carrier := CarrierEtacer
		if i%2 == 1 {
			carrier = CarrierFluviales
		}
		live = append(live, TelemetryPing{
			VehicleID:  "BUS-" + string(rune('A'+(i%26))) + "-" + time.Duration(i).String(),
			Carrier:    carrier,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.65,
			Longitude:  -60.68,
			ETASeconds: 120 + (i%120)*15,
			ObservedAt: now.Add(-5 * time.Second),
		})
	}
	ranked := BuildRankedTimeline(now, DirectionSantaFeToParana, 90, nil, live)
	for b.Loop() {
		if _, err := SelectFromRanked(now, now, 90, TerminalSantaFe, ranked, nil, "fluviales", "direct", 6); err != nil {
			b.Fatal(err)
		}
	}
}

func TestCorridorKinematicsAndIncidentDelayThreshold(t *testing.T) {
	offPeak := time.Date(2026, 12, 8, 6, 0, 0, 0, time.UTC)
	rushHour := time.Date(2026, 12, 8, 11, 30, 0, 0, time.UTC)

	clearRun := EstimateCorridorKinematics(offPeak, DirectionSantaFeToParana, ServiceModeDirect, 0.25, nil)
	if clearRun.IsDelayed || clearRun.SpeedKmh <= 0 || clearRun.RemainingSec <= 0 {
		t.Fatalf("expected fluid clear corridor kinematics, got %+v", clearRun)
	}

	rn168Accident := []CorridorAlert{
		{
			ID:                "alert-rn168-test",
			Title:             "Accidente en Ruta Nacional 168",
			Description:       "Reducción de calzada altura La Guardia",
			Severity:          AlertSevere,
			Category:          CategoryAccident,
			Direction:         AlertDirBoth,
			Segment:           string(SegmentRN168),
			LocationLabel:     "RN 168 km 14",
			Latitude:          -31.656,
			Longitude:         -60.618,
			SpeedFactor:       0.32,
			ExtraDelayMinutes: 7,
			StartedAt:         rushHour.Add(-15 * time.Minute),
		},
	}

	upstreamAffected := EstimateCorridorKinematics(rushHour, DirectionSantaFeToParana, ServiceModeDirect, 0.18, rn168Accident)
	if !upstreamAffected.IsDelayed || upstreamAffected.DelayMinutes < 4 || upstreamAffected.TrafficLevel != TrafficHeavy {
		t.Fatalf("expected bus upstream of RN 168 accident to be marked delayed and heavy traffic, got %+v", upstreamAffected)
	}

	downstreamCleared := EstimateCorridorKinematics(offPeak, DirectionSantaFeToParana, ServiceModeDirect, 0.90, rn168Accident)
	if downstreamCleared.IsDelayed {
		t.Fatalf("expected bus already past RN 168 to avoid accident delay, got %+v", downstreamCleared)
	}
	if IsDelayThresholdExceeded(180, 240) {
		t.Fatalf("expected 1-minute variance on short remaining segment not to flag delayed")
	}
	if !IsDelayThresholdExceeded(600, 780) {
		t.Fatalf("expected 3-minute (+30%%) delay to exceed threshold")
	}
}

func TestSelectFromRankedClearsCoordinatesWhenTelemetryGoesStale(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	speed := 54.0
	ranked := BuildRankedTimeline(now, DirectionSantaFeToParana, 90, nil, []TelemetryPing{
		{
			VehicleID:  "ET-MAP-1",
			Carrier:    CarrierEtacer,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.655,
			Longitude:  -60.625,
			ETASeconds: 600,
			SpeedKmh:   &speed,
			ObservedAt: now.Add(-10 * time.Second),
		},
	})

	res, err := SelectFromRanked(now.Add(100*time.Second), now, 90, TerminalSantaFe, ranked, nil, "all", "all", 6)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Items) != 1 || res.Items[0].PrecisionSource != PrecisionScheduleFallback || res.Items[0].Latitude != nil || res.Items[0].SpeedKmh != nil {
		t.Fatalf("expected stale item to degrade and drop map coordinates, got %+v", res.Items)
	}
}

func TestEmbeddedRoadRoutesAndTerminalPrecision(t *testing.T) {
	terms := CanonicalTerminalsCoordinates()
	sfDistKm := HaversineKm(terms.SantaFe[0], terms.SantaFe[1], -31.64325, -60.70030)
	paDistKm := HaversineKm(terms.Parana[0], terms.Parana[1], -31.73955, -60.51791)
	if sfDistKm > 0.1 || paDistKm > 0.1 {
		t.Fatalf("expected terminal coords within 100m of real OSM terminals, got sf=%.3fkm pa=%.3fkm", sfDistKm, paDistKm)
	}

	etacerDirect := ApproachWaypointsForCarrier(TerminalSantaFe, CarrierEtacer, ServiceModeDirect)
	etacerRoute := ApproachWaypointsForCarrier(TerminalSantaFe, CarrierEtacer, ServiceModeRoute)
	fluvialesRoute := ApproachWaypointsForCarrier(TerminalSantaFe, CarrierFluviales, ServiceModeRoute)
	if len(etacerDirect) < 80 || len(etacerRoute) < 100 || len(fluvialesRoute) < 100 {
		t.Fatalf("expected dense OSRM geometries, got direct=%d etacer=%d fluviales=%d", len(etacerDirect), len(etacerRoute), len(fluvialesRoute))
	}
	diverged := false
	for i := range min(len(etacerRoute), len(fluvialesRoute)) {
		if etacerRoute[i].Latitude != fluvialesRoute[i].Latitude || etacerRoute[i].Longitude != fluvialesRoute[i].Longitude {
			diverged = true
			break
		}
	}
	if !diverged {
		t.Fatalf("expected etacer and fluviales route paths to diverge in urban approach")
	}
	for _, wp := range etacerDirect {
		if wp.Longitude >= -60.676 && wp.Longitude <= -60.671 && wp.Latitude < -31.6414 {
			t.Fatalf("expected route to cross Viaducto Oroño, not Puente Colgante: %+v", wp)
		}
	}

	routes := BuildRoutesForOrigin(TerminalParana, []CarrierSummary{
		{Slug: CarrierEtacer, DisplayName: "Etacer", LogoPath: "/logos/etacer.svg"},
		{Slug: CarrierFluviales, DisplayName: "Fluviales", LogoPath: "/logos/fluviales.svg"},
		{Slug: "expreso_litoral", DisplayName: "Expreso Litoral", LogoPath: "/logos/fluviales.svg"},
	}, "all", "all")
	if len(routes) != 6 {
		t.Fatalf("expected 6 routes for 3 carriers x 2 modes, got %d", len(routes))
	}
}

func TestDetectCongestionAlertsFromPings(t *testing.T) {
	now := time.Date(2026, 12, 8, 6, 0, 0, 0, time.UTC)
	slow := 18.0
	fast := 74.0
	pings := []TelemetryPing{
		{
			VehicleID:  "ET-SLOW",
			Carrier:    CarrierEtacer,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.64352,
			Longitude:  -60.62412,
			ETASeconds: 900,
			SpeedKmh:   &slow,
			ObservedAt: now,
		},
		{
			VehicleID:  "FL-FAST",
			Carrier:    CarrierFluviales,
			Mode:       ServiceModeDirect,
			Direction:  DirectionSantaFeToParana,
			Latitude:   -31.69035,
			Longitude:  -60.50587,
			ETASeconds: 500,
			SpeedKmh:   &fast,
			ObservedAt: now,
		},
	}

	detected := DetectCongestionAlertsFromPings(now, DirectionSantaFeToParana, pings, nil)
	if len(detected) != 1 || detected[0].Segment != string(SegmentRN168) || detected[0].Category != CategoryTraffic {
		t.Fatalf("expected auto congestion alert on RN168, got %+v", detected)
	}

	covered := DetectCongestionAlertsFromPings(now, DirectionSantaFeToParana, pings, detected)
	if len(covered) != 0 {
		t.Fatalf("expected no duplicate congestion alert when segment already covered, got %+v", covered)
	}
}
