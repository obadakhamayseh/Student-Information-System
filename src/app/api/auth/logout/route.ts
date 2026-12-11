import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { MutahClient } from '@/lib/upstream/client';
import { AdvisingClient } from '@/lib/upstream/advising.client';
import { ServerCache } from '@/lib/server-cache';

export async function POST() {
  const session = await getSession();

  // حذف بيانات كاش الطالب الحالي فقط عند تسجيل الخروج دون التأثير على باقي المستخدمين
  if (session.studentId) {
    ServerCache.invalidateSession(session.studentId);
  }

  // إرسال طلب تسجيل الخروج وإبطال الجلسات على خوادم الجامعة
  await Promise.allSettled([
    session.cookies ? MutahClient.logout(session.cookies) : Promise.resolve(),
    session.advisingCookies ? AdvisingClient.logout(session.advisingCookies) : Promise.resolve(),
  ]);

  session.destroy();
  return NextResponse.json({ success: true, message: 'تم تسجيل الخروج بنجاح من النظام ومن خادم الجامعة' });
}
