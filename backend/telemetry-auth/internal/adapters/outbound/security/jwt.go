package security

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/golang-jwt/jwt/v5"
)

type JWTIssuer struct {
	signingKey []byte
	issuer     string
	audience   string
	clock      domain.Clock
}

type customClaims struct {
	Scope domain.AuthScope `json:"scope"`
	jwt.RegisteredClaims
}

func NewJWTIssuer(signingKey, issuer, audience string, clock domain.Clock) *JWTIssuer {
	if clock == nil {
		clock = domain.RealClock{}
	}
	return &JWTIssuer{
		signingKey: []byte(signingKey),
		issuer:     issuer,
		audience:   audience,
		clock:      clock,
	}
}

func (j *JWTIssuer) Issue(username string, scope domain.AuthScope, ttl time.Duration, now time.Time) (string, error) {
	jtiBytes := make([]byte, 16)
	if _, err := rand.Read(jtiBytes); err != nil {
		return "", err
	}
	claims := customClaims{
		Scope: scope,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    j.issuer,
			Subject:   username,
			Audience:  jwt.ClaimStrings{j.audience},
			ExpiresAt: jwt.NewNumericDate(now.UTC().Add(ttl)),
			NotBefore: jwt.NewNumericDate(now.UTC().Add(-5 * time.Second)),
			IssuedAt:  jwt.NewNumericDate(now.UTC()),
			ID:        hex.EncodeToString(jtiBytes),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return tok.SignedString(j.signingKey)
}

func (j *JWTIssuer) Parse(tokenStr string) (domain.AuthClaims, error) {
	parsed, err := jwt.ParseWithClaims(
		tokenStr,
		&customClaims{},
		func(t *jwt.Token) (any, error) {
			return j.signingKey, nil
		},
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(j.issuer),
		jwt.WithAudience(j.audience),
		jwt.WithExpirationRequired(),
		jwt.WithTimeFunc(j.clock.Now),
	)
	if err != nil || !parsed.Valid {
		return domain.AuthClaims{}, errors.New("invalid jwt")
	}
	claims, ok := parsed.Claims.(*customClaims)
	if !ok || claims.Subject == "" || claims.ExpiresAt == nil {
		return domain.AuthClaims{}, errors.New("malformed jwt claims")
	}
	return domain.AuthClaims{
		Subject:   claims.Subject,
		Scope:     claims.Scope,
		JTI:       claims.ID,
		Issuer:    claims.Issuer,
		Audience:  j.audience,
		ExpiresAt: claims.ExpiresAt.Time,
	}, nil
}
