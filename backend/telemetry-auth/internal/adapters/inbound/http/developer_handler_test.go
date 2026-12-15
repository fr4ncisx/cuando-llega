package httpadapter

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sort"
	"strconv"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type mutableClock struct {
	now time.Time
}

func (c *mutableClock) Now() time.Time { return c.now }

func (c *mutableClock) Advance(d time.Duration) { c.now = c.now.Add(d) }

type memDevRepo struct {
	accounts map[string]domain.DeveloperAccount
	byEmail  map[string]string
	keys     map[string]domain.DeveloperAPIKey
	hashes   map[string]string
	bans     []domain.AbuseBanRecord
	events   []domain.AbuseEventRecord
}

func newMemDevRepo() *memDevRepo {
	return &memDevRepo{
		accounts: make(map[string]domain.DeveloperAccount),
		byEmail:  make(map[string]string),
		keys:     make(map[string]domain.DeveloperAPIKey),
		hashes:   make(map[string]string),
	}
}

func (r *memDevRepo) CreateDeveloper(_ context.Context, acct domain.DeveloperAccount) error {
	if _, exists := r.byEmail[acct.Email]; exists {
		return domain.ErrEmailAlreadyExists
	}
	r.accounts[acct.ID] = acct
	r.byEmail[acct.Email] = acct.ID
	return nil
}

func (r *memDevRepo) FindDeveloperByEmail(_ context.Context, email string) (*domain.DeveloperAccount, error) {
	id, ok := r.byEmail[email]
	if !ok {
		return nil, nil
	}
	acct := r.accounts[id]
	return &acct, nil
}

func (r *memDevRepo) FindDeveloperByID(_ context.Context, id string) (*domain.DeveloperAccount, error) {
	acct, ok := r.accounts[id]
	if !ok {
		return nil, nil
	}
	return &acct, nil
}

