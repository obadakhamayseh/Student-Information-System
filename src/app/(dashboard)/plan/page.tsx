'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { StudyPlanData, PlanCourse } from '@/lib/schemas/plan.schema';
import { exportToCsv } from '@/lib/export-utils';
import { PrintHeader, PrintFooter } from '@/components/print-header';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ToastBanner } from '@/components/ui/toast-banner';

interface CategoryStats {
  key: string;
  name: string;
  requiredHours: number;
  completedHours: number;
  enrolledHours: number;
  remainingHours: number;
  passedCoursesCount: number;
  totalCoursesCount: number;
  percent: number;
  courses: PlanCourse[];
}

export default function PlanPage() {
  const router = useRouter();
  const [data, setData] = useState<StudyPlanData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'منجزة' | 'مسجلة' | 'متبقية'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const [openTreeCats, setOpenTreeCats] = useState<Set<string>>(new Set());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const fetchPlan = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/plan${isManual ? '?refresh=true' : ''}`);
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب الخطة الدراسية من الخادم');
        return;
      }

      setData(json);
      if (json.categories && json.categories.length > 0) {
        setOpenTreeCats(
          new Set(json.categories.slice(0, 3).map((c: any, idx: number) => c.categoryId || `cat_${idx}`))
        );
      }
      if (isManual) {
        showToast('تم تحديث بيانات الخطة الدراسية مباشرة من بوابة الجامعة');
      }
    } catch {
      setError('تعذر الاتصال بخادم الجامعة، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPlan();
  }, []);

  const coursesList: PlanCourse[] = useMemo(() => data?.courses || [], [data]);

  const categoryStats: CategoryStats[] = useMemo(() => {
    if (data?.categories && data.categories.length > 0) {
      return data.categories.map((cat, idx) => {
        const catCourses = cat.courses || [];
        const enrolledHours = catCourses
          .filter((c) => c.status === 'مسجلة')
          .reduce((sum, c) => sum + (c.creditHours || 3), 0);
        const remainingHours = Math.max(0, cat.requiredHours - cat.completedHours);
        const percent =
          cat.requiredHours > 0
            ? Math.min(100, Math.round((cat.completedHours / cat.requiredHours) * 100))
            : cat.completedHours > 0 || cat.name === '00'
            ? 100
            : 0;

        return {
          key: cat.categoryId || `cat_${idx}`,
          name: cat.name,
          requiredHours: cat.requiredHours,
          completedHours: cat.completedHours,
          enrolledHours,
          remainingHours,
          passedCoursesCount: cat.passedCoursesCount || 0,
          totalCoursesCount: cat.totalCoursesCount || catCourses.length,
          percent,
          courses: catCourses,
        };
      });
    }

    const catMap = new Map<string, CategoryStats>();
    for (const c of coursesList) {
      const catName = c.category || 'متطلبات عامة';
      const existing = catMap.get(catName) || {
        key: `cat_${encodeURIComponent(catName)}`,
        name: catName,
        requiredHours: 0,
        completedHours: 0,
        enrolledHours: 0,
        remainingHours: 0,
        passedCoursesCount: 0,
        totalCoursesCount: 0,
        percent: 0,
        courses: [],
      };
      existing.courses.push(c);
      existing.totalCoursesCount++;
      const h = c.creditHours || 3;
      existing.requiredHours += h;
      if (c.status === 'منجزة') {
        existing.passedCoursesCount++;
        existing.completedHours += h;
      } else if (c.status === 'مسجلة') {
        existing.enrolledHours += h;
      }
      existing.remainingHours = Math.max(0, existing.requiredHours - existing.completedHours);
      existing.percent =
        existing.requiredHours > 0
          ? Math.min(100, Math.round((existing.completedHours / existing.requiredHours) * 100))
          : 0;
      catMap.set(catName, existing);
    }
    return Array.from(catMap.values());
  }, [data?.categories, coursesList]);

  const filteredCourses = useMemo(() => {
    return coursesList.filter((c) => {
      if (selectedCategoryKey !== 'all') {
        const catDef = categoryStats.find((cs) => cs.key === selectedCategoryKey);
        if (catDef) {
          const inCategory =
            catDef.courses.some((cc) => cc.courseNumber === c.courseNumber) ||
            (c.category || '').trim() === catDef.name.trim();
          if (!inCategory) return false;
        }
      }

      if (statusFilter !== 'all' && c.status !== statusFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          c.courseName.toLowerCase().includes(q) ||
          c.courseNumber.toLowerCase().includes(q) ||
          (c.prerequisite || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [coursesList, selectedCategoryKey, statusFilter, searchQuery, categoryStats]);

  const completedHours = data?.completedHours || 0;
  const totalHours = data?.totalHours || 132;
  const currentRegisteredHours = coursesList
    .filter((c) => c.status === 'مسجلة')
    .reduce((sum, c) => sum + (c.creditHours || 3), 0);
  const remainingTotal = Math.max(0, totalHours - completedHours);
  const remainingAfterCurrent = Math.max(0, totalHours - (completedHours + currentRegisteredHours));
  const progressPercent = totalHours > 0 ? Math.min(100, Math.round((completedHours / totalHours) * 100)) : 0;

  const handleExportPlanCsv = () => {
    if (!coursesList.length) return;
    const headers = ['رقم المقرر', 'اسم المقرر', 'الساعات المعتمدة', 'التصنيف', 'المتطلب السابق', 'الحالة'];
    const rows = coursesList.map((c) => [
      c.courseNumber,
      c.courseName,
      c.creditHours,
      c.category || '—',
      c.prerequisite || '—',
      c.status,
    ]);
    exportToCsv(
      `الخطة_الدراسية_${data?.studentId || 'جامعة_مؤتة'}_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
    showToast('تم تصدير الخطة الدراسية إلى ملف Excel / CSV');
  };

  const toggleTreeCat = (key: string) => {
    setOpenTreeCats((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderStatusBadge = (course: PlanCourse) => {
    if (course.status === 'منجزة') {
      return (
        <StatusBadge variant="success" icon="check_circle">
          {course.grade ? `منجزة (${course.grade})` : 'منجزة'}
        </StatusBadge>
      );
    }
    if (course.status === 'مسجلة') {
      return (
        <StatusBadge variant="info" icon="schedule">
          مسجلة حالياً
        </StatusBadge>
      );
    }
    return <StatusBadge variant="neutral">متبقية</StatusBadge>;
  };

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر عرض الخطة الدراسية"
        message={error}
        onRetry={() => fetchPlan(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PrintHeader
        documentTitle="وثيقة التدقيق الأكاديمي والخطة الدراسية"
        studentName={data?.studentName}
        studentId={data?.studentId}
        major={data?.majorName}
        academicYear={data?.currentSemester}
        extraStats={[
          { label: 'الساعات المنجزة', value: `${completedHours} س.م` },
          { label: 'الساعات المسجلة', value: `${currentRegisteredHours} س.م` },
          { label: 'المتبقي بعد الحالي', value: `${remainingAfterCurrent} س.م` },
          { label: 'نسبة الإنجاز', value: `${progressPercent}%` },
        ]}
      />

      <PageHeader
        title="الخطة الدراسية والتدقيق الأكاديمي"
        description={`${data?.majorName || 'الخطة الدراسية'}${data?.planYear ? ` • خطة ${data.planYear}` : ''}`}
        badge={`${completedHours} / ${totalHours} ساعة معتمدة`}
        actions={
          <>
            <button
              onClick={() => fetchPlan(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>
                refresh
              </span>
              <span>تحديث</span>
            </button>
            <button
              onClick={handleExportPlanCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-teal-600">table_view</span>
              <span>Excel</span>
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">print</span>
              <span>PDF</span>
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

      {/* 4 Clean KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        <StatCard
          label="نسبة إنجاز الخطة"
          value={`${progressPercent}%`}
          progress={progressPercent}
          subtitle={`${completedHours} ساعة من أصل ${totalHours}`}
          badge="معتمد رسمياً"
          icon="donut_large"
          tone="teal"
        />
        <StatCard
          label="ساعات مجتازة"
          value={completedHours}
          suffix="ساعة"
          subtitle="صدرت نتائجها النهائية بنجاح"
          icon="check_circle"
          tone="primary"
        />
        <StatCard
          label="ساعات قيد الدراسة"
          value={currentRegisteredHours}
          suffix="ساعة"
          subtitle={data?.currentSemester || 'الفصل الحالي'}
          icon="schedule"
          tone="default"
        />
        <StatCard
          label="المتبقي للتخرج"
          value={remainingAfterCurrent}
          suffix="ساعة"
          subtitle={`إجمالي قبل نتائج الحالي: ${remainingTotal} س.م`}
          icon="flag"
          tone="default"
        />
      </section>

      {/* Categories Breakdown */}
      {categoryStats.length > 0 && (
        <SectionCard
          title="توزيع متطلبات الخطة"
          subtitle="اختر أي متطلب لتصفية قائمة المساقات أدناه"
          icon="category"
          className="no-print"
          headerRight={
            selectedCategoryKey !== 'all' ? (
              <button
                onClick={() => setSelectedCategoryKey('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/15 transition-colors cursor-pointer"
              >
                <span>عرض جميع المتطلبات</span>
                <span className="material-symbols-outlined text-[15px]">close</span>
              </button>
            ) : (
              <span className="text-xs text-slate-500">{categoryStats.length} فئات</span>
            )
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {categoryStats.map((cat) => {
              const isSelected = selectedCategoryKey === cat.key;
              const isComplete = cat.requiredHours === 0 || cat.completedHours >= cat.requiredHours;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategoryKey(isSelected ? 'all' : cat.key)}
                  className={`text-right p-3.5 rounded-xl border transition-all cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'border-primary bg-primary/[0.03] ring-1 ring-primary/20'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 leading-snug">
                      {cat.name}
                    </span>
                    <span
                      className={`text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        isComplete
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {cat.requiredHours > 0 ? `${cat.completedHours}/${cat.requiredHours} س` : 'مكتمل'}
                    </span>
                  </div>

                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isComplete ? 'bg-teal-600' : 'bg-primary'
                      }`}
                      style={{ width: `${cat.percent}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>
                      {cat.passedCoursesCount} / {cat.totalCoursesCount} مادة
                    </span>
                    {cat.enrolledHours > 0 ? (
                      <span className="text-sky-700 font-semibold">
                        +{cat.enrolledHours} س قيد الدراسة
                      </span>
                    ) : cat.remainingHours > 0 ? (
                      <span>متبقي {cat.remainingHours} س</span>
                    ) : (
                      <span className="text-teal-700 font-semibold">منجز</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* Courses List / Tree Workspace */}
      <SectionCard
        title="مقررات الخطة الدراسية"
        subtitle={`المعروض: ${filteredCourses.length} من أصل ${coursesList.length} مساق`}
        icon="account_tree"
        noPadding
        headerRight={
          <div className="flex flex-wrap items-center gap-2 no-print">
            {/* Search */}
            <div className="relative">
              <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث في المساقات..."
                className="h-9 w-48 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>

            {/* Status Filter */}
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
              {(['all', 'منجزة', 'مسجلة', 'متبقية'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {st === 'all' ? 'الكل' : st}
                </button>
              ))}
            </div>

            {/* View Toggle */}
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
              <button
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                جدول
              </button>
              <button
                onClick={() => setViewMode('tree')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'tree'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                شجري
              </button>
            </div>
          </div>
        }
      >
        {viewMode === 'table' ? (
          filteredCourses.length === 0 ? (
            <EmptyState
              icon="search_off"
              title="لا توجد مساقات مطابقة"
              description="عدّل معايير البحث أو الفلتر لعرض المساقات."
            />
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {filteredCourses.map((c, idx) => (
                  <div key={`${c.courseNumber}-${idx}`} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">{c.courseName}</p>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-700" dir="ltr">
                            {c.courseNumber}
                          </span>
                          <span>{c.creditHours} س.م</span>
                        </div>
                      </div>
                      {renderStatusBadge(c)}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                      <span>التصنيف: {c.category}</span>
                      {c.prerequisite && c.prerequisite !== '—' && (
                        <span>المتطلب السابق: {c.prerequisite}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-5">رمز المساق</th>
                      <th className="py-3 px-4">اسم المساق</th>
                      <th className="py-3 px-4 text-center">الساعات</th>
                      <th className="py-3 px-4">التصنيف</th>
                      <th className="py-3 px-4">المتطلب السابق</th>
                      <th className="py-3 px-5 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredCourses.map((c, idx) => (
                      <tr key={`${c.courseNumber}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-5 font-mono tabular-nums font-semibold text-slate-700" dir="ltr">
                          {c.courseNumber}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900">{c.courseName}</td>
                        <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-slate-700">
                          {c.creditHours}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{c.category}</td>
                        <td className="py-3.5 px-4 text-slate-500 max-w-xs truncate" title={c.prerequisite}>
                          {c.prerequisite || '—'}
                        </td>
                        <td className="py-3.5 px-5 text-center">{renderStatusBadge(c)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : (
          <div className="divide-y divide-slate-200/80">
            {categoryStats
              .filter((cat) => selectedCategoryKey === 'all' || cat.key === selectedCategoryKey)
              .map((cat) => {
                const isOpen = openTreeCats.has(cat.key);
                const visibleCourses = cat.courses.filter((c) => {
                  if (statusFilter !== 'all' && c.status !== statusFilter) return false;
                  if (searchQuery.trim()) {
                    const q = searchQuery.trim().toLowerCase();
                    return (
                      c.courseName.toLowerCase().includes(q) ||
                      c.courseNumber.toLowerCase().includes(q)
                    );
                  }
                  return true;
                });

                return (
                  <div key={cat.key}>
                    <button
                      type="button"
                      onClick={() => toggleTreeCat(cat.key)}
                      className="w-full px-5 py-3.5 bg-slate-50/70 hover:bg-slate-100/70 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="material-symbols-outlined text-[18px] text-slate-500">
                          {isOpen ? 'expand_more' : 'chevron_left'}
                        </span>
                        <span className="text-sm font-bold text-slate-900">{cat.name}</span>
                        <span className="text-xs text-slate-500">({visibleCourses.length})</span>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
                        {cat.requiredHours > 0 ? `${cat.completedHours}/${cat.requiredHours} س.م` : 'مكتمل'}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="divide-y divide-slate-100 bg-white">
                        {visibleCourses.length === 0 ? (
                          <div className="px-6 py-4 text-xs text-slate-400">
                            لا توجد مساقات مطابقة في هذه الفئة
                          </div>
                        ) : (
                          visibleCourses.map((c, idx) => (
                            <div
                              key={`${c.courseNumber}-${idx}`}
                              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/60"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="font-mono tabular-nums text-xs font-semibold text-slate-500 w-16 shrink-0" dir="ltr">
                                  {c.courseNumber}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 truncate">{c.courseName}</p>
                                  {c.prerequisite && c.prerequisite !== '—' && (
                                    <p className="text-[11px] text-slate-500 truncate">
                                      المتطلب: {c.prerequisite}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className="text-xs font-mono tabular-nums text-slate-500">
                                  {c.creditHours} س.م
                                </span>
                                {renderStatusBadge(c)}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </SectionCard>

      <ToastBanner message={toastMessage} onDismiss={() => setToastMessage(null)} />
      <PrintFooter />
    </div>
  );
}
