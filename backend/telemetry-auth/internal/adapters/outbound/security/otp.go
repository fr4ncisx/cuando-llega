package security

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"io"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
	"github.com/pquerna/otp"
	"github.com/pquerna/otp/totp"
)

type SimulatedOTPVerifier struct {
	pin string
}

func NewSimulatedOTPVerifier(profile domain.RuntimeProfile, pin string) (*SimulatedOTPVerifier, error) {
	if profile != domain.ProfileDevelopment {
		return nil, domain.ErrInvalidProfile
	}
	if err := domain.ValidateOTPCodeFormat(pin); err != nil {
		return nil, err
	}
	return &SimulatedOTPVerifier{pin: pin}, nil
}

func (v *SimulatedOTPVerifier) VerifyAndConsume(_ context.Context, _ domain.AdminAccount, otpCode string, _ time.Time) (bool, error) {
	return subtle.ConstantTimeCompare([]byte(otpCode), []byte(v.pin)) == 1, nil
}

type ProductionTOTPVerifier struct {
	encKey    [32]byte
	adminRepo application.AdminRepository
}

func NewProductionTOTPVerifier(encryptionKey string, repo application.AdminRepository) (*ProductionTOTPVerifier, error) {
	if len(encryptionKey) < 32 {
		return nil, domain.ErrInvalidProfile
	}
	return &ProductionTOTPVerifier{
		encKey:    sha256.Sum256([]byte(encryptionKey)),
		adminRepo: repo,
	}, nil
}

func EncryptTOTPSecret(encryptionKey, plainSecret string) ([]byte, error) {
	key := sha256.Sum256([]byte(encryptionKey))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, []byte(plainSecret), nil), nil
}

func (v *ProductionTOTPVerifier) decryptSecret(ciphertext []byte) (string, error) {
	block, err := aes.NewCipher(v.encKey[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(ciphertext) < gcm.NonceSize() {
		return "", errors.New("corrupt encrypted totp secret")
	}
	nonce, data := ciphertext[:gcm.NonceSize()], ciphertext[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, data, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func (v *ProductionTOTPVerifier) VerifyAndConsume(ctx context.Context, account domain.AdminAccount, otpCode string, now time.Time) (bool, error) {
	if len(account.EncryptedTOTPSec) == 0 {
		return false, nil
	}
	secret, err := v.decryptSecret(account.EncryptedTOTPSec)
	if err != nil {
		return false, err
	}

	opts := totp.ValidateOpts{
		Period:    30,
		Skew:      1,
		Digits:    otp.DigitsSix,
		Algorithm: otp.AlgorithmSHA1,
	}
	currentStep := now.UTC().Unix() / int64(opts.Period)
	for offset := int64(-int64(opts.Skew)); offset <= int64(opts.Skew); offset++ {
		candidateTime := time.Unix((currentStep+offset)*int64(opts.Period), 0).UTC()
		ok, valErr := totp.ValidateCustom(otpCode, secret, candidateTime, totp.ValidateOpts{
			Period:    opts.Period,
			Skew:      0,
			Digits:    opts.Digits,
			Algorithm: opts.Algorithm,
		})
		if valErr != nil || !ok {
			continue
		}
		step := currentStep + offset
		if account.LastTOTPStepUsed != nil && step <= *account.LastTOTPStepUsed {
			return false, domain.ErrOTPReplay
		}
		marked, markErr := v.adminRepo.TryMarkTOTPStepUsed(ctx, account.Username, step)
		if markErr != nil {
			return false, markErr
		}
		if !marked {
			return false, domain.ErrOTPReplay
		}
		return true, nil
	}
	return false, nil
}