func (r *memDevRepo) ListDeveloperAPIKeys(_ context.Context, developerID string) ([]domain.DeveloperAPIKey, error) {
	out := make([]domain.DeveloperAPIKey, 0)
	for _, k := range r.keys {
		if k.DeveloperID == developerID {
			out = append(out, k)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

func (r *memDevRepo) CreateDeveloperAPIKey(_ context.Context, key domain.DeveloperAPIKey, keyHash string, maxActive int) error {
	active := 0
	for _, existing := range r.keys {
		if existing.DeveloperID == key.DeveloperID && existing.RevokedAt == nil {
			active++
		}
	}
	if active >= maxActive {
		return domain.ErrKeyLimitReached
	}
	r.keys[key.ID] = key
	r.hashes[keyHash] = key.ID
	return nil
}

func (r *memDevRepo) RevokeDeveloperAPIKey(_ context.Context, developerID, keyID string, revokedAt time.Time) (bool, error) {
	k, ok := r.keys[keyID]
	if !ok || k.DeveloperID != developerID || k.RevokedAt != nil {
		return false, nil
	}
	k.RevokedAt = &revokedAt
	r.keys[keyID] = k
	return true, nil
}

func (r *memDevRepo) VerifyAndTouchAPIKey(_ context.Context, keyHash string, usedAt time.Time) (*domain.DeveloperAPIKey, error) {
	id, ok := r.hashes[keyHash]
	if !ok {
		return nil, nil
	}
	k := r.keys[id]
	if k.RevokedAt != nil {
		return nil, nil
	}
	acct, hasAcct := r.accounts[k.DeveloperID]
	if hasAcct && acct.SuspendedAt != nil {
		return nil, nil
	}
	k.LastUsedAt = &usedAt
	r.keys[id] = k
	return &k, nil
}

func (r *memDevRepo) FindActiveAbuseBan(_ context.Context, fp domain.AbuseFingerprint, now time.Time) (*domain.AbuseBanRecord, error) {
	for i := len(r.bans) - 1; i >= 0; i-- {
		b := r.bans[i]
		if b.RevokedAt != nil {
			continue
		}
		if matchBanFingerprint(b, fp, now) {
			return &b, nil
		}
	}
	return nil, nil
}

func matchBanFingerprint(b domain.AbuseBanRecord, fp domain.AbuseFingerprint, now time.Time) bool {
	if fp.IPHash != "" && b.IPHash == fp.IPHash && b.IPExpiresAt.After(now) {
		return true
	}
	if fp.SubnetUAHash != "" && b.SubnetUAHash == fp.SubnetUAHash && b.IPExpiresAt.After(now) {
		return true
	}
	if b.PersistentFP && fp.DeviceFPHash != "" && b.DeviceFPHash == fp.DeviceFPHash {
		return true
	}
	if b.PersistentFP && fp.ClientHash != "" && b.ClientHash == fp.ClientHash {
		return true
	}
	return false
}

func (r *memDevRepo) RecordAbuseStrike(
	_ context.Context,
	eventID, banID, developerID, keyID, signal, reason string,
	fp domain.AbuseFingerprint,
	cooldownDuration, banIPDuration time.Duration,
	now time.Time,
) (int, *domain.AbuseBanRecord, error) {
	acct, ok := r.accounts[developerID]
	if !ok {
		return 0, nil, domain.ErrInvalidCredentials
	}
	if acct.SuspendedAt != nil {
		return 2, nil, nil
	}
	if acct.LastStrikeAt != nil && now.Before(acct.LastStrikeAt.Add(cooldownDuration)) {
		return acct.StrikeCount, nil, nil
	}
	acct.StrikeCount++
	acct.LastStrikeAt = &now
	acct.LastStrikeReason = reason
	actionTaken := "strike_1_cooldown"
	var createdBan *domain.AbuseBanRecord
	if acct.StrikeCount == 1 {
		cd := now.Add(cooldownDuration)
		acct.CooldownUntil = &cd
	} else {
		acct.StrikeCount = 2
		acct.CooldownUntil = nil
		acct.SuspendedAt = &now
		acct.SuspensionReason = reason
		actionTaken = "strike_2_suspend_and_ban"
		for id, k := range r.keys {
			if k.DeveloperID == developerID && k.RevokedAt == nil {
				k.RevokedAt = &now
				r.keys[id] = k
			}
		}
		ban := domain.AbuseBanRecord{
			ID:           banID,
			DeveloperID:  developerID,
			IPHash:       fp.IPHash,
			SubnetUAHash: fp.SubnetUAHash,
			UALangHash:   fp.UALangHash,
			DeviceFPHash: fp.DeviceFPHash,
			ClientHash:   fp.ClientHash,
			Reason:       reason,
			StrikeLevel:  2,
			PersistentFP: true,
			IPExpiresAt:  now.Add(banIPDuration),
			CreatedAt:    now,
		}
		r.bans = append(r.bans, ban)
		createdBan = &ban
	}
	r.accounts[developerID] = acct
	r.events = append(r.events, domain.AbuseEventRecord{
		ID:           eventID,
		DeveloperID:  developerID,
		KeyID:        keyID,
		Signal:       signal,
		ActionTaken:  actionTaken,
		IPHash:       fp.IPHash,
		DeviceFPHash: fp.DeviceFPHash,
		Detail:       reason,
		CreatedAt:    now,
	})
	return acct.StrikeCount, createdBan, nil
}

func (r *memDevRepo) RecordAnonymousAbuseAction(
	_ context.Context,
	eventID, banID, signal, actionTaken, reason string,
	fp domain.AbuseFingerprint,
	banIPDuration time.Duration,
	createBan bool,
	now time.Time,
) (*domain.AbuseBanRecord, error) {
	var createdBan *domain.AbuseBanRecord
	if createBan {
		ban := domain.AbuseBanRecord{
			ID:           banID,
			IPHash:       fp.IPHash,
			SubnetUAHash: fp.SubnetUAHash,
			UALangHash:   fp.UALangHash,
			DeviceFPHash: fp.DeviceFPHash,
			ClientHash:   fp.ClientHash,
			Reason:       reason,
			StrikeLevel:  2,
			PersistentFP: true,
			IPExpiresAt:  now.Add(banIPDuration),
			CreatedAt:    now,
		}
		r.bans = append(r.bans, ban)
		createdBan = &ban
	}
	r.events = append(r.events, domain.AbuseEventRecord{
		ID:           eventID,
		Signal:       signal,
		ActionTaken:  actionTaken,
		IPHash:       fp.IPHash,
		DeviceFPHash: fp.DeviceFPHash,
		Detail:       reason,
		CreatedAt:    now,
	})
	return createdBan, nil
}

func (r *memDevRepo) ListAdminAbuseOverview(_ context.Context, _ time.Time) (domain.AdminAbuseOverview, error) {
	out := domain.AdminAbuseOverview{
		Accounts:     make([]domain.DeveloperAbuseStatus, 0),
		ActiveBans:   make([]domain.AbuseBanRecord, 0),
		RecentEvents: append([]domain.AbuseEventRecord(nil), r.events...),
	}
	for _, a := range r.accounts {
		if a.StrikeCount > 0 || a.SuspendedAt != nil {
			out.Accounts = append(out.Accounts, domain.DeveloperAbuseStatus{
				ID:               a.ID,
				Email:            a.Email,
				DisplayName:      a.DisplayName,
				Organization:     a.Organization,
				StrikeCount:      a.StrikeCount,
				LastStrikeReason: a.LastStrikeReason,
				LastStrikeAt:     a.LastStrikeAt,
				CooldownUntil:    a.CooldownUntil,
				SuspendedAt:      a.SuspendedAt,
				SuspensionReason: a.SuspensionReason,
			})
		}
	}
	for _, b := range r.bans {
		if b.RevokedAt == nil {
			out.ActiveBans = append(out.ActiveBans, b)
		}
	}
	return out, nil
}

func (r *memDevRepo) UnsuspendDeveloperAccount(_ context.Context, developerID string) (bool, error) {
	acct, ok := r.accounts[developerID]
	if !ok {
		return false, nil
	}
	acct.StrikeCount = 0
	acct.LastStrikeAt = nil
	acct.LastStrikeReason = ""
	acct.CooldownUntil = nil
	acct.SuspendedAt = nil
	acct.SuspensionReason = ""
	r.accounts[developerID] = acct
	return true, nil
}

func (r *memDevRepo) RevokeAbuseBan(_ context.Context, banID string, revokedAt time.Time) (bool, error) {
	for i := range r.bans {
		if r.bans[i].ID == banID && r.bans[i].RevokedAt == nil {
			r.bans[i].RevokedAt = &revokedAt
			return true, nil
		}
	}
	return false, nil
}

func TestHTTP_DeveloperAuthScopeIsolationKeyLimitAndRateLimit(t *testing.T) {
	clk := &mutableClock{now: time.Date(2026, 12, 8, 18, 0, 0, 0, time.UTC)}
	adminHash, _ := security.HashPassword("dev-only-change-me")
	adminRepo := &memAdminRepo{
		account: &domain.AdminAccount{
			Username:     "admin",
			PasswordHash: adminHash,
		},
	}
	otpVerifier, _ := security.NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	issuer := security.NewJWTIssuer("dev-only-unsafe-replace-with-min-32-byte-secret", "cuandollega-api", "cuandollega-admin", clk)
	hasher := security.NewArgon2idHasher()
	devRepo := newMemDevRepo()
	svc := application.NewService(clk, &memQueue{}, &memTelemetryRepo{}, adminRepo, hasher, otpVerifier, issuer).
		WithDeveloperSupport(devRepo, hasher, security.NewDeveloperCrypto("test-salt")).
		WithAbuseSupport(devRepo, 24*time.Hour)
	h := NewHandler(svc, nil, clk, domain.ProfileDevelopment, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	solveChallenge := func(ip string) (string, string) {
		reqCh := httptest.NewRequest(http.MethodGet, "/v1/developer/challenge", nil)
		reqCh.RemoteAddr = ip
		recCh := httptest.NewRecorder()
		h.ServeHTTP(recCh, reqCh)
		if recCh.Code != http.StatusOK {
			t.Fatalf("expected 200 challenge, got %d", recCh.Code)
		}
		var ch struct {
			Token      string `json:"token"`
			Salt       string `json:"salt"`
			Difficulty int    `json:"difficulty"`
		}
		if err := json.Unmarshal(recCh.Body.Bytes(), &ch); err != nil {
			t.Fatal(err)
		}
		for nonce := 0; ; nonce++ {
			sum := sha256.Sum256([]byte(ch.Salt + ":" + strconv.Itoa(nonce)))
			if hasLeadingZeroBits(sum[:], ch.Difficulty) {
				return ch.Token, strconv.Itoa(nonce)
			}
		}
	}

	honeypotBody, _ := json.Marshal(map[string]any{
		"email":           "bot@example.com",
		"displayName":     "Bot",
		"organization":    "Spam Org",
		"intendedUse":     "Automated test traffic for spam verification",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  "bad",
		"challengeNonce":  "0",
		"website":         "https://spam.example.com",
	})
	reqBot := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(honeypotBody))
	reqBot.RemoteAddr = "127.0.0.1:41000"
	recBot := httptest.NewRecorder()
	h.ServeHTTP(recBot, reqBot)
	if recBot.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting honeypot, got %d", recBot.Code)
	}

	tok1, nonce1 := solveChallenge("127.0.0.1:41000")
	mismatchBody, _ := json.Marshal(map[string]any{
		"email":           "dev@santafe.gob.ar",
		"displayName":     "Equipo Movilidad",
		"organization":    "Observatorio Santa Fe",
		"intendedUse":     "Tablero de arribos en paradas urbanas",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "OtraClave2026!",
		"challengeToken":  tok1,
		"challengeNonce":  nonce1,
	})
	reqMismatch := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(mismatchBody))
	reqMismatch.RemoteAddr = "127.0.0.1:41000"
	recMismatch := httptest.NewRecorder()
	h.ServeHTTP(recMismatch, reqMismatch)
	if recMismatch.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on password mismatch, got %d", recMismatch.Code)
	}

	disposableBody, _ := json.Marshal(map[string]any{
		"email":           "spam@yopmail.com",
		"displayName":     "Equipo Movilidad",
		"organization":    "Observatorio Santa Fe",
		"intendedUse":     "Tablero de arribos en paradas urbanas",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  tok1,
		"challengeNonce":  nonce1,
	})
	reqDisposable := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(disposableBody))
	reqDisposable.RemoteAddr = "127.0.0.1:41001"
	recDisposable := httptest.NewRecorder()
	h.ServeHTTP(recDisposable, reqDisposable)
	if recDisposable.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting disposable email, got %d", recDisposable.Code)
	}

	tok2, nonce2 := solveChallenge("127.0.0.1:41000")
	regBody, _ := json.Marshal(map[string]any{
		"email":           "dev@santafe.gob.ar",
		"displayName":     "Equipo Movilidad",
		"organization":    "Observatorio Santa Fe",
		"intendedUse":     "Tablero de arribos en paradas urbanas",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  tok2,
		"challengeNonce":  nonce2,
	})
	reqReg := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(regBody))
	reqReg.RemoteAddr = "127.0.0.1:41000"
	recReg := httptest.NewRecorder()
	h.ServeHTTP(recReg, reqReg)
	if recReg.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d: %s", recReg.Code, recReg.Body.String())
	}

	replayBody, _ := json.Marshal(map[string]any{
		"email":           "other@santafe.gob.ar",
		"displayName":     "Replay Attempt",
		"organization":    "Observatorio Santa Fe",
		"intendedUse":     "Tablero de arribos en paradas urbanas",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  tok2,
		"challengeNonce":  nonce2,
	})
	reqReplay := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(replayBody))
	reqReplay.RemoteAddr = "127.0.0.1:41000"
	recReplay := httptest.NewRecorder()
	h.ServeHTTP(recReplay, reqReplay)
	if recReplay.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting replayed anti-bot challenge, got %d", recReplay.Code)
	}

	var devCookie *http.Cookie
	for _, c := range recReg.Result().Cookies() {
		if c.Name == CookieDeveloperSession {
			devCookie = c
		}
	}
	if devCookie == nil || !devCookie.HttpOnly || devCookie.SameSite != http.SameSiteStrictMode {
		t.Fatalf("expected HttpOnly SameSite=Strict cl_dev_session cookie")
	}

	reqCrossAdminCookie := httptest.NewRequest(http.MethodGet, "/v1/admin/telemetry/peaks", nil)
	reqCrossAdminCookie.AddCookie(devCookie)
	recCrossAdminCookie := httptest.NewRecorder()
	h.ServeHTTP(recCrossAdminCookie, reqCrossAdminCookie)
	if recCrossAdminCookie.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when only dev cookie is present on admin route, got %d", recCrossAdminCookie.Code)
	}

	reqCrossAdmin := httptest.NewRequest(http.MethodGet, "/v1/admin/telemetry/peaks", nil)
	reqCrossAdmin.AddCookie(&http.Cookie{Name: CookieAdminSession, Value: devCookie.Value})
	recCrossAdmin := httptest.NewRecorder()
	h.ServeHTTP(recCrossAdmin, reqCrossAdmin)
	if recCrossAdmin.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when developer token is replayed in admin session cookie, got %d", recCrossAdmin.Code)
	}

	adminToken, err := issuer.Issue("admin", domain.ScopeAdminMetrics, time.Hour, clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	reqCrossDev := httptest.NewRequest(http.MethodGet, "/v1/developer/keys", nil)
	reqCrossDev.AddCookie(&http.Cookie{Name: CookieAdminSession, Value: adminToken})
	recCrossDev := httptest.NewRecorder()
	h.ServeHTTP(recCrossDev, reqCrossDev)
	if recCrossDev.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when admin session hits developer route, got %d", recCrossDev.Code)
	}

	var firstPlain string
	var firstID string
	for i := 0; i < domain.MaxActiveDeveloperKeys; i++ {
		body, _ := json.Marshal(map[string]string{"name": "Key " + string(rune('A'+i))})
		req := httptest.NewRequest(http.MethodPost, "/v1/developer/keys", bytes.NewReader(body))
		req.RemoteAddr = "127.0.0.1:41000"
		req.AddCookie(devCookie)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("expected 201 creating key %d, got %d: %s", i, rec.Code, rec.Body.String())
		}
		if i == 0 {
			var created domain.CreatedAPIKey
			if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
				t.Fatal(err)
			}
			firstPlain = created.Plaintext
			firstID = created.Key.ID
		}
	}

	overflowBody, _ := json.Marshal(map[string]string{"name": "Overflow Key"})
	reqOverflow := httptest.NewRequest(http.MethodPost, "/v1/developer/keys", bytes.NewReader(overflowBody))
	reqOverflow.AddCookie(devCookie)
	recOverflow := httptest.NewRecorder()
	h.ServeHTTP(recOverflow, reqOverflow)
	if recOverflow.Code != http.StatusConflict {
		t.Fatalf("expected 409 exceeding max active keys, got %d", recOverflow.Code)
	}

	verifyPayload, _ := json.Marshal(map[string]string{"apiKey": firstPlain})
	for i := 0; i < DeveloperAPIKeyLimit; i++ {
		clk.Advance(600 * time.Millisecond)
		reqVerify := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyPayload))
		recVerify := httptest.NewRecorder()
		h.ServeHTTP(recVerify, reqVerify)
		if recVerify.Code != http.StatusOK {
			t.Fatalf("expected 200 on request %d within quota, got %d: %s", i+1, recVerify.Code, recVerify.Body.String())
		}
	}
	clk.Advance(600 * time.Millisecond)
	reqRateLimited := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyPayload))
	recRateLimited := httptest.NewRecorder()
	h.ServeHTTP(recRateLimited, reqRateLimited)
	if recRateLimited.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after 60 requests/min, got %d", recRateLimited.Code)
	}

	reqRevoke := httptest.NewRequest(http.MethodDelete, "/v1/developer/keys/"+firstID, nil)
	reqRevoke.AddCookie(devCookie)
	recRevoke := httptest.NewRecorder()
	h.ServeHTTP(recRevoke, reqRevoke)
	if recRevoke.Code != http.StatusOK {
		t.Fatalf("expected 200 revoking key, got %d", recRevoke.Code)
	}

	reqRevokedVerify := httptest.NewRequest(http.MethodPost, "/v1/developer/keys/verify", bytes.NewReader(verifyPayload))
	recRevokedVerify := httptest.NewRecorder()
	h.ServeHTTP(recRevokedVerify, reqRevokedVerify)
	if recRevokedVerify.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 verifying revoked key, got %d", recRevokedVerify.Code)
	}
}

