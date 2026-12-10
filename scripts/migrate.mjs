// Applique les migrations SQL de db/migrations dans l'ordre (PostgreSQL seulement).
// Sans DATABASE_URL : rien à faire, sortie 0 (CI navigateur, build).
// Verrou consultatif : deux conteneurs qui démarrent ensemble ne migrent pas en double.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.log('[migrate] DATABASE_URL absent — migrations ignorées.');
  process.exit(0);
}
const ssl = process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true' } : undefined;
const client = new pg.Client({ connectionString: url, ssl });
const dir = path.join(process.cwd(), 'db', 'migrations');

try {
  await client.connect();
  await client.query('SELECT pg_advisory_lock(7231977)');
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
  const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), 'utf8');
    console.log(`[migrate] ${file}`);
    await client.query(sql); // chaque fichier gère sa propre transaction (BEGIN/COMMIT)
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
  }
  console.log('[migrate] à jour');
} catch (err) {
  console.error('[migrate] échec :', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  try { await client.query('SELECT pg_advisory_unlock(7231977)'); } catch {}
  await client.end().catch(() => {});
}
