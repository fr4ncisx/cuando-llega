package httpadapter

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type abuseHarness struct {
	clk       *mutableClock
	repo      *memDevRepo
	issuer    *security.JWTIssuer
	handler   http.Handler
	adminAuth *http.Cookie
}

func newAbuseHarness(t *testing.T) *abuseHarness {
	t.Helper()
	clk := &mutableClock{now: time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)}
	adminHash, _ := security.HashPassword("dev-only-change-me")
	adminRepo := &memAdminRepo{account: &domain.AdminAccount{Username: "admin", PasswordHash: adminHash}}
	otpVerifier, _ := security.NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	issuer := security.NewJWTIssuer("dev-only-unsafe-replace-with-min-32-byte-secret", "cuandollega-api", "cuandollega-admin", clk)
	hasher := security.NewArgon2idHasher()
	repo := newMemDevRepo()
	svc := application.NewService(clk, &memQueue{}, &memTelemetryRepo{}, adminRepo, hasher, otpVerifier, issuer).
		WithDeveloperSupport(repo, hasher, security.NewDeveloperCrypto("abuse-test-salt")).
		WithAbuseSupport(repo, 24*time.Hour)
	h := NewHandler(svc, nil, clk, domain.ProfileDevelopment, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()
	adminTok, err := issuer.Issue("admin", domain.ScopeAdminMetrics, 48*time.Hour, clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	return &abuseHarness{
		clk:       clk,
		repo:      repo,
		issuer:    issuer,
		handler:   h,
		adminAuth: &http.Cookie{Name: CookieAdminSession, Value: adminTok},
	}
}

func (a *abuseHarness) registerAndCreateKey(t *testing.T, email, ip, fp string) (*http.Cookie, string) {
	t.Helper()
	reqCh := httptest.NewRequest(http.MethodGet, "/v1/developer/challenge", nil)
	reqCh.RemoteAddr = ip
	recCh := httptest.NewRecorder()
	a.handler.ServeHTTP(recCh, reqCh)
	var ch struct {
		Token      string `json:"token"`
		Salt       string `json:"salt"`
		Difficulty int    `json:"difficulty"`
	}
	if err := json.Unmarshal(recCh.Body.Bytes(), &ch); err != nil {
		t.Fatal(err)
	}
	nonce := ""
	for n := 0; ; n++ {
		sum := sha256.Sum256([]byte(ch.Salt + ":" + strconv.Itoa(n)))
		if hasLeadingZeroBits(sum[:], ch.Difficulty) {
			nonce = strconv.Itoa(n)
			break
		}
	}
	regBody, _ := json.Marshal(map[string]any{
		"email":           email,
		"displayName":     "Equipo Test",
		"organization":    "Org Test",
		"intendedUse":     "Integración controlada de arribos urbanos",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  ch.Token,
		"challengeNonce":  nonce,
	})
	reqReg := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(regBody))
	reqReg.RemoteAddr = ip
	reqReg.Header.Set("X-Device-Fingerprint", fp)
	recReg := httptest.NewRecorder()
	a.handler.ServeHTTP(recReg, reqReg)
	if recReg.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d: %s", recReg.Code, recReg.Body.String())
	}
	var devCookie *http.Cookie
	for _, c := range recReg.Result().Cookies() {
		if c.Name == CookieDeveloperSession {
			devCookie = c
		}
	}
	keyBody, _ := json.Marshal(map[string]string{"name": "Primary Key"})
	reqKey := httptest.NewRequest(http.MethodPost, "/v1/developer/keys", bytes.NewReader(keyBody))
	reqKey.RemoteAddr = ip
	reqKey.Header.Set("X-Device-Fingerprint", fp)
	reqKey.AddCookie(devCookie)
	recKey := httptest.NewRecorder()
	a.handler.ServeHTTP(recKey, reqKey)
	if recKey.Code != http.StatusCreated {
		t.Fatalf("expected 201 create key, got %d: %s", recKey.Code, recKey.Body.String())
	}
	var created domain.CreatedAPIKey
	if err := json.Unmarshal(recKey.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	return devCookie, created.Plaintext
}

