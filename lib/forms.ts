// Lecture d'un corps JSON ou formulaire en dictionnaire de chaînes (taille bornée).
import type { NextRequest } from 'next/server';

export async function readBody(req: NextRequest, max = 20_000): Promise<Record<string, string> | null> {
  const type = req.headers.get('content-type') ?? '';
  const raw = await req.text();
  if (raw.length > max) return null;
  try {
    if (type.includes('application/json')) {
      const obj = JSON.parse(raw) as unknown;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) if (typeof v === 'string' || typeof v === 'boolean') out[k] = String(v);
      return out;
    }
    return Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return null;
  }
}
