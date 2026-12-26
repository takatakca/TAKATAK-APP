import { money, percent, t, type Dict, type Lang } from '@/lib/i18n';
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

export function Change({ value, d, lang }: { value: number | null; d: Dict; lang: Lang }) {
  if (value === null) return <span className="muted">— {d.vsPrevious}</span>;
  return (
    <span style={{ color: value >= 0 ? 'var(--ok)' : 'var(--bad)' }}>
      {percent(value, lang)} <span className="muted">{d.vsPrevious}</span>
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
