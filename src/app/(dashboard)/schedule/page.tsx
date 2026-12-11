'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { ScheduleData, ExamItem } from '@/lib/schemas/schedule.schema';
import type { CourseItem } from '@/lib/schemas/student.schema';
import { exportToCsv } from '@/lib/export-utils';
import { PrintHeader, PrintFooter } from '@/components/print-header';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';

const WEEKDAYS = [
  { key: 'sun' as const, label: 'الأحد', code: 'أ / ح' },
  { key: 'mon' as const, label: 'الإثنين', code: 'ن' },
  { key: 'tue' as const, label: 'الثلاثاء', code: 'ث' },
  { key: 'wed' as const, label: 'الأربعاء', code: 'ر' },
  { key: 'thu' as const, label: 'الخميس', code: 'خ' },
];

export default function SchedulePage() {
  const router = useRouter();
  const [data, setData] = useState<ScheduleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'weekly' | 'exams'>('weekly');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showExportModal, setShowExportModal] = useState(false);

  const fetchSchedule = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/schedule${isManual ? '?refresh=true' : ''}`);
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب جدول المحاضرات');
        return;
      }

      setData(json);
    } catch {
      setError('تعذر الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchSchedule();
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setViewMode('list');
    }
  }, []);

  const scheduleList: CourseItem[] = useMemo(() => data?.weeklySchedule || [], [data]);
  const examsList: ExamItem[] = useMemo(() => data?.exams || [], [data]);

  const courseCount = scheduleList.length;
  const totalCreditHours =
    data?.totalRegisteredHours ||
    scheduleList.reduce((sum, c) => {
      if (c.creditHours && c.creditHours > 0) return sum + c.creditHours;
      if (c.courseName.includes('مشروع تخرج 1') || c.courseName.includes('مشروع تخرج1')) return sum + 1;
      return sum + 3;
    }, 0);

  const doesMeetOn = (course: CourseItem, dayKey: 'sun' | 'mon' | 'tue' | 'wed' | 'thu') => {
    const d = course.days || '';
    if (dayKey === 'sun') return d.includes('أ') || d.includes('ح');
    if (dayKey === 'mon') return d.includes('ن');
    if (dayKey === 'tue') return d.includes('ث');
    if (dayKey === 'wed') return d.includes('ر');
    if (dayKey === 'thu') return d.includes('خ');
    return false;
  };

  const triggerDownloadICal = () => {
    if (!scheduleList.length) return;

    const icsEvents = scheduleList
      .map(
        (c) => `BEGIN:VEVENT
