// Tests PostgreSQL réels (16) : migrations 001 + 002 + 003, jetons chiffrés et
// rotation sous verrou, webhook idempotent, file de travaux.
// Ignorés sans DATABASE_URL (la CI les exécute avec un service postgres:16).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const DB = process.env.DATABASE_URL;

describe.skipIf(!DB)('PostgreSQL — socle Clover', () => {
  beforeAll(() => {
    process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    process.env.APP_BASE_URL = 'https://takatak-app.example.ca';
    process.env.CLOVER_CLIENT_SECRET = 'secret-integration';
    process.env.CLOVER_WEBHOOK_AUTH = 'auth-webhook-integration';
    process.env.WORKER_ENABLED = 'false';
    execFileSync('node', ['scripts/migrate.mjs'], { env: process.env, stdio: 'pipe' });
  });

  afterAll(async () => {
    const { query, closePool } = await import('@/lib/db');
    await query(`DELETE FROM merchants WHERE merchant_id LIKE 'ITEST%'`);
    await query(`DELETE FROM jobs WHERE merchant_id LIKE 'ITEST%'`);
    await query(`DELETE FROM webhook_events WHERE merchant_id LIKE 'ITEST%'`);
    await closePool();
  });

  it('applique 001, 002, 003 et une seconde exécution ne refait rien', async () => {
    const out = execFileSync('node', ['scripts/migrate.mjs'], { env: process.env }).toString();
    expect(out).toContain('à jour');
    expect(out).not.toContain('002_clover_core.sql');
    const { query } = await import('@/lib/db');
    const v = await query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY 1');
    expect(v.rows.map((r) => r.version)).toEqual(
      expect.arrayContaining(['001_privacy_requests.sql', '002_clover_core.sql', '003_mail_outbox.sql']),
    );
    // 001 garde sa RLS forcée : 002 ne l'a pas affaiblie.
    const rls = await query<{ relforcerowsecurity: boolean }>(`SELECT relforcerowsecurity FROM pg_class WHERE relname = 'privacy_requests'`);
    expect(rls.rows[0].relforcerowsecurity).toBe(true);
  });

  it('stocke les jetons chiffrés et fait une seule rotation sous accès concurrent', async () => {
    const { query } = await import('@/lib/db');
    const { storeTokens, getAccessToken } = await import('@/lib/clover/tokens');
    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITEST1') ON CONFLICT DO NOTHING`);
    await storeTokens('ITEST1', {
      accessToken: 'acces-expire',
      accessTokenExpiresAt: new Date(Date.now() - 1000),
      refreshToken: 'rafraichir-1',
      refreshTokenExpiresAt: null,
    });
    const raw = await query<{ access_token_enc: string; refresh_token_enc: string }>(
      `SELECT access_token_enc, refresh_token_enc FROM merchants WHERE merchant_id = 'ITEST1'`,
    );
    expect(raw.rows[0].access_token_enc).not.toContain('acces-expire');
    expect(raw.rows[0].refresh_token_enc).not.toContain('rafraichir-1');

    let refreshCalls = 0;
    const fake = async (_url: string, init?: RequestInit) => {
      refreshCalls++;
      expect(JSON.parse(String(init?.body)).refresh_token).toBe('rafraichir-1');
      await new Promise((r) => setTimeout(r, 50));
      return new Response(
        JSON.stringify({ access_token: 'acces-neuf', access_token_expiration: Math.floor(Date.now() / 1000) + 1800, refresh_token: 'rafraichir-2' }),
        { status: 200 },
      );
    };
    const [a, b] = await Promise.all([
      getAccessToken('ITEST1', { fetchImpl: fake }),
      getAccessToken('ITEST1', { fetchImpl: fake }),
    ]);
    expect(a).toBe('acces-neuf');
    expect(b).toBe('acces-neuf');
    expect(refreshCalls).toBe(1); // refresh token à usage unique : jamais deux rotations
  });

  it('marque le marchand à reconnecter quand Clover refuse le rafraîchissement', async () => {
    const { query } = await import('@/lib/db');
    const { storeTokens, getAccessToken, MerchantNeedsReconnect } = await import('@/lib/clover/tokens');
    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITEST2') ON CONFLICT DO NOTHING`);
    await storeTokens('ITEST2', { accessToken: 'x', accessTokenExpiresAt: new Date(0), refreshToken: 'y', refreshTokenExpiresAt: null });
    const fake = async () => new Response('{}', { status: 401 });
    await expect(getAccessToken('ITEST2', { fetchImpl: fake })).rejects.toBeInstanceOf(MerchantNeedsReconnect);
    const row = await query<{ status: string; refresh_token_enc: string | null }>(
      `SELECT status, refresh_token_enc FROM merchants WHERE merchant_id = 'ITEST2'`,
    );
    expect(row.rows[0]).toEqual({ status: 'disconnected', refresh_token_enc: null });
  });

  it('webhook : code de vérification chiffré, authentification et idempotence', async () => {
    const { NextRequest } = await import('next/server');
    const { POST } = await import('@/app/api/clover/webhooks/route');
    const { query } = await import('@/lib/db');
    const { decryptSecret } = await import('@/lib/crypto');
    const url = 'https://takatak-app.example.ca/api/clover/webhooks';
    const post = (body: unknown, auth?: string) =>
      POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: auth ? { 'x-clover-auth': auth } : {} }));

    const v = await post({ verificationCode: 'code-verif-42' });
    expect(v.status).toBe(200);
    const stored = await query<{ code_enc: string }>('SELECT code_enc FROM webhook_verifications ORDER BY id DESC LIMIT 1');
    expect(stored.rows[0].code_enc).not.toContain('code-verif-42');
    expect(decryptSecret(stored.rows[0].code_enc)).toBe('code-verif-42');

    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITEST3') ON CONFLICT DO NOTHING`);
    const payload = {
      appId: 'F4TMP23FM7K5M',
      merchants: { ITEST3: [{ objectId: 'O:ORD1', type: 'UPDATE', ts: 1700000000001 }], ITESTUNKNOWN: [{ objectId: 'O:X', type: 'UPDATE', ts: 1 }] },
    };
    expect((await post(payload)).status).toBe(401);
    expect((await post(payload, 'mauvaise-cle')).status).toBe(401);
    expect((await post({ ...payload, appId: 'AUTREAPP' }, 'auth-webhook-integration')).status).toBe(400);
    const first = await post(payload, 'auth-webhook-integration');
    expect(await first.json()).toEqual({ ok: true, received: 2, queued: 1 }); // marchand inconnu : reçu, jamais traité
    const replay = await post(payload, 'auth-webhook-integration');
    expect(await replay.json()).toEqual({ ok: true, received: 2, queued: 0 }); // rejoué : idempotent
    const jobs = await query<{ n: string }>(`SELECT count(*) AS n FROM jobs WHERE merchant_id = 'ITEST3' AND kind = 'object_sync'`);
    expect(Number(jobs.rows[0].n)).toBe(1);
    const unknown = await query(`SELECT 1 FROM merchants WHERE merchant_id = 'ITESTUNKNOWN'`);
    expect(unknown.rowCount).toBe(0); // un webhook ne crée jamais de marchand
  });

  it('file de travaux : dédoublonnage des travaux actifs', async () => {
    const { enqueue } = await import('@/lib/jobs');
    const { query } = await import('@/lib/db');
    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITEST4') ON CONFLICT DO NOTHING`);
    await enqueue('full_sync', 'ITEST4', {}, 'full_sync:ITEST4');
    await enqueue('full_sync', 'ITEST4', {}, 'full_sync:ITEST4');
    const n = await query<{ n: string }>(`SELECT count(*) AS n FROM jobs WHERE dedupe_key = 'full_sync:ITEST4'`);
    expect(Number(n.rows[0].n)).toBe(1);
  });

  it('suppression des données d’un marchand désinstallé', async () => {
    const { query } = await import('@/lib/db');
    const { uninstallMerchant } = await import('@/lib/clover/sync');
    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITEST5') ON CONFLICT DO NOTHING`);
    await query(`INSERT INTO clover_orders (merchant_id, order_id, total_cents, created_at) VALUES ('ITEST5','O1',100, now())`);
    await query(`INSERT INTO clover_payments (merchant_id, payment_id, amount_cents, created_at) VALUES ('ITEST5','P1',100, now())`);
    await uninstallMerchant('ITEST5');
    const left = await query<{ n: string }>(
      `SELECT (SELECT count(*) FROM clover_orders WHERE merchant_id='ITEST5') + (SELECT count(*) FROM clover_payments WHERE merchant_id='ITEST5') AS n`,
    );
    expect(Number(left.rows[0].n)).toBe(0);
    const m = await query<{ status: string; access_token_enc: string | null }>(`SELECT status, access_token_enc FROM merchants WHERE merchant_id='ITEST5'`);
    expect(m.rows[0]).toEqual({ status: 'uninstalled', access_token_enc: null });
  });
});
