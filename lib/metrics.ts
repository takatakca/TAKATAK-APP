// Indicateurs d'un établissement, calculés en SQL sur les données Clover synchronisées.
// Toujours filtrés par merchant_id : jamais de fusion entre établissements.
import { query } from '@/lib/db';

export type AlertKey = 'alertReconnect' | 'alertNeverSynced' | 'alertStale' | 'alertSyncError' | 'alertUnlinked';

export type MerchantRow = {
  merchant_id: string;
  name: string | null;
  city: string | null;
  status: 'connected' | 'disconnected' | 'uninstalled';
  workspace_id: string | null;
  timezone: string;
  currency: string;
  plan_name: string | null;
  last_sync_at: Date | null;
  last_sync_ok: boolean | null;
  last_sync_error: string | null;
};

export type Summary = {
  salesCur: number;
  salesPrev: number;
  salesChange: number | null;
  ordersCur: number;
  ordersPrev: number;
  avgTicket: number | null;
  refundsCur: number;
  refundsCount: number;
  outOfStock: number;
  lowStock: number;
  unpaidOrders: number;
  daily: { day: string; cents: number }[];
};

/** Variation en %, une décimale ; null si la période précédente est vide. */
export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

/** Alertes à afficher pour un établissement (fonction pure, testée). */
export function merchantAlerts(m: Pick<MerchantRow, 'status' | 'workspace_id' | 'last_sync_at' | 'last_sync_ok'>, now = Date.now()): AlertKey[] {
  if (m.status !== 'connected') return ['alertReconnect'];
  const out: AlertKey[] = [];
  if (!m.last_sync_at) out.push('alertNeverSynced');
  else if (now - m.last_sync_at.getTime() > 24 * 3600_000) out.push('alertStale');
  if (m.last_sync_ok === false) out.push('alertSyncError');
  if (!m.workspace_id) out.push('alertUnlinked');
  return out;
}

export const MERCHANT_COLUMNS =
  'merchant_id, name, city, status, workspace_id, timezone, currency, plan_name, last_sync_at, last_sync_ok, last_sync_error';

export async function getMerchant(merchantId: string): Promise<MerchantRow | null> {
  const res = await query<MerchantRow>(`SELECT ${MERCHANT_COLUMNS} FROM merchants WHERE merchant_id = $1`, [merchantId]);
  return res.rows[0] ?? null;
}

export async function getMerchants(ids: string[] | 'all'): Promise<MerchantRow[]> {
  const res =
    ids === 'all'
      ? await query<MerchantRow>(`SELECT ${MERCHANT_COLUMNS} FROM merchants WHERE status <> 'uninstalled' ORDER BY name NULLS LAST, merchant_id`)
      : await query<MerchantRow>(`SELECT ${MERCHANT_COLUMNS} FROM merchants WHERE merchant_id = ANY($1::text[]) ORDER BY name NULLS LAST, merchant_id`, [ids]);
  return res.rows;
}

const n = (v: unknown) => Number(v ?? 0);

export async function merchantSummary(merchantId: string, timezone = 'America/Toronto'): Promise<Summary> {
  const pay = await query(
    `SELECT
       COALESCE(SUM(amount_cents) FILTER (WHERE created_at >= now() - interval '30 days'), 0) AS cur,
       COALESCE(SUM(amount_cents) FILTER (WHERE created_at < now() - interval '30 days' AND created_at >= now() - interval '60 days'), 0) AS prev,
       COUNT(DISTINCT order_id) FILTER (WHERE created_at >= now() - interval '30 days') AS tickets
     FROM clover_payments WHERE merchant_id = $1 AND result = 'SUCCESS'`,
    [merchantId],
  );
  const ord = await query(
    `SELECT COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days') AS cur,
            COUNT(*) FILTER (WHERE created_at < now() - interval '30 days' AND created_at >= now() - interval '60 days') AS prev,
            COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days' AND created_at < now() - interval '1 hour'
                               AND COALESCE(total_cents, 0) > 0
                               AND COALESCE(payment_state, '') NOT IN ('PAID', 'REFUNDED', 'PARTIALLY_REFUNDED', 'CREDITED')
                               AND NOT EXISTS (SELECT 1 FROM clover_payments p WHERE p.merchant_id = o.merchant_id
                                                 AND p.order_id = o.order_id AND p.result = 'SUCCESS')) AS unpaid
     FROM clover_orders o WHERE merchant_id = $1 AND NOT deleted`,
    [merchantId],
  );
  const ref = await query(
    `SELECT COALESCE(SUM(amount_cents), 0) AS cents, COUNT(*) AS count FROM clover_refunds
     WHERE merchant_id = $1 AND created_at >= now() - interval '30 days'`,
    [merchantId],
  );
  const inv = await query(
    `SELECT COUNT(*) FILTER (WHERE stock_quantity <= 0) AS out, COUNT(*) FILTER (WHERE stock_quantity > 0 AND stock_quantity <= 5) AS low
     FROM clover_items WHERE merchant_id = $1 AND NOT deleted AND NOT COALESCE(hidden, false) AND track_stock AND stock_quantity IS NOT NULL`,
    [merchantId],
  );
  const daily = await query<{ day: string; cents: string }>(
    `SELECT to_char((created_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day, SUM(amount_cents) AS cents
     FROM clover_payments WHERE merchant_id = $1 AND result = 'SUCCESS' AND created_at >= now() - interval '30 days'
     GROUP BY 1 ORDER BY 1`,
    [merchantId, timezone],
  );
  const salesCur = n(pay.rows[0]?.cur);
  const salesPrev = n(pay.rows[0]?.prev);
  const tickets = n(pay.rows[0]?.tickets);
  return {
    salesCur,
    salesPrev,
    salesChange: pctChange(salesCur, salesPrev),
    ordersCur: n(ord.rows[0]?.cur),
    ordersPrev: n(ord.rows[0]?.prev),
    avgTicket: tickets ? Math.round(salesCur / tickets) : null,
    refundsCur: n(ref.rows[0]?.cents),
    refundsCount: n(ref.rows[0]?.count),
    outOfStock: n(inv.rows[0]?.out),
    lowStock: n(inv.rows[0]?.low),
    unpaidOrders: n(ord.rows[0]?.unpaid),
    daily: daily.rows.map((r) => ({ day: r.day, cents: n(r.cents) })),
  };
}

/** Échappement CSV (RFC 4180) + neutralisation des formules tableur. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
