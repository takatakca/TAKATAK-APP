import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual, verifyPassword } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { readBody } from '@/lib/forms';
import { appBase, clientKey, rateLimited, sameOrigin } from '@/lib/http';
import { createSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Accès agence de secours : ADMIN_EMAIL + ADMIN_PASSWORD_HASH (scrypt), limité en débit.
export async function POST(req: NextRequest) {
  const base = appBase(req);
  const fail = () => NextResponse.redirect(`${base}/admin/login?error=1`, 303);
  if (!sameOrigin(req) || !dbConfigured()) return fail();
  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const hash = process.env.ADMIN_PASSWORD_HASH ?? '';
  if (!adminEmail || !hash.startsWith('scrypt$')) return fail();
  if (await rateLimited('admin_login', clientKey(req), 5, 15)) return fail();
  const b = await readBody(req, 4000);
  const email = (b?.email ?? '').trim().toLowerCase();
  const password = b?.password ?? '';
  const ok = safeEqual(email, adminEmail) && password.length > 0 && password.length <= 256 && verifyPassword(password, hash);
  if (!ok) {
    await query(`INSERT INTO audit_log (actor, action) VALUES ('anonymous', 'admin.login.failed')`);
    return fail();
  }
  await createSession('admin', { adminEmail });
  await query(`INSERT INTO audit_log (actor, action) VALUES ('admin', 'admin.login')`);
  return NextResponse.redirect(`${base}/admin`, 303);
}
