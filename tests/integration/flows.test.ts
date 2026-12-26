// Intégration sur PostgreSQL réel (CI : postgres:16 ; local : base de test).
// Prérequis : node scripts/migrate.mjs sur la même DATABASE_URL.
// L'API Clover est simulée par un fetch injecté : aucun appel réseau, aucun marchand réel.
import { execFileSync } from 'node:child_process';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { completeConnection } from '@/lib/clover/connect';
import type { FetchLike } from '@/lib/clover/oauth';
import { decryptSecret, encryptSecret, keyedHash, randomToken, sha256 } from '@/lib/crypto';
import { closePool, query } from '@/lib/db';
import { workOnce } from '@/lib/jobs';
import { drainMail, queueMail, type Mail } from '@/lib/mail';
import { merchantSummary } from '@/lib/metrics';
import { EXPECTED_MIGRATIONS } from '@/lib/release';

const hasDb = Boolean(process.env.DATABASE_URL);
const BASE = 'https://takatak-app.test.invalid';
const M = 'MERCHTEST01';
const HOUR = 3600_000;
const now = Date.now();

/** Faux Clover (lecture seule) : jetons + établissement + données de 30 jours. */
function fakeClover(opts: { merchantIdInToken?: string } = {}): FetchLike {
  return async (input, init) => {
    const url = new URL(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/oauth/v2/token' && init?.method === 'POST') {
      return json({ access_token: 'ACCESS-1', refresh_token: 'REFRESH-1', access_token_expiration: Math.floor((now + 24 * HOUR) / 1000) });
    }
    const m = url.pathname.match(/^\/v3\/merchants\/([A-Za-z0-9]+)(\/.*)?$/);
    if (!m) {
      if (url.pathname.endsWith('/billing_info')) return json({ status: 'ACTIVE', appSubscription: { name: 'Premium' } });
      return json({}, 404);
    }
    const [, mId, rest = ''] = m;
    if (rest === '') return json({ id: opts.merchantIdInToken ?? mId, name: 'Café Test', defaultCurrency: 'CAD', address: { city: 'Montréal', state: 'QC', country: 'CA' } });
    if (rest === '/properties') return json({ timezone: 'America/Toronto' });
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const page = (elements: unknown[]) => json({ elements: offset === 0 ? elements : [] });
    if (rest === '/items')
      return page([
        { id: 'ITEM1', name: 'Café', price: 350, itemStock: { quantity: 0 } },
        { id: 'ITEM2', name: 'Croissant', price: 400, itemStock: { quantity: 3 } },
        { id: 'ITEM3', name: 'Thé', price: 300, itemStock: { quantity: 50 } },
      ]);
    if (rest === '/orders')
      return page([
        { id: 'ORD1', total: 1000, paymentState: 'PAID', createdTime: now - 2 * HOUR },
        { id: 'ORD2', total: 2000, paymentState: 'PAID', createdTime: now - 3 * 24 * HOUR },
        { id: 'ORD3', total: 1500, paymentState: 'OPEN', createdTime: now - 5 * HOUR },
        { id: 'ORDOLD', total: 500, paymentState: 'PAID', createdTime: now - 40 * 24 * HOUR },
      ]);
    if (rest === '/payments')
      return page([
        { id: 'PAY1', amount: 1000, result: 'SUCCESS', order: { id: 'ORD1' }, createdTime: now - 2 * HOUR },
        { id: 'PAY2', amount: 2000, result: 'SUCCESS', order: { id: 'ORD2' }, createdTime: now - 3 * 24 * HOUR },
        { id: 'PAYF', amount: 900, result: 'FAIL', order: { id: 'ORD3' }, createdTime: now - 5 * HOUR },
        { id: 'PAYOLD', amount: 1500, result: 'SUCCESS', order: { id: 'ORDOLD' }, createdTime: now - 40 * 24 * HOUR },
      ]);
    if (rest === '/refunds') return page([{ id: 'REF1', amount: 300, payment: { id: 'PAY2' }, createdTime: now - 24 * HOUR }]);
    if (rest === '/orders/NEWORD') return json({ id: 'NEWORD', total: 4200, paymentState: 'OPEN', createdTime: now - 2 * HOUR });
    return json({}, 404);
  };
}

