import { parseRegMenuHtml } from '@/lib/parsers/registration.parser';
import { CACHE_TTL } from '@/lib/server-cache';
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
      resource: 'registration',
      ttlMs: CACHE_TTL.REGISTRATION,
      forceRefresh,
      loader: async () => {
        const html = await fetchProtectedPageShared(ctx, 'regmenu.jsp', forceRefresh);
        const data = parseRegMenuHtml(html, {
          studentId: ctx.session.studentId,
          studentName: ctx.session.studentName,
        });

        ctx.setStudentName(data.studentName);

        if (data.registeredCourses && data.registeredCourses.length > 0) {
          try {
            const { SubpClient } = await import('@/lib/upstream/subp.client');
            data.registeredCourses = await SubpClient.enrichCourses(
              data.registeredCourses,
              forceRefresh
            );
          } catch (err) {
            console.warn('[REGMENU] Could not enrich registered courses with subp:', err);
          }
        }

        return data;
      },
    });

    return jsonWithCacheMeta(resolved);
  }, 'فشل جلب قائمة التسجيل الإلكتروني');
}
