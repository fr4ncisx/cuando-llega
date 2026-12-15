package alerts

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"cuandollega/transit/internal/domain"
)

func TestHybridAlertFeedParsesTunelRSSAndTomTomWithCaching(t *testing.T) {
	now := time.Date(2026, 12, 8, 15, 0, 0, 0, time.UTC)
	var rssCalls atomic.Int32
	rssSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		rssCalls.Add(1)
		w.Header().Set("Content-Type", "application/rss+xml")
		recentDate := now.Add(-2 * time.Hour).Format(time.RFC1123Z)
		oldDate := now.Add(-72 * time.Hour).Format(time.RFC1123Z)
		_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Tránsito alternado por mantenimiento nocturno</title>
    <description><![CDATA[<p>Demoras de 5 minutos en cabecera Paraná.</p>]]></description>
    <pubDate>` + recentDate + `</pubDate>
  </item>
  <item>
    <title>Corte programado histórico</title>
    <description>Publicación antigua</description>
    <pubDate>` + oldDate + `</pubDate>
  </item>
</channel></rss>`))
	}))
	defer rssSrv.Close()

	tomtomSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"incidents": [
				{
					"properties": {
						"id": "tt-168",
						"iconCategory": 1,
						"magnitudeOfDelay": 3,
						"delay": 420,
						"startTime": "2026-12-08T14:40:00Z",
						"endTime": "2026-12-08T16:00:00Z",
						"from": "RN 168",
						"to": "La Guardia",
						"events": [{"description": "Colisión con reducción de calzada"}]
					},
					"geometry": { "coordinates": [[-60.62412, -31.64352]] }
				}
			]
		}`))
	}))
	defer tomtomSrv.Close()

	feed := NewHybridAlertFeedWithOptions(rssSrv.URL, tomtomSrv.URL, "test-key", time.Second, 3*time.Minute)
	alerts := feed.FetchExternalAlerts(context.Background(), now)
	if len(alerts) != 2 {
		t.Fatalf("expected 2 fresh external alerts (RSS + TomTom), got %+v", alerts)
	}
	if alerts[0].Segment != string(domain.SegmentTunel) {
		t.Fatalf("expected first alert on tunnel segment, got %+v", alerts[0])
	}
	if alerts[1].ID != "tomtom-tt-168" || alerts[1].Severity != domain.AlertSevere || alerts[1].ExtraDelayMinutes != 7 {
		t.Fatalf("expected TomTom accident parsed accurately, got %+v", alerts[1])
	}

	cachedAlerts := feed.FetchExternalAlerts(context.Background(), now.Add(30*time.Second))
	if len(cachedAlerts) != 2 || rssCalls.Load() != 1 {
		t.Fatalf("expected cached response on second call, calls=%d", rssCalls.Load())
	}
}

func TestHybridAlertFeedBacksOffOnUpstreamFailure(t *testing.T) {
	now := time.Date(2026, 12, 8, 15, 0, 0, 0, time.UTC)
	var rssCalls atomic.Int32
	failingSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		rssCalls.Add(1)
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer failingSrv.Close()

	feed := NewHybridAlertFeedWithOptions(failingSrv.URL, "", "", time.Second, 3*time.Minute)
	_ = feed.FetchExternalAlerts(context.Background(), now)
	_ = feed.FetchExternalAlerts(context.Background(), now.Add(5*time.Second))
	if rssCalls.Load() != 1 {
		t.Fatalf("expected failure backoff to prevent immediate retry, calls=%d", rssCalls.Load())
	}

	_ = feed.FetchExternalAlerts(context.Background(), now.Add(31*time.Second))
	if rssCalls.Load() != 2 {
		t.Fatalf("expected retry after 30s backoff, calls=%d", rssCalls.Load())
	}
}
