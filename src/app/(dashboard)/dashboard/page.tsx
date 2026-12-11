'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { DashboardData } from '@/lib/schemas/student.schema';
import type { AdvisingRecommendedCourse } from '@/lib/schemas/advising.schema';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentDateString, setCurrentDateString] = useState<string>('');
  const [advisingPreview, setAdvisingPreview] = useState<{
    connected: boolean;
    topCourses: AdvisingRecommendedCourse[];
  }>({ connected: false, topCourses: [] });

  const fetchDashboard = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/dashboard${isManualRefresh ? '?refresh=true' : ''}`);
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب بيانات لوحة التحكم من خادم الجامعة');
        return;
      }

      setData(json);
    } catch {
      setError('حدث خطأ في الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
    fetch('/api/advising?sections=false', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.connected && Array.isArray(json.recommendedCourses)) {
          setAdvisingPreview({
            connected: true,
            topCourses: json.recommendedCourses.slice(0, 3),
          });
        }
      })
      .catch(() => {
        // non-blocking optional preview
      });
    try {
      const formatted = new Date().toLocaleDateString('ar-JO', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      setCurrentDateString(formatted);
    } catch {
      setCurrentDateString('');
    }
  }, []);

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر تحميل لوحة التحكم"
        message={error}
        onRetry={() => fetchDashboard(true)}
      />
    );
  }

  const passedHrs = Number(data?.passedHours) || 0;
  const passedPercentage = Math.min(100, Math.round((passedHrs / 132) * 100));
  const remainingHrs = Math.max(0, 132 - passedHrs);
  const regHrs = Number(data?.registeredHours) || 0;
  const coursesList = data?.courses || [];

  const cumGpaNum = parseFloat(data?.cumulativeGpa || '0');
  const isOutOf100 = cumGpaNum > 4;
  const cumRating = isOutOf100
    ? cumGpaNum >= 84
      ? 'ممتاز'
      : cumGpaNum >= 76
      ? 'جيد جداً'
      : cumGpaNum >= 68
      ? 'جيد'
      : cumGpaNum >= 60
      ? 'مقبول'
      : 'ضعيف'
    : cumGpaNum >= 3.65
    ? 'ممتاز'
    : cumGpaNum >= 3.0
    ? 'جيد جداً'
    : cumGpaNum >= 2.5
    ? 'جيد'
    : cumGpaNum >= 2.0
    ? 'مقبول'
    : '—';

  const hasDueBalance = Boolean(data?.financialBalance?.includes('-'));
  const firstName = data?.studentName?.split(' ')[0] || 'طالب';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`مرحباً، ${firstName}`}
        description={[currentDateString, data?.college, data?.major].filter(Boolean).join(' • ')}
        badge={data?.currentSemester || 'الفصل الحالي'}
        actions={
          <>
            <button
              onClick={() => fetchDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span
                className={`material-symbols-outlined text-[16px] ${
                  refreshing ? 'animate-spin' : ''
                }`}
              >
                refresh
              </span>
              <span>{refreshing ? 'جارٍ التحديث...' : 'تحديث'}</span>
            </button>
            <Link
              href="/roadmap"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary-container transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">alt_route</span>
              <span>خريطة التخرج</span>
            </Link>
          </>
        }
      />

      {/* 4 Core KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="المعدل التراكمي (CGPA)"
          value={data?.cumulativeGpa || '0.00'}
          suffix={`/ ${isOutOf100 ? '100' : '4.00'}`}
          subtitle={`المعدل الفصلي: ${data?.semesterGpa || '0.00'}`}
          badge={cumRating}
          icon="workspace_premium"
          tone="primary"
          ltrValue
        />

        <StatCard
          label="ساعات النجاح المنجزة"
          value={passedHrs}
          suffix="ساعة معتمدة"
          progress={passedPercentage}
          subtitle={`نسبة الإنجاز ${passedPercentage}%`}
          badge={`متبقي ${remainingHrs} س.م`}
          icon="school"
          tone="teal"
        />

        <StatCard
          label="المساقات المسجلة حالياً"
          value={coursesList.length}
          suffix="مواد"
          subtitle={`${regHrs} ساعة معتمدة قيد الدراسة`}
          badge="مثبتة"
          icon="menu_book"
          tone="default"
        />

        <StatCard
          label="الرصيد المالي"
          value={data?.financialBalance || '0.00 د.أ'}
          subtitle={`الساعات المدفوعة: ${data?.paidHours || 0} س`}
          badge={hasDueBalance ? 'مستحق للدفع' : 'رصيد سليم'}
          icon="account_balance_wallet"
          tone={hasDueBalance ? 'rose' : 'teal'}
          ltrValue
        />
      </section>

      {/* Main Content: Registered Courses (8) + Academic Profile & Quick Links (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          <SectionCard
            title="المواد المسجلة في الفصل الحالي"
            subtitle="الجدول الأكاديمي المثبت في سجل الطالب"
            icon="calendar_month"
            noPadding
            headerRight={
              <StatusBadge variant="primary">
                {coursesList.length} مواد • {regHrs} ساعة
              </StatusBadge>
            }
            footer={
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  البيانات محدثة ومثراة من جريدة المواد الرسمية.
                </span>
                <Link
                  href="/schedule"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
                >
                  <span>الجدول والامتحانات</span>
                  <span className="material-symbols-outlined text-[16px]">chevron_left</span>
                </Link>
              </div>
            }
          >
            {coursesList.length === 0 ? (
              <EmptyState
                icon="event_busy"
                title="لا توجد مواد مسجلة حالياً"
                description="يمكنك الانتقال إلى بوابة التسجيل الإلكتروني لإضافة المواد المتاحة في خطتك."
                action={
                  <Link
                    href="/registration"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-container transition-colors"
                  >
                    <span>الذهاب للتسجيل الإلكتروني</span>
                  </Link>
                }
              />
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="sm:hidden divide-y divide-slate-100">
                  {coursesList.map((course, idx) => (
                    <div key={course.courseNumber || idx} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            {course.courseName}
                          </h3>
                          <div className="flex items-center gap-2 mt-1">
                            <span
                              className="text-[11px] font-mono tabular-nums text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded"
                              dir="ltr"
                            >
                              {course.courseNumber}
                            </span>
                            <span className="text-[11px] font-semibold text-primary">
                              شعبة {course.section || '1'}
                            </span>
                          </div>
                        </div>
                        <span
                          className="text-xs font-mono tabular-nums font-semibold text-slate-800 shrink-0"
                          dir="ltr"
                        >
                          {course.time || '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                        <span className="inline-flex items-center gap-1 truncate">
                          <span className="material-symbols-outlined text-[15px] text-slate-400">
                            location_on
                          </span>
                          {course.room || 'تُحدد لاحقاً'}
                        </span>
                        <span className="font-semibold text-teal-700 shrink-0">
                          {course.days || '—'}
                        </span>
                      </div>
                      {course.instructor && (
                        <div className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[14px] text-slate-400">
                            person
                          </span>
                          <span>{course.instructor}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                        <th className="py-3 px-5">المساق</th>
                        <th className="py-3 px-4">المدرس</th>
                        <th className="py-3 px-4">القاعة</th>
                        <th className="py-3 px-4">الأيام والوقت</th>
                        <th className="py-3 px-4 text-center">الشعبة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {coursesList.map((course, idx) => (
                        <tr
                          key={course.courseNumber || idx}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-5">
                            <p className="font-bold text-slate-900">{course.courseName}</p>
                            <p
                              className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5"
                              dir="ltr"
                            >
                              {course.courseNumber} • {course.creditHours || 3} س.م
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 font-medium">
                            {course.instructor || 'هيئة التدريس'}
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            {course.room || 'تُحدد لاحقاً'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-semibold text-slate-800 block">
                              {course.days || '—'}
                            </span>
                            <span
                              className="text-[11px] font-mono tabular-nums text-slate-500"
                              dir="ltr"
                            >
                              {course.time || '—'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <span className="inline-flex items-center justify-center min-w-8 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono tabular-nums font-semibold">
                              {course.section || '1'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </SectionCard>
        </div>

        {/* Left Column: Academic Profile + Quick Actions */}
        <div className="lg:col-span-4 space-y-6">
          <SectionCard
            title="الملف الأكاديمي"
            icon="badge"
            headerRight={
              <StatusBadge variant="success" icon="check_circle">
                {data?.academicStatus || 'منتظم'}
              </StatusBadge>
            }
          >
            <dl className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">الرقم الجامعي</dt>
                <dd className="font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                  {data?.studentId || '—'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">التخصص</dt>
                <dd className="font-semibold text-slate-800 text-left">
                  {data?.major || '—'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">الخطة الدراسية</dt>
                <dd className="font-semibold text-slate-800">{data?.studyPlan || '—'}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">المرشد الأكاديمي</dt>
                <dd className="font-semibold text-slate-800 text-left">
                  {data?.advisor && data.advisor !== '—' ? data.advisor : 'عمادة الكلية'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">آخر فصل مرصود</dt>
                <dd className="font-semibold text-slate-800">{data?.lastSemesterName || '—'}</dd>
              </div>
              {(data?.militaryStatus || data?.militaryExpireDate) && (
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">خدمة العلم</dt>
                  <dd className="font-semibold text-teal-700">
                    {data?.militaryStatus || data?.militaryExpireDate}
                  </dd>
                </div>
              )}
              {(data?.acceptanceNotesCount ?? 0) > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">ملاحظات القبول</dt>
                  <dd>
                    <StatusBadge variant="warning">
                      {data?.acceptanceNotesCount} ملاحظات
                    </StatusBadge>
                  </dd>
                </div>
              )}
              {(data?.financialNotesCount ?? 0) > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">ملاحظات مالية</dt>
                  <dd>
                    <StatusBadge variant="danger">
                      {data?.financialNotesCount} ملاحظات
                    </StatusBadge>
                  </dd>
                </div>
              )}
            </dl>
          </SectionCard>

          <SectionCard
            title="أولوية التسجيل للفصل القادم"
            icon="auto_awesome"
            headerRight={
              <Link
                href="/advising"
                className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5"
              >
                <span>{advisingPreview.connected ? 'عرض الكل' : 'ربط الآن'}</span>
                <span className="material-symbols-outlined text-[15px]">chevron_left</span>
              </Link>
            }
          >
            {advisingPreview.connected && advisingPreview.topCourses.length > 0 ? (
              <div className="space-y-2.5">
                {advisingPreview.topCourses.map((c) => (
                  <div
                    key={c.courseNumber}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        #{c.rank} {c.courseName}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        تفتح {c.unlocksCount} مادة • {c.peerPassPct}% من الزملاء
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[11px] font-mono tabular-nums font-bold shrink-0">
                      {c.priorityScore}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 leading-relaxed">
                  اربط نظام الإرشاد الأكاديمي للكلية لعرض أعلى المواد أولوية للتسجيل وشجرة المتطلبات الرسمية.
                </p>
                <Link
                  href="/advising"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]">link</span>
                  <span>فتح الإرشاد الذكي</span>
                </Link>
              </div>
            )}
          </SectionCard>

          <SectionCard title="وصول سريع" icon="bolt">
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { href: '/grades', label: 'كشف العلامات', icon: 'fact_check' },
                { href: '/plan', label: 'الخطة الشجرية', icon: 'account_tree' },
                { href: '/registration', label: 'التسجيل الإلكتروني', icon: 'app_registration' },
                { href: '/registration/expansion', label: 'توسعة شعبة', icon: 'open_in_full' },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center gap-2 p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-slate-100/80 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-slate-400">
                    {link.icon}
                  </span>
                  <span className="truncate">{link.label}</span>
                </Link>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
