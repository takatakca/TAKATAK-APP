// Liens de courriel à usage unique (inscription, droits Loi 25). Le GET d'un lien ne modifie
// rien : il affiche une page avec un bouton ; seul le POST de ce bouton agit. Les antivirus et
// messageries qui pré-chargent les liens ne peuvent donc pas confirmer à la place de la personne.
import { sha256 } from '@/lib/crypto';
import { dbConfigured, query } from '@/lib/db';

/** « Lien encore utilisable » ($1 = empreinte du jeton) : l'affichage et l'action partagent la condition. */
export const SUBSCRIPTION_OPEN = `confirm_token_hash = $1 AND consent_at > now() - interval '7 days' AND withdrawn_at IS NULL`;
export const VERIFICATION_OPEN = `token_hash = $1 AND verified_at IS NULL AND expires_at > now()`;

export type RightsKind = 'access' | 'rectification' | 'deletion' | 'withdrawal' | 'portability';

/** Clé du dictionnaire (lib/i18n.ts) pour chaque type de demande. */
export const RIGHTS_KIND_LABEL = {
  access: 'kindAccess',
  rectification: 'kindRectification',
  deletion: 'kindDeletion',
  withdrawal: 'kindWithdrawal',
  portability: 'kindPortability',
} as const satisfies Record<RightsKind, string>;

export function isLinkToken(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 20 && v.length <= 100;
}

/** Lecture seule : l'inscription attend-elle encore sa confirmation ? */
export async function subscriptionOpen(token: unknown): Promise<boolean> {
  if (!dbConfigured() || !isLinkToken(token)) return false;
  const res = await query(`SELECT 1 FROM subscribers WHERE ${SUBSCRIPTION_OPEN}`, [sha256(token)]);
  return Boolean(res.rowCount);
}

/** Lecture seule : type de la demande Loi 25 en attente de ce lien (null : lien invalide, expiré ou utilisé). */
export async function openRightsRequest(token: unknown): Promise<RightsKind | null> {
  if (!dbConfigured() || !isLinkToken(token)) return null;
  const res = await query<{ kind: RightsKind }>(`SELECT kind FROM privacy_verifications WHERE ${VERIFICATION_OPEN}`, [sha256(token)]);
  return res.rows[0]?.kind ?? null;
}
