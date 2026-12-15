package application

import (
	"context"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

type Service struct {
	clock         domain.Clock
	queue         TelemetryQueue
	telemetryRepo TelemetryRepository
	adminRepo     AdminRepository
	hasher        PasswordHasher
	otpVerifier   OTPVerifier
	tokens        TokenIssuer
	preAuthTTL    time.Duration
	accessTTL     time.Duration
	devRepo       DeveloperRepository
	devHasher     DeveloperPasswordHasher
	devCrypto     DeveloperKeyCrypto
	abuseRepo     AbuseRepository
	banIPDuration time.Duration
	clientRepo    ClientRepository
	clientHashGen ClientHashGenerator
	copyQueue     CopyAuditQueue
}

func NewService(
	clock domain.Clock,
	queue TelemetryQueue,
	telemetryRepo TelemetryRepository,
	adminRepo AdminRepository,
	hasher PasswordHasher,
	otpVerifier OTPVerifier,
	tokens TokenIssuer,
) *Service {
	return &Service{
		clock:         clock,
		queue:         queue,
		telemetryRepo: telemetryRepo,
		adminRepo:     adminRepo,
		hasher:        hasher,
		otpVerifier:   otpVerifier,
		tokens:        tokens,
		preAuthTTL:    3 * time.Minute,
		accessTTL:     15 * time.Minute,
	}
}

func (s *Service) RecordUsageEvent(ev domain.UsageEvent) error {
	normalized, err := domain.ValidateAndNormalizeUsageEvent(ev)
	if err != nil {
		return err
	}
	return s.queue.Enqueue(normalized)
}

func (s *Service) AuthenticateAdmin(ctx context.Context, username, password string) (string, time.Duration, error) {
	if len(username) < 3 || len(password) < 8 {
		s.hasher.VerifyDummy(password)
		return "", 0, domain.ErrInvalidCredentials
	}
	account, err := s.adminRepo.FindByUsername(ctx, username)
	if err != nil || account == nil {
		s.hasher.VerifyDummy(password)
		return "", 0, domain.ErrInvalidCredentials
	}
	ok, err := s.hasher.Verify(password, account.PasswordHash)
	if err != nil || !ok {
		return "", 0, domain.ErrInvalidCredentials
	}
	token, err := s.tokens.Issue(account.Username, domain.ScopeOTPPending, s.preAuthTTL, s.clock.Now())
	if err != nil {
		return "", 0, err
	}
	return token, s.preAuthTTL, nil
}

func (s *Service) VerifyAdminOTP(ctx context.Context, preAuthToken, otpCode string) (string, time.Duration, error) {
	if err := domain.ValidateOTPCodeFormat(otpCode); err != nil {
		return "", 0, err
	}
	claims, err := s.tokens.Parse(preAuthToken)
	if err != nil {
		return "", 0, domain.ErrInvalidCredentials
	}
	if claims.Scope != domain.ScopeOTPPending {
		return "", 0, domain.ErrForbiddenScope
	}
	account, err := s.adminRepo.FindByUsername(ctx, claims.Subject)
	if err != nil || account == nil {
		return "", 0, domain.ErrInvalidCredentials
	}
	valid, err := s.otpVerifier.VerifyAndConsume(ctx, *account, otpCode, s.clock.Now())
	if err != nil || !valid {
		if err != nil && err == domain.ErrOTPReplay {
			return "", 0, domain.ErrOTPReplay
		}
		return "", 0, domain.ErrInvalidCredentials
	}
	accessToken, err := s.tokens.Issue(account.Username, domain.ScopeAdminMetrics, s.accessTTL, s.clock.Now())
	if err != nil {
		return "", 0, err
	}
	return accessToken, s.accessTTL, nil
}

func (s *Service) ValidateAdminSession(token string) (domain.AuthClaims, error) {
	claims, err := s.tokens.Parse(token)
	if err != nil {
		return domain.AuthClaims{}, domain.ErrInvalidCredentials
	}
	if claims.Scope != domain.ScopeAdminMetrics {
		return domain.AuthClaims{}, domain.ErrForbiddenScope
	}
	return claims, nil
}

func (s *Service) GetDemandPeaks(ctx context.Context, fromDate, toDate time.Time, originFilter string) (domain.DemandPeaks, error) {
	if originFilter == "" {
		originFilter = "all"
	}
	if originFilter != "all" && originFilter != "santa_fe" && originFilter != "parana" {
		return domain.DemandPeaks{}, domain.ErrInvalidUsageEvent
	}
	return s.telemetryRepo.QueryPeaks(ctx, fromDate, toDate, originFilter)
}
