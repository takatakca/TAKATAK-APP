import { redirect } from 'next/navigation';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { getMerchant, merchantSummary } from '@/lib/metrics';
import { pageSession } from '@/lib/page-session';
import { canAccessMerchant } from '@/lib/session';
import { Alerts, Change, LogoutButton, money, when } from '../ui';

export const dynamic = 'force-dynamic';

export default async function MerchantDashboard({ params }: { params: Promise<{ merchantId: string }> }) {
  const { merchantId } = await params;
  const lang = await getLang();
  const d = t(lang);
  const s = await pageSession();
  if (!s) redirect('/');
  const m = canAccessMerchant(s, merchantId) ? await getMerchant(merchantId) : null;
  if (!m) {
    return (
      <main className="wrap">
        <p className="notice bad">{d.forbidden}</p>
        <a href="/dashboard">{d.portfolio}</a>
      </main>
    );
  }
  const sum = await merchantSummary(m.merchant_id, m.timezone);
  const max = Math.max(1, ...sum.daily.map((x) => x.cents));
  const cur = m.currency;
  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <p className="muted" style={{ margin: 0 }}>
            <a href="/dashboard">{d.portfolio}</a>
          </p>
          <h1 style={{ margin: '4px 0' }}>{m.name ?? m.merchant_id}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {d.plan} : {m.plan_name ?? d.unknown} · {d.lastSync} : {when(m.last_sync_at, lang, m.timezone)}
          </p>
        </div>
        <LogoutButton d={d} />
      </div>

      <h2>{d.alerts}</h2>
      <Alerts m={m} d={d} />

      <div className="grid">
        <div className="card">
          <h3>{d.sales30}</h3>
          <p className="kpi">{money(sum.salesCur, lang, cur)}</p>
          <Change value={sum.salesChange} d={d} lang={lang} />
        </div>
        <div className="card">
          <h3>{d.orders30}</h3>
          <p className="kpi">{sum.ordersCur}</p>
          <span className="muted">
            {sum.ordersPrev} {d.vsPrevious}
          </span>
        </div>
        <div className="card">
          <h3>{d.avgTicket}</h3>
          <p className="kpi">{sum.avgTicket === null ? '—' : money(sum.avgTicket, lang, cur)}</p>
        </div>
        <div className="card">
          <h3>{d.refunds30}</h3>
          <p className="kpi">{money(sum.refundsCur, lang, cur)}</p>
          <span className="muted">× {sum.refundsCount}</span>
        </div>
        <div className="card">
          <h3>{d.outOfStock}</h3>
          <p className="kpi">{sum.outOfStock}</p>
          <span className="muted">
            {d.lowStock} : {sum.lowStock}
          </span>
        </div>
        <div className="card">
          <h3>{d.unpaidOrders}</h3>
          <p className="kpi">{sum.unpaidOrders}</p>
        </div>
      </div>

      <h2>{d.dailySales}</h2>
      <div className="card bars">
        {sum.daily.length === 0 && <p className="muted">—</p>}
        {sum.daily.map((x) => (
          <div className="bar" key={x.day}>
            <span>{x.day}</span>
            <span>
              <span className="fill" style={{ width: `${Math.round((x.cents / max) * 100)}%` }} />
            </span>
            <span>{money(x.cents, lang, cur)}</span>
          </div>
        ))}
      </div>

      <h2>{d.export}</h2>
      <div className="row">
        <a className="btn small secondary" href={`/api/export/${m.merchant_id}?type=payments`}>
          {d.exportPayments}
        </a>
        <a className="btn small secondary" href={`/api/export/${m.merchant_id}?type=orders`}>
          {d.exportOrders}
        </a>
        <a className="btn small secondary" href={`/api/export/${m.merchant_id}?type=items`}>
          {d.exportItems}
        </a>
      </div>
    </main>
  );
}
