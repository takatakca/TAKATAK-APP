import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { cloverConfig, cloverConfigError, cloverConfigured } from '@/lib/clover/config';
import { buildAuthorizeUrl } from '@/lib/clover/oauth';
import { encryptSecret, pkcePair, randomToken, sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export const OAUTH_NONCE_COOKIE = 'takatak_oauth';

// « Connecter un marchand Clover » → page d'approbation Clover de l'app
// « TAKATAK » → retour au callback. OAuth Clover v2 (LIVE).
// L'état est à usage unique, expire en 10 min et est lié à ce navigateur par un
// témoin HttpOnly (nonce) : un callback venant d'un autre navigateur est refusé.
// PKCE ajouté si CLOVER_OAUTH_PKCE=true. Aucune permission d'écriture demandée.
export async function GET() {
  if (!cloverConfigured() || !dbConfigured()) {
    return NextResponse.json(
      { ok: false, error: cloverConfigError() ?? 'CLOVER_CLIENT_SECRET / DATABASE_URL manquants (voir DEPLOY.md)' },
      { status: 503 },
    );
  }
  const state = randomToken(24);
  const nonce = randomToken(24);
  const pkce = cloverConfig.pkce ? pkcePair() : null;
  await query(
    `INSERT INTO oauth_states (state_hash, nonce_hash, code_verifier_enc, expires_at)
     VALUES ($1, $2, $3, now() + interval '10 minutes')`,
    [sha256(state), sha256(nonce), pkce ? encryptSecret(pkce.verifier) : null],
  );
  const jar = await cookies();
  jar.set(OAUTH_NONCE_COOKIE, nonce, {
    httpOnly: true,
    secure: cloverConfig.appBaseUrl.startsWith('https://'),
    sameSite: 'lax',
    path: '/api/clover/connect',
    maxAge: 600,
  });
  return NextResponse.redirect(buildAuthorizeUrl(state, pkce?.challenge));
}
