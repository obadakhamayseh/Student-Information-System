import { NextResponse } from 'next/server';
import { MutahClient } from '@/lib/upstream/client';
import { ServerCache } from '@/lib/server-cache';
import { withAuthenticatedSession } from '@/lib/upstream/data-service';

const ALLOWED_REDIRECT_PAGES = new Set(['registplan.jsp', 'regmenu.jsp']);

export async function POST(request: Request) {
  return withAuthenticatedSession(async (ctx) => {
    const body = await request.json();
    const { action, courseNumber, section, csrfToken, redirectPage } = body;

    if (action !== 'add' && action !== 'drop') {
      return NextResponse.json(
        { error: 'INVALID_REQUEST', message: 'نوع العملية غير صالح (يجب أن يكون إضافة أو سحب)' },
        { status: 400 }
      );
    }

    if (!courseNumber || !section || !csrfToken) {
      return NextResponse.json(
        { error: 'INVALID_REQUEST', message: 'جميع الحقول مطلوبة لإتمام عملية التسجيل' },
        { status: 400 }
      );
    }

    const safeRedirectPage =
      typeof redirectPage === 'string' && ALLOWED_REDIRECT_PAGES.has(redirectPage)
        ? redirectPage
        : 'registplan.jsp';

    const result = await MutahClient.executeRegistrationAction({
      action,
      courseNumber: String(courseNumber).trim(),
      section: String(section).trim(),
      csrfToken: String(csrfToken),
      cookies: ctx.getCookies(),
      redirectPage: safeRedirectPage,
    });

    ctx.mergeUpdatedCookies(result.updatedCookies);

    if (result.success) {
      ServerCache.invalidateSession(ctx.studentId);
    }

    return NextResponse.json({
      success: result.success,
      message: result.message,
    });
  }, 'فشل تنفيذ عملية التسجيل');
}
