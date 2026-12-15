package domain

import (
	"testing"
	"time"
)

func TestClientValidation(t *testing.T) {
	v, err := ValidateAppVersion(" V20261208 ")
	if err != nil || v != "V20261208" {
		t.Fatalf("expected V20261208, got %q err=%v", v, err)
	}
	if v2, err2 := ValidateAppVersion("V20261208.2"); err2 != nil || v2 != "V20261208.2" {
		t.Fatalf("expected V20261208.2, got %q err=%v", v2, err2)
	}
	if _, err := ValidateAppVersion("1.0.0"); err != ErrInvalidAppVersion {
		t.Fatalf("expected ErrInvalidAppVersion for semver, got %v", err)
	}
	validHash := "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"
	if got, ok := NormalizeClientHash(" " + validHash + " "); !ok || got != validHash {
		t.Fatalf("expected valid sha256 normalized, got %q ok=%v", got, ok)
	}
	if _, ok := NormalizeClientHash("too-short"); ok {
		t.Fatal("expected rejection of short hash")
	}

	ev, err := ValidateAndNormalizeCopyEvent(ClientCopyEvent{
		ClientHash:       validHash,
		AppVersion:       "V20261208",
		Route:            "/map",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           validHash,
		CopiedAt:         time.Date(2026, 12, 8, 20, 0, 0, 0, time.UTC),
	})
	if err != nil || ev.Route != "/map" {
		t.Fatalf("expected valid copy event, got %+v err=%v", ev, err)
	}
	if _, err := ValidateAndNormalizeCopyEvent(ClientCopyEvent{
		ClientHash:       validHash,
		AppVersion:       "V20261208",
		Route:            "/admin/login",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           validHash,
	}); err != ErrInvalidCopyEvent {
		t.Fatalf("expected ErrInvalidCopyEvent for unallowlisted route, got %v", err)
	}

	report, err := ValidateAndNormalizeBugReport(BugReport{
		ClientHash:       validHash,
		AppVersion:       "V20261208",
		Category:         "schedules",
		Description:      "  El micro figura\ten camino\nhace 20 min.  ",
		Route:            "/report",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           validHash,
	})
	if err != nil || report.Description != "El micro figura en camino hace 20 min." {
		t.Fatalf("expected cleaned bug report, got %+v err=%v", report, err)
	}
	if _, err := ValidateAndNormalizeBugReport(BugReport{
		ClientHash:       validHash,
		AppVersion:       "V20261208",
		Category:         "invalid_cat",
		Description:      "Valid description with length >= 10.",
		Route:            "/report",
		BrowserFamily:    "chrome",
		OsFamily:         "android",
		DeviceFormFactor: "mobile",
		IPHash:           validHash,
	}); err != ErrInvalidBugReport {
		t.Fatalf("expected ErrInvalidBugReport for bad category, got %v", err)
	}
}
