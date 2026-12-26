import { NextResponse, type NextRequest } from 'next/server';
import { isLinkToken, SUBSCRIPTION_OPEN } from '@/lib/confirmations';
import { sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { readBody } from '@/lib/forms';
import { appBase, sameOrigin } from '@/lib/http';

export const dynamic = 'force-dynamic';

// GET (lien du courriel) : aucune écriture, on mène à la page avec le bouton.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? '';
  const suffix = isLinkToken(token) ? `?token=${encodeURIComponent(token)}` : '';
  return NextResponse.redirect(`${appBase(req)}/subscribe/confirm${suffix}`, 303);
}

// POST (bouton) : confirme l'inscription, une seule fois.
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false }, { status: 403 });
  const token = (await readBody(req, 4000))?.token;
  let ok = false;
  if (dbConfigured() && isLinkToken(token)) {
    const res = await query(
      `UPDATE subscribers SET confirmed_at = now(), confirm_token_hash = NULL, updated_at = now() WHERE ${SUBSCRIPTION_OPEN}`,
      [sha256(token)],
    );
    ok = Boolean(res.rowCount);
  }
  return NextResponse.redirect(`${appBase(req)}/?subscribed=${ok ? '1' : '0'}`, 303);
}
