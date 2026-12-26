// Parcours réel dans le navigateur : ouvrir le lien d'un courriel ne change rien, seul le bouton
// agit. Utilise la même base PostgreSQL (migrée) que le serveur ; ignoré sans DATABASE_URL.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import pg from 'pg';

test.skip(!process.env.DATABASE_URL, 'PostgreSQL requis (DATABASE_URL)');
test.use({ baseURL: 'http://127.0.0.1:3000', locale: 'fr-CA', viewport: { width: 390, height: 844 } });

const hash = (value) => createHash('sha256').update(value).digest('hex');
const email = `navigateur-${randomUUID()}@example.test`;
let db;

test.beforeAll(async () => {
  db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
});
test.afterAll(async () => {
  if (!db) return;
  await db.query('DELETE FROM subscribers WHERE email = $1', [email]);
  await db.query('DELETE FROM privacy_verifications WHERE email = $1', [email]);
  await db.end();
});

test('inscription : le lien affiche un bouton, le bouton confirme', async ({ page }) => {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO subscribers (email, lang, marketing_consent, consent_version, consent_at, confirm_token_hash)
     VALUES ($1, 'fr', true, 'e2e', now(), $2)`,
    [email, hash(token)],
  );
  const confirmedAt = async () => (await db.query('SELECT confirmed_at FROM subscribers WHERE email = $1', [email])).rows[0].confirmed_at;

  await page.goto(`/api/subscribe/confirm?token=${token}`);
  await expect(page).toHaveURL(`/subscribe/confirm?token=${token}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confirmer votre inscription');
  expect(await confirmedAt()).toBeNull();

  await page.getByRole('button', { name: 'Confirmer mon inscription' }).click();
  await expect(page).toHaveURL('/?subscribed=1');
  await expect(page.getByText('Merci : votre inscription est confirmée.')).toBeVisible();
  expect(await confirmedAt()).not.toBeNull();

  // Le même lien ne propose plus de bouton.
  await page.goto(`/api/subscribe/confirm?token=${token}`);
  await expect(page.getByText('Ce lien de confirmation est invalide ou expiré.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmer mon inscription' })).toHaveCount(0);
});

test('Loi 25 : le lien affiche la demande, le bouton l’enregistre', async ({ page }) => {
  const token = randomBytes(32).toString('base64url');
  const requestId = randomUUID();
  await db.query(
    `INSERT INTO privacy_verifications (request_id, tenant_id, subject_id, email, kind, token_hash, expires_at)
     VALUES ($1, 'takatak', $2, $3, 'access', $4, now() + interval '1 hour')`,
    [requestId, `e2e-${requestId}`, email, hash(token)],
  );
  const verifiedAt = async () => (await db.query('SELECT verified_at FROM privacy_verifications WHERE request_id = $1', [requestId])).rows[0].verified_at;

  await page.goto(`/api/privacy/verify?token=${token}`);
  await expect(page).toHaveURL(`/privacy/verify?token=${token}`);
  await expect(page.getByText('Type de demande : Accès à mes renseignements')).toBeVisible();
  expect(await verifiedAt()).toBeNull();

  await page.getByRole('button', { name: 'Confirmer ma demande' }).click();
  await expect(page).toHaveURL('/privacy?verified=1');
  await expect(page.getByText('Votre demande est vérifiée')).toBeVisible();
  expect(await verifiedAt()).not.toBeNull();
});
