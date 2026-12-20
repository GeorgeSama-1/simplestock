import { AlertCircle, Check, Info } from 'lucide-react';
import React, { useEffect, useState } from 'react';

export interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

type ToastListener = (toast: ToastMessage | null) => void;

let currentId = 0;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<ToastListener>();

function emit(toast: ToastMessage | null) {
  for (const listener of listeners) {
    listener(toast);
  }
}

/**
 * 全局原生 App 轻提示（类似 iOS / 微信 / 番茄ToDo 顶部悬浮胶囊提示）
 */
export const appToast = {
  show(options: Omit<ToastMessage, 'id'>) {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    const id = ++currentId;
    const duration = options.duration ?? (options.actionLabel ? 5200 : 2400);
    emit({ id, ...options });
    dismissTimer = setTimeout(() => {
      emit(null);
      dismissTimer = null;
    }, duration);
  },
  success(text: string, action?: { label: string; onClick: () => void }) {
    this.show({
      type: 'success',
      text,
      actionLabel: action?.label,
      onAction: action?.onClick,
    });
  },
  error(text: string) {
    this.show({ type: 'error', text, duration: 3400 });
  },
  info(text: string) {
    this.show({ type: 'info', text, duration: 2200 });
  },
  dismiss() {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    emit(null);
  },
};

export const AppToastHost: React.FC = () => {
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    listeners.add(setToast);
    return () => {
      listeners.delete(setToast);
    };
  }, []);

  if (!toast) return null;

  return (
    <div
      key={toast.id}
      role="status"
      aria-live="polite"
      className="animate-toast-in fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+14px)] z-[100] -translate-x-1/2 max-w-[calc(100vw-28px)]"
    >
      <div
        onClick={() => {
          if (!toast.actionLabel) appToast.dismiss();
        }}
        className="flex items-center gap-2.5 rounded-full bg-[#1F2329]/92 px-4 py-2.5 text-xs font-medium text-white shadow-[0_14px_34px_-8px_rgba(15,23,42,0.42)] backdrop-blur-md"
      >
        {toast.type === 'success' && (
          <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
            <Check className="h-3 w-3" strokeWidth={2.8} />
          </span>
        )}
        {toast.type === 'error' && (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" strokeWidth={2.2} />
        )}
        {toast.type === 'info' && (
          <Info className="h-4 w-4 shrink-0 text-slate-300" strokeWidth={2.2} />
        )}

        <span className="truncate">{toast.text}</span>

        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const fn = toast.onAction;
              appToast.dismiss();
              fn?.();
            }}
            className="ml-1 rounded-full bg-[#D9463B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C83A30] active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
