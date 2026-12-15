package domain

import (
	_ "embed"
	"encoding/json"
	"math"
	"time"
)

//go:embed corridor_routes.json
var embeddedRoutesJSON []byte

var (
	terminalSantaFeCoords = [2]float64{-31.64319, -60.70057}
	terminalParanaCoords  = [2]float64{-31.73929, -60.51785}
	embeddedRoutes        = loadEmbeddedRoutes()
)

func loadEmbeddedRoutes() map[string][]RouteWaypoint {
	raw := make(map[string][][2]float64, 6)
	if err := json.Unmarshal(embeddedRoutesJSON, &raw); err != nil {
		return nil
	}
	parsed := make(map[string][]RouteWaypoint, len(raw))
	for key, coords := range raw {
		wps := make([]RouteWaypoint, 0, len(coords))
		for _, pt := range coords {
			wps = append(wps, RouteWaypoint{
				Latitude:  pt[0],
				Longitude: pt[1],
				Segment:   classifyCorridorSegment(pt[0], pt[1]),
			})
		}
		parsed[key] = wps
	}
	if sfRoute, ok := parsed["direct_santa_fe_to_parana"]; ok && len(sfRoute) >= 2 {
		terminalSantaFeCoords = [2]float64{sfRoute[0].Latitude, sfRoute[0].Longitude}
		last := sfRoute[len(sfRoute)-1]
		terminalParanaCoords = [2]float64{last.Latitude, last.Longitude}
	}
	return parsed
}

func classifyCorridorSegment(lat, lng float64) CorridorSegment {
	switch {
	case lng < -60.6832:
		return SegmentTerminalSF
	case lng < -60.6640:
		return SegmentPuenteCU
	case lat < -31.7128:
		return SegmentAccesoParana
	case lng > -60.5100:
		return SegmentTunel
	default:
		return SegmentRN168
	}
}

func CanonicalTerminalsCoordinates() TerminalsCoordinates {
	return TerminalsCoordinates{
		SantaFe: terminalSantaFeCoords,
		Parana:  terminalParanaCoords,
	}
}

type RouteWaypoint struct {
	Latitude  float64
	Longitude float64
	Segment   CorridorSegment
}

type SegmentInfo struct {
	ID            CorridorSegment
	Label         string
	BaseDirectKmh float64
	BaseRouteKmh  float64
}

type KinematicsSample struct {
	Latitude        float64
	Longitude       float64
	SpeedKmh        float64
	RemainingSec    int
	NominalSec      int
	DelayMinutes    int
	IsDelayed       bool
	TrafficLevel    TrafficLevel
	Segment         CorridorSegment
	SegmentLabel    string
}

var cordobaLocation = loadCordobaLocation()

func loadCordobaLocation() *time.Location {
	loc, err := time.LoadLocation("America/Argentina/Cordoba")
	if err != nil {
		return time.FixedZone("ART", -3*3600)
	}
	return loc
}

var segmentCatalog = map[CorridorSegment]SegmentInfo{
	SegmentTerminalSF: {
		ID:            SegmentTerminalSF,
		Label:         "Terminal Santa Fe y Av. Alem",
		BaseDirectKmh: 34,
		BaseRouteKmh:  26,
	},
	SegmentPuenteCU: {
		ID:            SegmentPuenteCU,
		Label:         "Puente Colgante y Ciudad Univ.",
		BaseDirectKmh: 46,
		BaseRouteKmh:  30,
	},
	SegmentRN168: {
		ID:            SegmentRN168,
		Label:         "Ruta Nacional 168 (La Guardia)",
		BaseDirectKmh: 76,
		BaseRouteKmh:  58,
	},
	SegmentTunel: {
		ID:            SegmentTunel,
		Label:         "Túnel Subfluvial",
		BaseDirectKmh: 56,
		BaseRouteKmh:  54,
	},
	SegmentAccesoParana: {
		ID:            SegmentAccesoParana,
		Label:         "Acceso Este y Terminal Paraná",
		BaseDirectKmh: 34,
		BaseRouteKmh:  27,
	},
}

func ApproachWaypointsForCarrier(origin TerminalID, carrier Carrier, mode ServiceMode) []RouteWaypoint {
	travelDir := "parana_to_santa_fe"
	if origin == TerminalParana {
		travelDir = "santa_fe_to_parana"
	}
	routeKey := "direct_" + travelDir
	if mode == ServiceModeRoute {
		if carrier == CarrierFluviales {
			routeKey = "fluviales_route_" + travelDir
		} else {
			routeKey = "etacer_route_" + travelDir
		}
	}
	if wps, ok := embeddedRoutes[routeKey]; ok && len(wps) >= 2 {
		out := make([]RouteWaypoint, len(wps))
		copy(out, wps)
		return out
	}
	return []RouteWaypoint{
		{Latitude: terminalParanaCoords[0], Longitude: terminalParanaCoords[1], Segment: SegmentAccesoParana},
		{Latitude: terminalSantaFeCoords[0], Longitude: terminalSantaFeCoords[1], Segment: SegmentTerminalSF},
	}
}

