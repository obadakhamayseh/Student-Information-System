import { SessionExpiredError } from '@/lib/upstream/client';
import { parseDashboardHtml } from '@/lib/parsers/dashboard.parser';
import { parseExamScheduleHtml } from '@/lib/parsers/schedule.parser';
import { ServerCache, CACHE_TTL } from '@/lib/server-cache';
import type { DashboardData } from '@/lib/schemas/student.schema';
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
      resource: 'schedule',
      ttlMs: CACHE_TTL.SCHEDULE,
      forceRefresh,
      loader: async () => {
        // إعادة استخدام لوحة التحكم المخزّنة إن كانت حديثة لتفادي طلب dashboard.jsp مجدداً
        const cachedDash = !forceRefresh
          ? ServerCache.get<DashboardData>(ServerCache.key(ctx.studentId, 'dashboard'))
          : null;

        const [dashResult, examResult] = await Promise.allSettled([
          cachedDash
            ? Promise.resolve(cachedDash)
            : fetchProtectedPageShared(ctx, 'dashboard.jsp', forceRefresh).then((html) =>
                parseDashboardHtml(html)
              ),
          fetchProtectedPageShared(ctx, 'examschedule.jsp', forceRefresh),
        ]);

        if (dashResult.status === 'rejected') {
          throw dashResult.reason;
        }
        if (examResult.status === 'rejected' && examResult.reason instanceof SessionExpiredError) {
          throw examResult.reason;
        }

        const dashData = dashResult.value;
        const examHtml = examResult.status === 'fulfilled' ? examResult.value : '';
        const exams = examHtml ? parseExamScheduleHtml(examHtml).exams : [];

        let weeklySchedule = dashData.courses || [];
        const needsEnrichment =
          forceRefresh || weeklySchedule.some((c) => !c.instructor || c.instructor.trim() === '');

        if (weeklySchedule.length > 0 && needsEnrichment) {
          try {
            const { SubpClient } = await import('@/lib/upstream/subp.client');
            weeklySchedule = await SubpClient.enrichCourses(weeklySchedule, forceRefresh);
          } catch (err) {
            console.warn('[SCHEDULE] Could not enrich courses with subp:', err);
          }
        }

        ctx.setStudentName(dashData.studentName);

        return {
          currentSemester: dashData.currentSemester || 'الفصل الحالي',
          totalRegisteredHours: dashData.registeredHours || 0,
          weeklySchedule,
          exams,
          studentId: ctx.session.studentId,
          studentName: ctx.session.studentName || dashData.studentName,
          major: dashData.major,
        };
      },
    });

    return jsonWithCacheMeta(resolved);
  }, 'فشل جلب جدول المحاضرات والامتحانات');
}
