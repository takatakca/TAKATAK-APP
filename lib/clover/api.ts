// Client REST Clover v3 en LECTURE SEULE (GET uniquement) : pagination
// limit/offset, reprise sur 429/5xx (Retry-After), rafraîchissement sur 401.
import { cloverConfig } from './config';
import type { FetchLike } from './oauth';
import { getAccessToken } from './tokens';

export class CloverApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type TokenProvider = (opts?: { force?: boolean }) => Promise<string>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_RETRY_WAIT_MS = 60_000;

/** Attente avant un nouvel essai : Retry-After sinon recul exponentiel, jamais plus d'une minute. */
export function retryDelayMs(retryAfter: string | null, attempt: number): number {
  const seconds = Number(retryAfter);
  const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 500 * 2 ** attempt;
  return Math.min(wait, MAX_RETRY_WAIT_MS);
}

export function buildUrl(path: string, params: Record<string, string | number | string[] | undefined> = {}): string {
  const url = new URL(`${cloverConfig.apiBase}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) url.searchParams.append(k, String(one));
  }
  return url.toString();
}

export class CloverReader {
  constructor(
    readonly merchantId: string,
    private readonly token: TokenProvider = (o) => getAccessToken(merchantId, o),
    private readonly fetchImpl: FetchLike = fetch,
    private readonly maxRetries = 4,
  ) {}

  async get<T = unknown>(path: string, params: Record<string, string | number | string[] | undefined> = {}): Promise<T> {
    const url = buildUrl(path, params);
    let forced = false;
    for (let attempt = 0; ; attempt++) {
      const access = await this.token({ force: forced });
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${access}`, accept: 'application/json' },
        cache: 'no-store',
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 401 && !forced) {
        forced = true;
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
        await sleep(retryDelayMs(res.headers.get('retry-after'), attempt));
        continue;
      }
      throw new CloverApiError(`Clover GET ${path} → HTTP ${res.status}`, res.status);
    }
  }

  /** Parcourt toutes les pages d'une liste Clover ({ elements: [...] }). */
  async listAll<T = Record<string, unknown>>(
    path: string,
    params: Record<string, string | number | string[] | undefined> = {},
    pageSize = 1000,
    maxPages = 200,
  ): Promise<T[]> {
    const out: T[] = [];
    for (let page = 0; page < maxPages; page++) {
      const body = await this.get<{ elements?: T[] }>(path, { ...params, limit: pageSize, offset: page * pageSize });
      const elements = body.elements ?? [];
      out.push(...elements);
      if (elements.length < pageSize) break;
    }
    return out;
  }
}
