import { cloverConfigured } from '@/lib/clover/config';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { pageSession } from '@/lib/page-session';

export const dynamic = 'force-dynamic';

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Home({ searchParams }: { searchParams: SP }) {
  const lang = await getLang();
  const d = t(lang);
  const sp = await searchParams;
  const session = await pageSession();
  const connectOpen = cloverConfigured();
  const plans = [
    { name: d.planBase, price: 50, items: d.planBaseItems },
    { name: d.planPremium, price: 100, items: d.planPremiumItems },
    { name: d.planVip, price: 150, items: d.planVipItems },
  ];
  return (
    <main className="wrap">
      {sp.connect === 'unavailable' && <p className="notice warn">{d.connectUnavailable}</p>}
      {typeof sp.connect === 'string' && sp.connect !== 'unavailable' && <p className="notice bad">{d.connectError}</p>}
      {sp.subscribed === '1' && <p className="notice">{d.subscribedOk}</p>}
      {sp.subscribed === '0' && <p className="notice bad">{d.subscribedBad}</p>}
      <section className="hero">
        <h1>{d.tagline}</h1>
        <p className="lead">{d.intro}</p>
        <div className="row">
          {connectOpen ? (
            <a className="btn" href="/api/clover/connect/start">
              {d.connect}
            </a>
          ) : (
            <p className="notice warn">{d.connectUnavailable}</p>
          )}
          {session && session.merchantIds.length > 0 && (
            <a className="btn secondary" href="/dashboard">
              {d.openDashboard}
            </a>
          )}
        </div>
        <p className="muted">{d.readOnly}</p>
      </section>
      <section>
        <h2>{d.plansTitle}</h2>
        <div className="grid">
          {plans.map((p) => (
            <div className="card" key={p.name}>
              <h3>{p.name}</h3>
              <p className="price">
                {p.price} <small>{d.perMonth}</small>
              </p>
              <ul>
                {p.items.split('|').map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
