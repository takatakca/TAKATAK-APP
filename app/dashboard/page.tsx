import { redirect } from 'next/navigation';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { getMerchants, merchantAlerts, merchantSummary } from '@/lib/metrics';
import { pageSession } from '@/lib/page-session';
import { Change, LogoutButton, money, when } from './ui';

export const dynamic = 'force-dynamic';

// Vue portefeuille : chaque établissement reste séparé (aucune fusion des données).
export default async function Portfolio() {
  const lang = await getLang();
  const d = t(lang);
  const s = await pageSession();
  if (!s) redirect('/');
  if (s.role !== 'admin' && s.merchantIds.length === 1) redirect(`/dashboard/${s.merchantIds[0]}`);
  const merchants = await getMerchants(s.role === 'admin' ? 'all' : s.merchantIds);
  const rows = await Promise.all(merchants.map(async (m) => ({ m, sum: await merchantSummary(m.merchant_id, m.timezone) })));
  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>{d.portfolio}</h1>
        <div className="row">
          <a className="btn small" href="/api/clover/connect/start">
            {d.addMerchant}
          </a>
          <LogoutButton d={d} />
        </div>
      </div>
      {!rows.length && <p className="notice warn">{d.noMerchant}</p>}
      <div className="scroll">
        <table className="table stack">
          <thead>
            <tr>
              <th>{d.merchant}</th>
              <th>{d.sales30}</th>
              <th>{d.orders30}</th>
              <th>{d.alerts}</th>
              <th>{d.lastSync}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, sum }) => (
              <tr key={m.merchant_id}>
                <td>
                  <a href={`/dashboard/${m.merchant_id}`}>{m.name ?? m.merchant_id}</a>
                  <div className="muted">{m.city ?? ''}</div>
                </td>
                <td data-label={d.sales30}>
                  {money(sum.salesCur, lang, m.currency)}
                  <div>
                    <Change value={sum.salesChange} d={d} lang={lang} />
                  </div>
                </td>
                <td data-label={d.orders30}>{sum.ordersCur}</td>
                <td data-label={d.alerts}>{merchantAlerts(m).map((k) => d[k]).join(' · ') || '—'}</td>
                <td data-label={d.lastSync}>{when(m.last_sync_at, lang, m.timezone)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
