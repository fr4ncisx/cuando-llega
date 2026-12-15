package domain

import "time"

type TerminalID string

const (
	TerminalSantaFe TerminalID = "santa_fe"
	TerminalParana  TerminalID = "parana"
)

type Carrier string

const (
	CarrierEtacer    Carrier = "etacer"
	CarrierFluviales Carrier = "fluviales"
)

type ServiceMode string

const (
	ServiceModeDirect ServiceMode = "direct"
	ServiceModeRoute  ServiceMode = "route"
)

type CorridorDirection string

const (
	DirectionSantaFeToParana CorridorDirection = "santa_fe_to_parana"
	DirectionParanaToSantaFe CorridorDirection = "parana_to_santa_fe"
)

type PrecisionSource string

const (
	PrecisionLiveGPS          PrecisionSource = "live_gps"
	PrecisionScheduleFallback PrecisionSource = "schedule_fallback"
)

type FeedMode string

const (
	FeedLive         FeedMode = "live"
	FeedMixed        FeedMode = "mixed"
	FeedScheduleOnly FeedMode = "schedule_only"
)

type TrafficLevel string

const (
	TrafficNormal   TrafficLevel = "normal"
	TrafficModerate TrafficLevel = "moderate"
	TrafficHeavy    TrafficLevel = "heavy"
)

type AlertSeverity string

const (
	AlertInfo     AlertSeverity = "info"
	AlertModerate AlertSeverity = "moderate"
	AlertSevere   AlertSeverity = "severe"
)

type AlertCategory string

const (
	CategoryAccident  AlertCategory = "accident"
	CategoryRoadwork  AlertCategory = "roadwork"
	CategoryWeather   AlertCategory = "weather"
	CategoryTraffic   AlertCategory = "traffic"
	CategoryBreakdown AlertCategory = "breakdown"
)

type AlertDirection string

const (
	AlertDirBoth           AlertDirection = "both"
	AlertDirSantaFeToParana AlertDirection = "santa_fe_to_parana"
	AlertDirParanaToSantaFe AlertDirection = "parana_to_santa_fe"
)

type CorridorSegment string

const (
	SegmentTerminalSF   CorridorSegment = "terminal_sf"
	SegmentPuenteCU     CorridorSegment = "puente_cu"
	SegmentRN168        CorridorSegment = "rn168_la_guardia"
	SegmentTunel        CorridorSegment = "tunel_subfluvial"
	SegmentAccesoParana CorridorSegment = "acceso_parana"
)

type Clock interface {
	Now() time.Time
}

type RealClock struct{}

func (RealClock) Now() time.Time {
	return time.Now().UTC()
}

type ScheduledService struct {
	ID            string
	Carrier       Carrier
	Mode          ServiceMode
	Direction     CorridorDirection
	ScheduledTime time.Time
	Platform      *string
}

type TelemetryPing struct {
	VehicleID    string
	Carrier      Carrier
	Mode         ServiceMode
	Direction    CorridorDirection
	Latitude     float64
	Longitude    float64
	ETASeconds   int
	SpeedKmh     *float64
	TrafficLevel TrafficLevel
	DelayMinutes int
	IsDelayed    bool
	SegmentLabel string
	Platform     *string
	ObservedAt   time.Time
}

type CorridorAlert struct {
	ID                string         `json:"id"`
	Title             string         `json:"title"`
	Description       string         `json:"description"`
	Severity          AlertSeverity  `json:"severity"`
	Category          AlertCategory  `json:"category"`
	Direction         AlertDirection `json:"direction"`
	Segment           string         `json:"segment"`
	LocationLabel     string         `json:"locationLabel"`
	Latitude          float64        `json:"latitude"`
	Longitude         float64        `json:"longitude"`
	SpeedFactor       float64        `json:"-"`
	ExtraDelayMinutes int            `json:"extraDelayMinutes"`
	StartedAt         time.Time      `json:"startedAt"`
	ExpiresAt         *time.Time     `json:"expiresAt,omitempty"`
}

type CorridorAlertsResult struct {
	ServerTime time.Time       `json:"serverTime"`
	Alerts     []CorridorAlert `json:"alerts"`
}

type CarrierSummary struct {
	Slug        Carrier `json:"slug"`
	DisplayName string  `json:"displayName"`
	LogoPath    string  `json:"logoPath"`
}

type ArrivalItem struct {
	ID                   string          `json:"id"`
	VehicleID            *string         `json:"vehicleId,omitempty"`
	Carrier              Carrier         `json:"carrier"`
	Mode                 ServiceMode     `json:"mode"`
	ETAMinutes           int             `json:"etaMinutes"`
	ScheduledTime        time.Time       `json:"scheduledTime"`
	EstimatedArrivalTime time.Time       `json:"estimatedArrivalTime"`
	PrecisionSource      PrecisionSource `json:"precisionSource"`
	ConfidenceSecondsAgo *int            `json:"confidenceSecondsAgo"`
	Platform             *string         `json:"platform"`
	Latitude             *float64        `json:"latitude,omitempty"`
	Longitude            *float64        `json:"longitude,omitempty"`
	SpeedKmh             *float64        `json:"speedKmh,omitempty"`
	TrafficLevel         TrafficLevel    `json:"trafficLevel"`
	DelayMinutes         int             `json:"delayMinutes"`
	IsDelayed            bool            `json:"isDelayed"`
	SegmentLabel         *string         `json:"segmentLabel,omitempty"`
}

type TerminalsCoordinates struct {
	SantaFe [2]float64 `json:"santa_fe"`
	Parana  [2]float64 `json:"parana"`
}

type CorridorRoute struct {
	Carrier Carrier      `json:"carrier"`
	Mode    ServiceMode  `json:"mode"`
	Path    [][2]float64 `json:"path"`
}

type ArrivalsResult struct {
	ServerTime  time.Time             `json:"serverTime"`
	Origin      TerminalID            `json:"origin"`
	Destination TerminalID            `json:"destination"`
	FeedMode    FeedMode              `json:"feedMode"`
	Carriers    []CarrierSummary      `json:"carriers,omitempty"`
	Terminals   *TerminalsCoordinates `json:"terminals,omitempty"`
	Routes      []CorridorRoute       `json:"routes,omitempty"`
	Alerts      []CorridorAlert       `json:"alerts"`
	Items       []ArrivalItem         `json:"items"`
}
