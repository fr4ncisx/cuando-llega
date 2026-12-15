package httpadapter

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"cuandollega/telemetry-auth/internal/domain"
)

func TestCloudflareTurnstileVerifier(t *testing.T) {
	devDisabled := NewCloudflareTurnstileVerifier(domain.ProfileDevelopment, "dev-only-turnstile-test-secret", "", nil)
	if devDisabled.Enabled() {
		t.Fatal("expected dev-only placeholder secret to leave Turnstile disabled in development")
	}

	var capturedSecret, capturedToken, capturedIP string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Fatal(err)
		}
		capturedSecret = r.Form.Get("secret")
		capturedToken = r.Form.Get("response")
		capturedIP = r.Form.Get("remoteip")
		w.Header().Set("Content-Type", "application/json")
		if capturedToken == "valid-token-123" {
			_, _ = w.Write([]byte(`{"success":true}`))
			return
		}
		_, _ = w.Write([]byte(`{"success":false,"error-codes":["invalid-input-response"]}`))
	}))
	defer server.Close()

	verifier := NewCloudflareTurnstileVerifier(domain.ProfileProduction, "prod-turnstile-secret-123456", server.URL, server.Client())
	if !verifier.Enabled() {
		t.Fatal("expected Turnstile enabled with real secret")
	}
	if err := verifier.Verify(context.Background(), "", "190.10.20.30"); err == nil {
		t.Fatal("expected empty token rejection")
	}
	if err := verifier.Verify(context.Background(), "bad-token", "190.10.20.30"); err == nil {
		t.Fatal("expected unsuccessful Cloudflare response rejection")
	}
	if err := verifier.Verify(context.Background(), "valid-token-123", "190.10.20.30"); err != nil {
		t.Fatalf("expected valid token verification to succeed, got %v", err)
	}
	if capturedSecret != "prod-turnstile-secret-123456" || capturedToken != "valid-token-123" || capturedIP != "190.10.20.30" {
		t.Fatalf("unexpected verification form fields: secret=%q token=%q ip=%q", capturedSecret, capturedToken, capturedIP)
	}
}
