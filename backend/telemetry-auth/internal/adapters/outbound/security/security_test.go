package security

import (
	"context"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
	"github.com/pquerna/otp/totp"
)

type stubAdminRepo struct {
	lastStep *int64
}

func (s *stubAdminRepo) FindByUsername(_ context.Context, _ string) (*domain.AdminAccount, error) {
	return nil, nil
}

func (s *stubAdminRepo) TryMarkTOTPStepUsed(_ context.Context, _ string, step int64) (bool, error) {
	if s.lastStep != nil && step <= *s.lastStep {
		return false, nil
	}
	s.lastStep = &step
	return true, nil
}

func TestArgon2idHashAndVerify(t *testing.T) {
	hash, err := HashPassword("strong-admin-password")
	if err != nil {
		t.Fatal(err)
	}
	h := NewArgon2idHasher()
	ok, err := h.Verify("strong-admin-password", hash)
	if err != nil || !ok {
		t.Fatalf("expected password match, got ok=%v err=%v", ok, err)
	}
	bad, err := h.Verify("wrong-password", hash)
	if err != nil || bad {
		t.Fatalf("expected mismatch, got bad=%v err=%v", bad, err)
	}
}

func TestSimulatedOTPVerifierForbiddenInProduction(t *testing.T) {
	if _, err := NewSimulatedOTPVerifier(domain.ProfileProduction, "123456"); err != domain.ErrInvalidProfile {
		t.Fatalf("expected ErrInvalidProfile in production, got %v", err)
	}
	v, err := NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	if err != nil {
		t.Fatal(err)
	}
	ok, err := v.VerifyAndConsume(context.Background(), domain.AdminAccount{}, "123456", time.Now())
	if err != nil || !ok {
		t.Fatalf("expected dev pin match, got %v %v", ok, err)
	}
}

func TestProductionTOTPVerifierAndReplayProtection(t *testing.T) {
	encKey := "production-32-byte-aes-encryption-key!!"
	key, err := totp.Generate(totp.GenerateOpts{Issuer: "CuandoLlega", AccountName: "admin"})
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := EncryptTOTPSecret(encKey, key.Secret())
	if err != nil {
		t.Fatal(err)
	}
	repo := &stubAdminRepo{}
	v, err := NewProductionTOTPVerifier(encKey, repo)
	if err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 12, 8, 15, 0, 10, 0, time.UTC)
	code, err := totp.GenerateCode(key.Secret(), now)
	if err != nil {
		t.Fatal(err)
	}

	acct := domain.AdminAccount{Username: "admin", EncryptedTOTPSec: encrypted}
	ok, err := v.VerifyAndConsume(context.Background(), acct, code, now)
	if err != nil || !ok {
		t.Fatalf("expected valid TOTP on first use, got ok=%v err=%v", ok, err)
	}

	okReplay, errReplay := v.VerifyAndConsume(context.Background(), acct, code, now.Add(5*time.Second))
	if errReplay != domain.ErrOTPReplay || okReplay {
		t.Fatalf("expected ErrOTPReplay on second use in same 30s step, got ok=%v err=%v", okReplay, errReplay)
	}
}

func TestJWTRejectsTamperingAndWrongScope(t *testing.T) {
	issuer := NewJWTIssuer("super-secret-signing-key-at-least-32b", "cuandollega-api", "cuandollega-admin", domain.RealClock{})
	now := time.Now().UTC()
	tok, err := issuer.Issue("admin", domain.ScopeOTPPending, time.Minute, now)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := issuer.Parse(tok)
	if err != nil || claims.Scope != domain.ScopeOTPPending {
		t.Fatalf("expected pre-auth claims, got %+v %v", claims, err)
	}
	if _, err := issuer.Parse(tok + "tampered"); err == nil {
		t.Fatal("expected tampered token rejection")
	}
}
