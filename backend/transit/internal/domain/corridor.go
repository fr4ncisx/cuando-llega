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
