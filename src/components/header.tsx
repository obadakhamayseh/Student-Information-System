'use client';

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

interface HeaderProps {
  studentId?: string;
  studentName?: string;
  onOpenMobileSidebar?: () => void;
}

const ROUTE_TITLES: { prefix: string; title: string }[] = [
  { prefix: '/dashboard', title: 'لوحة التحكم' },
  { prefix: '/grades', title: 'السجل الأكاديمي والعلامات' },
  { prefix: '/schedule', title: 'الجدول الدراسي والامتحانات' },
  { prefix: '/plan', title: 'الخطة الدراسية' },
  { prefix: '/advising', title: 'الإرشاد الأكاديمي الذكي' },
  { prefix: '/roadmap', title: 'خريطة التخرج' },
  { prefix: '/registration/expansion', title: 'طلبات توسعة الشعب' },
  { prefix: '/registration/plan', title: 'التسجيل من الخطة' },
  { prefix: '/registration', title: 'التسجيل الإلكتروني' },
];

export default function Header({
  studentId: initialStudentId,
  studentName: initialStudentName,
  onOpenMobileSidebar,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);
  const [studentInfo, setStudentInfo] = useState<{ id?: string; name?: string }>({
    id: initialStudentId,
    name: initialStudentName,
  });

  useEffect(() => {
    let active = true;
    async function fetchHeaderMeta() {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (res.ok && active) {
          const json = await res.json();
          setStudentInfo({
            id: json.studentId || initialStudentId,
            name: json.studentName || initialStudentName,
          });
        }
      } catch {
        // fallback to server props
      }
    }
    fetchHeaderMeta();
    return () => {
      active = false;
    };
  }, [initialStudentId, initialStudentName]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      router.push('/login');
      router.refresh();
    }
  };

  const currentPageTitle =
    ROUTE_TITLES.find((r) => pathname.startsWith(r.prefix))?.title || 'بوابة الطالب';

  const displayName = studentInfo.name || initialStudentName || 'طالب جامعة مؤتة';
  const displayId = studentInfo.id || initialStudentId || '—';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('');

  return (
    <header className="fixed top-0 right-0 lg:right-64 left-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 no-print">
      <div className="h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Right: Mobile menu + Contextual Title */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onOpenMobileSidebar}
            aria-label="فتح القائمة"
            className="lg:hidden p-2 -mr-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[22px]">menu</span>
          </button>

          <span className="text-sm font-bold text-slate-800 truncate">
            {currentPageTitle}
          </span>
        </div>

        {/* Left: Student Identity + Logout */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-bold text-slate-800 leading-tight max-w-[180px] truncate">
                {displayName}
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                {displayId}
              </span>
            </div>
            <div className="w-8 h-8 rounded-full bg-primary/10 text-primary border border-primary/15 flex items-center justify-center text-xs font-bold shrink-0">
              {initials || <span className="material-symbols-outlined text-[18px]">person</span>}
            </div>
          </div>

          <div className="w-px h-6 bg-slate-200" />

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            title="تسجيل الخروج"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            <span className="hidden sm:inline">{loggingOut ? 'جارٍ الخروج...' : 'خروج'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
