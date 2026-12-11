import { NextResponse } from 'next/server';
import type { IronSession } from 'iron-session';
import { getSession, type SessionData } from '@/lib/session';
import { MutahClient, SessionExpiredError, UpstreamError } from '@/lib/upstream/client';
import { ServerCache, CACHE_TTL } from '@/lib/server-cache';

export interface AuthContext {
  session: IronSession<SessionData>;
  studentId: string;
  getCookies: () => string;
  mergeUpdatedCookies: (updatedCookies?: string) => void;
  setStudentName: (name?: string) => void;
}

export interface DataMeta {
  fetchedAt: number;
  fromCache: boolean;
  stale: boolean;
  warning?: string;
}

export interface ResolvedResource<T> {
  data: T;
  meta: DataMeta;
}

/**
 * غلاف موحّد لجميع Route Handlers المحمية:
 * - يتحقق من الجلسة المشفرة تلقائياً
 * - يدير تحديث وحفظ الكوكيز واسم الطالب مرة واحدة فقط
 * - يعالج انتهاء الجلسة (SessionExpiredError) ويمسح كاش الطالب تلقائياً
 */
export async function withAuthenticatedSession(
  handler: (ctx: AuthContext) => Promise<NextResponse>,
  fallbackErrorMessage = 'فشل الاتصال بخادم الجامعة'
): Promise<NextResponse> {
  const session = await getSession();

  if (!session.isLoggedIn || !session.cookies) {
    return NextResponse.json(
      { error: 'SESSION_EXPIRED', message: 'غير مسجل الدخول' },
      { status: 401 }
    );
  }

  const studentId = session.studentId || 'unknown';
  let currentCookies = session.cookies;
  let sessionDirty = false;

  const ctx: AuthContext = {
    session,
    studentId,
    getCookies: () => currentCookies,
    mergeUpdatedCookies: (updatedCookies?: string) => {
      if (!updatedCookies || updatedCookies === currentCookies) return;
      currentCookies = MutahClient.mergeCookies(currentCookies, updatedCookies.split(';'));
      session.cookies = currentCookies;
      sessionDirty = true;
    },
    setStudentName: (name?: string) => {
      if (name && name !== session.studentName) {
        session.studentName = name;
        sessionDirty = true;
      }
    },
  };

  try {
    const response = await handler(ctx);
    if (sessionDirty) {
      await session.save();
    }
    return response;
  } catch (error: any) {
    if (error instanceof SessionExpiredError) {
      ServerCache.invalidateSession(studentId);
      session.destroy();
      return NextResponse.json(
        { error: 'SESSION_EXPIRED', message: 'انتهت صلاحية الجلسة في بوابة الجامعة' },
        { status: 401 }
      );
    }

    if (error instanceof UpstreamError) {
      const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        { error: 'UPSTREAM_ERROR', message: error.message || fallbackErrorMessage },
        { status }
      );
    }

    console.error('[API ERROR]', error);
    return NextResponse.json(
      { error: 'UPSTREAM_ERROR', message: error?.message || fallbackErrorMessage },
      { status: 500 }
    );
  }
}

/**
 * جلب صفحة JSP مع مشاركة النسخة الخام عبر المسارات ودمج الطلبات المتزامنة (In-Flight Deduplication)
 */
export async function fetchProtectedPageShared(
  ctx: AuthContext,
  jspPath: string,
  forceRefresh = false
): Promise<string> {
  const rawKey = ServerCache.key(ctx.studentId, `raw:${jspPath}`);

  if (!forceRefresh) {
    const cachedHtml = ServerCache.get<string>(rawKey);
    if (cachedHtml) {
      return cachedHtml;
    }
  }

  return ServerCache.dedupe(rawKey, async () => {
    const { html, updatedCookies } = await MutahClient.fetchProtectedPage(
      jspPath,
      ctx.getCookies()
    );
    ctx.mergeUpdatedCookies(updatedCookies);
    ServerCache.set(rawKey, html, CACHE_TTL.RAW_HTML);
    return html;
  });
}

/**
 * جلب مورد محلّل بالكامل مع:
 * 1. كاش LRU حديث
 * 2. دمج الطلبات المتزامنة (In-Flight Coalescing)
 * 3. الرجوع الذكي للبيانات السابقة عند تعطل خادم الجامعة (Stale-While-Error)
 */
export async function resolveCachedResource<T>(params: {
  studentId: string;
  resource: string;
  ttlMs: number;
  forceRefresh?: boolean;
  skipFreshCache?: boolean;
  loader: () => Promise<T>;
}): Promise<ResolvedResource<T>> {
  const { studentId, resource, ttlMs, forceRefresh = false, skipFreshCache = false, loader } = params;
  const cacheKey = ServerCache.key(studentId, resource);

  if (!forceRefresh && !skipFreshCache) {
    const entry = ServerCache.getEntry<T>(cacheKey);
    if (entry && !entry.isStale) {
      return {
        data: entry.data,
        meta: {
          fetchedAt: entry.fetchedAt,
          fromCache: true,
          stale: false,
        },
      };
    }
  }

  try {
    const data = await ServerCache.dedupe(`res:${cacheKey}`, async () => {
      const fresh = await loader();
      ServerCache.set(cacheKey, fresh, ttlMs);
      return fresh;
    });

    return {
      data,
      meta: {
        fetchedAt: Date.now(),
        fromCache: false,
        stale: false,
      },
    };
  } catch (error) {
    // لا نستخدم البيانات القديمة أبداً عند انتهاء صلاحية الجلسة
    if (error instanceof SessionExpiredError) {
      throw error;
    }

    // Stale-While-Error: الرجوع لآخر نسخة ناجحة إذا كان خادم الجامعة متعطلاً مؤقتاً
    const staleEntry = ServerCache.getStale<T>(cacheKey);
    if (staleEntry) {
      return {
        data: staleEntry.data,
        meta: {
          fetchedAt: staleEntry.fetchedAt,
          fromCache: true,
          stale: true,
          warning: 'تعذر الاتصال بخادم الجامعة حالياً؛ يتم عرض آخر نسخة محفوظة.',
        },
      };
    }

    throw error;
  }
}

/**
 * إنشاء استجابة JSON مع ترويسات مراقبة الكاش (X-Cache, X-Data-Fetched-At)
 */
export function jsonWithCacheMeta<T>(resolved: ResolvedResource<T>): NextResponse {
  const response = NextResponse.json(resolved.data);
  response.headers.set(
    'X-Cache',
    resolved.meta.stale ? 'STALE' : resolved.meta.fromCache ? 'HIT' : 'MISS'
  );
  response.headers.set('X-Data-Fetched-At', new Date(resolved.meta.fetchedAt).toISOString());
  if (resolved.meta.warning) {
    response.headers.set('X-Data-Warning', encodeURIComponent(resolved.meta.warning));
  }
  return response;
}
