import { toPng } from 'html-to-image';
import { ImageDown, Printer, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { AppSettings, StockOrderDetail } from '../types';
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  getMovementPricing,
} from '../utils/format';

interface OrderPrintModalProps {
  order: StockOrderDetail | null;
  settings: AppSettings;
  onClose: () => void;
}

/**
 * 出库单 / 对账单打印与 PNG 导出预览弹窗
 * 强约束：任何时候都绝不显示进价、移动加权成本或成本快照
 */
export const OrderPrintModal: React.FC<OrderPrintModalProps> = ({
  order,
  settings,
  onClose,
}) => {
  const [paperMode, setPaperMode] = useState<'A4' | '80mm'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? '80mm' : 'A4'
  );
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!order) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order, onClose]);

  if (!order) return null;

  const isOut = order.order_type === 'OUT' || order.order_tag === 'SALES_RETURN';
  const docTitle =
    order.order_tag === 'SALES_RETURN'
      ? '销售退货单'
      : order.order_tag === 'PURCHASE_RETURN'
        ? '采购退货单'
        : order.order_tag === 'VOID_REVERSAL'
          ? '红冲冲销单'
          : order.order_type === 'OUT'
            ? '销售出库单'
            : order.order_type === 'IN'
              ? '采购入库单'
              : order.order_type === 'ADJUST'
                ? '库存盘点单'
                : '库内移库单';

  const linesSubtotal = Number(
    order.movements.reduce((acc, m) => acc + Number(m.line_amount || 0), 0).toFixed(2)
  );
  const adjustmentDiff = Number((linesSubtotal - order.total_amount).toFixed(2));
  const showRoundingAdjustment =
    (order.order_type === 'OUT' || order.order_type === 'IN') && Math.abs(adjustmentDiff) >= 0.01;

  const unpaid =
    order.is_voided === 1
      ? 0
      : Math.max(0, Number((order.total_amount - order.paid_amount).toFixed(2)));
  const totalQty = order.movements.reduce((acc, m) => acc + Math.abs(m.qty_change), 0);

  const handlePrint = () => {
    window.print();
  };

  const handleExportPng = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    setExportError('');
    try {
      const dataUrl = await toPng(sheetRef.current, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
      });
      const link = document.createElement('a');
      link.download = `${order.order_no}-${paperMode}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '导出 PNG 失败，请稍后重试');
    } finally {
      setExporting(false);
    }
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
        {/* 顶部控制栏（打印时隐藏） */}
        <div className="surface-header flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between px-3.5 py-2.5 sm:px-4 sm:py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="text-sm font-semibold text-[#111318] whitespace-nowrap">
                对账单预览
              </span>
              <div className="segmented-track inline-flex text-xs">
                <button
                  type="button"
                  onClick={() => setPaperMode('A4')}
                  className={`px-2.5 py-1 whitespace-nowrap cursor-pointer ${
                    paperMode === 'A4' ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  A4 标准
                </button>
                <button
                  type="button"
                  onClick={() => setPaperMode('80mm')}
                  className={`px-2.5 py-1 whitespace-nowrap cursor-pointer ${
                    paperMode === '80mm' ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  80mm 小票
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="sm:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors cursor-pointer"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportPng}
              disabled={exporting}
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs disabled:opacity-50 whitespace-nowrap"
            >
              <ImageDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              {exporting ? '生成中...' : '保存 PNG 图片'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              打印 / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors cursor-pointer"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {exportError && (
          <div className="bg-rose-50 px-4 py-2 text-xs text-rose-700 border-b border-rose-200/70">
            {exportError}
          </div>
        )}

        {/* 单据预览画布 */}
        <div className="flex-1 overflow-auto bg-[#EAEDF2] p-3 sm:p-6">
          <div
            id="print-sheet-root"
            ref={sheetRef}
            className={`mx-auto bg-white text-[#09090B] shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.06)] ${
              paperMode === 'A4'
                ? 'w-[680px] sm:w-full max-w-[760px] p-6 sm:p-8'
                : 'receipt-80mm w-full max-w-[320px] p-4 text-xs'
            }`}
          >
            {/* 抬头 */}
            <div className="text-center border-b border-zinc-900 pb-3">
              <div
                className={
                  paperMode === 'A4' ? 'text-xl font-bold tracking-tight' : 'text-base font-bold'
                }
              >
                {settings.shop_name || '极简进销存商行'}
              </div>
              <div className="mt-1 text-sm font-semibold tracking-wide text-zinc-700">
                {docTitle}
                {order.is_voided === 1 && (
                  <span className="ml-1.5 text-rose-700">【已作废】</span>
                )}
              </div>
              {(settings.shop_phone || settings.shop_address) && (
                <div className="mt-1 text-[11px] text-zinc-500">
                  {[settings.shop_phone ? `电话：${settings.shop_phone}` : '', settings.shop_address]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>

            {order.is_voided === 1 && (
              <div className="mt-3 rounded border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                本单已于 {order.voided_at ? formatDateTime(order.voided_at) : '—'} 作废红冲
                {order.void_reason ? `（原因：${order.void_reason}）` : ''}，仅供留档核查。
              </div>
            )}

            {/* 单据元信息 */}
            <div
              className={`mt-3 grid gap-y-1.5 text-xs ${
                paperMode === 'A4' ? 'grid-cols-2 gap-x-6' : 'grid-cols-1'
              }`}
            >
              <div>
                <span className="text-zinc-500">单号：</span>
                <span className="font-mono font-medium">{order.order_no}</span>
              </div>
              <div className={paperMode === 'A4' ? 'text-right' : ''}>
                <span className="text-zinc-500">日期：</span>
                <span className="font-mono">{formatDateTime(order.created_at)}</span>
              </div>
              <div>
                <span className="text-zinc-500">{isOut ? '客户：' : '往来方：'}</span>
                <span className="font-medium">{order.partner_name || '散客 / 默认'}</span>
              </div>
              {order.note && (
                <div className={paperMode === 'A4' ? 'text-right' : ''}>
                  <span className="text-zinc-500">备注：</span>
                  <span>{order.note}</span>
                </div>
              )}
            </div>

            {/* 商品明细表（绝对不显示任何进价/成本） */}
            {paperMode === 'A4' ? (
              <table className="mt-4 w-full border-collapse text-xs">
                <thead>
                  <tr className="border-y border-zinc-900 bg-[#F8FAFC] text-zinc-700">
                    <th className="py-2 px-2 text-left font-medium w-10">序</th>
                    <th className="py-2 px-2 text-left font-medium">品名</th>
                    <th className="py-2 px-2 text-left font-medium">规格</th>
                    <th className="py-2 px-2 text-right font-medium">数量</th>
                    <th className="py-2 px-2 text-right font-medium">单价</th>
                    <th className="py-2 px-2 text-right font-medium">小计</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {order.movements.map((m, idx) => {
                    const mp = getMovementPricing(m);
                    return (
                      <tr key={m.id}>
                        <td className="py-2 px-2 font-mono text-zinc-400">{idx + 1}</td>
                        <td className="py-2 px-2 font-medium text-[#09090B]">{m.item_name}</td>
                        <td className="py-2 px-2 text-zinc-600">{m.spec || '-'}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          <div>
                            {formatNumber(Math.abs(m.qty_change))} {m.unit}
                          </div>
                          {mp.isBySubUnit && (
                            <div className="text-[10px] text-zinc-500">
                              共 {formatNumber(Math.abs(m.qty_change) * mp.priceRatio)}{' '}
                              {mp.priceUnit}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatMoney(m.unit_price)}
                          {mp.isBySubUnit ? `/${mp.priceUnit}` : ''}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-medium">
                          {formatMoney(m.line_amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="mt-3 border-y border-dashed border-zinc-400 py-2 space-y-2">
                {order.movements.map((m, idx) => {
                  const mp = getMovementPricing(m);
                  return (
                    <div key={m.id} className="space-y-0.5">
                      <div className="font-medium text-[#09090B]">
                        {idx + 1}. {m.item_name}
                        {m.spec ? ` (${m.spec})` : ''}
                      </div>
                      <div className="flex justify-between font-mono tabular-nums text-[11px] text-zinc-600">
                        <span>
                          {formatNumber(Math.abs(m.qty_change))} {m.unit}
                          {mp.isBySubUnit
                            ? ` (${formatNumber(Math.abs(m.qty_change) * mp.priceRatio)}${mp.priceUnit})`
                            : ''}{' '}
                          × {formatMoney(m.unit_price)}
                          {mp.isBySubUnit ? `/${mp.priceUnit}` : ''}
                        </span>
                        <span className="font-medium text-[#09090B]">
                          {formatMoney(m.line_amount)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 汇总与结算信息 */}
            <div className="mt-4 border-t border-zinc-900 pt-3 space-y-1.5 text-xs">
              {showRoundingAdjustment && (
                <div className="flex items-center justify-between text-zinc-600">
                  <span>
                    明细原价合计：
                    <span className="font-mono tabular-nums text-[#09090B]">
                      {formatMoney(linesSubtotal)}
                    </span>
                  </span>
                  <span>
                    {adjustmentDiff > 0 ? '整单抹零 / 优惠' : '整单调价'}：
                    <span className="font-mono tabular-nums font-medium text-[#09090B]">
                      {adjustmentDiff > 0
                        ? `-${formatMoney(adjustmentDiff)}`
                        : `+${formatMoney(Math.abs(adjustmentDiff))}`}
                    </span>
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="text-zinc-600">
                  合计件数：
                  <span className="font-mono font-medium text-[#09090B]">
                    {formatNumber(totalQty)}
                  </span>
                  （共 {order.movements.length} 项）
                </span>
                <span className="text-sm font-bold font-mono tabular-nums">
                  {order.order_tag === 'SALES_RETURN' || order.order_tag === 'PURCHASE_RETURN'
                    ? '退货总额'
                    : showRoundingAdjustment
                      ? '折后应收'
                      : '总金额'}
                  ：{formatMoney(order.total_amount)}
                </span>
              </div>

              {(order.order_type === 'OUT' || order.order_type === 'IN') && (
                <div className="flex items-center justify-between text-zinc-600">
                  <span>
                    {isOut ? '已收金额' : '已付金额'}：
                    <span className="font-mono tabular-nums text-[#09090B]">
                      {formatMoney(order.paid_amount)}
                    </span>
                  </span>
                  <span className={unpaid > 0 ? 'font-semibold text-red-700' : 'text-zinc-600'}>
                    尚欠金额：
                    <span className="font-mono tabular-nums">{formatMoney(unpaid)}</span>
                  </span>
                </div>
              )}
            </div>

            {/* 底部说明与签收栏 */}
            {settings.order_footer_note && (
              <div className="mt-4 rounded bg-[#F8FAFC] px-2.5 py-2 text-[11px] leading-relaxed text-zinc-600">
                {settings.order_footer_note}
              </div>
            )}

            <div
              className={`mt-6 pt-4 border-t border-zinc-200 grid text-xs text-zinc-600 ${
                paperMode === 'A4' ? 'grid-cols-3 gap-4' : 'grid-cols-2 gap-3'
              }`}
            >
              <div>经手人：___________</div>
              {paperMode === 'A4' && <div>复核人：___________</div>}
              <div>签收人：___________</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
