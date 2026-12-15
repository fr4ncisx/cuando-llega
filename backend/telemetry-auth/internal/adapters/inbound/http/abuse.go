package httpadapter

import (
	"sync"
	"time"
)

const (
	abuseBurstWindow          = 5 * time.Second
	abuseBurstThreshold       = 20
	abuseMultiOriginWindow    = 2 * time.Minute
	abuseMultiOriginThreshold = 4
	abuse429Window            = 10 * time.Minute
	abuse429HitsThreshold     = 15
	abuse429WindowsThreshold  = 2
	abuseInvalidKeyWindow     = 5 * time.Minute
	abuseInvalidKeyThreshold  = 10
	abuseBruteRepeatWindow    = 30 * time.Minute
	abuseMaxBuckets           = 4096
)

type keyAbuseTracker struct {
	burstHits       []time.Time
	recentIPs       map[string]time.Time
	recentUAs       map[string]time.Time
	overLimitHits   []time.Time
	exceededWindows map[int64]struct{}
	lastSeen        time.Time
}

type ipBruteTracker struct {
	invalidHits   []time.Time
	firstStrikeAt time.Time
	cooldownUntil time.Time
	lastSeen      time.Time
}

type abuseDetector struct {
	mu      sync.Mutex
	byKey   map[string]*keyAbuseTracker
	byIP    map[string]*ipBruteTracker
}

func newAbuseDetector() *abuseDetector {
	return &abuseDetector{
		byKey: make(map[string]*keyAbuseTracker),
		byIP:  make(map[string]*ipBruteTracker),
	}
}

func (d *abuseDetector) ObserveKeyRequest(keyID, ipHash, uaLangHash string, now time.Time) (string, string, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()

	tracker := d.getOrCreateKeyTracker(keyID, now)
	tracker.lastSeen = now

	tracker.burstHits = appendPruned(tracker.burstHits, now.Add(-abuseBurstWindow), now)
	if len(tracker.burstHits) >= abuseBurstThreshold {
		tracker.burstHits = nil
		return "burst_flood", "ráfaga extrema de tráfico automatizado con 20 o más solicitudes en 5 segundos", true
	}

	pruneMapBefore(tracker.recentIPs, now.Add(-abuseMultiOriginWindow))
	pruneMapBefore(tracker.recentUAs, now.Add(-abuseMultiOriginWindow))
	if ipHash != "" {
		tracker.recentIPs[ipHash] = now
	}
	if uaLangHash != "" {
		tracker.recentUAs[uaLangHash] = now
	}
	if len(tracker.recentIPs) >= abuseMultiOriginThreshold || len(tracker.recentUAs) >= abuseMultiOriginThreshold {
		clear(tracker.recentIPs)
		clear(tracker.recentUAs)
		return "multi_origin_sharing", "uso simultáneo desde múltiples IPs o clientes distintos", true
	}
	return "", "", false
}

func (d *abuseDetector) ObserveKey429(keyID string, windowBucket int64, now time.Time) (string, string, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()

	tracker := d.getOrCreateKeyTracker(keyID, now)
	tracker.lastSeen = now
	tracker.overLimitHits = appendPruned(tracker.overLimitHits, now.Add(-abuse429Window), now)
	if windowBucket > 0 {
		tracker.exceededWindows[windowBucket] = struct{}{}
	}
	cutoffUnix := now.Add(-abuse429Window).Unix()
	for bucket := range tracker.exceededWindows {
		if bucket < cutoffUnix {
			delete(tracker.exceededWindows, bucket)
		}
	}
	if len(tracker.overLimitHits) >= abuse429HitsThreshold || len(tracker.exceededWindows) >= abuse429WindowsThreshold {
		tracker.overLimitHits = nil
		clear(tracker.exceededWindows)
		return "rate_limit_repeat_429", "reincidencia repetida superando la cuota de 60 req/min", true
	}
	return "", "", false
}

func (d *abuseDetector) ObserveInvalidKeyAttempt(ipHash string, now time.Time) (int, string, string) {
	if ipHash == "" {
		return 0, "", ""
	}
	d.mu.Lock()
	defer d.mu.Unlock()

	tracker := d.getOrCreateIPTracker(ipHash, now)
	tracker.lastSeen = now
	if tracker.cooldownUntil.After(now) {
		return 1, "brute_force_invalid_keys", "cooldown temporal por enumeración de API keys inválidas"
	}

	tracker.invalidHits = appendPruned(tracker.invalidHits, now.Add(-abuseInvalidKeyWindow), now)
	if len(tracker.invalidHits) < abuseInvalidKeyThreshold {
		return 0, "", ""
	}

	tracker.invalidHits = nil
	if !tracker.firstStrikeAt.IsZero() && now.Sub(tracker.firstStrikeAt) <= abuseBruteRepeatWindow {
		delete(d.byIP, ipHash)
		return 2, "brute_force_invalid_keys", "reincidencia en enumeración de API keys inválidas"
	}

	tracker.firstStrikeAt = now
	tracker.cooldownUntil = now.Add(5 * time.Minute)
	return 1, "brute_force_invalid_keys", "múltiples intentos fallidos con API keys inválidas"
}

func (d *abuseDetector) getOrCreateKeyTracker(keyID string, now time.Time) *keyAbuseTracker {
	if existing, ok := d.byKey[keyID]; ok {
		return existing
	}
	if len(d.byKey) >= abuseMaxBuckets {
		cutoff := now.Add(-abuse429Window)
		for k, v := range d.byKey {
			if v.lastSeen.Before(cutoff) {
				delete(d.byKey, k)
			}
		}
		for k := range d.byKey {
			if len(d.byKey) < abuseMaxBuckets {
				break
			}
			delete(d.byKey, k)
		}
	}
	created := &keyAbuseTracker{
		recentIPs:       make(map[string]time.Time),
		recentUAs:       make(map[string]time.Time),
		exceededWindows: make(map[int64]struct{}),
		lastSeen:        now,
	}
	d.byKey[keyID] = created
	return created
}

func (d *abuseDetector) getOrCreateIPTracker(ipHash string, now time.Time) *ipBruteTracker {
	if existing, ok := d.byIP[ipHash]; ok {
		return existing
	}
	if len(d.byIP) >= abuseMaxBuckets {
		cutoff := now.Add(-abuseBruteRepeatWindow)
		for k, v := range d.byIP {
			if v.lastSeen.Before(cutoff) {
				delete(d.byIP, k)
			}
		}
		for k := range d.byIP {
			if len(d.byIP) < abuseMaxBuckets {
				break
			}
			delete(d.byIP, k)
		}
	}
	created := &ipBruteTracker{lastSeen: now}
	d.byIP[ipHash] = created
	return created
}

func appendPruned(items []time.Time, cutoff, now time.Time) []time.Time {
	kept := items[:0]
	for _, ts := range items {
		if !ts.Before(cutoff) {
			kept = append(kept, ts)
		}
	}
	return append(kept, now)
}

func pruneMapBefore(m map[string]time.Time, cutoff time.Time) {
	for k, ts := range m {
		if ts.Before(cutoff) {
			delete(m, k)
		}
	}
}
