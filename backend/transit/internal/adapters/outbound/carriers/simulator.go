package carriers

import (
	"context"
	"fmt"
	"math"
	"math/rand/v2"
	"sync"
	"time"

	"cuandollega/transit/internal/domain"
)

const (
	corridorMetersApprox = 28500.0
	maxActiveIncidents   = 3
	maxActiveBreakdowns  = 2
)

type incidentTemplate struct {
	title             string
	description       string
	severity          domain.AlertSeverity
	category          domain.AlertCategory
	segment           domain.CorridorSegment
	locationLabel     string
	latitude          float64
	longitude         float64
	speedFactor       float64
	extraDelayMinutes int
}

var corridorIncidentTemplates = []incidentTemplate{
	{
		title:             "Congestión en salida de Terminal Santa Fe",
		description:       "Tránsito lento sobre Av. Alem y acceso a terminal por alto volumen de micros y particulares.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryTraffic,
		segment:           domain.SegmentTerminalSF,
		locationLabel:     "Av. Alem y Terminal de Ómnibus Santa Fe",
		latitude:          -31.64580,
		longitude:         -60.69709,
		speedFactor:       0.62,
		extraDelayMinutes: 3,
	},
	{
		title:             "Obras viales en zona Puente Colgante",
		description:       "Reducción de calzada en inmediaciones de Ciudad Universitaria. Circulación asistida.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryRoadwork,
		segment:           domain.SegmentPuenteCU,
		locationLabel:     "Puente Colgante / Ciudad Universitaria",
		latitude:          -31.64158,
		longitude:         -60.67100,
		speedFactor:       0.65,
		extraDelayMinutes: 3,
	},
	{
		title:             "Ráfagas intensas sobre Puente Colgante",
		description:       "Vientos fuertes y visibilidad reducida en el cruce de la Laguna Setúbal.",
		severity:          domain.AlertInfo,
		category:          domain.CategoryWeather,
		segment:           domain.SegmentPuenteCU,
		locationLabel:     "Puente Colgante Ing. Marcial Candioti",
		latitude:          -31.64188,
		longitude:         -60.67512,
		speedFactor:       0.78,
		extraDelayMinutes: 2,
	},
	{
		title:             "Accidente en Ruta Nacional 168",
		description:       "Siniestro vial con reducción de un carril altura Colastiné / La Guardia. Circulación lenta.",
		severity:          domain.AlertSevere,
		category:          domain.CategoryAccident,
		segment:           domain.SegmentRN168,
		locationLabel:     "RN 168 km 14 (La Guardia - Colastiné)",
		latitude:          -31.64352,
		longitude:         -60.62412,
		speedFactor:       0.34,
		extraDelayMinutes: 6,
	},
	{
		title:             "Bancos de niebla en RN 168",
		description:       "Visibilidad reducida en zona de bañados entre La Guardia y el Túnel Subfluvial.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryWeather,
		segment:           domain.SegmentRN168,
		locationLabel:     "RN 168 tramo La Guardia - Túnel",
		latitude:          -31.68037,
		longitude:         -60.56556,
		speedFactor:       0.68,
		extraDelayMinutes: 4,
	},
	{
		title:             "Mantenimiento en Túnel Subfluvial",
		description:       "Control de velocidad asistido en ingreso lado Paraná. Prever demoras leves.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryRoadwork,
		segment:           domain.SegmentTunel,
		locationLabel:     "Túnel Subfluvial Uranga - Sylvestre Begnis",
		latitude:          -31.70194,
		longitude:         -60.50373,
		speedFactor:       0.74,
		extraDelayMinutes: 3,
	},
	{
		title:             "Demora en peaje Túnel Subfluvial",
		description:       "Fila de vehículos pesados en cabina de peaje del enlace interprovincial.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryTraffic,
		segment:           domain.SegmentTunel,
		locationLabel:     "Peaje Túnel Subfluvial",
		latitude:          -31.68752,
		longitude:         -60.50898,
		speedFactor:       0.66,
		extraDelayMinutes: 4,
	},
	{
		title:             "Siniestro menor en Acceso Paraná",
		description:       "Colisión leve sobre Av. Almafuerte con desvío parcial de carril.",
		severity:          domain.AlertSevere,
		category:          domain.CategoryAccident,
		segment:           domain.SegmentAccesoParana,
		locationLabel:     "Acceso Túnel / Av. Almafuerte, Paraná",
		latitude:          -31.72333,
		longitude:         -60.51307,
		speedFactor:       0.42,
		extraDelayMinutes: 5,
	},
	{
		title:             "Repavimentación en Acceso Paraná",
		description:       "Trabajos de bacheo en ingreso a Terminal de Paraná. Tránsito alternado.",
		severity:          domain.AlertInfo,
		category:          domain.CategoryRoadwork,
		segment:           domain.SegmentAccesoParana,
		locationLabel:     "Av. Ramírez y Acceso Terminal Paraná",
		latitude:          -31.73349,
		longitude:         -60.51611,
		speedFactor:       0.76,
		extraDelayMinutes: 2,
	},
}

