package alerts

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"cuandollega/transit/internal/domain"
)

const (
	defaultTunelRSSURL = "https://www.tunelsubfluvial.gov.ar/feed/"
	defaultTomTomURL   = "https://api.tomtom.com/traffic/services/5/incidentDetails"
	defaultFeedTTL     = 3 * time.Minute
	maxFeedAge         = 48 * time.Hour
	tunelLat           = -31.70194
	tunelLng           = -60.50373
)

type HybridAlertFeed struct {
	client       *http.Client
	tunelRSSURL  string
	tomtomAPIURL string
	tomtomAPIKey string
	cacheTTL     time.Duration
	mu           sync.Mutex
	refreshMu    sync.Mutex
	lastFetched  time.Time
	cached       []domain.CorridorAlert
}

func NewHybridAlertFeed(tomtomAPIKey string) *HybridAlertFeed {
	return NewHybridAlertFeedWithOptions(defaultTunelRSSURL, defaultTomTomURL, tomtomAPIKey, 2500*time.Millisecond, defaultFeedTTL)
}

func NewHybridAlertFeedWithOptions(
	tunelRSSURL string,
	tomtomAPIURL string,
	tomtomAPIKey string,
	timeout time.Duration,
	cacheTTL time.Duration,
) *HybridAlertFeed {
	if timeout <= 0 {
		timeout = 2500 * time.Millisecond
	}
	if cacheTTL <= 0 {
		cacheTTL = defaultFeedTTL
	}
	return &HybridAlertFeed{
		client: &http.Client{
			Timeout: timeout,
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		tunelRSSURL:  strings.TrimSpace(tunelRSSURL),
		tomtomAPIURL: strings.TrimSpace(tomtomAPIURL),
		tomtomAPIKey: strings.TrimSpace(tomtomAPIKey),
		cacheTTL:     cacheTTL,
	}
}

func (f *HybridAlertFeed) FetchExternalAlerts(ctx context.Context, now time.Time) []domain.CorridorAlert {
	f.mu.Lock()
	if !f.lastFetched.IsZero() && now.Sub(f.lastFetched) < f.cacheTTL {
		out := make([]domain.CorridorAlert, len(f.cached))
		copy(out, f.cached)
		f.mu.Unlock()
		return out
	}
	f.mu.Unlock()

	f.refreshMu.Lock()
	defer f.refreshMu.Unlock()

	f.mu.Lock()
	if !f.lastFetched.IsZero() && now.Sub(f.lastFetched) < f.cacheTTL {
		out := make([]domain.CorridorAlert, len(f.cached))
		copy(out, f.cached)
		f.mu.Unlock()
		return out
	}
	staleCopy := make([]domain.CorridorAlert, len(f.cached))
	copy(staleCopy, f.cached)
	f.mu.Unlock()

	collected := make([]domain.CorridorAlert, 0, 6)
	fetchedAny := false

	if f.tunelRSSURL != "" {
		if items, ok := f.fetchTunelRSS(ctx, now); ok {
			collected = append(collected, items...)
			fetchedAny = true
		}
	}
	if f.tomtomAPIURL != "" && f.tomtomAPIKey != "" {
		if items, ok := f.fetchTomTomIncidents(ctx, now); ok {
			collected = append(collected, items...)
			fetchedAny = true
		}
	}

	if !fetchedAny {
		filteredStale := filterValidAlerts(now, staleCopy)
		backoff := 30 * time.Second
		if f.cacheTTL < backoff {
			backoff = f.cacheTTL
		}
		f.mu.Lock()
		f.lastFetched = now.Add(-f.cacheTTL + backoff)
		f.cached = filteredStale
		f.mu.Unlock()
		return filteredStale
	}

	f.mu.Lock()
	f.lastFetched = now
	f.cached = collected
	f.mu.Unlock()

	out := make([]domain.CorridorAlert, len(collected))
	copy(out, collected)
	return out
}

type rssDoc struct {
	Channel struct {
		Items []rssItem `xml:"item"`
	} `xml:"channel"`
}

type rssItem struct {
	Title       string `xml:"title"`
	Description string `xml:"description"`
	PubDate     string `xml:"pubDate"`
}

func (f *HybridAlertFeed) fetchTunelRSS(ctx context.Context, now time.Time) ([]domain.CorridorAlert, bool) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.tunelRSSURL, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("User-Agent", "CuandoLlega/1.0 (+https://cuandollega.local)")
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return nil, false
	}
	var doc rssDoc
	if err := xml.Unmarshal(body, &doc); err != nil {
		return nil, false
	}

	out := make([]domain.CorridorAlert, 0, 3)
	for _, item := range doc.Channel.Items {
		title := strings.TrimSpace(item.Title)
		if title == "" {
			continue
		}
		pubAt, ok := parseRSSTime(item.PubDate)
		if !ok || now.Sub(pubAt) > maxFeedAge || pubAt.After(now.Add(24*time.Hour)) {
			continue
		}
		plainDesc := stripTags(item.Description)
		combined := strings.ToLower(title + " " + plainDesc)
		cat, sev, extraMin, matched := classifyIncidentText(combined)
		if !matched {
			continue
		}
		sum := sha256.Sum256([]byte(title + ":" + pubAt.Format(time.RFC3339)))
		exp := pubAt.Add(maxFeedAge).UTC()
		out = append(out, domain.CorridorAlert{
			ID:                "rss-tunel-" + hex.EncodeToString(sum[:6]),
			Title:             truncateString(title, 110),
			Description:       truncateString(plainDesc, 240),
			Severity:          sev,
			Category:          cat,
			Direction:         domain.AlertDirBoth,
			Segment:           string(domain.SegmentTunel),
			LocationLabel:     "Túnel Subfluvial (Ente Interprovincial)",
			Latitude:          tunelLat,
			Longitude:         tunelLng,
			SpeedFactor:       severitySpeedFactor(sev),
			ExtraDelayMinutes: extraMin,
			StartedAt:         pubAt.UTC(),
			ExpiresAt:         &exp,
		})
	}
	return out, true
}

