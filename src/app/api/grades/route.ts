import { parseTranscriptHtml } from '@/lib/parsers/grades.parser';
import { ServerCache, CACHE_TTL } from '@/lib/server-cache';
import {
  withAuthenticatedSession,
  resolveCachedResource,
  fetchProtectedPageShared,
  jsonWithCacheMeta,
} from '@/lib/upstream/data-service';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get('refresh') === 'true';

  return withAuthenticatedSession(async (ctx) => {
    const resolved = await resolveCachedResource({
      studentId: ctx.studentId,
      resource: 'grades',
      ttlMs: CACHE_TTL.GRADES,
      forceRefresh,
      loader: async () => {
        const html = await fetchProtectedPageShared(ctx, 'studmarks.jsp', forceRefresh);
        const dashCache = ServerCache.get<any>(ServerCache.key(ctx.studentId, 'dashboard'));

        const data = parseTranscriptHtml(html, {
          studentId: ctx.session.studentId,
          studentName: ctx.session.studentName,
          major: dashCache?.major,
        });

        ctx.setStudentName(data.studentName);
        return data;
      },
    });

    return jsonWithCacheMeta(resolved);
  }, 'فشل جلب كشف العلامات');
}
