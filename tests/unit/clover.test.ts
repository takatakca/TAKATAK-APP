import { beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';

beforeAll(() => {
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.APP_BASE_URL = 'https://takatak-app.example.ca';
  process.env.CLOVER_CLIENT_SECRET = 'secret-de-test-unitaire';
});

describe('chiffrement des jetons', () => {
  it('chiffre puis déchiffre, sans laisser le clair', async () => {
    const { encryptSecret, decryptSecret } = await import('@/lib/crypto');
    const enc = encryptSecret('jeton-clover-123');
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain('jeton-clover-123');
    expect(decryptSecret(enc)).toBe('jeton-clover-123');
  });
  it('refuse un chiffré altéré', async () => {
    const { encryptSecret, decryptSecret } = await import('@/lib/crypto');
    const enc = encryptSecret('abc');
    const tampered = enc.slice(0, -2) + (enc.endsWith('A') ? 'BB' : 'AA');
    expect(() => decryptSecret(tampered)).toThrow();
  });
  it('vérifie un mot de passe scrypt', async () => {
    const { verifyPassword } = await import('@/lib/crypto');
    const { scryptSync } = await import('node:crypto');
    const salt = randomBytes(16);
    const hash = scryptSync('mot-de-passe-long', salt, 32, { N: 16384, r: 8, p: 1 });
    const stored = `scrypt$16384$8$1$${salt.toString('base64url')}$${hash.toString('base64url')}`;
    expect(verifyPassword('mot-de-passe-long', stored)).toBe(true);
    expect(verifyPassword('mauvais', stored)).toBe(false);
  });
});

describe('configuration Clover LIVE', () => {
  it('accepte la production et refuse le sandbox', async () => {
    const mod = await import('@/lib/clover/config');
    expect(mod.cloverConfigError()).toBeNull();
    const saved = mod.cloverConfig.apiBase;
    mod.cloverConfig.apiBase = 'https://sandbox.dev.clover.com';
    expect(mod.cloverConfigError()).toMatch(/non LIVE/);
    mod.cloverConfig.apiBase = saved;
  });
});

describe('OAuth v2', () => {
  it('construit l’URL d’autorisation avec état et sans secret', async () => {
    const { buildAuthorizeUrl } = await import('@/lib/clover/oauth');
    const url = buildAuthorizeUrl('etat-123');
    expect(url.origin).toBe('https://www.clover.com');
    expect(url.pathname).toBe('/oauth/v2/authorize');
    expect(url.searchParams.get('state')).toBe('etat-123');
    expect(url.searchParams.get('redirect_uri')).toBe('https://takatak-app.example.ca/api/clover/connect/callback');
    expect(url.toString()).not.toContain('secret');
  });
  it('échange le code par POST JSON et lit les expirations (secondes)', async () => {
    const { exchangeCode } = await import('@/lib/clover/oauth');
    let seen: { url: string; body: Record<string, string> } | null = null;
    const fake = async (url: string, init?: RequestInit) => {
      seen = { url, body: JSON.parse(String(init?.body)) };
      return new Response(
        JSON.stringify({ access_token: 'a1', access_token_expiration: 1_900_000_000, refresh_token: 'r1', refresh_token_expiration: 1_910_000_000 }),
        { status: 200 },
      );
    };
    const t = await exchangeCode('code-xyz', undefined, fake);
    expect(seen!.url).toBe('https://api.clover.com/oauth/v2/token');
    expect(seen!.body).toMatchObject({ code: 'code-xyz', client_secret: 'secret-de-test-unitaire' });
    expect(t.accessToken).toBe('a1');
    expect(t.accessTokenExpiresAt.getTime()).toBe(1_900_000_000_000);
    expect(t.refreshToken).toBe('r1');
  });
  it('remonte le statut HTTP d’un refus', async () => {
    const { refreshTokens, CloverOAuthError } = await import('@/lib/clover/oauth');
    const fake = async () => new Response('{}', { status: 401 });
    await expect(refreshTokens('r', fake)).rejects.toBeInstanceOf(CloverOAuthError);
  });
});

describe('webhooks', () => {
  it('reconnaît le code de vérification', async () => {
    const { parseWebhook } = await import('@/lib/clover/webhook');
    expect(parseWebhook({ verificationCode: 'abc-123' })).toEqual({ kind: 'verification', code: 'abc-123' });
  });
  it('lit les événements et ignore les objets mal formés', async () => {
    const { parseWebhook } = await import('@/lib/clover/webhook');
    const p = parseWebhook({
      appId: 'F4TMP23FM7K5M',
      merchants: {
        MERCH1: [
          { objectId: 'O:ABC123', type: 'UPDATE', ts: 1700000000000 },
          { objectId: 'bad id with spaces', type: 'UPDATE', ts: 1 },
          { type: 'CREATE' },
        ],
        'not valid!': [{ objectId: 'P:XYZ', type: 'CREATE', ts: 2 }],
      },
    });
    expect(p.kind).toBe('events');
    if (p.kind !== 'events') return;
    expect(p.events).toEqual([{ merchantId: 'MERCH1', objectId: 'O:ABC123', type: 'UPDATE', ts: 1700000000000, prefix: 'O', id: 'ABC123' }]);
  });
  it('compare l’en-tête X-Clover-Auth en temps constant', async () => {
    const { webhookAuthorized } = await import('@/lib/clover/webhook');
    expect(webhookAuthorized('cle', 'cle')).toBe(true);
    expect(webhookAuthorized('cle2', 'cle')).toBe(false);
    expect(webhookAuthorized(null, 'cle')).toBe(false);
    expect(webhookAuthorized('cle', '')).toBe(false);
  });
});

describe('lecteur REST Clover', () => {
  it('pagine jusqu’à la dernière page et n’utilise que GET', async () => {
    const { CloverReader } = await import('@/lib/clover/api');
    const methods: string[] = [];
    const offsets: number[] = [];
    const fake = async (url: string, init?: RequestInit) => {
      methods.push(String(init?.method));
      const u = new URL(url);
      const offset = Number(u.searchParams.get('offset'));
      offsets.push(offset);
      const n = offset === 0 ? 2 : 1;
      return new Response(JSON.stringify({ elements: Array.from({ length: n }, (_, i) => ({ id: `I${offset + i}` })) }), { status: 200 });
    };
    const reader = new CloverReader('M1', async () => 'jeton', fake, 0);
    const all = await reader.listAll('/v3/merchants/M1/items', {}, 2);
    expect(all.map((x) => (x as { id: string }).id)).toEqual(['I0', 'I1', 'I2']);
    expect(offsets).toEqual([0, 2]);
    expect(new Set(methods)).toEqual(new Set(['GET']));
  });
  it('force un rafraîchissement sur 401 puis réessaie', async () => {
    const { CloverReader } = await import('@/lib/clover/api');
    const forced: boolean[] = [];
    let calls = 0;
    const fake = async () => (++calls === 1 ? new Response('', { status: 401 }) : new Response('{"ok":1}', { status: 200 }));
    const reader = new CloverReader('M1', async (o) => {
      forced.push(Boolean(o?.force));
      return 'jeton';
    }, fake, 0);
    expect(await reader.get('/v3/merchants/M1')).toEqual({ ok: 1 });
    expect(forced).toEqual([false, true]);
  });
});

describe('conversion des objets Clover (données minimisées)', () => {
  it('ne garde que les champs utiles', async () => {
    const { mapOrder, mapPayment, mapItem } = await import('@/lib/clover/sync');
    const o = mapOrder({ id: 'O1', total: 1250, state: 'locked', paymentState: 'PAID', createdTime: 1700000000000, customers: [{ email: 'x@y.z' }] });
    expect(o).toMatchObject({ order_id: 'O1', total_cents: 1250, payment_state: 'PAID' });
    expect(JSON.stringify(o)).not.toContain('x@y.z');
    const pay = mapPayment({ id: 'P1', amount: 1000, tipAmount: 150, result: 'SUCCESS', order: { id: 'O1' }, cardTransaction: { last4: '4242' }, createdTime: 1 });
    expect(pay).toMatchObject({ payment_id: 'P1', order_id: 'O1', amount_cents: 1000, tip_cents: 150 });
    expect(JSON.stringify(pay)).not.toContain('4242');
    expect(mapItem({ id: 'I1', name: 'Café', price: 325, itemStock: { quantity: 0 } })).toMatchObject({ track_stock: true, stock_quantity: 0 });
  });
});
