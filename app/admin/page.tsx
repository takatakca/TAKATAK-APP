import { redirect } from 'next/navigation';
import { decryptSecret } from '@/lib/crypto';
import { query } from '@/lib/db';
import { readiness } from '@/lib/health';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { getMerchants, merchantAlerts } from '@/lib/metrics';
import { pageSession } from '@/lib/page-session';
import { releaseId } from '@/lib/release';
import { LogoutButton, when } from '../dashboard/ui';

export const dynamic = 'force-dynamic';

type Count = { status: string; n: string };

// Administration agence : état de production, code de vérification du webhook,
// espaces et rattachements, files de travaux et de courriels, demandes Loi 25.
export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const lang = await getLang();
  const d = t(lang);
  const s = await pageSession();
  if (s?.role !== 'admin') redirect('/admin/login');
  const sp = await searchParams;
  const [health, merchants, workspaces, verif, jobs, failedJobs, mails, privacy, subs] = await Promise.all([
    readiness(),
    getMerchants('all'),
    query<{ id: string; kind: string; name: string; parent_id: string | null }>('SELECT id, kind, name, parent_id FROM workspaces ORDER BY name'),
    query<{ code_enc: string; received_at: Date }>('SELECT code_enc, received_at FROM webhook_verifications ORDER BY id DESC LIMIT 1'),
    query<Count>('SELECT status, count(*) AS n FROM jobs GROUP BY status ORDER BY status'),
    query<{ kind: string; merchant_id: string | null; last_error: string | null; updated_at: Date }>(
      `SELECT kind, merchant_id, last_error, updated_at FROM jobs WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 5`,
    ),
    query<Count>('SELECT status, count(*) AS n FROM mail_outbox GROUP BY status ORDER BY status'),
    query<{ request_id: string; kind: string; lang: string; verified_at: Date }>(
      `SELECT request_id, kind, lang, verified_at FROM privacy_verifications WHERE verified_at IS NOT NULL ORDER BY verified_at DESC LIMIT 20`,
    ),
    query<{ confirmed: string; pending: string; withdrawn: string }>(
      `SELECT count(*) FILTER (WHERE confirmed_at IS NOT NULL AND withdrawn_at IS NULL) AS confirmed,
              count(*) FILTER (WHERE confirmed_at IS NULL AND withdrawn_at IS NULL) AS pending,
              count(*) FILTER (WHERE withdrawn_at IS NOT NULL) AS withdrawn FROM subscribers`,
    ),
  ]);
  let code: string | null = null;
  try {
    code = verif.rows[0] ? decryptSecret(verif.rows[0].code_enc) : null;
  } catch {
    code = null;
  }
  const tz = 'America/Toronto';
  const wsName = new Map(workspaces.rows.map((w) => [w.id, w.name]));
  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>{d.adminTitle}</h1>
        <div className="row">
          <a className="btn small secondary" href="/dashboard">
            {d.portfolio}
          </a>
          <LogoutButton d={d} />
        </div>
      </div>
      {sp.saved && <p className="notice">OK</p>}
      {sp.error && <p className="notice bad">Erreur / Error</p>}

      <section className="card">
        <h2>Production</h2>
        <p>
          Release : <code>{releaseId()}</code> · {health.ready ? 'ready' : 'not_ready'}
        </p>
        <ul>
          {Object.entries(health.checks).map(([k, v]) => (
            <li key={k}>
              {v ? '✅' : '❌'} {k}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <h2>Webhook Clover — code de vérification</h2>
        {code ? (
          <p>
            <code style={{ fontSize: '1.1rem' }}>{code}</code> <span className="muted">({when(verif.rows[0].received_at, lang, tz)})</span>
          </p>
        ) : (
          <p className="muted">Aucun code reçu. Enregistrer l’URL du webhook au Developer Dashboard, puis « Send Verification Code ».</p>
        )}
      </section>

      <section style={{ marginTop: 16 }}>
        <h2>Établissements Clover</h2>
        <div className="scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Établissement</th>
                <th>Statut</th>
                <th>{d.plan}</th>
                <th>{d.lastSync}</th>
                <th>{d.alerts}</th>
                <th>Espace</th>
              </tr>
            </thead>
            <tbody>
              {merchants.map((m) => (
                <tr key={m.merchant_id}>
                  <td>
                    <a href={`/dashboard/${m.merchant_id}`}>{m.name ?? m.merchant_id}</a>
                    <div className="muted">{m.merchant_id}</div>
                  </td>
                  <td>{m.status}</td>
                  <td>{m.plan_name ?? '—'}</td>
                  <td>
                    {when(m.last_sync_at, lang, m.timezone)}
                    {m.last_sync_error && <div className="muted">{m.last_sync_error}</div>}
                  </td>
                  <td>{merchantAlerts(m).map((k) => d[k]).join(' · ') || '—'}</td>
                  <td>
                    <form method="post" action="/api/admin/workspaces" className="row">
                      <input type="hidden" name="action" value="link" />
                      <input type="hidden" name="merchantId" value={m.merchant_id} />
                      <select name="workspaceId" defaultValue={m.workspace_id ?? ''} aria-label="Espace">
                        <option value="">—</option>
                        {workspaces.rows.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                      <button className="btn small" type="submit">
                        OK
                      </button>
                    </form>
                    <div className="muted">{m.workspace_id ? wsName.get(m.workspace_id) : ''}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <h2>Espaces clients / marques</h2>
        <ul>
          {workspaces.rows.map((w) => (
            <li key={w.id}>
              {w.name} <span className="muted">({w.kind}{w.parent_id ? ` · ${wsName.get(w.parent_id) ?? ''}` : ''})</span>
            </li>
          ))}
        </ul>
        <form method="post" action="/api/admin/workspaces" className="row">
          <input type="hidden" name="action" value="create" />
          <input type="text" name="name" required maxLength={160} placeholder="Nom" aria-label="Nom" />
          <select name="kind" defaultValue="client" aria-label="Type">
            <option value="client">client</option>
            <option value="brand">brand</option>
            <option value="location">location</option>
          </select>
          <select name="parentId" defaultValue="" aria-label="Parent">
            <option value="">—</option>
            {workspaces.rows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <button className="btn small" type="submit">
            +
          </button>
        </form>
      </section>

      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>Travaux</h2>
          <ul>
            {jobs.rows.map((r) => (
              <li key={r.status}>
                {r.status} : {r.n}
              </li>
            ))}
          </ul>
          {failedJobs.rows.map((j, i) => (
            <p key={i} className="notice bad">
              {j.kind} {j.merchant_id ?? ''} — {j.last_error}
            </p>
          ))}
        </section>
        <section className="card">
          <h2>Courriels (SMTP)</h2>
          <ul>
            {mails.rows.map((r) => (
              <li key={r.status}>
                {r.status} : {r.n}
              </li>
            ))}
          </ul>
          <h3>Inscriptions</h3>
          <p>
            confirmées {subs.rows[0]?.confirmed ?? 0} · en attente {subs.rows[0]?.pending ?? 0} · retirées {subs.rows[0]?.withdrawn ?? 0}
          </p>
        </section>
        <section className="card">
          <h2>Demandes Loi 25 vérifiées</h2>
          <ul>
            {privacy.rows.map((r) => (
              <li key={r.request_id}>
                {r.kind} · {r.lang} · {when(r.verified_at, lang, tz)} <div className="muted">{r.request_id}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
