import { AlertTriangle, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  loading?: boolean;
  onConfirm: (inputValue: string) => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = '确认执行',
  cancelLabel = '取消',
  tone = 'danger',
  inputLabel,
  inputPlaceholder,
  inputRequired = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const [inputValue, setInputValue] = useState('');

  useEffect(() => {
    if (open) {
      setInputValue('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const toneBtnClass =
    tone === 'danger'
      ? 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm'
      : tone === 'warning'
        ? 'bg-amber-600 text-white hover:bg-amber-700 shadow-sm'
        : 'btn-primary';

  const toneIconClass =
    tone === 'danger'
      ? 'bg-rose-50 text-rose-600'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-600'
        : 'bg-[#FFF2F0] text-[#D9463B]';

  const canSubmit = !loading && (!inputRequired || inputValue.trim().length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/35 backdrop-blur-[2px] p-4 animate-fade-in"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28),0_0_0_1px_rgba(15,23,42,0.06)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3">
            <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${toneIconClass}`}>
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[#1F2329]">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer disabled:opacity-50"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {inputLabel && (
          <div className="px-5 pt-2 pb-1">
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
              {inputLabel}
            </label>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={inputPlaceholder || ''}
              autoFocus
              className="field-input w-full px-3 py-2 text-xs"
            />
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2.5 border-t border-[#F1F2F6] bg-[#FAFAFB] px-5 py-3.5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="btn-secondary rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void onConfirm(inputValue.trim())}
            className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${toneBtnClass}`}
          >
            {loading ? '处理中...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
