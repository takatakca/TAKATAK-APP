import { NextResponse, type NextRequest } from 'next/server';
import { cloverConfig } from '@/lib/clover/config';
import { parseWebhook, webhookAuthorized } from '@/lib/clover/webhook';
import { encryptionConfigured, encryptSecret } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { readText } from '@/lib/forms';
import { clientKey, rateLimited } from '@/lib/http';
import { enqueue } from '@/lib/jobs';

export const dynamic = 'force-dynamic';

const MAX_BODY = 1_000_000;

// Webhook de l'app « TAKATAK » (Developer Dashboard → app → Webhooks), événements A, M, O, I, P.
//  1. Premier POST { verificationCode } : chiffré en base, affiché à l'admin (/admin) pour être
//     collé au Developer Dashboard. Jamais journalisé en clair.
//  2. Événements : en-tête X-Clover-Auth = CLOVER_WEBHOOK_AUTH, sinon 401.
//  3. Idempotent : (marchand, objet, type, ts) unique ; l'objet est relu en arrière-plan
//     (file PostgreSQL) et la réponse part tout de suite.
export async function POST(req: NextRequest) {
  if (!dbConfigured() || !encryptionConfigured()) return NextResponse.json({ ok: false }, { status: 503 });
  const raw = await readText(req, MAX_BODY);
  if (raw === null) return NextResponse.json({ ok: false }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const parsed = parseWebhook(body);

  if (parsed.kind === 'verification') {
    if (await rateLimited('webhook_verification', clientKey(req), 10, 60)) return NextResponse.json({ ok: false }, { status: 429 });
    await query('INSERT INTO webhook_verifications (code_enc) VALUES ($1)', [encryptSecret(parsed.code)]);
    await query('DELETE FROM webhook_verifications WHERE id NOT IN (SELECT id FROM webhook_verifications ORDER BY id DESC LIMIT 5)');
    console.log('[clover-webhook] code de vérification reçu (visible dans /admin)');
    return NextResponse.json({ ok: true });
  }

  if (!webhookAuthorized(req.headers.get('x-clover-auth'), cloverConfig.webhookAuth)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (parsed.kind === 'invalid') return NextResponse.json({ ok: false }, { status: 400 });
  if (parsed.appId && parsed.appId !== cloverConfig.appId) return NextResponse.json({ ok: false }, { status: 400 });

  const known = new Set(
    (
      await query<{ merchant_id: string }>('SELECT merchant_id FROM merchants WHERE merchant_id = ANY($1::text[])', [
        [...new Set(parsed.events.map((e) => e.merchantId))],
      ])
    ).rows.map((r) => r.merchant_id),
  );
  let queued = 0;
  for (const e of parsed.events) {
    const ins = await query(
      `INSERT INTO webhook_events (merchant_id, object_id, event_type, ts) VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_id, object_id, event_type, ts) DO NOTHING RETURNING id`,
      [e.merchantId, e.objectId, e.type, e.ts],
    );
    if (!ins.rowCount || !known.has(e.merchantId)) continue;
    // ts dans la clé : un changement reçu pendant la relecture précédente garde son propre travail.
    await enqueue('object_sync', e.merchantId, e, `object_sync:${e.merchantId}:${e.objectId}:${e.type}:${e.ts}`);
    queued++;
  }
  return NextResponse.json({ ok: true, received: parsed.events.length, queued });
}
