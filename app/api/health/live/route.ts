import { NextResponse } from 'next/server';
import { releaseId } from '@/lib/release';

export const dynamic = 'force-dynamic';

// Vivacité (liveness) : le processus répond. Sert au HEALTHCHECK du conteneur.
export function GET() {
  return NextResponse.json({ status: 'live', release: releaseId() }, { headers: { 'cache-control': 'no-store', 'x-takatak-release': releaseId() } });
}
