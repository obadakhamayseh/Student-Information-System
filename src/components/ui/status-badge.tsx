'use client';

import React from 'react';

export type BadgeVariant = 'neutral' | 'primary' | 'success' | 'info' | 'warning' | 'danger';

interface StatusBadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  icon?: string;
  className?: string;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200/80',
  primary: 'bg-primary/10 text-primary border-primary/20',
  success: 'bg-teal-50 text-teal-700 border-teal-200/80',
  info: 'bg-sky-50 text-sky-700 border-sky-200/80',
  warning: 'bg-amber-50 text-amber-800 border-amber-200/80',
  danger: 'bg-rose-50 text-rose-700 border-rose-200/80',
};

export function StatusBadge({
  children,
  variant = 'neutral',
  icon,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${variantClasses[variant]} ${className}`}
    >
      {icon && <span className="material-symbols-outlined text-[14px]">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
