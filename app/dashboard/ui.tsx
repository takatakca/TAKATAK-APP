import { money, t, type Dict, type Lang } from '@/lib/i18n';
import { merchantAlerts, type MerchantRow } from '@/lib/metrics';

export function LogoutButton({ d }: { d: Dict }) {
  return (
    <form method="post" action="/api/logout">
      <button className="btn small secondary" type="submit">
        {d.logout}
      </button>
    </form>
  );
}

export function when(date: Date | null, lang: Lang, tz: string): string {
  if (!date) return t(lang).never;
  const locale = lang === 'fr' ? 'fr-CA' : lang === 'es' ? 'es-MX' : 'en-CA';
  try {
    return date.toLocaleString(locale, { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return date.toISOString();
  }
}

export function Change({ value, d }: { value: number | null; d: Dict }) {
  if (value === null) return <span className="muted">— {d.vsPrevious}</span>;
  const sign = value > 0 ? '+' : '';
  return (
    <span style={{ color: value >= 0 ? 'var(--accent)' : 'var(--bad)' }}>
      {sign}
      {value} % <span className="muted">{d.vsPrevious}</span>
    </span>
  );
}

export function Alerts({ m, d }: { m: MerchantRow; d: Dict }) {
  const keys = merchantAlerts(m);
  if (!keys.length) return <p className="muted">{d.noAlerts}</p>;
  return (
    <ul>
      {keys.map((k) => (
        <li key={k} className={k === 'alertReconnect' || k === 'alertSyncError' ? 'notice bad' : 'notice warn'}>
          {d[k]}
        </li>
      ))}
    </ul>
  );
}

export { money };
