import { NextResponse } from 'next/server';
import { AdvisingClient } from '@/lib/upstream/advising.client';
import { ServerCache } from '@/lib/server-cache';
import { withAuthenticatedSession } from '@/lib/upstream/data-service';

export async function POST(request: Request) {
  return withAuthenticatedSession(async (ctx) => {
    const body = await request.json().catch(() => ({}));
    const password = typeof body?.password === 'string' ? body.password.trim() : '';

    if (!password || password.length < 3) {
      return NextResponse.json(
        { success: false, error: 'يرجى إدخال كلمة مرور الإرشاد (الرقم الوطني)' },
        { status: 400 }
      );
    }

    const result = await AdvisingClient.login({
      studentId: ctx.studentId,
      password,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || 'تعذر الربط، تأكد من صحة كلمة المرور (الرقم الوطني)',
        },
        { status: 401 }
      );
    }

    ctx.session.advisingCookies = result.cookies;
    await ctx.session.save();

    ServerCache.delete(ServerCache.key(ctx.studentId, 'advising'));

    return NextResponse.json({
      success: true,
      message: 'تم ربط نظام الإرشاد الأكاديمي بنجاح',
    });
  }, 'تعذر الاتصال بنظام الإرشاد الأكاديمي');
}