async function newState(nonce: string, expiresMinutes = 10) {
  const state = randomToken(24);
  await query(`INSERT INTO oauth_states (state_hash, nonce_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`, [
    sha256(state),
    sha256(nonce),
    String(expiresMinutes),
  ]);
  return state;
}

async function drainJobs(max = 20) {
  for (let i = 0; i < max && (await workOnce()); i++);
}

describe.skipIf(!hasDb)('intégration PostgreSQL', () => {
  beforeAll(async () => {
    await query(`TRUNCATE merchants, oauth_states, sessions, webhook_verifications, webhook_events, jobs, mail_outbox, subscribers,
                 privacy_verifications, privacy_requests, rate_events, audit_log, workspaces CASCADE`);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await closePool();
  });

  it('les migrations attendues sont appliquées et le script est idempotent', async () => {
    execFileSync(process.execPath, ['scripts/migrate.mjs'], { env: process.env, stdio: 'pipe' });
    const res = await query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
    expect(res.rows.map((r) => r.version)).toEqual([...EXPECTED_MIGRATIONS]);
  });

  describe('retour OAuth', () => {
    it('refuse un état inconnu, expiré ou lié à un autre navigateur', async () => {
      expect(await completeConnection({ code: 'C', state: 'inconnu', nonce: 'n', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'expired' });
      const expired = await newState('nonce-a', -1);
      expect(await completeConnection({ code: 'C', state: expired, nonce: 'nonce-a', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'expired' });
      const other = await newState('nonce-b');
      expect(await completeConnection({ code: 'C', state: other, nonce: 'autre', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'expired' });
      expect(await completeConnection({ code: 'C', state: other, nonce: 'nonce-b', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'expired' });
      expect(await completeConnection({ code: null, state: other, nonce: 'nonce-b', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'invalid' });
    });

    it('refuse un jeton qui ne lit pas le marchand annoncé', async () => {
      const state = await newState('nonce-c');
      const r = await completeConnection({ code: 'C', state, nonce: 'nonce-c', merchantId: 'VICTIM0001' }, fakeClover({ merchantIdInToken: 'ATTACKER01' }));
      expect(r).toEqual({ ok: false, reason: 'mismatch' });
      expect((await query('SELECT 1 FROM merchants WHERE merchant_id = $1', ['VICTIM0001'])).rowCount).toBe(0);
    });

    it('connecte le marchand : jetons chiffrés, synchro en file, état à usage unique', async () => {
      const state = await newState('nonce-d');
      expect(await completeConnection({ code: 'C', state, nonce: 'nonce-d', merchantId: M }, fakeClover())).toEqual({ ok: true, merchantId: M });
      const m = (await query('SELECT status, access_token_enc, refresh_token_enc FROM merchants WHERE merchant_id = $1', [M])).rows[0];
      expect(m.status).toBe('connected');
      expect(m.access_token_enc).toMatch(/^v1\./);
      expect(decryptSecret(m.access_token_enc)).toBe('ACCESS-1');
      expect(decryptSecret(m.refresh_token_enc)).toBe('REFRESH-1');
      const jobs = await query(`SELECT kind, dedupe_key FROM jobs WHERE merchant_id = $1 AND status = 'pending'`, [M]);
      expect(jobs.rows).toEqual([{ kind: 'full_sync', dedupe_key: `full_sync:${M}` }]);
      expect(await completeConnection({ code: 'C', state, nonce: 'nonce-d', merchantId: M }, fakeClover())).toEqual({ ok: false, reason: 'expired' });
    });
  });

  describe('synchronisation et indicateurs', () => {
    it('synchronise le marchand en lecture seule et calcule les indicateurs', async () => {
      const calls: string[] = [];
      const fake = fakeClover();
      vi.stubGlobal('fetch', (async (input: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${new URL(input).pathname}`);
        return fake(input, init);
      }) as typeof fetch);
      await drainJobs();
      expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
      const m = (await query('SELECT name, city, plan_name, last_sync_ok, last_sync_at FROM merchants WHERE merchant_id = $1', [M])).rows[0];
      expect(m).toMatchObject({ name: 'Café Test', city: 'Montréal', plan_name: 'Premium', last_sync_ok: true });
      const s = await merchantSummary(M, 'America/Toronto');
      expect(s.salesCur).toBe(3000); // PAY1 + PAY2 (PAYF échoué, PAYOLD hors fenêtre)
      expect(s.salesPrev).toBe(1500);
      expect(s.salesChange).toBe(100);
      expect(s.ordersCur).toBe(3);
      expect(s.avgTicket).toBe(1500);
      expect(s.refundsCur).toBe(300);
      expect(s.refundsCount).toBe(1);
      expect(s.outOfStock).toBe(1);
      expect(s.lowStock).toBe(1);
      expect(s.unpaidOrders).toBe(1); // ORD3
      expect(s.daily.reduce((a, d) => a + d.cents, 0)).toBe(3000);
    });
  });

  describe('webhook', () => {
    const post = async (body: unknown, auth?: string) => {
      const { POST } = await import('@/app/api/clover/webhooks/route');
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (auth) headers['x-clover-auth'] = auth;
      return POST(new NextRequest(`${BASE}/api/clover/webhooks`, { method: 'POST', headers, body: JSON.stringify(body) }));
    };

    it('conserve le code de vérification chiffré', async () => {
      const res = await post({ verificationCode: 'VERIF-CODE-42' });
      expect(res.status).toBe(200);
      const row = (await query('SELECT code_enc FROM webhook_verifications ORDER BY id DESC LIMIT 1')).rows[0];
      expect(row.code_enc).not.toContain('VERIF-CODE-42');
      expect(decryptSecret(row.code_enc)).toBe('VERIF-CODE-42');
    });

    it('refuse un événement sans X-Clover-Auth valide', async () => {
      const body = { appId: 'F4TMP23FM7K5M', merchants: { [M]: [{ objectId: 'O:NEWORD', type: 'CREATE', ts: 1 }] } };
      expect((await post(body)).status).toBe(401);
      expect((await post(body, 'mauvais')).status).toBe(401);
      expect((await post({ ...body, appId: 'AUTREAPP' }, 'ci-only-webhook-auth')).status).toBe(400);
    });

    it('est idempotent et relit l’objet en arrière-plan', async () => {
      const body = {
        appId: 'F4TMP23FM7K5M',
        merchants: { [M]: [{ objectId: 'O:NEWORD', type: 'CREATE', ts: 1700000000001 }], INCONNU001: [{ objectId: 'O:X1', type: 'CREATE', ts: 1 }] },
      };
      const first = await post(body, 'ci-only-webhook-auth');
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ ok: true, received: 2, queued: 1 });
      const again = await post(body, 'ci-only-webhook-auth');
      expect(await again.json()).toEqual({ ok: true, received: 2, queued: 0 });
      expect((await query('SELECT count(*)::int AS n FROM webhook_events')).rows[0].n).toBe(2);
      await drainJobs();
      const o = (await query('SELECT total_cents FROM clover_orders WHERE merchant_id = $1 AND order_id = $2', [M, 'NEWORD'])).rows[0];
      expect(o.total_cents).toBe('4200');
      const ev = (await query(`SELECT processed_at FROM webhook_events WHERE merchant_id = $1 AND object_id = 'O:NEWORD'`, [M])).rows[0];
      expect(ev.processed_at).not.toBeNull();
    });

    it('désinstallation (A:DELETE) : jetons détruits et données supprimées', async () => {
      await post({ merchants: { [M]: [{ objectId: `A:${M}`, type: 'DELETE', ts: 1700000000099 }] } }, 'ci-only-webhook-auth');
      await drainJobs();
      const m = (await query('SELECT status, access_token_enc, refresh_token_enc FROM merchants WHERE merchant_id = $1', [M])).rows[0];
      expect(m).toEqual({ status: 'uninstalled', access_token_enc: null, refresh_token_enc: null });
      for (const t of ['clover_items', 'clover_orders', 'clover_payments', 'clover_refunds']) {
        expect((await query(`SELECT count(*)::int AS n FROM ${t} WHERE merchant_id = $1`, [M])).rows[0].n, t).toBe(0);
      }
    });
  });

  describe('courriels SMTP (file durable)', () => {
    it('envoie, puis reprend plus tard en cas d’échec, sans jamais stocker en clair', async () => {
      await query('DELETE FROM mail_outbox');
      await queueMail('test', { to: 'ok@example.test', subject: 'Bonjour', text: 'Lien secret https://x/confirm?token=abc' });
      await queueMail('test', { to: 'ko@example.test', subject: 'Bonjour', text: 'Autre' });
      const raw = (await query('SELECT payload_enc FROM mail_outbox')).rows.map((r) => r.payload_enc).join(' ');
      expect(raw).not.toContain('token=abc');
      expect(raw).not.toContain('ok@example.test');
      const sent: (Mail & { from: string })[] = [];
      const n = await drainMail(10, async (m) => {
        if (m.to.startsWith('ko')) throw new Error('SMTP 451');
        sent.push(m);
      });
      expect(n).toBe(2);
      expect(sent.map((m) => m.to)).toEqual(['ok@example.test']);
      const rows = (await query(`SELECT status, attempts, last_error, next_attempt_at > now() AS later FROM mail_outbox ORDER BY id`)).rows;
      expect(rows[0]).toMatchObject({ status: 'sent', attempts: 1 });
      expect(rows[1]).toMatchObject({ status: 'pending', attempts: 1, last_error: 'SMTP 451', later: true });
      expect(await drainMail(10, async () => {})).toBe(0); // rien de dû avant le délai
    });
  });

  describe('inscription et droits Loi 25', () => {
    beforeAll(() => {
      process.env.SMTP_HOST = '127.0.0.1';
      process.env.SMTP_FROM = 'TAKATAK <no-reply@takatak.test>';
    });
    const lastMail = async (): Promise<Mail> => {
      const row = (await query('SELECT payload_enc FROM mail_outbox ORDER BY id DESC LIMIT 1')).rows[0];
      return JSON.parse(decryptSecret(row.payload_enc)) as Mail;
    };
    const jsonReq = (path: string, body: unknown, origin = BASE) =>
      new NextRequest(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': '203.0.113.7' }, body: JSON.stringify(body) });
    const tokenOf = (link: string) => new URL(link).searchParams.get('token') ?? '';
    /** Ce qu'envoie le bouton de la page : un formulaire POST avec le jeton du lien. */
    const button = (link: string, origin = BASE) =>
      new NextRequest(link.split('?')[0], {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
        body: new URLSearchParams({ token: tokenOf(link) }).toString(),
      });

    it('inscription : consentement exigé, origine vérifiée, double confirmation', async () => {
      const { POST } = await import('@/app/api/subscribe/route');
      const { GET, POST: confirm } = await import('@/app/api/subscribe/confirm/route');
      expect((await POST(jsonReq('/api/subscribe', { email: 'Ana@Example.test', consent: false, lang: 'es' }))).status).toBe(400);
      expect((await POST(jsonReq('/api/subscribe', { email: 'ana@example.test', consent: true }, 'https://evil.example'))).status).toBe(403);
      const ok = await POST(jsonReq('/api/subscribe', { email: 'Ana@Example.test', name: 'Ana', consent: true, lang: 'es' }));
      expect(ok.status).toBe(200);
      const sub = (await query(`SELECT lang, marketing_consent, consent_version, confirmed_at FROM subscribers WHERE email = 'ana@example.test'`)).rows[0];
      expect(sub).toMatchObject({ lang: 'es', marketing_consent: true, consent_version: 'signup-v1-2026-12', confirmed_at: null });
      const mail = await lastMail();
      expect(mail.to).toBe('ana@example.test');
      expect(mail.subject).toContain('Confirme su suscripción');
      const link = mail.text.match(/https:\/\/\S+\/api\/subscribe\/confirm\?token=\S+/)?.[0];
      expect(link).toBeTruthy();
      const confirmedAt = async () => (await query(`SELECT confirmed_at FROM subscribers WHERE email = 'ana@example.test'`)).rows[0].confirmed_at;
      // Ouvrir le lien (personne ou antivirus qui le pré-charge) ne confirme rien : il mène à la page.
      for (let i = 0; i < 2; i++) {
        const shown = await GET(new NextRequest(link as string));
        expect(shown.status).toBe(303);
        expect(shown.headers.get('location')).toBe(`${BASE}/subscribe/confirm?token=${tokenOf(link as string)}`);
      }
      expect(await confirmedAt()).toBeNull();
      expect((await confirm(button(link as string, 'https://evil.example'))).status).toBe(403);
      expect(await confirmedAt()).toBeNull();
      const res = await confirm(button(link as string));
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(`${BASE}/?subscribed=1`);
      expect(await confirmedAt()).not.toBeNull();
      const replay = await confirm(button(link as string));
      expect(replay.headers.get('location')).toBe(`${BASE}/?subscribed=0`);
    });

    it('demande de retrait vérifiée : registre sous RLS, retrait immédiat, responsable avisé', async () => {
      const { POST } = await import('@/app/api/privacy/request/route');
      const { GET, POST: verify } = await import('@/app/api/privacy/verify/route');
      expect((await POST(jsonReq('/api/privacy/request', { email: 'ana@example.test', kind: 'piratage' }))).status).toBe(400);
      expect((await POST(jsonReq('/api/privacy/request', { email: 'ana@example.test', kind: 'withdrawal', details: 'Plus de courriels', lang: 'fr' }))).status).toBe(200);
      const mail = await lastMail();
      expect(mail.subject).toContain('Vérifiez votre demande');
      const link = mail.text.match(/https:\/\/\S+\/api\/privacy\/verify\?token=\S+/)?.[0] as string;
      const subject = keyedHash('email:ana@example.test');
      const registered = async () => (await query(`SELECT count(*)::int AS n FROM privacy_requests WHERE subject_id = $1`, [subject])).rows[0].n;
      // Le GET du lien n'enregistre rien et ne retire rien.
      const shown = await GET(new NextRequest(link));
      expect(shown.status).toBe(303);
      expect(shown.headers.get('location')).toBe(`${BASE}/privacy/verify?token=${tokenOf(link)}`);
      expect(await registered()).toBe(0);
      expect((await query(`SELECT marketing_consent FROM subscribers WHERE email = 'ana@example.test'`)).rows[0].marketing_consent).toBe(true);
      expect((await verify(button(link, 'https://evil.example'))).status).toBe(403);
      expect(await registered()).toBe(0);
      const res = await verify(button(link));
      expect(res.headers.get('location')).toBe(`${BASE}/privacy?verified=1`);
      const reqRow = (await query(`SELECT kind, status FROM privacy_requests WHERE tenant_id = 'takatak' AND subject_id = $1`, [subject])).rows[0];
      expect(reqRow).toEqual({ kind: 'withdrawal', status: 'pending' });
      const sub = (await query(`SELECT marketing_consent, withdrawn_at FROM subscribers WHERE email = 'ana@example.test'`)).rows[0];
      expect(sub.marketing_consent).toBe(false);
      expect(sub.withdrawn_at).not.toBeNull();
      const officer = await lastMail();
      expect(officer.subject).toContain('Demande Loi 25 vérifiée — withdrawal');
      expect((await verify(button(link))).headers.get('location')).toBe(`${BASE}/privacy?verified=0`);
      expect(await registered()).toBe(1);
    });

    it('un lien de vérification expiré est refusé', async () => {
      const { POST: verify } = await import('@/app/api/privacy/verify/route');
      const token = randomToken(32);
      await query(
        `INSERT INTO privacy_verifications (request_id, tenant_id, subject_id, email, kind, token_hash, expires_at)
         VALUES (gen_random_uuid(), 'takatak', 'sujet', 'x@example.test', 'access', $1, now() - interval '1 minute')`,
        [sha256(token)],
      );
      const res = await verify(button(`${BASE}/api/privacy/verify?token=${token}`));
      expect(res.headers.get('location')).toBe(`${BASE}/privacy?verified=0`);
    });
  });

  it('aucun jeton ni secret en clair dans la base', async () => {
    const dump = await query(`SELECT string_agg(coalesce(access_token_enc,'') || coalesce(refresh_token_enc,''), ' ') AS t FROM merchants`);
    expect(dump.rows[0].t ?? '').not.toContain('ACCESS-1');
    expect(encryptSecret('x')).toMatch(/^v1\./);
  });
});
