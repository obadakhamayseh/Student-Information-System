import { MutahClient, SessionExpiredError } from '@/lib/upstream/client';
import { parseDashboardHtml } from '@/lib/parsers/dashboard.parser';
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
      resource: 'dashboard',
      ttlMs: CACHE_TTL.DASHBOARD,
      forceRefresh,
      loader: async () => {
        const [dashResult, marksResult] = await Promise.allSettled([
          fetchProtectedPageShared(ctx, 'dashboard.jsp', forceRefresh),
          fetchProtectedPageShared(ctx, 'studmarks.jsp', forceRefresh),
        ]);

        if (dashResult.status === 'rejected') {
          throw dashResult.reason;
        }
        if (marksResult.status === 'rejected' && marksResult.reason instanceof SessionExpiredError) {
          throw marksResult.reason;
        }

        const html = dashResult.value;
        const marksHtml = marksResult.status === 'fulfilled' ? marksResult.value : '';

        const data = parseDashboardHtml(html, marksHtml);
        ctx.setStudentName(data.studentName);

        // تسخين كاش العلامات تلقائياً من نفس صفحة studmarks.jsp لمنع طلب مكرر عند فتح /grades
        if (marksHtml) {
          try {
            const transcriptData = parseTranscriptHtml(marksHtml, {
              studentId: ctx.session.studentId,
              studentName: data.studentName || ctx.session.studentName,
              major: data.major,
            });
            ServerCache.set(
              ServerCache.key(ctx.studentId, 'grades'),
              transcriptData,
              CACHE_TTL.GRADES
            );
          } catch {
            // تجاهل أي خطأ ثانوي في التسخين المسبق
          }
        }

        // إثراء بأسماء الدكاترة والقاعات من جريدة المواد
        if (data.courses && data.courses.length > 0) {
          try {
            const { SubpClient } = await import('@/lib/upstream/subp.client');
            data.courses = await SubpClient.enrichCourses(data.courses, forceRefresh);
          } catch (err) {
            console.warn('[DASHBOARD] Could not enrich courses with subp:', err);
          }
        }

        return data;
      },
    });

    return jsonWithCacheMeta(resolved);
  }, 'فشل جلب بيانات لوحة التحكم');
}

// Re-export MutahClient reference check for tree-shaking clarity
void MutahClient;