SUMMARY:${c.courseName} (${c.courseNumber})
DESCRIPTION:شعبة ${c.section || '1'} - مدرس المساق: ${c.instructor || 'هيئة التدريس'} - ${c.days || ''} - ${c.time || ''}
LOCATION:جامعة مؤتة - ${c.room || 'الحرم الجامعي'}
STATUS:CONFIRMED
END:VEVENT`
      )
      .join('\n');

    const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Mutah University//Weekly SIS Schedule//AR
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:جدول جامعة مؤتة
X-WR-TIMEZONE:Asia/Amman
${icsEvents}
END:VCALENDAR`;

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'Mutah_Weekly_Schedule.ics');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setShowExportModal(false);
  };

  const handleExportCsv = () => {
    if (activeTab === 'exams' && examsList.length > 0) {
      const headers = ['رقم المقرر', 'اسم المقرر', 'الشعبة', 'التاريخ', 'اليوم', 'الوقت', 'القاعة', 'النوع', 'ملاحظات'];
      const rows = examsList.map((e) => [
        e.courseNumber,
        e.courseName,
        e.section || '—',
        e.examDate || '—',
        e.examDay || '—',
        e.examTime || '—',
        e.room || '—',
        e.examType || '—',
        e.seatNumber || '—',
      ]);
      exportToCsv(`جدول_الامتحانات_${data?.studentId || 'جامعة_مؤتة'}.csv`, headers, rows);
      setShowExportModal(false);
      return;
    }

    if (!scheduleList.length) return;
    const headers = ['رقم المقرر', 'اسم المقرر', 'الشعبة', 'الساعات المعتمدة', 'أيام المحاضرة', 'الوقت', 'القاعة', 'مدرس المساق'];
    const rows = scheduleList.map((c) => [
      c.courseNumber,
      c.courseName,
      c.section || '—',
      c.creditHours || 3,
      c.days || '—',
      c.time || '—',
      c.room || '—',
      c.instructor || 'هيئة تدريسية',
    ]);
    exportToCsv(
      `الجدول_الدراسي_${data?.studentId || 'جامعة_مؤتة'}_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
    setShowExportModal(false);
  };

  if (loading) {
    return <PageSkeleton cards={3} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر عرض الجدول الدراسي"
        message={error}
        onRetry={() => fetchSchedule(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PrintHeader
        documentTitle={
          activeTab === 'exams'
            ? 'جدول الامتحانات الرسمي'
            : 'الجدول الدراسي الأسبوعي المعتمد'
        }
        studentName={data?.studentName}
        studentId={data?.studentId}
        major={data?.major}
        academicYear={data?.currentSemester}
        extraStats={[
          { label: 'عدد المساقات', value: `${courseCount} مواد` },
          { label: 'مجموع الساعات', value: `${totalCreditHours} س.م` },
          { label: 'الامتحانات المرصودة', value: `${examsList.length}` },
        ]}
      />

      {/* Print-only formal table */}
      <div className="hidden print:block w-full">
        <h3 className="text-sm font-bold text-slate-900 mb-2 border-b pb-1">
          تفاصيل المساقات المسجلة والقاعات التدريسية:
        </h3>
        <table className="w-full text-xs text-right border-collapse">
          <thead>
            <tr>
              <th>رقم المساق</th>
              <th>اسم المساق</th>
              <th>الشعبة</th>
              <th>س.م</th>
              <th>الأيام</th>
              <th>الوقت</th>
              <th>القاعة</th>
              <th>المدرس</th>
            </tr>
          </thead>
          <tbody>
            {scheduleList.map((c, idx) => (
              <tr key={idx}>
                <td className="font-mono font-bold">{c.courseNumber}</td>
                <td className="font-bold">{c.courseName}</td>
                <td className="text-center">{c.section || '1'}</td>
                <td className="text-center">{c.creditHours || 3}</td>
                <td>{c.days || '—'}</td>
                <td className="font-mono" dir="ltr">{c.time || '—'}</td>
                <td>{c.room || '—'}</td>
                <td>{c.instructor || 'هيئة التدريس'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <PageHeader
        title="الجدول الدراسي والامتحانات"
        description="توزيع المحاضرات الأسبوعية، القاعات، ومواعيد الامتحانات المعتمدة من عمادة القبول والتسجيل."
        badge={data?.currentSemester || 'الفصل الحالي'}
        actions={
          <>
            <button
              onClick={() => fetchSchedule(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>
                refresh
              </span>
              <span>تحديث</span>
            </button>
            <button
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-teal-600">download</span>
              <span>تصدير</span>
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary-container transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">print</span>
              <span>طباعة PDF</span>
            </button>
          </>
        }
      />

      {/* 3 Core Stats */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
        <StatCard
          label="المساقات المسجلة"
          value={courseCount}
          suffix="مواد"
          subtitle="مسجلة ومثبتة في الفصل الحالي"
          icon="menu_book"
          tone="primary"
        />
        <StatCard
          label="إجمالي الساعات المعتمدة"
          value={totalCreditHours}
          suffix="ساعة"
          subtitle="العبء الفصلي الحالي"
          icon="timelapse"
          tone="teal"
        />
        <StatCard
          label="الامتحانات المعلنة"
          value={examsList.length}
          suffix="امتحان"
          subtitle="مستخرجة مباشرة من examschedule.jsp"
          icon="event_note"
          tone="default"
        />
      </section>

      {/* Main Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 self-start">
          <button
            onClick={() => setActiveTab('weekly')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'weekly'
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">calendar_view_week</span>
            <span>المحاضرات الأسبوعية ({courseCount})</span>
          </button>
          <button
            onClick={() => setActiveTab('exams')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'exams'
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">edit_calendar</span>
            <span>جدول الامتحانات ({examsList.length})</span>
          </button>
        </div>

        {activeTab === 'weekly' && (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80 self-start sm:self-auto">
            <button
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">grid_view</span>
              <span>الشبكة</span>
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">format_list_bulleted</span>
              <span>القائمة</span>
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Weekly Schedule */}
      {activeTab === 'weekly' && (
        <>
          {viewMode === 'grid' ? (
            <SectionCard noPadding className="no-print">
              <div className="overflow-x-auto">
                <div className="min-w-[820px] grid grid-cols-5 divide-x divide-x-reverse divide-slate-200/80">
                  {WEEKDAYS.map((day) => {
                    const dayCourses = scheduleList.filter((c) => doesMeetOn(c, day.key));
                    return (
                      <div key={day.key} className="flex flex-col min-h-[360px]">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">{day.label}</span>
                          <span className="text-[11px] font-medium text-slate-400">{day.code}</span>
                        </div>

                        <div className="p-2.5 flex-1 flex flex-col gap-2.5 bg-slate-50/30">
                          {dayCourses.length > 0 ? (
                            dayCourses.map((c, i) => (
                              <div
                                key={c.courseNumber || i}
                                className="bg-white rounded-xl border border-slate-200/90 p-3 space-y-2 hover:border-primary/40 transition-colors"
                              >
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-mono tabular-nums font-semibold text-slate-500" dir="ltr">
                                    {c.courseNumber}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                                    ش{c.section || '1'}
                                  </span>
                                </div>
                                <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                                  {c.courseName}
                                </h4>
                                <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-600">
                                  <div className="flex items-center gap-1.5 font-mono tabular-nums font-semibold text-teal-700" dir="ltr">
                                    <span className="material-symbols-outlined text-[14px]">schedule</span>
                                    <span>{c.time || '—'}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-[14px] text-slate-400">location_on</span>
                                    <span className="truncate">{c.room || 'تُحدد لاحقاً'}</span>
                                  </div>
                                  {c.instructor && (
                                    <div className="flex items-center gap-1.5 text-slate-500">
                                      <span className="material-symbols-outlined text-[14px] text-slate-400">person</span>
                                      <span className="truncate">{c.instructor}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-10">
                              لا توجد محاضرات
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </SectionCard>
          ) : (
            <SectionCard title="قائمة المساقات المسجلة" icon="format_list_bulleted" noPadding className="no-print">
              {scheduleList.length === 0 ? (
                <EmptyState icon="event_busy" title="لا توجد مساقات مسجلة في الفصل الحالي" />
              ) : (
                <div className="divide-y divide-slate-100">
                  {scheduleList.map((c, idx) => (
                    <div
                      key={c.courseNumber || idx}
                      className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono tabular-nums text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded" dir="ltr">
                            {c.courseNumber}
                          </span>
                          <StatusBadge variant="neutral">شعبة {c.section || '1'}</StatusBadge>
                          <StatusBadge variant="info">{c.creditHours || 3} س.م</StatusBadge>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{c.courseName}</h3>
                        <p className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[15px] text-slate-400">person</span>
                          <span>{c.instructor || 'هيئة التدريس'}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-6 flex-wrap text-xs pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
                        <div>
                          <span className="text-[11px] text-slate-400 block">الأيام والتوقيت</span>
                          <span className="font-bold text-slate-800">{c.days || '—'}</span>
                          <span className="font-mono tabular-nums text-teal-700 font-semibold mr-2" dir="ltr">
                            {c.time || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-400 block">القاعة</span>
                          <span className="font-semibold text-slate-800 inline-flex items-center gap-1">
                            <span className="material-symbols-outlined text-[15px] text-slate-400">location_on</span>
                            {c.room || 'تُحدد لاحقاً'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </>
      )}

      {/* TAB 2: Exam Schedule */}
      {activeTab === 'exams' && (
        <SectionCard
          title="جدول الامتحانات المعتمدة"
          subtitle="المواعيد والقاعات الرسمية الصادرة عن وحدة القبول والتسجيل"
          icon="edit_calendar"
          noPadding
        >
          {examsList.length === 0 ? (
            <EmptyState
              icon="event_available"
              title="لا توجد امتحانات معلنة حالياً"
              description="ستظهر مواعيد وقاعات الامتحانات النصفية والنهائية هنا فور إعلانها على بوابة الجامعة."
            />
          ) : (
            <>
              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {examsList.map((exam, idx) => (
                  <div key={`${exam.courseNumber}-${idx}`} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{exam.courseName}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] font-mono tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-700" dir="ltr">
                            {exam.courseNumber}
                          </span>
                          <span className="text-[11px] text-slate-500">شعبة {exam.section || '1'}</span>
                        </div>
                      </div>
                      <StatusBadge variant="primary">{exam.examType}</StatusBadge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                      <div>
                        <span className="text-[11px] text-slate-400 block">التاريخ واليوم</span>
                        <span className="font-semibold text-slate-800">{exam.examDay} • </span>
                        <span className="font-mono tabular-nums" dir="ltr">{exam.examDate}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">الوقت</span>
                        <span className="font-mono tabular-nums font-semibold text-teal-700" dir="ltr">
                          {exam.examTime}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-[11px] text-slate-400 block">القاعة والموقع</span>
                        <span className="font-semibold text-slate-800">{exam.room}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-5">المساق</th>
                      <th className="py-3 px-4 text-center">الشعبة</th>
                      <th className="py-3 px-4">التاريخ واليوم</th>
                      <th className="py-3 px-4">وقت الامتحان</th>
                      <th className="py-3 px-4">القاعة والموقع</th>
                      <th className="py-3 px-5 text-center">النوع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {examsList.map((exam, idx) => (
                      <tr key={`${exam.courseNumber}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-5">
                          <p className="font-bold text-slate-900">{exam.courseName}</p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5" dir="ltr">
                            {exam.courseNumber}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-slate-700">
                          {exam.section || '1'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-slate-900 block">{exam.examDay}</span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500" dir="ltr">
                            {exam.examDate}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-teal-700" dir="ltr">
                          {exam.examTime}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-800">{exam.room}</td>
                        <td className="py-3.5 px-5 text-center">
                          <StatusBadge variant="primary">{exam.examType}</StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </SectionCard>
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 no-print"
        >
          <div className="bg-white max-w-md w-full rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">تصدير الجدول الدراسي</h3>
              <button
                onClick={() => setShowExportModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              اختر الصيغة المناسبة لتحميل جدولك الأسبوعي أو إضافته إلى تطبيق التقويم.
            </p>
            <div className="space-y-2">
              <button
                onClick={handleExportCsv}
                className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-primary/40 hover:bg-slate-50 transition-colors text-right cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-teal-600">table_view</span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">ملف Excel / CSV</p>
                    <p className="text-[11px] text-slate-500">تحميل جدول الشعب والقاعات والأوقات</p>
                  </div>
                </div>
                <span className="material-symbols-outlined text-slate-400 text-[18px]">download</span>
              </button>

              <button
                onClick={triggerDownloadICal}
                className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-primary/40 hover:bg-slate-50 transition-colors text-right cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-primary">calendar_add_on</span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">ملف تقويم (.ics)</p>
                    <p className="text-[11px] text-slate-500">متوافق مع Apple Calendar و Outlook و Google</p>
                  </div>
                </div>
                <span className="material-symbols-outlined text-slate-400 text-[18px]">download</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintFooter />
    </div>
  );
}
