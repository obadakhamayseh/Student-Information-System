import { NextResponse } from 'next/server';
import { parseRegistPlanHtml } from '@/lib/parsers/registration.parser';
import {
  withAuthenticatedSession,
  fetchProtectedPageShared,
} from '@/lib/upstream/data-service';

export async function GET() {
  return withAuthenticatedSession(async (ctx) => {
    // صفحة التسجيل بالخطة تُجلب حية دائماً لضمان دقة المقاعد والـ CSRF
    const html = await fetchProtectedPageShared(ctx, 'registplan.jsp', true);
    const data = parseRegistPlanHtml(html, {
      studentId: ctx.session.studentId,
      studentName: ctx.session.studentName,
    });

    ctx.setStudentName(data.studentName);
    return NextResponse.json(data);
  }, 'فشل جلب صفحة تسجيل الخطة');
}
