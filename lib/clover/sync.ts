// Synchronisation Clover → PostgreSQL, en lecture seule.
// Données minimisées (Loi 25) : aucune donnée de client final, aucun détail de carte.
// Fenêtre glissante : 62 jours (30 j affichés + 30 j de comparaison) ; purge à 90 jours.
import { query, tx } from '@/lib/db';
import { CloverApiError, CloverReader } from './api';
import { cloverConfig } from './config';
import { clearTokens } from './tokens';
import type { CloverEvent } from './webhook';

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
const ms = (v: unknown) => {
  const n = num(v);
  return n ? new Date(n) : null;
};

export const SYNC_WINDOW_DAYS = 62;
export const RETENTION_DAYS = 90;

export function mapItem(o: Obj) {
  const stock = (o.itemStock ?? null) as Obj | null;
  const qty = stock ? num(stock.quantity) ?? num(stock.stockCount) : num(o.stockCount);
  return {
    item_id: String(o.id),
    name: str(o.name),
    price_cents: num(o.price),
    available: bool(o.available),
    hidden: bool(o.hidden),
    track_stock: stock !== null || bool(o.autoManage) === true,
    stock_quantity: qty,
    deleted: bool(o.deleted) === true,
    modified_at: ms(o.modifiedTime),
  };
}

export function mapOrder(o: Obj) {
  return {
    order_id: String(o.id),
    total_cents: num(o.total),
    state: str(o.state),
    payment_state: str(o.paymentState),
    created_at: ms(o.createdTime) ?? new Date(),
    modified_at: ms(o.modifiedTime),
    deleted: bool(o.deleted) === true,
  };
}

export function mapPayment(o: Obj) {
  const order = (o.order ?? null) as Obj | null;
  return {
    payment_id: String(o.id),
    order_id: order ? str(order.id) : null,
    amount_cents: num(o.amount) ?? 0,
    tip_cents: num(o.tipAmount) ?? 0,
    tax_cents: num(o.taxAmount) ?? 0,
    result: str(o.result),
    created_at: ms(o.createdTime) ?? new Date(),
  };
}

export function mapRefund(o: Obj) {
  const payment = (o.payment ?? null) as Obj | null;
  return {
    refund_id: String(o.id),
    payment_id: payment ? str(payment.id) : null,
    amount_cents: num(o.amount) ?? 0,
    created_at: ms(o.createdTime) ?? new Date(),
  };
}

async function upsertItems(mId: string, items: ReturnType<typeof mapItem>[]) {
  for (const i of items) {
    await query(
      `INSERT INTO clover_items (merchant_id, item_id, name, price_cents, available, hidden, track_stock, stock_quantity, deleted, modified_at, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
       ON CONFLICT (merchant_id, item_id) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents,
         available = EXCLUDED.available, hidden = EXCLUDED.hidden, track_stock = EXCLUDED.track_stock,
         stock_quantity = EXCLUDED.stock_quantity, deleted = EXCLUDED.deleted, modified_at = EXCLUDED.modified_at, synced_at = now()`,
      [mId, i.item_id, i.name, i.price_cents, i.available, i.hidden, i.track_stock, i.stock_quantity, i.deleted, i.modified_at],
    );
  }
}

async function upsertOrders(mId: string, orders: ReturnType<typeof mapOrder>[]) {
  for (const o of orders) {
    await query(
      `INSERT INTO clover_orders (merchant_id, order_id, total_cents, state, payment_state, created_at, modified_at, deleted, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
       ON CONFLICT (merchant_id, order_id) DO UPDATE SET total_cents = EXCLUDED.total_cents, state = EXCLUDED.state,
         payment_state = EXCLUDED.payment_state, modified_at = EXCLUDED.modified_at, deleted = EXCLUDED.deleted, synced_at = now()`,
      [mId, o.order_id, o.total_cents, o.state, o.payment_state, o.created_at, o.modified_at, o.deleted],
    );
  }
}

