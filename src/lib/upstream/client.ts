import * as cheerio from 'cheerio';

/**
 * Resilient Upstream HTTP Client for Mutah University SIS
 * - Barracuda WAF & Tomcat cookie management
 * - Strict SSRF protection
 * - Request timeouts & exponential backoff retries for idempotent GETs
 * - Cheerio-based verification of mutation responses (add/drop/expansion)
 */

export class SessionExpiredError extends Error {
  constructor(message = 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryable = false
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export interface LoginResult {
  success: boolean;
  error?: string;
  cookies: string;
}

export interface MutationResult {
  success: boolean;
  message?: string;
  updatedCookies: string;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

const ERROR_KEYWORDS = [
  'تعارض',
  'لا يمكن',
  'مغلقة',
  'السقف',
  'مسبقاً',
  'متطلب سابق',
  'غير مسموح',
  'فشل',
  'خطأ',
  'غير متاحة',
  'الشعبة ليست',
  'تجاوز',
  'لم يتم',
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanText(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function extractUpstreamFeedback(html: string): {
  isError: boolean;
  message?: string;
} {
  if (!html) return { isError: false };

  const $ = cheerio.load(html);

  // 1. فحص تنبيهات الخطأ الصريحة أولاً
  const dangerText = cleanText(
    $('.alert-danger, .alert-error, .error-message, .text-danger').first().text()
  );
  if (dangerText && dangerText.length > 2) {
    return { isError: true, message: dangerText };
  }

  // 2. فحص تنبيهات النجاح الصريحة
  const successText = cleanText($('.alert-success, .success-message').first().text());
  if (successText && successText.length > 2) {
    return { isError: false, message: successText };
  }

  // 3. فحص أي عنصر تنبيه عام (.alert / .alert-warning / .alert-info)
  const generalAlert = cleanText($('.alert, .alert-warning, .alert-info').first().text());
  if (generalAlert && generalAlert.length > 2) {
    const hasErrWord = ERROR_KEYWORDS.some((kw) => generalAlert.includes(kw));
    return { isError: hasErrWord, message: generalAlert };
  }

  // 4. فحص النص الكامل كخطة احتياطية
  const bodyText = cleanText($('body').text() || html);
  for (const kw of ERROR_KEYWORDS) {
    if (bodyText.includes(kw)) {
      const idx = bodyText.indexOf(kw);
      const snippet = bodyText.slice(Math.max(0, idx - 20), Math.min(bodyText.length, idx + 120)).trim();
      return { isError: true, message: snippet || 'تعذر إتمام العملية بسبب قيود التسجيل الأكاديمي' };
    }
  }

  return { isError: false };
}

export class MutahClient {
  public static readonly BASE_URL = 'https://app.mutah.edu.jo/studreg';

  private static readonly DEFAULT_HEADERS: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
  };

  /**
   * تنفيذ fetch مع مهلة زمنية وإعادة محاولة ذكية للطلبات الآمنة (GET فقط)
   */
  private static async resilientFetch(
    url: string,
    init: RequestInit,
    options?: { timeoutMs?: number; retries?: number }
  ): Promise<Response> {
    const method = (init.method || 'GET').toUpperCase();
    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxRetries = method === 'GET' ? (options?.retries ?? 2) : 0;

    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
          const backoffMs = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
          await sleep(backoffMs);
          continue;
        }

        return response;
      } catch (err: any) {
        lastError = err;
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        if (attempt < maxRetries) {
          const backoffMs = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
          await sleep(backoffMs);
          continue;
        }
        throw new UpstreamError(
          isTimeout
            ? 'انتهت مهلة الاتصال بخادم جامعة مؤتة، يرجى المحاولة مرة أخرى'
            : 'تعذر الاتصال بخادم جامعة مؤتة، يرجى التحقق من الاتصال والمحاولة لاحقاً',
          isTimeout ? 504 : 502,
          true
        );
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new UpstreamError('تعذر الاتصال بخادم جامعة مؤتة', 502, true);
  }

  /**
   * دمج وحفظ كوكيز الخادم (بما فيها كوكيز Barracuda WAF: BNIS_* و BNES_*)
   */
  public static mergeCookies(oldCookies: string, setCookieHeaders: string[] | string | null): string {
    const cookieMap = new Map<string, string>();

    if (oldCookies) {
      oldCookies.split(';').forEach((c) => {
        const trimmed = c.trim();
        if (trimmed) {
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx > 0) {
            cookieMap.set(trimmed.substring(0, eqIdx).trim(), trimmed.substring(eqIdx + 1).trim());
          }
        }
      });
    }

    if (setCookieHeaders) {
      const headersArr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
      for (const header of headersArr) {
        const parts = header.split(';');
        const pair = parts[0]?.trim();
        if (pair) {
          const eqIdx = pair.indexOf('=');
          if (eqIdx > 0) {
            const key = pair.substring(0, eqIdx).trim();
            const val = pair.substring(eqIdx + 1).trim();
            cookieMap.set(key, val);
          }
        }
      }
    }

    return Array.from(cookieMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private static extractSetCookies(response: Response): string[] {
    return response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
  }

  private static resolveSafeInternalPath(relativeOrLocation: string): string | null {
    const trimmed = (relativeOrLocation || '').trim();
    if (!trimmed) return null;

    try {
      const url = new URL(trimmed, `${this.BASE_URL}/`);
      if (url.origin !== 'https://app.mutah.edu.jo' || !url.pathname.startsWith('/studreg/')) {
        return null;
      }
      const rel = url.pathname.slice('/studreg/'.length) + url.search;
      if (!rel || rel.includes('..') || rel.includes('\\')) return null;
      return rel;
    } catch {
      return null;
    }
  }

  /**
   * جلب صفحة تسجيل الدخول للحصول على الكوكيز المبدئية ورمز الـ CSRF
   */
  public static async getInitialSession(): Promise<{
    cookies: string;
    csrfToken: string;
    timestamp: number;
  }> {
    const url = `${this.BASE_URL}/`;
    const response = await this.resilientFetch(url, {
      method: 'GET',
      headers: this.DEFAULT_HEADERS,
      redirect: 'manual',
    });

    const mergedCookies = this.mergeCookies('', this.extractSetCookies(response));
    const html = await response.text();
    const match = html.match(/name=["']csrf_token["']\s+value=["']([^"']+)["']/i);
    const csrfToken = match ? match[1] : '';

    return {
      cookies: mergedCookies,
      csrfToken,
      timestamp: Date.now(),
    };
  }

  /**
   * جلب صورة الـ CAPTCHA بنفس كوكيز الجلسة
   */
  public static async fetchCaptchaImage(
    cookies: string,
    ts: number
  ): Promise<{
    buffer: ArrayBuffer;
    contentType: string;
    updatedCookies: string;
  }> {
    const url = `${this.BASE_URL}/captchaImage?ts=${ts}`;
    const response = await this.resilientFetch(url, {
      method: 'GET',
      headers: {
        ...this.DEFAULT_HEADERS,
        Referer: `${this.BASE_URL}/`,
        Cookie: cookies,
      },
    });

    const updatedCookies = this.mergeCookies(cookies, this.extractSetCookies(response));
    const contentType = response.headers.get('content-type') || 'image/png';
    const buffer = await response.arrayBuffer();

    return {
      buffer,
      contentType,
      updatedCookies,
    };
  }

  /**
   * محاولة تسجيل الدخول عبر إرسال الطلب إلى /studreg/logprog
   */
  public static async submitLogin(params: {
    studentId: string;
    password: string;
    captchaInput: string;
    csrfToken: string;
    cookies: string;
  }): Promise<LoginResult> {
    const url = `${this.BASE_URL}/logprog`;
    const submitTimestamp = Date.now().toString();

    const formData = new URLSearchParams();
    formData.append('csrf_token', params.csrfToken);
    formData.append('submit_timestamp', submitTimestamp);
    formData.append('pstudnum', params.studentId);
    formData.append('pstudpass', params.password);
    formData.append('captcha_input', params.captchaInput);
    formData.append('logon', 'دخول');

    const response = await this.resilientFetch(
      url,
      {
        method: 'POST',
        headers: {
          ...this.DEFAULT_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://app.mutah.edu.jo',
          Referer: `${this.BASE_URL}/`,
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1',
          Cookie: params.cookies,
        },
        body: formData.toString(),
        redirect: 'manual',
      },
      { timeoutMs: 15_000, retries: 0 }
    );

    const updatedCookies = this.mergeCookies(params.cookies, this.extractSetCookies(response));
    const status = response.status;
    const location = response.headers.get('location') || '';
    const bodyText = await response.text();

    const isRedirectToApp =
      status === 302 &&
      !location.includes('logscreen') &&
      !location.includes('error') &&
      !location.includes('login');

    if (
      isRedirectToApp ||
      location.includes('dashboard') ||
      location.includes('regmenu') ||
      location.includes('main') ||
      bodyText.includes('dashboard.jsp') ||
      bodyText.includes('regmenu.jsp')
    ) {
      return {
        success: true,
        cookies: updatedCookies,
      };
    }

    if (bodyText.includes('رمز التحقق') || location.includes('captcha')) {
      return {
        success: false,
        error: 'رمز التحقق (CAPTCHA) غير صحيح، يرجى المحاولة مرة أخرى',
        cookies: updatedCookies,
      };
    }

    if (bodyText.includes('كلمة المرور') || bodyText.includes('الرقم الجامعي')) {
      return {
        success: false,
        error: 'الرقم الجامعي أو كلمة المرور غير صحيحة',
        cookies: updatedCookies,
      };
    }

    if (location.includes('logscreen') || location.includes('login')) {
      return {
        success: false,
        error: 'فشل تسجيل الدخول، تأكد من صحة بياناتك ورمز التحقق',
        cookies: updatedCookies,
      };
    }

    return {
      success: false,
      error: 'لم تتم المصادقة بنجاح، يرجى إعادة المحاولة',
      cookies: updatedCookies,
    };
  }

  /**
   * جلب أي صفحة داخلية محمية بعد المصادقة مع حماية SSRF وإعادة محاولة ذكية
   */
  public static async fetchProtectedPage(
    relativePath: string,
    cookies: string
  ): Promise<{ html: string; updatedCookies: string }> {
    const cleanPath = relativePath.replace(/^\/+/, '');
    if (!cleanPath || cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\')) {
      throw new UpstreamError('مسار غير صالح للطلب', 400);
    }
    const targetUrl = new URL(cleanPath, `${this.BASE_URL}/`);
    if (targetUrl.origin !== 'https://app.mutah.edu.jo' || !targetUrl.pathname.startsWith('/studreg/')) {
      throw new UpstreamError('مسار خارج نطاق البوابة المسموح', 400);
    }

    const response = await this.resilientFetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        ...this.DEFAULT_HEADERS,
        Referer: `${this.BASE_URL}/dashboard.jsp`,
        Cookie: cookies,
      },
      redirect: 'manual',
    });

    const updatedCookies = this.mergeCookies(cookies, this.extractSetCookies(response));
    const location = response.headers.get('location') || '';

    if (
      response.status === 302 &&
      (location.includes('session_expired') || location.includes('logscreen') || location.includes('login'))
    ) {
      throw new SessionExpiredError();
    }

    const html = await response.text();

    if (
      html.includes('session_expired') ||
      (html.includes('تسجيل الدخول - جامعة مؤتة') && !relativePath.includes('log'))
    ) {
      throw new SessionExpiredError();
    }

    if (!response.ok && response.status !== 302) {
      throw new UpstreamError(
        `فشل الاتصال بالخادم الأصلي (رمز الرد: ${response.status})`,
        response.status,
        RETRYABLE_STATUSES.has(response.status)
      );
    }

    return { html, updatedCookies };
  }

  /**
   * تنفيذ عملية إضافة (1) أو سحب (2) مادة دراسية مع تحليل دقيق للرد أو صفحة التوجيه
   */
  public static async executeRegistrationAction(params: {
    action: 'add' | 'drop';
    courseNumber: string;
    section: string;
    csrfToken: string;
    cookies: string;
    redirectPage?: string;
  }): Promise<MutationResult> {
    const url = `${this.BASE_URL}/regist`;
    const formData = new URLSearchParams();
    formData.append('csrf_token', params.csrfToken);
    formData.append('psub_number', params.courseNumber);
    formData.append('psection', params.section);
    formData.append('PCHOICE', params.action === 'add' ? '1' : '2');
    formData.append('redirect_page', params.redirectPage || 'registplan.jsp');

    const response = await this.resilientFetch(
      url,
      {
        method: 'POST',
        headers: {
          ...this.DEFAULT_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://app.mutah.edu.jo',
          Referer: `${this.BASE_URL}/${params.redirectPage || 'registplan.jsp'}`,
          Cookie: params.cookies,
        },
        body: formData.toString(),
        redirect: 'manual',
      },
      { timeoutMs: 15_000, retries: 0 }
    );

    let updatedCookies = this.mergeCookies(params.cookies, this.extractSetCookies(response));
    const location = response.headers.get('location') || '';

    if (
      response.status === 302 &&
      (location.includes('session_expired') || location.includes('logscreen') || location.includes('login'))
    ) {
      throw new SessionExpiredError();
    }

    let html = await response.text();

    // إذا قام الخادم بالتوجيه لصفحة داخلية بعد POST (نمط PRG)، نجلبها لقراءة رسالة التنبيه الحقيقية
    if (response.status === 302 && location) {
      const safeNextPath = this.resolveSafeInternalPath(location);
      if (safeNextPath) {
        const followUp = await this.fetchProtectedPage(safeNextPath, updatedCookies);
        html = followUp.html;
        updatedCookies = followUp.updatedCookies;
      }
    }

    const feedback = extractUpstreamFeedback(html);
    if (feedback.isError) {
      return {
        success: false,
        message: feedback.message || 'تعذر إتمام العملية بسبب قيود التسجيل الأكاديمي',
        updatedCookies,
      };
    }

    return {
      success: true,
      message:
        feedback.message ||
        (params.action === 'add' ? 'تم تسجيل المادة بنجاح' : 'تم سحب المادة بنجاح'),
      updatedCookies,
    };
  }

  /**
   * تنفيذ طلب توسعة شعبة (إرسال طلب جديد 1 أو إلغاء طلب 2) مع قراءة رسالة الخادم الفعلية
   */
  public static async executeExpansionAction(params: {
    action: 'create' | 'cancel';
    courseNumber: string;
    section: string;
    csrfToken: string;
    cookies: string;
  }): Promise<MutationResult> {
    const url = `${this.BASE_URL}/openReq`;
    const formData = new URLSearchParams();
    formData.append('csrf_token', params.csrfToken);
    formData.append('psub_number', params.courseNumber);
    formData.append('psection', params.section);
    formData.append('PCHOICE', params.action === 'create' ? '1' : '2');

    const response = await this.resilientFetch(
      url,
      {
        method: 'POST',
        headers: {
          ...this.DEFAULT_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://app.mutah.edu.jo',
          Referer: `${this.BASE_URL}/expandsection.jsp`,
          Cookie: params.cookies,
        },
        body: formData.toString(),
        redirect: 'manual',
      },
      { timeoutMs: 15_000, retries: 0 }
    );

    let updatedCookies = this.mergeCookies(params.cookies, this.extractSetCookies(response));
    const location = response.headers.get('location') || '';

    if (
      response.status === 302 &&
      (location.includes('session_expired') || location.includes('logscreen') || location.includes('login'))
    ) {
      throw new SessionExpiredError();
    }

    let html = await response.text();

    if (response.status === 302 && location) {
      const safeNextPath = this.resolveSafeInternalPath(location);
      if (safeNextPath) {
        const followUp = await this.fetchProtectedPage(safeNextPath, updatedCookies);
        html = followUp.html;
        updatedCookies = followUp.updatedCookies;
      }
    }

    const feedback = extractUpstreamFeedback(html);
    if (feedback.isError) {
      return {
        success: false,
        message: feedback.message || 'تعذر إتمام طلب التوسعة',
        updatedCookies,
      };
    }

    return {
      success: true,
      message:
        feedback.message ||
        (params.action === 'create'
          ? 'تم إرسال طلب توسعة الشعبة بنجاح'
          : 'تم إلغاء طلب توسعة الشعبة بنجاح'),
      updatedCookies,
    };
  }

  /**
   * تسجيل الخروج وإبطال الجلسة على خادم الجامعة الأصلي
   */
  public static async logout(cookies: string): Promise<void> {
    try {
      await this.resilientFetch(
        `${this.BASE_URL}/logout.jsp`,
        {
          method: 'GET',
          headers: {
            ...this.DEFAULT_HEADERS,
            Cookie: cookies,
            Referer: `${this.BASE_URL}/dashboard.jsp`,
          },
          redirect: 'manual',
        },
        { timeoutMs: 5_000, retries: 0 }
      );
    } catch (e) {
      console.error('Error logging out from upstream server:', e);
    }
  }
}
