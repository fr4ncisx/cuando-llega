package httpadapter

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type fixedClock struct {
	now time.Time
}

func (c fixedClock) Now() time.Time { return c.now }

type memQueue struct {
	full bool
	evs  []domain.UsageEvent
}

func (q *memQueue) Enqueue(ev domain.UsageEvent) error {
	if q.full {
		return application.ErrTelemetryBufferFull
	}
	q.evs = append(q.evs, ev)
	return nil
}

type memTelemetryRepo struct{}

func (r *memTelemetryRepo) InsertBatch(_ context.Context, _ []domain.UsageEvent) error {
	return nil
}

func (r *memTelemetryRepo) QueryPeaks(_ context.Context, fromDate, toDate time.Time, _ string) (domain.DemandPeaks, error) {
	return domain.DemandPeaks{
		From:               fromDate.Format("2006-01-02"),
		To:                 toDate.Format("2006-01-02"),
		Timezone:           "America/Argentina/Cordoba",
		TotalEvents:        1,
		HourlyBuckets:      []domain.HourlyBucket{{Hour: 14, Count: 1}},
		ByOrigin:           map[string]int{"santa_fe": 1},
		ByCarrier:          map[string]int{"etacer": 1},
		ByMode:             map[string]int{"direct": 1},
		ByDeviceFormFactor: map[string]int{"mobile": 1},
		ByBrowserFamily:    map[string]int{"chrome": 1},
	}, nil
}

type memAdminRepo struct {
	account *domain.AdminAccount
}

func (a *memAdminRepo) FindByUsername(_ context.Context, username string) (*domain.AdminAccount, error) {
	if a.account != nil && a.account.Username == username {
		return a.account, nil
	}
	return nil, nil
}

func (a *memAdminRepo) TryMarkTOTPStepUsed(_ context.Context, _ string, _ int64) (bool, error) {
	return true, nil
}

func TestHTTP_TwoStepAuthPreAuthBlockedFromPeaksAndBackpressure(t *testing.T) {
	now := time.Date(2026, 12, 8, 17, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	hash, _ := security.HashPassword("dev-only-change-me")
	adminRepo := &memAdminRepo{
		account: &domain.AdminAccount{
			Username:     "admin",
			PasswordHash: hash,
		},
	}
	otpVerifier, err := security.NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	if err != nil {
		t.Fatal(err)
	}
	queue := &memQueue{}
	issuer := security.NewJWTIssuer("dev-only-unsafe-replace-with-min-32-byte-secret", "cuandollega-api", "cuandollega-admin", clk)
	svc := application.NewService(clk, queue, &memTelemetryRepo{}, adminRepo, security.NewArgon2idHasher(), otpVerifier, issuer)
	h := NewHandler(svc, nil, clk, domain.ProfileDevelopment, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	loginBody, _ := json.Marshal(map[string]string{
		"username": "admin",
		"password": "dev-only-change-me",
	})
	reqLogin := httptest.NewRequest(http.MethodPost, "/v1/admin/auth/login", bytes.NewReader(loginBody))
	reqLogin.RemoteAddr = "127.0.0.1:40000"
	recLogin := httptest.NewRecorder()
	h.ServeHTTP(recLogin, reqLogin)
	if recLogin.Code != http.StatusOK {
		t.Fatalf("expected 200 login, got %d: %s", recLogin.Code, recLogin.Body.String())
	}

	var preAuthCookie *http.Cookie
	for _, c := range recLogin.Result().Cookies() {
		if c.Name == CookiePreAuth {
			preAuthCookie = c
		}
	}
	if preAuthCookie == nil || !preAuthCookie.HttpOnly {
		t.Fatalf("expected HttpOnly pre-auth cookie")
	}

	reqPreAuthPeaks := httptest.NewRequest(http.MethodGet, "/v1/admin/telemetry/peaks", nil)
	reqPreAuthPeaks.AddCookie(preAuthCookie)
	recPreAuthPeaks := httptest.NewRecorder()
	h.ServeHTTP(recPreAuthPeaks, reqPreAuthPeaks)
	if recPreAuthPeaks.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when using pre-auth token on peaks, got %d", recPreAuthPeaks.Code)
	}

	otpBody, _ := json.Marshal(map[string]string{"otpCode": "123456"})
	reqOTP := httptest.NewRequest(http.MethodPost, "/v1/admin/auth/verify-otp", bytes.NewReader(otpBody))
	reqOTP.RemoteAddr = "127.0.0.1:40000"
	reqOTP.AddCookie(preAuthCookie)
	recOTP := httptest.NewRecorder()
	h.ServeHTTP(recOTP, reqOTP)
	if recOTP.Code != http.StatusOK {
		t.Fatalf("expected 200 verify-otp, got %d: %s", recOTP.Code, recOTP.Body.String())
	}

	var sessionCookie *http.Cookie
	for _, c := range recOTP.Result().Cookies() {
		if c.Name == CookieAdminSession {
			sessionCookie = c
		}
	}
	if sessionCookie == nil || !sessionCookie.HttpOnly {
		t.Fatalf("expected HttpOnly admin session cookie")
	}

	reqPeaks := httptest.NewRequest(http.MethodGet, "/v1/admin/telemetry/peaks", nil)
	reqPeaks.AddCookie(sessionCookie)
	recPeaks := httptest.NewRecorder()
	h.ServeHTTP(recPeaks, reqPeaks)
	if recPeaks.Code != http.StatusOK {
		t.Fatalf("expected 200 peaks with admin session cookie, got %d", recPeaks.Code)
	}

	queue.full = true
	evBody, _ := json.Marshal(map[string]any{
		"eventType":        "app_open",
		"origin":           "santa_fe",
		"carrierFilter":    "all",
		"modeFilter":       "all",
		"theme":            "dark",
		"browserFamily":    "chrome",
		"osFamily":         "android",
		"deviceFormFactor": "mobile",
		"viewportBucket":   "sm_375_430",
		"occurredAt":       now.Format(time.RFC3339),
	})
	reqTel := httptest.NewRequest(http.MethodPost, "/v1/telemetry", bytes.NewReader(evBody))
	reqTel.RemoteAddr = "127.0.0.1:40001"
	recTel := httptest.NewRecorder()
	h.ServeHTTP(recTel, reqTel)
	if recTel.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on buffer saturation, got %d", recTel.Code)
	}
}
