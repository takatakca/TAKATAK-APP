import { NextResponse, type NextRequest } from 'next/server';
import { sha256 } from '@/lib/crypto';
import { dbConfigured, tx } from '@/lib/db';
import { appBase } from '@/lib/http';
import { privacyContactEmail, queueMail } from '@/lib/mail';
import { officerNotificationMail } from '@/lib/mail-templates';

export const dynamic = 'force-dynamic';

type Verification = { id: string; request_id: string; tenant_id: string; subject_id: string; email: string; kind: string; lang: string; details: string | null };

// Clic du lien : la demande entre au registre privacy_requests (sous RLS : tenant + sujet
// posés dans la transaction), le retrait/la suppression d'inscription s'appliquent tout de
// suite, et le responsable (Pierre Lévesque) est avisé par SMTP.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? '';
  let ok = false;
  if (dbConfigured() && token.length >= 20 && token.length <= 100) {
    ok = await tx(async (c) => {
      const res = await c.query<Verification>(
        `UPDATE privacy_verifications SET verified_at = now(), completed_at = now()
         WHERE token_hash = $1 AND verified_at IS NULL AND expires_at > now()
         RETURNING id, request_id, tenant_id, subject_id, email, kind, lang, details`,
        [sha256(token)],
      );
      const v = res.rows[0];
      if (!v) return false;
      await c.query(`SELECT set_config('app.tenant_id', $1, true), set_config('app.subject_id', $2, true)`, [v.tenant_id, v.subject_id]);
      await c.query('INSERT INTO privacy_requests (id, tenant_id, subject_id, kind) VALUES ($1, $2, $3, $4)', [
        v.request_id,
        v.tenant_id,
        v.subject_id,
        v.kind,
      ]);
      if (v.kind === 'withdrawal') {
        await c.query(
          `UPDATE subscribers SET marketing_consent = false, withdrawn_at = now(), confirm_token_hash = NULL, updated_at = now() WHERE lower(email) = $1`,
          [v.email],
        );
      } else if (v.kind === 'deletion') {
        await c.query('DELETE FROM subscribers WHERE lower(email) = $1', [v.email]);
      }
      await c.query(`INSERT INTO audit_log (actor, action, target, meta) VALUES ('subject', 'privacy.request.verified', $1, $2::jsonb)`, [
        v.request_id,
        JSON.stringify({ kind: v.kind }),
      ]);
      await queueMail(
        'privacy_officer',
        { to: privacyContactEmail(), ...officerNotificationMail({ requestId: v.request_id, kind: v.kind, lang: v.lang, email: v.email, details: v.details }) },
        c,
      );
      return true;
    });
  }
  return NextResponse.redirect(`${appBase(req)}/privacy?verified=${ok ? '1' : '0'}`, 303);
}
