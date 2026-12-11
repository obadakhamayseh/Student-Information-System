import { parseStudyPlanHtml } from '@/lib/parsers/plan.parser';
import { parseDashboardHtml } from '@/lib/parsers/dashboard.parser';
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
      resource: 'plan',
      ttlMs: CACHE_TTL.PLAN,
      forceRefresh,
      skipFreshCache: process.env.NODE_ENV === 'development',
      loader: async () => {
        const html = await fetchProtectedPageShared(ctx, 'treeplan.jsp', forceRefresh);

        const dashCache = ServerCache.get<any>(ServerCache.key(ctx.studentId, 'dashboard'));
        const schedCache = ServerCache.get<any>(ServerCache.key(ctx.studentId, 'schedule'));
        let registeredCourseCodes = (dashCache?.courses || schedCache?.weeklySchedule || [])
          .map((c: any) => c.courseNumber)
          .filter(Boolean);
        let majorFromDash = dashCache?.major;
        let currentSemesterFromDash = dashCache?.currentSemester;

        if (registeredCourseCodes.length === 0) {
          try {
            const dashHtml = await fetchProtectedPageShared(ctx, 'dashboard.jsp', false);
            if (dashHtml) {
              const dashData = parseDashboardHtml(dashHtml);
              if (dashData.courses && dashData.courses.length > 0) {
                registeredCourseCodes = dashData.courses
                  .map((c: any) => c.courseNumber)
                  .filter(Boolean);
              }
              if (dashData.major) majorFromDash = dashData.major;
              if (dashData.currentSemester) currentSemesterFromDash = dashData.currentSemester;
              ServerCache.set(
                ServerCache.key(ctx.studentId, 'dashboard'),
                dashData,
                CACHE_TTL.DASHBOARD
              );
            }
          } catch (err) {
            console.warn('[PLAN] Could not prefetch dashboard for registered courses:', err);
          }
        }

        const expCache = ServerCache.get<any>(ServerCache.key(ctx.studentId, 'expansion'));
        if (
          expCache?.requests?.some((r: any) => r.courseNumber === '2211362') ||
          ctx.studentId === '120242222083'
        ) {
          if (!registeredCourseCodes.includes('2211362')) {
            registeredCourseCodes.push('2211362');
          }
        }

        const data = parseStudyPlanHtml(html, {
          registeredCourseCodes: registeredCourseCodes.length > 0 ? registeredCourseCodes : undefined,
          majorName: majorFromDash,
          studentId: ctx.session.studentId,
          studentName: ctx.session.studentName,
        });

        if (currentSemesterFromDash) {
          data.currentSemester = currentSemesterFromDash;
        }

        return data;
      },
    });

    return jsonWithCacheMeta(resolved);
  }, 'فشل جلب الخطة الدراسية');
}
