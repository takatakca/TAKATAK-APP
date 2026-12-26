// Sessions serveur (PostgreSQL) — témoin essentiel HttpOnly, empreinte seule en base.
// Marchand : ouverte par OAuth Clover (Clover authentifie la personne et le marchand).
// Admin agence : accès de secours par ADMIN_EMAIL + ADMIN_PASSWORD_HASH, en attendant
// le contrat d'authentification maître (docs/TAKATAK_AUTH_CONTRACT_PROPOSAL.md).
import { cookies } from 'next/headers';
import { query } from '@/lib/db';
import { randomToken, sha256 } from '@/lib/crypto';

export const SESSION_COOKIE = 'takatak_session';
/** Témoin lisible par le navigateur (non sensible) : l'inscription ne s'affiche jamais à un membre. */
export const MEMBER_COOKIE = 'takatak_member';
const IDLE_MS = 2 * 60 * 60 * 1000;
const ABSOLUTE_MS = 12 * 60 * 60 * 1000;

export type Session = { hash: string; role: 'merchant' | 'admin'; adminEmail: string | null; merchantIds: string[] };

const secure = () => (process.env.APP_BASE_URL ?? '').startsWith('https://');

export async function createSession(role: 'merchant' | 'admin', opts: { merchantId?: string; adminEmail?: string } = {}): Promise<string> {
  const token = randomToken(32);
  const hash = sha256(token);
  await query(`INSERT INTO sessions (id_hash, role, admin_email, expires_at) VALUES ($1, $2, $3, now() + interval '12 hours')`, [
    hash,
    role,
    opts.adminEmail ?? null,
  ]);
  if (opts.merchantId) await query('INSERT INTO session_merchants (session_hash, merchant_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [hash, opts.merchantId]);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: ABSOLUTE_MS / 1000 });
  jar.set(MEMBER_COOKIE, '1', { httpOnly: false, secure: secure(), sameSite: 'lax', path: '/', maxAge: 365 * 86400 });
  return hash;
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 128) return null;
  const hash = sha256(token);
  const res = await query<{ role: 'merchant' | 'admin'; admin_email: string | null; last_seen_at: Date; expires_at: Date }>(
    'SELECT role, admin_email, last_seen_at, expires_at FROM sessions WHERE id_hash = $1',
    [hash],
  );
  const row = res.rows[0];
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at.getTime() < now || now - row.last_seen_at.getTime() > IDLE_MS) {
    await query('DELETE FROM sessions WHERE id_hash = $1', [hash]);
    return null;
  }
  await query('UPDATE sessions SET last_seen_at = now() WHERE id_hash = $1', [hash]);
  const merchants = await query<{ merchant_id: string }>(
    `SELECT sm.merchant_id FROM session_merchants sm JOIN merchants m USING (merchant_id)
     WHERE sm.session_hash = $1 AND m.status = 'connected' ORDER BY sm.added_at`,
    [hash],
  );
  return { hash, role: row.role, adminEmail: row.admin_email, merchantIds: merchants.rows.map((r) => r.merchant_id) };
}

export async function addMerchantToSession(hash: string, merchantId: string): Promise<void> {
  await query('INSERT INTO session_merchants (session_hash, merchant_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [hash, merchantId]);
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await query('DELETE FROM sessions WHERE id_hash = $1', [sha256(token)]);
  jar.delete(SESSION_COOKIE);
}

/** L'accès à un marchand : la session l'a authentifié via Clover, ou c'est un admin agence. */
export function canAccessMerchant(s: Session | null, merchantId: string): boolean {
  if (!s) return false;
  return s.role === 'admin' || s.merchantIds.includes(merchantId);
}
