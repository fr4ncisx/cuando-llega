package application

import (
	"context"
	"errors"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

var (
	ErrClientSupportDisabled = errors.New("client support repository not configured")
	ErrCopyBufferFull        = errors.New("copy audit buffer saturated")
)

type ClientRepository interface {
	CreateClientInstance(ctx context.Context, instance domain.ClientInstance) error
	TouchClientInstance(ctx context.Context, clientHash, appVersion string, seenAt time.Time) (*domain.ClientInstance, error)
	InsertClientCopyBatch(ctx context.Context, events []domain.ClientCopyEvent) error
	CreateBugReport(ctx context.Context, report domain.BugReport) (domain.BugReportReceipt, error)
}

type ClientHashGenerator interface {
	NewClientSupportHash(appVersion string) (string, error)
	NewBugReportCode() (string, error)
	HashClientIP(ip string) string
}

type CopyAuditQueue interface {
	EnqueueCopy(ev domain.ClientCopyEvent) error
}

func (s *Service) WithClientSupport(
	repo ClientRepository,
	gen ClientHashGenerator,
	copyQueue CopyAuditQueue,
) *Service {
	s.clientRepo = repo
	s.clientHashGen = gen
	s.copyQueue = copyQueue
	return s
}

func (s *Service) RegisterOrTouchClient(
	ctx context.Context,
	appVersion string,
	existingHash string,
) (domain.ClientInstance, bool, error) {
	if s.clientRepo == nil || s.clientHashGen == nil {
		return domain.ClientInstance{}, false, ErrClientSupportDisabled
	}
	validVersion, err := domain.ValidateAppVersion(appVersion)
	if err != nil {
		return domain.ClientInstance{}, false, err
	}
	now := s.clock.Now().UTC()

	if normHash, ok := domain.NormalizeClientHash(existingHash); ok {
		touched, err := s.clientRepo.TouchClientInstance(ctx, normHash, validVersion, now)
		if err != nil {
			return domain.ClientInstance{}, false, err
		}
		if touched != nil {
			return *touched, false, nil
		}
	}

	newHash, err := s.clientHashGen.NewClientSupportHash(validVersion)
	if err != nil {
		return domain.ClientInstance{}, false, err
	}
	instance := domain.ClientInstance{
		ClientHash:  newHash,
		AppVersion:  validVersion,
		FirstSeenAt: now,
		LastSeenAt:  now,
	}
	if err := s.clientRepo.CreateClientInstance(ctx, instance); err != nil {
		return domain.ClientInstance{}, false, err
	}
	return instance, true, nil
}

func (s *Service) RecordClientCopy(rawIP string, ev domain.ClientCopyEvent) error {
	if s.clientRepo == nil || s.clientHashGen == nil || s.copyQueue == nil {
		return ErrClientSupportDisabled
	}
	ev.IPHash = s.clientHashGen.HashClientIP(rawIP)
	ev.CopiedAt = s.clock.Now().UTC()
	normalized, err := domain.ValidateAndNormalizeCopyEvent(ev)
	if err != nil {
		return err
	}
	return s.copyQueue.EnqueueCopy(normalized)
}

func (s *Service) SubmitBugReport(
	ctx context.Context,
	rawIP string,
	report domain.BugReport,
) (domain.BugReportReceipt, error) {
	if s.clientRepo == nil || s.clientHashGen == nil {
		return domain.BugReportReceipt{}, ErrClientSupportDisabled
	}
	report.IPHash = s.clientHashGen.HashClientIP(rawIP)
	report.CreatedAt = s.clock.Now().UTC()
	normalized, err := domain.ValidateAndNormalizeBugReport(report)
	if err != nil {
		return domain.BugReportReceipt{}, err
	}
	code, err := s.clientHashGen.NewBugReportCode()
	if err != nil {
		return domain.BugReportReceipt{}, err
	}
	normalized.ReportCode = code
	return s.clientRepo.CreateBugReport(ctx, normalized)
}
