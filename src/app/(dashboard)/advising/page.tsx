'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  AdvisingFullData,
  AdvisingGraphNode,
  AdvisingNodeStatus,
} from '@/lib/schemas/advising.schema';
import { exportToCsv } from '@/lib/export-utils';
import { PrintHeader, PrintFooter } from '@/components/print-header';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge, type BadgeVariant } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ToastBanner } from '@/components/ui/toast-banner';

const STATUS_META: Record<
  AdvisingNodeStatus,
  { label: string; variant: BadgeVariant; cardClass: string; icon: string }
> = {
  completed: {
    label: 'مكتملة',
    variant: 'success',
    cardClass: 'bg-teal-50/70 border-teal-200 text-teal-950 hover:border-teal-400',
    icon: 'check_circle',
  },
  registered: {
    label: 'مسجلة حالياً',
    variant: 'info',
    cardClass: 'bg-sky-50/70 border-sky-200 text-sky-950 hover:border-sky-400',
    icon: 'schedule',
  },
  eligible: {
    label: 'مؤهل للتسجيل',
    variant: 'primary',
    cardClass: 'bg-white border-primary/40 text-slate-900 hover:border-primary',
    icon: 'bolt',
  },
  conditional: {
    label: 'مشروط بالنجاح',
    variant: 'warning',
    cardClass: 'bg-amber-50/70 border-amber-300 border-dashed text-amber-950 hover:border-amber-500',
    icon: 'pending',
  },
  blocked: {
    label: 'غير مؤهل بعد',
    variant: 'neutral',
    cardClass: 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300',
    icon: 'lock',
  },
};

