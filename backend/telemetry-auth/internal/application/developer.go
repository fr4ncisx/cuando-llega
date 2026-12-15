package application

import (
	"context"
	"errors"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

var ErrDeveloperPortalDisabled = errors.New("developer portal repository not configured")

type DeveloperRepository interface {
	CreateDeveloper(ctx context.Context, account domain.DeveloperAccount) error
	FindDeveloperByEmail(ctx context.Context, email string) (*domain.DeveloperAccount, error)
	FindDeveloperByID(ctx context.Context, id string) (*domain.DeveloperAccount, error)
	ListDeveloperAPIKeys(ctx context.Context, developerID string) ([]domain.DeveloperAPIKey, error)
	CreateDeveloperAPIKey(ctx context.Context, key domain.DeveloperAPIKey, keyHash string, maxActive int) error
	RevokeDeveloperAPIKey(ctx context.Context, developerID, keyID string, revokedAt time.Time) (bool, error)
	VerifyAndTouchAPIKey(ctx context.Context, keyHash string, usedAt time.Time) (*domain.DeveloperAPIKey, error)
}

type DeveloperPasswordHasher interface {
	PasswordHasher
	Hash(password string) (string, error)
}

type DeveloperKeyCrypto interface {
	GenerateDeveloperAPIKey() (plaintext string, prefix string, keyHash string, err error)
	HashAPIKey(plaintext string) string
	NewOpaqueID() (string, error)
	ComputeAbuseFingerprint(rawIP, userAgent, acceptLanguage, deviceFP, clientHash string) domain.AbuseFingerprint
}

type DeveloperSessionResult struct {
	Token     string
	Account   domain.DeveloperAccount
	ExpiresAt time.Time
}

func (s *Service) WithDeveloperSupport(
	repo DeveloperRepository,
	hasher DeveloperPasswordHasher,
	crypto DeveloperKeyCrypto,
) *Service {
	s.devRepo = repo
	s.devHasher = hasher
	s.devCrypto = crypto
	return s
}

func (s *Service) ensureDeveloperConfigured() error {
	if s.devRepo == nil || s.devHasher == nil || s.devCrypto == nil {
		return ErrDeveloperPortalDisabled
	}
	return nil
}

func (s *Service) RegisterDeveloper(
	ctx context.Context,
	email string,
	displayName string,
	organization string,
	intendedUse string,
	acceptedTerms bool,
	password string,
) (DeveloperSessionResult, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return DeveloperSessionResult{}, err
	}
	normalizedEmail, err := domain.NormalizeDeveloperEmail(email)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	cleanName, err := domain.ValidateDeveloperDisplayName(displayName)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	cleanOrg, err := domain.ValidateDeveloperOrganization(organization)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	cleanUse, err := domain.ValidateDeveloperIntendedUse(intendedUse)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	if err := domain.ValidateAcceptedTerms(acceptedTerms); err != nil {
		return DeveloperSessionResult{}, err
	}
	if err := domain.ValidateDeveloperPassword(password); err != nil {
		return DeveloperSessionResult{}, err
	}
	id, err := s.devCrypto.NewOpaqueID()
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	passwordHash, err := s.devHasher.Hash(password)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	now := s.clock.Now().UTC()
	account := domain.DeveloperAccount{
		ID:              id,
		Email:           normalizedEmail,
		DisplayName:     cleanName,
		Organization:    cleanOrg,
		IntendedUse:     cleanUse,
		AcceptedTermsAt: now,
		PasswordHash:    passwordHash,
		CreatedAt:       now,
	}
	if err := s.devRepo.CreateDeveloper(ctx, account); err != nil {
		return DeveloperSessionResult{}, err
	}
	ttl := s.accessTTL
	if ttl <= 0 {
		ttl = 8 * time.Hour
	}
	token, err := s.tokens.Issue(account.ID, domain.ScopeDeveloperKeys, ttl, now)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	return DeveloperSessionResult{
		Token:     token,
		Account:   account,
		ExpiresAt: now.Add(ttl),
	}, nil
}

