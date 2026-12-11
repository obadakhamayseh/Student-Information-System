'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { ExpandSectionData, ExpansionRequestItem } from '@/lib/schemas/expansion.schema';
import { PageHeader } from '@/components/ui/page-header';
import { RegistrationTabs } from '@/components/ui/registration-tabs';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageSkeleton, ErrorState, EmptyState } from '@/components/ui/state-views';
import { ConfirmModal } from '@/components/ui/confirm-modal';

export default function ExpandSectionPage() {
  const router = useRouter();
  const [data, setData] = useState<ExpandSectionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [courseNumber, setCourseNumber] = useState('');
  const [section, setSection] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<ExpansionRequestItem | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchExpandSectionData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/registration/expansion', { cache: 'no-store' });
      const json = await res.json();

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok) {
        setError(json.message || 'فشل جلب بيانات طلب توسعة الشعبة');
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
    fetchExpandSectionData();
  }, []);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cNum = courseNumber.trim();
    const sec = section.trim();

    if (!/^\d{7}$/.test(cNum)) {
      setFormError('رقم المادة يجب أن يتكون من 7 أرقام (مثال: 2211362)');
      return;
    }

    if (!/^\d{1,2}$/.test(sec)) {
      setFormError('رقم الشعبة يجب أن يتكون من رقم أو رقمين (مثال: 1 أو 10)');
      return;
    }

    setSubmitting(true);
    setActionMessage(null);

    try {
      const res = await fetch('/api/registration/expansion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          courseNumber: cNum,
          section: sec,
          csrfToken: data?.csrfToken,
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
          text: resJson.message || `تم تقديم طلب توسعة الشعبة (${sec}) للمادة (${cNum}) بنجاح`,
        });
        setCourseNumber('');
        setSection('');
        fetchExpandSectionData(true);
      } else {
        setActionMessage({
          type: 'error',
          text: resJson.message || 'تعذر تقديم طلب التوسعة، يرجى التأكد من صحة رقم المادة والشعبة',
        });
      }
    } catch {
      setActionMessage({
        type: 'error',
        text: 'حدث خطأ في الاتصال أثناء إرسال الطلب، يرجى المحاولة لاحقاً',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelConfirm = async () => {
    if (!cancelTarget) return;

    setCancelling(true);
    setActionMessage(null);

    try {
      const res = await fetch('/api/registration/expansion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel',
          courseNumber: cancelTarget.courseNumber,
          section: cancelTarget.section,
          csrfToken: data?.csrfToken,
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
          text: resJson.message || 'تم إلغاء طلب التوسعة بنجاح',
        });
        setCancelTarget(null);
        fetchExpandSectionData(true);
      } else {
        setActionMessage({
          type: 'error',
          text: resJson.message || 'تعذر إلغاء الطلب، قد يكون تمت معالجته بالفعل',
        });
      }
    } catch {
      setActionMessage({
        type: 'error',
        text: 'حدث خطأ في الاتصال أثناء تنفيذ عملية الإلغاء',
      });
    } finally {
      setCancelling(false);
    }
  };

  const getStatusVariant = (status: string) => {
    if (status.includes('قبول') || status.includes('مقبول') || status.includes('موافقة')) {
      return 'success' as const;
    }
    if (status.includes('رفض') || status.includes('مرفوض')) {
      return 'danger' as const;
    }
    return 'warning' as const;
  };

  if (loading) {
    return <PageSkeleton cards={3} />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="تعذر تحميل طلبات توسعة الشعب"
        message={error}
        onRetry={() => fetchExpandSectionData(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="طلبات توسعة الشعب"
        description="تقديم ومتابعة طلبات رفع سقف الشعب المغلقة لدى القسم الأكاديمي ومسجل الكلية."
        breadcrumbs={[
          { label: 'التسجيل الإلكتروني', href: '/registration' },
          { label: 'طلبات توسعة الشعب' },
        ]}
        actions={
          <button
            onClick={() => fetchExpandSectionData(true)}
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

      {/* Regulatory Info Notice */}
      <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200/80 flex items-start gap-3 text-xs text-amber-900">
        <span className="material-symbols-outlined text-[18px] text-amber-600 shrink-0 mt-0.5">
          info
        </span>
        <p className="leading-relaxed">
          <strong>ملاحظة تنظيمية:</strong> تقديم طلب التوسعة لا يعني تسجيل المادة تلقائياً؛ يتم تدقيق الطلب من قبل رئيس القسم ومسجل الكلية وفق سعة القاعة وتوافر المقاعد.
        </p>
      </div>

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* New Expansion Form */}
        <div className="lg:col-span-4">
          <SectionCard
            title="تقديم طلب توسعة جديد"
            subtitle="أدخل رقم المادة ورقم الشعبة المغلقة"
            icon="send"
          >
            <form onSubmit={handleCreateSubmit} className="space-y-4">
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
                  value={courseNumber}
                  onChange={(e) => setCourseNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder="مثال: 2211362"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:bg-white focus:border-primary"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">رقم الشعبة</label>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={2}
                  value={section}
                  onChange={(e) => setSection(e.target.value.replace(/\D/g, ''))}
                  placeholder="مثال: 2"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:bg-white focus:border-primary"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <span className="material-symbols-outlined text-[16px] animate-spin">
                      progress_activity
                    </span>
                    <span>جارٍ إرسال الطلب...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">send</span>
                    <span>إرسال طلب التوسعة</span>
                  </>
                )}
              </button>
            </form>
          </SectionCard>
        </div>

        {/* Previous Requests Table */}
        <div className="lg:col-span-8">
          <SectionCard
            title="طلبات التوسعة المسجلة"
            subtitle={`إجمالي الطلبات: ${data?.requests.length || 0}`}
            icon="history"
            noPadding
          >
            {!data?.requests || data.requests.length === 0 ? (
              <EmptyState
                icon="hourglass_empty"
                title="لا توجد طلبات توسعة سابقة"
                description="عند تقديم طلب توسعة لشعبة مغلقة سيظهر هنا مع حالة رد القسم."
              />
            ) : (
              <>
                <div className="sm:hidden divide-y divide-slate-100">
                  {data.requests.map((req) => (
                    <div key={req.serial} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{req.courseName}</p>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums bg-slate-100 px-1.5 py-0.5 rounded text-slate-700" dir="ltr">
                              {req.courseNumber}
                            </span>
                            <span>شعبة {req.section}</span>
                          </div>
                        </div>
                        <StatusBadge variant={getStatusVariant(req.status)}>{req.status}</StatusBadge>
                      </div>
                      {req.canCancel && (
                        <div className="pt-1 flex justify-end">
                          <button
                            onClick={() => setCancelTarget(req)}
                            className="px-3 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                          >
                            إلغاء الطلب
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500">
                        <th className="py-3 px-4 text-center">#</th>
                        <th className="py-3 px-4">رقم المادة</th>
                        <th className="py-3 px-4">اسم المادة</th>
                        <th className="py-3 px-4 text-center">الشعبة</th>
                        <th className="py-3 px-4 text-center">رد القسم</th>
                        <th className="py-3 px-4 text-center">الإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {data.requests.map((req) => (
                        <tr key={req.serial} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-4 text-center font-mono tabular-nums text-slate-500">
                            {req.serial}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-700" dir="ltr">
                            {req.courseNumber}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">{req.courseName}</td>
                          <td className="py-3.5 px-4 text-center font-mono tabular-nums font-semibold text-slate-700">
                            {req.section}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <StatusBadge variant={getStatusVariant(req.status)}>
                              {req.status}
                            </StatusBadge>
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            {req.canCancel ? (
                              <button
                                onClick={() => setCancelTarget(req)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[15px]">close</span>
                                <span>إلغاء</span>
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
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
      </div>

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title="تأكيد إلغاء طلب التوسعة"
        description={
          cancelTarget && (
            <>
              هل أنت متأكد من إلغاء طلب التوسعة لمساق <strong>{cancelTarget.courseName}</strong> (رقم{' '}
              <span className="font-mono" dir="ltr">{cancelTarget.courseNumber}</span> — شعبة{' '}
              {cancelTarget.section})؟
            </>
          )
        }
        confirmLabel="تأكيد الإلغاء"
        loading={cancelling}
        onConfirm={handleCancelConfirm}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  );
}
