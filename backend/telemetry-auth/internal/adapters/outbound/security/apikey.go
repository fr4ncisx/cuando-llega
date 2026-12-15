package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net"
	"strings"

	"cuandollega/telemetry-auth/internal/domain"
)

const apiKeyPrefix = "cl_dev_"

func (h *Argon2idHasher) Hash(password string) (string, error) {
	return HashPassword(password)
}

type DeveloperCrypto struct {
	ipSalt []byte
}

func NewDeveloperCrypto(salt ...string) DeveloperCrypto {
	var key []byte
	if len(salt) > 0 && salt[0] != "" {
		sum := sha256.Sum256([]byte("ip-audit-salt:" + salt[0]))
		key = sum[:]
	} else {
		buf := make([]byte, 32)
		_, _ = rand.Read(buf)
		key = buf
	}
	return DeveloperCrypto{ipSalt: key}
}

func (DeveloperCrypto) GenerateDeveloperAPIKey() (plaintext string, prefix string, keyHash string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", "", fmt.Errorf("generate api key entropy: %w", err)
	}
	secretHex := hex.EncodeToString(buf)
	plaintext = apiKeyPrefix + secretHex
	prefix = apiKeyPrefix + secretHex[:8]
	keyHash = HashAPIKey(plaintext)
	return plaintext, prefix, keyHash, nil
}

func (DeveloperCrypto) HashAPIKey(plaintext string) string {
	return HashAPIKey(plaintext)
}

func (DeveloperCrypto) NewOpaqueID() (string, error) {
	return NewOpaqueID()
}

func (DeveloperCrypto) NewClientSupportHash(appVersion string) (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate client hash entropy: %w", err)
	}
	h := sha256.New()
	h.Write(buf)
	h.Write([]byte(":"))
	h.Write([]byte(strings.TrimSpace(appVersion)))
	return hex.EncodeToString(h.Sum(nil)), nil
}

func (DeveloperCrypto) NewBugReportCode() (string, error) {
	buf := make([]byte, 4)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate bug report code entropy: %w", err)
	}
	return "RPT-" + strings.ToUpper(hex.EncodeToString(buf)), nil
}

func (c DeveloperCrypto) HashClientIP(ip string) string {
	mac := hmac.New(sha256.New, c.ipSalt)
	mac.Write([]byte(strings.TrimSpace(ip)))
	return hex.EncodeToString(mac.Sum(nil))
}

func (c DeveloperCrypto) HashSignal(scope string, value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}
	mac := hmac.New(sha256.New, c.ipSalt)
	mac.Write([]byte(scope))
	mac.Write([]byte(":"))
	mac.Write([]byte(trimmed))
	return hex.EncodeToString(mac.Sum(nil))
}

func (c DeveloperCrypto) ComputeAbuseFingerprint(
	rawIP string,
	userAgent string,
	acceptLanguage string,
	deviceFP string,
	clientHash string,
) domain.AbuseFingerprint {
	cleanIP := strings.TrimSpace(rawIP)
	subnet := extractIPSubnet(cleanIP)
	normUA := normalizeLowerTrim(userAgent, 256)
	normLang := normalizePrimaryLang(acceptLanguage)

	var uaLangHash string
	if normUA != "" || normLang != "" {
		uaLangHash = c.HashSignal("ualang", normUA+"|"+normLang)
	}
	var subnetUAHash string
	if subnet != "" && (normUA != "" || normLang != "") {
		subnetUAHash = c.HashSignal("subnetua", subnet+"|"+normUA+"|"+normLang)
	}
	return domain.AbuseFingerprint{
		IPHash:       c.HashSignal("ip", cleanIP),
		SubnetUAHash: subnetUAHash,
		UALangHash:   uaLangHash,
		DeviceFPHash: c.HashSignal("devicefp", normalizeLowerTrim(deviceFP, 128)),
		ClientHash:   c.HashSignal("clienthash", normalizeLowerTrim(clientHash, 128)),
	}
}

func extractIPSubnet(rawIP string) string {
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil {
		return ""
	}
	if v4 := ip.To4(); v4 != nil {
		return fmt.Sprintf("%d.%d.%d.0/24", v4[0], v4[1], v4[2])
	}
	masked := ip.Mask(net.CIDRMask(48, 128))
	return masked.String()
}

func normalizeLowerTrim(raw string, maxLen int) string {
	clean := strings.TrimSpace(strings.ToLower(raw))
	if len(clean) > maxLen {
		return clean[:maxLen]
	}
	return clean
}

func normalizePrimaryLang(raw string) string {
	clean := normalizeLowerTrim(raw, 64)
	if clean == "" {
		return ""
	}
	if idx := strings.IndexAny(clean, ",;"); idx >= 0 {
		clean = clean[:idx]
	}
	return strings.TrimSpace(clean)
}

func HashAPIKey(plaintext string) string {
	trimmed := strings.TrimSpace(plaintext)
	sum := sha256.Sum256([]byte(trimmed))
	return hex.EncodeToString(sum[:])
}

func NewOpaqueID() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate id entropy: %w", err)
	}
	return hex.EncodeToString(buf), nil
}
