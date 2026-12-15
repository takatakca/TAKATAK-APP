import { NextResponse, type NextRequest } from 'next/server';
import { dbConfigured } from '@/lib/db';
import { appBase, sameOrigin } from '@/lib/http';
import { destroySession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false }, { status: 403 });
  if (dbConfigured()) await destroySession();
  return NextResponse.redirect(`${appBase(req)}/`, 303);
}
