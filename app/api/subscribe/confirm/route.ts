import { NextResponse, type NextRequest } from 'next/server';
import { sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { appBase } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? '';
  let ok = false;
  if (dbConfigured() && token.length >= 20 && token.length <= 100) {
    const res = await query(
      `UPDATE subscribers SET confirmed_at = now(), confirm_token_hash = NULL, updated_at = now()
       WHERE confirm_token_hash = $1 AND consent_at > now() - interval '7 days' AND withdrawn_at IS NULL`,
      [sha256(token)],
    );
    ok = Boolean(res.rowCount);
  }
  return NextResponse.redirect(`${appBase(req)}/?subscribed=${ok ? '1' : '0'}`, 303);
}
