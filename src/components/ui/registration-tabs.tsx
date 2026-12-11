'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const REG_TABS = [
  { href: '/registration', label: 'المواد المسجلة والإضافة', icon: 'app_registration', exact: true },
  { href: '/registration/plan', label: 'التسجيل من الخطة', icon: 'account_tree', exact: false },
  { href: '/registration/expansion', label: 'طلبات توسعة الشعب', icon: 'open_in_full', exact: false },
];

export function RegistrationTabs() {
  const pathname = usePathname();

  return (
    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 overflow-x-auto no-print">
      {REG_TABS.map((tab) => {
        const isActive = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              isActive
                ? 'bg-white text-primary shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className={`material-symbols-outlined text-[18px] ${isActive ? 'text-primary' : 'text-slate-400'}`}>
              {tab.icon}
            </span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
