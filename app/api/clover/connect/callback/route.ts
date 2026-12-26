import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { cloverConfigured, OAUTH_NONCE_COOKIE } from '@/lib/clover/config';
import { completeConnection } from '@/lib/clover/connect';
import { dbConfigured } from '@/lib/db';
import { appBase } from '@/lib/http';
import { addMerchantToSession, createSession, getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Retour OAuth v2 après approbation du marchand (app « TAKATAK », LIVE).
// Vérifications et stockage : lib/clover/connect.ts. Ici : témoin nonce, session, redirection.
export async function GET(req: NextRequest) {
  const base = appBase(req);
  const fail = (reason: string) => NextResponse.redirect(`${base}/?connect=${encodeURIComponent(reason)}`, 303);
  if (!cloverConfigured() || !dbConfigured()) return fail('unavailable');
  const p = req.nextUrl.searchParams;
  const jar = await cookies();
  const nonce = jar.get(OAUTH_NONCE_COOKIE)?.value;
  jar.delete({ name: OAUTH_NONCE_COOKIE, path: '/api/clover/connect' });
  if (p.get('error')) return fail('denied');

  const result = await completeConnection({ code: p.get('code'), state: p.get('state'), nonce, merchantId: p.get('merchant_id') });
  if (!result.ok) return fail(result.reason);
  const session = await getSession();
  if (session) await addMerchantToSession(session.hash, result.merchantId);
  else await createSession('merchant', { merchantId: result.merchantId });
  return NextResponse.redirect(`${base}/dashboard/${result.merchantId}`, 303);
}
