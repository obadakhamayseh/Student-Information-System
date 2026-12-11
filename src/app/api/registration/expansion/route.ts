import { NextResponse } from 'next/server';
import { MutahClient } from '@/lib/upstream/client';
import { parseExpandSectionHtml } from '@/lib/parsers/expansion.parser';
import { ServerCache, CACHE_TTL } from '@/lib/server-cache';
import {
  withAuthenticatedSession,
  fetchProtectedPageShared,
} from '@/lib/upstream/data-service';

export async function GET() {
  return withAuthenticatedSession(async (ctx) => {
    const html = await fetchProtectedPageShared(ctx, 'expandsection.jsp', true);
    const data = parseExpandSectionHtml(html, {
      studentId: ctx.session.studentId,
      studentName: ctx.session.studentName,
    });

    ctx.setStudentName(data.studentName);
    ServerCache.set(ServerCache.key(ctx.studentId, 'expansion'), data, CACHE_TTL.REGISTRATION);

    return NextResponse.json(data);
  }, 'فشل جلب صفحة طلب توسعة شعبة');
}

export async function POST(request: Request) {
  return withAuthenticatedSession(async (ctx) => {
    const body = await request.json();
    const { action, courseNumber, section, csrfToken } = body;

    if (action !== 'create' && action !== 'cancel') {
      return NextResponse.json(
        { error: 'INVALID_REQUEST', message: 'نوع إجراء التوسعة غير صالح (يجب أن يكون إنشاء أو إلغاء)' },
        { status: 400 }
      );
    }

    if (!courseNumber || !section || !csrfToken) {
      return NextResponse.json(
        { error: 'INVALID_REQUEST', message: 'جميع الحقول مطلوبة لإتمام طلب التوسعة' },
        { status: 400 }
      );
    }

    const result = await MutahClient.executeExpansionAction({
      action,
      courseNumber: String(courseNumber).trim(),
      section: String(section).trim(),
      csrfToken: String(csrfToken),
      cookies: ctx.getCookies(),
    });

    ctx.mergeUpdatedCookies(result.updatedCookies);

    if (result.success) {
      ServerCache.invalidateSession(ctx.studentId);
    }

    return NextResponse.json({
      success: result.success,
      message: result.message,
    });
  }, 'فشل تنفيذ إجراء طلب التوسعة');
}
