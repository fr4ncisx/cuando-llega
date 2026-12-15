package carriers

import (
	"context"
	"sync"
	"testing"
	"time"

	"cuandollega/transit/internal/domain"
)

func fleetsDiffer(a, b []domain.TelemetryPing) bool {
	if len(a) != len(b) {
		return true
	}
	for i := range a {
		if a[i].VehicleID != b[i].VehicleID || a[i].Latitude != b[i].Latitude {
			return true
		}
	}
	return false
}

func anyUnitMoved(prev, next []domain.TelemetryPing) bool {
	for _, p0 := range prev {
		for _, p1 := range next {
			if p0.VehicleID == p1.VehicleID && (p0.Latitude != p1.Latitude || p0.Longitude != p1.Longitude) {
				return true
			}
		}
	}
	return false
}

func TestStochasticSimulator_VariesFleetAndMovesOverTime(t *testing.T) {
	t0 := time.Date(2026, 12, 8, 14, 0, 0, 0, time.UTC)
	simA := NewSimulatorAdapterWithSeed(101)
	simB := NewSimulatorAdapterWithSeed(202)

	pingsA, err := simA.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, t0)
	if err != nil {
		t.Fatalf("FetchPings A failed: %v", err)
	}
	pingsB, err := simB.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, t0)
	if err != nil {
		t.Fatalf("FetchPings B failed: %v", err)
	}

	if len(pingsA) < 3 || len(pingsA) > 5 {
		t.Fatalf("expected fleet size between 3 and 5, got %d", len(pingsA))
	}
	if len(pingsB) < 3 || len(pingsB) > 5 {
		t.Fatalf("expected fleet size between 3 and 5, got %d", len(pingsB))
	}
	if !fleetsDiffer(pingsA, pingsB) {
		t.Fatalf("expected different seeds to produce distinct fleet configurations")
	}

	pingsA1, err := simA.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, t0.Add(20*time.Second))
	if err != nil {
		t.Fatalf("FetchPings A+20s failed: %v", err)
	}
	if !anyUnitMoved(pingsA, pingsA1) {
		t.Fatalf("expected at least one unit to change coordinates over 20s")
	}
}

func inspectAlertsForStep(t *testing.T, alerts []domain.CorridorAlert, seenSegments map[string]bool) *domain.CorridorAlert {
	t.Helper()
	generalCount := 0
	var activeBreakdown *domain.CorridorAlert
	for i := range alerts {
		a := alerts[i]
		seenSegments[a.Segment] = true
		if a.Category == domain.CategoryBreakdown {
			activeBreakdown = &a
			if a.SpeedFactor != 0.85 {
				t.Fatalf("expected breakdown speed factor 0.85, got %.2f", a.SpeedFactor)
			}
			continue
		}
		generalCount++
	}
	if generalCount > maxActiveIncidents {
		t.Fatalf("expected at most %d general incidents, got %d", maxActiveIncidents, generalCount)
	}
	return activeBreakdown
}

func assertUnitAbsentFromPings(t *testing.T, alertID string, pings []domain.TelemetryPing) {
	t.Helper()
	for _, p := range pings {
		if len(alertID) > len(p.VehicleID) && alertID[len(alertID)-len(p.VehicleID):] == p.VehicleID {
			t.Fatalf("broken-down unit %s should be removed immediately from active pings", p.VehicleID)
		}
	}
}

func fetchAllCorridorPings(sim *SimulatorAdapter, now time.Time) ([]domain.TelemetryPing, bool) {
	pingsSF, _ := sim.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, now)
	pingsPR, _ := sim.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionParanaToSantaFe, now)
	pingsFL, _ := sim.FetchPings(context.Background(), domain.CarrierFluviales, domain.DirectionSantaFeToParana, now)
	pingsFLR, _ := sim.FetchPings(context.Background(), domain.CarrierFluviales, domain.DirectionParanaToSantaFe, now)

	all := make([]domain.TelemetryPing, 0, len(pingsSF)+len(pingsPR)+len(pingsFL)+len(pingsFLR))
	all = append(all, pingsSF...)
	all = append(all, pingsPR...)
	all = append(all, pingsFL...)
	all = append(all, pingsFLR...)
	healthyCounts := len(pingsSF) >= 3 && len(pingsPR) >= 3 && len(pingsFL) >= 3 && len(pingsFLR) >= 3
	return all, healthyCounts
}

func TestStochasticSimulator_IncidentLifecycleAndBreakdownReplacement(t *testing.T) {
	t0 := time.Date(2026, 12, 8, 15, 0, 0, 0, time.UTC)
	sim := NewSimulatorAdapterWithSeed(777)

	seenSegments := make(map[string]bool)
	seenBreakdown := false
	breakdownRemovedUnit := ""
	replacementObserved := false

	cursor := t0
	for range 360 {
		cursor = cursor.Add(30 * time.Second)
		activeBreakdown := inspectAlertsForStep(t, sim.FetchAlerts(cursor), seenSegments)
		allPings, healthyCounts := fetchAllCorridorPings(sim, cursor)

		if activeBreakdown != nil {
			seenBreakdown = true
			if breakdownRemovedUnit == "" {
				assertUnitAbsentFromPings(t, activeBreakdown.ID, allPings)
				breakdownRemovedUnit = activeBreakdown.ID
			}
		}
		if breakdownRemovedUnit != "" && healthyCounts {
			replacementObserved = true
		}
	}

	if !seenBreakdown {
		t.Fatalf("expected at least one engine breakdown event over 3 hours of simulation")
	}
	if !replacementObserved {
		t.Fatalf("expected fleet size to recover via replacement dispatch after breakdown")
	}
	if len(seenSegments) < 3 {
		t.Fatalf("expected incidents across multiple corridor segments, got %v", seenSegments)
	}
}

func TestStochasticSimulator_ConcurrentAccess(t *testing.T) {
	sim := NewSimulatorAdapterWithSeed(99)
	t0 := time.Date(2026, 12, 8, 16, 0, 0, 0, time.UTC)

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func(offset int) {
			defer wg.Done()
			now := t0.Add(time.Duration(offset*10) * time.Second)
			_ = sim.FetchAlerts(now)
			_, _ = sim.FetchPings(context.Background(), domain.CarrierEtacer, domain.DirectionSantaFeToParana, now)
			_, _ = sim.FetchPings(context.Background(), domain.CarrierFluviales, domain.DirectionParanaToSantaFe, now)
		}(i)
	}
	wg.Wait()
}
