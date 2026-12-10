// OAuth v2 Clover (jetons qui expirent) — app haute confiance, secret côté serveur.
// Authorize : https://www.clover.com/oauth/v2/authorize
// Jeton     : POST https://api.clover.com/oauth/v2/token   { client_id, client_secret, code }
// Rafraîch. : POST https://api.clover.com/oauth/v2/refresh { client_id, refresh_token }
// Les refresh tokens sont à usage unique : chaque rafraîchissement remplace la paire.
import { cloverConfig, cloverRedirectUri } from './config';

export type CloverTokens = {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date | null;
};

export class CloverOAuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function buildAuthorizeUrl(state: string, codeChallenge?: string): URL {
  const url = new URL(`${cloverConfig.authorizeBase}/oauth/v2/authorize`);
  url.searchParams.set('client_id', cloverConfig.clientId);
  url.searchParams.set('redirect_uri', cloverRedirectUri());
  url.searchParams.set('state', state);
  if (codeChallenge) {
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url;
}

function toDate(seconds: unknown, fallbackMs: number): Date {
  const n = typeof seconds === 'number' ? seconds : Number(seconds);
  if (Number.isFinite(n) && n > 0) return new Date(n < 1e12 ? n * 1000 : n);
  return new Date(Date.now() + fallbackMs);
}

export function parseTokenResponse(body: unknown): CloverTokens {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.access_token !== 'string' || !b.access_token) throw new CloverOAuthError('access_token absent', 502);
  if (typeof b.refresh_token !== 'string' || !b.refresh_token) throw new CloverOAuthError('refresh_token absent', 502);
  return {
    accessToken: b.access_token,
    accessTokenExpiresAt: toDate(b.access_token_expiration, 30 * 60 * 1000),
    refreshToken: b.refresh_token,
    refreshTokenExpiresAt: b.refresh_token_expiration ? toDate(b.refresh_token_expiration, 0) : null,
  };
}

async function postJson(path: string, payload: Record<string, string>, fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(`${cloverConfig.apiBase}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const text = await res.text();
  if (!res.ok) throw new CloverOAuthError(`Clover OAuth ${path} → HTTP ${res.status}`, res.status);
  try {
    return JSON.parse(text);
  } catch {
    throw new CloverOAuthError('réponse OAuth non JSON', 502);
  }
}

export async function exchangeCode(code: string, codeVerifier?: string, fetchImpl: FetchLike = fetch): Promise<CloverTokens> {
  const payload: Record<string, string> = {
    client_id: cloverConfig.clientId,
    client_secret: cloverConfig.clientSecret,
    code,
  };
  if (codeVerifier) payload.code_verifier = codeVerifier;
  return parseTokenResponse(await postJson('/oauth/v2/token', payload, fetchImpl));
}

export async function refreshTokens(refreshToken: string, fetchImpl: FetchLike = fetch): Promise<CloverTokens> {
  return parseTokenResponse(
    await postJson('/oauth/v2/refresh', { client_id: cloverConfig.clientId, refresh_token: refreshToken }, fetchImpl),
  );
}
