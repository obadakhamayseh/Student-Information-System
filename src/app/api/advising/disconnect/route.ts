import { NextResponse } from 'next/server';
import { AdvisingClient } from '@/lib/upstream/advising.client';
import { ServerCache } from '@/lib/server-cache';
import { withAuthenticatedSession } from '@/lib/upstream/data-service';

export async function POST() {
  return withAuthenticatedSession(async (ctx) => {
    if (ctx.session.advisingCookies) {
      await AdvisingClient.logout(ctx.session.advisingCookies);
      ctx.session.advisingCookies = undefined;
      await ctx.session.save();
    }

    ServerCache.delete(ServerCache.key(ctx.studentId, 'advising'));

    return NextResponse.json({
      success: true,
      message: 'تم فصل الربط مع نظام الإرشاد الأكاديمي',
    });
  }, 'تعذر فصل الربط مع نظام الإرشاد الأكاديمي');
}
