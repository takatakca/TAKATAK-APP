import { NextResponse } from 'next/server';
import { readiness } from '@/lib/health';
import { releaseId } from '@/lib/release';

export const dynamic = 'force-dynamic';

// Disponibilité (readiness) : 503 tant qu'une dépendance réelle manque.
export async function GET() {
  const { ready, checks } = await readiness();
  return NextResponse.json(
    { status: ready ? 'ready' : 'not_ready', release: releaseId(), checks },
    { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store', 'x-takatak-release': releaseId() } },
  );
}
