// Identité de la version servie (preuve de production) : SOURCE_COMMIT est fourni
// par Coolify (« Include Source Commit in Build ») ou passé en argument de build Docker.
export function releaseId(): string {
  const v = process.env.SOURCE_COMMIT || process.env.TAKATAK_RELEASE || '';
  return /^[A-Za-z0-9._-]{1,64}$/.test(v) ? v : 'unknown';
}

/** Migrations que cette version exige (vérifié contre db/migrations par les tests). */
export const EXPECTED_MIGRATIONS = ['001_privacy_requests.sql', '002_clover_core.sql', '003_mail_outbox.sql'] as const;
