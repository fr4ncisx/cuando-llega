package httpadapter

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type memClientRepo struct {
	entries map[string]domain.ClientInstance
	reports []domain.BugReport
}

func newMemClientRepo() *memClientRepo {
	return &memClientRepo{entries: make(map[string]domain.ClientInstance)}
}

func (r *memClientRepo) CreateClientInstance(_ context.Context, instance domain.ClientInstance) error {
	r.entries[instance.ClientHash] = instance
	return nil
}

func (r *memClientRepo) TouchClientInstance(_ context.Context, clientHash, appVersion string, seenAt time.Time) (*domain.ClientInstance, error) {
	item, ok := r.entries[clientHash]
	if !ok || item.AppVersion != appVersion {
		return nil, nil
	}
	item.LastSeenAt = seenAt
	r.entries[clientHash] = item
	return &item, nil
}

func (r *memClientRepo) InsertClientCopyBatch(_ context.Context, _ []domain.ClientCopyEvent) error {
	return nil
}

func (r *memClientRepo) CreateBugReport(_ context.Context, report domain.BugReport) (domain.BugReportReceipt, error) {
	inst, ok := r.entries[report.ClientHash]
	if !ok || inst.AppVersion != report.AppVersion {
		return domain.BugReportReceipt{}, domain.ErrClientInstanceNotFound
	}
	r.reports = append(r.reports, report)
	return domain.BugReportReceipt{
		ReportCode: report.ReportCode,
		AppVersion: report.AppVersion,
		CreatedAt:  report.CreatedAt,
	}, nil
}

type memCopyQueue struct {
	full   bool
	events []domain.ClientCopyEvent
}

func (q *memCopyQueue) EnqueueCopy(ev domain.ClientCopyEvent) error {
	if q.full {
		return application.ErrCopyBufferFull
	}
	q.events = append(q.events, ev)
	return nil
}

