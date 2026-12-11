'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { RegMenuData, RegisteredCourseItem } from '@/lib/schemas/registration.schema';
import { getOfficialCreditHours } from '@/lib/course-catalog';
import { PageHeader } from '@/components/ui/page-header';
import { RegistrationTabs } from '@/components/ui/registration-tabs';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ConfirmModal } from '@/components/ui/confirm-modal';

export default function RegistrationMenuPage() {
  const router = useRouter();
  const [data, setData] = useState<RegMenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<RegisteredCourseItem | null>(null);
  const [dropping, setDropping] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [addCourseNumber, setAddCourseNumber] = useState('');
  const [addSection, setAddSection] = useState('');
  const [addingCourse, setAddingCourse] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [subpPreview, setSubpPreview] = useState<{
    courseName?: string;
    sections: Array<{
      section: string;
      instructor: string;
      room: string;
      timeFrom: string;
      timeTo: string;
      days: string;
      capacity: number;
      enrolled: number;
      availableSeats: number;
      isFull: boolean;
    }>;
    loading: boolean;
  }>({ sections: [], loading: false });

  useEffect(() => {
    if (addCourseNumber.length === 7) {
      let isMounted = true;
      setSubpPreview({ sections: [], loading: true });
      fetch(`/api/subp/search?courseId=${addCourseNumber}`)
        .then((res) => res.json())
        .then((res) => {
          if (!isMounted) return;
          if (res.success && res.sections && res.sections.length > 0) {
            setSubpPreview({
              courseName: res.sections[0]?.courseName,
              sections: res.sections,
              loading: false,
            });
          } else {
            setSubpPreview({ sections: [], loading: false });
          }
        })
        .catch(() => {
          if (isMounted) setSubpPreview({ sections: [], loading: false });
        });
      return () => {
        isMounted = false;
      };
    } else {
      setSubpPreview({ sections: [], loading: false });
    }
  }, [addCourseNumber]);

  const fetchRegMenu = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/registration/menu${isManual ? '?refresh=true' : ''}`);
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب قائمة التسجيل الإلكتروني');
        return;
      }

      setData(json);
    } catch {
      setError('تعذر الاتصال بخادم الجامعة، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchRegMenu();
  }, []);

  const registeredCourses = useMemo(() => data?.registeredCourses || [], [data]);

  const totalRegisteredHours = useMemo(() => {
    return registeredCourses.reduce(
      (sum, c) => sum + getOfficialCreditHours(c.courseNumber, c.courseName),
      0
    );
  }, [registeredCourses]);

  const filteredCourses = useMemo(() => {
    if (!searchQuery.trim()) return registeredCourses;
    const q = searchQuery.trim().toLowerCase();
    return registeredCourses.filter(
      (c) =>
        c.courseName.toLowerCase().includes(q) ||
        c.courseNumber.toLowerCase().includes(q) ||
        c.room.toLowerCase().includes(q) ||
        c.days.toLowerCase().includes(q)
    );
  }, [registeredCourses, searchQuery]);

  const handleDropConfirm = async () => {
    if (!dropTarget) return;
    setDropping(true);
    setActionMessage(null);

    try {
      let csrfToken = data?.csrfToken;
      if (!csrfToken) {
        const planRes = await fetch('/api/registration/plan');
        const planData = await planRes.json();
        csrfToken = planData.csrfToken;
      }

      const res = await fetch('/api/registration/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'drop',
          courseNumber: dropTarget.courseNumber,
          section: dropTarget.section,
          csrfToken,
          redirectPage: 'regmenu.jsp',
        }),
      });

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      const resJson = await res.json();
      if (res.ok && resJson.success) {
        setActionMessage({ type: 'success', text: resJson.message || 'تم سحب المادة بنجاح من جدولك' });
        setDropTarget(null);
        fetchRegMenu(true);
      } else {
        setActionMessage({ type: 'error', text: resJson.message || 'تعذر إتمام عملية السحب' });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'حدث خطأ في الاتصال أثناء تنفيذ عملية السحب' });
    } finally {
      setDropping(false);
    }
  };

  const handleAddCourseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cNum = addCourseNumber.trim();
    const sec = addSection.trim();

    if (!/^\d{7}$/.test(cNum)) {
      setFormError('رقم المادة يجب أن يتكون من 7 أرقام (مثال: 2212351)');
      return;
    }

    if (!/^\d{1,2}$/.test(sec)) {
      setFormError('رقم الشعبة يجب أن يتكون من رقم أو رقمين (مثال: 1 أو 10)');
      return;
    }

    setAddingCourse(true);
    setActionMessage(null);

    try {
      let csrfToken = data?.csrfToken;
      if (!csrfToken) {
        const planRes = await fetch('/api/registration/plan');
        const planData = await planRes.json();
        csrfToken = planData.csrfToken;
      }

      const res = await fetch('/api/registration/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          courseNumber: cNum,
          section: sec,
          csrfToken,
          redirectPage: 'regmenu.jsp',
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
          text: resJson.message || `تم تسجيل المادة (${cNum}) شعبة (${sec}) بنجاح`,
        });
        setAddCourseNumber('');
        setAddSection('');
        setSubpPreview({ sections: [], loading: false });
        fetchRegMenu(true);
      } else {
        setActionMessage({
          type: 'error',
          text: resJson.message || 'تعذر إضافة المادة، يرجى التأكد من الشعبة ورقم المادة وشروطها',
        });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'حدث خطأ في الاتصال أثناء إضافة المادة' });
    } finally {
      setAddingCourse(false);
    }
  };

  if (loading) {
    return <PageSkeleton cards={3} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر تحميل بوابة التسجيل"
        message={error}
        onRetry={() => fetchRegMenu(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="التسجيل الإلكتروني"
        description={[data?.studentName, data?.college, data?.major].filter(Boolean).join(' • ')}
        actions={
          <button
            onClick={() => fetchRegMenu(true)}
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

      {/* 3 Quick Stats */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="المواد المسجلة"
          value={registeredCourses.length}
          suffix="مواد"
          subtitle="المساقات المثبتة حالياً"
          icon="menu_book"
          tone="primary"
        />
        <StatCard
          label="الساعات المسجلة"
          value={totalRegisteredHours}
          suffix="ساعة"
          subtitle="إجمالي الساعات المعتمدة"
          icon="schedule"
          tone="teal"
        />
        <StatCard
          label="حالة البوابة"
          value="نشط"
          subtitle="السحب والإضافة المباشرة"
          badge="متصل"
          icon="verified"
          tone="teal"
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

      {/* Main Split: Direct Add Form (4 cols) + Registered Courses Table (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Direct Add Course Form */}
        <div className="lg:col-span-4">
          <SectionCard
            title="إضافة مادة مباشرة"
            subtitle="أدخل رقم المادة (7 أرقام) للاستعلام الفوري عن الشعب"
            icon="add_circle_outline"
          >
            <form onSubmit={handleAddCourseSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">رقم المادة</label>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={7}
                  value={addCourseNumber}
                  onChange={(e) => setAddCourseNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder="مثال: 2212351"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:bg-white focus:border-primary"
                  required
                />
              </div>

              {/* Live Subp Sections Preview */}
              {subpPreview.loading && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] animate-spin text-primary">
                    progress_activity
                  </span>
                  <span>جارٍ الاستعلام من جريدة المواد...</span>
                </div>
              )}

              {!subpPreview.loading && subpPreview.sections.length > 0 && (
                <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {subpPreview.courseName}
                    </span>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {subpPreview.sections.length} شعب
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {subpPreview.sections.map((sec) => {
                      const selected = addSection === sec.section;
                      return (
                        <button
                          key={sec.section}
                          type="button"
                          onClick={() => setAddSection(sec.section)}
                          className={`w-full text-right p-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                            selected
                              ? 'bg-primary/5 border-primary'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">شعبة {sec.section}</span>
                            <StatusBadge variant={sec.isFull ? 'danger' : 'success'}>
                              {sec.isFull ? 'مغلقة' : `${sec.availableSeats} متاح`}
                            </StatusBadge>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 truncate">
                            {sec.instructor || 'هيئة التدريس'}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums" dir="ltr">
                            {sec.days} • {sec.timeFrom}-{sec.timeTo} • {sec.room}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">رقم الشعبة</label>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={2}
                  value={addSection}
                  onChange={(e) => setAddSection(e.target.value.replace(/\D/g, ''))}
                  placeholder="مثال: 1"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:bg-white focus:border-primary"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={addingCourse}
                className="w-full h-10 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {addingCourse ? (
                  <>
                    <span className="material-symbols-outlined text-[16px] animate-spin">
                      progress_activity
                    </span>
                    <span>جارٍ التسجيل...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    <span>تسجيل المادة</span>
                  </>
                )}
              </button>
            </form>
          </SectionCard>
        </div>

        {/* Registered Courses Table */}
        <div className="lg:col-span-8">
          <SectionCard
            title="المواد المسجلة للفصل الحالي"
            subtitle={`${filteredCourses.length} من ${registeredCourses.length} مواد`}
            icon="event_available"
            noPadding
            headerRight={
              registeredCourses.length > 0 && (
                <div className="relative">
                  <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                    search
                  </span>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="بحث في المواد المسجلة..."
                    className="h-9 w-48 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:bg-white focus:border-primary"
                  />
                </div>
              )
            }
          >
            {filteredCourses.length === 0 ? (
              <EmptyState
                icon="menu_book"
                title={searchQuery ? 'لا توجد نتائج مطابقة' : 'لا توجد مواد مسجلة حالياً'}
                description="استخدم نموذج الإضافة المباشرة أو التسجيل من الخطة لإضافة موادك."
              />
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="sm:hidden divide-y divide-slate-100">
                  {filteredCourses.map((course, idx) => {
                    const hours = getOfficialCreditHours(course.courseNumber, course.courseName);
                    return (
                      <div key={`${course.courseNumber}-${idx}`} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">{course.courseName}</p>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                              <span className="font-mono tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-700" dir="ltr">
                                {course.courseNumber}
                              </span>
                              <span>شعبة {course.section}</span>
                              <span>• {hours} س.م</span>
                            </div>
                          </div>
                          <button
                            onClick={() => setDropTarget(course)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer shrink-0"
                          >
                            سحب
                          </button>
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                          <span>{course.days || '—'} ({course.time || '—'})</span>
                          <span>{course.room || '—'}</span>
                          {course.instructor && <span>{course.instructor}</span>}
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
                        <th className="py-3 px-4">المساق</th>
                        <th className="py-3 px-3">المدرس</th>
                        <th className="py-3 px-3 text-center">الشعبة</th>
                        <th className="py-3 px-3 text-center">س.م</th>
                        <th className="py-3 px-3">الموعد والقاعة</th>
                        <th className="py-3 px-4 text-center">الإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredCourses.map((course, idx) => {
                        const hours = getOfficialCreditHours(course.courseNumber, course.courseName);
                        return (
                          <tr key={`${course.courseNumber}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-bold text-slate-900">{course.courseName}</p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5" dir="ltr">
                                {course.courseNumber}
                              </p>
                            </td>
                            <td className="py-3.5 px-3 text-slate-700">
                              {course.instructor || 'هيئة التدريس'}
                            </td>
                            <td className="py-3.5 px-3 text-center font-mono tabular-nums font-semibold text-slate-700">
                              {course.section}
                            </td>
                            <td className="py-3.5 px-3 text-center font-mono tabular-nums font-semibold text-slate-700">
                              {hours}
                            </td>
                            <td className="py-3.5 px-3">
                              <span className="font-semibold text-slate-800 block">
                                {course.days || '—'}{' '}
                                <span className="font-mono tabular-nums text-teal-700" dir="ltr">
                                  {course.time || ''}
                                </span>
                              </span>
                              <span className="text-[11px] text-slate-500">{course.room || '—'}</span>
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <button
                                onClick={() => setDropTarget(course)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[15px]">delete_outline</span>
                                <span>سحب</span>
                              </button>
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
        </div>
      </div>

      <ConfirmModal
        open={Boolean(dropTarget)}
        title="تأكيد سحب المادة"
        description={
          dropTarget && (
            <>
              هل أنت متأكد من رغبتك في سحب مساق <strong>{dropTarget.courseName}</strong> (رقم{' '}
              <span className="font-mono" dir="ltr">{dropTarget.courseNumber}</span> — شعبة{' '}
              {dropTarget.section}) من جدولك الحالي؟
            </>
          )
        }
        confirmLabel="تأكيد السحب"
        loading={dropping}
        onConfirm={handleDropConfirm}
        onClose={() => setDropTarget(null)}
      />
    </div>
  );
}
