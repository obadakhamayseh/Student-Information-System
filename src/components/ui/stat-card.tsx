'use client';

import React from 'react';

type StatTone = 'default' | 'primary' | 'teal' | 'amber' | 'rose';

interface StatCardProps {
  label: string;
  value: string | number;
  suffix?: string;
  subtitle?: string;
  icon: string;
  tone?: StatTone;
  progress?: number;
  badge?: string;
  ltrValue?: boolean;
}

const iconToneStyles: Record<StatTone, string> = {
  default: 'bg-slate-100 text-slate-700',
  primary: 'bg-primary/10 text-primary',
  teal: 'bg-teal-50 text-teal-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
};

const progressToneStyles: Record<StatTone, string> = {
  default: 'bg-primary',
  primary: 'bg-primary',
  teal: 'bg-teal-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-600',
};

export function StatCard({
  label,
  value,
  suffix,
  subtitle,
  icon,
  tone = 'default',
  progress,
  badge,
  ltrValue = false,
}: StatCardProps) {
  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500">{label}</span>
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${iconToneStyles[tone]}`}
        >
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 flex-wrap">
        <span
          className="text-2xl sm:text-[28px] font-bold text-slate-900 tabular-nums tracking-tight leading-none"
          dir={ltrValue ? 'ltr' : undefined}
        >
          {value}
        </span>
        {suffix && (
          <span className="text-xs font-medium text-slate-500">{suffix}</span>
        )}
      </div>

      {typeof progress === 'number' ? (
        <div className="space-y-1.5 pt-0.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${progressToneStyles[tone]}`}
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium tabular-nums">
            <span>{subtitle}</span>
            {badge && <span className="text-slate-700 font-semibold">{badge}</span>}
          </div>
        </div>
      ) : (
        (subtitle || badge) && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-500 truncate">{subtitle}</span>
            {badge && (
              <span className="text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md shrink-0">
                {badge}
              </span>
            )}
          </div>
        )
      )}
    </div>
  );
}
