'use client';

import React from 'react';

interface ToastBannerProps {
  message: string | null;
  type?: 'success' | 'error' | 'info';
  onDismiss?: () => void;
}

const styles = {
  success: 'bg-slate-900 text-white border-slate-800',
  error: 'bg-rose-700 text-white border-rose-800',
  info: 'bg-slate-900 text-white border-slate-800',
};

const icons = {
  success: 'check_circle',
  error: 'error',
  info: 'info',
};

export function ToastBanner({ message, type = 'success', onDismiss }: ToastBannerProps) {
  if (!message) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:right-auto sm:left-6 z-50 max-w-md toast no-print">
      <div
        className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${styles[type]}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="material-symbols-outlined text-[18px] text-teal-300 shrink-0">
            {icons[type]}
          </span>
          <span className="leading-snug">{message}</span>
        </div>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="text-slate-300 hover:text-white p-0.5 rounded cursor-pointer shrink-0"
            aria-label="إغلاق"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        )}
      </div>
    </div>
  );
}
