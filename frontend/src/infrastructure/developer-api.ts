import { buildDeveloperSecurityHeaders } from "@/domain/device-fingerprint";
import { solvePowChallenge } from "@/domain/pow-challenge";

export interface DeveloperAccount {
  id: string;
  email: string;
  displayName: string;
  organization?: string;
  intendedUse?: string;
  acceptedTermsAt?: string;
  strikeCount?: number;
  lastStrikeReason?: string;
  lastStrikeAt?: string | null;
  cooldownUntil?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string;
  createdAt: string;
}

export interface DeveloperAPIKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

export interface MePayload {
  developer: DeveloperAccount;
  keys: DeveloperAPIKeyItem[];
  maxActiveKeys: number;
  rateLimitPerMin: number;
}

export interface ChallengePayload {
  token: string;
  salt: string;
  difficulty: number;
  expiresAt: string;
  turnstileRequired?: boolean;
}

export interface SolvedChallenge {
  token: string;
  nonce: string;
  turnstileRequired: boolean;
}

export async function fetchAndSolveDeveloperChallenge(): Promise<SolvedChallenge | null> {
  const res = await fetch("/api/developer/challenge", { cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json()) as ChallengePayload;
  const nonce = await solvePowChallenge(data.salt, data.difficulty);
  return {
    token: data.token,
    nonce,
    turnstileRequired: Boolean(data.turnstileRequired),
  };
}

export async function fetchDeveloperSession(): Promise<MePayload | null> {
  const res = await fetch("/api/developer/me", { cache: "no-store" });
  if (!res.ok) return null;
  return (await res.json()) as MePayload;
}

export async function loginDeveloperAccount(email: string, password: string): Promise<Response> {
  const securityHeaders = await buildDeveloperSecurityHeaders();
  return fetch("/api/developer/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...securityHeaders },
    body: JSON.stringify({ email, password }),
  });
}

export async function registerDeveloperAccount(payload: Record<string, unknown>): Promise<Response> {
  const securityHeaders = await buildDeveloperSecurityHeaders();
  return fetch("/api/developer/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...securityHeaders },
    body: JSON.stringify(payload),
  });
}

export async function createDeveloperKey(name: string): Promise<Response> {
  const securityHeaders = await buildDeveloperSecurityHeaders();
  return fetch("/api/developer/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...securityHeaders },
    body: JSON.stringify({ name }),
  });
}

export async function revokeDeveloperKey(keyId: string): Promise<Response> {
  const securityHeaders = await buildDeveloperSecurityHeaders();
  return fetch(`/api/developer/keys/${encodeURIComponent(keyId)}`, {
    method: "DELETE",
    headers: { ...securityHeaders },
  });
}

export async function logoutDeveloperAccount(): Promise<void> {
  await fetch("/api/developer/auth/logout", { method: "POST" });
}
