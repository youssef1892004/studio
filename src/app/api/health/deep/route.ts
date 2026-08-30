// src/app/api/health/deep/route.ts
import { NextResponse } from 'next/server';
import { executeGraphQL } from '@/lib/graphql';

export const dynamic = 'force-dynamic';

export async function GET() {
  const startTime = Date.now();
  const checks: Record<string, 'healthy' | 'unhealthy'> = {
    application: 'healthy',
    database: 'unhealthy',
  };

  try {
    const healthQuery = `
      query DeepHealthCheck {
        Voice_Studio_Plans(limit: 1) {
          id
        }
      }
    `;

    const res = await executeGraphQL<any>({ query: healthQuery });
    if (res.data?.Voice_Studio_Plans) {
      checks.database = 'healthy';
    }
  } catch (error) {
    console.error('[HealthDeep] Database check failed:', error);
  }

  const latencyMs = Date.now() - startTime;
  const isHealthy = Object.values(checks).every((status) => status === 'healthy');

  return NextResponse.json({
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    latencyMs,
    checks,
  }, {
    status: isHealthy ? 200 : 503,
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}
