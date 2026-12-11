'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Sidebar from '@/components/sidebar';
import Header from '@/components/header';

interface DashboardShellProps {
  studentId?: string;
  studentName?: string;
  children: React.ReactNode;
}

const MOBILE_NAV_ITEMS = [
  { title: 'الرئيسية', href: '/dashboard', icon: 'dashboard', exact: true },
  { title: 'العلامات', href: '/grades', icon: 'fact_check' },
  { title: 'الجدول', href: '/schedule', icon: 'calendar_month' },
  { title: 'التخرج', href: '/roadmap', icon: 'alt_route' },
  { title: 'التسجيل', href: '/registration', icon: 'app_registration' },
];

export default function DashboardShell({
  studentId,
  studentName,
  children,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 antialiased">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="lg:pr-64 min-h-screen flex flex-col">
        <Header
          studentId={studentId}
          studentName={studentName}
          onOpenMobileSidebar={() => setSidebarOpen(true)}
        />

        <main className="flex-1 pt-16 pb-20 lg:pb-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="التنقل السريع للهاتف"
        className="lg:hidden fixed bottom-0 right-0 left-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 flex items-center justify-around no-print"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-lg transition-colors ${
                isActive ? 'text-primary font-bold' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[21px] ${
                  isActive ? 'text-primary' : 'text-slate-400'
                }`}
              >
                {item.icon}
              </span>
              <span className="text-[10.5px] leading-tight mt-0.5">{item.title}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
