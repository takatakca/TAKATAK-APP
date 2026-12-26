import { NextResponse, type NextRequest } from 'next/server';
import { keyedHash, randomToken, sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { readBody } from '@/lib/forms';
import { appBase, cleanText, clientKey, isEmail, rateLimited, sameOrigin } from '@/lib/http';
import { isLang } from '@/lib/i18n';
import { queueMail, smtpConfigured } from '@/lib/mail';
import { verifyRightsMail } from '@/lib/mail-templates';

export const dynamic = 'force-dynamic';

const KINDS = new Set(['access', 'rectification', 'deletion', 'withdrawal', 'portability']);
const PRIVACY_TENANT = 'takatak';

// Demande Loi 25 : d'abord la vérification de l'adresse ; l'inscription au registre
// (privacy_requests, RLS) se fait au bouton de la page du lien (POST /api/privacy/verify).
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false }, { status: 403 });
  if (!dbConfigured() || !smtpConfigured()) return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503 });
  const b = await readBody(req);
  if (!b) return NextResponse.json({ ok: false }, { status: 400 });
  const email = (b.email ?? '').trim().toLowerCase();
  const lang = isLang(b.lang) ? b.lang : 'fr';
  if (!isEmail(email) || !KINDS.has(b.kind)) return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  if (await rateLimited('privacy_request', clientKey(req), 5, 60)) return NextResponse.json({ ok: false }, { status: 429 });

  const token = randomToken(32);
  await query(
    `INSERT INTO privacy_verifications (request_id, tenant_id, subject_id, email, kind, token_hash, lang, details, expires_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, now() + interval '24 hours')`,
    [PRIVACY_TENANT, keyedHash(`email:${email}`), email, b.kind, sha256(token), lang, cleanText(b.details, 2000)],
  );
  await queueMail('privacy_verify', { to: email, ...verifyRightsMail(lang, `${appBase(req)}/api/privacy/verify?token=${token}`) });
  return NextResponse.json({ ok: true });
}
