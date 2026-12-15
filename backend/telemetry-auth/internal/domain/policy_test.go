package domain

import (
	"testing"
	"time"
)

func TestResolveProfileFailClosed(t *testing.T) {
	cases := []struct {
		raw  string
		want RuntimeProfile
	}{
		{"development", ProfileDevelopment},
		{"production", ProfileProduction},
		{"", ProfileProduction},
		{"staging", ProfileProduction},
		{"dev", ProfileProduction},
	}
	for _, tc := range cases {
		if got := ResolveProfile(tc.raw); got != tc.want {
			t.Fatalf("raw=%q got=%s want=%s", tc.raw, got, tc.want)
		}
	}
}

func TestValidateProductionSecrets(t *testing.T) {
	if err := ValidateProductionSecrets(ProfileProduction, "dev-only-unsafe-replace-with-min-32-byte-secret", "strong-random-32-byte-secret-key-prod"); err == nil {
		t.Fatal("expected rejection of dev-only jwt key in production")
	}
	if err := ValidateProductionSecrets(ProfileProduction, "short", "strong-random-32-byte-secret-key-prod"); err == nil {
		t.Fatal("expected rejection of short jwt key in production")
	}
	if err := ValidateProductionSecrets(ProfileProduction, "strong-random-32-byte-jwt-secret-key!", "strong-random-32-byte-otp-secret-key!"); err != nil {
		t.Fatalf("expected strong secrets to pass: %v", err)
	}
	if err := ValidateProductionTurnstileSecret(ProfileProduction, ""); err == nil {
		t.Fatal("expected rejection of empty turnstile secret in production")
	}
	if err := ValidateProductionTurnstileSecret(ProfileProduction, "1x0000000000000000000000000000000AA"); err == nil {
		t.Fatal("expected rejection of Cloudflare dummy test turnstile secret in production")
	}
	if err := ValidateProductionTurnstileSecret(ProfileDevelopment, ""); err != nil {
		t.Fatalf("expected empty turnstile secret allowed in development: %v", err)
	}
	if err := ValidateProductionTurnstileSecret(ProfileProduction, "0x4AAAAAAA_prod_secret_turnstile_2026"); err != nil {
		t.Fatalf("expected production turnstile secret to pass: %v", err)
	}
}

func TestValidateAndNormalizeUsageEventCordobaHour(t *testing.T) {
	utcTime := time.Date(2026, 12, 8, 17, 15, 0, 0, time.UTC)
	ev, err := ValidateAndNormalizeUsageEvent(UsageEvent{
		EventType:        "filter_change",
		Origin:           "santa_fe",
		CarrierFilter:    "etacer",
		ModeFilter:       "direct",
		Theme:            "dark",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		ViewportBucket:   "sm_375_430",
		OccurredAt:       utcTime,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if ev.LocalHour != 14 {
		t.Fatalf("expected 14 ART hour for 17 UTC, got %d", ev.LocalHour)
	}
	customEv, err := ValidateAndNormalizeUsageEvent(UsageEvent{
		EventType:        "filter_change",
		Origin:           "parana",
		CarrierFilter:    "expreso_litoral",
		ModeFilter:       "all",
		Theme:            "light",
		BrowserFamily:    "firefox",
		OsFamily:         "linux",
		DeviceFormFactor: "mobile",
		ViewportBucket:   "xs_lt_375",
		OccurredAt:       utcTime,
	})
	if err != nil || customEv.CarrierFilter != "expreso_litoral" {
		t.Fatalf("expected dynamic carrier slug support, got err=%v ev=%+v", err, customEv)
	}
	if _, err := ValidateAndNormalizeUsageEvent(UsageEvent{
		EventType:        "filter_change",
		Origin:           "parana",
		CarrierFilter:    "Invalid Carrier!",
		ModeFilter:       "all",
		Theme:            "light",
		BrowserFamily:    "firefox",
		OsFamily:         "linux",
		DeviceFormFactor: "mobile",
		ViewportBucket:   "xs_lt_375",
		OccurredAt:       utcTime,
	}); err != ErrInvalidUsageEvent {
		t.Fatalf("expected ErrInvalidUsageEvent for invalid carrier slug, got %v", err)
	}
	omittedEv, err := ValidateAndNormalizeUsageEvent(UsageEvent{
		EventType:        "app_open",
		Origin:           "santa_fe",
		CarrierFilter:    "all",
		ModeFilter:       "all",
		Theme:            "dark",
		BrowserFamily:    "omitted",
		OsFamily:         "omitted",
		DeviceFormFactor: "omitted",
		ViewportBucket:   "omitted",
		OccurredAt:       utcTime,
	})
	if err != nil || omittedEv.BrowserFamily != "omitted" {
		t.Fatalf("expected omitted device fields to be accepted, got err=%v ev=%+v", err, omittedEv)
	}
}

func TestValidateOTPCodeFormat(t *testing.T) {
	if err := ValidateOTPCodeFormat("012345"); err != nil {
		t.Fatalf("expected valid 6 digits with leading zero: %v", err)
	}
	if err := ValidateOTPCodeFormat("12345a"); err != ErrInvalidOTPFormat {
		t.Fatalf("expected ErrInvalidOTPFormat, got %v", err)
	}
	if err := ValidateOTPCodeFormat("12345"); err != ErrInvalidOTPFormat {
		t.Fatalf("expected ErrInvalidOTPFormat on short code, got %v", err)
	}
}