async function upsertPayments(mId: string, payments: ReturnType<typeof mapPayment>[]) {
  for (const p of payments) {
    await query(
      `INSERT INTO clover_payments (merchant_id, payment_id, order_id, amount_cents, tip_cents, tax_cents, result, created_at, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
       ON CONFLICT (merchant_id, payment_id) DO UPDATE SET order_id = EXCLUDED.order_id, amount_cents = EXCLUDED.amount_cents,
         tip_cents = EXCLUDED.tip_cents, tax_cents = EXCLUDED.tax_cents, result = EXCLUDED.result, synced_at = now()`,
      [mId, p.payment_id, p.order_id, p.amount_cents, p.tip_cents, p.tax_cents, p.result, p.created_at],
    );
  }
}

async function upsertRefunds(mId: string, refunds: ReturnType<typeof mapRefund>[]) {
  for (const r of refunds) {
    await query(
      `INSERT INTO clover_refunds (merchant_id, refund_id, payment_id, amount_cents, created_at, synced_at)
       VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (merchant_id, refund_id) DO UPDATE SET payment_id = EXCLUDED.payment_id,
         amount_cents = EXCLUDED.amount_cents, synced_at = now()`,
      [mId, r.refund_id, r.payment_id, r.amount_cents, r.created_at],
    );
  }
}

export async function syncProfile(reader: CloverReader): Promise<void> {
  const mId = reader.merchantId;
  const m = await reader.get<Obj>(`/v3/merchants/${mId}`, { expand: 'address' });
  const address = (m.address ?? {}) as Obj;
  let timezone: string | null = null;
  try {
    const props = await reader.get<Obj>(`/v3/merchants/${mId}/properties`);
    timezone = str(props.timezone);
  } catch {
    /* propriétés facultatives */
  }
  let planName: string | null = null;
  let planStatus: string | null = null;
  try {
    const billing = await reader.get<Obj>(`/v3/apps/${cloverConfig.appId}/merchants/${mId}/billing_info`);
    const sub = (billing.appSubscription ?? billing.subscription ?? {}) as Obj;
    planName = str(sub.name);
    planStatus = str(billing.status);
  } catch {
    /* forfait inconnu : aucune fonction n'est bloquée */
  }
  await query(
    `UPDATE merchants SET name = COALESCE($2, name), city = $3, region = $4, country = $5,
       timezone = COALESCE($6, timezone), currency = COALESCE($7, currency),
       plan_name = COALESCE($8, plan_name), plan_status = COALESCE($9, plan_status), plan_checked_at = now(), updated_at = now()
     WHERE merchant_id = $1`,
    [mId, str(m.name), str(address.city), str(address.state), str(address.country), timezone, str(m.defaultCurrency), planName, planStatus],
  );
}

