import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { cloverConfig, cloverConfigured, OAUTH_NONCE_COOKIE } from '@/lib/clover/config';
import { exchangeCode, CloverOAuthError } from '@/lib/clover/oauth';
import { storeTokens } from '@/lib/clover/tokens';
import { decryptSecret, safeEqual, sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { appBase } from '@/lib/http';
import { enqueue } from '@/lib/jobs';
import { addMerchantToSession, createSession, getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MERCHANT_ID = /^[A-Za-z0-9]{6,32}$/;

// Retour OAuth v2 après approbation du marchand (app « TAKATAK », LIVE).
// 1. état à usage unique + nonce du navigateur (anti-CSRF / anti-fixation) ;
// 2. échange du code (secret côté serveur, PKCE si activé) ;
// 3. le jeton obtenu doit lire CE marchand (GET /v3/merchants/{mId}) : le paramètre
//    merchant_id de l'URL n'est jamais cru sur parole ;
// 4. jetons chiffrés en base, session ouverte, synchronisation complète en file.
export async function GET(req: NextRequest) {
  const base = appBase(req);
  const fail = (reason: string) => NextResponse.redirect(`${base}/?connect=${encodeURIComponent(reason)}`, 303);
  if (!cloverConfigured() || !dbConfigured()) return fail('unavailable');

  const p = req.nextUrl.searchParams;
  const code = p.get('code');
  const state = p.get('state');
  const merchantId = p.get('merchant_id') ?? '';
  const jar = await cookies();
  const nonce = jar.get(OAUTH_NONCE_COOKIE)?.value;
  jar.delete({ name: OAUTH_NONCE_COOKIE, path: '/api/clover/connect' });
  if (p.get('error')) return fail('denied');
  if (!code || code.length > 512 || !state || state.length > 128 || !nonce || !MERCHANT_ID.test(merchantId)) return fail('invalid');

  // Usage unique : la ligne est supprimée dans la même requête qui la lit.
  const st = await query<{ nonce_hash: string; code_verifier_enc: string | null; expired: boolean }>(
    'DELETE FROM oauth_states WHERE state_hash = $1 RETURNING nonce_hash, code_verifier_enc, expires_at < now() AS expired',
    [sha256(state)],
  );
  const row = st.rows[0];
  if (!row || row.expired || !safeEqual(row.nonce_hash, sha256(nonce))) return fail('expired');

  let tokens;
  try {
    tokens = await exchangeCode(code, row.code_verifier_enc ? decryptSecret(row.code_verifier_enc) : undefined);
  } catch (err) {
    console.error('[clover-oauth] échange refusé :', err instanceof CloverOAuthError ? err.status : 'réseau');
    return fail('exchange');
  }

  // Le jeton doit appartenir au marchand annoncé.
  try {
    const res = await fetch(`${cloverConfig.apiBase}/v3/merchants/${merchantId}`, {
      headers: { authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json' },
      cache: 'no-store',
    });
    const body = res.ok ? ((await res.json()) as { id?: unknown }) : null;
    if (!body || body.id !== merchantId) return fail('mismatch');
  } catch {
    return fail('exchange');
  }

  await query(
    `INSERT INTO merchants (merchant_id, status) VALUES ($1, 'connected')
     ON CONFLICT (merchant_id) DO UPDATE SET status = 'connected', updated_at = now()`,
    [merchantId],
  );
  await storeTokens(merchantId, tokens);
  const session = await getSession();
  if (session) await addMerchantToSession(session.hash, merchantId);
  else await createSession('merchant', { merchantId });
  await enqueue('full_sync', merchantId, {}, `full_sync:${merchantId}`);
  await query(`INSERT INTO audit_log (actor, action, target) VALUES ('merchant', 'merchant.connected', $1)`, [merchantId]);
  return NextResponse.redirect(`${base}/dashboard/${merchantId}`, 303);
}
