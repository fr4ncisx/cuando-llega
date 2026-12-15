package carriers

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"cuandollega/transit/internal/domain"
)

type PullEndpoint struct {
	URL    string
	APIKey string
}

type HTTPCarrierPullClient struct {
	client    *http.Client
	endpoints map[domain.Carrier]PullEndpoint
}

func NewHTTPCarrierPullClient(timeout time.Duration, endpoints map[domain.Carrier]PullEndpoint) *HTTPCarrierPullClient {
	return &HTTPCarrierPullClient{
		client: &http.Client{
			Timeout: timeout,
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		endpoints: endpoints,
	}
}

type remotePing struct {
	VehicleID  string   `json:"vehicleId"`
	Mode       string   `json:"mode"`
	Direction  string   `json:"direction"`
	Latitude   float64  `json:"latitude"`
	Longitude  float64  `json:"longitude"`
	ETASeconds int      `json:"etaSeconds"`
	SpeedKmh   *float64 `json:"speedKmh"`
	Platform   *string  `json:"platform"`
	ObservedAt string   `json:"observedAt"`
}

func (c *HTTPCarrierPullClient) FetchPings(
	ctx context.Context,
	carrier domain.Carrier,
	direction domain.CorridorDirection,
	_ time.Time,
) ([]domain.TelemetryPing, error) {
	ep, ok := c.endpoints[carrier]
	if !ok || ep.URL == "" {
		return nil, fmt.Errorf("missing pull endpoint for carrier %s", carrier)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ep.URL+"?direction="+string(direction), nil)
	if err != nil {
		return nil, err
	}
	if ep.APIKey != "" {
		req.Header.Set("X-API-Key", ep.APIKey)
	}

	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("carrier api returned status %d", resp.StatusCode)
	}

	dec := json.NewDecoder(io.LimitReader(resp.Body, 256*1024))
	dec.DisallowUnknownFields()

	var payload []remotePing
	if err := dec.Decode(&payload); err != nil {
		return nil, err
	}

	pings := make([]domain.TelemetryPing, 0, len(payload))
	for _, rp := range payload {
		obs, err := time.Parse(time.RFC3339, rp.ObservedAt)
		if err != nil {
			continue
		}
		ping := domain.TelemetryPing{
			VehicleID:  rp.VehicleID,
			Carrier:    carrier,
			Mode:       domain.ServiceMode(rp.Mode),
			Direction:  domain.CorridorDirection(rp.Direction),
			Latitude:   rp.Latitude,
			Longitude:  rp.Longitude,
			ETASeconds: rp.ETASeconds,
			SpeedKmh:   rp.SpeedKmh,
			Platform:   rp.Platform,
			ObservedAt: obs.UTC(),
		}
		if err := domain.ValidateTelemetryPing(ping); err != nil {
			continue
		}
		if ping.Direction != direction {
			continue
		}
		pings = append(pings, ping)
	}
	return pings, nil
}
