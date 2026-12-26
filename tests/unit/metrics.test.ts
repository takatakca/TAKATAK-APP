import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapItem, mapOrder, mapPayment, mapRefund } from '@/lib/clover/sync';
import { csvCell, merchantAlerts, pctChange, toCsv } from '@/lib/metrics';
import { EXPECTED_MIGRATIONS, releaseId } from '@/lib/release';

describe('indicateurs', () => {
  it('variation en pourcentage', () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(50, 100)).toBe(-50);
    expect(pctChange(1, 3)).toBe(-66.7);
    expect(pctChange(10, 0)).toBeNull();
  });
  it('alertes', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    const fresh = new Date(now - 3600_000);
    expect(merchantAlerts({ status: 'disconnected', workspace_id: 'w', last_sync_at: fresh, last_sync_ok: true }, now)).toEqual(['alertReconnect']);
    expect(merchantAlerts({ status: 'connected', workspace_id: null, last_sync_at: null, last_sync_ok: null }, now)).toEqual(['alertNeverSynced', 'alertUnlinked']);
    expect(merchantAlerts({ status: 'connected', workspace_id: 'w', last_sync_at: new Date(now - 25 * 3600_000), last_sync_ok: false }, now)).toEqual([
      'alertStale',
      'alertSyncError',
    ]);
    expect(merchantAlerts({ status: 'connected', workspace_id: 'w', last_sync_at: fresh, last_sync_ok: true }, now)).toEqual([]);
  });
  it('CSV : échappement et neutralisation des formules', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('dit "oui"')).toBe('"dit ""oui"""');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });
});

describe('correspondances Clover', () => {
  it('article, commande, paiement, remboursement', () => {
    expect(mapItem({ id: 'I1', name: 'Café', price: 350, itemStock: { quantity: 3 }, modifiedTime: 1 })).toMatchObject({
      item_id: 'I1',
      price_cents: 350,
      track_stock: true,
      stock_quantity: 3,
      deleted: false,
    });
    expect(mapOrder({ id: 'O1', total: 1000, state: 'locked', paymentState: 'PAID', createdTime: 1700000000000 })).toMatchObject({
      order_id: 'O1',
      total_cents: 1000,
      payment_state: 'PAID',
      created_at: new Date(1700000000000),
    });
    expect(mapPayment({ id: 'P1', amount: 1000, order: { id: 'O1' }, result: 'SUCCESS', createdTime: 1 })).toMatchObject({
      payment_id: 'P1',
      order_id: 'O1',
      amount_cents: 1000,
      result: 'SUCCESS',
    });
    expect(mapRefund({ id: 'R1', amount: 200, payment: { id: 'P1' }, createdTime: 1 })).toMatchObject({ refund_id: 'R1', payment_id: 'P1', amount_cents: 200 });
  });
});

describe('version', () => {
  it('la liste des migrations attendues correspond à db/migrations', () => {
    const files = readdirSync(path.join(__dirname, '..', '..', 'db', 'migrations')).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    expect([...EXPECTED_MIGRATIONS]).toEqual(files);
  });
  it('identifiant de version sûr', () => {
    process.env.SOURCE_COMMIT = 'abc123';
    expect(releaseId()).toBe('abc123');
    process.env.SOURCE_COMMIT = 'bad value; rm';
    expect(releaseId()).toBe('unknown');
    delete process.env.SOURCE_COMMIT;
  });
});
