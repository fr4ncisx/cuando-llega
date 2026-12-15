package domain

import (
	"errors"
	"net"
	"net/mail"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	MaxActiveDeveloperKeys    = 1
	DefaultAbuseIPBanDuration = 24 * time.Hour
	StrikeCooldownDuration    = 5 * time.Minute
)

var (
	ErrEmailAlreadyExists = errors.New("developer email already registered")
	ErrKeyLimitReached    = errors.New("maximum active api keys reached")
	ErrAPIKeyNotFound     = errors.New("api key not found")
	ErrInvalidAPIKey      = errors.New("invalid or revoked api key")
	ErrInvalidDevInput    = errors.New("invalid developer input")
	ErrDisposableEmail    = errors.New("disposable email domain is not permitted")
	ErrAccountSuspended   = errors.New("developer account is suspended")
	ErrAbuseBanned        = errors.New("request blocked by abuse protection")
)

var disposableEmailDomains = map[string]struct{}{
	"10minutemail.com":  {},
	"10minutemail.net":  {},
	"burnermail.io":     {},
	"dispostable.com":   {},
	"emailondeck.com":   {},
	"fakeinbox.com":     {},
	"getnada.com":       {},
	"guerrillamail.com": {},
	"guerrillamail.net": {},
	"guerrillamail.org": {},
	"maildrop.cc":       {},
	"mailinator.com":    {},
	"mailnesia.com":     {},
	"mintemail.com":     {},
	"mohmal.com":        {},
	"mytemp.email":      {},
	"sharklasers.com":   {},
	"spambog.com":       {},
	"temp-mail.org":     {},
	"tempmail.com":      {},
	"tempmail.dev":      {},
	"throwawaymail.com": {},
	"trashmail.com":     {},
	"trashmail.net":     {},
	"yopmail.com":       {},
	"yopmail.fr":        {},
	"yopmail.net":       {},
}

type DeveloperAccount struct {
	ID               string
	Email            string
	DisplayName      string
	Organization     string
	IntendedUse      string
	AcceptedTermsAt  time.Time
	PasswordHash     string
	StrikeCount      int
	LastStrikeAt     *time.Time
	LastStrikeReason string
	CooldownUntil    *time.Time
	SuspendedAt      *time.Time
	SuspensionReason string
	CreatedAt        time.Time
}

type AbuseFingerprint struct {
	IPHash       string `json:"ipHash"`
	SubnetUAHash string `json:"subnetUaHash"`
	UALangHash   string `json:"uaLangHash"`
	DeviceFPHash string `json:"deviceFpHash"`
	ClientHash   string `json:"clientHash"`
}

