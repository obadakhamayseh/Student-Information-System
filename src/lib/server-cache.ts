/**
 * Smart Server-Side In-Memory LRU Cache with Stale-While-Error & In-Flight Deduplication
 *
 * - LRU eviction (bounded memory)
 * - Soft TTL (fresh) + Stale TTL (fallback when upstream is unavailable)
 * - In-flight request coalescing (prevents duplicate concurrent upstream calls)
 * - Strict per-student keying (`studentId:resource`)
 */

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
  staleTtl: number;
}

export interface CacheLookup<T> {
  data: T;
  fetchedAt: number;
  ageMs: number;
  isStale: boolean;
}

const MAX_CACHE_ENTRIES = 500;
const DEFAULT_STALE_MULTIPLIER = 6;
const MIN_STALE_TTL_MS = 15 * 60 * 1000; // 15 دقيقة كحد أدنى للرجوع عند تعطل الخادم

const cache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

// تنظيف دوري كل 5 دقائق لإزالة المدخلات التي تجاوزت مدة الـ Stale
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (now - entry.timestamp > entry.staleTtl) {
      cache.delete(key);
    }
  }
}, 5 * 60 * 1000);

if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

function touchLru(key: string, entry: CacheEntry<unknown>): void {
  cache.delete(key);
  cache.set(key, entry);
}

function evictIfNeeded(): void {
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

export const ServerCache = {
  /**
   * جلب قيمة حديثة (Fresh فقط) — متوافق مع الاستدعاءات السابقة
   */
  get<T>(key: string): T | null {
    const lookup = this.getEntry<T>(key);
    if (!lookup || lookup.isStale) return null;
    return lookup.data;
  },

  /**
   * جلب القيمة مع البيانات الوصفية (بما في ذلك البيانات القديمة الصالحة كـ Stale Fallback)
   */
  getEntry<T>(key: string): CacheLookup<T> | null {
    const entry = cache.get(key) as CacheEntry<T> | undefined;
    if (!entry) return null;

    const ageMs = Date.now() - entry.timestamp;
    if (ageMs > entry.staleTtl) {
      cache.delete(key);
      return null;
    }

    touchLru(key, entry);
    return {
      data: entry.data,
      fetchedAt: entry.timestamp,
      ageMs,
      isStale: ageMs > entry.ttl,
    };
  },

  /**
   * جلب آخر نسخة مخزنة حتى لو انتهى TTL الخاص بها (للاستخدام عند تعطل خادم الجامعة)
   */
  getStale<T>(key: string): CacheLookup<T> | null {
    return this.getEntry<T>(key);
  },

  /**
   * حفظ قيمة في الكاش مع مدة Fresh ومدة Stale احتياطية
   */
  set<T>(key: string, data: T, ttlMs: number, staleTtlMs?: number): void {
    const effectiveStaleTtl = Math.max(
      staleTtlMs ?? ttlMs * DEFAULT_STALE_MULTIPLIER,
      ttlMs,
      MIN_STALE_TTL_MS
    );
    cache.delete(key);
    cache.set(key, {
      data,
      timestamp: Date.now(),
      ttl: ttlMs,
      staleTtl: effectiveStaleTtl,
    });
    evictIfNeeded();
  },

  /**
   * دمج الطلبات المتزامنة (In-Flight Request Coalescing):
   * إذا وُجد طلب جارٍ بنفس المفتاح، تتشارك جميع الطلبات المتزامنة نفس الـ Promise
   */
  async dedupe<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const existing = inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }

    const promise = Promise.resolve()
      .then(fetcher)
      .finally(() => {
        if (inFlight.get(key) === promise) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, promise);
    return promise;
  },

  /**
   * حذف قيمة واحدة
   */
  delete(key: string): void {
    cache.delete(key);
    inFlight.delete(key);
  },

  /**
   * حذف كل مدخلات جلسة طالب معين (عند تسجيل الخروج أو تعديل التسجيل)
   */
  invalidateSession(studentId: string): void {
    const prefix = `${studentId}:`;
    for (const key of cache.keys()) {
      if (key.startsWith(prefix)) {
        cache.delete(key);
      }
    }
    for (const key of inFlight.keys()) {
      if (key.startsWith(prefix)) {
        inFlight.delete(key);
      }
    }
  },

  /**
   * مسح الكاش بالكامل (للاختبارات فقط أو الصيانة)
   */
  clearAll(): void {
    cache.clear();
    inFlight.clear();
  },

  /**
   * بناء مفتاح الكاش
   */
  key(studentId: string, resource: string): string {
    return `${studentId}:${resource}`;
  },

  /**
   * حجم الكاش الحالي (للمراقبة والاختبارات)
   */
  size(): number {
    return cache.size;
  },
};

// مدد الكاش لكل resource (بالميلي ثانية)
export const CACHE_TTL = {
  DASHBOARD: 3 * 60 * 1000,     // 3 دقائق
  GRADES: 10 * 60 * 1000,       // 10 دقائق
  PLAN: 10 * 60 * 1000,         // 10 دقائق
  SCHEDULE: 3 * 60 * 1000,      // 3 دقائق
  EXAMS: 10 * 60 * 1000,        // 10 دقائق
  REGISTRATION: 2 * 60 * 1000,  // دقيقتان
  ADVISING: 10 * 60 * 1000,     // 10 دقائق (توصيات وأولوية الإرشاد)
  RAW_HTML: 2 * 60 * 1000,      // دقيقتان لصفحات HTML المشتركة بين المسارات
};
