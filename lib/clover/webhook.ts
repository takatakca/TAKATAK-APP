// Analyse des webhooks Clover.
//  - Vérification : { "verificationCode": "..." } (premier POST après l'enregistrement de l'URL)
//  - Événements   : { "appId": "...", "merchants": { "<mId>": [ { "objectId": "O:XYZ", "type": "UPDATE", "ts": 1700000000000 } ] } }
//    En-tête X-Clover-Auth = code d'authentification du webhook (CLOVER_WEBHOOK_AUTH).
import { safeEqual } from '@/lib/crypto';

export type CloverEvent = { merchantId: string; objectId: string; type: string; ts: number; prefix: string; id: string };

export type ParsedWebhook =
  | { kind: 'verification'; code: string }
  | { kind: 'events'; appId: string | null; events: CloverEvent[] }
  | { kind: 'invalid' };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseWebhook(body: unknown): ParsedWebhook {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { kind: 'invalid' };
  const b = body as Record<string, unknown>;
  if (typeof b.verificationCode === 'string' && b.verificationCode.length > 0 && b.verificationCode.length <= 256) {
    return { kind: 'verification', code: b.verificationCode };
  }
  if (!b.merchants || typeof b.merchants !== 'object' || Array.isArray(b.merchants)) return { kind: 'invalid' };
  const events: CloverEvent[] = [];
  for (const [merchantId, list] of Object.entries(b.merchants as Record<string, unknown>)) {
    if (!ID.test(merchantId) || !Array.isArray(list)) continue;
    for (const raw of list.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      if (typeof e.objectId !== 'string' || typeof e.type !== 'string') continue;
      const [prefix, id] = e.objectId.includes(':') ? e.objectId.split(':', 2) : ['', e.objectId];
      if (!/^[A-Z]{1,3}$/.test(prefix) || !ID.test(id)) continue;
      const ts = typeof e.ts === 'number' ? e.ts : Number(e.ts);
      events.push({
        merchantId,
        objectId: e.objectId,
        type: e.type.toUpperCase().slice(0, 16),
        ts: Number.isFinite(ts) ? ts : 0,
        prefix,
        id,
      });
    }
  }
  return { kind: 'events', appId: typeof b.appId === 'string' ? b.appId : null, events };
}

export function webhookAuthorized(header: string | null, expected: string): boolean {
  if (!expected || !header) return false;
  return safeEqual(header, expected);
}
