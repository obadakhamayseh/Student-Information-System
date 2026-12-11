'use client';

import React from 'react';

interface SectionCardProps {
  title?: string;
  subtitle?: string;
  icon?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
  className?: string;
}

export function SectionCard({
  title,
  subtitle,
  icon,
  headerRight,
  footer,
  children,
  noPadding = false,
  className = '',
}: SectionCardProps) {
  return (
    <section
      className={`bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col ${className}`}
    >
      {(title || headerRight) && (
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px]">{icon}</span>
              </div>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="text-[15px] font-bold text-slate-900 truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
          </div>
          {headerRight && (
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {headerRight}
            </div>
          )}
        </div>
      )}

      <div className={noPadding ? 'flex-1' : 'p-5 flex-1'}>{children}</div>

      {footer && (
        <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100">
          {footer}
        </div>
      )}
    </section>
  );
}
