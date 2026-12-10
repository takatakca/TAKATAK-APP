// Accès PostgreSQL (Coolify). Un seul pool par processus. MongoDB interdit.
import pg from 'pg';

type Queryable = Pick<pg.PoolClient, 'query'>;

const g = globalThis as unknown as { __takatakPool?: pg.Pool };

export function dbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function pool(): pg.Pool {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL manquant');
  if (!g.__takatakPool) {
    const ssl =
      process.env.DATABASE_SSL === 'require'
        ? { rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true' }
        : undefined;
    g.__takatakPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
    });
    g.__takatakPool.on('error', (err) => console.error('[db] erreur de pool :', err.message));
  }
  return g.__takatakPool;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: Queryable,
): Promise<pg.QueryResult<T>> {
  return (client ?? pool()).query<T>(text, params);
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function dbHealthy(): Promise<boolean> {
  if (!dbConfigured()) return false;
  try {
    await query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

/** Utilisé par les tests d'intégration pour repartir d'un pool neuf. */
export async function closePool(): Promise<void> {
  if (g.__takatakPool) {
    await g.__takatakPool.end();
    g.__takatakPool = undefined;
  }
}
