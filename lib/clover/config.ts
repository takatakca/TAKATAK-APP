// Configuration Clover — TAKATAK
// AUCUN secret dans ce fichier. Les valeurs réelles vivent dans les variables
// d'environnement du serveur (voir .env.example et DEPLOY.md).
//
// LIVE seulement : l'app vise la production Clover Amérique du Nord
// (www.clover.com / api.clover.com, app F4TMP23FM7K5M). Les hôtes sandbox sont
// refusés au démarrage — aucun mode test dans le code.
export const cloverConfig = {
  appId: process.env.CLOVER_APP_ID ?? 'F4TMP23FM7K5M',
  // OAuth v2 : client_id = App ID de l'app Clover.
  clientId: process.env.CLOVER_CLIENT_ID || process.env.CLOVER_APP_ID || 'F4TMP23FM7K5M',
  clientSecret: process.env.CLOVER_CLIENT_SECRET ?? '',
  webhookAuth: process.env.CLOVER_WEBHOOK_AUTH ?? '',
  apiBase: (process.env.CLOVER_API_BASE ?? 'https://api.clover.com').replace(/\/+$/, ''),
  authorizeBase: (process.env.CLOVER_AUTHORIZE_BASE ?? 'https://www.clover.com').replace(/\/+$/, ''),
  appBaseUrl: (process.env.APP_BASE_URL ?? '').replace(/\/+$/, ''),
  // PKCE : facultatif pour une app « haute confiance » (secret côté serveur).
  // Activer seulement si le flux retenu au Developer Dashboard l'exige.
  pkce: process.env.CLOVER_OAUTH_PKCE === 'true',
};

/** Témoin HttpOnly liant l'état OAuth au navigateur qui a lancé la connexion. */
export const OAUTH_NONCE_COOKIE = 'takatak_oauth';

const LIVE_API_HOSTS = new Set(['api.clover.com', 'api.eu.clover.com', 'api.la.clover.com']);
const LIVE_AUTH_HOSTS = new Set(['www.clover.com', 'www.eu.clover.com', 'www.la.clover.com']);

/** Refuse toute configuration sandbox / test : production Clover seulement. */
export function cloverConfigError(): string | null {
  try {
    const api = new URL(cloverConfig.apiBase);
    const auth = new URL(cloverConfig.authorizeBase);
    if (api.protocol !== 'https:' || !LIVE_API_HOSTS.has(api.host)) return `CLOVER_API_BASE non LIVE : ${api.host}`;
    if (auth.protocol !== 'https:' || !LIVE_AUTH_HOSTS.has(auth.host)) return `CLOVER_AUTHORIZE_BASE non LIVE : ${auth.host}`;
  } catch {
    return 'URL Clover invalide';
  }
  if (!cloverConfig.appBaseUrl.startsWith('https://')) return 'APP_BASE_URL doit être une URL https';
  return null;
}

export function cloverConfigured(): boolean {
  return Boolean(cloverConfig.clientId && cloverConfig.clientSecret) && cloverConfigError() === null;
}

export function cloverRedirectUri(): string {
  return `${cloverConfig.appBaseUrl}/api/clover/connect/callback`;
}