func TestHTTP_AbuseBurstEscalationBanFingerprintAndAdminRevoke(t *testing.T) {
	a := newAbuseHarness(t)
	devCookie, apiKey := a.registerAndCreateKey(t, "scraper@santafe.gob.ar", "190.10.20.30:4000", "fp-attacker-device-01")

	verifyBody, _ := json.Marshal(map[string]string{
		"apiKey":            apiKey,
		"clientIp":          "190.10.20.30",
		"userAgent":         "ScraperBot/1.0",
		"acceptLanguage":    "es-AR",
		"deviceFingerprint": "fp-attacker-device-01",
	})

	strike1Code := 0
	for i := 0; i < 20; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyBody))
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		strike1Code = rec.Code
	}
	if strike1Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 Strike 1 cooldown on burst flood, got %d", strike1Code)
	}

	a.clk.Advance(2 * time.Minute)
	reqDuringCooldown := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyBody))
	recCooldown := httptest.NewRecorder()
	a.handler.ServeHTTP(recCooldown, reqDuringCooldown)
	if recCooldown.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 while Strike 1 cooldown active, got %d", recCooldown.Code)
	}

	a.clk.Advance(4 * time.Minute)
	strike2Code := 0
	for i := 0; i < 20; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyBody))
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusForbidden {
			strike2Code = rec.Code
			break
		}
	}
	if strike2Code != http.StatusForbidden {
		t.Fatalf("expected 403 Strike 2 suspend + ban on repeat burst, got %d", strike2Code)
	}

	reqMe := httptest.NewRequest(http.MethodGet, "/v1/developer/me", nil)
	reqMe.AddCookie(devCookie)
	recMe := httptest.NewRecorder()
	a.handler.ServeHTTP(recMe, reqMe)
	var mePayload struct {
		Developer struct {
			ID          string  `json:"id"`
			StrikeCount int     `json:"strikeCount"`
			SuspendedAt *string `json:"suspendedAt"`
		} `json:"developer"`
	}
	if err := json.Unmarshal(recMe.Body.Bytes(), &mePayload); err != nil {
		t.Fatal(err)
	}
	if mePayload.Developer.StrikeCount != 2 || mePayload.Developer.SuspendedAt == nil {
		t.Fatalf("expected suspended account with strikeCount=2, got %+v", mePayload.Developer)
	}

	a.clk.Advance(25 * time.Hour)
	reqNewIPSameFP, _ := json.Marshal(map[string]string{"email": "alt@santafe.gob.ar"})
	reqBannedFP := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(reqNewIPSameFP))
	reqBannedFP.RemoteAddr = "198.51.100.88:5000"
	reqBannedFP.Header.Set("X-Device-Fingerprint", "fp-attacker-device-01")
	recBannedFP := httptest.NewRecorder()
	a.handler.ServeHTTP(recBannedFP, reqBannedFP)
	if recBannedFP.Code != http.StatusForbidden {
		t.Fatalf("expected 403 blocking persistent fingerprint across IP rotation after 24h, got %d", recBannedFP.Code)
	}

	reqAdminOverview := httptest.NewRequest(http.MethodGet, "/v1/admin/abuse/overview", nil)
	reqAdminOverview.AddCookie(a.adminAuth)
	recOverview := httptest.NewRecorder()
	a.handler.ServeHTTP(recOverview, reqAdminOverview)
	if recOverview.Code != http.StatusOK {
		t.Fatalf("expected 200 admin abuse overview, got %d", recOverview.Code)
	}
	var overview domain.AdminAbuseOverview
	if err := json.Unmarshal(recOverview.Body.Bytes(), &overview); err != nil {
		t.Fatal(err)
	}
	if len(overview.Accounts) != 1 || len(overview.ActiveBans) != 1 || len(overview.RecentEvents) < 2 {
		t.Fatalf("unexpected overview counts: accounts=%d bans=%d events=%d", len(overview.Accounts), len(overview.ActiveBans), len(overview.RecentEvents))
	}

	reqRevokeBan := httptest.NewRequest(http.MethodDelete, "/v1/admin/abuse/bans/"+overview.ActiveBans[0].ID, nil)
	reqRevokeBan.AddCookie(a.adminAuth)
	recRevokeBan := httptest.NewRecorder()
	a.handler.ServeHTTP(recRevokeBan, reqRevokeBan)
	if recRevokeBan.Code != http.StatusOK {
		t.Fatalf("expected 200 revoking ban, got %d", recRevokeBan.Code)
	}

	reqUnsuspend := httptest.NewRequest(http.MethodPost, "/v1/admin/abuse/accounts/"+mePayload.Developer.ID+"/unsuspend", nil)
	reqUnsuspend.AddCookie(a.adminAuth)
	recUnsuspend := httptest.NewRecorder()
	a.handler.ServeHTTP(recUnsuspend, reqUnsuspend)
	if recUnsuspend.Code != http.StatusOK {
		t.Fatalf("expected 200 unsuspending developer, got %d", recUnsuspend.Code)
	}

	loginBody, _ := json.Marshal(map[string]string{"email": "scraper@santafe.gob.ar", "password": "ClaveSegura2026!"})
	reqRelogin := httptest.NewRequest(http.MethodPost, "/v1/developer/auth/login", bytes.NewReader(loginBody))
	recRelogin := httptest.NewRecorder()
	a.handler.ServeHTTP(recRelogin, reqRelogin)
	if recRelogin.Code != http.StatusOK {
		t.Fatalf("expected 200 login after unsuspend, got %d: %s", recRelogin.Code, recRelogin.Body.String())
	}
	var refreshedCookie *http.Cookie
	for _, c := range recRelogin.Result().Cookies() {
		if c.Name == CookieDeveloperSession {
			refreshedCookie = c
		}
	}

	keyAfterUnsuspend, _ := json.Marshal(map[string]string{"name": "Recovered Key"})
	reqCreateRecovered := httptest.NewRequest(http.MethodPost, "/v1/developer/keys", bytes.NewReader(keyAfterUnsuspend))
	reqCreateRecovered.RemoteAddr = "198.51.100.88:5000"
	reqCreateRecovered.Header.Set("X-Device-Fingerprint", "fp-attacker-device-01")
	reqCreateRecovered.AddCookie(refreshedCookie)
	recRecovered := httptest.NewRecorder()
	a.handler.ServeHTTP(recRecovered, reqCreateRecovered)
	if recRecovered.Code != http.StatusCreated {
		t.Fatalf("expected 201 creating key after admin unsuspend + ban revoke, got %d: %s", recRecovered.Code, recRecovered.Body.String())
	}
}

