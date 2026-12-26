// Cas de concurrence et de redémarrage, sur PostgreSQL réel. Ignorés sans DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';

const DB = process.env.DATABASE_URL;

describe.skipIf(!DB)('PostgreSQL — concurrence et reprise', () => {
  beforeAll(() => {
    execFileSync('node', ['scripts/migrate.mjs'], { env: process.env, stdio: 'pipe' });
  });

  afterAll(async () => {
    const { query, closePool } = await import('@/lib/db');
    await query(`DELETE FROM rate_events WHERE bucket = 'itest_concurrence'`);
    await query(`DELETE FROM mail_outbox WHERE kind = 'itest_stale'`);
    await query(`DELETE FROM jobs WHERE merchant_id = 'ITESTRACE'`);
    await query(`DELETE FROM webhook_events WHERE merchant_id = 'ITESTRACE'`);
    await query(`DELETE FROM merchants WHERE merchant_id = 'ITESTRACE'`);
    await closePool();
  });

  it('limite de débit : des requêtes simultanées ne dépassent pas le maximum', async () => {
    const { rateLimited } = await import('@/lib/http');
    const limited = await Promise.all(Array.from({ length: 25 }, () => rateLimited('itest_concurrence', 'cle', 5, 15)));
    expect(limited.filter((isLimited) => !isLimited)).toHaveLength(5);
  });

  it('un changement reçu pendant la relecture d’un objet obtient son propre travail', async () => {
    const { NextRequest } = await import('next/server');
    const { POST } = await import('@/app/api/clover/webhooks/route');
    const { query } = await import('@/lib/db');
    await query(`INSERT INTO merchants (merchant_id) VALUES ('ITESTRACE') ON CONFLICT DO NOTHING`);
    const post = (ts: number) =>
      POST(
        new NextRequest('https://takatak-app.test.invalid/api/clover/webhooks', {
          method: 'POST',
          headers: { 'x-clover-auth': process.env.CLOVER_WEBHOOK_AUTH as string },
          body: JSON.stringify({ merchants: { ITESTRACE: [{ objectId: 'O:ORDRACE', type: 'UPDATE', ts }] } }),
        }),
      );
    expect((await post(1)).status).toBe(200);
    await query(`UPDATE jobs SET status = 'running' WHERE merchant_id = 'ITESTRACE'`); // le travailleur lit déjà l'objet
    expect((await post(2)).status).toBe(200);
    const jobs = await query<{ status: string }>(`SELECT status FROM jobs WHERE merchant_id = 'ITESTRACE' ORDER BY id`);
    expect(jobs.rows.map((r) => r.status)).toEqual(['running', 'pending']);
  });

  it('un courriel resté « en envoi » après un arrêt est remis en file', async () => {
    const { query } = await import('@/lib/db');
    const { schedule } = await import('@/lib/jobs');
    const insert = async (attempts: number, age: string) =>
      (
        await query<{ id: string }>(
          `INSERT INTO mail_outbox (kind, payload_enc, status, attempts, updated_at)
           VALUES ('itest_stale', 'v1.test', 'sending', $1, now() - $2::interval) RETURNING id`,
          [attempts, age],
        )
      ).rows[0].id;
    const statusOf = async (id: string) =>
      (await query<{ status: string }>('SELECT status FROM mail_outbox WHERE id = $1', [id])).rows[0].status;
    const stale = await insert(1, '20 minutes');
    const recent = await insert(1, '1 minute');
    const exhausted = await insert(8, '20 minutes');
    await schedule();
    expect(await statusOf(stale)).toBe('pending');
    expect(await statusOf(recent)).toBe('sending');
    expect(await statusOf(exhausted)).toBe('failed');
  });
});
