// Valeurs FACTICES réservées aux tests (jamais utilisées en production).
// La base vient de DATABASE_URL (CI : service postgres:16 ; local : base de test).
const defaults: Record<string, string> = {
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  SESSION_SECRET: 'ci-only-session-secret-not-used-in-production-000',
  APP_BASE_URL: 'https://takatak-app.test.invalid',
  CLOVER_CLIENT_SECRET: 'ci-only-not-a-real-secret',
  CLOVER_WEBHOOK_AUTH: 'ci-only-webhook-auth',
  WORKER_ENABLED: 'false',
};
for (const [k, v] of Object.entries(defaults)) if (!process.env[k]) process.env[k] = v;