var vehicleIDPools = map[domain.Carrier][]string{
	domain.CarrierEtacer:    {"ET-204", "ET-219", "ET-265", "ET-318", "ET-342", "ET-390", "ET-411", "ET-456", "ET-529", "ET-580", "ET-612", "ET-648"},
	domain.CarrierFluviales: {"FL-109", "FL-145", "FL-210", "FL-280", "FL-334", "FL-412", "FL-490", "FL-518", "FL-577", "FL-624", "FL-671", "FL-705"},
}

type fleetKey struct {
	carrier   domain.Carrier
	direction domain.CorridorDirection
}

type simUnit struct {
	id                string
	mode              domain.ServiceMode
	progress          float64
	speedMultiplier   float64
	terminalHoldUntil time.Time
}

type pendingReplacement struct {
	key     fleetKey
	mode    domain.ServiceMode
	spawnAt time.Time
}

type SimulatorAdapter struct {
	deterministic bool

	mu                 sync.Mutex
	rng                *rand.Rand
	initialized        bool
	lastTick           time.Time
	nextIncidentSpawn  time.Time
	incidentSeq        int
	alerts             []domain.CorridorAlert
	fleets             map[fleetKey][]*simUnit
	replacements       []pendingReplacement
}

func NewSimulatorAdapter() *SimulatorAdapter {
	return NewSimulatorAdapterWithSeed(uint64(time.Now().UnixNano()))
}

func NewSimulatorAdapterWithSeed(seed uint64) *SimulatorAdapter {
	return &SimulatorAdapter{
		rng:    rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15)),
		fleets: make(map[fleetKey][]*simUnit, 4),
	}
}

func NewDeterministicSimulatorAdapter() *SimulatorAdapter {
	return &SimulatorAdapter{
		deterministic: true,
	}
}

