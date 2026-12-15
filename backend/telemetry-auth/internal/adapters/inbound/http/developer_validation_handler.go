package httpadapter

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"cuandollega/telemetry-auth/internal/domain"
)

func (c *developerController) handleVerifyKey(w http.ResponseWriter, r *http.Request) {
	if c.h.internalToken != "" || c.h.profile == domain.ProfileProduction {
		if !c.h.hasValidInternalToken(r) {
			c.h.logger.Warn("unauthorized internal key verification attempt")
			writeJSONError(w, http.StatusForbidden, "forbidden internal endpoint")
			return
		}
	}
	var req struct {
		APIKey            string `json:"apiKey"`
		ClientIP          string `json:"clientIp"`
		UserAgent         string `json:"userAgent"`
		AcceptLanguage    string `json:"acceptLanguage"`
		DeviceFingerprint string `json:"deviceFingerprint"`
		ClientHash        string `json:"clientHash"`
	}
	if err := decodeStrictDevJSON(r, &req, 8<<10); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid api key verify payload")
		return
	}
	now := c.h.clock.Now().UTC()
	trustedIP := ""
	if c.h.internalToken == "" || c.h.hasValidInternalToken(r) {
		trustedIP = req.ClientIP
	}
	fp := c.extractRequestFingerprint(r, trustedIP, req.UserAgent, req.AcceptLanguage, req.DeviceFingerprint, req.ClientHash)
	if c.rejectIfAbuseBanned(w, r, fp) {
		return
	}
	key, err := c.h.service.VerifyDeveloperAPIKey(r.Context(), req.APIKey)
	if err != nil {
		if errors.Is(err, domain.ErrInvalidAPIKey) {
			c.handleInvalidKeyAbuse(w, r, fp, now)
			return
		}
		c.writeDomainError(w, err)
		return
	}
	if cooldownActive, waitSec := c.h.service.IsDeveloperCooldownActive(r.Context(), key.DeveloperID); cooldownActive {
		c.writeRetryLater(w, "acceso en pausa temporal tras primer aviso por actividad anómala", waitSec, 1)
		return
	}
	if signal, reason, triggered := c.abuse.ObserveKeyRequest(key.ID, fp.IPHash, fp.UALangHash, now); triggered {
		c.applyAccountAbuseStrike(w, r, key, signal, reason, fp)
		return
	}
	allowed, remaining, retryAfter, resetAt := c.apiKeyRL.Consume(key.ID, now)
	if !allowed {
		if signal, reason, triggered := c.abuse.ObserveKey429(key.ID, resetAt.Unix(), now); triggered {
			c.applyAccountAbuseStrike(w, r, key, signal, reason, fp)
			return
		}
		c.writeRetryLater(w, "api key rate limit exceeded", retryAfter, 0)
		return
	}
	writeJSONPayload(w, http.StatusOK, domain.APIKeyVerification{
		DeveloperID: key.DeveloperID,
		KeyID:       key.ID,
		KeyPrefix:   key.KeyPrefix,
		RateLimit:   DeveloperAPIKeyLimit,
		Remaining:   remaining,
	})
}

func (c *developerController) extractRequestFingerprint(
	r *http.Request,
	bodyIP string,
	bodyUA string,
	bodyLang string,
	bodyDeviceFP string,
	bodyClientHash string,
) domain.AbuseFingerprint {
	ip := strings.TrimSpace(bodyIP)
	if ip == "" {
		ip = ClientIPKey(r)
	}
	ua := strings.TrimSpace(bodyUA)
	if ua == "" {
		ua = r.Header.Get("User-Agent")
	}
	lang := strings.TrimSpace(bodyLang)
	if lang == "" {
		lang = r.Header.Get("Accept-Language")
	}
	deviceFP := strings.TrimSpace(bodyDeviceFP)
	if deviceFP == "" {
		deviceFP = r.Header.Get("X-Device-Fingerprint")
	}
	clientHash := strings.TrimSpace(bodyClientHash)
	if clientHash == "" {
		clientHash = r.Header.Get("X-Client-Hash")
	}
	return c.h.service.ComputeAbuseFingerprint(ip, ua, lang, deviceFP, clientHash)
}

func (c *developerController) rejectIfAbuseBanned(w http.ResponseWriter, r *http.Request, fp domain.AbuseFingerprint) bool {
	ban, err := c.h.service.CheckAbuseBan(r.Context(), fp)
	if err != nil || ban == nil {
		return false
	}
	writeJSONPayload(w, http.StatusForbidden, map[string]any{
		"error":       "acceso bloqueado por actividad abusiva detectada",
		"code":        "abuse_banned",
		"banId":       ban.ID,
		"reason":      ban.Reason,
		"ipExpiresAt": ban.IPExpiresAt,
	})
	return true
}

func (c *developerController) handleInvalidKeyAbuse(
	w http.ResponseWriter,
	r *http.Request,
	fp domain.AbuseFingerprint,
	now time.Time,
) {
	strikeLevel, signal, reason := c.abuse.ObserveInvalidKeyAttempt(fp.IPHash, now)
	if strikeLevel == 0 {
		writeJSONError(w, http.StatusUnauthorized, domain.ErrInvalidAPIKey.Error())
		return
	}
	if strikeLevel == 1 {
		_, _ = c.h.service.RecordAnonymousAbuseAction(r.Context(), signal, "ip_brute_cooldown", reason, fp, false)
		c.writeRetryLater(w, reason, 300, 1)
		return
	}
	ban, _ := c.h.service.RecordAnonymousAbuseAction(r.Context(), signal, "ip_brute_ban", reason, fp, true)
	payload := map[string]any{
		"error":  "origen bloqueado temporalmente por enumeración reiterada de API keys",
		"code":   "abuse_banned",
		"reason": reason,
	}
	if ban != nil {
		payload["banId"] = ban.ID
		payload["ipExpiresAt"] = ban.IPExpiresAt
	}
	writeJSONPayload(w, http.StatusForbidden, payload)
}

func (c *developerController) applyAccountAbuseStrike(
	w http.ResponseWriter,
	r *http.Request,
	key *domain.DeveloperAPIKey,
	signal string,
	reason string,
	fp domain.AbuseFingerprint,
) {
	strikeLevel, ban, err := c.h.service.RecordDeveloperAbuseStrike(r.Context(), key.DeveloperID, key.ID, signal, reason, fp)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "unable to record abuse strike")
		return
	}
	if strikeLevel >= 2 {
		payload := map[string]any{
			"error":       "cuenta suspendida e IPs bloqueadas por reincidencia de abuso",
			"code":        "account_suspended",
			"strikeCount": 2,
			"reason":      reason,
		}
		if ban != nil {
			payload["banId"] = ban.ID
			payload["ipExpiresAt"] = ban.IPExpiresAt
		}
		writeJSONPayload(w, http.StatusForbidden, payload)
		return
	}
	c.writeRetryLater(w, "Strike 1 aplicado: "+reason+". La próxima reincidencia suspenderá tu cuenta", 300, 1)
}

func (c *developerController) writeRetryLater(w http.ResponseWriter, msg string, retryAfter int, strikeCount int) {
	w.Header().Set("Retry-After", itoaInt(retryAfter))
	payload := map[string]any{
		"error":             msg,
		"limit":             DeveloperAPIKeyLimit,
		"remaining":         0,
		"retryAfterSeconds": retryAfter,
	}
	if strikeCount > 0 {
		payload["strikeCount"] = strikeCount
		payload["code"] = "abuse_strike_cooldown"
	}
	writeJSONPayload(w, http.StatusTooManyRequests, payload)
}
