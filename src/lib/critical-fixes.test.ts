import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { ServerCache } from '@/lib/server-cache';
import { MutahClient, SessionExpiredError, UpstreamError } from '@/lib/upstream/client';

const mockSession = {
  isLoggedIn: true,
  studentId: '120242222083',
  studentName: 'طالب تجريبي',
  cookies: 'JSESSIONID=old_cookie',
  tempCookies: undefined as string | undefined,
  csrfToken: undefined as string | undefined,
  loginTime: Date.now(),
  save: vi.fn(async () => {}),
  destroy: vi.fn(() => {}),
};

vi.mock('@/lib/session', () => ({
  getSession: vi.fn(async () => mockSession),
}));

import { POST as registrationActionPost } from '@/app/api/registration/action/route';
import { POST as expansionPost } from '@/app/api/registration/expansion/route';
import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as scheduleGet } from '@/app/api/schedule/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';

describe('Critical Bug & Security Regression Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    ServerCache.clearAll();
    mockSession.isLoggedIn = true;
    mockSession.studentId = '120242222083';
    mockSession.cookies = 'JSESSIONID=old_cookie';
    mockSession.save.mockClear();
    mockSession.destroy.mockClear();
  });

  it('rejects invalid actions on /api/registration/action so expansion calls never trigger course drops', async () => {
    const spy = vi.spyOn(MutahClient, 'executeRegistrationAction');
    const req = new Request('http://localhost/api/registration/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'expand',
        courseNumber: '2211362',
        section: '2',
        csrfToken: 'tok123',
      }),
    });

    const res = await registrationActionPost(req);
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('strips updatedCookies from /api/registration/action response and invalidates student cache', async () => {
    ServerCache.set(ServerCache.key('120242222083', 'dashboard'), { cached: true }, 60_000);
    ServerCache.set(ServerCache.key('999999999999', 'dashboard'), { otherStudent: true }, 60_000);

    vi.spyOn(MutahClient, 'executeRegistrationAction').mockResolvedValue({
      success: true,
      message: 'تم تسجيل المادة بنجاح',
      updatedCookies: 'JSESSIONID=super_secret_cookie; BNIS_X=123',
    });

    const req = new Request('http://localhost/api/registration/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add',
        courseNumber: '2211362',
        section: '2',
        csrfToken: 'tok123',
      }),
    });

    const res = await registrationActionPost(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.updatedCookies).toBeUndefined();
    expect(ServerCache.get(ServerCache.key('120242222083', 'dashboard'))).toBeNull();
    expect(ServerCache.get(ServerCache.key('999999999999', 'dashboard'))).toEqual({ otherStudent: true });
  });

  it('validates action and strips updatedCookies on /api/registration/expansion', async () => {
    const spy = vi.spyOn(MutahClient, 'executeExpansionAction');

    const badReq = new Request('http://localhost/api/registration/expansion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'invalid_action',
        courseNumber: '2211362',
        section: '2',
        csrfToken: 'tok123',
      }),
    });
    const badRes = await expansionPost(badReq);
    expect(badRes.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();

    spy.mockResolvedValue({
      success: true,
      message: 'تم إرسال طلب توسعة الشعبة بنجاح',
      updatedCookies: 'JSESSIONID=secret_exp_cookie',
    });

    const goodReq = new Request('http://localhost/api/registration/expansion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        courseNumber: '2211362',
        section: '2',
        csrfToken: 'tok123',
      }),
    });
    const goodRes = await expansionPost(goodReq);
    const goodJson = await goodRes.json();

    expect(goodRes.status).toBe(200);
    expect(goodJson.success).toBe(true);
    expect(goodJson.updatedCookies).toBeUndefined();
  });

  it('returns 401 SESSION_EXPIRED on /api/dashboard when upstream session expires', async () => {
    vi.spyOn(MutahClient, 'fetchProtectedPage').mockRejectedValue(new SessionExpiredError());

    const res = await dashboardGet(new Request('http://localhost/api/dashboard?refresh=true'));
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.error).toBe('SESSION_EXPIRED');
    expect(mockSession.destroy).toHaveBeenCalledTimes(1);
  });

  it('fetches and parses exams in /api/schedule alongside weekly schedule', async () => {
    const fixturesDir = path.join(process.cwd(), 'fixtures/raw_pages');
    const dashHtml = fs.readFileSync(path.join(fixturesDir, 'dashboard.html'), 'utf8');
    const examHtml = fs.readFileSync(path.join(fixturesDir, 'examschedule.html'), 'utf8');

    vi.spyOn(MutahClient, 'fetchProtectedPage').mockImplementation(async (relativePath) => {
      if (relativePath === 'dashboard.jsp') {
        return { html: dashHtml, updatedCookies: 'JSESSIONID=old_cookie' };
      }
      if (relativePath === 'examschedule.jsp') {
        return { html: examHtml, updatedCookies: 'JSESSIONID=old_cookie' };
      }
      throw new Error(`Unexpected path: ${relativePath}`);
    });

    const { SubpClient } = await import('@/lib/upstream/subp.client');
    vi.spyOn(SubpClient, 'enrichCourses').mockImplementation(async (courses) => courses);

    const res = await scheduleGet(new Request('http://localhost/api/schedule?refresh=true'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.weeklySchedule.length).toBe(6);
    expect(json.exams.length).toBe(3);
    expect(json.exams[0].courseNumber).toBe('2211351');
  });

  it('only invalidates the logging-out student cache on /api/auth/logout', async () => {
    vi.spyOn(MutahClient, 'logout').mockResolvedValue();
    ServerCache.set(ServerCache.key('120242222083', 'grades'), { mine: true }, 60_000);
    ServerCache.set(ServerCache.key('120249999999', 'grades'), { other: true }, 60_000);

    const res = await logoutPost();
    expect(res.status).toBe(200);
    expect(ServerCache.get(ServerCache.key('120242222083', 'grades'))).toBeNull();
    expect(ServerCache.get(ServerCache.key('120249999999', 'grades'))).toEqual({ other: true });
  });

  it('blocks SSRF / path traversal paths in MutahClient.fetchProtectedPage', async () => {
    await expect(
      MutahClient.fetchProtectedPage('../admin/secret', 'JSESSIONID=1')
    ).rejects.toThrow(UpstreamError);

    await expect(
      MutahClient.fetchProtectedPage('https://evil.example.com/steal', 'JSESSIONID=1')
    ).rejects.toThrow(UpstreamError);
  });
});
