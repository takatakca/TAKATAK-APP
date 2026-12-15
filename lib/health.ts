// Disponibilité : 200 seulement si tout ce qu'exige le service réel est en place.
// Aucune valeur secrète n'est exposée, seulement des booléens.
import { cloverConfigured } from '@/lib/clover/config';
import { encryptionConfigured } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';
import { workerRunning } from '@/lib/jobs';
import { smtpConfigured } from '@/lib/mail';
import { EXPECTED_MIGRATIONS } from '@/lib/release';

export type Readiness = { ready: boolean; checks: Record<string, boolean> };

export async function readiness(): Promise<Readiness> {
  const checks: Record<string, boolean> = {
    database: false,
    migrations: false,
    encryption_key: encryptionConfigured(),
    session_secret: (process.env.SESSION_SECRET ?? '').length >= 32,
    clover: cloverConfigured(),
    webhook_auth: Boolean(process.env.CLOVER_WEBHOOK_AUTH),
    smtp: smtpConfigured(),
    admin: Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD_HASH?.startsWith('scrypt$')),
    worker: workerRunning(),
  };
  if (dbConfigured()) {
    try {
      const res = await query<{ version: string }>('SELECT version FROM schema_migrations');
      checks.database = true;
      const applied = new Set(res.rows.map((r) => r.version));
      checks.migrations = EXPECTED_MIGRATIONS.every((m) => applied.has(m));
    } catch {
      /* base injoignable ou non migrée */
    }
  }
  return { ready: Object.values(checks).every(Boolean), checks };
}
