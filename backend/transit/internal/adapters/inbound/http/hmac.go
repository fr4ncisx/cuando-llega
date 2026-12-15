package httpadapter

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"cuandollega/transit/internal/domain"
)

var (
	ErrMissingCredentials = errors.New("missing carrier credentials")
	ErrInvalidTimestamp   = errors.New("timestamp outside allowed replay window")
	ErrInvalidSignature   = errors.New("invalid hmac signature")
)

type CarrierAuthenticator struct {
	keys    map[domain.Carrier]string
	secrets map[domain.Carrier]string
	clock   domain.Clock
	window  time.Duration
}

func NewCarrierAuthenticator(
	keys map[domain.Carrier]string,
	secrets map[domain.Carrier]string,
	clock domain.Clock,
) *CarrierAuthenticator {
	return &CarrierAuthenticator{
		keys:    keys,
		secrets: secrets,
		clock:   clock,
		window:  5 * time.Minute,
	}
}

func (a *CarrierAuthenticator) Verify(
	carrier domain.Carrier,
	keyHeader string,
	sigHeader string,
	tsHeader string,
	body []byte,
) error {
	expectedKey, okKey := a.keys[carrier]
	secret, okSec := a.secrets[carrier]
	if !okKey || !okSec || expectedKey == "" || secret == "" {
		return ErrMissingCredentials
	}
	if subtle.ConstantTimeCompare([]byte(keyHeader), []byte(expectedKey)) != 1 {
		return ErrInvalidSignature
	}

	parsedTS, err := time.Parse(time.RFC3339, tsHeader)
	if err != nil {
		return ErrInvalidTimestamp
	}
	delta := a.clock.Now().Sub(parsedTS)
	if delta < 0 {
		delta = -delta
	}
	if delta > a.window {
		return ErrInvalidTimestamp
	}

	if !strings.HasPrefix(sigHeader, "sha256=") {
		return ErrInvalidSignature
	}
	providedHex := strings.TrimPrefix(sigHeader, "sha256=")
	providedMAC, err := hex.DecodeString(providedHex)
	if err != nil {
		return ErrInvalidSignature
	}

	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(tsHeader))
	_, _ = mac.Write([]byte("."))
	_, _ = mac.Write(body)
	expectedMAC := mac.Sum(nil)

	if subtle.ConstantTimeCompare(providedMAC, expectedMAC) != 1 {
		return ErrInvalidSignature
	}
	return nil
}
