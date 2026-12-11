'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { RegistPlanData, RegistPlanCourse } from '@/lib/schemas/registration.schema';
import { PageHeader } from '@/components/ui/page-header';
import { RegistrationTabs } from '@/components/ui/registration-tabs';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ConfirmModal } from '@/components/ui/confirm-modal';

export default function RegistPlanPage() {
  const router = useRouter();
  const [data, setData] = useState<RegistPlanData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [selectedSections, setSelectedSections] = useState<Record<string, string>>({});
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<RegistPlanCourse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'متاحة' | 'مسجلة' | 'مكتملة'>('all');

  const fetchRegistPlan = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/registration/plan', { cache: 'no-store' });
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب صفحة التسجيل بالخطة');
        return;
      }

      setData(json);
      if (json.categories && json.categories.length > 0) {
        setExpandedCategories(
          new Set(json.categories.slice(0, 3).map((cat: any) => cat.categoryId))
        );
      }
    } catch {
      setError('تعذر الاتصال بخادم الجامعة، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchRegistPlan();
  }, []);

  const toggleCategory = (catId: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const handleRegisterCourse = async (course: RegistPlanCourse) => {
    const chosenSection =
      selectedSections[course.courseNumber] || course.availableSections[0]?.sectionNumber;
    if (!chosenSection) {
      setActionMessage({ type: 'error', text: 'يرجى اختيار الشعبة أولاً' });
      return;
    }

    setActionLoading(course.courseNumber);
    setActionMessage(null);

    try {
      const res = await fetch('/api/registration/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          courseNumber: course.courseNumber,
          section: chosenSection,
          csrfToken: data?.csrfToken,
          redirectPage: 'registplan.jsp',
        }),
      });

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      const resJson = await res.json();
      if (res.ok && resJson.success) {
        setActionMessage({
          type: 'success',
          text: `تم تسجيل مادة "${course.courseName}" (شعبة ${chosenSection}) بنجاح`,
        });
        fetchRegistPlan(true);
      } else {
        setActionMessage({
          type: 'error',
          text: resJson.message || 'تعذر إتمام التسجيل، يرجى التأكد من الشروط والشعبة',
        });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'حدث خطأ في الاتصال أثناء التسجيل' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDropConfirm = async () => {
    if (!dropTarget) return;

    setActionLoading(dropTarget.courseNumber);
    setActionMessage(null);

    try {
      const res = await fetch('/api/registration/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'drop',
          courseNumber: dropTarget.courseNumber,
          section: dropTarget.currentSection || '1',
          csrfToken: data?.csrfToken,
          redirectPage: 'registplan.jsp',
        }),
      });

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      const resJson = await res.json();
      if (res.ok && resJson.success) {
        setActionMessage({
          type: 'success',
          text: `تم سحب مادة "${dropTarget.courseName}" بنجاح من جدولك`,
        });
        setDropTarget(null);
        fetchRegistPlan(true);
      } else {
        setActionMessage({
          type: 'error',
          text: resJson.message || 'تعذر إتمام عملية السحب',
        });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'حدث خطأ في الاتصال أثناء السحب' });
    } finally {
      setActionLoading(null);
    }
  };

  const filteredCategories = useMemo(() => {
    if (!data?.categories) return [];
    return data.categories
      .map((cat) => {
        const filtered = cat.courses.filter((c) => {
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
        return { ...cat, courses: filtered };
      })
      .filter((cat) => cat.courses.length > 0);
  }, [data?.categories, statusFilter, searchQuery]);

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر عرض صفحة التسجيل بالخطة"
        message={error}
        onRetry={() => fetchRegistPlan(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="التسجيل باستخدام الخطة"
        description="تسجيل وسحب المواد المتاحة مباشرة من شجرة خطتك الدراسية."
        breadcrumbs={[
          { label: 'التسجيل الإلكتروني', href: '/registration' },
          { label: 'التسجيل من الخطة' },
        ]}
        actions={
          <button
            onClick={() => fetchRegistPlan(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>
              refresh
            </span>
            <span>تحديث</span>
          </button>
        }
      />

      <RegistrationTabs />

      {/* 4 Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="المساقات المكتملة"
          value={data?.summary.completedCourses || '—'}
          icon="check_circle"
          tone="teal"
        />
        <StatCard
          label="ساعات الخطة"
          value={data?.summary.hoursStats || '—'}
          icon="school"
          tone="primary"
        />
        <StatCard
          label="نسبة الإنجاز"
          value={data?.summary.progressPercent || '0%'}
          icon="donut_large"
          tone="default"
        />
        <StatCard
          label="مسجلة حالياً"
          value={data?.summary.registeredCoursesCount || 0}
          suffix="مواد"
          icon="event_available"
          tone="default"
        />
      </section>

      {actionMessage && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            actionMessage.type === 'success'
              ? 'bg-teal-50 border-teal-200 text-teal-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">
              {actionMessage.type === 'success' ? 'check_circle' : 'error_outline'}
            </span>
            <span>{actionMessage.text}</span>
          </div>
          <button
            onClick={() => setActionMessage(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <SectionCard
        title="شجرة الخطة المتاحة للتسجيل"
        icon="account_tree"
        noPadding
        headerRight={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم أو اسم المادة..."
                className="h-9 w-48 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>

            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
              {(['all', 'متاحة', 'مسجلة', 'مكتملة'] as const).map((st) => (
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

            <button
              onClick={() =>
                setExpandedCategories(
                  expandedCategories.size > 0
                    ? new Set()
                    : new Set((data?.categories || []).map((c) => c.categoryId))
                )
              }
              className="h-9 px-3 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              {expandedCategories.size > 0 ? 'طي الكل' : 'توسيع الكل'}
            </button>
          </div>
        }
      >
        {filteredCategories.length === 0 ? (
          <EmptyState
            icon="search_off"
            title="لا توجد مواد مطابقة"
            description="جرّب تغيير الفلتر أو عبارة البحث."
          />
        ) : (
          <div className="divide-y divide-slate-200/80">
            {filteredCategories.map((cat) => {
              const isOpen = expandedCategories.has(cat.categoryId);
              return (
                <div key={cat.categoryId}>
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat.categoryId)}
                    className="w-full px-5 py-3.5 bg-slate-50/70 hover:bg-slate-100/70 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[18px] text-slate-500">
                        {isOpen ? 'expand_more' : 'chevron_left'}
                      </span>
                      <span className="text-sm font-bold text-slate-900">{cat.title}</span>
                      <span className="text-xs text-slate-500">({cat.courses.length})</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {cat.hoursStats || cat.stats}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-slate-100 bg-white">
                      {cat.courses.map((course) => {
                        const isBusy = actionLoading === course.courseNumber;
                        return (
                          <div
                            key={course.courseNumber}
                            className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/60"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="font-mono tabular-nums text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded shrink-0"
                                dir="ltr"
                              >
                                {course.courseNumber}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {course.courseName}
                                </p>
                                <span className="text-[11px] text-slate-500">{course.hours}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap shrink-0">
                              {course.status === 'متاحة' && (
                                <>
                                  <select
                                    value={
                                      selectedSections[course.courseNumber] ||
                                      course.availableSections[0]?.sectionNumber ||
                                      ''
                                    }
                                    onChange={(e) =>
                                      setSelectedSections((prev) => ({
                                        ...prev,
                                        [course.courseNumber]: e.target.value,
                                      }))
                                    }
                                    className="h-9 max-w-[240px] px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary"
                                  >
                                    {course.availableSections.map((sec) => (
                                      <option key={sec.sectionNumber} value={sec.sectionNumber}>
                                        {sec.label}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    onClick={() => handleRegisterCourse(course)}
                                    disabled={isBusy}
                                    className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                  >
                                    {isBusy && (
                                      <span className="material-symbols-outlined text-[15px] animate-spin">
                                        progress_activity
                                      </span>
                                    )}
                                    <span>تسجيل</span>
                                  </button>
                                </>
                              )}

                              {course.status === 'مسجلة' && (
                                <>
                                  <StatusBadge variant="info">
                                    مسجلة • شعبة {course.currentSection || '1'}
                                  </StatusBadge>
                                  <button
                                    onClick={() => setDropTarget(course)}
                                    disabled={isBusy}
                                    className="h-8 px-3 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
                                  >
                                    سحب
                                  </button>
                                </>
                              )}

                              {course.status === 'مكتملة' && (
                                <StatusBadge variant="success" icon="check_circle">
                                  {course.grade ? `مكتملة (${course.grade})` : 'مكتملة'}
                                </StatusBadge>
                              )}

                              {course.status === 'غير متاحة' && (
                                <StatusBadge variant="neutral">غير متاحة</StatusBadge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <ConfirmModal
        open={Boolean(dropTarget)}
        title="تأكيد سحب المساق"
        description={
          dropTarget && (
            <>
              هل أنت متأكد من سحب مساق <strong>{dropTarget.courseName}</strong> (رقم{' '}
              <span className="font-mono" dir="ltr">{dropTarget.courseNumber}</span>) من جدولك الحالي؟
            </>
          )
        }
        confirmLabel="تأكيد السحب"
        loading={Boolean(actionLoading)}
        onConfirm={handleDropConfirm}
        onClose={() => setDropTarget(null)}
      />
    </div>
  );
}
