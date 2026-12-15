package application

import (
	"context"
	"errors"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

var ErrTelemetryBufferFull = errors.New("telemetry ingestion buffer saturated")

type TelemetryQueue interface {
	Enqueue(ev domain.UsageEvent) error
}

type TelemetryRepository interface {
	InsertBatch(ctx context.Context, events []domain.UsageEvent) error
	QueryPeaks(ctx context.Context, fromDate, toDate time.Time, originFilter string) (domain.DemandPeaks, error)
}

type AdminRepository interface {
	FindByUsername(ctx context.Context, username string) (*domain.AdminAccount, error)
	TryMarkTOTPStepUsed(ctx context.Context, username string, step int64) (bool, error)
}

type PasswordHasher interface {
	Verify(password, encodedHash string) (bool, error)
	VerifyDummy(password string)
}

type OTPVerifier interface {
	VerifyAndConsume(ctx context.Context, account domain.AdminAccount, otpCode string, now time.Time) (bool, error)
}

type TokenIssuer interface {
	Issue(username string, scope domain.AuthScope, ttl time.Duration, now time.Time) (string, error)
	Parse(tokenStr string) (domain.AuthClaims, error)
}