type tomtomResponse struct {
	Incidents []struct {
		Properties struct {
			ID               string `json:"id"`
			IconCategory     int    `json:"iconCategory"`
			MagnitudeOfDelay int    `json:"magnitudeOfDelay"`
			Delay            int    `json:"delay"`
			StartTime        string `json:"startTime"`
			EndTime          string `json:"endTime"`
			From             string `json:"from"`
			To               string `json:"to"`
			Events           []struct {
				Description string `json:"description"`
			} `json:"events"`
		} `json:"properties"`
		Geometry struct {
			Coordinates [][]float64 `json:"coordinates"`
		} `json:"geometry"`
	} `json:"incidents"`
}

func (f *HybridAlertFeed) fetchTomTomIncidents(ctx context.Context, now time.Time) ([]domain.CorridorAlert, bool) {
	u, err := url.Parse(f.tomtomAPIURL)
	if err != nil {
		return nil, false
	}
	q := u.Query()
	q.Set("bbox", "-60.75,-31.80,-60.45,-31.55")
	q.Set("language", "es-ES")
	q.Set("key", f.tomtomAPIKey)
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, false
	}
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false
	}

	var parsed tomtomResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&parsed); err != nil {
		return nil, false
	}

	out := make([]domain.CorridorAlert, 0, len(parsed.Incidents))
	for _, inc := range parsed.Incidents {
		if len(inc.Geometry.Coordinates) == 0 || len(inc.Geometry.Coordinates[0]) < 2 {
			continue
		}
		lng := inc.Geometry.Coordinates[0][0]
		lat := inc.Geometry.Coordinates[0][1]
		if lat < domain.MinCorridorLat || lat > domain.MaxCorridorLat || lng < domain.MinCorridorLng || lng > domain.MaxCorridorLng {
			continue
		}
		title := "Incidencia vial"
		if len(inc.Properties.Events) > 0 && inc.Properties.Events[0].Description != "" {
			title = inc.Properties.Events[0].Description
		}
		locLabel := strings.TrimSpace(inc.Properties.From)
		if locLabel != "" && strings.TrimSpace(inc.Properties.To) != "" {
			locLabel += " - " + strings.TrimSpace(inc.Properties.To)
		}
		if locLabel == "" {
			locLabel = "Corredor Santa Fe - Paraná"
		}
		sev := domain.AlertModerate
		if inc.Properties.MagnitudeOfDelay >= 3 {
			sev = domain.AlertSevere
		}
		cat := mapTomTomCategory(inc.Properties.IconCategory)
		seg := domain.MatchNearestSegment(domain.DirectionSantaFeToParana, domain.ServiceModeDirect, lat, lng)
		extraMin := max(2, inc.Properties.Delay/60)
		if extraMin > 60 {
			extraMin = 60
		}
		startedAt := now.UTC()
		if t, parseErr := time.Parse(time.RFC3339, inc.Properties.StartTime); parseErr == nil {
			startedAt = t.UTC()
		}
		exp := now.UTC().Add(30 * time.Minute)
		if t, parseErr := time.Parse(time.RFC3339, inc.Properties.EndTime); parseErr == nil {
			exp = t.UTC()
		}
		id := inc.Properties.ID
		if id == "" {
			sum := sha256.Sum256([]byte(title + locLabel))
			id = hex.EncodeToString(sum[:6])
		}
		out = append(out, domain.CorridorAlert{
			ID:                "tomtom-" + id,
			Title:             truncateString(title, 110),
			Description:       truncateString(locLabel, 240),
			Severity:          sev,
			Category:          cat,
			Direction:         domain.AlertDirBoth,
			Segment:           string(seg),
			LocationLabel:     truncateString(locLabel, 120),
			Latitude:          lat,
			Longitude:         lng,
			SpeedFactor:       severitySpeedFactor(sev),
			ExtraDelayMinutes: extraMin,
			StartedAt:         startedAt,
			ExpiresAt:         &exp,
		})
	}
	return out, true
}

