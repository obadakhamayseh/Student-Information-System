import { getIronSession, SessionOptions } from 'iron-session';
import { cookies } from 'next/headers';

export interface SessionData {
  isLoggedIn: boolean;
  studentId?: string;
  studentName?: string;
  cookies?: string; // كوكيز جلسة بوابة مؤتة الأصلية بعد الدخول (JSESSIONID, BNIS_*, BNES_*)
  advisingCookies?: string; // كوكيز جلسة نظام الإرشاد الأكاديمي (PHPSESSID, BNES_PHPSESSID, BNIS_*)
  tempCookies?: string; // كوكيز جلسة الكابتشا المؤقتة
  csrfToken?: string; // رمز CSRF المرتبط بجلسة الكابتشا
  loginTime?: number;
}

export const defaultSession: SessionData = {
  isLoggedIn: false,
};

const DEV_FALLBACK_SECRET = 'mutah_dev_only_session_encryption_key_2026_32chars';

function resolveSessionPassword(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable must be set (at least 32 characters) in production.');
  }
  return DEV_FALLBACK_SECRET;
}

export function getSessionOptions(): SessionOptions {
  return {
    password: resolveSessionPassword(),
    cookieName: 'mutah_sis_session',
    cookieOptions: {
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 2, // ساعتان كحد أقصى للجلسة
    },
  };
}

export async function getSession() {
  const cookieStore = await cookies();
  const session = await getIronSession<SessionData>(cookieStore, getSessionOptions());
  return session;
}
