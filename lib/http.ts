// Aides HTTP : contrôle d'origine (anti-CSRF), limitation de débit, IP hachée.
import type { NextRequest } from 'next/server';
import { keyedHash } from '@/lib/crypto';
import { query, tx } from '@/lib/db';

export function appBase(req?: NextRequest): string {
  const configured = (process.env.APP_BASE_URL ?? '').replace(/\/+$/, '');
  if (configured) return configured;
  return req ? req.nextUrl.origin : '';
}

/** Rejette les POST venant d'une autre origine (formulaires et fetch). */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  const allowed = new Set([req.nextUrl.origin, appBase(req)].filter(Boolean));
  if (origin) return allowed.has(origin);
  const referer = req.headers.get('referer');
  if (!referer) return false;
  try {
    return allowed.has(new URL(referer).origin);
  } catch {
    return false;
  }
}

/**
 * Clé de limitation de débit (IP hachée). Le mandataire inverse ajoute l'adresse qu'il voit à la FIN
 * de X-Forwarded-For : les entrées précédentes viennent du client et sont falsifiables.
 */
export function clientKey(req: NextRequest): string {
  const ip = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || req.headers.get('x-real-ip') || 'inconnu';
  return keyedHash(`ip:${ip}`);
}

/** true si la limite est dépassée. Verrou par (seau, clé) : des requêtes simultanées ne passent pas toutes. */
export async function rateLimited(bucket: string, key: string, max: number, windowMinutes: number): Promise<boolean> {
  return tx(async (client) => {
    await query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [bucket, key], client);
    const res = await query<{ n: string }>(
      `SELECT count(*) AS n FROM rate_events WHERE bucket = $1 AND key_hash = $2 AND created_at > now() - ($3 || ' minutes')::interval`,
      [bucket, key, String(windowMinutes)],
      client,
    );
    if (Number(res.rows[0]?.n ?? 0) >= max) return true;
    await query('INSERT INTO rate_events (bucket, key_hash) VALUES ($1, $2)', [bucket, key], client);
    return false;
  });
}

export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/.test(v);
}

export function cleanText(v: unknown, max = 120): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return t || null;
}