type AbuseBanRecord struct {
	ID           string     `json:"id"`
	DeveloperID  string     `json:"developerId,omitempty"`
	IPHash       string     `json:"ipHash,omitempty"`
	SubnetUAHash string     `json:"subnetUaHash,omitempty"`
	UALangHash   string     `json:"uaLangHash,omitempty"`
	DeviceFPHash string     `json:"deviceFpHash,omitempty"`
	ClientHash   string     `json:"clientHash,omitempty"`
	Reason       string     `json:"reason"`
	StrikeLevel  int        `json:"strikeLevel"`
	PersistentFP bool       `json:"persistentFp"`
	IPExpiresAt  time.Time  `json:"ipExpiresAt"`
	RevokedAt    *time.Time `json:"revokedAt,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
}

type AbuseEventRecord struct {
	ID          string    `json:"id"`
	DeveloperID string    `json:"developerId,omitempty"`
	KeyID       string    `json:"keyId,omitempty"`
	Signal      string    `json:"signal"`
	ActionTaken string    `json:"actionTaken"`
	IPHash      string    `json:"ipHash,omitempty"`
	DeviceFPHash string   `json:"deviceFpHash,omitempty"`
	Detail      string    `json:"detail"`
	CreatedAt   time.Time `json:"createdAt"`
}

type DeveloperAbuseStatus struct {
	ID               string     `json:"id"`
	Email            string     `json:"email"`
	DisplayName      string     `json:"displayName"`
	Organization     string     `json:"organization"`
	StrikeCount      int        `json:"strikeCount"`
	LastStrikeReason string     `json:"lastStrikeReason,omitempty"`
	LastStrikeAt     *time.Time `json:"lastStrikeAt,omitempty"`
	CooldownUntil    *time.Time `json:"cooldownUntil,omitempty"`
	SuspendedAt      *time.Time `json:"suspendedAt,omitempty"`
	SuspensionReason string     `json:"suspensionReason,omitempty"`
}

type AdminAbuseOverview struct {
	Accounts     []DeveloperAbuseStatus `json:"accounts"`
	ActiveBans   []AbuseBanRecord       `json:"activeBans"`
	RecentEvents []AbuseEventRecord     `json:"recentEvents"`
}

type DeveloperAPIKey struct {
	ID          string     `json:"id"`
	DeveloperID string     `json:"developerId,omitempty"`
	Name        string     `json:"name"`
	KeyPrefix   string     `json:"keyPrefix"`
	CreatedAt   time.Time  `json:"createdAt"`
	LastUsedAt  *time.Time `json:"lastUsedAt,omitempty"`
	RevokedAt   *time.Time `json:"revokedAt,omitempty"`
}

type CreatedAPIKey struct {
	Key       DeveloperAPIKey `json:"key"`
	Plaintext string          `json:"plaintextKey"`
}

type APIKeyVerification struct {
	DeveloperID string `json:"developerId"`
	KeyID       string `json:"keyId"`
	KeyPrefix   string `json:"keyPrefix"`
	RateLimit   int    `json:"limit"`
	Remaining   int    `json:"remaining"`
}

func NormalizeDeveloperEmail(raw string) (string, error) {
	trimmed := strings.TrimSpace(strings.ToLower(raw))
	if trimmed == "" || len(trimmed) > 254 {
		return "", ErrInvalidDevInput
	}
	parsed, err := mail.ParseAddress(trimmed)
	if err != nil || parsed.Address != trimmed {
		return "", ErrInvalidDevInput
	}
	atIdx := strings.LastIndexByte(trimmed, '@')
	if atIdx <= 0 || atIdx >= len(trimmed)-1 {
		return "", ErrInvalidDevInput
	}
	host := trimmed[atIdx+1:]
	if !isValidEmailDomain(host) {
		return "", ErrInvalidDevInput
	}
	if isDisposableEmailDomain(host) {
		return "", ErrDisposableEmail
	}
	return trimmed, nil
}

func isValidEmailDomain(host string) bool {
	if len(host) > 253 || strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") || strings.Contains(host, "..") {
		return false
	}
	if strings.HasPrefix(host, "[") || net.ParseIP(host) != nil {
		return false
	}
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return false
	}
	for _, label := range labels {
		if label == "" || len(label) > 63 || strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
			return false
		}
	}
	tld := labels[len(labels)-1]
	if len(tld) < 2 {
		return false
	}
	for i := 0; i < len(tld); i++ {
		if tld[i] < 'a' || tld[i] > 'z' {
			return false
		}
	}
	return true
}

func isDisposableEmailDomain(host string) bool {
	if _, blocked := disposableEmailDomains[host]; blocked {
		return true
	}
	parts := strings.Split(host, ".")
	if len(parts) < 2 {
		return false
	}
	parent := parts[len(parts)-2] + "." + parts[len(parts)-1]
	_, blocked := disposableEmailDomains[parent]
	return blocked
}

func ValidateDeveloperDisplayName(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	length := utf8.RuneCountInString(trimmed)
	if length < 2 || length > 80 {
		return "", ErrInvalidDevInput
	}
	return trimmed, nil
}

func ValidateDeveloperOrganization(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	length := utf8.RuneCountInString(trimmed)
	if length < 2 || length > 100 {
		return "", ErrInvalidDevInput
	}
	return trimmed, nil
}

func ValidateDeveloperIntendedUse(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	length := utf8.RuneCountInString(trimmed)
	if length < 15 || length > 240 {
		return "", ErrInvalidDevInput
	}
	return trimmed, nil
}

func ValidateAcceptedTerms(accepted bool) error {
	if !accepted {
		return ErrInvalidDevInput
	}
	return nil
}

func ValidateDeveloperPassword(password string) error {
	length := utf8.RuneCountInString(password)
	if length < 12 || length > 128 || strings.TrimSpace(password) == "" {
		return ErrInvalidDevInput
	}
	var hasUpper, hasLower, hasDigit, hasSymbol bool
	for _, r := range password {
		switch {
		case unicode.IsUpper(r):
			hasUpper = true
		case unicode.IsLower(r):
			hasLower = true
		case unicode.IsDigit(r):
			hasDigit = true
		case unicode.IsPunct(r) || unicode.IsSymbol(r):
			hasSymbol = true
		}
	}
	if !hasUpper || !hasLower || !hasDigit || !hasSymbol {
		return ErrInvalidDevInput
	}
	return nil
}

func ValidateAPIKeyName(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	length := utf8.RuneCountInString(trimmed)
	if length < 2 || length > 64 {
		return "", ErrInvalidDevInput
	}
	return trimmed, nil
}