func ApproachWaypoints(origin TerminalID, mode ServiceMode) []RouteWaypoint {
	return ApproachWaypointsForCarrier(origin, CarrierEtacer, mode)
}

func BuildRoutesForOrigin(
	origin TerminalID,
	carriers []CarrierSummary,
	carrierFilter string,
	modeFilter string,
) []CorridorRoute {
	list := carriers
	if len(list) == 0 {
		list = []CarrierSummary{
			{Slug: CarrierEtacer, DisplayName: "Etacer", LogoPath: "/logos/etacer.svg"},
			{Slug: CarrierFluviales, DisplayName: "Fluviales", LogoPath: "/logos/fluviales.svg"},
		}
	}
	modes := []ServiceMode{ServiceModeDirect, ServiceModeRoute}
	out := make([]CorridorRoute, 0, len(list)*2)
	for _, c := range list {
		if carrierFilter != "" && carrierFilter != "all" && string(c.Slug) != carrierFilter {
			continue
		}
		for _, m := range modes {
			if modeFilter != "" && modeFilter != "all" && string(m) != modeFilter {
				continue
			}
			wps := ApproachWaypointsForCarrier(origin, c.Slug, m)
			path := make([][2]float64, 0, len(wps))
			for _, wp := range wps {
				path = append(path, [2]float64{wp.Latitude, wp.Longitude})
			}
			out = append(out, CorridorRoute{
				Carrier: c.Slug,
				Mode:    m,
				Path:    path,
			})
		}
	}
	return out
}

func HaversineKm(lat1, lng1, lat2, lng2 float64) float64 {
	const earthRadiusKm = 6371.0
	rad := math.Pi / 180.0
	dLat := (lat2 - lat1) * rad
	dLng := (lng2 - lng1) * rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return earthRadiusKm * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))
}

func PeakTrafficFactor(at time.Time) (float64, TrafficLevel) {
	local := at.In(cordobaLocation)
	minuteOfDay := local.Hour()*60 + local.Minute()
	switch {
	case (minuteOfDay >= 7*60 && minuteOfDay <= 9*60+15) ||
		(minuteOfDay >= 12*60 && minuteOfDay <= 14*60) ||
		(minuteOfDay >= 17*60+30 && minuteOfDay <= 20*60):
		return 0.78, TrafficModerate
	case minuteOfDay >= 6*60 && minuteOfDay < 21*60+30:
		return 0.90, TrafficNormal
	default:
		return 1.0, TrafficNormal
	}
}

func AlertAppliesToDirection(alertAlertDir AlertDirection, dir CorridorDirection) bool {
	if alertAlertDir == AlertDirBoth || alertAlertDir == "" {
		return true
	}
	return string(alertAlertDir) == string(dir)
}

func segmentSpeedKmh(seg CorridorSegment, mode ServiceMode) float64 {
	info, ok := segmentCatalog[seg]
	if !ok {
		return 45
	}
	if mode == ServiceModeRoute {
		return info.BaseRouteKmh
	}
	return info.BaseDirectKmh
}

func SegmentDisplayName(seg CorridorSegment) string {
	if info, ok := segmentCatalog[seg]; ok {
		return info.Label
	}
	return "Corredor Santa Fe - Paraná"
}

func FilterAlertsForDirection(now time.Time, direction CorridorDirection, alerts []CorridorAlert) []CorridorAlert {
	out := make([]CorridorAlert, 0, len(alerts))
	for _, a := range alerts {
		if a.ExpiresAt != nil && now.After(*a.ExpiresAt) {
			continue
		}
		if AlertAppliesToDirection(a.Direction, direction) {
			out = append(out, a)
		}
	}
	return out
}

func alertImpactForSegment(
	seg CorridorSegment,
	direction CorridorDirection,
	alerts []CorridorAlert,
) (float64, int, AlertSeverity) {
	factor := 1.0
	extraDelayMin := 0
	worstSev := AlertInfo
	for _, a := range alerts {
		if !AlertAppliesToDirection(a.Direction, direction) {
			continue
		}
		if a.Segment != string(seg) {
			continue
		}
		if a.SpeedFactor > 0 && a.SpeedFactor < factor {
			factor = a.SpeedFactor
		}
		extraDelayMin += a.ExtraDelayMinutes
		if a.Severity == AlertSevere {
			worstSev = AlertSevere
		} else if a.Severity == AlertModerate && worstSev != AlertSevere {
			worstSev = AlertModerate
		}
	}
	return factor, extraDelayMin, worstSev
}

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
