import { NextRequest, NextResponse } from 'next/server';
import { MutahClient } from '@/lib/upstream/client';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const checkUpstream = request.nextUrl.searchParams.get('upstream') === '1';

  const payload: {
    status: 'ok';
    timestamp: string;
    upstream?: {
      reachable: boolean;
      httpStatus?: number;
      latencyMs: number;
      errorCode?: string;
    };
  } = {
    status: 'ok',
    timestamp: new Date().toISOString(),
  };

  if (checkUpstream) {
    const startedAt = Date.now();
    try {
      const response = await fetch(`${MutahClient.BASE_URL}/`, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MutahSIS-HealthCheck/1.0)',
        },
      });
      payload.upstream = {
        reachable: true,
        httpStatus: response.status,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      const cause = (error as { cause?: { code?: string } })?.cause;
      const errCode =
        cause?.code ||
        (error instanceof Error ? error.name : 'UPSTREAM_UNREACHABLE');
      payload.upstream = {
        reachable: false,
        latencyMs: Date.now() - startedAt,
        errorCode: errCode,
      };
    }
  }

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