func TestHTTP_AbuseMultiOriginAndBruteForceSignals(t *testing.T) {
	a := newAbuseHarness(t)
	_, apiKey := a.registerAndCreateKey(t, "shared@santafe.gob.ar", "200.1.1.1:4000", "fp-clean-01")

	ips := []string{"200.1.1.1", "200.1.1.2", "200.1.1.3", "200.1.1.4"}
	lastCode := 0
	for _, ip := range ips {
		body, _ := json.Marshal(map[string]string{
			"apiKey":    apiKey,
			"clientIp":  ip,
			"userAgent": "Client/1.0",
		})
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(body))
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		lastCode = rec.Code
	}
	if lastCode != http.StatusTooManyRequests {
		t.Fatalf("expected 429 Strike 1 on 4 distinct IPs in 2m, got %d", lastCode)
	}

	bruteBody, _ := json.Marshal(map[string]string{
		"apiKey":            "cl_dev_00000000000000000000000000000000",
		"clientIp":          "203.0.113.77",
		"userAgent":         "KeyScanner/9.0",
		"deviceFingerprint": "fp-brute-01",
	})
	bruteStrike1 := 0
	for i := 0; i < 10; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(bruteBody))
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		bruteStrike1 = rec.Code
	}
	if bruteStrike1 != http.StatusTooManyRequests {
		t.Fatalf("expected 429 IP cooldown after 10 invalid key attempts, got %d", bruteStrike1)
	}

	a.clk.Advance(6 * time.Minute)
	bruteBanCode := 0
	for i := 0; i < 10; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(bruteBody))
		rec := httptest.NewRecorder()
		a.handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusForbidden {
			bruteBanCode = rec.Code
			break
		}
	}
	if bruteBanCode != http.StatusForbidden {
		t.Fatalf("expected 403 IP/fingerprint ban on repeated brute force, got %d", bruteBanCode)
	}
}
