package domain

import (
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	ErrInvalidAppVersion      = errors.New("invalid app version format")
	ErrInvalidCopyEvent       = errors.New("invalid copy audit payload")
	ErrInvalidBugReport       = errors.New("invalid bug report payload")
	ErrClientInstanceNotFound = errors.New("client instance not registered for app version")
	appVersionRe              = regexp.MustCompile(`^V\d{8}(\.\d{1,4})?$`)
	sha256HexRe               = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

type ClientInstance struct {
	ClientHash  string    `json:"clientHash"`
	AppVersion  string    `json:"appVersion"`
	FirstSeenAt time.Time `json:"firstSeenAt"`
	LastSeenAt  time.Time `json:"lastSeenAt"`
}

type ClientCopyEvent struct {
	ClientHash       string
	AppVersion       string
	Route            string
	BrowserFamily    string
	OsFamily         string
	DeviceFormFactor string
	IPHash           string
	CopiedAt         time.Time
}

type BugReport struct {
	ReportCode       string
	ClientHash       string
	AppVersion       string
	Category         string
	Description      string
	Route            string
	BrowserFamily    string
	OsFamily         string
	DeviceFormFactor string
	IPHash           string
	CreatedAt        time.Time
}

type BugReportReceipt struct {
	ReportCode string    `json:"reportCode"`
	AppVersion string    `json:"appVersion"`
	CreatedAt  time.Time `json:"createdAt"`
}

func validateClientEnv(route, browser, osFamily, device, ipHash string) (string, string, bool) {
	trimmedRoute := strings.TrimSpace(route)
	if !inSet(trimmedRoute, "/", "/schedules", "/map", "/alerts", "/info", "/privacy", "/developers", "/report") {
		return "", "", false
	}
	if !inSet(browser, "chrome", "safari", "firefox", "edge", "other") {
		return "", "", false
	}
	if !inSet(osFamily, "android", "ios", "windows", "macos", "linux", "other") {
		return "", "", false
	}
	if !inSet(device, "mobile", "tablet", "desktop") {
		return "", "", false
	}
	normIP, okIP := NormalizeClientHash(ipHash)
	if !okIP {
		return "", "", false
	}
	return trimmedRoute, normIP, true
}

func ValidateAppVersion(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if !appVersionRe.MatchString(trimmed) || len(trimmed) > 32 {
		return "", ErrInvalidAppVersion
	}
	return trimmed, nil
}

func NormalizeClientHash(raw string) (string, bool) {
	trimmed := strings.TrimSpace(strings.ToLower(raw))
	if !sha256HexRe.MatchString(trimmed) {
		return "", false
	}
	return trimmed, true
}

func ValidateAndNormalizeCopyEvent(ev ClientCopyEvent) (ClientCopyEvent, error) {
	normHash, ok := NormalizeClientHash(ev.ClientHash)
	if !ok {
		return ClientCopyEvent{}, ErrInvalidCopyEvent
	}
	validVersion, err := ValidateAppVersion(ev.AppVersion)
	if err != nil {
		return ClientCopyEvent{}, ErrInvalidCopyEvent
	}
	route, ipHash, envOK := validateClientEnv(ev.Route, ev.BrowserFamily, ev.OsFamily, ev.DeviceFormFactor, ev.IPHash)
	if !envOK {
		return ClientCopyEvent{}, ErrInvalidCopyEvent
	}
	copiedAt := ev.CopiedAt
	if copiedAt.IsZero() {
		copiedAt = time.Now().UTC()
	}
	return ClientCopyEvent{
		ClientHash:       normHash,
		AppVersion:       validVersion,
		Route:            route,
		BrowserFamily:    ev.BrowserFamily,
		OsFamily:         ev.OsFamily,
		DeviceFormFactor: ev.DeviceFormFactor,
		IPHash:           ipHash,
		CopiedAt:         copiedAt.UTC(),
	}, nil
}

func ValidateAndNormalizeBugReport(in BugReport) (BugReport, error) {
	normHash, ok := NormalizeClientHash(in.ClientHash)
	if !ok {
		return BugReport{}, ErrInvalidBugReport
	}
	validVersion, err := ValidateAppVersion(in.AppVersion)
	if err != nil {
		return BugReport{}, ErrInvalidBugReport
	}
	category := strings.TrimSpace(in.Category)
	if !inSet(category, "schedules", "map", "alerts", "ui", "other") {
		return BugReport{}, ErrInvalidBugReport
	}
	cleaned := strings.Map(func(r rune) rune {
		if r == '\n' || r == '\r' || r == '\t' {
			return ' '
		}
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, strings.TrimSpace(in.Description))
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	charLen := utf8.RuneCountInString(cleaned)
	if charLen < 10 || charLen > 500 {
		return BugReport{}, ErrInvalidBugReport
	}
	route, ipHash, envOK := validateClientEnv(in.Route, in.BrowserFamily, in.OsFamily, in.DeviceFormFactor, in.IPHash)
	if !envOK {
		return BugReport{}, ErrInvalidBugReport
	}
	createdAt := in.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now().UTC()
	}
	return BugReport{
		ClientHash:       normHash,
		AppVersion:       validVersion,
		Category:         category,
		Description:      cleaned,
		Route:            route,
		BrowserFamily:    in.BrowserFamily,
		OsFamily:         in.OsFamily,
		DeviceFormFactor: in.DeviceFormFactor,
		IPHash:           ipHash,
		CreatedAt:        createdAt.UTC(),
	}, nil
}
