import * as cheerio from 'cheerio';
import https from 'node:https';

/**
 * Resilient ASP.NET WebForms client for Mutah Course Offerings (subp.mutah.edu.jo)
 * - Scoped HTTPS agent (never disables TLS verification globally)
 * - Automatic ViewState recovery on stale/invalid ASP.NET tokens
 * - In-flight request coalescing for tokens and course queries
 * - Bounded LRU offering cache + controlled concurrency pool for batch enrichment
 */

const subpHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
  maxSockets: 4,
});

function extractCookiePairs(setCookieHeader?: string | string[]): string {
  if (!setCookieHeader) return '';
  const items = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return items
    .map((entry) => entry.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

function subpRequest(options: {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}): Promise<{ html: string; cookies: string; statusCode: number }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      'https://subp.mutah.edu.jo/',
      {
        method: options.method,
        headers: options.headers,
        agent: subpHttpsAgent,
        timeout: options.timeoutMs ?? 10_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const html = Buffer.concat(chunks).toString('utf8');
          const cookies = extractCookiePairs(res.headers['set-cookie']);
          resolve({
            html,
            cookies,
            statusCode: res.statusCode || 0,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Subp request timed out'));
    });
    req.on('error', reject);

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

export interface SubpSectionInfo {
  college: string;
  courseNumber: string;
  courseName: string;
  section: string;
  instructor: string;
  capacity: number;
  enrolled: number;
  availableSeats: number;
  isFull: boolean;
  days: string;
  timeFrom: string;
  timeTo: string;
  room: string;
  notes: string;
}

interface SubpTokens {
  viewState: string;
  eventValidation: string;
  viewStateGen: string;
  cookies: string;
}

const MAX_OFFERING_CACHE = 300;
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 دقائق
const TOKEN_TTL_MS = 5 * 60 * 1000; // 5 دقائق
const ENRICH_CONCURRENCY = 2; // حد التوازي لمنع تضارب ViewState وتخفيف الضغط على الخادم

const offeringCache = new Map<string, { data: SubpSectionInfo[]; timestamp: number }>();
const inFlightSearches = new Map<string, Promise<SubpSectionInfo[]>>();
let inFlightTokenFetch: Promise<SubpTokens> | null = null;

let cachedTokens: SubpTokens | null = null;
let lastTokenTime = 0;

function setOfferingCache(key: string, data: SubpSectionInfo[]): void {
  offeringCache.delete(key);
  offeringCache.set(key, { data, timestamp: Date.now() });
  while (offeringCache.size > MAX_OFFERING_CACHE) {
    const oldest = offeringCache.keys().next().value;
    if (oldest === undefined) break;
    offeringCache.delete(oldest);
  }
}

function isViewStateError(html: string, statusCode: number): boolean {
  if (statusCode >= 500 || statusCode === 400) return true;
  if (!html) return true;
  return (
    html.includes('Validation of viewstate MAC failed') ||
    html.includes('Invalid postback or callback argument') ||
    html.includes('Server Error in') ||
    html.includes('Runtime Error')
  );
}

export class SubpClient {
  private static BASE_URL = 'https://subp.mutah.edu.jo/';

  public static clearCache(): void {
    offeringCache.clear();
    inFlightSearches.clear();
    cachedTokens = null;
    lastTokenTime = 0;
  }

  private static invalidateTokens(): void {
    cachedTokens = null;
    lastTokenTime = 0;
  }

  /**
   * جلب رموز ASP.NET ViewState مع دمج الطلبات المتزامنة (In-Flight Deduplication)
   */
  private static async getTokens(forceFresh = false): Promise<SubpTokens> {
    const now = Date.now();
    if (!forceFresh && cachedTokens && cachedTokens.viewState && now - lastTokenTime < TOKEN_TTL_MS) {
      return cachedTokens;
    }

    if (inFlightTokenFetch) {
      return inFlightTokenFetch;
    }

    inFlightTokenFetch = (async () => {
      const res = await subpRequest({
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
        },
      });

      const $ = cheerio.load(res.html);
      const tokens: SubpTokens = {
        viewState: String($('input[name="__VIEWSTATE"]').val() || ''),
        eventValidation: String($('input[name="__EVENTVALIDATION"]').val() || ''),
        viewStateGen: String($('input[name="__VIEWSTATEGENERATOR"]').val() || ''),
        cookies: res.cookies,
      };

      cachedTokens = tokens;
      lastTokenTime = Date.now();
      return tokens;
    })().finally(() => {
      inFlightTokenFetch = null;
    });

    return inFlightTokenFetch;
  }

  private static async executeCourseQuery(
    cleanCode: string,
    cleanSec: string,
    tokens: SubpTokens
  ): Promise<{ results: SubpSectionInfo[]; viewStateInvalid: boolean }> {
    const body = new URLSearchParams();
    body.append('__VIEWSTATE', tokens.viewState);
    body.append('__VIEWSTATEGENERATOR', tokens.viewStateGen);
    body.append('__EVENTVALIDATION', tokens.eventValidation);
    body.append('lstSearchCol', '0');
    body.append('txtSearchSubID', cleanCode);
    body.append('txtSearchSubName', '');
    body.append('txtSearchSection', cleanSec);
    body.append('txtSearchTeacher', '');
    body.append('ImageButton1.x', '10');
    body.append('ImageButton1.y', '10');

    const bodyStr = body.toString();
    const searchRes = await subpRequest({
      method: 'POST',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(bodyStr).toString(),
        Origin: 'https://subp.mutah.edu.jo',
        Referer: this.BASE_URL,
        ...(tokens.cookies ? { Cookie: tokens.cookies } : {}),
      },
      body: bodyStr,
    });

    if (isViewStateError(searchRes.html, searchRes.statusCode)) {
      return { results: [], viewStateInvalid: true };
    }

    const $ = cheerio.load(searchRes.html);

    const newVs = $('input[name="__VIEWSTATE"]').val();
    const newEv = $('input[name="__EVENTVALIDATION"]').val();
    const newGen = $('input[name="__VIEWSTATEGENERATOR"]').val();
    if (newVs && newEv) {
      cachedTokens = {
        viewState: String(newVs),
        eventValidation: String(newEv),
        viewStateGen: String(newGen || tokens.viewStateGen),
        cookies: searchRes.cookies || tokens.cookies,
      };
      lastTokenTime = Date.now();
    }

    const results: SubpSectionInfo[] = [];
    const table = $('table#GridView1');

    table
      .find('tr')
      .slice(1)
      .each((_, tr) => {
        const tds = $(tr)
          .find('td')
          .map((__, el) => $(el).text().trim())
          .get();

        if (tds.length >= 11) {
          const capacity = parseInt(tds[5], 10) || 0;
          const enrolled = parseInt(tds[6], 10) || 0;
          const availableSeats = Math.max(0, capacity - enrolled);

          results.push({
            college: tds[0],
            courseNumber: tds[1],
            courseName: tds[2],
            section: tds[3],
            instructor: tds[4],
            capacity,
            enrolled,
            availableSeats,
            isFull: availableSeats <= 0,
            days: tds[7],
            timeFrom: tds[8],
            timeTo: tds[9],
            room: tds[10],
            notes: tds[11] || '',
          });
        }
      });

    return { results, viewStateInvalid: false };
  }

  /**
   * البحث عن مادة أو شعبة في جريدة المواد مع تجديد تلقائي لـ ViewState ودمج الطلبات المتزامنة
   */
  public static async searchCourse(
    courseNumber: string,
    section?: string,
    forceRefresh = false
  ): Promise<SubpSectionInfo[]> {
    const cleanCode = (courseNumber || '').trim();
    const cleanSec = (section || '').trim();
    if (!cleanCode) return [];

    const cacheKey = `${cleanCode}_${cleanSec}`;
    const cached = offeringCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const existing = inFlightSearches.get(cacheKey);
    if (existing) {
      return existing;
    }

    const task = (async () => {
      try {
        const tokens = await this.getTokens(false);
        let queryResult = await this.executeCourseQuery(cleanCode, cleanSec, tokens);

        // تجديد تلقائي مرة واحدة إذا كانت رموز ASP.NET ViewState منتهية
        if (queryResult.viewStateInvalid) {
          this.invalidateTokens();
          const freshTokens = await this.getTokens(true);
          queryResult = await this.executeCourseQuery(cleanCode, cleanSec, freshTokens);
        }

        if (!queryResult.viewStateInvalid) {
          setOfferingCache(cacheKey, queryResult.results);
          return queryResult.results;
        }

        return cached?.data || [];
      } catch (error) {
        console.warn(`[SubpClient] Failed to search for course ${cleanCode}:`, error);
        return cached?.data || [];
      }
    })().finally(() => {
      inFlightSearches.delete(cacheKey);
    });

    inFlightSearches.set(cacheKey, task);
    return task;
  }

  /**
   * إثراء قائمة المواد بأسماء الدكاترة والقاعات مع تحديد التوازي (Concurrency Pool)
   */
  public static async enrichCourses<
    T extends {
      courseNumber: string;
      section?: string;
      room?: string;
      instructor?: string;
      capacity?: number;
      enrolled?: number;
    }
  >(courses: T[], forceRefresh = false): Promise<T[]> {
    if (!courses || courses.length === 0) return courses;

    const results: T[] = new Array(courses.length);
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < courses.length) {
        const idx = nextIndex++;
        const c = courses[idx];
        try {
          const sections = await this.searchCourse(c.courseNumber, c.section, forceRefresh);
          const match = sections.find((s) => !c.section || s.section === c.section) || sections[0];

          if (match) {
            results[idx] = {
              ...c,
              instructor: match.instructor || c.instructor || 'هيئة تدريس',
              room: match.room && match.room !== '*** **' ? match.room : c.room || 'IT',
              capacity: match.capacity || c.capacity,
              enrolled: match.enrolled || c.enrolled,
            };
            continue;
          }
        } catch {
          // الحفاظ على البيانات الحالية عند الفشل
        }
        results[idx] = c;
      }
    };

    const workerCount = Math.min(ENRICH_CONCURRENCY, courses.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }
}
