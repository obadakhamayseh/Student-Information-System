import * as cheerio from 'cheerio';
import { MutahClient, UpstreamError } from '@/lib/upstream/client';

/**
 * Resilient BFF Client for Mutah University Electronic Academic Advising Portal
 * Target: https://eportal.mutah.edu.jo/advising_app/
 *
 * - Pure SSR PHP session (PHPSESSID + Barracuda WAF BNES_* and BNIS_*)
 * - Zero CAPTCHA
 * - Timeout + retry on transient GET errors
 * - Strict SSRF protection scoped to /advising_app/
 */

export class AdvisingSessionExpiredError extends Error {
  constructor(message = 'انتهت صلاحية جلسة نظام الإرشاد الأكاديمي، يرجى إعادة الربط') {
    super(message);
    this.name = 'AdvisingSessionExpiredError';
  }
}

export interface AdvisingLoginResult {
  success: boolean;
  cookies: string;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AdvisingClient {
  public static readonly BASE_URL = 'https://eportal.mutah.edu.jo/advising_app';

  private static readonly DEFAULT_HEADERS: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
  };

  private static extractSetCookies(response: Response): string[] {
    return response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
  }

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
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
          await sleep(300 * Math.pow(2, attempt) + Math.floor(Math.random() * 120));
          continue;
        }
        return res;
      } catch (err: any) {
        lastError = err;
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        if (attempt < maxRetries) {
          await sleep(300 * Math.pow(2, attempt) + Math.floor(Math.random() * 120));
          continue;
        }
        throw new UpstreamError(
          isTimeout
            ? 'انتهت مهلة الاتصال بنظام الإرشاد الأكاديمي، يرجى المحاولة لاحقاً'
            : 'تعذر الاتصال بنظام الإرشاد الأكاديمي (eportal.mutah.edu.jo)',
          isTimeout ? 504 : 502,
          true
        );
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new UpstreamError('تعذر الاتصال بنظام الإرشاد الأكاديمي', 502, true);
  }

  /**
   * تسجيل الدخول إلى نظام الإرشاد الأكاديمي (الرقم الجامعي + كلمة المرور / الرقم الوطني)
   */
  public static async login(params: {
    studentId: string;
    password: string;
  }): Promise<AdvisingLoginResult> {
    // 1. جلب صفحة الدخول للحصول على كوكيز PHPSESSID و Barracuda WAF الأولية
    const initRes = await this.resilientFetch(`${this.BASE_URL}/login.php`, {
      method: 'GET',
      headers: this.DEFAULT_HEADERS,
      redirect: 'manual',
    });

    const initialCookies = MutahClient.mergeCookies('', this.extractSetCookies(initRes));

    // 2. إرسال بيانات الدخول إلى login_process.php
    const formData = new URLSearchParams();
    formData.append('stud_num', params.studentId.trim());
    formData.append('password', params.password);

    const loginRes = await this.resilientFetch(
      `${this.BASE_URL}/login_process.php`,
      {
        method: 'POST',
        headers: {
          ...this.DEFAULT_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://eportal.mutah.edu.jo',
          Referer: `${this.BASE_URL}/login.php`,
          ...(initialCookies ? { Cookie: initialCookies } : {}),
        },
        body: formData.toString(),
        redirect: 'manual',
      },
      { timeoutMs: 15_000, retries: 0 }
    );

    const updatedCookies = MutahClient.mergeCookies(
      initialCookies,
      this.extractSetCookies(loginRes)
    );
    const status = loginRes.status;
    const location = loginRes.headers.get('location') || '';
    const bodyText = await loginRes.text();

    if (
      (status === 302 && location.includes('advising.php')) ||
      bodyText.includes('المواد الموصى بتسجيلها')
    ) {
      return {
        success: true,
        cookies: updatedCookies,
      };
    }

    // استخراج رسالة الخطأ إن أُعيد التوجيه لصفحة الدخول
    let errorMessage = 'الرقم الجامعي أو كلمة المرور (الرقم الوطني) غير صحيحة';
    if (status === 302 && location.includes('login.php')) {
      try {
        const errRes = await this.resilientFetch(`${this.BASE_URL}/login.php`, {
          method: 'GET',
          headers: {
            ...this.DEFAULT_HEADERS,
            Cookie: updatedCookies,
          },
          redirect: 'manual',
        });
        const errHtml = await errRes.text();
        const $ = cheerio.load(errHtml);
        const errText = $('.error').first().text().replace(/\s+/g, ' ').trim();
        if (errText) errorMessage = errText;
      } catch {
        // fallback message
      }
    }

    return {
      success: false,
      cookies: updatedCookies,
      error: errorMessage,
    };
  }

  /**
   * جلب صفحة محمية داخل /advising_app/ (مثل advising.php أو roadmap.php)
   */
  public static async fetchPage(
    relativePath: string,
    cookies: string
  ): Promise<{ html: string; updatedCookies: string }> {
    const cleanPath = relativePath.replace(/^\/+/, '');
    if (!cleanPath || cleanPath.includes('..') || cleanPath.includes('://') || cleanPath.includes('\\')) {
      throw new UpstreamError('مسار غير صالح لنظام الإرشاد', 400);
    }

    const targetUrl = new URL(cleanPath, `${this.BASE_URL}/`);
    if (
      targetUrl.origin !== 'https://eportal.mutah.edu.jo' ||
      !targetUrl.pathname.startsWith('/advising_app/')
    ) {
      throw new UpstreamError('مسار خارج نطاق نظام الإرشاد الأكاديمي', 400);
    }

    const response = await this.resilientFetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        ...this.DEFAULT_HEADERS,
        Referer: `${this.BASE_URL}/advising.php`,
        Cookie: cookies,
      },
      redirect: 'manual',
    });

    const updatedCookies = MutahClient.mergeCookies(cookies, this.extractSetCookies(response));
    const location = response.headers.get('location') || '';

    if (response.status === 302 && location.includes('login.php')) {
      throw new AdvisingSessionExpiredError();
    }

    const html = await response.text();

    if (
      html.includes('login_process.php') ||
      html.includes('تسجيل دخول الطالب - الإرشاد الأكاديمي')
    ) {
      throw new AdvisingSessionExpiredError();
    }

    if (!response.ok && response.status !== 302) {
      throw new UpstreamError(
        `فشل جلب بيانات الإرشاد الأكاديمي (رمز الرد: ${response.status})`,
        response.status,
        RETRYABLE_STATUSES.has(response.status)
      );
    }

    return { html, updatedCookies };
  }

  /**
   * إنهاء جلسة الإرشاد الأكاديمي على الخادم الأصلي
   */
  public static async logout(cookies: string): Promise<void> {
    try {
      await this.resilientFetch(
        `${this.BASE_URL}/logout.php`,
        {
          method: 'GET',
          headers: {
            ...this.DEFAULT_HEADERS,
            Cookie: cookies,
          },
          redirect: 'manual',
        },
        { timeoutMs: 5_000, retries: 0 }
      );
    } catch {
      // best-effort logout
    }
  }
}
