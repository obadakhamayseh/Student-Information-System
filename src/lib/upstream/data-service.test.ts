import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { ServerCache } from '@/lib/server-cache';
import { MutahClient, SessionExpiredError, UpstreamError } from '@/lib/upstream/client';
import { resolveCachedResource } from '@/lib/upstream/data-service';
import { parseDashboardHtml } from '@/lib/parsers/dashboard.parser';
import { inferNextSemesterName } from '@/lib/parsers/table-utils';

const mockSession = {
  isLoggedIn: true,
  studentId: '120242222083',
  studentName: 'عباده سالم',
  cookies: 'JSESSIONID=test_session',
  save: vi.fn(async () => {}),
  destroy: vi.fn(() => {}),
};

vi.mock('@/lib/session', () => ({
  getSession: vi.fn(async () => mockSession),
}));

import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as gradesGet } from '@/app/api/grades/route';
import { GET as scheduleGet } from '@/app/api/schedule/route';

describe('Smart Data Retrieval Engine', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    ServerCache.clearAll();
    mockSession.isLoggedIn = true;
    mockSession.studentId = '120242222083';
    mockSession.cookies = 'JSESSIONID=test_session';
    mockSession.save.mockClear();
    mockSession.destroy.mockClear();
  });

  it('coalesces concurrent in-flight requests into a single upstream call', async () => {
    let calls = 0;
    const loader = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 25));
      return { value: 42 };
    };

    const results = await Promise.all([
      ServerCache.dedupe('s1:test', loader),
      ServerCache.dedupe('s1:test', loader),
      ServerCache.dedupe('s1:test', loader),
      ServerCache.dedupe('s1:test', loader),
    ]);

    expect(calls).toBe(1);
    expect(results).toEqual([{ value: 42 }, { value: 42 }, { value: 42 }, { value: 42 }]);
  });

  it('falls back to stale cached data on transient UpstreamError (Stale-While-Error)', async () => {
    const key = ServerCache.key('120242222083', 'grades');
    // تخزين بيانات بمدة Fresh منتهية (-1ms) لكن ضمن مدة Stale
    ServerCache.set(key, { gpa: '80.73' }, -1, 60_000);

    const resolved = await resolveCachedResource({
      studentId: '120242222083',
      resource: 'grades',
      ttlMs: 60_000,
      loader: async () => {
        throw new UpstreamError('خادم الجامعة مزدحم حالياً', 503, true);
      },
    });

    expect(resolved.data).toEqual({ gpa: '80.73' });
    expect(resolved.meta.stale).toBe(true);
    expect(resolved.meta.warning).toBeTruthy();
  });

  it('never serves stale data when SessionExpiredError occurs', async () => {
    const key = ServerCache.key('120242222083', 'grades');
    ServerCache.set(key, { gpa: '80.73' }, -1, 60_000);

    await expect(
      resolveCachedResource({
        studentId: '120242222083',
        resource: 'grades',
        ttlMs: 60_000,
        loader: async () => {
          throw new SessionExpiredError();
        },
      })
    ).rejects.toThrow(SessionExpiredError);
  });

  it('warms grades cache from /api/dashboard and reuses dashboard in /api/schedule without redundant upstream calls', async () => {
    const fixturesDir = path.join(process.cwd(), 'fixtures/raw_pages');
    const dashHtml = fs.readFileSync(path.join(fixturesDir, 'dashboard.html'), 'utf8');
    const marksHtml = fs.readFileSync(path.join(fixturesDir, 'studmarks.html'), 'utf8');
    const examHtml = fs.readFileSync(path.join(fixturesDir, 'examschedule.html'), 'utf8');

    const fetchSpy = vi
      .spyOn(MutahClient, 'fetchProtectedPage')
      .mockImplementation(async (relativePath) => {
        if (relativePath === 'dashboard.jsp') return { html: dashHtml, updatedCookies: 'JSESSIONID=test_session' };
        if (relativePath === 'studmarks.jsp') return { html: marksHtml, updatedCookies: 'JSESSIONID=test_session' };
        if (relativePath === 'examschedule.jsp') return { html: examHtml, updatedCookies: 'JSESSIONID=test_session' };
        throw new Error(`Unexpected path: ${relativePath}`);
      });

    const { SubpClient } = await import('@/lib/upstream/subp.client');
    vi.spyOn(SubpClient, 'enrichCourses').mockImplementation(async (courses) =>
      courses.map((c) => ({ ...c, instructor: 'د. مدرس تجريبي' }))
    );

    // 1. طلب لوحة التحكم: يجلب dashboard.jsp + studmarks.jsp
    const dashRes = await dashboardGet(new Request('http://localhost/api/dashboard'));
    expect(dashRes.status).toBe(200);
    expect(dashRes.headers.get('X-Cache')).toBe('MISS');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 2. طلب العلامات مباشرة بعدها: يجب أن يضرب الكاش المسخّن دون أي طلب جديد للجامعة!
    const gradesRes = await gradesGet(new Request('http://localhost/api/grades'));
    expect(gradesRes.status).toBe(200);
    expect(gradesRes.headers.get('X-Cache')).toBe('HIT');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 3. طلب الجدول مباشرة بعدها: يعيد استخدام dashboard المخزّن ويجلب examschedule.jsp فقط!
    const schedRes = await scheduleGet(new Request('http://localhost/api/schedule'));
    const schedJson = await schedRes.json();
    expect(schedRes.status).toBe(200);
    expect(schedJson.exams.length).toBe(3);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy).toHaveBeenLastCalledWith('examschedule.jsp', 'JSESSIONID=test_session');
  });

  it('parses dashboard courses accurately even when table columns are reordered (header-driven mapping)', () => {
    const reorderedHtml = `
      <html><body>
        <table>
          <thead>
            <tr>
              <th>الأيام</th>
              <th>القاعة</th>
              <th>رقم المادة</th>
              <th>التوقيت</th>
              <th>اسم المادة</th>
              <th>الشعبة</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>ح،ث،خ</td>
              <td>IT 204</td>
              <td>2222364</td>
              <td>10:00-11:00</td>
              <td>التعلم الآلي والعميق</td>
              <td>3</td>
            </tr>
          </tbody>
        </table>
      </body></html>
    `;

    const parsed = parseDashboardHtml(reorderedHtml);
    expect(parsed.courses.length).toBe(1);
    expect(parsed.courses[0].courseNumber).toBe('2222364');
    expect(parsed.courses[0].courseName).toBe('التعلم الآلي والعميق');
    expect(parsed.courses[0].section).toBe('3');
    expect(parsed.courses[0].room).toBe('IT 204');
    expect(parsed.courses[0].time).toBe('10:00-11:00');
    expect(parsed.courses[0].days).toBe('ح،ث،خ');
  });

  it('infers next semester name dynamically from last graded semester', () => {
    expect(inferNextSemesterName('الفصل الصيفي 2025/2026')).toBe('الفصل الأول 2026/2027');
    expect(inferNextSemesterName('الفصل الأول 2026/2027')).toBe('الفصل الثاني 2026/2027');
    expect(inferNextSemesterName('الفصل الثاني 2026/2027')).toBe('الفصل الصيفي 2026/2027');
  });
});
