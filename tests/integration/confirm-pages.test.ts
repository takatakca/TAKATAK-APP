// Pages ouvertes par les liens de courriel : le GET montre un bouton et n'écrit rien.
// Rendu serveur des pages sur PostgreSQL réel ; ignoré sans DATABASE_URL.
import { execFileSync } from 'node:child_process';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomToken, sha256 } from '@/lib/crypto';
import { closePool, query } from '@/lib/db';

vi.mock('@/lib/lang', () => ({ getLang: async () => 'fr' }));

type Page = (props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) => Promise<ReactElement>;
const render = async (page: Page, token?: string | string[]) => renderToStaticMarkup(await page({ searchParams: Promise.resolve({ token }) }));

const SUBSCRIBER = 'page-subscriber@example.test';
const RIGHTS = 'page-rights@example.test';

async function cleanup() {
  await query('DELETE FROM subscribers WHERE email = $1', [SUBSCRIBER]);
  await query('DELETE FROM privacy_verifications WHERE email = $1', [RIGHTS]);
}

async function seedSubscriber(token: string, age = '0 days') {
  await query('DELETE FROM subscribers WHERE email = $1', [SUBSCRIBER]);
  await query(
    `INSERT INTO subscribers (email, lang, marketing_consent, consent_version, consent_at, confirm_token_hash)
     VALUES ($1, 'fr', true, 'test', now() - $2::interval, $3)`,
    [SUBSCRIBER, age, sha256(token)],
  );
}

async function seedRights(token: string, kind: string, ttl = '1 hour') {
  await query(
    `INSERT INTO privacy_verifications (request_id, tenant_id, subject_id, email, kind, token_hash, expires_at)
     VALUES (gen_random_uuid(), 'takatak', 'sujet-page', $1, $2, $3, now() + $4::interval)`,
    [RIGHTS, kind, sha256(token), ttl],
  );
}

describe.skipIf(!process.env.DATABASE_URL)('pages des liens de courriel (GET sans effet)', () => {
  beforeAll(async () => {
    execFileSync(process.execPath, ['scripts/migrate.mjs'], { env: process.env, stdio: 'pipe' });
    await cleanup();
  });
  afterAll(async () => {
    await cleanup();
    await closePool();
  });

  it('inscription : un bouton qui fait un POST, rien n’est confirmé à l’affichage', async () => {
    const { default: page } = await import('@/app/subscribe/confirm/page');
    const token = randomToken(32);
    await seedSubscriber(token);
    const html = await render(page, token);
    expect(html).toContain('<form action="/api/subscribe/confirm" method="post">');
    expect(html).toContain(`<input type="hidden" name="token" value="${token}"/>`);
    expect(html).toContain('Confirmer mon inscription');
    const row = (await query('SELECT confirmed_at, confirm_token_hash FROM subscribers WHERE email = $1', [SUBSCRIBER])).rows[0];
    expect(row).toEqual({ confirmed_at: null, confirm_token_hash: sha256(token) });
  });

  it('inscription : lien absent, inconnu, répété ou expiré → aucun bouton', async () => {
    const { default: page } = await import('@/app/subscribe/confirm/page');
    const token = randomToken(32);
    await seedSubscriber(token, '8 days');
    for (const bad of [undefined, 'court', randomToken(32), [token, token], token]) {
      const html = await render(page, bad);
      expect(html).not.toContain('<form');
      expect(html).toContain('Ce lien de confirmation est invalide ou expiré.');
    }
  });

  it('Loi 25 : le type de demande est annoncé ; retrait et suppression préviennent de l’effet immédiat', async () => {
    const { default: page } = await import('@/app/privacy/verify/page');
    for (const [kind, label, immediate] of [
      ['access', 'Accès à mes renseignements', false],
      ['deletion', 'Suppression', true],
    ] as const) {
      const token = randomToken(32);
      await seedRights(token, kind);
      const html = await render(page, token);
      expect(html).toContain('<form action="/api/privacy/verify" method="post">');
      expect(html).toContain(label);
      expect(html.includes('retirée dès la confirmation')).toBe(immediate);
      expect((await query('SELECT verified_at FROM privacy_verifications WHERE token_hash = $1', [sha256(token)])).rows[0].verified_at).toBeNull();
    }
  });

  it('Loi 25 : lien inconnu ou expiré → aucun bouton', async () => {
    const { default: page } = await import('@/app/privacy/verify/page');
    const expired = randomToken(32);
    await seedRights(expired, 'access', '-1 minute');
    for (const bad of [undefined, randomToken(32), expired]) {
      const html = await render(page, bad);
      expect(html).not.toContain('<form');
      expect(html).toContain('Ce lien de vérification est invalide ou expiré.');
    }
  });
});
