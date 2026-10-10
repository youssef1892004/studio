// src/app/api/health/route.ts
import { NextResponse } from 'next/server';

const startTime = Date.now();

export const dynamic = 'force-dynamic';

export async function GET() {
  const uptimeSeconds = Math.floor((Date.now() - startTime) / 1000);

  return NextResponse.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: uptimeSeconds,
    version: '1.0.0',
    service: 'muejam-studio',
  }, {
    status: 200,
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}
