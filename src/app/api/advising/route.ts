import { NextResponse } from 'next/server';
import { AdvisingClient, AdvisingSessionExpiredError } from '@/lib/upstream/advising.client';
import { MutahClient } from '@/lib/upstream/client';
import { combineAdvisingData } from '@/lib/parsers/advising.parser';
import { ServerCache, CACHE_TTL } from '@/lib/server-cache';
import type { AdvisingFullData, AdvisingLiveSection } from '@/lib/schemas/advising.schema';
import {
  withAuthenticatedSession,
  resolveCachedResource,
  jsonWithCacheMeta,
} from '@/lib/upstream/data-service';

async function attachLiveSections(
  data: AdvisingFullData,
  forceRefresh: boolean
): Promise<AdvisingFullData> {
  if (!data.recommendedCourses.length) return data;

  try {
    const { SubpClient } = await import('@/lib/upstream/subp.client');
    const enriched = [...data.recommendedCourses];
    let idx = 0;

    const worker = async () => {
      while (idx < enriched.length) {
        const curIdx = idx++;
        const course = enriched[curIdx];
        try {
          const sections = await SubpClient.searchCourse(course.courseNumber, '', forceRefresh);
          const mapped: AdvisingLiveSection[] = sections.map((s) => ({
            section: s.section,
            instructor: s.instructor,
            room: s.room,
            days: s.days,
            timeFrom: s.timeFrom,
            timeTo: s.timeTo,
            capacity: s.capacity,
            enrolled: s.enrolled,
            availableSeats: s.availableSeats,
            isFull: s.isFull,
          }));
          enriched[curIdx] = { ...course, liveSections: mapped };
        } catch {
          enriched[curIdx] = { ...course, liveSections: [] };
        }
      }
    };

    const concurrency = Math.min(2, enriched.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return {
      ...data,
      recommendedCourses: enriched,
    };
  } catch (err) {
    console.warn('[ADVISING] Could not enrich recommended courses with SubpClient:', err);
    return data;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get('refresh') === 'true';
  const includeSections = searchParams.get('sections') !== 'false';

  return withAuthenticatedSession(async (ctx) => {
    const advisingCookies = ctx.session.advisingCookies;
    if (!advisingCookies) {
      return NextResponse.json({
        connected: false,
        studentId: ctx.studentId,
      });
    }

    try {
      const resolved = await resolveCachedResource<AdvisingFullData>({
        studentId: ctx.studentId,
        resource: 'advising',
        ttlMs: CACHE_TTL.ADVISING,
        forceRefresh,
        loader: async () => {
          const [advResult, roadResult] = await Promise.all([
            AdvisingClient.fetchPage('advising.php', advisingCookies),
            AdvisingClient.fetchPage('roadmap.php', advisingCookies),
          ]);

          let mergedAdvCookies = advResult.updatedCookies || advisingCookies;
          if (roadResult.updatedCookies) {
            mergedAdvCookies = MutahClient.mergeCookies(
              mergedAdvCookies,
              roadResult.updatedCookies.split(';')
            );
          }
          if (mergedAdvCookies !== ctx.session.advisingCookies) {
            ctx.session.advisingCookies = mergedAdvCookies;
            await ctx.session.save();
          }

          const combined = combineAdvisingData(advResult.html, roadResult.html);
          return includeSections ? attachLiveSections(combined, forceRefresh) : combined;
        },
      });

      return jsonWithCacheMeta(resolved);
    } catch (error) {
      if (error instanceof AdvisingSessionExpiredError) {
        ctx.session.advisingCookies = undefined;
        await ctx.session.save();
        ServerCache.delete(ServerCache.key(ctx.studentId, 'advising'));
        return NextResponse.json({
          connected: false,
          expired: true,
          studentId: ctx.studentId,
          message: error.message,
        });
      }
      throw error;
    }
  }, 'فشل جلب بيانات نظام الإرشاد الأكاديمي');
}