func TestHTTP_ClientSupportRegistrationCopyCooldownAndBoundedRateLimiter(t *testing.T) {
	now := time.Date(2026, 12, 8, 19, 0, 0, 0, time.UTC)
	clk := fixedClock{now: now}
	adminRepo := &memAdminRepo{}
	otpVerifier, _ := security.NewSimulatedOTPVerifier(domain.ProfileDevelopment, "123456")
	issuer := security.NewJWTIssuer("dev-only-unsafe-replace-with-min-32-byte-secret", "cuandollega-api", "cuandollega-admin", clk)
	hasher := security.NewArgon2idHasher()
	copyQ := &memCopyQueue{}
	svc := application.NewService(clk, &memQueue{}, &memTelemetryRepo{}, adminRepo, hasher, otpVerifier, issuer).
		WithClientSupport(newMemClientRepo(), security.NewDeveloperCrypto("test-salt"), copyQ)
	h := NewHandler(svc, nil, clk, domain.ProfileDevelopment, slog.New(slog.NewJSONHandler(io.Discard, nil))).Routes()

	firstBody, _ := json.Marshal(map[string]string{"appVersion": "V20261208"})
	reqFirst := httptest.NewRequest(http.MethodPost, "/v1/clients/register", bytes.NewReader(firstBody))
	reqFirst.RemoteAddr = "127.0.0.1:42000"
	recFirst := httptest.NewRecorder()
	h.ServeHTTP(recFirst, reqFirst)
	if recFirst.Code != http.StatusCreated {
		t.Fatalf("expected 201 on new client hash, got %d", recFirst.Code)
	}
	var firstResp domain.ClientInstance
	_ = json.Unmarshal(recFirst.Body.Bytes(), &firstResp)
	if !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(firstResp.ClientHash) {
		t.Fatalf("expected 64-hex sha256 client hash, got %q", firstResp.ClientHash)
	}

	reuseBody, _ := json.Marshal(map[string]string{
		"appVersion":         "V20261208",
		"existingClientHash": firstResp.ClientHash,
	})
	reqReuse := httptest.NewRequest(http.MethodPost, "/v1/clients/register", bytes.NewReader(reuseBody))
	reqReuse.RemoteAddr = "127.0.0.1:42000"
	recReuse := httptest.NewRecorder()
	h.ServeHTTP(recReuse, reqReuse)
	if recReuse.Code != http.StatusOK {
		t.Fatalf("expected 200 on same-version reuse, got %d", recReuse.Code)
	}

	upgradeBody, _ := json.Marshal(map[string]string{
		"appVersion":         "V20261209",
		"existingClientHash": firstResp.ClientHash,
	})
	reqUpgrade := httptest.NewRequest(http.MethodPost, "/v1/clients/register", bytes.NewReader(upgradeBody))
	reqUpgrade.RemoteAddr = "127.0.0.1:42000"
	recUpgrade := httptest.NewRecorder()
	h.ServeHTTP(recUpgrade, reqUpgrade)
	if recUpgrade.Code != http.StatusCreated {
		t.Fatalf("expected 201 minting new version-bound sha256 on version change, got %d", recUpgrade.Code)
	}
	var upgradeResp domain.ClientInstance
	_ = json.Unmarshal(recUpgrade.Body.Bytes(), &upgradeResp)
	if upgradeResp.ClientHash == firstResp.ClientHash {
		t.Fatalf("expected new sha256 bound to upgraded version")
	}

	copyPayload, _ := json.Marshal(map[string]string{
		"clientHash":       firstResp.ClientHash,
		"appVersion":       "V20261208",
		"route":            "/",
		"browserFamily":    "chrome",
		"osFamily":         "android",
		"deviceFormFactor": "mobile",
	})
	reqCopy := httptest.NewRequest(http.MethodPost, "/v1/clients/copy", bytes.NewReader(copyPayload))
	reqCopy.RemoteAddr = "10.0.0.5:42000"
	recCopy := httptest.NewRecorder()
	h.ServeHTTP(recCopy, reqCopy)
	if recCopy.Code != http.StatusAccepted || len(copyQ.events) != 1 {
		t.Fatalf("expected 202 and 1 enqueued copy event, got code=%d len=%d", recCopy.Code, len(copyQ.events))
	}

	reqAutoclick := httptest.NewRequest(http.MethodPost, "/v1/clients/copy", bytes.NewReader(copyPayload))
	reqAutoclick.RemoteAddr = "10.0.0.5:42000"
	recAutoclick := httptest.NewRecorder()
	h.ServeHTTP(recAutoclick, reqAutoclick)
	if recAutoclick.Code != http.StatusTooManyRequests || len(copyQ.events) != 1 {
		t.Fatalf("expected 429 on rapid autoclick within 30s, got code=%d len=%d", recAutoclick.Code, len(copyQ.events))
	}

	rl := NewRateLimiter(5, time.Minute)
	for i := 0; i < 6000; i++ {
		rl.Allow(fmt.Sprintf("bot-ip-%d", i), now)
	}
	if len(rl.buckets) > maxRateLimiterBuckets {
		t.Fatalf("expected bounded RAM <= %d buckets, got %d", maxRateLimiterBuckets, len(rl.buckets))
	}

	solveReportPoW := func(ip string) (string, string) {
		req := httptest.NewRequest(http.MethodGet, "/v1/clients/challenge", nil)
		req.RemoteAddr = ip
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 on report challenge, got %d", rec.Code)
		}
		var ch struct {
			Token      string `json:"token"`
			Salt       string `json:"salt"`
			Difficulty int    `json:"difficulty"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &ch)
		for n := 0; n < 200000; n++ {
			nonce := strconv.Itoa(n)
			sum := sha256.Sum256([]byte(ch.Salt + ":" + nonce))
			if hasLeadingZeroBits(sum[:], ch.Difficulty) {
				return ch.Token, nonce
			}
		}
		t.Fatal("failed to solve pow")
		return "", ""
	}

	tok1, nonce1 := solveReportPoW("10.1.0.10:12345")
	badBotBody, _ := json.Marshal(map[string]string{
		"clientHash":       firstResp.ClientHash,
		"appVersion":       "V20261208",
		"category":         "schedules",
		"description":      "No carga el horario de las 19 hs.",
		"route":            "/report",
		"browserFamily":    "chrome",
		"osFamily":         "android",
		"deviceFormFactor": "mobile",
		"challengeToken":   tok1,
		"challengeNonce":   nonce1,
		"website":          "https://spam.invalid",
	})
	reqBot := httptest.NewRequest(http.MethodPost, "/v1/bug-reports", bytes.NewReader(badBotBody))
	reqBot.RemoteAddr = "10.1.0.10:12345"
	recBot := httptest.NewRecorder()
	h.ServeHTTP(recBot, reqBot)
	if recBot.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on honeypot bot submission, got %d", recBot.Code)
	}

	for attempt := 0; attempt < 3; attempt++ {
		tok, nonce := solveReportPoW(fmt.Sprintf("10.1.0.%d:12345", 20+attempt))
		body, _ := json.Marshal(map[string]string{
			"clientHash":       firstResp.ClientHash,
			"appVersion":       "V20261208",
			"category":         "map",
			"description":      "El colectivo queda detenido en la ruta.",
			"route":            "/map",
			"browserFamily":    "chrome",
			"osFamily":         "android",
			"deviceFormFactor": "mobile",
			"challengeToken":   tok,
			"challengeNonce":   nonce,
		})
		reqRpt := httptest.NewRequest(http.MethodPost, "/v1/bug-reports", bytes.NewReader(body))
		reqRpt.RemoteAddr = fmt.Sprintf("10.1.0.%d:12345", 20+attempt)
		recRpt := httptest.NewRecorder()
		h.ServeHTTP(recRpt, reqRpt)
		if recRpt.Code != http.StatusCreated {
			t.Fatalf("attempt %d: expected 201 on bug report, got %d body=%s", attempt, recRpt.Code, recRpt.Body.String())
		}
		var receipt domain.BugReportReceipt
		_ = json.Unmarshal(recRpt.Body.Bytes(), &receipt)
		if !strings.HasPrefix(receipt.ReportCode, "RPT-") {
			t.Fatalf("expected RPT- code, got %q", receipt.ReportCode)
		}
	}

	tok4, nonce4 := solveReportPoW("10.1.0.99:12345")
	body4, _ := json.Marshal(map[string]string{
		"clientHash":       firstResp.ClientHash,
		"appVersion":       "V20261208",
		"category":         "other",
		"description":      "Cuarto reporte rápido desde el mismo hash.",
		"route":            "/report",
		"browserFamily":    "chrome",
		"osFamily":         "android",
		"deviceFormFactor": "mobile",
		"challengeToken":   tok4,
		"challengeNonce":   nonce4,
	})
	req4 := httptest.NewRequest(http.MethodPost, "/v1/bug-reports", bytes.NewReader(body4))
	req4.RemoteAddr = "10.1.0.99:12345"
	rec4 := httptest.NewRecorder()
	h.ServeHTTP(rec4, req4)
	if rec4.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after exceeding per-hash report quota, got %d", rec4.Code)
	}
}
