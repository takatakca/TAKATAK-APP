// Courriels : SMTP seulement (aucun fournisseur d'API), via une file PostgreSQL
// durable (mail_outbox, migration 003). Rien n'est envoyé dans la requête HTTP :
// le travailleur (lib/jobs.ts) vide la file avec reprise exponentielle.
import nodemailer from 'nodemailer';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import type pg from 'pg';
import { query } from '@/lib/db';

export type Mail = { to: string; subject: string; text: string };
export type MailSender = (mail: Mail & { from: string }) => Promise<void>;

const MAX_ATTEMPTS = 8;

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function privacyContactEmail(): string {
  return process.env.PRIVACY_CONTACT_EMAIL || 'takatak.ca@gmail.com';
}

let cachedSender: MailSender | null = null;

function smtpSender(): MailSender {
  if (cachedSender) return cachedSender;
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && process.env.SMTP_REQUIRE_TLS !== 'false',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined,
  });
  cachedSender = async (m) => {
    await transport.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text });
  };
  return cachedSender;
}

/** Met un courriel en file (chiffré), dans la transaction de l'appelant si fournie. */
export async function queueMail(kind: string, mail: Mail, client?: Pick<pg.PoolClient, 'query'>): Promise<void> {
  const payload = encryptSecret(JSON.stringify(mail));
  await query('INSERT INTO mail_outbox (kind, payload_enc) VALUES ($1, $2)', [kind, payload], client);
}

type OutboxRow = { id: string; payload_enc: string; attempts: number };

/** Envois restés « sending » (conteneur arrêté en plein envoi) : remis en file après 15 min. */
export async function requeueStaleMail(): Promise<void> {
  await query(
    `UPDATE mail_outbox SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'pending' END, updated_at = now()
     WHERE status = 'sending' AND updated_at < now() - interval '15 minutes'`,
    [MAX_ATTEMPTS],
  );
}

/** Envoie jusqu'à `limit` courriels dus. Retourne le nombre traité. */
export async function drainMail(limit = 10, sender?: MailSender): Promise<number> {
  if (!smtpConfigured() && !sender) return 0;
  const send = sender ?? smtpSender();
  const from = process.env.SMTP_FROM || 'TAKATAK <no-reply@takatak.ca>';
  const claimed = await query<OutboxRow>(
    `UPDATE mail_outbox SET status = 'sending', attempts = attempts + 1, updated_at = now()
     WHERE id IN (SELECT id FROM mail_outbox WHERE status = 'pending' AND next_attempt_at <= now()
                  ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT $1)
     RETURNING id, payload_enc, attempts`,
    [limit],
  );
  for (const row of claimed.rows) {
    try {
      const mail = JSON.parse(decryptSecret(row.payload_enc)) as Mail;
      await send({ ...mail, from });
      await query(`UPDATE mail_outbox SET status = 'sent', sent_at = now(), last_error = NULL, updated_at = now() WHERE id = $1`, [row.id]);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : 'erreur';
      const final = row.attempts >= MAX_ATTEMPTS;
      await query(
        `UPDATE mail_outbox SET status = $2, last_error = $3,
           next_attempt_at = now() + ($4 || ' seconds')::interval, updated_at = now() WHERE id = $1`,
        [row.id, final ? 'failed' : 'pending', msg, String(Math.min(60 * 2 ** row.attempts, 6 * 3600))],
      );
    }
  }
  return claimed.rows.length;
}
