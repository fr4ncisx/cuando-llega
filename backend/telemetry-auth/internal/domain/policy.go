package domain

import (
	"errors"
	"strings"
	"time"
)

var (
	ErrInvalidProfile     = errors.New("unsafe configuration for production profile")
	ErrInvalidUsageEvent  = errors.New("invalid usage event field")
	ErrInvalidOTPFormat   = errors.New("otp code must be 6 digits")
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrForbiddenScope     = errors.New("token lacks required scope")
	ErrOTPReplay          = errors.New("otp code already used in this time window")
)

var argentinaLoc = func() *time.Location {
	loc, err := time.LoadLocation("America/Argentina/Cordoba")
	if err != nil {
		return time.FixedZone("ART", -3*3600)
	}
	return loc
}()

func ResolveProfile(raw string) RuntimeProfile {
	if raw == string(ProfileDevelopment) {
		return ProfileDevelopment
	}
	return ProfileProduction
}

func ValidateProductionSecrets(profile RuntimeProfile, jwtKey string, otpKey string) error {
	if profile != ProfileProduction {
		return nil
	}
	if len(jwtKey) < 32 || strings.HasPrefix(jwtKey, "dev-only-") {
		return ErrInvalidProfile
	}
	if len(otpKey) < 32 || strings.HasPrefix(otpKey, "dev-only-") {
		return ErrInvalidProfile
	}
	return nil
}

func ValidateProductionTurnstileSecret(profile RuntimeProfile, secret string) error {
	if profile != ProfileProduction {
		return nil
	}
	trimmed := strings.TrimSpace(secret)
	if len(trimmed) < 16 || strings.HasPrefix(trimmed, "dev-only-") {
		return ErrInvalidProfile
	}
	switch trimmed {
	case "1x0000000000000000000000000000000AA",
		"2x0000000000000000000000000000000AA",
		"3x0000000000000000000000000000000AA":
		return ErrInvalidProfile
	default:
		return nil
	}
}

func ValidateProductionInternalToken(profile RuntimeProfile, token string) error {
	if profile != ProfileProduction {
		return nil
	}
	trimmed := strings.TrimSpace(token)
	if len(trimmed) < 32 || strings.HasPrefix(trimmed, "dev-only-") {
		return ErrInvalidProfile
	}
	return nil
}

func ValidateAndNormalizeUsageEvent(ev UsageEvent) (UsageEvent, error) {
	if !inSet(ev.EventType, "app_open", "filter_change", "arrival_refresh", "theme_toggle") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.Origin, "santa_fe", "parana") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !isValidCarrierFilter(ev.CarrierFilter) {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.ModeFilter, "all", "direct", "route") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.Theme, "dark", "light") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.BrowserFamily, "chrome", "safari", "firefox", "edge", "other", "omitted") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.OsFamily, "android", "ios", "windows", "macos", "linux", "other", "omitted") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.DeviceFormFactor, "mobile", "tablet", "desktop", "omitted") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if !inSet(ev.ViewportBucket, "xs_lt_375", "sm_375_430", "md_431_768", "lg_gt_768", "omitted") {
		return UsageEvent{}, ErrInvalidUsageEvent
	}
	if ev.OccurredAt.IsZero() {
		return UsageEvent{}, ErrInvalidUsageEvent
	}

	ev.OccurredAt = ev.OccurredAt.UTC()
	ev.LocalHour = ev.OccurredAt.In(argentinaLoc).Hour()
	return ev, nil
}

func ValidateOTPCodeFormat(code string) error {
	if len(code) != 6 {
		return ErrInvalidOTPFormat
	}
	for i := 0; i < len(code); i++ {
		if code[i] < '0' || code[i] > '9' {
			return ErrInvalidOTPFormat
		}
	}
	return nil
}

func isValidCarrierFilter(value string) bool {
	if value == "all" {
		return true
	}
	if len(value) < 2 || len(value) > 32 {
		return false
	}
	for i := 0; i < len(value); i++ {
		ch := value[i]
		isLower := ch >= 'a' && ch <= 'z'
		isDigit := ch >= '0' && ch <= '9'
		isSep := ch == '-' || ch == '_'
		if i == 0 && !isLower && !isDigit {
			return false
		}
		if !isLower && !isDigit && !isSep {
			return false
		}
	}
	return true
}

func inSet(value string, allowed ...string) bool {
	for _, a := range allowed {
		if value == a {
			return true
		}
	}
	return false
}
