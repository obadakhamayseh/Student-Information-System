'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import type { TranscriptData, SemesterRecord, CourseGrade } from '@/lib/schemas/grades.schema';
import { exportToCsv } from '@/lib/export-utils';
import { PrintHeader, PrintFooter } from '@/components/print-header';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ToastBanner } from '@/components/ui/toast-banner';

export default function GradesPage() {
  const router = useRouter();
  const [data, setData] = useState<TranscriptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedSemesterIdx, setSelectedSemesterIdx] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchGrades = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/grades${isManual ? '?refresh=true' : ''}`);
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب كشف العلامات من الخادم');
        return;
      }

      setData(json);
      if (json.semesters && json.semesters.length > 0) {
        setSelectedSemesterIdx(json.semesters.length - 1);
      }
      if (isManual) {
        showToast('تم تحديث السجل الأكاديمي مباشرة من بوابة الجامعة');
      }
    } catch {
      setError('تعذر الاتصال بخادم الجامعة، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchGrades();
  }, []);

  const semesters: SemesterRecord[] = useMemo(() => data?.semesters || [], [data]);

  const currentSemester: SemesterRecord | undefined = useMemo(() => {
    if (!semesters.length) return undefined;
    return semesters[selectedSemesterIdx] || semesters[semesters.length - 1];
  }, [semesters, selectedSemesterIdx]);

  const displayedCourses: CourseGrade[] = useMemo(() => {
    if (!currentSemester?.courses) return [];
    if (!searchQuery.trim()) return currentSemester.courses;
    const q = searchQuery.trim().toLowerCase();
    return currentSemester.courses.filter(
      (c) =>
        c.courseName.toLowerCase().includes(q) ||
        c.courseNumber.toLowerCase().includes(q)
    );
  }, [currentSemester, searchQuery]);

  // Real GPA chart dataset computed directly from student's semesters
  const gpaChartData = useMemo(() => {
    return semesters
      .map((s, idx) => {
        const cum = parseFloat(s.cumulativeGpa || '0');
        const sem = parseFloat(s.semesterGpa || '0');
        const shortName = s.semesterName
          .replace('الفصل الدراسي ', '')
          .replace('الفصل ', '')
          .trim();
        return {
          name: shortName || `فصل ${idx + 1}`,
          cumulative: isNaN(cum) || cum <= 0 ? null : cum,
          semester: isNaN(sem) || sem <= 0 ? null : sem,
        };
      })
      .filter((d) => d.cumulative !== null || d.semester !== null);
  }, [semesters]);

  const getLetterBadge = (gradeStr?: string) => {
    if (!gradeStr || gradeStr === '—' || gradeStr.includes('قيد') || gradeStr === '-') {
      return { letter: 'قيد الرصد', variant: 'neutral' as const };
    }
    const num = parseFloat(gradeStr);
    if (!isNaN(num)) {
      if (num >= 90) return { letter: 'A', variant: 'success' as const };
      if (num >= 85) return { letter: 'A-', variant: 'primary' as const };
      if (num >= 80) return { letter: 'B+', variant: 'info' as const };
      if (num >= 75) return { letter: 'B', variant: 'info' as const };
      if (num >= 70) return { letter: 'C+', variant: 'neutral' as const };
      if (num >= 60) return { letter: 'C', variant: 'neutral' as const };
      if (num >= 50) return { letter: 'D', variant: 'warning' as const };
      return { letter: 'F', variant: 'danger' as const };
    }
    return { letter: gradeStr, variant: 'primary' as const };
  };

  const handleExportCsv = () => {
    if (!data?.semesters || data.semesters.length === 0) {
      showToast('لا توجد بيانات علامات لتصديرها', 'error');
      return;
    }

    const headers = [
      'الفصل الدراسي',
      'رقم المقرر',
      'اسم المقرر',
      'الساعات المعتمدة',
      'العلامة',
      'التقدير',
      'الحالة',
    ];
    const rows: (string | number)[][] = [];

    data.semesters.forEach((sem) => {
      sem.courses.forEach((c) => {
        const details = getLetterBadge(c.grade);
        rows.push([
          sem.semesterName,
          c.courseNumber,
          c.courseName,
          c.creditHours,
          c.grade,
          details.letter,
          c.status || '—',
        ]);
      });
    });

    const filename = `كشف_علامات_${data.studentId || 'جامعة_مؤتة'}_${new Date().toISOString().slice(0, 10)}.csv`;
    exportToCsv(filename, headers, rows);
    showToast('تم تحميل ملف كشف العلامات بصيغة Excel / CSV');
  };

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر عرض السجل الأكاديمي"
        message={error}
        onRetry={() => fetchGrades(true)}
      />
    );
  }

  const semGpa = currentSemester?.semesterGpa || '0.00';
  const cumGpa = currentSemester?.cumulativeGpa || data?.cumulativeGpa || '0.00';
  const totalPassedHours = data?.totalPassedHours || 0;
  const currentSemesterHours =
    currentSemester?.semesterHours ||
    (currentSemester?.courses.reduce((sum, c) => sum + (c.creditHours || 3), 0) ?? 0);

  const cumNum = parseFloat(cumGpa);
  const isOutOf100 = cumNum > 4;
  const cumRating = isOutOf100
    ? cumNum >= 84
      ? 'ممتاز'
      : cumNum >= 76
      ? 'جيد جداً'
      : cumNum >= 68
      ? 'جيد'
      : cumNum >= 60
      ? 'مقبول'
      : 'ضعيف'
    : cumNum >= 3.65
    ? 'ممتاز'
    : cumNum >= 3.0
    ? 'جيد جداً'
    : cumNum >= 2.5
    ? 'جيد'
    : cumNum >= 2.0
    ? 'مقبول'
    : '—';

  const passedInDisplayed = displayedCourses.filter(
    (c) => c.status.includes('ناجح') || parseFloat(c.grade) >= 50
  ).length;

  return (
    <div className="space-y-6">
      <PrintHeader
        documentTitle="كشف العلامات الأكاديمي الرسمي"
        studentName={data?.studentName}
        studentId={data?.studentId}
        major={data?.major}
        academicYear={currentSemester?.semesterName}
        extraStats={[
          { label: 'المعدل التراكمي', value: `${cumNum.toFixed(2)}${isOutOf100 ? '%' : ''}` },
          { label: 'الساعات المقطوعة', value: `${totalPassedHours} س.م` },
          { label: 'التقدير التراكمي', value: cumRating },
          { label: 'الفصل الدراسي', value: currentSemester?.semesterName || '—' },
        ]}
      />

      <PageHeader
        title="السجل الأكاديمي والعلامات"
        description={`${data?.studentName || 'طالب جامعة مؤتة'} • الرقم الجامعي ${data?.studentId || '—'}`}
        badge={`${semesters.length} فصول مرصودة`}
        actions={
          <>
            <button
              onClick={() => fetchGrades(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>
                refresh
              </span>
              <span>تحديث</span>
            </button>
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-teal-600">table_view</span>
              <span>Excel</span>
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

      {/* 4 Balanced KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        <StatCard
          label="المعدل التراكمي (CGPA)"
          value={cumGpa}
          suffix={`/ ${isOutOf100 ? '100' : '4.00'}`}
          subtitle="المعدل التراكمي حتى الفصل المحدد"
          badge={cumRating}
          icon="military_tech"
          tone="primary"
          ltrValue
        />
        <StatCard
          label="المعدل الفصلي"
          value={semGpa}
          suffix={`/ ${isOutOf100 ? '100' : '4.00'}`}
          subtitle={currentSemester?.semesterName || 'الفصل المحدد'}
          icon="grade"
          tone="teal"
          ltrValue
        />
        <StatCard
          label="إجمالي الساعات المجتازة"
          value={totalPassedHours}
          suffix="ساعة"
          subtitle={`موزعة على ${semesters.length} فصول دراسية`}
          icon="school"
          tone="default"
        />
        <StatCard
          label="ساعات الفصل المحدد"
          value={currentSemesterHours}
          suffix="ساعة"
          subtitle={`${displayedCourses.length} مساقات (${passedInDisplayed} ناجح)`}
          icon="schedule"
          tone="default"
        />
      </section>

      {/* Real Recharts GPA Trajectory */}
      {gpaChartData.length > 1 && (
        <SectionCard
          title="مسار تطور المعدل الأكاديمي"
          subtitle="مقارنة فعلية بين المعدل التراكمي والمعدل الفصلي عبر الفصول المرصودة"
          icon="show_chart"
          className="no-print"
          headerRight={
            <div className="flex items-center gap-4 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                المعدل التراكمي
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
                المعدل الفصلي
              </span>
            </div>
          }
        >
          <div className="w-full h-56" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={gpaChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="cumGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f2744" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#0f2744" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="semGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  domain={isOutOf100 ? ['dataMin - 5', 'dataMax + 5'] : [0, 4]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                    direction: 'rtl',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    String(value),
                    name === 'cumulative' ? 'التراكمي' : 'الفصلي',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="semester"
                  stroke="#0f766e"
                  strokeWidth={2}
                  fill="url(#semGrad)"
                  dot={{ r: 3, fill: '#0f766e' }}
                  connectNulls
                />
                <Area
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#0f2744"
                  strokeWidth={2.5}
                  fill="url(#cumGrad)"
                  dot={{ r: 3.5, fill: '#0f2744' }}
                  connectNulls
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>
      )}

      {/* Semester Grades Table */}
      <SectionCard
        title={currentSemester?.semesterName || 'كشف العلامات'}
        subtitle={`${displayedCourses.length} مواد • ${passedInDisplayed} ناجح`}
        icon="fact_check"
        noPadding
        headerRight={
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto no-print">
            <select
              aria-label="اختيار الفصل الدراسي"
              value={selectedSemesterIdx}
              onChange={(e) => setSelectedSemesterIdx(parseInt(e.target.value, 10))}
              className="h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:bg-white focus:border-primary cursor-pointer"
            >
              {semesters.map((s, idx) => (
                <option key={s.semesterId || idx} value={idx}>
                  {s.semesterName} (معدل: {s.semesterGpa})
                </option>
              ))}
            </select>

            <div className="relative">
              <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برمز أو اسم المادة..."
                className="h-9 w-full sm:w-52 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>
          </div>
        }
      >
        {displayedCourses.length === 0 ? (
          <EmptyState
            icon="search_off"
            title="لا توجد مساقات مطابقة"
            description="جرّب تغيير كلمة البحث أو اختيار فصل دراسي آخر."
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="sm:hidden divide-y divide-slate-100">
              {displayedCourses.map((c, idx) => {
                const badge = getLetterBadge(c.grade);
                const isPassed = c.status.includes('ناجح') || parseFloat(c.grade) >= 50;
                return (
                  <div key={c.courseNumber || idx} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{c.courseName}</p>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                        <span className="font-mono tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-700" dir="ltr">
                          {c.courseNumber}
                        </span>
                        <span>{c.creditHours} س.م</span>
                        <span className={isPassed ? 'text-teal-700 font-semibold' : 'text-slate-500'}>
                          {c.status || '—'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-base font-bold font-mono tabular-nums text-slate-900" dir="ltr">
                        {c.grade || '—'}
                      </span>
                      <StatusBadge variant={badge.variant}>{badge.letter}</StatusBadge>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-5">رمز المساق</th>
                    <th className="py-3 px-4">اسم المساق</th>
                    <th className="py-3 px-4 text-center">الساعات</th>
                    <th className="py-3 px-4 text-center">العلامة</th>
                    <th className="py-3 px-4 text-center">التقدير</th>
                    <th className="py-3 px-5 text-center">النتيجة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {displayedCourses.map((c, idx) => {
                    const badge = getLetterBadge(c.grade);
                    const isPassed = c.status.includes('ناجح') || parseFloat(c.grade) >= 50;
                    return (
                      <tr key={c.courseNumber || idx} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-5 font-mono tabular-nums font-semibold text-slate-700" dir="ltr">
                          {c.courseNumber}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900">{c.courseName}</td>
                        <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-slate-700">
                          {c.creditHours}
                        </td>
                        <td className="py-3.5 px-4 text-center font-mono tabular-nums font-bold text-slate-900 text-sm" dir="ltr">
                          {c.grade || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <StatusBadge variant={badge.variant}>{badge.letter}</StatusBadge>
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <StatusBadge variant={isPassed ? 'success' : 'neutral'}>
                            {c.status || '—'}
                          </StatusBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      <ToastBanner
        message={toast?.msg || null}
        type={toast?.type}
        onDismiss={() => setToast(null)}
      />

      <PrintFooter />
    </div>
  );
}
