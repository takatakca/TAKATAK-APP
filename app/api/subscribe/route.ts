import { NextResponse, type NextRequest } from 'next/server';
import { randomToken, sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { readBody } from '@/lib/forms';
import { appBase, cleanText, clientKey, isEmail, rateLimited, sameOrigin } from '@/lib/http';
import { isLang } from '@/lib/i18n';
import { queueMail, smtpConfigured } from '@/lib/mail';
import { confirmSubscriptionMail } from '@/lib/mail-templates';

export const dynamic = 'force-dynamic';
const CONSENT_VERSION = 'signup-v1-2026-12';

// Inscription (pop-up) : consentement explicite obligatoire, double confirmation par courriel.
// Réponse identique que l'adresse soit connue ou non (pas d'énumération).
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false }, { status: 403 });
  if (!dbConfigured() || !smtpConfigured()) return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503 });
  const b = await readBody(req);
  if (!b) return NextResponse.json({ ok: false }, { status: 400 });
  const email = (b.email ?? '').trim().toLowerCase();
  const lang = isLang(b.lang) ? b.lang : 'fr';
  if (!isEmail(email) || b.consent !== 'true') return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  if (b.website) return NextResponse.json({ ok: true }); // pot de miel
  if (await rateLimited('subscribe', clientKey(req), 5, 60)) return NextResponse.json({ ok: false }, { status: 429 });

  const token = randomToken(32);
  const res = await query<{ id: string }>(
    `INSERT INTO subscribers (email, name, business_name, lang, marketing_consent, consent_version, consent_at, offer_snapshot, confirm_token_hash)
     VALUES ($1, $2, $3, $4, true, $5, now(), $6::jsonb, $7)
     ON CONFLICT (lower(email)) DO UPDATE SET name = EXCLUDED.name, business_name = EXCLUDED.business_name, lang = EXCLUDED.lang,
       marketing_consent = true, consent_version = EXCLUDED.consent_version, consent_at = now(), offer_snapshot = EXCLUDED.offer_snapshot,
       confirm_token_hash = EXCLUDED.confirm_token_hash, withdrawn_at = NULL, updated_at = now()
     WHERE subscribers.confirmed_at IS NULL OR subscribers.withdrawn_at IS NOT NULL
     RETURNING id`,
    [email, cleanText(b.name), cleanText(b.business), lang, CONSENT_VERSION, JSON.stringify({ tiers: { Base: 50, Premium: 100, VIP: 150 }, currency: 'CAD' }), sha256(token)],
  );
  if (res.rowCount) {
    const mail = confirmSubscriptionMail(lang, `${appBase(req)}/api/subscribe/confirm?token=${token}`);
    await queueMail('subscribe_confirm', { to: email, ...mail });
  }
  return NextResponse.json({ ok: true });
}
