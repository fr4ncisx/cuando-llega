package httpadapter

import (
	"math"
	"sync"
	"time"
)

type apiKeyWindow struct {
	count   int
	resetAt time.Time
}

type apiKeyQuotaLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]apiKeyWindow
}

func newAPIKeyQuotaLimiter(limit int, window time.Duration) *apiKeyQuotaLimiter {
	return &apiKeyQuotaLimiter{
		limit:   limit,
		window:  window,
		entries: make(map[string]apiKeyWindow),
	}
}

func (l *apiKeyQuotaLimiter) Consume(keyID string, now time.Time) (allowed bool, remaining int, retryAfterSec int, resetAt time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.entries) >= maxRateLimiterBuckets {
		for k, v := range l.entries {
			if !now.Before(v.resetAt) {
				delete(l.entries, k)
			}
		}
		for k := range l.entries {
			if len(l.entries) < maxRateLimiterBuckets {
				break
			}
			delete(l.entries, k)
		}
	}

	cur, ok := l.entries[keyID]
	if !ok || !now.Before(cur.resetAt) {
		cur = apiKeyWindow{
			count:   0,
			resetAt: now.Add(l.window),
		}
	}
	if cur.count >= l.limit {
		waitSec := int(math.Ceil(cur.resetAt.Sub(now).Seconds()))
		if waitSec < 1 {
			waitSec = 1
		}
		return false, 0, waitSec, cur.resetAt
	}
	cur.count++
	l.entries[keyID] = cur
	rem := l.limit - cur.count
	if rem < 0 {
		rem = 0
	}
	return true, rem, 0, cur.resetAt
}