func TestHTTP_DeveloperProductionRequiresTurnstile(t *testing.T) {
	now := time.Date(2026, 12, 8, 18, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	adminHash, _ := security.HashPassword("dev-only-change-me")
	adminRepo := &memAdminRepo{
		account: &domain.AdminAccount{
			Username:     "admin",
			PasswordHash: adminHash,
		},
	}
	otpVerifier, _ := security.NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	issuer := security.NewJWTIssuer("prod-secret-key-min-32-bytes-long-2026!!", "cuandollega-api", "cuandollega-admin", clk)
	hasher := security.NewArgon2idHasher()
	svc := application.NewService(clk, &memQueue{}, &memTelemetryRepo{}, adminRepo, hasher, otpVerifier, issuer).
		WithDeveloperSupport(newMemDevRepo(), hasher, security.NewDeveloperCrypto())

	turnstileServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		w.Header().Set("Content-Type", "application/json")
		if r.Form.Get("response") == "turnstile-ok" {
			_, _ = w.Write([]byte(`{"success":true}`))
			return
		}
		_, _ = w.Write([]byte(`{"success":false}`))
	}))
	defer turnstileServer.Close()

	verifier := NewCloudflareTurnstileVerifier(domain.ProfileProduction, "prod-turnstile-secret-123456", turnstileServer.URL, turnstileServer.Client())
	h := NewHandler(svc, nil, clk, domain.ProfileProduction, slog.New(slog.NewJSONHandler(io.Discard, nil))).
		WithTurnstile(verifier).
		Routes()

	reqCh := httptest.NewRequest(http.MethodGet, "/v1/developer/challenge", nil)
	reqCh.RemoteAddr = "127.0.0.1:42000"
	recCh := httptest.NewRecorder()
	h.ServeHTTP(recCh, reqCh)
	var ch struct {
		Token             string `json:"token"`
		Salt              string `json:"salt"`
		Difficulty        int    `json:"difficulty"`
		TurnstileRequired bool   `json:"turnstileRequired"`
	}
	if err := json.Unmarshal(recCh.Body.Bytes(), &ch); err != nil {
		t.Fatal(err)
	}
	if !ch.TurnstileRequired {
		t.Fatal("expected turnstileRequired=true in production")
	}

	solve := func(salt string, diff int) string {
		for nonce := 0; ; nonce++ {
			sum := sha256.Sum256([]byte(salt + ":" + strconv.Itoa(nonce)))
			if hasLeadingZeroBits(sum[:], diff) {
				return strconv.Itoa(nonce)
			}
		}
	}

	nonceMissing := solve(ch.Salt, ch.Difficulty)
	missingTurnstileBody, _ := json.Marshal(map[string]any{
		"email":           "prod@santafe.gob.ar",
		"displayName":     "Equipo Prod",
		"organization":    "Gobierno Santa Fe",
		"intendedUse":     "Integración tablero metropolitano en estación",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  ch.Token,
		"challengeNonce":  nonceMissing,
	})
	reqMissing := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(missingTurnstileBody))
	reqMissing.RemoteAddr = "127.0.0.1:42000"
	recMissing := httptest.NewRecorder()
	h.ServeHTTP(recMissing, reqMissing)
	if recMissing.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when Turnstile token missing in production, got %d", recMissing.Code)
	}

	reqCh2 := httptest.NewRequest(http.MethodGet, "/v1/developer/challenge", nil)
	reqCh2.RemoteAddr = "127.0.0.1:42000"
	recCh2 := httptest.NewRecorder()
	h.ServeHTTP(recCh2, reqCh2)
	if err := json.Unmarshal(recCh2.Body.Bytes(), &ch); err != nil {
		t.Fatal(err)
	}
	nonceOk := solve(ch.Salt, ch.Difficulty)
	okBody, _ := json.Marshal(map[string]any{
		"email":           "prod@santafe.gob.ar",
		"displayName":     "Equipo Prod",
		"organization":    "Gobierno Santa Fe",
		"intendedUse":     "Integración tablero metropolitano en estación",
		"acceptedTerms":   true,
		"password":        "ClaveSegura2026!",
		"confirmPassword": "ClaveSegura2026!",
		"challengeToken":  ch.Token,
		"challengeNonce":  nonceOk,
		"turnstileToken":  "turnstile-ok",
	})
	reqOk := httptest.NewRequest(http.MethodPost, "/v1/developer/register", bytes.NewReader(okBody))
	reqOk.RemoteAddr = "127.0.0.1:42000"
	recOk := httptest.NewRecorder()
	h.ServeHTTP(recOk, reqOk)
	if recOk.Code != http.StatusCreated {
		t.Fatalf("expected 201 with valid Turnstile token in production, got %d: %s", recOk.Code, recOk.Body.String())
	}
}
