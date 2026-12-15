package domain

import (
	"math"
	"time"
)

func IsDelayThresholdExceeded(nominalSec, effectiveSec int) bool {
	diffSec := effectiveSec - nominalSec
	if diffSec >= 240 {
		return true
	}
	if diffSec >= 180 && nominalSec > 0 && float64(effectiveSec)/float64(nominalSec) >= 1.20 {
		return true
	}
	return false
}

func EstimateCorridorKinematics(
	now time.Time,
	direction CorridorDirection,
	mode ServiceMode,
	progress float64,
	alerts []CorridorAlert,
) KinematicsSample {
	return EstimateCorridorKinematicsForCarrier(now, direction, CarrierEtacer, mode, progress, alerts)
}

func EstimateCorridorKinematicsForCarrier(
	now time.Time,
	direction CorridorDirection,
	carrier Carrier,
	mode ServiceMode,
	progress float64,
	alerts []CorridorAlert,
) KinematicsSample {
	if progress < 0 {
		progress = 0
	}
	if progress > 1 {
		progress = 1
	}

	targetOrigin := TerminalSantaFe
	if direction == DirectionParanaToSantaFe {
		targetOrigin = TerminalParana
	}
	waypoints := ApproachWaypointsForCarrier(targetOrigin, carrier, mode)

	legKm := make([]float64, len(waypoints)-1)
	totalKm := 0.0
	for i := range len(waypoints) - 1 {
		d := HaversineKm(waypoints[i].Latitude, waypoints[i].Longitude, waypoints[i+1].Latitude, waypoints[i+1].Longitude)
		legKm[i] = d
		totalKm += d
	}

	targetKm := progress * totalKm
	peakFactor, baseTraffic := PeakTrafficFactor(now)
	activeAlerts := FilterAlertsForDirection(now, direction, alerts)

	accumKm := 0.0
	currentLat := waypoints[len(waypoints)-1].Latitude
	currentLng := waypoints[len(waypoints)-1].Longitude
	currentSeg := waypoints[len(waypoints)-1].Segment
	currentSpeed := segmentSpeedKmh(currentSeg, mode) * peakFactor

	nominalSec := 0.0
	effectiveSec := 0.0
	worstTraffic := baseTraffic
	seenIncidentSeg := make(map[CorridorSegment]struct{}, 4)

	for i := range legKm {
		legLen := legKm[i]
		legStart := accumKm
		legEnd := accumKm + legLen
		accumKm = legEnd

		if legEnd <= targetKm {
			continue
		}

		seg := waypoints[i].Segment
		fracRemaining := 1.0
		if legStart < targetKm && legLen > 0 {
			fracRemaining = (legEnd - targetKm) / legLen
			posRatio := (targetKm - legStart) / legLen
			currentLat = waypoints[i].Latitude + (waypoints[i+1].Latitude-waypoints[i].Latitude)*posRatio
			currentLng = waypoints[i].Longitude + (waypoints[i+1].Longitude-waypoints[i].Longitude)*posRatio
			currentSeg = seg
		} else if i == 0 && targetKm == 0 {
			currentLat = waypoints[0].Latitude
			currentLng = waypoints[0].Longitude
			currentSeg = seg
		}

		remKm := legLen * fracRemaining
		nomKmh := segmentSpeedKmh(seg, mode)
		incFactor, incExtraMin, incSev := alertImpactForSegment(seg, direction, activeAlerts)
		effKmh := math.Max(10.0, nomKmh*peakFactor*incFactor)

		if legStart <= targetKm && legEnd >= targetKm {
			currentSpeed = effKmh
		}

		nominalSec += (remKm / nomKmh) * 3600.0
		effectiveSec += (remKm / effKmh) * 3600.0

		if _, accounted := seenIncidentSeg[seg]; !accounted && incExtraMin > 0 {
			seenIncidentSeg[seg] = struct{}{}
			effectiveSec += float64(incExtraMin) * 60.0
			if incSev == AlertSevere {
				worstTraffic = TrafficHeavy
			} else if worstTraffic == TrafficNormal {
				worstTraffic = TrafficModerate
			}
		}
		if incFactor < 0.7 && worstTraffic != TrafficHeavy {
			worstTraffic = TrafficHeavy
		}
	}

	nomInt := int(math.Round(nominalSec))
	effInt := int(math.Round(effectiveSec))
	if effInt < 30 && progress < 0.99 {
		effInt = 30
	}
	delayMin := max(0, int(math.Round(float64(effInt-nomInt)/60.0)))
	delayed := IsDelayThresholdExceeded(nomInt, effInt)
	if delayed && worstTraffic == TrafficNormal {
		worstTraffic = TrafficModerate
	}

	return KinematicsSample{
		Latitude:     math.Round(currentLat*100000) / 100000,
		Longitude:    math.Round(currentLng*100000) / 100000,
		SpeedKmh:     math.Round(currentSpeed*10) / 10,
		RemainingSec: effInt,
		NominalSec:   nomInt,
		DelayMinutes: delayMin,
		IsDelayed:    delayed,
		TrafficLevel: worstTraffic,
		Segment:      currentSeg,
		SegmentLabel: SegmentDisplayName(currentSeg),
	}
}

func MatchNearestSegment(direction CorridorDirection, mode ServiceMode, lat, lng float64) CorridorSegment {
	return MatchNearestSegmentForCarrier(direction, CarrierEtacer, mode, lat, lng)
}

