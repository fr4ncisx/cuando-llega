package httpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

const defaultTurnstileVerifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

var ErrTurnstileInvalid = errors.New("turnstile verification failed")

type TurnstileVerifier interface {
	Enabled() bool
	Verify(ctx context.Context, token string, remoteIP string) error
}

type cloudflareTurnstileVerifier struct {
	secret   string
	endpoint string
	client   *http.Client
}

func NewCloudflareTurnstileVerifier(
	profile domain.RuntimeProfile,
	secret string,
	endpoint string,
	client *http.Client,
) TurnstileVerifier {
	trimmedSecret := strings.TrimSpace(secret)
	if profile == domain.ProfileDevelopment && (trimmedSecret == "" || strings.HasPrefix(trimmedSecret, "dev-only-")) {
		trimmedSecret = ""
	}
	trimmedEndpoint := strings.TrimSpace(endpoint)
	if trimmedEndpoint == "" {
		trimmedEndpoint = defaultTurnstileVerifyURL
	}
	httpClient := client
	if httpClient == nil {
		httpClient = &http.Client{
			Timeout: 3500 * time.Millisecond,
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
				return http.ErrUseLastResponse
			},
		}
	}
	return &cloudflareTurnstileVerifier{
		secret:   trimmedSecret,
		endpoint: trimmedEndpoint,
		client:   httpClient,
	}
}

func (v *cloudflareTurnstileVerifier) Enabled() bool {
	return v.secret != ""
}

func (v *cloudflareTurnstileVerifier) Verify(ctx context.Context, token string, remoteIP string) error {
	if !v.Enabled() {
		return nil
	}
	trimmedToken := strings.TrimSpace(token)
	if trimmedToken == "" || len(trimmedToken) > 4096 {
		return ErrTurnstileInvalid
	}

	form := url.Values{}
	form.Set("secret", v.secret)
	form.Set("response", trimmedToken)
	if ip := strings.TrimSpace(remoteIP); net.ParseIP(ip) != nil {
		form.Set("remoteip", ip)
	}

	reqCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, v.endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return ErrTurnstileInvalid
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := v.client.Do(req)
	if err != nil {
		return ErrTurnstileInvalid
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return ErrTurnstileInvalid
	}

	var result struct {
		Success    bool     `json:"success"`
		ErrorCodes []string `json:"error-codes"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16<<10)).Decode(&result); err != nil {
		return ErrTurnstileInvalid
	}
	if !result.Success {
		return ErrTurnstileInvalid
	}
	return nil
}
