package httpadapter

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"strconv"
	"strings"
	"sync"
	"time"
)

const devChallengeDifficulty = 12

type powChallengePayload struct {
	ID         string `json:"id"`
	Salt       string `json:"salt"`
	Difficulty int    `json:"diff"`
	ExpiresAt  int64  `json:"exp"`
}

type powGate struct {
	secret []byte
	mu     sync.Mutex
	spent  map[string]int64
}

func newPowGate() *powGate {
	secret := make([]byte, 32)
	_, _ = rand.Read(secret)
	return &powGate{
		secret: secret,
		spent:  make(map[string]int64),
	}
}

func (g *powGate) Issue(now time.Time) (token string, salt string, difficulty int, expiresAt time.Time, err error) {
	idBytes := make([]byte, 16)
	if _, err := rand.Read(idBytes); err != nil {
		return "", "", 0, time.Time{}, err
	}
	saltBytes := make([]byte, 16)
	if _, err := rand.Read(saltBytes); err != nil {
		return "", "", 0, time.Time{}, err
	}
	salt = hex.EncodeToString(saltBytes)
	expiresAt = now.Add(5 * time.Minute).UTC()
	payload := powChallengePayload{
		ID:         hex.EncodeToString(idBytes),
		Salt:       salt,
		Difficulty: devChallengeDifficulty,
		ExpiresAt:  expiresAt.Unix(),
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", "", 0, time.Time{}, err
	}
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	sig := g.sign(encoded)
	return encoded + "." + sig, salt, devChallengeDifficulty, expiresAt, nil
}

func (g *powGate) VerifyAndConsume(token, nonce string, now time.Time) bool {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 {
		return false
	}
	sigBytes, err := hex.DecodeString(parts[1])
	if err != nil {
		return false
	}
	wantHex := g.sign(parts[0])
	wantBytes, err := hex.DecodeString(wantHex)
	if err != nil || !hmac.Equal(sigBytes, wantBytes) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false
	}
	var payload powChallengePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return false
	}
	nowUnix := now.UTC().Unix()
	if nowUnix > payload.ExpiresAt || payload.Difficulty < 8 || payload.Difficulty > 24 {
		return false
	}
	trimmedNonce := strings.TrimSpace(nonce)
	if trimmedNonce == "" || len(trimmedNonce) > 32 {
		return false
	}
	if _, err := strconv.ParseInt(trimmedNonce, 10, 64); err != nil {
		return false
	}
	sum := sha256.Sum256([]byte(payload.Salt + ":" + trimmedNonce))
	if !hasLeadingZeroBits(sum[:], payload.Difficulty) {
		return false
	}

	g.mu.Lock()
	defer g.mu.Unlock()
	for id, exp := range g.spent {
		if nowUnix > exp {
			delete(g.spent, id)
		}
	}
	if _, exists := g.spent[payload.ID]; exists {
		return false
	}
	g.spent[payload.ID] = payload.ExpiresAt
	return true
}

func (g *powGate) sign(encoded string) string {
	mac := hmac.New(sha256.New, g.secret)
	mac.Write([]byte(encoded))
	return hex.EncodeToString(mac.Sum(nil))
}

func hasLeadingZeroBits(hash []byte, bits int) bool {
	fullBytes := bits / 8
	remBits := bits % 8
	if fullBytes >= len(hash) {
		return false
	}
	for i := 0; i < fullBytes; i++ {
		if hash[i] != 0 {
			return false
		}
	}
	if remBits == 0 {
		return true
	}
	mask := byte(0xff << (8 - remBits))
	return (hash[fullBytes] & mask) == 0
}