func (s *Service) AuthenticateDeveloper(ctx context.Context, email, password string) (DeveloperSessionResult, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return DeveloperSessionResult{}, err
	}
	normalizedEmail, err := domain.NormalizeDeveloperEmail(email)
	if err != nil || password == "" {
		s.devHasher.VerifyDummy("invalid-login-attempt")
		return DeveloperSessionResult{}, domain.ErrInvalidCredentials
	}
	account, err := s.devRepo.FindDeveloperByEmail(ctx, normalizedEmail)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	if account == nil {
		s.devHasher.VerifyDummy(password)
		return DeveloperSessionResult{}, domain.ErrInvalidCredentials
	}
	matched, err := s.devHasher.Verify(password, account.PasswordHash)
	if err != nil || !matched {
		return DeveloperSessionResult{}, domain.ErrInvalidCredentials
	}
	now := s.clock.Now().UTC()
	ttl := s.accessTTL
	if ttl <= 0 {
		ttl = 8 * time.Hour
	}
	token, err := s.tokens.Issue(account.ID, domain.ScopeDeveloperKeys, ttl, now)
	if err != nil {
		return DeveloperSessionResult{}, err
	}
	return DeveloperSessionResult{
		Token:     token,
		Account:   *account,
		ExpiresAt: now.Add(ttl),
	}, nil
}

func (s *Service) ValidateDeveloperSession(ctx context.Context, token string) (*domain.DeveloperAccount, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return nil, err
	}
	if strings.TrimSpace(token) == "" {
		return nil, domain.ErrInvalidCredentials
	}
	claims, err := s.tokens.Parse(token)
	if err != nil {
		return nil, domain.ErrInvalidCredentials
	}
	if claims.Scope != domain.ScopeDeveloperKeys {
		return nil, domain.ErrForbiddenScope
	}
	account, err := s.devRepo.FindDeveloperByID(ctx, claims.Subject)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, domain.ErrInvalidCredentials
	}
	return account, nil
}

func (s *Service) ListDeveloperAPIKeys(ctx context.Context, developerID string) ([]domain.DeveloperAPIKey, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return nil, err
	}
	return s.devRepo.ListDeveloperAPIKeys(ctx, developerID)
}

func (s *Service) CreateDeveloperAPIKey(ctx context.Context, developerID, name string) (domain.CreatedAPIKey, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return domain.CreatedAPIKey{}, err
	}
	cleanName, err := domain.ValidateAPIKeyName(name)
	if err != nil {
		return domain.CreatedAPIKey{}, err
	}
	keyID, err := s.devCrypto.NewOpaqueID()
	if err != nil {
		return domain.CreatedAPIKey{}, err
	}
	plaintext, prefix, keyHash, err := s.devCrypto.GenerateDeveloperAPIKey()
	if err != nil {
		return domain.CreatedAPIKey{}, err
	}
	now := s.clock.Now().UTC()
	key := domain.DeveloperAPIKey{
		ID:          keyID,
		DeveloperID: developerID,
		Name:        cleanName,
		KeyPrefix:   prefix,
		CreatedAt:   now,
	}
	if err := s.devRepo.CreateDeveloperAPIKey(ctx, key, keyHash, domain.MaxActiveDeveloperKeys); err != nil {
		return domain.CreatedAPIKey{}, err
	}
	return domain.CreatedAPIKey{
		Key:       key,
		Plaintext: plaintext,
	}, nil
}

func (s *Service) RevokeDeveloperAPIKey(ctx context.Context, developerID, keyID string) error {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return err
	}
	if strings.TrimSpace(keyID) == "" {
		return domain.ErrInvalidDevInput
	}
	revoked, err := s.devRepo.RevokeDeveloperAPIKey(ctx, developerID, strings.TrimSpace(keyID), s.clock.Now().UTC())
	if err != nil {
		return err
	}
	if !revoked {
		return domain.ErrAPIKeyNotFound
	}
	return nil
}

func (s *Service) VerifyDeveloperAPIKey(ctx context.Context, rawKey string) (*domain.DeveloperAPIKey, error) {
	if err := s.ensureDeveloperConfigured(); err != nil {
		return nil, err
	}
	trimmed := strings.TrimSpace(rawKey)
	if !strings.HasPrefix(trimmed, "cl_dev_") || len(trimmed) < 24 || len(trimmed) > 128 {
		return nil, domain.ErrInvalidAPIKey
	}
	keyHash := s.devCrypto.HashAPIKey(trimmed)
	key, err := s.devRepo.VerifyAndTouchAPIKey(ctx, keyHash, s.clock.Now().UTC())
	if err != nil {
		return nil, err
	}
	if key == nil {
		return nil, domain.ErrInvalidAPIKey
	}
	return key, nil
}
