import { NextResponse, type NextRequest } from 'next/server';
import { dbConfigured, query } from '@/lib/db';
import { toCsv } from '@/lib/metrics';
import { canAccessMerchant, getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const EXPORTS: Record<string, { header: string[]; sql: string }> = {
  payments: {
    header: ['payment_id', 'order_id', 'amount_cents', 'tip_cents', 'tax_cents', 'result', 'created_at'],
    sql: `SELECT payment_id, order_id, amount_cents, tip_cents, tax_cents, result, created_at FROM clover_payments
          WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50000`,
  },
  orders: {
    header: ['order_id', 'total_cents', 'state', 'payment_state', 'created_at'],
    sql: `SELECT order_id, total_cents, state, payment_state, created_at FROM clover_orders
          WHERE merchant_id = $1 AND NOT deleted ORDER BY created_at DESC LIMIT 50000`,
  },
  items: {
    header: ['item_id', 'name', 'price_cents', 'stock_quantity', 'available', 'hidden'],
    sql: `SELECT item_id, name, price_cents, stock_quantity, available, hidden FROM clover_items
          WHERE merchant_id = $1 AND NOT deleted ORDER BY name LIMIT 50000`,
  },
};

// Export CSV limité à UN établissement auquel la session a accès.
export async function GET(req: NextRequest, { params }: { params: Promise<{ merchantId: string }> }) {
  const { merchantId } = await params;
  const kind = req.nextUrl.searchParams.get('type') ?? 'payments';
  const spec = EXPORTS[kind];
  if (!spec || !dbConfigured()) return NextResponse.json({ ok: false }, { status: 400 });
  const s = await getSession();
  if (!canAccessMerchant(s, merchantId)) return NextResponse.json({ ok: false }, { status: 403 });
  const res = await query(spec.sql, [merchantId]);
  const body = toCsv(spec.header, res.rows.map((r) => spec.header.map((h) => (r as Record<string, unknown>)[h])));
  return new NextResponse(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="takatak-${kind}-${merchantId}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
