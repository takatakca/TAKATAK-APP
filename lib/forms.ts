// Lecture d'un corps JSON ou formulaire en dictionnaire de chaînes (taille bornée).
import type { NextRequest } from 'next/server';

/** Lit le corps en bornant la mémoire : la lecture s'arrête dès la limite (octets) dépassée. null = trop gros. */
export async function readText(req: Request, maxBytes: number): Promise<string | null> {
  if (Number(req.headers.get('content-length')) > maxBytes) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readBody(req: NextRequest, max = 20_000): Promise<Record<string, string> | null> {
  const type = req.headers.get('content-type') ?? '';
  const raw = await readText(req, max);
  if (raw === null) return null;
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
