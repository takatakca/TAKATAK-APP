// File de travaux sur PostgreSQL (FOR UPDATE SKIP LOCKED) + boucle de travail
// démarrée par instrumentation.ts dans le processus Next (un conteneur Coolify).
import { dbConfigured, query } from '@/lib/db';
import { CloverReader } from '@/lib/clover/api';
import { fullSync, retentionPurge, syncEvent } from '@/lib/clover/sync';
import { MerchantNeedsReconnect } from '@/lib/clover/tokens';
import { drainMail, requeueStaleMail } from '@/lib/mail';
import type { CloverEvent } from '@/lib/clover/webhook';

export type JobKind = 'full_sync' | 'object_sync' | 'retention_purge';

export async function enqueue(kind: JobKind, merchantId: string | null, payload: object = {}, dedupeKey?: string, delayMs = 0) {
  await query(
    `INSERT INTO jobs (kind, merchant_id, payload, dedupe_key, run_after)
     VALUES ($1, $2, $3::jsonb, $4, now() + ($5 || ' milliseconds')::interval)
     ON CONFLICT (dedupe_key) WHERE status IN ('pending','running') DO NOTHING`,
    [kind, merchantId, JSON.stringify(payload), dedupeKey ?? null, String(delayMs)],
  );
}

type JobRow = { id: string; kind: JobKind; merchant_id: string | null; payload: Record<string, unknown>; attempts: number };

async function claim(): Promise<JobRow | null> {
  const res = await query<JobRow>(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = now()
     WHERE id = (SELECT id FROM jobs WHERE status = 'pending' AND run_after <= now()
                 ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING id, kind, merchant_id, payload, attempts`,
  );
  return res.rows[0] ?? null;
}

export async function runJob(job: JobRow): Promise<void> {
  switch (job.kind) {
    case 'full_sync':
      if (job.merchant_id) await fullSync(new CloverReader(job.merchant_id));
      return;
    case 'object_sync':
      if (job.merchant_id) {
        await syncEvent(new CloverReader(job.merchant_id), job.payload as unknown as CloverEvent);
        await query('UPDATE webhook_events SET processed_at = now() WHERE merchant_id = $1 AND object_id = $2 AND processed_at IS NULL', [
          job.merchant_id,
          String(job.payload.objectId ?? ''),
        ]);
      }
      return;
    case 'retention_purge':
      await retentionPurge();
      return;
  }
}

export async function workOnce(): Promise<boolean> {
  const job = await claim();
  if (!job) return false;
  try {
    await runJob(job);
    await query(`UPDATE jobs SET status = 'done', last_error = NULL, updated_at = now() WHERE id = $1`, [job.id]);
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 300) : 'erreur';
    const final = err instanceof MerchantNeedsReconnect || job.attempts >= 5;
    await query(
      `UPDATE jobs SET status = $2, last_error = $3, run_after = now() + ($4 || ' seconds')::interval, updated_at = now() WHERE id = $1`,
      [job.id, final ? 'failed' : 'pending', msg, String(30 * 2 ** job.attempts)],
    );
  }
  return true;
}

/** Planification : resynchronisation complète toutes les 6 h, purge quotidienne. */
export async function schedule(): Promise<void> {
  const due = await query<{ merchant_id: string }>(
    `SELECT merchant_id FROM merchants WHERE status = 'connected'
       AND (last_sync_at IS NULL OR last_sync_at < now() - interval '6 hours')`,
  );
  for (const r of due.rows) await enqueue('full_sync', r.merchant_id, {}, `full_sync:${r.merchant_id}`);
  await enqueue('retention_purge', null, {}, `retention_purge:${new Date().toISOString().slice(0, 10)}`);
  // Travaux bloqués en « running » (conteneur redémarré) : remis en file après 15 min.
  await query(`UPDATE jobs SET status = 'pending', updated_at = now() WHERE status = 'running' AND updated_at < now() - interval '15 minutes'`);
  await requeueStaleMail();
}

const g = globalThis as unknown as { __takatakWorker?: boolean };

export function workerRunning(): boolean {
  return Boolean(g.__takatakWorker);
}

export function startWorker(): void {
  if (g.__takatakWorker || !dbConfigured() || process.env.WORKER_ENABLED === 'false') return;
  g.__takatakWorker = true;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      for (let i = 0; i < 20 && (await workOnce()); i++);
      await drainMail(10);
    } catch (err) {
      console.error('[worker]', err instanceof Error ? err.message : err);
    } finally {
      busy = false;
    }
  };
  setInterval(tick, 2_000).unref();
  const plan = () => schedule().catch((err) => console.error('[worker] planification :', err instanceof Error ? err.message : err));
  setTimeout(plan, 10_000).unref();
  setInterval(plan, 15 * 60_000).unref();
  console.log('[worker] démarré');
}
