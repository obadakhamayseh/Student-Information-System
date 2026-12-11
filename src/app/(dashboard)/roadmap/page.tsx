'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { StudyPlanData } from '@/lib/schemas/plan.schema';
import type { AdvisingFullData } from '@/lib/schemas/advising.schema';
import { exportToCsv } from '@/lib/export-utils';
import { PrintHeader, PrintFooter } from '@/components/print-header';
import {
  generateGraduationRoadmap,
  RoadmapSemester,
  RoadmapConfig,
  DEFAULT_ROADMAP_CONFIG,
  PlannedCourseItem,
  getCourseLevel,
  getCourseDifficulty,
} from '@/lib/roadmap-engine';
import {
  validateCustomPlan,
  CustomPlanValidationResult,
  PlanSuggestion,
} from '@/lib/roadmap-validator';
import {
  getOfficialCourse,
  getOfficialPrerequisiteCode,
  isCourseCorequisite,
  normalizeCourseCode,
} from '@/lib/course-catalog';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ToastBanner } from '@/components/ui/toast-banner';

export default function GraduationRoadmapPage() {
  const router = useRouter();
  const [planData, setPlanData] = useState<StudyPlanData | null>(null);
  const [advisingData, setAdvisingData] = useState<AdvisingFullData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'timeline' | 'audit' | 'categories'>('timeline');
  const [planMode, setPlanMode] = useState<'recommended' | 'custom'>('recommended');

  const [config, setConfig] = useState<RoadmapConfig>({
    ...DEFAULT_ROADMAP_CONFIG,
    pace: 'balanced',
    includeSummer: true,
    maxRegularHours: 16,
    maxSummerHours: 9,
    useAdvisingPriority: true,
  });

  const [customSemesters, setCustomSemesters] = useState<RoadmapSemester[] | null>(null);
  const [addCourseModalSemIdx, setAddCourseModalSemIdx] = useState<number | null>(null);
  const [courseModalSearch, setCourseModalSearch] = useState('');
  const [courseModalTab, setCourseModalTab] = useState<'compulsory' | 'elective'>('compulsory');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  const fetchPlan = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [planRes, advRes] = await Promise.all([
        fetch(`/api/plan${force ? '?refresh=true' : ''}`),
        fetch(`/api/advising?sections=false${force ? '&refresh=true' : ''}`, {
          cache: 'no-store',
        }).catch(() => null),
      ]);

      if (planRes.status === 401) {
        router.push('/login');
        return;
      }
      if (!planRes.ok) {
        const json = await planRes.json();
        setError(json.message || 'تعذر جلب الخطة الدراسية من الخادم');
        return;
      }
      const json: StudyPlanData = await planRes.json();
      setPlanData(json);

      if (advRes && advRes.ok) {
        const advJson = await advRes.json().catch(() => null);
        if (advJson?.connected) {
          setAdvisingData(advJson as AdvisingFullData);
          setCustomSemesters(null);
        } else {
          setAdvisingData(null);
        }
      }
    } catch {
      setError('حدث خطأ في الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPlan();
  }, []);

  const baseRoadmap = useMemo(() => {
    if (!planData) return null;
    return generateGraduationRoadmap(planData, config, advisingData);
  }, [planData, config, advisingData]);

  useEffect(() => {
    if (baseRoadmap && !customSemesters) {
      setCustomSemesters(JSON.parse(JSON.stringify(baseRoadmap.semesters)));
    }
  }, [baseRoadmap, customSemesters]);

  const activeSemesters =
    planMode === 'custom' && customSemesters
      ? customSemesters
      : baseRoadmap?.semesters || [];

  const validationResult: CustomPlanValidationResult | null = useMemo(() => {
    if (!planData || activeSemesters.length === 0) return null;
    return validateCustomPlan(planData, activeSemesters, advisingData);
  }, [planData, activeSemesters, advisingData]);

  const recalcSemester = (sem: RoadmapSemester) => {
    if (sem.isCurrentSemester) return;
    const hours = sem.courses.reduce((sum, c) => sum + (c.creditHours || 3), 0);
    sem.totalHours = hours;
    if (sem.isSummer) {
      sem.workloadStatus = hours > 10 ? 'عبء تخرج صيفي استثنائي (12 س.م)' : 'صيفي مركز';
      sem.workloadColor = hours > 10 ? 'purple' : 'amber';
    } else if (hours > 18) {
      sem.workloadStatus = 'عبء تخرج استثنائي (21 س.م)';
      sem.workloadColor = 'purple';
    } else if (hours === 18) {
      sem.workloadStatus = 'مكثف (الحد الأقصى 18 س.م)';
      sem.workloadColor = 'purple';
    } else if (hours <= 12) {
      sem.workloadStatus = 'خفيف';
      sem.workloadColor = 'emerald';
    } else {
      sem.workloadStatus = 'متوازن ومثالي';
      sem.workloadColor = 'blue';
    }
  };

  const ensureCustomClone = (): RoadmapSemester[] => {
    const src = customSemesters || baseRoadmap?.semesters || [];
    return src.map((s) => ({ ...s, courses: [...s.courses] }));
  };

  const moveCourseToSemester = (courseNumber: string, sourceSemIdx: number, targetSemIdx: number) => {
    const list = ensureCustomClone();
    if (targetSemIdx < 0 || targetSemIdx >= list.length) return;
    if (list[targetSemIdx].isCurrentSemester) {
      showToast('لا يمكن النقل إلى الفصل الحالي المسجل رسمياً');
      return;
    }

    const idx = list[sourceSemIdx].courses.findIndex((c) => c.courseNumber === courseNumber);
    if (idx === -1) return;

    const [moved] = list[sourceSemIdx].courses.splice(idx, 1);
    list[targetSemIdx].courses.push(moved);
    recalcSemester(list[sourceSemIdx]);
    recalcSemester(list[targetSemIdx]);

    setCustomSemesters(list);
    if (planMode !== 'custom') setPlanMode('custom');
    showToast(`تم نقل "${moved.courseName}" إلى ${list[targetSemIdx].semesterName}`);
  };

  const handleAddCourseToSemester = (course: PlannedCourseItem, targetSemIdx: number) => {
    const list = ensureCustomClone();
    if (targetSemIdx < 0 || targetSemIdx >= list.length || list[targetSemIdx].isCurrentSemester) return;

    const normCode = normalizeCourseCode(course.courseNumber);
    const existingSem = list.find((s) =>
      s.courses.some((c) => normalizeCourseCode(c.courseNumber) === normCode)
    );
    if (existingSem) {
      showToast(`المقرر مجدول بالفعل في ${existingSem.semesterName}`);
      return;
    }

    list[targetSemIdx].courses.push(course);
    recalcSemester(list[targetSemIdx]);
    setCustomSemesters(list);
    if (planMode !== 'custom') setPlanMode('custom');
    setAddCourseModalSemIdx(null);
    showToast(`تمت إضافة "${course.courseName}" إلى ${list[targetSemIdx].semesterName}`);
  };

  const handleRemoveCourseFromSemester = (courseNumber: string, semIdx: number) => {
    const list = ensureCustomClone();
    if (semIdx < 0 || semIdx >= list.length || list[semIdx].isCurrentSemester) return;

    const idx = list[semIdx].courses.findIndex((c) => c.courseNumber === courseNumber);
    if (idx === -1) return;

    const [removed] = list[semIdx].courses.splice(idx, 1);
    recalcSemester(list[semIdx]);
    setCustomSemesters(list);
    if (planMode !== 'custom') setPlanMode('custom');
    showToast(`تمت إزالة "${removed.courseName}" من ${list[semIdx].semesterName}`);
  };

  const handleAddSemester = (isSummer: boolean) => {
    const list = ensureCustomClone();
    const last = list[list.length - 1];
    let nextYear = 2027;
    if (last?.academicYear) {
      const m = last.academicYear.match(/(\d{4})/);
      if (m) nextYear = parseInt(m[1], 10) + (isSummer ? 0 : 1);
    }
    const academicYear = `${nextYear}/${nextYear + 1}`;
    const semNum = list.length + 1;
    const semName = isSummer
      ? `الفصل الصيفي (${academicYear})`
      : last?.semesterName.includes('الأول')
      ? `الفصل الثاني (${academicYear})`
      : `الفصل الأول (${academicYear})`;

    list.forEach((s) => {
      s.isGraduationSemester = false;
    });

    list.push({
      id: `sem-custom-${Date.now()}`,
      semesterNumber: semNum,
      semesterName: semName,
      academicYear,
      isSummer,
      isGraduationSemester: true,
      targetHours: isSummer ? 9 : 16,
      totalHours: 0,
      courses: [],
      workloadStatus: isSummer ? 'صيفي مركز' : 'خفيف',
      workloadColor: isSummer ? 'amber' : 'emerald',
    });

    setCustomSemesters(list);
    setPlanMode('custom');
    showToast(`تمت إضافة ${semName}`);
  };

  const handleRemoveEmptySemester = (semIdx: number) => {
    const list = ensureCustomClone();
    const target = list[semIdx];
    if (!target || target.isCurrentSemester || target.courses.length > 0) return;

    list.splice(semIdx, 1);
    list.forEach((s, idx) => {
      s.semesterNumber = idx + 1;
      s.isGraduationSemester = idx === list.length - 1;
    });
    setCustomSemesters(list);
    showToast(`تم حذف ${target.semesterName}`);
  };

  const handleResetCustomPlan = () => {
    if (!baseRoadmap) return;
    setCustomSemesters(JSON.parse(JSON.stringify(baseRoadmap.semesters)));
    setPlanMode('recommended');
    showToast('تمت إعادة تعيين الخطة إلى المسار المقترح');
  };

  const applySuggestion = (suggestion: PlanSuggestion) => {
    const action = suggestion.suggestedAction;
    if (!action) return;
    const list = ensureCustomClone();

    if (action.type === 'move_course' && action.courseNumber) {
      let fromIdx = action.fromSemesterId
        ? list.findIndex((s) => s.id === action.fromSemesterId)
        : -1;
      let toIdx = action.toSemesterId ? list.findIndex((s) => s.id === action.toSemesterId) : -1;
      const offset = list[0]?.isCurrentSemester ? 1 : 0;
      if (fromIdx === -1 && action.fromSemesterIndex !== undefined) fromIdx = action.fromSemesterIndex + offset;
      if (toIdx === -1 && action.toSemesterIndex !== undefined) toIdx = action.toSemesterIndex + offset;
      if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
        moveCourseToSemester(action.courseNumber, fromIdx, toIdx);
      }
    } else if (action.type === 'add_course' && action.courseNumber) {
      let toIdx = action.toSemesterId ? list.findIndex((s) => s.id === action.toSemesterId) : -1;
      const offset = list[0]?.isCurrentSemester ? 1 : 0;
      if (toIdx === -1 && action.toSemesterIndex !== undefined) toIdx = action.toSemesterIndex + offset;
      if (toIdx >= 0 && toIdx < list.length) {
        const normCode = normalizeCourseCode(action.courseNumber);
        const existing =
          validationResult?.unassignedCompulsoryCourses.find(
            (c) => normalizeCourseCode(c.courseNumber) === normCode
          ) ||
          validationResult?.availableElectivePool.find(
            (c) => normalizeCourseCode(c.courseNumber) === normCode
          );
        const cat = getOfficialCourse(action.courseNumber);
        const level = getCourseLevel(action.courseNumber, cat?.courseName || action.courseNumber);
        const item: PlannedCourseItem = existing || {
          courseNumber: action.courseNumber,
          courseName: cat?.courseName || action.courseNumber,
          creditHours: cat?.creditHours || 3,
          status: 'متبقية',
          category: cat?.category || 'متطلب خطة',
          level,
          difficulty: getCourseDifficulty(level, cat?.category || '', cat?.courseName || ''),
          reason: 'إضافة مقترحة من المدقق الأكاديمي',
          prerequisite: cat?.prerequisite || '—',
        };
        handleAddCourseToSemester(item, toIdx);
      }
    }
  };

  const handlePaceChange = (pace: 'light' | 'balanced' | 'fast') => {
    const maxReg = pace === 'fast' ? 18 : pace === 'light' ? 14 : 16;
    setConfig((prev) => ({ ...prev, pace, maxRegularHours: maxReg }));
    setPlanMode('recommended');
    setCustomSemesters(null);
  };

  const handleExportCsv = () => {
    if (!activeSemesters.length) return;
    const headers = [
      'الفصل',
      'السنة',
      'رقم المقرر',
      'اسم المقرر',
      'الساعات',
      'التصنيف',
      'نقاط أولوية الإرشاد',
      'المتطلب السابق',
    ];
    const rows: (string | number)[][] = [];
    activeSemesters.forEach((sem) => {
      sem.courses.forEach((c) => {
        rows.push([
          sem.semesterName,
          sem.academicYear,
          c.courseNumber,
          c.courseName,
          c.creditHours || 3,
          c.category || '—',
          c.priorityScore !== undefined ? c.priorityScore : '—',
          c.prerequisite || '—',
        ]);
      });
    });
    exportToCsv(
      `خريطة_التخرج_${planData?.studentId || 'جامعة_مؤتة'}_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
    showToast('تم تصدير خريطة التخرج إلى ملف Excel / CSV');
  };

  const handleCopyCode = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      showToast(`تم نسخ رقم المادة (${code})`);
    }
  };

  const priorCompletedForModal = useMemo(() => {
    const set = new Set<string>(['1801096', '1802096', '2200096', '2200099']);
    planData?.courses.forEach((c) => {
      if (c.status === 'منجزة' || c.status === 'مسجلة') {
        set.add(normalizeCourseCode(c.courseNumber));
      }
    });
    if (addCourseModalSemIdx !== null) {
      for (let i = 0; i < addCourseModalSemIdx; i++) {
        activeSemesters[i]?.courses.forEach((c) => set.add(normalizeCourseCode(c.courseNumber)));
      }
    }
    return set;
  }, [planData?.courses, addCourseModalSemIdx, activeSemesters]);

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !planData) {
    return (
      <ErrorState
        title="تعذر إنشاء خريطة التخرج"
        message={error}
        onRetry={() => fetchPlan(true)}
      />
    );
  }

  const completedHours = baseRoadmap?.completedHours || 0;
  const currentRegisteredHours = baseRoadmap?.currentRegisteredHours || 0;
  const remainingHours =
    validationResult?.totalScheduledRemainingHours ?? (baseRoadmap?.totalRemainingHours || 0);
  const totalDegreeHours = baseRoadmap?.totalDegreeHours || 132;
  const progressPercent = Math.min(
    100,
    Math.round(((completedHours + currentRegisteredHours) / totalDegreeHours) * 100)
  );
  const futureSemesters = activeSemesters.filter((s) => !s.isCurrentSemester);
  const estimatedGraduationSemester =
    futureSemesters[futureSemesters.length - 1]?.semesterName ||
    baseRoadmap?.estimatedGraduationSemester ||
    '—';

  const score = validationResult?.score ?? 100;
  const scoreBadgeText =
    score >= 90 ? 'ممتاز' : score >= 75 ? 'سليم أكاديمياً' : score >= 50 ? 'تنبيهات' : 'تعارضات حرجة';

  const modalPool =
    courseModalTab === 'compulsory'
      ? validationResult?.unassignedCompulsoryCourses || []
      : validationResult?.availableElectivePool || [];

  const filteredModalPool = modalPool.filter((c) => {
    if (!courseModalSearch.trim()) return true;
    const q = courseModalSearch.trim().toLowerCase();
    return c.courseName.toLowerCase().includes(q) || c.courseNumber.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <PrintHeader
        documentTitle="خريطة التخرج ومسار الفصول المقترحة"
        studentName={planData?.studentName}
        studentId={planData?.studentId}
        major={planData?.majorName}
        academicYear={estimatedGraduationSemester}
        extraStats={[
          { label: 'الساعات المنجزة', value: `${completedHours} س.م` },
          { label: 'الفصل الحالي', value: `${currentRegisteredHours} س.م` },
          { label: 'المتبقي للتسجيل', value: `${remainingHours} س.م` },
          { label: 'مؤشر السلامة', value: `${score}%` },
        ]}
      />

      <PageHeader
        title="خريطة التخرج الذكية"
        description={`${planData?.majorName || 'الخطة الدراسية'} • تخطيط الفصول المتبقية مع التحقق التلقائي من المتطلبات وسقوف الساعات.`}
        badge={planMode === 'custom' ? 'خطة مخصصة' : 'المسار المقترح'}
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

      {/* 4 Core KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        <StatCard
          label="التقدم التراكمي نحو التخرج"
          value={`${progressPercent}%`}
          progress={progressPercent}
          subtitle={`${completedHours} منجزة + ${currentRegisteredHours} حالياً`}
          badge={`${totalDegreeHours} س.م`}
          icon="trending_up"
          tone="teal"
        />
        <StatCard
          label="الساعات المتبقية للتسجيل"
          value={remainingHours}
          suffix="ساعة"
          subtitle={`موزعة على ${futureSemesters.length} فصول قادمة`}
          icon="pending_actions"
          tone="primary"
        />
        <StatCard
          label="موعد التخرج المتوقع"
          value={estimatedGraduationSemester.split('(')[0].trim()}
          subtitle={estimatedGraduationSemester}
          icon="school"
          tone="default"
        />
        <StatCard
          label="مؤشر السلامة الأكاديمية"
          value={`${score}%`}
          subtitle={
            validationResult
              ? `${validationResult.errorCount} أخطاء • ${validationResult.warningCount} تنبيهات`
              : 'مطابق لتعليمات الجامعة'
          }
          badge={scoreBadgeText}
          icon="verified"
          tone={score >= 90 ? 'teal' : score >= 75 ? 'primary' : score >= 50 ? 'amber' : 'rose'}
        />
      </section>

      {/* Advising Integration Banner */}
      {advisingData?.connected ? (
        <div className="p-3.5 rounded-xl bg-teal-50/80 border border-teal-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-teal-900 no-print">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[18px] text-teal-700 shrink-0">
              auto_awesome
            </span>
            <span>
              <strong>مدعومة بنظام الإرشاد الذكي:</strong> تم دمج نقاط أولوية التسجيل (
              {baseRoadmap?.advisingStats?.priorityCoursesCount || 0} مواد) وشجرة المتطلبات الرسمية للكلية في حساب الفصول.
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <label className="inline-flex items-center gap-1.5 font-semibold text-teal-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.useAdvisingPriority !== false}
                onChange={() => {
                  setConfig((prev) => ({
                    ...prev,
                    useAdvisingPriority: prev.useAdvisingPriority === false,
                  }));
                  setPlanMode('recommended');
                  setCustomSemesters(null);
                }}
                className="w-4 h-4 rounded accent-teal-700 cursor-pointer"
              />
              <span>الترتيب حسب أولوية الإرشاد</span>
            </label>
            <Link
              href="/advising"
              className="text-teal-800 hover:underline font-bold inline-flex items-center gap-0.5"
            >
              <span>تفاصيل الإرشاد</span>
              <span className="material-symbols-outlined text-[15px]">chevron_left</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-slate-100/80 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-700 no-print">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
              auto_awesome
            </span>
            <span>
              اربط <strong>نظام الإرشاد الأكاديمي</strong> لترتيب الفصول تلقائياً حسب نقاط الأولوية الرسمية ونسبة نجاح الزملاء وشجرة المتطلبات الحقيقية.
            </span>
          </div>
          <Link
            href="/advising"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white font-semibold shrink-0 self-start sm:self-auto"
          >
            <span className="material-symbols-outlined text-[15px]">link</span>
            <span>ربط الإرشاد الذكي</span>
          </Link>
        </div>
      )}

      {/* Main Sub-Navigation Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 overflow-x-auto">
          <button
            onClick={() => setActiveTab('timeline')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'timeline'
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">alt_route</span>
            <span>المسار الزمني ({activeSemesters.length} فصول)</span>
          </button>

          <button
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">fact_check</span>
            <span>التدقيق الأكاديمي</span>
            {(validationResult?.errorCount ?? 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                {validationResult?.errorCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('categories')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'categories'
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">category</span>
            <span>ملخص الفئات</span>
          </button>
        </div>

        {/* Mode Toggle */}
        {activeTab === 'timeline' && (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80 self-start">
            <button
              onClick={() => setPlanMode('recommended')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                planMode === 'recommended'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              المسار المقترح
            </button>
            <button
              onClick={() => setPlanMode('custom')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                planMode === 'custom'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              تخصيص يدوي
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Timeline & Custom Builder */}
      {activeTab === 'timeline' && (
        <div className="space-y-5">
          {/* Compact Controls Bar */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-4 flex flex-wrap items-center justify-between gap-4 no-print">
            {planMode === 'recommended' ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500 ml-1">سرعة التخرج:</span>
                  {(
                    [
                      { key: 'light', label: 'مخفف (14 س)' },
                      { key: 'balanced', label: 'متوازن (16 س)' },
                      { key: 'fast', label: 'مكثف (18 س)' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.key}
                      onClick={() => handlePaceChange(p.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        config.pace === p.key
                          ? 'bg-primary text-white border-primary'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={config.includeSummer}
                    onChange={() => {
                      setConfig((prev) => ({ ...prev, includeSummer: !prev.includeSummer }));
                      setCustomSemesters(null);
                    }}
                    className="w-4 h-4 rounded accent-primary cursor-pointer"
                  />
                  <span>تضمين الفصول الصيفية</span>
                </label>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => handleAddSemester(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-container transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    <span>إضافة فصل عادي</span>
                  </button>
                  <button
                    onClick={() => handleAddSemester(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">wb_sunny</span>
                    <span>إضافة فصل صيفي</span>
                  </button>
                </div>

                <button
                  onClick={handleResetCustomPlan}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">restart_alt</span>
                  <span>إعادة للمسار المقترح</span>
                </button>
              </>
            )}
          </div>

          {/* Unassigned Compulsory Warning */}
          {validationResult && validationResult.unassignedCompulsoryCourses.length > 0 && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900 no-print">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-rose-600 mt-0.5 shrink-0">
                  error_outline
                </span>
                <div>
                  <p className="font-bold">
                    يوجد {validationResult.unassignedCompulsoryCourses.length} مساق إجباري غير مجدول ({validationResult.missingCompulsoryHours} س.م)
                  </p>
                  <p className="text-rose-700 mt-0.5">
                    أضف هذه المساقات لأحد الفصول القادمة لاستيفاء متطلبات التخرج.
                  </p>
                </div>
              </div>
              {activeSemesters.length > 0 && (
                <button
                  onClick={() => {
                    const lastFutureIdx = activeSemesters.length - 1;
                    setCourseModalTab('compulsory');
                    setAddCourseModalSemIdx(lastFutureIdx);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold shrink-0 cursor-pointer"
                >
                  عرض وإضافة
                </button>
              )}
            </div>
          )}

          {/* Semesters Grid */}
          {activeSemesters.length === 0 ? (
            <SectionCard>
              <EmptyState
                icon="school"
                title="أتممت جميع متطلبات التخرج"
                description="لا توجد فصول متبقية للجدولة."
              />
            </SectionCard>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {activeSemesters.map((sem, sIdx) => {
                const workload = validationResult?.semesterWorkloadMap[sem.id];
                const isOverloaded = workload?.isOverloaded;

                return (
                  <SectionCard
                    key={sem.id}
                    noPadding
                    className={
                      isOverloaded
                        ? 'border-rose-300'
                        : sem.isCurrentSemester
                        ? 'border-sky-200'
                        : sem.isGraduationSemester
                        ? 'border-teal-300'
                        : ''
                    }
                    title={sem.semesterName}
                    subtitle={
                      sem.isCurrentSemester
                        ? 'مسجل حالياً في البوابة — قيد الدراسة'
                        : `${sem.courses.length} مساقات • ${sem.workloadStatus}`
                    }
                    icon={
                      sem.isCurrentSemester
                        ? 'schedule'
                        : sem.isGraduationSemester
                        ? 'school'
                        : sem.isSummer
                        ? 'wb_sunny'
                        : 'calendar_month'
                    }
                    headerRight={
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          variant={
                            isOverloaded
                              ? 'danger'
                              : sem.isCurrentSemester
                              ? 'info'
                              : sem.isGraduationSemester
                              ? 'success'
                              : 'primary'
                          }
                        >
                          {sem.totalHours} س.م
                          {workload && !sem.isCurrentSemester ? ` / ${workload.maxAllowed}` : ''}
                        </StatusBadge>
                        {planMode === 'custom' && !sem.isCurrentSemester && (
                          <button
                            onClick={() => {
                              setCourseModalSearch('');
                              setAddCourseModalSemIdx(sIdx);
                            }}
                            title="إضافة مقرر لهذا الفصل"
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-primary hover:text-white text-slate-700 transition-colors cursor-pointer no-print"
                          >
                            <span className="material-symbols-outlined text-[16px]">add</span>
                          </button>
                        )}
                        {planMode === 'custom' && !sem.isCurrentSemester && sem.courses.length === 0 && (
                          <button
                            onClick={() => handleRemoveEmptySemester(sIdx)}
                            title="حذف الفصل الفارغ"
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors cursor-pointer no-print"
                          >
                            <span className="material-symbols-outlined text-[16px]">delete_outline</span>
                          </button>
                        )}
                      </div>
                    }
                  >
                    {sem.courses.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-400">
                        فصل فارغ — اضغط (+) لإضافة مقررات
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {sem.courses.map((course) => {
                          const prereqStatus =
                            validationResult?.coursePrereqMap[`${course.courseNumber}_${sem.id}`];
                          const hasPrereqError = prereqStatus && !prereqStatus.isMet;

                          return (
                            <div
                              key={course.courseNumber}
                              className={`px-5 py-3 flex items-start justify-between gap-3 transition-colors ${
                                hasPrereqError ? 'bg-rose-50/50' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyCode(course.courseNumber)}
                                    title="نسخ رقم المادة"
                                    className="font-mono tabular-nums text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded cursor-pointer"
                                    dir="ltr"
                                  >
                                    {course.courseNumber}
                                  </button>
                                  <span className="text-xs font-bold text-slate-900">
                                    {course.courseName}
                                  </span>
                                  {course.priorityScore !== undefined && !sem.isCurrentSemester && (
                                    <StatusBadge
                                      variant={course.priorityScore >= 25 ? 'success' : 'primary'}
                                    >
                                      {course.advisingRank ? `#${course.advisingRank} • ` : ''}
                                      {course.priorityScore} نقطة
                                    </StatusBadge>
                                  )}
                                  {course.isElectiveChoice && (
                                    <StatusBadge variant="neutral">اختياري</StatusBadge>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                                  <span>{course.creditHours} س.م</span>
                                  {course.unlockedCount !== undefined &&
                                    course.unlockedCount > 0 &&
                                    !sem.isCurrentSemester && (
                                      <span className="text-teal-700 font-medium">
                                        • تفتح {course.unlockedCount} مادة
                                      </span>
                                    )}
                                  {course.peerPassPct !== undefined &&
                                    course.peerPassPct > 0 &&
                                    !sem.isCurrentSemester && (
                                      <span>• {course.peerPassPct}% من الدفعة</span>
                                    )}
                                  {prereqStatus?.hasPrereq && (
                                    <span
                                      className={
                                        hasPrereqError
                                          ? 'text-rose-700 font-semibold'
                                          : prereqStatus.isCurrentlyEnrolled
                                          ? 'text-amber-700'
                                          : 'text-slate-500'
                                      }
                                    >
                                      • متطلب: {prereqStatus.prereqName}
                                      {hasPrereqError
                                        ? ' (غير مستوفى)'
                                        : prereqStatus.isCurrentlyEnrolled
                                        ? ' (قيد الدراسة)'
                                        : ''}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {!sem.isCurrentSemester && planMode === 'custom' && (
                                <div className="flex items-center gap-1.5 shrink-0 no-print">
                                  <select
                                    aria-label="نقل إلى فصل"
                                    value={sIdx}
                                    onChange={(e) =>
                                      moveCourseToSemester(
                                        course.courseNumber,
                                        sIdx,
                                        parseInt(e.target.value, 10)
                                      )
                                    }
                                    className="h-7 px-2 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-700 cursor-pointer"
                                  >
                                    {activeSemesters.map((targetSem, tIdx) =>
                                      targetSem.isCurrentSemester ? null : (
                                        <option key={targetSem.id} value={tIdx}>
                                          {targetSem.semesterName.split('(')[0].trim()}
                                        </option>
                                      )
                                    )}
                                  </select>
                                  <button
                                    onClick={() =>
                                      handleRemoveCourseFromSemester(course.courseNumber, sIdx)
                                    }
                                    title="إزالة المقرر"
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                  >
                                    <span className="material-symbols-outlined text-[16px]">close</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </SectionCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Academic Audit & Suggestions */}
      {activeTab === 'audit' && validationResult && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <SectionCard
              title="نتائج الفحص الأكاديمي"
              subtitle={`${validationResult.passCount} سليم • ${validationResult.warningCount} تنبيه • ${validationResult.errorCount} أخطاء`}
              icon="fact_check"
              noPadding
            >
              <div className="divide-y divide-slate-100">
                {validationResult.checks.map((check) => (
                  <div key={check.id} className="p-4 flex items-start gap-3">
                    <span
                      className={`material-symbols-outlined text-[20px] shrink-0 mt-0.5 ${
                        check.status === 'pass'
                          ? 'text-teal-600'
                          : check.status === 'warning'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {check.status === 'pass'
                        ? 'check_circle'
                        : check.status === 'warning'
                        ? 'warning'
                        : 'error'}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-slate-900">{check.title}</p>
                      <p className="text-xs text-slate-600 leading-relaxed">{check.message}</p>
                      {check.details && (
                        <p className="text-[11px] text-slate-500 mt-1">{check.details}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <div className="lg:col-span-5">
            <SectionCard
              title="توصيات التحسين"
              subtitle="إجراءات مقترحة لحل التعارضات وتحسين توازن العبء"
              icon="lightbulb"
            >
              {validationResult.suggestions.length === 0 ? (
                <EmptyState
                  icon="task_alt"
                  title="الخطة سليمة ومتوازنة"
                  description="لا توجد أي تعارضات أو توصيات تعديل حالياً."
                />
              ) : (
                <div className="space-y-3">
                  {validationResult.suggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">{sug.title}</p>
                        <StatusBadge
                          variant={
                            sug.severity === 'critical'
                              ? 'danger'
                              : sug.severity === 'warning'
                              ? 'warning'
                              : 'info'
                          }
                        >
                          {sug.severity === 'critical'
                            ? 'حرج'
                            : sug.severity === 'warning'
                            ? 'تنبيه'
                            : 'توصية'}
                        </StatusBadge>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{sug.description}</p>
                      {sug.suggestedAction && (
                        <button
                          onClick={() => {
                            applySuggestion(sug);
                            setActiveTab('timeline');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <span>{sug.actionText || 'تطبيق الاقتراح'}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* TAB 3: Categories Summary Table */}
      {activeTab === 'categories' && baseRoadmap && (
        <SectionCard
          title="ملخص الساعات حسب فئات الخطة"
          subtitle="مطابقة الساعات المطلوبة والمنجزة والمسجلة حالياً والمتبقية"
          icon="category"
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">فئة المتطلب</th>
                  <th className="py-3 px-4 text-center">المطلوب</th>
                  <th className="py-3 px-4 text-center">المنجز</th>
                  <th className="py-3 px-4 text-center">قيد الدراسة</th>
                  <th className="py-3 px-4 text-center">المتبقي للتسجيل</th>
                  <th className="py-3 px-5 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {baseRoadmap.categoriesSummary.map((cat) => (
                  <tr key={cat.categoryId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-5 font-bold text-slate-900">{cat.name}</td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums text-slate-700">
                      {cat.requiredHours} س
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-teal-700">
                      {cat.completedHours} س
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-sky-700">
                      {cat.enrolledHours} س
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums font-bold text-slate-900">
                      {cat.remainingHours} س
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <StatusBadge
                        variant={
                          cat.status === 'مكتمل'
                            ? 'success'
                            : cat.status.includes('قيد الدراسة')
                            ? 'info'
                            : 'neutral'
                        }
                      >
                        {cat.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Add Course Modal */}
      {addCourseModalSemIdx !== null && activeSemesters[addCourseModalSemIdx] && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 no-print"
        >
          <div className="bg-white max-w-lg w-full rounded-2xl border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  إضافة مقرر إلى {activeSemesters[addCourseModalSemIdx].semesterName}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اختر من المقررات الإجبارية غير المجدولة أو حوض الاختياري
                </p>
              </div>
              <button
                onClick={() => setAddCourseModalSemIdx(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  onClick={() => setCourseModalTab('compulsory')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    courseModalTab === 'compulsory' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  إجباري غير مجدول ({validationResult?.unassignedCompulsoryCourses.length || 0})
                </button>
                <button
                  onClick={() => setCourseModalTab('elective')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    courseModalTab === 'elective' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  اختياري متاح ({validationResult?.availableElectivePool.length || 0})
                </button>
              </div>

              <input
                type="text"
                value={courseModalSearch}
                onChange={(e) => setCourseModalSearch(e.target.value)}
                placeholder="ابحث باسم أو رقم المقرر..."
                className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredModalPool.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  لا توجد مقررات متاحة في هذا القسم
                </div>
              ) : (
                filteredModalPool.map((c) => {
                  const prereqCode = getOfficialPrerequisiteCode(c.courseNumber);
                  const isCoreq = isCourseCorequisite(c.courseNumber);
                  const eligible =
                    !prereqCode ||
                    priorCompletedForModal.has(normalizeCourseCode(prereqCode)) ||
                    (isCoreq &&
                      activeSemesters[addCourseModalSemIdx].courses.some(
                        (sc) => normalizeCourseCode(sc.courseNumber) === normalizeCourseCode(prereqCode)
                      ));

                  return (
                    <div
                      key={c.courseNumber}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{c.courseName}</p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono tabular-nums" dir="ltr">
                            {c.courseNumber}
                          </span>
                          <span>• {c.creditHours} س.م</span>
                          {!eligible && (
                            <span className="text-rose-600 font-semibold">• المتطلب غير مستوفى</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => handleAddCourseToSemester(c, addCourseModalSemIdx)}
                        className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        إضافة
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ToastBanner message={toastMessage} onDismiss={() => setToastMessage(null)} />
      <PrintFooter />
    </div>
  );
}
