package application

import (
	"context"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

type AbuseRepository interface {
	FindActiveAbuseBan(ctx context.Context, fp domain.AbuseFingerprint, now time.Time) (*domain.AbuseBanRecord, error)
	RecordAbuseStrike(
		ctx context.Context,
		eventID string,
		banID string,
		developerID string,
		keyID string,
		signal string,
		reason string,
		fp domain.AbuseFingerprint,
		cooldownDuration time.Duration,
		banIPDuration time.Duration,
		now time.Time,
	) (int, *domain.AbuseBanRecord, error)
	RecordAnonymousAbuseAction(
		ctx context.Context,
		eventID string,
		banID string,
		signal string,
		actionTaken string,
		reason string,
		fp domain.AbuseFingerprint,
		banIPDuration time.Duration,
		createBan bool,
		now time.Time,
	) (*domain.AbuseBanRecord, error)
	ListAdminAbuseOverview(ctx context.Context, now time.Time) (domain.AdminAbuseOverview, error)
	UnsuspendDeveloperAccount(ctx context.Context, developerID string) (bool, error)
	RevokeAbuseBan(ctx context.Context, banID string, revokedAt time.Time) (bool, error)
}

func (s *Service) WithAbuseSupport(repo AbuseRepository, banIPDuration time.Duration) *Service {
	s.abuseRepo = repo
	if banIPDuration <= 0 {
		banIPDuration = domain.DefaultAbuseIPBanDuration
	}
	s.banIPDuration = banIPDuration
	return s
}

func (s *Service) ComputeAbuseFingerprint(
	rawIP string,
	userAgent string,
	acceptLanguage string,
	deviceFP string,
	clientHash string,
) domain.AbuseFingerprint {
	if s.devCrypto == nil {
		return domain.AbuseFingerprint{}
	}
	return s.devCrypto.ComputeAbuseFingerprint(rawIP, userAgent, acceptLanguage, deviceFP, clientHash)
}

func (s *Service) CheckAbuseBan(ctx context.Context, fp domain.AbuseFingerprint) (*domain.AbuseBanRecord, error) {
	if s.abuseRepo == nil {
		return nil, nil
	}
	return s.abuseRepo.FindActiveAbuseBan(ctx, fp, s.clock.Now().UTC())
}

func (s *Service) IsDeveloperCooldownActive(ctx context.Context, developerID string) (bool, int) {
	if s.devRepo == nil || strings.TrimSpace(developerID) == "" {
		return false, 0
	}
	acct, err := s.devRepo.FindDeveloperByID(ctx, developerID)
	if err != nil || acct == nil || acct.CooldownUntil == nil {
		return false, 0
	}
	now := s.clock.Now().UTC()
	if !now.Before(*acct.CooldownUntil) {
		return false, 0
	}
	waitSec := int(acct.CooldownUntil.Sub(now).Seconds()) + 1
	if waitSec < 1 {
		waitSec = 1
	}
	return true, waitSec
}

func (s *Service) RecordDeveloperAbuseStrike(
	ctx context.Context,
	developerID string,
	keyID string,
	signal string,
	reason string,
	fp domain.AbuseFingerprint,
) (int, *domain.AbuseBanRecord, error) {
	if s.abuseRepo == nil || s.devCrypto == nil {
		return 0, nil, nil
	}
	eventID, err := s.devCrypto.NewOpaqueID()
	if err != nil {
		return 0, nil, err
	}
	banID, err := s.devCrypto.NewOpaqueID()
	if err != nil {
		return 0, nil, err
	}
	banDur := s.banIPDuration
	if banDur <= 0 {
		banDur = domain.DefaultAbuseIPBanDuration
	}
	return s.abuseRepo.RecordAbuseStrike(
		ctx,
		eventID,
		banID,
		developerID,
		keyID,
		signal,
		reason,
		fp,
		domain.StrikeCooldownDuration,
		banDur,
		s.clock.Now().UTC(),
	)
}

func (s *Service) RecordAnonymousAbuseAction(
	ctx context.Context,
	signal string,
	actionTaken string,
	reason string,
	fp domain.AbuseFingerprint,
	createBan bool,
) (*domain.AbuseBanRecord, error) {
	if s.abuseRepo == nil || s.devCrypto == nil {
		return nil, nil
	}
	eventID, err := s.devCrypto.NewOpaqueID()
	if err != nil {
		return nil, err
	}
	banID := ""
	if createBan {
		banID, err = s.devCrypto.NewOpaqueID()
		if err != nil {
			return nil, err
		}
	}
	banDur := s.banIPDuration
	if banDur <= 0 {
		banDur = domain.DefaultAbuseIPBanDuration
	}
	return s.abuseRepo.RecordAnonymousAbuseAction(
		ctx,
		eventID,
		banID,
		signal,
		actionTaken,
		reason,
		fp,
		banDur,
		createBan,
		s.clock.Now().UTC(),
	)
}

func (s *Service) GetAdminAbuseOverview(ctx context.Context) (domain.AdminAbuseOverview, error) {
	if s.abuseRepo == nil {
		return domain.AdminAbuseOverview{
			Accounts:     make([]domain.DeveloperAbuseStatus, 0),
			ActiveBans:   make([]domain.AbuseBanRecord, 0),
			RecentEvents: make([]domain.AbuseEventRecord, 0),
		}, nil
	}
	return s.abuseRepo.ListAdminAbuseOverview(ctx, s.clock.Now().UTC())
}

func (s *Service) UnsuspendDeveloperAccount(ctx context.Context, developerID string) error {
	if s.abuseRepo == nil {
		return ErrDeveloperPortalDisabled
	}
	if strings.TrimSpace(developerID) == "" {
		return domain.ErrInvalidDevInput
	}
	ok, err := s.abuseRepo.UnsuspendDeveloperAccount(ctx, strings.TrimSpace(developerID))
	if err != nil {
		return err
	}
	if !ok {
		return domain.ErrAPIKeyNotFound
	}
	return nil
}

func (s *Service) RevokeAbuseBan(ctx context.Context, banID string) error {
	if s.abuseRepo == nil {
		return ErrDeveloperPortalDisabled
	}
	if strings.TrimSpace(banID) == "" {
		return domain.ErrInvalidDevInput
	}
	ok, err := s.abuseRepo.RevokeAbuseBan(ctx, strings.TrimSpace(banID), s.clock.Now().UTC())
	if err != nil {
		return err
	}
	if !ok {
		return domain.ErrAPIKeyNotFound
	}
	return nil
}