export default function AdvisingPage() {
  const router = useRouter();
  const [data, setData] = useState<AdvisingFullData | null>(null);
  const [connected, setConnected] = useState<boolean>(false);
  const [expiredNotice, setExpiredNotice] = useState<boolean>(false);
  const [studentIdHint, setStudentIdHint] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Connect form state
  const [advisingPassword, setAdvisingPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  // UI workspace states
  const [activeTab, setActiveTab] = useState<'priority' | 'tree' | 'completed'>('priority');
  const [expandedCourseCode, setExpandedCourseCode] = useState<string | null>(null);
  const [treeStatusFilter, setTreeStatusFilter] = useState<'all' | AdvisingNodeStatus>('all');
  const [treeSearch, setTreeSearch] = useState('');
  const [selectedNodeCode, setSelectedNodeCode] = useState<string | null>(null);
  const [completedSearch, setCompletedSearch] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  const fetchAdvising = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/advising${force ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      const json = await res.json();
      if (!res.ok) {
        setError(json.message || 'تعذر جلب بيانات نظام الإرشاد الأكاديمي');
        return;
      }

      if (!json.connected) {
        setConnected(false);
        setData(null);
        setStudentIdHint(json.studentId || '');
        setExpiredNotice(Boolean(json.expired));
        return;
      }

      setConnected(true);
      setExpiredNotice(false);
      setData(json as AdvisingFullData);
      if (json.recommendedCourses?.length > 0 && !expandedCourseCode) {
        setExpandedCourseCode(json.recommendedCourses[0].courseNumber);
      }
      if (json.graph?.nodes?.length > 0 && !selectedNodeCode) {
        const firstPriority =
          json.recommendedCourses?.[0]?.courseNumber || json.graph.nodes[0].courseNumber;
        setSelectedNodeCode(firstPriority);
      }
      if (force) {
        showToast('تم تحديث بيانات الإرشاد والشعب المفتوحة بنجاح');
      }
    } catch {
      setError('حدث خطأ في الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAdvising();
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectError(null);

    if (!advisingPassword.trim()) {
      setConnectError('يرجى إدخال كلمة مرور الإرشاد (الرقم الوطني)');
      return;
    }

    setConnecting(true);
    try {
      const res = await fetch('/api/advising/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: advisingPassword.trim() }),
      });

      if (res.status === 401) {
        const json = await res.json().catch(() => ({}));
        if (json.error === 'SESSION_EXPIRED') {
          router.push('/login');
          return;
        }
        setConnectError(json.error || 'كلمة المرور (الرقم الوطني) غير صحيحة');
        return;
      }

      const json = await res.json();
      if (!res.ok || !json.success) {
        setConnectError(json.error || 'تعذر الربط مع نظام الإرشاد الأكاديمي');
        return;
      }

      setAdvisingPassword('');
      setExpiredNotice(false);
      showToast('تم ربط نظام الإرشاد الأكاديمي بنجاح');
      await fetchAdvising(true);
    } catch {
      setConnectError('تعذر الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await fetch('/api/advising/disconnect', { method: 'POST' });
      setConnected(false);
      setData(null);
      showToast('تم فصل الربط مع نظام الإرشاد الأكاديمي');
    } catch {
      showToast('تعذر فصل الربط حالياً');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleCopyCode = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      showToast(`تم نسخ رقم المادة (${code})`);
    }
  };

  const handleExportCsv = () => {
    if (!data?.recommendedCourses.length) return;
    const headers = [
      'الأولوية #',
      'رقم المادة',
      'اسم المادة',
      'الساعات',
      'نوع المتطلب',
      'تفتح مواد أخرى',
      '% الزملاء الناجحين',
      'نقاط الأولوية',
      'طريقة الحساب',
      'إتاحة مشروطة',
    ];
    const rows = data.recommendedCourses.map((c) => [
      c.rank,
      c.courseNumber,
      c.courseName,
      c.creditHours,
      c.requirementType,
      c.unlocksCount,
      `${c.peerPassPct}%`,
      c.priorityScore,
      c.priorityFormula,
      c.conditionalPrereq ? `مشروط بالنجاح في ${c.conditionalPrereq}` : 'مباشر',
    ]);
    exportToCsv(
      `الإرشاد_الأكاديمي_${data.student.studentId || 'جامعة_مؤتة'}_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
    showToast('تم تصدير جدول أولويات التسجيل إلى Excel / CSV');
  };

  const nodeByCode = useMemo(() => {
    const map = new Map<string, AdvisingGraphNode>();
    data?.graph.nodes.forEach((n) => map.set(n.courseNumber, n));
    return map;
  }, [data?.graph.nodes]);

  const selectedNode = selectedNodeCode ? nodeByCode.get(selectedNodeCode) || null : null;

  const tiersList = useMemo(() => {
    if (!data?.graph.nodes.length) return [];
    const grouped = new Map<number, AdvisingGraphNode[]>();
    for (const node of data.graph.nodes) {
      if (treeStatusFilter !== 'all' && node.status !== treeStatusFilter) continue;
      if (treeSearch.trim()) {
        const q = treeSearch.trim().toLowerCase();
        if (
          !node.courseName.toLowerCase().includes(q) &&
          !node.courseNumber.toLowerCase().includes(q)
        ) {
          continue;
        }
      }
      const arr = grouped.get(node.tier) || [];
      arr.push(node);
      grouped.set(node.tier, arr);
    }
    return Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
  }, [data?.graph.nodes, treeStatusFilter, treeSearch]);

  const filteredCompleted = useMemo(() => {
    const list = data?.completedCourses || [];
    if (!completedSearch.trim()) return list;
    const q = completedSearch.trim().toLowerCase();
    return list.filter(
      (c) => c.courseName.toLowerCase().includes(q) || c.courseNumber.toLowerCase().includes(q)
    );
  }, [data?.completedCourses, completedSearch]);

  if (loading) {
    return <PageSkeleton cards={4} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر تحميل الإرشاد الأكاديمي"
        message={error}
        onRetry={() => fetchAdvising(true)}
      />
    );
  }

  // Disconnected State — Clean 1-Step Connect Card
  if (!connected || !data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="الإرشاد الأكاديمي الذكي"
          description="ربط مباشر مع نظام الإرشاد الإلكتروني للكلية (eportal.mutah.edu.jo/advising_app) لجلب أولويات التسجيل وشجرة المتطلبات الرسمية."
          badge="غير مربوط"
        />

        {expiredNotice && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[18px] text-amber-600 shrink-0">
              schedule
            </span>
            <span>انتهت صلاحية جلسة نظام الإرشاد الأكاديمي، يرجى إعادة إدخال الرقم الوطني لتجديد الربط.</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Right: Feature Benefits */}
          <div className="lg:col-span-7">
            <SectionCard
              title="ماذا يضيف ربط نظام الإرشاد الأكاديمي؟"
              subtitle="بيانات حقيقية من خادم الكلية غير متوفرة في بوابة التسجيل التقليدية"
              icon="auto_awesome"
            >
              <div className="space-y-4">
                {[
                  {
                    icon: 'leaderboard',
                    title: 'ترتيب أولوية تنزيل المواد بالمعادلة الرسمية',
                    desc: 'يحسب نظام الكلية نقاط أولوية لكل مادة بناءً على عدد المواد اللاحقة التي تفتحها ونسبة الزملاء الناجحين فيها من دفعتك، مع تمييز مواد صميم التخصص والمختبرات المرتبطة.',
                  },
                  {
                    icon: 'event_seat',
                    title: 'دمج فوري مع الشعب المفتوحة والمقاعد الشاغرة',
                    desc: 'نعرض بجانب كل مادة موصى بها الشعب المطروحة حالياً في جريدة المواد (Subp)، أسماء الدكاترة، الأوقات، والمقاعد المتاحة مع انتقال سريع للتسجيل أو طلب التوسعة.',
                  },
                  {
                    icon: 'account_tree',
                    title: 'شجرة المتطلبات الهرمية التفاعلية (لكل التخصصات)',
                    desc: 'استخراج شجرة الاعتمادية الحقيقية لخطتك الدراسية مصنفة بـ 5 حالات (مكتملة، مسجلة، مؤهلة، مشروطة، محجوبة) مع استعراض تفاعلي لما تفتحه كل مادة.',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70"
                  >
                    <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">{item.title}</h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          {/* Left: Connect Form */}
          <div className="lg:col-span-5">
            <SectionCard
              title="ربط حساب الإرشاد الأكاديمي"
              subtitle="اتصال آمن ومباشر بدون CAPTCHA"
              icon="link"
            >
              <form onSubmit={handleConnect} className="space-y-4">
                {connectError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2">
                    <span className="material-symbols-outlined text-[16px] text-rose-600 mt-0.5 shrink-0">
                      error_outline
                    </span>
                    <span>{connectError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    الرقم الجامعي (مرتبط بجلستك الحالية)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={studentIdHint || '—'}
                    readOnly
                    className="w-full h-10 px-3 rounded-lg bg-slate-100 border border-slate-200 text-sm font-mono tabular-nums text-slate-600 text-left cursor-not-allowed"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="advisingPassword"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    كلمة المرور (الرقم الوطني / كلمة مرور الإرشاد)
                  </label>
                  <div className="relative">
                    <input
                      id="advisingPassword"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      value={advisingPassword}
                      onChange={(e) => setAdvisingPassword(e.target.value)}
                      placeholder="أدخل كلمة مرور نظام الإرشاد"
                      className="w-full h-10 px-3 pl-9 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono text-left focus:outline-none focus:bg-white focus:border-primary"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPassword ? 'إخفاء' : 'إظهار'}
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={connecting}
                  className="w-full h-10 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {connecting ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] animate-spin">
                        progress_activity
                      </span>
                      <span>جارٍ الربط وجلب التوصيات...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">link</span>
                      <span>ربط نظام الإرشاد الأكاديمي</span>
                    </>
                  )}
                </button>

                <div className="pt-3 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-500">
                  <span className="material-symbols-outlined text-[16px] text-teal-600 shrink-0">
                    verified_user
                  </span>
                  <span>
                    لا يتم حفظ الرقم الوطني أو كلمة المرور إطلاقاً؛ تُحفظ كوكي الجلسة فقط داخل كوكي مشفرة HttpOnly وتُلغى فور تسجيل الخروج.
                  </span>
                </div>
              </form>
            </SectionCard>
          </div>
        </div>

        <ToastBanner message={toastMessage} onDismiss={() => setToastMessage(null)} />
      </div>
    );
  }

  // Connected State Metrics
  const topCourse = data.recommendedCourses[0];
  const conditionalCount = data.recommendedCourses.filter((c) => Boolean(c.conditionalPrereq)).length;
  const totalGraphNodes = data.graph.nodes.length;
  const completedGraphNodes = data.graph.nodes.filter((n) => n.status === 'completed').length;
  const graphPercent =
    totalGraphNodes > 0 ? Math.round((completedGraphNodes / totalGraphNodes) * 100) : 0;
  const completedCreditsTotal = data.completedCourses.reduce((sum, c) => sum + c.creditHours, 0);

  return (
    <div className="space-y-6">
      <PrintHeader
        documentTitle="تقرير الإرشاد الأكاديمي وأولويات التسجيل"
        studentName={data.student.studentName}
        studentId={data.student.studentId}
        major={`تخصص ${data.student.majorCode} • خطة ${data.student.planYear}`}
        extraStats={[
          { label: 'الساعات الموصى بها', value: `${data.totalRecommendedHours} س.م` },
          { label: 'المواد الموصى بها', value: `${data.recommendedCourses.length}` },
          { label: 'مواد خطة الكلية المكتملة', value: `${completedGraphNodes}/${totalGraphNodes}` },
        ]}
      />

      <PageHeader
        title="الإرشاد الأكاديمي الذكي"
        description={`${data.student.studentName} • خطة ${data.student.planYear} • توصيات الكلية الرسمية مدمجة مع الشعب المفتوحة من جريدة المواد.`}
        badge="متصل بنظام الإرشاد"
        actions={
          <>
            <button
              onClick={() => fetchAdvising(true)}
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary-container transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">print</span>
              <span>PDF</span>
            </button>
            <button
              onClick={handleDisconnect}
              disabled={disconnecting}
              title="فصل الربط مع نظام الإرشاد"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]">link_off</span>
              <span className="hidden sm:inline">فصل الربط</span>
            </button>
          </>
        }
      />

      {/* 4 Core KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        <StatCard
          label="الساعات الموصى بها للفصل القادم"
          value={data.totalRecommendedHours}
          suffix="ساعة"
          subtitle={`${data.recommendedCourses.length} مواد مرتبة حسب الأولوية`}
          icon="schedule"
          tone="primary"
        />
        <StatCard
          label="أعلى مادة أولوية"
          value={topCourse ? `${topCourse.priorityScore}` : '—'}
          suffix={topCourse ? 'نقطة' : undefined}
          subtitle={topCourse ? topCourse.courseName : 'لا توجد توصيات'}
          badge={topCourse ? `#1` : undefined}
          icon="leaderboard"
          tone="teal"
        />
        <StatCard
          label="إنجاز شجرة الكلية والتخصص"
          value={`${graphPercent}%`}
          progress={graphPercent}
          subtitle={`${completedGraphNodes} من ${totalGraphNodes} مادة مكتملة`}
          badge={`${data.registeredCourses.length} مسجلة`}
          icon="account_tree"
          tone="teal"
        />
        <StatCard
          label="مواد بإتاحة مشروطة"
          value={conditionalCount}
          suffix="مواد"
          subtitle="تعتمد على نجاحك في مواد الفصل الحالي"
          icon="pending"
          tone={conditionalCount > 0 ? 'amber' : 'default'}
        />
      </section>

      {/* Main 3-Tab Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 overflow-x-auto no-print">
        <button
          onClick={() => setActiveTab('priority')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'priority'
              ? 'bg-white text-primary shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">leaderboard</span>
          <span>أولوية التسجيل والشعب ({data.recommendedCourses.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('tree')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'tree'
              ? 'bg-white text-primary shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">account_tree</span>
          <span>شجرة المتطلبات الهرمية ({totalGraphNodes})</span>
        </button>

        <button
          onClick={() => setActiveTab('completed')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'completed'
              ? 'bg-white text-primary shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">check_circle</span>
          <span>المواد المكتملة ({data.completedCourses.length})</span>
        </button>
      </div>

      {/* TAB 1: Priority Ranked Courses + Live Subp Sections */}
      {activeTab === 'priority' && (
        <div className="space-y-6">
          {/* Formula Info Strip */}
          <div className="p-3.5 rounded-xl bg-slate-100/80 border border-slate-200/80 flex items-start gap-2.5 text-xs text-slate-600 no-print">
            <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5">
              functions
            </span>
            <p className="leading-relaxed">
              <strong className="text-slate-800">معادلة الأولوية الرسمية:</strong>{' '}
              (عدد المواد التي تفتحها × 15) + (% الزملاء الناجحين × 2 لمواد صميم التخصص أو × 1 لغيرها)، والمختبرات ترث نفس أولوية مادتها النظرية.
            </p>
          </div>

          <SectionCard
            title="المواد الموصى بتسجيلها للفصل القادم"
            subtitle="مرتبة تنازلياً حسب الأولوية الأكاديمية مع حالة الشعب الحية من جريدة المواد"
            icon="leaderboard"
            noPadding
          >
            {data.recommendedCourses.length === 0 ? (
              <EmptyState
                icon="task_alt"
                title="لا توجد مواد موصى بها حالياً"
                description="أنهيت جميع مواد خطة الكلية والتخصص المتاحة للتوصية."
              />
            ) : (
              <div className="divide-y divide-slate-200/80">
                {data.recommendedCourses.map((course) => {
                  const sections = course.liveSections || [];
                  const openSections = sections.filter((s) => !s.isFull);
                  const totalAvailableSeats = openSections.reduce((s, x) => s + x.availableSeats, 0);
                  const isExpanded = expandedCourseCode === course.courseNumber;

                  return (
                    <div key={course.courseNumber} className="bg-white">
                      <div className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors">
                        {/* Right: Rank + Course Info */}
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono tabular-nums font-bold text-sm shrink-0 ${
                              course.rank === 1
                                ? 'bg-primary text-white'
                                : course.rank <= 3
                                ? 'bg-teal-50 text-teal-700 border border-teal-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            #{course.rank}
                          </div>

                          <div className="min-w-0 space-y-1.5 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleCopyCode(course.courseNumber)}
                                title="نسخ رقم المادة"
                                className="font-mono tabular-nums text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded cursor-pointer"
                                dir="ltr"
                              >
                                {course.courseNumber}
                              </button>
                              <h3 className="text-sm font-bold text-slate-900">
                                {course.courseName}
                              </h3>
                              <StatusBadge variant="neutral">{course.creditHours} س.م</StatusBadge>
                              <StatusBadge variant="primary">{course.requirementType}</StatusBadge>
                              {course.isCoreMajor && (
                                <StatusBadge variant="success">صميم التخصص</StatusBadge>
                              )}
                              {course.linkedLabOf && (
                                <StatusBadge variant="info">
                                  مختبر مرتبط بـ {course.linkedLabOf}
                                </StatusBadge>
                              )}
                              {course.conditionalPrereq && (
                                <StatusBadge variant="warning" icon="pending">
                                  مشروط بالنجاح في {course.conditionalPrereq}
                                </StatusBadge>
                              )}
                            </div>

                            <div className="flex items-center gap-4 flex-wrap text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-[15px] text-teal-600">
                                  lock_open
                                </span>
                                تفتح <strong className="text-slate-900">{course.unlocksCount}</strong> مادة
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-[15px] text-primary">
                                  groups
                                </span>
                                اجتازها <strong className="text-slate-900 font-mono tabular-nums">{course.peerPassPct}%</strong> من الدفعة
                              </span>
                              {course.priorityFormula && (
                                <span className="text-[11px] text-slate-400">
                                  {course.priorityFormula}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Left: Score + Live Subp Status Toggle */}
                        <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                          <div className="text-center px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 min-w-[78px]">
                            <span className="block text-base font-bold font-mono tabular-nums text-primary leading-none">
                              {course.priorityScore}
                            </span>
                            <span className="text-[10px] text-slate-500 font-semibold">نقطة أولوية</span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCourseCode(isExpanded ? null : course.courseNumber)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer no-print"
                          >
                            {sections.length === 0 ? (
                              <span className="text-slate-500">الشعب (غير مطروحة)</span>
                            ) : openSections.length > 0 ? (
                              <span className="text-teal-700">
                                {openSections.length} شعب متاحة ({totalAvailableSeats} مقعد)
                              </span>
                            ) : (
                              <span className="text-rose-700">
                                {sections.length} شعب (مغلقة)
                              </span>
                            )}
                            <span className="material-symbols-outlined text-[16px] text-slate-400">
                              {isExpanded ? 'expand_less' : 'expand_more'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Expanded Live Sections from SubpClient */}
                      {isExpanded && (
                        <div className="px-5 py-4 bg-slate-50/80 border-t border-slate-100 space-y-3 no-print">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-800">
                              الشعب المطروحة حالياً في جريدة المواد ({sections.length})
                            </span>
                            <div className="flex items-center gap-2">
                              <Link
                                href="/registration"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white text-[11px] font-semibold hover:bg-primary-container transition-colors"
                              >
                                <span className="material-symbols-outlined text-[14px]">add</span>
                                <span>الذهاب للتسجيل</span>
                              </Link>
                              <Link
                                href="/registration/expansion"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold hover:bg-slate-100 transition-colors"
                              >
                                <span className="material-symbols-outlined text-[14px]">open_in_full</span>
                                <span>طلب توسعة</span>
                              </Link>
                            </div>
                          </div>

                          {sections.length === 0 ? (
                            <p className="text-xs text-slate-500 py-2">
                              لم يتم العثور على شعب مطروحة لهذه المادة في جريدة المواد للفصل الحالي.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                              {sections.map((sec) => (
                                <div
                                  key={sec.section}
                                  className="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">شعبة {sec.section}</span>
                                    <StatusBadge variant={sec.isFull ? 'danger' : 'success'}>
                                      {sec.isFull
                                        ? `مغلقة (${sec.enrolled}/${sec.capacity})`
                                        : `${sec.availableSeats} متاح (${sec.enrolled}/${sec.capacity})`}
                                    </StatusBadge>
                                  </div>
                                  <p className="text-slate-700 font-medium truncate">
                                    {sec.instructor || 'هيئة التدريس'}
                                  </p>
                                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                                    <span>{sec.days || '—'}</span>
                                    <span className="font-mono tabular-nums text-teal-700 font-semibold" dir="ltr">
                                      {sec.timeFrom}-{sec.timeTo}
                                    </span>
                                    <span className="truncate max-w-[110px]">{sec.room || '—'}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          {/* Currently Registered Courses Treated as Passed */}
          {data.registeredCourses.length > 0 && (
            <SectionCard
              title="المواد المسجلة حالياً (مُحتسبة كناجحة للتخطيط)"
              subtitle="يعاملها نظام الإرشاد كناجحة لفتح المواد المعتمدة عليها للفصل القادم"
              icon="schedule"
              noPadding
            >
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-5">رقم المادة</th>
                      <th className="py-3 px-4">اسم المادة</th>
                      <th className="py-3 px-4 text-center">الساعات</th>
                      <th className="py-3 px-5 text-center">نوع المتطلب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {data.registeredCourses.map((c) => (
                      <tr key={c.courseNumber} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-mono tabular-nums font-semibold text-slate-700" dir="ltr">
                          {c.courseNumber}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{c.courseName}</td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums text-slate-700">
                          {c.creditHours}
                        </td>
                        <td className="py-3 px-5 text-center">
                          <StatusBadge variant="info">{c.requirementType || 'مسجل حالياً'}</StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* TAB 2: Interactive Prerequisite Dependency Tree Explorer */}
      {activeTab === 'tree' && (
        <div className="space-y-4">
          {/* Filters & Legend */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: `الكل (${totalGraphNodes})` },
                  { key: 'eligible', label: 'مؤهل للتسجيل' },
                  { key: 'conditional', label: 'مشروط بالنجاح' },
                  { key: 'registered', label: 'مسجلة حالياً' },
                  { key: 'completed', label: 'مكتملة' },
                  { key: 'blocked', label: 'غير مؤهل بعد' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  onClick={() => setTreeStatusFilter(item.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    treeStatusFilter === item.key
                      ? 'bg-primary text-white border-primary'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={treeSearch}
                onChange={(e) => setTreeSearch(e.target.value)}
                placeholder="بحث في شجرة الخطة..."
                className="h-9 w-full lg:w-56 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Tiered Dependency Tree (8 cols) */}
            <div className="lg:col-span-8 space-y-4">
              {tiersList.length === 0 ? (
                <SectionCard>
                  <EmptyState
                    icon="account_tree"
                    title="لا توجد مواد مطابقة في الشجرة"
                    description="جرّب إزالة الفلتر أو البحث بكلمة أخرى."
                  />
                </SectionCard>
              ) : (
                tiersList.map(([tier, nodes]) => (
                  <SectionCard
                    key={tier}
                    title={`المرحلة ${tier + 1}${tier === 0 ? ' — مواد تأسيسية (بدون متطلب سابق)' : ''}`}
                    subtitle={`${nodes.length} مساقات`}
                    icon="layers"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {nodes.map((node) => {
                        const meta = STATUS_META[node.status];
                        const isSelected = selectedNode?.courseNumber === node.courseNumber;
                        const isPrereqOfSelected =
                          selectedNode?.prerequisites.includes(node.courseNumber) ?? false;
                        const isUnlockedBySelected =
                          selectedNode?.unlocks.includes(node.courseNumber) ?? false;

                        return (
                          <button
                            key={node.courseNumber}
                            type="button"
                            onClick={() => setSelectedNodeCode(node.courseNumber)}
                            className={`text-right p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                              meta.cardClass
                            } ${
                              isSelected
                                ? 'ring-2 ring-primary border-primary shadow-xs'
                                : isPrereqOfSelected
                                ? 'ring-2 ring-amber-400 border-amber-400'
                                : isUnlockedBySelected
                                ? 'ring-2 ring-teal-500 border-teal-500'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono tabular-nums text-[11px] font-bold opacity-80" dir="ltr">
                                {node.courseNumber}
                              </span>
                              <div className="flex items-center gap-1">
                                {node.priorityScore !== undefined && (
                                  <span className="text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-primary text-white">
                                    {node.priorityScore} نقطة
                                  </span>
                                )}
                                <span className="material-symbols-outlined text-[15px]">
                                  {meta.icon}
                                </span>
                              </div>
                            </div>
                            <p className="text-xs font-bold leading-snug">{node.courseName}</p>
                            <div className="flex items-center justify-between text-[10.5px] opacity-75 pt-0.5">
                              <span>{meta.label}</span>
                              {node.unlocks.length > 0 && (
                                <span>يفتح {node.unlocks.length} مواد</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </SectionCard>
                ))
              )}
            </div>

            {/* Sticky Course Dependency Inspector (4 cols) */}
            <div className="lg:col-span-4 lg:sticky lg:top-20">
              <SectionCard
                title="مستكشف الاعتمادية"
                subtitle="انقر على أي مادة في الشجرة لعرض مسارها"
                icon="hub"
              >
                {!selectedNode ? (
                  <EmptyState
                    icon="touch_app"
                    title="اختر مادة من الشجرة"
                    description="ستظهر هنا المتطلبات السابقة والمواد اللاحقة التي تعتمد عليها."
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums text-xs font-bold text-primary" dir="ltr">
                          {selectedNode.courseNumber}
                        </span>
                        <StatusBadge variant={STATUS_META[selectedNode.status].variant}>
                          {STATUS_META[selectedNode.status].label}
                        </StatusBadge>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {selectedNode.courseName}
                      </h3>
                      <div className="flex items-center gap-3 text-xs text-slate-600 pt-1">
                        {selectedNode.creditHours !== undefined && (
                          <span>{selectedNode.creditHours} س.م</span>
                        )}
                        <span>المرحلة {selectedNode.tier + 1}</span>
                        {selectedNode.priorityScore !== undefined && (
                          <span className="font-bold text-teal-700">
                            أولوية: {selectedNode.priorityScore}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Prerequisites */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        المتطلبات السابقة ({selectedNode.prerequisites.length})
                      </h4>
                      {selectedNode.prerequisites.length === 0 ? (
                        <p className="text-xs text-slate-400">مقرر تأسيسي بدون متطلب سابق.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedNode.prerequisites.map((pCode) => {
                            const pNode = nodeByCode.get(pCode);
                            return (
                              <button
                                key={pCode}
                                type="button"
                                onClick={() => setSelectedNodeCode(pCode)}
                                className="w-full text-right p-2.5 rounded-lg border border-slate-200 hover:border-amber-400 bg-white flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-semibold text-slate-800 truncate">
                                  {pNode?.courseName || pCode}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0" dir="ltr">
                                  {pCode}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Unlocks */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-teal-600" />
                        المواد التي يفتحها مباشرة ({selectedNode.unlocks.length})
                      </h4>
                      {selectedNode.unlocks.length === 0 ? (
                        <p className="text-xs text-slate-400">لا توجد مواد لاحقة تعتمد عليه مباشرة.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedNode.unlocks.map((uCode) => {
                            const uNode = nodeByCode.get(uCode);
                            return (
                              <button
                                key={uCode}
                                type="button"
                                onClick={() => setSelectedNodeCode(uCode)}
                                className="w-full text-right p-2.5 rounded-lg border border-slate-200 hover:border-teal-500 bg-white flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-semibold text-slate-800 truncate">
                                  {uNode?.courseName || uCode}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0" dir="ltr">
                                  {uCode}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Completed Courses */}
      {activeTab === 'completed' && (
        <SectionCard
          title="مواد الكلية والتخصص المكتملة"
          subtitle={`${data.completedCourses.length} مادة • ${completedCreditsTotal} ساعة معتمدة`}
          icon="check_circle"
          noPadding
          headerRight={
            <div className="relative no-print">
              <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={completedSearch}
                onChange={(e) => setCompletedSearch(e.target.value)}
                placeholder="بحث في المواد المكتملة..."
                className="h-9 w-48 pr-8 pl-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:bg-white focus:border-primary"
              />
            </div>
          }
        >
          {filteredCompleted.length === 0 ? (
            <EmptyState icon="search_off" title="لا توجد مواد مطابقة" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-5">رقم المادة</th>
                    <th className="py-3 px-4">اسم المادة</th>
                    <th className="py-3 px-5 text-center">الساعات المعتمدة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredCompleted.map((c) => (
                    <tr key={c.courseNumber} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5 font-mono tabular-nums font-semibold text-slate-700" dir="ltr">
                        {c.courseNumber}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">{c.courseName}</td>
                      <td className="py-3 px-5 text-center font-mono tabular-nums font-semibold text-teal-700">
                        {c.creditHours}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      <ToastBanner message={toastMessage} onDismiss={() => setToastMessage(null)} />
      <PrintFooter />
    </div>
  );
}
