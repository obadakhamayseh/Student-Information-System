'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

interface NavGroup {
  label: string;
  items: {
    title: string;
    href: string;
    icon: string;
    exact?: boolean;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'نظرة عامة',
    items: [
      { title: 'الرئيسية', href: '/dashboard', icon: 'dashboard', exact: true },
    ],
  },
  {
    label: 'السجل الأكاديمي',
    items: [
      { title: 'السجل والعلامات', href: '/grades', icon: 'fact_check' },
      { title: 'الجدول والامتحانات', href: '/schedule', icon: 'calendar_month' },
      { title: 'الخطة الدراسية', href: '/plan', icon: 'account_tree' },
    ],
  },
  {
    label: 'التخطيط والتسجيل',
    items: [
      { title: 'الإرشاد الذكي', href: '/advising', icon: 'auto_awesome' },
      { title: 'خريطة التخرج', href: '/roadmap', icon: 'alt_route' },
      { title: 'التسجيل الإلكتروني', href: '/registration', icon: 'app_registration', exact: true },
      { title: 'التسجيل من الخطة', href: '/registration/plan', icon: 'checklist' },
      { title: 'توسعة الشعب', href: '/registration/expansion', icon: 'open_in_full' },
    ],
  },
];

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();

  const isItemActive = (href: string, exact?: boolean) => {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 lg:hidden"
        />
      )}

      <aside
        className={`fixed right-0 top-0 h-full w-64 bg-white border-l border-slate-200/90 z-50 flex flex-col select-none transition-transform duration-200 no-print ${
          isOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/80 shrink-0">
          <Link href="/dashboard" onClick={onClose} className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">school</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-bold text-sm text-slate-900 leading-tight truncate">
                جامعة مؤتة
              </span>
              <span className="text-[11px] text-slate-500 font-medium truncate">
                بوابة الطالب الأكاديمية
              </span>
            </div>
          </Link>

          <button
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav aria-label="القائمة الرئيسية" className="flex-1 px-3 py-5 space-y-6 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold text-slate-400 tracking-wide mb-2">
                {group.label}
              </p>
              {group.items.map((item) => {
                const active = isItemActive(item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] transition-colors ${
                      active
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[19px] ${
                        active ? 'text-teal-300' : 'text-slate-400'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className="truncate">{item.title}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Subtle Footer */}
        <div className="px-4 py-3.5 border-t border-slate-200/80 bg-slate-50/70">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span className="font-medium">Mutah SIS Portal</span>
            <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-600" />
              متصل
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