export async function fullSync(reader: CloverReader): Promise<void> {
  const mId = reader.merchantId;
  const since = Date.now() - SYNC_WINDOW_DAYS * 86_400_000;
  try {
    await syncProfile(reader);
    const items = await reader.listAll<Obj>(`/v3/merchants/${mId}/items`, { expand: 'itemStock' });
    await upsertItems(mId, items.map(mapItem));
    const seen = items.map((i) => String(i.id));
    await query(
      `UPDATE clover_items SET deleted = true, synced_at = now() WHERE merchant_id = $1 AND NOT (item_id = ANY($2::text[]))`,
      [mId, seen],
    );
    const filter = `createdTime>=${since}`;
    await upsertOrders(mId, (await reader.listAll<Obj>(`/v3/merchants/${mId}/orders`, { filter })).map(mapOrder));
    await upsertPayments(mId, (await reader.listAll<Obj>(`/v3/merchants/${mId}/payments`, { filter })).map(mapPayment));
    await upsertRefunds(mId, (await reader.listAll<Obj>(`/v3/merchants/${mId}/refunds`, { filter })).map(mapRefund));
    await query(
      `UPDATE merchants SET last_sync_at = now(), last_sync_ok = true, last_sync_error = NULL, updated_at = now() WHERE merchant_id = $1`,
      [mId],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : 'erreur';
    await query(
      `UPDATE merchants SET last_sync_ok = false, last_sync_error = $2, updated_at = now() WHERE merchant_id = $1`,
      [mId, message],
    );
    throw err;
  }
}

async function getOrNull(reader: CloverReader, path: string, params: Record<string, string> = {}): Promise<Obj | null> {
  try {
    return await reader.get<Obj>(path, params);
  } catch (err) {
    if (err instanceof CloverApiError && err.status === 404) return null;
    throw err;
  }
}

/** Traite un événement de webhook : relit l'objet concerné, rien d'autre. */
export async function syncEvent(reader: CloverReader, e: CloverEvent): Promise<void> {
  const mId = reader.merchantId;
  switch (e.prefix) {
    case 'A':
      if (e.type === 'DELETE') {
        await uninstallMerchant(mId);
        return;
      }
      await syncProfile(reader);
      return;
    case 'M':
      await syncProfile(reader);
      return;
    case 'I': {
      const item = e.type === 'DELETE' ? null : await getOrNull(reader, `/v3/merchants/${mId}/items/${e.id}`, { expand: 'itemStock' });
      if (item) await upsertItems(mId, [mapItem(item)]);
      else await query('UPDATE clover_items SET deleted = true, synced_at = now() WHERE merchant_id = $1 AND item_id = $2', [mId, e.id]);
      return;
    }
    case 'O': {
      const order = e.type === 'DELETE' ? null : await getOrNull(reader, `/v3/merchants/${mId}/orders/${e.id}`);
      if (order) await upsertOrders(mId, [mapOrder(order)]);
      else await query('UPDATE clover_orders SET deleted = true, synced_at = now() WHERE merchant_id = $1 AND order_id = $2', [mId, e.id]);
      return;
    }
    case 'P': {
      const payment = e.type === 'DELETE' ? null : await getOrNull(reader, `/v3/merchants/${mId}/payments/${e.id}`);
      if (payment) await upsertPayments(mId, [mapPayment(payment)]);
      return;
    }
    default:
      return; // préfixes non abonnés : ignorés
  }
}

/** Désinstallation de l'app : jetons détruits, données d'exploitation supprimées. */
export async function uninstallMerchant(merchantId: string): Promise<void> {
  await clearTokens(merchantId, 'uninstalled');
  await purgeMerchantData(merchantId);
  await query(`INSERT INTO audit_log (actor, action, target) VALUES ('clover', 'merchant.uninstalled', $1)`, [merchantId]);
}

export async function purgeMerchantData(merchantId: string): Promise<void> {
  await tx(async (c) => {
    for (const t of ['clover_items', 'clover_orders', 'clover_payments', 'clover_refunds']) {
      await c.query(`DELETE FROM ${t} WHERE merchant_id = $1`, [merchantId]);
    }
    await c.query('DELETE FROM session_merchants WHERE merchant_id = $1', [merchantId]);
  });
}

/** Purge de rétention : données Clover > 90 jours, travaux et événements terminés > 30 jours. */
export async function retentionPurge(): Promise<void> {
  await query(`DELETE FROM clover_orders WHERE created_at < now() - interval '${RETENTION_DAYS} days'`);
  await query(`DELETE FROM clover_payments WHERE created_at < now() - interval '${RETENTION_DAYS} days'`);
  await query(`DELETE FROM clover_refunds WHERE created_at < now() - interval '${RETENTION_DAYS} days'`);
  await query(`DELETE FROM clover_items WHERE deleted AND synced_at < now() - interval '30 days'`);
  await query(`DELETE FROM webhook_events WHERE received_at < now() - interval '30 days'`);
  await query(`DELETE FROM jobs WHERE status IN ('done','failed') AND updated_at < now() - interval '30 days'`);
  await query(`DELETE FROM oauth_states WHERE expires_at < now()`);
  await query(`DELETE FROM sessions WHERE expires_at < now()`);
  await query(`DELETE FROM rate_events WHERE created_at < now() - interval '1 day'`);
  await query(`DELETE FROM subscribers WHERE confirmed_at IS NULL AND created_at < now() - interval '30 days'`);
  await query(`DELETE FROM privacy_verifications WHERE expires_at < now() - interval '30 days' AND completed_at IS NULL`);
  // Marchands déconnectés depuis plus de 30 jours : données d'exploitation supprimées.
  const stale = await query<{ merchant_id: string }>(
    `SELECT merchant_id FROM merchants WHERE status <> 'connected' AND updated_at < now() - interval '30 days'`,
  );
  for (const r of stale.rows) await purgeMerchantData(r.merchant_id);
}
