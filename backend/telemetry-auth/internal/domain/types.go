package domain

import "time"

type RuntimeProfile string

const (
	ProfileDevelopment RuntimeProfile = "development"
	ProfileProduction  RuntimeProfile = "production"
)

type AuthScope string

const (
	ScopeOTPPending    AuthScope = "admin:otp_pending"
	ScopeAdminMetrics  AuthScope = "admin:metrics"
	ScopeDeveloperKeys AuthScope = "developer:keys"
)

type Clock interface {
	Now() time.Time
}

type RealClock struct{}

func (RealClock) Now() time.Time {
	return time.Now().UTC()
}

type UsageEvent struct {
	EventType        string    `json:"eventType"`
	Origin           string    `json:"origin"`
	CarrierFilter    string    `json:"carrierFilter"`
	ModeFilter       string    `json:"modeFilter"`
	Theme            string    `json:"theme"`
	BrowserFamily    string    `json:"browserFamily"`
	OsFamily         string    `json:"osFamily"`
	DeviceFormFactor string    `json:"deviceFormFactor"`
	ViewportBucket   string    `json:"viewportBucket"`
	OccurredAt       time.Time `json:"occurredAt"`
	LocalHour        int       `json:"-"`
}

type HourlyBucket struct {
	Hour  int `json:"hour"`
	Count int `json:"count"`
}

type DemandPeaks struct {
	From               string         `json:"from"`
	To                 string         `json:"to"`
	Timezone           string         `json:"timezone"`
	TotalEvents        int            `json:"totalEvents"`
	HourlyBuckets      []HourlyBucket `json:"hourlyBuckets"`
	ByOrigin           map[string]int `json:"byOrigin"`
	ByCarrier          map[string]int `json:"byCarrier"`
	ByMode             map[string]int `json:"byMode"`
	ByDeviceFormFactor map[string]int `json:"byDeviceFormFactor"`
	ByBrowserFamily    map[string]int `json:"byBrowserFamily"`
}

type AdminAccount struct {
	Username          string
	PasswordHash      string
	EncryptedTOTPSec  []byte
	LastTOTPStepUsed  *int64
}

type AuthClaims struct {
	Subject string
	Scope   AuthScope
	JTI     string
	Issuer  string
	Audience string
	ExpiresAt time.Time
}