func MatchNearestSegmentForCarrier(
	direction CorridorDirection,
	carrier Carrier,
	mode ServiceMode,
	lat, lng float64,
) CorridorSegment {
	targetOrigin := TerminalSantaFe
	if direction == DirectionParanaToSantaFe {
		targetOrigin = TerminalParana
	}
	waypoints := ApproachWaypointsForCarrier(targetOrigin, carrier, mode)
	bestSeg := SegmentRN168
	bestDist := math.MaxFloat64
	for _, wp := range waypoints {
		d := HaversineKm(lat, lng, wp.Latitude, wp.Longitude)
		if d < bestDist {
			bestDist = d
			bestSeg = wp.Segment
		}
	}
	return bestSeg
}

func SegmentOrderFromOrigin(direction CorridorDirection, seg CorridorSegment) int {
	switch direction {
	case DirectionSantaFeToParana:
		switch seg {
		case SegmentAccesoParana:
			return 0
		case SegmentTunel:
			return 1
		case SegmentRN168:
			return 2
		case SegmentPuenteCU:
			return 3
		case SegmentTerminalSF:
			return 4
		}
	default:
		switch seg {
		case SegmentTerminalSF:
			return 0
		case SegmentPuenteCU:
			return 1
		case SegmentRN168:
			return 2
		case SegmentTunel:
			return 3
		case SegmentAccesoParana:
			return 4
		}
	}
	return 2
}

func EvaluateAlertImpactAhead(
	now time.Time,
	direction CorridorDirection,
	vehicleSeg CorridorSegment,
	alerts []CorridorAlert,
) (int, TrafficLevel, bool) {
	vehicleIdx := SegmentOrderFromOrigin(direction, vehicleSeg)
	_, baseTraffic := PeakTrafficFactor(now)
	worstTraffic := baseTraffic
	totalDelayMin := 0

	for _, a := range FilterAlertsForDirection(now, direction, alerts) {
		alertSeg := CorridorSegment(a.Segment)
		alertIdx := SegmentOrderFromOrigin(direction, alertSeg)
		if alertIdx >= vehicleIdx {
			totalDelayMin += a.ExtraDelayMinutes
			if a.Severity == AlertSevere {
				worstTraffic = TrafficHeavy
			} else if worstTraffic == TrafficNormal {
				worstTraffic = TrafficModerate
			}
		}
	}
	return totalDelayMin, worstTraffic, totalDelayMin >= 4
}

func DetectCongestionAlertsFromPings(
	now time.Time,
	direction CorridorDirection,
	pings []TelemetryPing,
	existingAlerts []CorridorAlert,
) []CorridorAlert {
	if len(pings) == 0 {
		return nil
	}
	coveredSegments := make(map[CorridorSegment]struct{}, len(existingAlerts))
	for _, a := range FilterAlertsForDirection(now, direction, existingAlerts) {
		coveredSegments[CorridorSegment(a.Segment)] = struct{}{}
	}

	type segAcc struct {
		count     int
		sumSpeed  float64
		sumExpect float64
		sumLat    float64
		sumLng    float64
	}

	peakFactor, _ := PeakTrafficFactor(now)
	buckets := make(map[CorridorSegment]*segAcc, 4)
	for _, p := range pings {
		if p.Direction != direction || p.SpeedKmh == nil || *p.SpeedKmh <= 0 {
			continue
		}
		seg := MatchNearestSegmentForCarrier(direction, p.Carrier, p.Mode, p.Latitude, p.Longitude)
		if _, covered := coveredSegments[seg]; covered {
			continue
		}
		expected := segmentSpeedKmh(seg, p.Mode) * peakFactor
		if *p.SpeedKmh >= expected*0.48 {
			continue
		}
		acc := buckets[seg]
		if acc == nil {
			acc = &segAcc{}
			buckets[seg] = acc
		}
		acc.count++
		acc.sumSpeed += *p.SpeedKmh
		acc.sumExpect += expected
		acc.sumLat += p.Latitude
		acc.sumLng += p.Longitude
	}

	segmentOrder := []CorridorSegment{SegmentRN168, SegmentTunel, SegmentPuenteCU, SegmentAccesoParana, SegmentTerminalSF}
	out := make([]CorridorAlert, 0, len(buckets))
	for _, seg := range segmentOrder {
		acc := buckets[seg]
		if acc == nil || acc.count == 0 {
			continue
		}
		avgSpeed := acc.sumSpeed / float64(acc.count)
		avgExpect := acc.sumExpect / float64(acc.count)
		sev := AlertModerate
		extraMin := 4
		if avgSpeed < avgExpect*0.30 {
			sev = AlertSevere
			extraMin = 7
		}
		exp := now.UTC().Add(15 * time.Minute)
		out = append(out, CorridorAlert{
			ID:                "auto-congestion-" + string(direction) + "-" + string(seg),
			Title:             "Tránsito lento en " + SegmentDisplayName(seg),
			Description:       "Demora detectada por baja velocidad sostenida en unidades en circulación.",
			Severity:          sev,
			Category:          CategoryTraffic,
			Direction:         AlertDirection(direction),
			Segment:           string(seg),
			LocationLabel:     SegmentDisplayName(seg),
			Latitude:          math.Round((acc.sumLat/float64(acc.count))*100000) / 100000,
			Longitude:         math.Round((acc.sumLng/float64(acc.count))*100000) / 100000,
			SpeedFactor:       0.55,
			ExtraDelayMinutes: extraMin,
			StartedAt:         now.UTC(),
			ExpiresAt:         &exp,
		})
	}
	return out
}
