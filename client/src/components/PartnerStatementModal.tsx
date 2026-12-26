import { toPng } from 'html-to-image';
import { ImageDown, Printer, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { AppSettings, Partner, PartnerStatement } from '../types';
import { formatDateTime, formatMoney, formatNumber } from '../utils/format';

interface PartnerStatementModalProps {
  partner: Partner | null;
  settings: AppSettings;
  onClose: () => void;
}

type RangePreset = 'this_month' | 'last_month' | 'last_30d' | 'unpaid_all' | 'custom';

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function resolvePresetDates(preset: Exclude<RangePreset, 'custom'>): {
  startDate: string;
  endDate: string;
  onlyUnpaid: boolean;
} {
  const now = new Date();
  const today = toYmd(now);
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { startDate: toYmd(start), endDate: today, onlyUnpaid: false };
  }
  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { startDate: toYmd(start), endDate: toYmd(end), onlyUnpaid: false };
  }
  if (preset === 'last_30d') {
    const start = new Date(now.getTime() - 29 * 24 * 3600 * 1000);
    return { startDate: toYmd(start), endDate: today, onlyUnpaid: false };
  }
  return { startDate: '', endDate: '', onlyUnpaid: true };
}

export const PartnerStatementModal: React.FC<PartnerStatementModalProps> = ({
  partner,
  settings,
  onClose,
}) => {
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const [startDate, setStartDate] = useState(() => resolvePresetDates('this_month').startDate);
  const [endDate, setEndDate] = useState(() => resolvePresetDates('this_month').endDate);
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);

  const [loading, setLoading] = useState(false);
  const [statement, setStatement] = useState<PartnerStatement | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  const loadStatement = useCallback(async () => {
    if (!partner) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.getPartnerStatement(partner.id, {
        startDate: onlyUnpaid ? undefined : startDate || undefined,
        endDate: onlyUnpaid ? undefined : endDate || undefined,
        onlyUnpaid,
      });
      setStatement(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载对账单失败');
    } finally {
      setLoading(false);
    }
  }, [partner, startDate, endDate, onlyUnpaid]);

  useEffect(() => {
    if (partner) {
      void loadStatement();
    }
  }, [partner, loadStatement]);

  useEffect(() => {
    if (!partner) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [partner, onClose]);

  if (!partner) return null;

  const applyPreset = (next: Exclude<RangePreset, 'custom'>) => {
    setPreset(next);
    const r = resolvePresetDates(next);
    setStartDate(r.startDate);
    setEndDate(r.endDate);
    setOnlyUnpaid(r.onlyUnpaid);
  };

  const handleExportPng = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    setError('');
    try {
      const dataUrl = await toPng(sheetRef.current, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
      });
      const link = document.createElement('a');
      link.download = `对账单-${partner.name}-${endDate || toYmd(new Date())}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 PNG 失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  const rangeLabel = onlyUnpaid
    ? '全部未结欠款单据'
    : startDate && endDate
      ? `${startDate} 至 ${endDate}`
      : '全部往来单据';

  const getOrderTypeLabel = (orderType: string, orderTag?: string) => {
    if (orderTag === 'SALES_RETURN') return '销售退货';
    if (orderTag === 'PURCHASE_RETURN') return '采购退货';
    if (orderType === 'OUT') return '销售出库';
    if (orderType === 'IN') return '采购入库';
    return '其他';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0F172A]/35 backdrop-blur-[3px] p-2 sm:p-4 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.3),0_0_0_1px_rgba(15,23,42,0.08)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部控制栏 */}
        <div className="surface-header flex flex-col gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[#111318] whitespace-nowrap">
                客户往来对账单 · {partner.name}
              </span>
              <div className="segmented-track inline-flex text-xs">
                {(
                  [
                    ['this_month', '本月'],
                    ['last_month', '上月'],
                    ['last_30d', '近30天'],
                    ['unpaid_all', '全部欠款'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`px-2.5 py-1 whitespace-nowrap cursor-pointer ${
                      preset === key ? 'segmented-btn-active' : 'segmented-btn-idle'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportPng}
                disabled={exporting || loading}
                className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <ImageDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                {exporting ? '生成中...' : '保存 PNG'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                disabled={loading}
                className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs whitespace-nowrap cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                打印 / PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors cursor-pointer"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!onlyUnpaid && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>自定义区间：</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="field-input px-2 py-1 text-xs font-mono"
              />
              <span>至</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="field-input px-2 py-1 text-xs font-mono"
              />
            </div>
          )}
        </div>

        {error && (
          <div className="bg-rose-50 px-4 py-2 text-xs text-rose-700 border-b border-rose-200/70">
            {error}
          </div>
        )}

        {/* 对账单打印主体 */}
        <div className="flex-1 overflow-auto bg-[#EAEDF2] p-3 sm:p-6">
          <div
            id="print-sheet-root"
            ref={sheetRef}
            className="mx-auto w-[680px] sm:w-full max-w-[780px] bg-white p-6 sm:p-8 text-[#09090B] shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.06)]"
          >
            <div className="text-center border-b border-zinc-900 pb-3">
              <div className="text-xl font-bold tracking-tight">
                {settings.shop_name || '极简进销存商行'}
              </div>
              <div className="mt-1 text-sm font-semibold tracking-wide text-zinc-700">
                往来对账汇总单
              </div>
              {(settings.shop_phone || settings.shop_address) && (
                <div className="mt-1 text-[11px] text-zinc-500">
                  {[settings.shop_phone ? `电话：${settings.shop_phone}` : '', settings.shop_address]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div>
                <span className="text-zinc-500">往来单位：</span>
                <span className="font-semibold">{partner.name}</span>
                {partner.phone && <span className="ml-2 font-mono text-zinc-500">{partner.phone}</span>}
              </div>
              <div className="text-right">
                <span className="text-zinc-500">对账区间：</span>
                <span className="font-mono">{rangeLabel}</span>
              </div>
              <div>
                <span className="text-zinc-500">当前总待收欠款：</span>
                <span className="font-mono font-semibold text-red-700">
                  {formatMoney(statement?.partner.receivable_amount ?? partner.receivable_amount)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-zinc-500">制单日期：</span>
                <span className="font-mono">{toYmd(new Date())}</span>
              </div>
            </div>

            {/* 汇总栏 */}
            {statement && (
              <div className="mt-4 grid grid-cols-4 gap-3 rounded-lg border border-zinc-200 bg-[#F8FAFC] px-3 py-2.5 text-xs">
                <div>
                  <div className="text-[11px] text-zinc-500">本期单据</div>
                  <div className="mt-0.5 font-mono font-bold text-sm tabular-nums">
                    {statement.summary.order_count} 笔
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">
                    {statement.summary.purchase_total > 0 && statement.summary.sales_total === 0
                      ? '本期采购总额'
                      : '本期销售总额'}
                  </div>
                  <div className="mt-0.5 font-mono font-bold text-sm tabular-nums">
                    {formatMoney(
                      statement.summary.purchase_total > 0 && statement.summary.sales_total === 0
                        ? statement.summary.purchase_total
                        : statement.summary.sales_total
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">本期已结</div>
                  <div className="mt-0.5 font-mono font-bold text-sm tabular-nums text-emerald-700">
                    {formatMoney(statement.summary.paid_total)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">本期未结欠款</div>
                  <div className="mt-0.5 font-mono font-bold text-sm tabular-nums text-red-700">
                    {formatMoney(statement.summary.unpaid_total)}
                  </div>
                </div>
              </div>
            )}

            {/* 单据明细 */}
            {loading ? (
              <div className="py-12 text-center text-xs text-zinc-400">加载对账明细中...</div>
            ) : !statement || statement.orders.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-400">
                当前筛选区间内暂无有效往来单据
              </div>
            ) : (
              <table className="mt-4 w-full border-collapse text-xs">
                <thead>
                  <tr className="border-y border-zinc-900 bg-[#F8FAFC] text-zinc-700">
                    <th className="py-2 px-2 text-left font-medium">日期</th>
                    <th className="py-2 px-2 text-left font-medium">单号</th>
                    <th className="py-2 px-2 text-left font-medium">类型</th>
                    <th className="py-2 px-2 text-right font-medium">件数</th>
                    <th className="py-2 px-2 text-right font-medium">金额</th>
                    <th className="py-2 px-2 text-right font-medium">已结</th>
                    <th className="py-2 px-2 text-right font-medium">未结余额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {statement.orders.map((o) => {
                    const isReturn =
                      o.order_tag === 'SALES_RETURN' || o.order_tag === 'PURCHASE_RETURN';
                    const unpaid = isReturn
                      ? 0
                      : Math.max(0, Number((o.total_amount - o.paid_amount).toFixed(2)));
                    return (
                      <tr key={o.id}>
                        <td className="py-2 px-2 font-mono text-[11px] text-zinc-600 whitespace-nowrap">
                          {formatDateTime(o.created_at).slice(0, 10)}
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px] font-medium whitespace-nowrap">
                          {o.order_no}
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap">
                          {getOrderTypeLabel(o.order_type, o.order_tag)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatNumber(o.total_qty ?? 0)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-medium">
                          {isReturn ? `-${formatMoney(o.total_amount)}` : formatMoney(o.total_amount)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-zinc-600">
                          {isReturn ? '-' : formatMoney(o.paid_amount)}
                        </td>
                        <td
                          className={`py-2 px-2 text-right font-mono tabular-nums font-semibold ${
                            unpaid > 0 ? 'text-red-700' : 'text-zinc-500'
                          }`}
                        >
                          {isReturn ? '-' : formatMoney(unpaid)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {statement && statement.summary.return_total > 0 && (
              <div className="mt-3 text-right text-xs text-zinc-600">
                含本期退货冲减合计：
                <span className="font-mono font-semibold text-orange-700">
                  {formatMoney(statement.summary.return_total)}
                </span>
              </div>
            )}

            {settings.order_footer_note && (
              <div className="mt-4 rounded bg-[#F8FAFC] px-2.5 py-2 text-[11px] leading-relaxed text-zinc-600">
                {settings.order_footer_note}
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-zinc-200 grid grid-cols-3 gap-4 text-xs text-zinc-600">
              <div>对账制单：___________</div>
              <div>核对确认：___________</div>
              <div>客户签章：___________</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
