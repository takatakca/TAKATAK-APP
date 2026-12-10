// Jetons Clover par marchand : stockés chiffrés, rafraîchis sous verrou de ligne
// (les refresh tokens Clover sont à usage unique : deux rafraîchissements
// concurrents invalideraient la connexion).
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { query, tx } from '@/lib/db';
import { refreshTokens, CloverOAuthError, type CloverTokens, type FetchLike } from './oauth';

export class MerchantNeedsReconnect extends Error {
  constructor(readonly merchantId: string) {
    super(`Le marchand ${merchantId} doit reconnecter TAKATAK à Clover`);
  }
}

export async function storeTokens(merchantId: string, t: CloverTokens): Promise<void> {
  await query(
    `UPDATE merchants SET access_token_enc = $2, access_token_expires_at = $3,
       refresh_token_enc = $4, refresh_token_expires_at = $5, status = 'connected', updated_at = now()
     WHERE merchant_id = $1`,
    [merchantId, encryptSecret(t.accessToken), t.accessTokenExpiresAt, encryptSecret(t.refreshToken), t.refreshTokenExpiresAt],
  );
}

export async function clearTokens(merchantId: string, status: 'disconnected' | 'uninstalled'): Promise<void> {
  await query(
    `UPDATE merchants SET access_token_enc = NULL, access_token_expires_at = NULL,
       refresh_token_enc = NULL, refresh_token_expires_at = NULL, status = $2, updated_at = now()
     WHERE merchant_id = $1`,
    [merchantId, status],
  );
}

type TokenRow = {
  status: string;
  access_token_enc: string | null;
  access_token_expires_at: Date | null;
  refresh_token_enc: string | null;
};

/** Retourne un jeton d'accès valide, en le rafraîchissant au besoin (marge 2 min). */
export async function getAccessToken(merchantId: string, opts: { force?: boolean; fetchImpl?: FetchLike } = {}): Promise<string> {
  const quick = await query<TokenRow>(
    'SELECT status, access_token_enc, access_token_expires_at, refresh_token_enc FROM merchants WHERE merchant_id = $1',
    [merchantId],
  );
  const row = quick.rows[0];
  if (!row || row.status !== 'connected' || !row.access_token_enc) throw new MerchantNeedsReconnect(merchantId);
  const fresh = row.access_token_expires_at && row.access_token_expires_at.getTime() - Date.now() > 120_000;
  if (fresh && !opts.force) return decryptSecret(row.access_token_enc);

  let reconnect = false;
  const token = await tx(async (client) => {
    const locked = await client.query<TokenRow>(
      'SELECT status, access_token_enc, access_token_expires_at, refresh_token_enc FROM merchants WHERE merchant_id = $1 FOR UPDATE',
      [merchantId],
    );
    const r = locked.rows[0];
    if (!r || r.status !== 'connected' || !r.refresh_token_enc) {
      reconnect = true;
      return null;
    }
    // Un autre processus a peut-être rafraîchi pendant l'attente du verrou.
    const stillFresh = r.access_token_expires_at && r.access_token_expires_at.getTime() - Date.now() > 120_000;
    if (stillFresh && r.access_token_enc && r.access_token_enc !== row.access_token_enc) return decryptSecret(r.access_token_enc);
    try {
      const t = await refreshTokens(decryptSecret(r.refresh_token_enc), opts.fetchImpl);
      await client.query(
        `UPDATE merchants SET access_token_enc = $2, access_token_expires_at = $3,
           refresh_token_enc = $4, refresh_token_expires_at = $5, updated_at = now() WHERE merchant_id = $1`,
        [merchantId, encryptSecret(t.accessToken), t.accessTokenExpiresAt, encryptSecret(t.refreshToken), t.refreshTokenExpiresAt],
      );
      return t.accessToken;
    } catch (err) {
      if (err instanceof CloverOAuthError && err.status >= 400 && err.status < 500) {
        await client.query(
          `UPDATE merchants SET access_token_enc = NULL, access_token_expires_at = NULL, refresh_token_enc = NULL,
             refresh_token_expires_at = NULL, status = 'disconnected', updated_at = now() WHERE merchant_id = $1`,
          [merchantId],
        );
        reconnect = true;
        return null;
      }
      throw err;
    }
  });
  if (reconnect || !token) throw new MerchantNeedsReconnect(merchantId);
  return token;
}