func parseRSSTime(raw string) (time.Time, bool) {
	trimmed := strings.TrimSpace(raw)
	for _, layout := range []string{time.RFC1123Z, time.RFC1123, time.RFC3339} {
		if t, err := time.Parse(layout, trimmed); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

func classifyIncidentText(lower string) (domain.AlertCategory, domain.AlertSeverity, int, bool) {
	for _, kw := range []string{"accidente", "colisión", "colision", "siniestro", "choque", "corte total"} {
		if strings.Contains(lower, kw) {
			return domain.CategoryAccident, domain.AlertSevere, 7, true
		}
	}
	for _, kw := range []string{"mantenimiento", "obra", "restring", "alternado", "tránsito", "transito", "desvío", "desvio", "demora", "niebla", "calzada"} {
		if strings.Contains(lower, kw) {
			return domain.CategoryRoadwork, domain.AlertModerate, 4, true
		}
	}
	return "", "", 0, false
}

func mapTomTomCategory(icon int) domain.AlertCategory {
	switch icon {
	case 1:
		return domain.CategoryAccident
	case 3, 4, 5, 10, 11:
		return domain.CategoryWeather
	case 7, 8, 9:
		return domain.CategoryRoadwork
	default:
		return domain.CategoryTraffic
	}
}

func severitySpeedFactor(sev domain.AlertSeverity) float64 {
	if sev == domain.AlertSevere {
		return 0.40
	}
	return 0.72
}

func stripTags(input string) string {
	var b strings.Builder
	b.Grow(len(input))
	inTag := false
	for _, r := range input {
		if r == '<' {
			inTag = true
			continue
		}
		if r == '>' {
			inTag = false
			continue
		}
		if !inTag {
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(strings.Join(strings.Fields(b.String()), " "))
}

func truncateString(s string, maxLen int) string {
	runes := []rune(strings.TrimSpace(s))
	if len(runes) <= maxLen {
		return string(runes)
	}
	return string(runes[:maxLen-1]) + "…"
}

func filterValidAlerts(now time.Time, alerts []domain.CorridorAlert) []domain.CorridorAlert {
	out := make([]domain.CorridorAlert, 0, len(alerts))
	for _, a := range alerts {
		if a.ExpiresAt == nil || !now.After(*a.ExpiresAt) {
			out = append(out, a)
		}
	}
	return out
}