func (s *SimulatorAdapter) FetchAlerts(now time.Time) []domain.CorridorAlert {
	if s.deterministic {
		return s.deterministicAlerts(now)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.advanceLocked(now)
	out := make([]domain.CorridorAlert, len(s.alerts))
	copy(out, s.alerts)
	return out
}

func (s *SimulatorAdapter) FetchPings(
	_ context.Context,
	carrier domain.Carrier,
	direction domain.CorridorDirection,
	now time.Time,
) ([]domain.TelemetryPing, error) {
	if carrier != domain.CarrierEtacer && carrier != domain.CarrierFluviales {
		return nil, nil
	}
	if s.deterministic {
		return s.deterministicPings(carrier, direction, now), nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.advanceLocked(now)

	units := s.fleets[fleetKey{carrier: carrier, direction: direction}]
	pings := make([]domain.TelemetryPing, 0, len(units))
	baseObserved := now.UTC().Add(-time.Duration(2+s.rng.IntN(6)) * time.Second)
	plat := platformFor(carrier, direction)

	for _, u := range units {
		kin := domain.EstimateCorridorKinematicsForCarrier(now, direction, carrier, u.mode, u.progress, s.alerts)
		effectiveSpeed := math.Round(kin.SpeedKmh*u.speedMultiplier*10) / 10
		if !u.terminalHoldUntil.IsZero() && now.Before(u.terminalHoldUntil) {
			effectiveSpeed = 0
		}
		etaSec := kin.RemainingSec + 4
		if u.speedMultiplier > 0.2 {
			etaSec = int(math.Round(float64(kin.RemainingSec)/u.speedMultiplier)) + 4
		}
		if !u.terminalHoldUntil.IsZero() && now.Before(u.terminalHoldUntil) {
			etaSec += int(u.terminalHoldUntil.Sub(now).Seconds())
		}

		extraSpeedDelayMin := 0
		if u.speedMultiplier < 0.88 && etaSec > kin.RemainingSec+4 {
			extraSpeedDelayMin = int(math.Round(float64(etaSec-kin.RemainingSec-4) / 60.0))
		}
		totalDelayMin := kin.DelayMinutes + extraSpeedDelayMin
		unitPlat := plat
		pings = append(pings, domain.TelemetryPing{
			VehicleID:    u.id,
			Carrier:      carrier,
			Mode:         u.mode,
			Direction:    direction,
			Latitude:     kin.Latitude,
			Longitude:    kin.Longitude,
			ETASeconds:   etaSec,
			SpeedKmh:     &effectiveSpeed,
			TrafficLevel: kin.TrafficLevel,
			DelayMinutes: totalDelayMin,
			IsDelayed:    kin.IsDelayed || totalDelayMin >= 3,
			SegmentLabel: kin.SegmentLabel,
			Platform:     &unitPlat,
			ObservedAt:   baseObserved,
		})
	}

	return pings, nil
}

func (s *SimulatorAdapter) advanceLocked(now time.Time) {
	now = now.UTC()
	if !s.initialized {
		s.initLocked(now)
		return
	}
	if !now.After(s.lastTick) {
		return
	}

	totalDelta := now.Sub(s.lastTick)
	if totalDelta > 30*time.Minute {
		totalDelta = 30 * time.Minute
	}

	const maxStep = 15 * time.Second
	cursor := s.lastTick
	remaining := totalDelta
	for remaining > 0 {
		step := remaining
		if step > maxStep {
			step = maxStep
		}
		cursor = cursor.Add(step)
		s.stepLocked(cursor, step)
		remaining -= step
	}
	s.lastTick = now
}

func (s *SimulatorAdapter) initLocked(now time.Time) {
	s.initialized = true
	s.lastTick = now

	initialIncidents := s.rng.IntN(maxActiveIncidents + 1)
	for i := 0; i < initialIncidents; i++ {
		s.spawnIncidentLocked(now, true)
	}
	s.nextIncidentSpawn = now.Add(time.Duration(90+s.rng.IntN(180)) * time.Second)

	carriers := []domain.Carrier{domain.CarrierEtacer, domain.CarrierFluviales}
	dirs := []domain.CorridorDirection{domain.DirectionSantaFeToParana, domain.DirectionParanaToSantaFe}
	for _, c := range carriers {
		pool := s.shuffledPool(c)
		poolIdx := 0
		for _, d := range dirs {
			poolIdx = s.initDirectionFleetLocked(c, d, pool, poolIdx)
		}
	}
}

func (s *SimulatorAdapter) initDirectionFleetLocked(
	carrier domain.Carrier,
	direction domain.CorridorDirection,
	pool []string,
	poolIdx int,
) int {
	count := min(3+s.rng.IntN(3), len(pool)-poolIdx)
	units := make([]*simUnit, 0, count)
	baseSlice := 0.86 / float64(count)
	for i := 0; i < count; i++ {
		jitter := (s.rng.Float64() - 0.5) * baseSlice * 0.65
		prog := clampProgress(0.06 + float64(i)*baseSlice + jitter)
		units = append(units, &simUnit{
			id:              pool[poolIdx],
			mode:            s.pickInitialModeLocked(i),
			progress:        prog,
			speedMultiplier: 0.86 + s.rng.Float64()*0.28,
		})
		poolIdx++
	}
	s.fleets[fleetKey{carrier: carrier, direction: direction}] = units
	return poolIdx
}

func (s *SimulatorAdapter) pickInitialModeLocked(index int) domain.ServiceMode {
	mode := domain.ServiceModeDirect
	if index%2 == 1 {
		mode = domain.ServiceModeRoute
	}
	if s.rng.Float64() >= 0.25 {
		return mode
	}
	if mode == domain.ServiceModeDirect {
		return domain.ServiceModeRoute
	}
	return domain.ServiceModeDirect
}

func (s *SimulatorAdapter) stepLocked(now time.Time, dt time.Duration) {
	s.expireAlertsLocked(now)
	s.processReplacementsLocked(now)

	generalCount := s.countAlertsLocked(false)
	breakdownCount := s.countAlertsLocked(true)

	if !now.Before(s.nextIncidentSpawn) {
		if generalCount < maxActiveIncidents && s.rng.Float64() < 0.68 {
			s.spawnIncidentLocked(now, false)
		}
		s.nextIncidentSpawn = now.Add(time.Duration(120+s.rng.IntN(240)) * time.Second)
	}

	dtSec := dt.Seconds()
	breakdownProb := 0.008 * (dtSec / 60.0)
	for key, units := range s.fleets {
		var surviving []*simUnit
		surviving, breakdownCount = s.stepFleetLocked(now, dtSec, breakdownProb, key, units, breakdownCount)
		s.fleets[key] = surviving
	}
}

func (s *SimulatorAdapter) stepFleetLocked(
	now time.Time,
	dtSec float64,
	breakdownProb float64,
	key fleetKey,
	units []*simUnit,
	breakdownCount int,
) ([]*simUnit, int) {
	surviving := make([]*simUnit, 0, len(units))
	for _, u := range units {
		if !u.terminalHoldUntil.IsZero() && now.Before(u.terminalHoldUntil) {
			surviving = append(surviving, u)
			continue
		}
		u.terminalHoldUntil = time.Time{}

		kin := domain.EstimateCorridorKinematicsForCarrier(now, key.direction, key.carrier, u.mode, u.progress, s.alerts)
		if s.shouldTriggerBreakdownLocked(u, len(units), breakdownCount, breakdownProb) {
			s.triggerBreakdownLocked(now, key, u, kin)
			breakdownCount++
			continue
		}

		s.advanceUnitLocked(now, dtSec, u, kin)
		surviving = append(surviving, u)
	}
	return surviving, breakdownCount
}

func (s *SimulatorAdapter) shouldTriggerBreakdownLocked(
	u *simUnit,
	fleetLen int,
	breakdownCount int,
	breakdownProb float64,
) bool {
	return breakdownCount < maxActiveBreakdowns &&
		fleetLen > 1 &&
		u.progress >= 0.12 && u.progress <= 0.88 &&
		s.rng.Float64() < breakdownProb
}

func (s *SimulatorAdapter) advanceUnitLocked(now time.Time, dtSec float64, u *simUnit, kin domain.KinematicsSample) {
	drift := (s.rng.Float64() - 0.5) * 0.04 * (dtSec / 15.0)
	u.speedMultiplier = clampFloat(u.speedMultiplier+drift, 0.80, 1.20)
	metersPerSec := (kin.SpeedKmh * u.speedMultiplier) / 3.6
	u.progress += (metersPerSec * dtSec) / corridorMetersApprox
	if u.progress < 0.96 {
		return
	}
	u.progress = 0.05 + s.rng.Float64()*0.03
	u.speedMultiplier = 0.86 + s.rng.Float64()*0.28
	if s.rng.Float64() < 0.45 {
		u.terminalHoldUntil = now.Add(time.Duration(30+s.rng.IntN(150)) * time.Second)
	}
}

func (s *SimulatorAdapter) expireAlertsLocked(now time.Time) {
	kept := s.alerts[:0]
	for _, a := range s.alerts {
		if a.ExpiresAt != nil && !now.Before(*a.ExpiresAt) {
			continue
		}
		kept = append(kept, a)
	}
	s.alerts = kept
}

func (s *SimulatorAdapter) processReplacementsLocked(now time.Time) {
	kept := s.replacements[:0]
	for _, rep := range s.replacements {
		if now.Before(rep.spawnAt) {
			kept = append(kept, rep)
			continue
		}
		units := s.fleets[rep.key]
		if len(units) >= 5 {
			continue
		}
		nextID := s.pickUnusedVehicleIDLocked(rep.key)
		s.fleets[rep.key] = append(units, &simUnit{
			id:              nextID,
			mode:            rep.mode,
			progress:        0.05,
			speedMultiplier: 0.94 + s.rng.Float64()*0.18,
		})
	}
	s.replacements = kept
}

func (s *SimulatorAdapter) triggerBreakdownLocked(
	now time.Time,
	key fleetKey,
	u *simUnit,
	kin domain.KinematicsSample,
) {
	s.incidentSeq++
	duration := time.Duration(10+s.rng.IntN(9)) * time.Minute
	expires := now.Add(duration).Truncate(time.Second)

	alertDir := domain.AlertDirSantaFeToParana
	if key.direction == domain.DirectionParanaToSantaFe {
		alertDir = domain.AlertDirParanaToSantaFe
	}

	s.alerts = append(s.alerts, domain.CorridorAlert{
		ID:                fmt.Sprintf("sim-breakdown-%d-%s", s.incidentSeq, u.id),
		Title:             fmt.Sprintf("Avería de motor en unidad %s", u.id),
		Description:       fmt.Sprintf("Coche detenido por falla mecánica en %s. Servicio retirado de circulación y unidad de reemplazo en camino.", kin.SegmentLabel),
		Severity:          domain.AlertModerate,
		Category:          domain.CategoryBreakdown,
		Direction:         alertDir,
		Segment:           string(kin.Segment),
		LocationLabel:     kin.SegmentLabel,
		Latitude:          kin.Latitude,
		Longitude:         kin.Longitude,
		SpeedFactor:       0.85,
		ExtraDelayMinutes: 3,
		StartedAt:         now.Truncate(time.Second),
		ExpiresAt:         &expires,
	})

	replaceDelay := time.Duration(2+s.rng.IntN(3)) * time.Minute
	s.replacements = append(s.replacements, pendingReplacement{
		key:     key,
		mode:    u.mode,
		spawnAt: now.Add(replaceDelay),
	})
}

func (s *SimulatorAdapter) spawnIncidentLocked(now time.Time, initial bool) {
	tmpl := corridorIncidentTemplates[s.rng.IntN(len(corridorIncidentTemplates))]
	s.incidentSeq++

	durationMin := 5 + s.rng.IntN(21)
	started := now
	if initial {
		started = now.Add(-time.Duration(1+s.rng.IntN(6)) * time.Minute)
	}
	expires := started.Add(time.Duration(durationMin) * time.Minute).Truncate(time.Second)
	if !expires.After(now) {
		expires = now.Add(5 * time.Minute).Truncate(time.Second)
	}

	dir := domain.AlertDirBoth
	switch s.rng.IntN(3) {
	case 1:
		dir = domain.AlertDirSantaFeToParana
	case 2:
		dir = domain.AlertDirParanaToSantaFe
	}

	latJitter := (s.rng.Float64() - 0.5) * 0.0022
	lngJitter := (s.rng.Float64() - 0.5) * 0.0028

	s.alerts = append(s.alerts, domain.CorridorAlert{
		ID:                fmt.Sprintf("sim-incident-%d-%s", s.incidentSeq, tmpl.segment),
		Title:             tmpl.title,
		Description:       tmpl.description,
		Severity:          tmpl.severity,
		Category:          tmpl.category,
		Direction:         dir,
		Segment:           string(tmpl.segment),
		LocationLabel:     tmpl.locationLabel,
		Latitude:          tmpl.latitude + latJitter,
		Longitude:         tmpl.longitude + lngJitter,
		SpeedFactor:       tmpl.speedFactor,
		ExtraDelayMinutes: tmpl.extraDelayMinutes,
		StartedAt:         started.Truncate(time.Second),
		ExpiresAt:         &expires,
	})
}

func (s *SimulatorAdapter) countAlertsLocked(onlyBreakdowns bool) int {
	count := 0
	for _, a := range s.alerts {
		isBreakdown := a.Category == domain.CategoryBreakdown
		if isBreakdown == onlyBreakdowns {
			count++
		}
	}
	return count
}

func (s *SimulatorAdapter) shuffledPool(carrier domain.Carrier) []string {
	src := vehicleIDPools[carrier]
	pool := make([]string, len(src))
	copy(pool, src)
	s.rng.Shuffle(len(pool), func(i, j int) {
		pool[i], pool[j] = pool[j], pool[i]
	})
	return pool
}

func (s *SimulatorAdapter) collectUsedVehicleIDsLocked(carrier domain.Carrier) map[string]struct{} {
	used := make(map[string]struct{}, 12)
	for k, units := range s.fleets {
		if k.carrier != carrier {
			continue
		}
		for _, u := range units {
			used[u.id] = struct{}{}
		}
	}
	for _, a := range s.alerts {
		if a.Category != domain.CategoryBreakdown {
			continue
		}
		s.markAlertVehicleUsed(carrier, a.ID, used)
	}
	return used
}

func (s *SimulatorAdapter) markAlertVehicleUsed(carrier domain.Carrier, alertID string, used map[string]struct{}) {
	for _, id := range vehicleIDPools[carrier] {
		if len(alertID) > len(id) && alertID[len(alertID)-len(id):] == id {
			used[id] = struct{}{}
		}
	}
}

func (s *SimulatorAdapter) pickUnusedVehicleIDLocked(key fleetKey) string {
	used := s.collectUsedVehicleIDsLocked(key.carrier)
	for _, id := range s.shuffledPool(key.carrier) {
		if _, ok := used[id]; !ok {
			return id
		}
	}
	return fmt.Sprintf("%s-R%d", string(key.carrier)[:2], 10+s.rng.IntN(89))
}

func (s *SimulatorAdapter) deterministicAlerts(now time.Time) []domain.CorridorAlert {
	started := now.UTC().Add(-22 * time.Minute).Truncate(time.Minute)
	expires := now.UTC().Add(90 * time.Minute).Truncate(time.Minute)
	return []domain.CorridorAlert{
		{
			ID:                "sim-alert-rn168-accident",
			Title:             "Accidente en Ruta Nacional 168",
			Description:       "Siniestro vial con reducción de un carril altura Colastiné / La Guardia. Circulación lenta y demoras de 6 a 8 minutos.",
			Severity:          domain.AlertSevere,
			Category:          domain.CategoryAccident,
			Direction:         domain.AlertDirBoth,
			Segment:           string(domain.SegmentRN168),
			LocationLabel:     "RN 168 km 14 (La Guardia - Colastiné)",
			Latitude:          -31.64352,
			Longitude:         -60.62412,
			SpeedFactor:       0.34,
			ExtraDelayMinutes: 6,
			StartedAt:         started,
			ExpiresAt:         &expires,
		},
		{
			ID:                "sim-alert-tunel-roadwork",
			Title:             "Mantenimiento en Túnel Subfluvial",
			Description:       "Control de velocidad asistido en ingreso lado Paraná. Se recomienda prever 2 minutos adicionales.",
			Severity:          domain.AlertModerate,
			Category:          domain.CategoryRoadwork,
			Direction:         domain.AlertDirBoth,
			Segment:           string(domain.SegmentTunel),
			LocationLabel:     "Túnel Subfluvial Uranga - Sylvestre Begnis",
			Latitude:          -31.70194,
			Longitude:         -60.50373,
			SpeedFactor:       0.78,
			ExtraDelayMinutes: 2,
			StartedAt:         started.Add(-15 * time.Minute),
			ExpiresAt:         &expires,
		},
	}
}

func (s *SimulatorAdapter) deterministicPings(
	carrier domain.Carrier,
	direction domain.CorridorDirection,
	now time.Time,
) []domain.TelemetryPing {
	alerts := s.deterministicAlerts(now)
	baseObserved := now.UTC().Add(-4 * time.Second)
	plat := platformFor(carrier, direction)

	type unitSpec struct {
		id       string
		mode     domain.ServiceMode
		phaseSec float64
	}

	specs := []unitSpec{
		{id: "ET-204", mode: domain.ServiceModeDirect, phaseSec: 2520},
		{id: "ET-318", mode: domain.ServiceModeRoute, phaseSec: 1800},
		{id: "ET-411", mode: domain.ServiceModeDirect, phaseSec: 1080},
		{id: "ET-529", mode: domain.ServiceModeRoute, phaseSec: 360},
	}
	if carrier == domain.CarrierFluviales {
		specs = []unitSpec{
			{id: "FL-109", mode: domain.ServiceModeDirect, phaseSec: 2160},
			{id: "FL-412", mode: domain.ServiceModeRoute, phaseSec: 1440},
			{id: "FL-518", mode: domain.ServiceModeDirect, phaseSec: 720},
			{id: "FL-624", mode: domain.ServiceModeRoute, phaseSec: 0},
		}
	}

	const cycleSec = 2880.0
	nowSec := float64(now.Unix())
	pings := make([]domain.TelemetryPing, 0, len(specs))

	for _, sp := range specs {
		modSec := math.Mod(nowSec+sp.phaseSec, cycleSec)
		progress := 0.06 + 0.88*(modSec/cycleSec)
		kin := domain.EstimateCorridorKinematicsForCarrier(now, direction, carrier, sp.mode, progress, alerts)
		speed := kin.SpeedKmh
		unitPlat := plat

		pings = append(pings, domain.TelemetryPing{
			VehicleID:    sp.id,
			Carrier:      carrier,
			Mode:         sp.mode,
			Direction:    direction,
			Latitude:     kin.Latitude,
			Longitude:    kin.Longitude,
			ETASeconds:   kin.RemainingSec + 4,
			SpeedKmh:     &speed,
			TrafficLevel: kin.TrafficLevel,
			DelayMinutes: kin.DelayMinutes,
			IsDelayed:    kin.IsDelayed,
			SegmentLabel: kin.SegmentLabel,
			Platform:     &unitPlat,
			ObservedAt:   baseObserved,
		})
	}

	return pings
}

func platformFor(carrier domain.Carrier, direction domain.CorridorDirection) string {
	if direction == domain.DirectionParanaToSantaFe {
		if carrier == domain.CarrierFluviales {
			return "07"
		}
		return "04"
	}
	if carrier == domain.CarrierFluviales {
		return "08"
	}
	return "12"
}

func clampProgress(v float64) float64 {
	return clampFloat(v, 0.04, 0.94)
}

func clampFloat(v, minVal, maxVal float64) float64 {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}
