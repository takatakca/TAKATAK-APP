import { describe, expect, it } from 'vitest';
import { cloverConfigError, cloverConfigured, cloverRedirectUri } from '@/lib/clover/config';
import { buildAuthorizeUrl, CloverOAuthError, exchangeCode, parseTokenResponse, refreshTokens, type FetchLike } from '@/lib/clover/oauth';

describe('OAuth v2 Clover', () => {
  it('vise la production Clover et l’URL de retour https', () => {
    expect(cloverConfigError()).toBeNull();
    expect(cloverConfigured()).toBe(true);
    const url = buildAuthorizeUrl('STATE123', 'CHALLENGE');
    expect(url.origin).toBe('https://www.clover.com');
    expect(url.pathname).toBe('/oauth/v2/authorize');
    expect(url.searchParams.get('client_id')).toBe('F4TMP23FM7K5M');
    expect(url.searchParams.get('redirect_uri')).toBe(cloverRedirectUri());
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(cloverRedirectUri()).toBe('https://takatak-app.test.invalid/api/clover/connect/callback');
  });
  it('lit la réponse de jeton (secondes ou millisecondes)', () => {
    const t = parseTokenResponse({ access_token: 'a', refresh_token: 'r', access_token_expiration: 1900000000, refresh_token_expiration: 1900000000000 });
    expect(t.accessToken).toBe('a');
    expect(t.accessTokenExpiresAt.getTime()).toBe(1900000000000);
    expect(t.refreshTokenExpiresAt?.getTime()).toBe(1900000000000);
    expect(() => parseTokenResponse({ access_token: 'a' })).toThrow(CloverOAuthError);
  });
  it('échange le code et rafraîchit avec le bon corps', async () => {
    const calls: { url: string; body: Record<string, string> }[] = [];
    const fake: FetchLike = async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ access_token: 'A1', refresh_token: 'R1', access_token_expiration: 1900000000 }), { status: 200 });
    };
    await exchangeCode('CODE', 'VERIFIER', fake);
    await refreshTokens('R0', fake);
    expect(calls[0].url).toBe('https://api.clover.com/oauth/v2/token');
    expect(calls[0].body).toEqual({ client_id: 'F4TMP23FM7K5M', client_secret: 'ci-only-not-a-real-secret', code: 'CODE', code_verifier: 'VERIFIER' });
    expect(calls[1].url).toBe('https://api.clover.com/oauth/v2/refresh');
    expect(calls[1].body).toEqual({ client_id: 'F4TMP23FM7K5M', refresh_token: 'R0' });
  });
  it('signale le statut HTTP d’un refus', async () => {
    const fake: FetchLike = async () => new Response('{}', { status: 401 });
    await expect(exchangeCode('CODE', undefined, fake)).rejects.toMatchObject({ status: 401 });
  });
});
