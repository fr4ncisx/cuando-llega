package carriers

import (
	"cuandollega/transit/internal/domain"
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
		title:             "Obras viales en Viaducto Oroño",
		description:       "Reducción de calzada sobre Viaducto Oroño en inmediaciones de Ciudad Universitaria. Circulación asistida.",
		severity:          domain.AlertModerate,
		category:          domain.CategoryRoadwork,
		segment:           domain.SegmentPuenteCU,
		locationLabel:     "Viaducto Oroño / Ciudad Universitaria",
		latitude:          -31.64096,
		longitude:         -60.67180,
		speedFactor:       0.65,
		extraDelayMinutes: 3,
	},
	{
		title:             "Ráfagas intensas sobre Viaducto Oroño",
		description:       "Vientos fuertes y visibilidad reducida en el cruce de la Laguna Setúbal por RN 168.",
		severity:          domain.AlertInfo,
		category:          domain.CategoryWeather,
		segment:           domain.SegmentPuenteCU,
		locationLabel:     "Viaducto Oroño (RN 168)",
		latitude:          -31.64104,
		longitude:         -60.67420,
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

