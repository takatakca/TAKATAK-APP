// Cœur du retour OAuth v2 (testable : fetch injectable, aucune dépendance aux témoins).
//  1. état à usage unique, non expiré, lié au nonce du navigateur ;
//  2. échange du code (secret côté serveur, PKCE si activé) ;
//  3. le jeton obtenu doit lire CE marchand (GET /v3/merchants/{mId}) : le paramètre
//     merchant_id de l'URL n'est jamais cru sur parole ;
//  4. marchand enregistré, jetons chiffrés, synchronisation complète en file.
import { decryptSecret, safeEqual, sha256 } from '@/lib/crypto';
import { query } from '@/lib/db';
import { enqueue } from '@/lib/jobs';
import { cloverConfig } from './config';
import { CloverOAuthError, exchangeCode, type FetchLike } from './oauth';
import { storeTokens } from './tokens';

export const MERCHANT_ID = /^[A-Za-z0-9]{6,32}$/;

export type ConnectInput = { code: string | null; state: string | null; nonce: string | null | undefined; merchantId: string | null };
export type ConnectResult = { ok: true; merchantId: string } | { ok: false; reason: 'invalid' | 'expired' | 'exchange' | 'mismatch' };

export async function completeConnection(input: ConnectInput, fetchImpl: FetchLike = fetch): Promise<ConnectResult> {
  const { code, state, nonce } = input;
  const merchantId = input.merchantId ?? '';
  if (!code || code.length > 512 || !state || state.length > 128 || !nonce || !MERCHANT_ID.test(merchantId)) {
    return { ok: false, reason: 'invalid' };
  }
  // Usage unique : la ligne est supprimée par la requête même qui la lit.
  const st = await query<{ nonce_hash: string; code_verifier_enc: string | null; expired: boolean }>(
    'DELETE FROM oauth_states WHERE state_hash = $1 RETURNING nonce_hash, code_verifier_enc, expires_at < now() AS expired',
    [sha256(state)],
  );
  const row = st.rows[0];
  if (!row || row.expired || !safeEqual(row.nonce_hash, sha256(nonce))) return { ok: false, reason: 'expired' };

  let tokens;
  try {
    tokens = await exchangeCode(code, row.code_verifier_enc ? decryptSecret(row.code_verifier_enc) : undefined, fetchImpl);
  } catch (err) {
    console.error('[clover-oauth] échange refusé :', err instanceof CloverOAuthError ? err.status : 'réseau');
    return { ok: false, reason: 'exchange' };
  }
  try {
    const res = await fetchImpl(`${cloverConfig.apiBase}/v3/merchants/${merchantId}`, {
      headers: { authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json' },
      cache: 'no-store',
    });
    const body = res.ok ? ((await res.json()) as { id?: unknown }) : null;
    if (!body || body.id !== merchantId) return { ok: false, reason: 'mismatch' };
  } catch {
    return { ok: false, reason: 'exchange' };
  }

  await query(
    `INSERT INTO merchants (merchant_id, status) VALUES ($1, 'connected')
     ON CONFLICT (merchant_id) DO UPDATE SET status = 'connected', updated_at = now()`,
    [merchantId],
  );
  await storeTokens(merchantId, tokens);
  await enqueue('full_sync', merchantId, {}, `full_sync:${merchantId}`);
  await query(`INSERT INTO audit_log (actor, action, target) VALUES ('merchant', 'merchant.connected', $1)`, [merchantId]);
  return { ok: true, merchantId };
}
