import { NextResponse, type NextRequest } from 'next/server';
import { dbConfigured, query } from '@/lib/db';
import { readBody } from '@/lib/forms';
import { appBase, cleanText, sameOrigin } from '@/lib/http';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = new Set(['client', 'brand', 'location']);

// Espaces clients/marques et rattachement d'un établissement Clover (admin seulement).
export async function POST(req: NextRequest) {
  const back = (q = '') => NextResponse.redirect(`${appBase(req)}/admin${q}`, 303);
  if (!sameOrigin(req) || !dbConfigured()) return NextResponse.json({ ok: false }, { status: 403 });
  const s = await getSession();
  if (s?.role !== 'admin') return NextResponse.json({ ok: false }, { status: 403 });
  const b = await readBody(req, 4000);
  if (!b) return back('?error=1');
  if (b.action === 'create') {
    const name = cleanText(b.name, 160);
    const kind = KINDS.has(b.kind) ? b.kind : 'client';
    const parent = UUID.test(b.parentId ?? '') ? b.parentId : null;
    if (!name) return back('?error=1');
    await query('INSERT INTO workspaces (kind, name, parent_id) VALUES ($1, $2, $3)', [kind, name, parent]);
  } else if (b.action === 'link') {
    const ws = UUID.test(b.workspaceId ?? '') ? b.workspaceId : null;
    const res = await query(
      `UPDATE merchants SET workspace_id = $2, link_status = 'confirmed', updated_at = now() WHERE merchant_id = $1`,
      [b.merchantId ?? '', ws],
    );
    if (!res.rowCount) return back('?error=1');
  } else {
    return back('?error=1');
  }
  await query(`INSERT INTO audit_log (actor, action, target) VALUES ($1, $2, $3)`, [s.adminEmail ?? 'admin', `workspace.${b.action}`, b.merchantId ?? b.name ?? null]);
  return back('?saved=1');
}
