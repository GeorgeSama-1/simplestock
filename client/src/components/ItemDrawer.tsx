import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { Item, Location, StockMovement } from '../types';
import {
  calcItemMarginPercent,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatSubUnit,
  getMovementPricing,
  getPriceKindRatio,
  getPriceKindUnit,
  hasSubUnitConversion,
  isPriceKindBySubUnit,
} from '../utils/format';
import { appToast } from './AppToast';
import { OrderTypeBadge, StockStatusBadge } from './StatusBadge';

interface ItemDrawerProps {
  itemId: number | null;
  locations: Location[];
  categories: string[];
  privacyMode: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

export const ItemDrawer: React.FC<ItemDrawerProps> = ({
  itemId,
  locations,
  categories,
  privacyMode,
  onClose,
  onUpdated,
}) => {
  const [item, setItem] = useState<Item | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'stock' | 'edit' | 'history'>('stock');

  // 编辑表单
  const [name, setName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [category, setCategory] = useState('');
  const [spec, setSpec] = useState('');
  const [unit, setUnit] = useState('');
  const [subUnit, setSubUnit] = useState('');
  const [unitRatio, setUnitRatio] = useState('1');
  const [enableConversion, setEnableConversion] = useState(false);
  const [saleBySub, setSaleBySub] = useState(false);
  const [costBySub, setCostBySub] = useState(false);
  const [wholesaleBySub, setWholesaleBySub] = useState(false);
  const [costPrice, setCostPrice] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [minStock, setMinStock] = useState('0');
  const [locationId, setLocationId] = useState('');
  const [note, setNote] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 单品快捷入/出/盘点
  const [quickMode, setQuickMode] = useState<'IN' | 'OUT' | 'ADJUST' | null>(null);
  const [quickQty, setQuickQty] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickPriceBySub, setQuickPriceBySub] = useState(false);
  const [quickNote, setQuickNote] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const loadDetail = useCallback(async (id: number, preserveFeedback = false) => {
    setLoading(true);
    if (!preserveFeedback) {
      setFeedback(null);
    }
    try {
      const res = await api.getItemDetail(id);
      const it = res.data;
      const hasSub = Boolean(it.sub_unit?.trim()) && it.unit_ratio > 0;
      setItem(it);
      setMovements(res.movements);
      setName(it.name);
      setSkuCode(it.sku_code);
      setCategory(it.category);
      setSpec(it.spec);
      setUnit(it.unit);
      setSubUnit(it.sub_unit);
      setUnitRatio(String(it.unit_ratio || 1));
      setEnableConversion(hasSub);
      setSaleBySub(hasSub && it.price_by_sub_unit === 1);
      setCostBySub(hasSub && it.cost_price_by_sub_unit === 1);
      setWholesaleBySub(hasSub && it.wholesale_price_by_sub_unit === 1);
      setCostPrice(String(it.cost_price));
      setSalePrice(String(it.sale_price));
      setWholesalePrice(String(it.wholesale_price));
      setMinStock(String(it.min_stock));
      setLocationId(it.location_id ? String(it.location_id) : '');
      setNote(it.note);
    } catch (err) {
      if (!preserveFeedback) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : '加载失败' });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (itemId !== null) {
      setActiveTab('stock');
      setQuickMode(null);
      setConfirmArchive(false);
      void loadDetail(itemId);
    }
  }, [itemId, loadDetail]);

  useEffect(() => {
    if (itemId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemId, onClose]);

  if (itemId === null) return null;

  const mainUnitLabel = unit.trim() || '箱';
  const subUnitLabel = subUnit.trim() || '斤';
  const ratioNum = Number(unitRatio) || 0;
  const hasValidConversion = enableConversion && Boolean(subUnit.trim()) && ratioNum > 0;
  const saleUnitLabel = hasValidConversion && saleBySub ? subUnitLabel : mainUnitLabel;
  const wholesaleUnitLabel = hasValidConversion && wholesaleBySub ? subUnitLabel : mainUnitLabel;
  const costUnitLabel = hasValidConversion && costBySub ? subUnitLabel : mainUnitLabel;

  const formatConvertedHint = (rawVal: string, isBySub: boolean): string | null => {
    const n = Number(rawVal);
    if (!hasValidConversion || !n || n <= 0) return null;
    if (isBySub) {
      return `≈ ¥${(n * ratioNum).toFixed(2)}/${mainUnitLabel}`;
    }
    return `≈ ¥${(n / ratioNum).toFixed(2)}/${subUnitLabel}`;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    const cleanSubUnit = enableConversion ? subUnit.trim() : '';
    const parsedRatio = enableConversion ? Number(unitRatio) : 1;
    if (enableConversion && (!cleanSubUnit || !parsedRatio || parsedRatio <= 0)) {
      setFeedback({ type: 'err', text: '请填写换算单位（如：斤）和每箱/袋的固定换算数量' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Partial<Item> = {
        name: name.trim(),
        sku_code: skuCode.trim(),
        category: category.trim(),
        spec: spec.trim(),
        unit: mainUnitLabel,
        sub_unit: cleanSubUnit,
        unit_ratio: parsedRatio > 0 ? parsedRatio : 1,
        price_by_sub_unit: cleanSubUnit && saleBySub ? 1 : 0,
        wholesale_price_by_sub_unit: cleanSubUnit && wholesaleBySub ? 1 : 0,
        sale_price: Number(salePrice) || 0,
        wholesale_price: Number(wholesalePrice) || 0,
        min_stock: Number(minStock) || 0,
        location_id: locationId ? Number(locationId) : null,
        note: note.trim(),
      };
      // 防窥模式下不提交隐藏成本字段：保留辅单位时原样保持，切回「仅按主单位」时由后端按原换算比自动折算，避免货值错乱
      if (!privacyMode) {
        payload.cost_price_by_sub_unit = cleanSubUnit && costBySub ? 1 : 0;
        payload.cost_price = Number(costPrice) || 0;
      }
      await api.updateItem(item.id, payload);
      setFeedback({ type: 'ok', text: '货品信息已保存' });
      appToast.success('货品信息已保存');
      await loadDetail(item.id, true);
      onUpdated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '更新失败';
      setFeedback({ type: 'err', text: msg });
      appToast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const openQuick = (mode: 'IN' | 'OUT' | 'ADJUST') => {
    if (!item) return;
    setQuickMode(mode);
    setQuickQty(mode === 'ADJUST' ? String(item.current_qty) : '1');
    setQuickPrice(
      mode === 'IN' ? String(item.cost_price) : mode === 'OUT' ? String(item.sale_price) : ''
    );
    setQuickPriceBySub(
      mode === 'IN'
        ? isPriceKindBySubUnit(item, 'cost')
        : mode === 'OUT'
        ? isPriceKindBySubUnit(item, 'sale')
        : false
    );
    setQuickNote('');
    setFeedback(null);
  };

  const toggleQuickPriceUnit = (nextBySub: boolean) => {
    if (!item || !hasSubUnitConversion(item) || nextBySub === quickPriceBySub) return;
    const current = Number(quickPrice);
    setQuickPriceBySub(nextBySub);
    if (!Number.isNaN(current) && current > 0) {
      const converted = nextBySub ? current / item.unit_ratio : current * item.unit_ratio;
      setQuickPrice(String(Math.round(converted * 100) / 100));
    }
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !quickMode) return;
    setQuickSubmitting(true);
    setFeedback(null);
    try {
      try {
        if (quickMode === 'ADJUST') {
          await api.createOrder({
            order_type: 'ADJUST',
            note: quickNote.trim() || '台账抽屉快捷盘点',
            lines: [
              {
                item_id: item.id,
                actual_qty: Number(quickQty),
                note: quickNote.trim(),
              },
            ],
          });
        } else {
          await api.createOrder({
            order_type: quickMode,
            payment_mode: 'PAID',
            note: quickNote.trim() || `台账快捷${quickMode === 'IN' ? '入库' : '出库'}`,
            lines: [
              {
                item_id: item.id,
                qty: Number(quickQty),
                unit_price: Number(quickPrice) || 0,
                price_by_sub_unit: hasSubUnitConversion(item) && quickPriceBySub ? 1 : 0,
                note: quickNote.trim(),
              },
            ],
          });
        }
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : '操作失败' });
        return;
      }

      setQuickMode(null);
      setFeedback({ type: 'ok', text: '库存变动已保存' });
      appToast.success('库存变动已保存');
      await loadDetail(item.id, true);
      onUpdated();
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleArchive = async () => {
    if (!item) return;
    try {
      await api.archiveItem(item.id);
      appToast.info(`已停用「${item.name}」`);
      onUpdated();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '停用失败';
      setFeedback({ type: 'err', text: msg });
      appToast.error(msg);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end bg-[#0F172A]/35 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <aside
        className="flex h-[90dvh] md:h-full w-full md:max-w-xl flex-col rounded-t-3xl md:rounded-none md:border-l border-[#ECEEF2] bg-white shadow-[-16px_0_40px_-10px_rgba(15,23,42,0.16)] animate-sheet-up md:animate-slide-in-right pb-safe md:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 移动端原生底部抽屉拖拽条 */}
        <div className="md:hidden flex justify-center pt-2.5 pb-0.5 bg-white rounded-t-3xl shrink-0">
          <div className="h-1.5 w-10 rounded-full bg-slate-200" />
        </div>
        {/* Header */}
        <div className="surface-header flex items-center justify-between gap-2 px-4 py-3 sm:px-5 sm:py-3.5 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-base font-semibold tracking-[-0.015em] text-[#111318]">
                {item ? item.name : '加载中...'}
              </h2>
              {item && (
                <StockStatusBadge currentQty={item.current_qty} minStock={item.min_stock} />
              )}
            </div>
            {item && (
              <div className="mt-0.5 text-xs text-slate-500 truncate">
                <span className="font-mono">{item.sku_code}</span>
                {item.spec && <span> · {item.spec}</span>}
                <span> · {item.location_name || '未分配库区'}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
            title="关闭 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 栏轻量分段切换：库存变动 / 编辑资料 / 历史流水 */}
        {item && (
          <div className="px-4 sm:px-5 pt-3 pb-2 bg-white border-b border-[#F1F2F6] shrink-0">
            <div className="segmented-track grid grid-cols-3 text-xs">
              {(
                [
                  { id: 'stock', label: '库存变动' },
                  { id: 'edit', label: '编辑资料' },
                  { id: 'history', label: `历史流水 (${movements.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-[9px] py-1.5 font-medium transition-all whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-5">
          {loading && !item ? (
            <div className="py-12 text-center text-xs text-slate-400">加载商品档案...</div>
          ) : item ? (
            <>
              {feedback && (
                <div
                  className={`rounded-lg px-3.5 py-2 text-xs ring-1 ring-inset ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/20'
                      : 'bg-rose-50 text-rose-700 ring-rose-600/15'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Tab 1: 库存变动（核心指标 + 快捷出/入/盘点 + 最近 3 条动态） */}
              {activeTab === 'stock' && (
                <>
                  {/* 核心指标条 */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl bg-[#F6F7F9] ring-1 ring-inset ring-slate-900/6 p-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">当前库存</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#111318]">
                    {formatNumber(item.current_qty)}{' '}
                    <span className="text-xs font-normal text-slate-500">{item.unit}</span>
                  </div>
                  {formatSubUnit(item) && (
                    <div className="font-mono tabular-nums text-[11px] text-slate-400">
                      ≈ {formatSubUnit(item)}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">默认售价</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#111318]">
                    {formatMoney(item.sale_price)}
                    <span className="text-[11px] font-normal text-slate-400">
                      /{getPriceKindUnit(item, 'sale')}
                    </span>
                  </div>
                  {isPriceKindBySubUnit(item, 'sale') ? (
                    <div className="font-mono tabular-nums text-[11px] text-slate-400">
                      ≈ {formatMoney(item.sale_price * getPriceKindRatio(item, 'sale'))}/{item.unit}
                    </div>
                  ) : item.wholesale_price > 0 ? (
                    <div className="font-mono tabular-nums text-[11px] text-slate-400">
                      批 {formatMoney(item.wholesale_price)}/{getPriceKindUnit(item, 'wholesale')}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">加权成本</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#111318]">
                    {formatMoney(item.cost_price, privacyMode)}
                    {!privacyMode && (
                      <span className="text-[11px] font-normal text-slate-400">
                        /{getPriceKindUnit(item, 'cost')}
                      </span>
                    )}
                  </div>
                  {!privacyMode && isPriceKindBySubUnit(item, 'cost') && (
                    <div className="font-mono tabular-nums text-[11px] text-slate-400">
                      ≈ {formatMoney(item.cost_price * getPriceKindRatio(item, 'cost'))}/{item.unit}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">参考毛利率</div>
                  <div className="mt-1 font-mono tabular-nums text-base font-semibold text-emerald-700">
                    {privacyMode ? '••••' : calcItemMarginPercent(item)}
                  </div>
                </div>
              </div>

              {/* 单品快捷入/出/盘点 */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openQuick('OUT')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 sm:px-3.5 sm:py-1.5 text-xs whitespace-nowrap ${
                      quickMode === 'OUT' ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    快捷出库
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuick('IN')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 sm:px-3.5 sm:py-1.5 text-xs whitespace-nowrap ${
                      quickMode === 'IN' ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                    快捷入库
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuick('ADJUST')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 sm:px-3.5 sm:py-1.5 text-xs whitespace-nowrap ${
                      quickMode === 'ADJUST' ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                    快速盘点
                  </button>
                </div>

                {quickMode && (
                  <form
                    onSubmit={handleQuickSubmit}
                    className="rounded-xl border border-[#ECEEF2] bg-[#F8F9FB] p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-[#111318]">
                      <span>
                        {quickMode === 'IN'
                          ? '快捷采购入库'
                          : quickMode === 'OUT'
                          ? '快捷销售出库'
                          : '快捷库存盘点'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuickMode(null)}
                        className="text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                      >
                        收起
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          {quickMode === 'ADJUST'
                            ? `实际盘点数 (${item.unit})`
                            : `变动数量 (${item.unit})`}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={quickMode === 'ADJUST' ? '0' : '0.01'}
                          required
                          value={quickQty}
                          onChange={(e) => setQuickQty(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                        />
                      </div>
                      {quickMode !== 'ADJUST' ? (
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <label className="text-[11px] font-medium text-slate-600">
                              成交单价{' '}
                              {!hasSubUnitConversion(item) && `(¥/${item.unit})`}
                            </label>
                            {hasSubUnitConversion(item) && (
                              <div className="inline-flex rounded-md bg-white p-0.5 text-[10px] ring-1 ring-inset ring-slate-200">
                                <button
                                  type="button"
                                  onClick={() => toggleQuickPriceUnit(false)}
                                  className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                                    !quickPriceBySub
                                      ? 'bg-[#1F2329] text-white font-semibold'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  /{item.unit}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleQuickPriceUnit(true)}
                                  className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                                    quickPriceBySub
                                      ? 'bg-[#D9463B] text-white font-semibold'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  /{item.sub_unit}
                                </button>
                              </div>
                            )}
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={quickPrice}
                            onChange={(e) => setQuickPrice(e.target.value)}
                            className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                          />
                        </div>
                      ) : (
                        <div className="flex flex-col justify-end pb-1.5 text-xs text-slate-500 font-mono tabular-nums">
                          差额：
                          {(() => {
                            const diff = (Number(quickQty) || 0) - item.current_qty;
                            return (
                              <span
                                className={
                                  diff > 0
                                    ? 'text-emerald-700 font-medium'
                                    : diff < 0
                                    ? 'text-rose-600 font-medium'
                                    : 'text-slate-500'
                                }
                              >
                                {diff > 0 ? `+${formatNumber(diff)}` : formatNumber(diff)} {item.unit}
                              </span>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                    {quickMode !== 'ADJUST' &&
                      hasSubUnitConversion(item) &&
                      quickPriceBySub &&
                      Number(quickQty) > 0 && (
                        <div className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-slate-500 ring-1 ring-inset ring-slate-900/6 font-mono tabular-nums">
                          <span>
                            {formatNumber(Number(quickQty))} {item.unit} ×{' '}
                            {formatNumber(item.unit_ratio)} {item.sub_unit} ={' '}
                            <strong className="text-[#111318]">
                              {formatNumber(Number(quickQty) * item.unit_ratio)} {item.sub_unit}
                            </strong>
                          </span>
                          <span className="font-semibold text-[#111318]">
                            小计{' '}
                            {formatMoney(
                              (Number(quickQty) || 0) * item.unit_ratio * (Number(quickPrice) || 0)
                            )}
                          </span>
                        </div>
                      )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={quickNote}
                        onChange={(e) => setQuickNote(e.target.value)}
                        placeholder="备注（可选）"
                        className="field-input flex-1 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={quickSubmitting}
                        className="btn-primary rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-50 whitespace-nowrap"
                      >
                        {quickSubmitting ? '提交中...' : '确认写入'}
                      </button>
                    </div>
                  </form>
                )}

                {movements.length > 0 && (
                  <div className="pt-2 border-t border-[#F1F2F6] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-500">最近 3 笔变动</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('history')}
                        className="text-[#D9463B] hover:underline font-medium cursor-pointer"
                      >
                        查看全部 {movements.length} 条
                      </button>
                    </div>
                    <div className="divide-y divide-[#F1F2F6] rounded-xl border border-[#ECEEF2] bg-white">
                      {movements.slice(0, 3).map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <OrderTypeBadge type={m.move_type} />
                            <span className="font-mono text-[11px] text-slate-400 truncate">
                              {formatDateTime(m.created_at)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
                            <span
                              className={`font-semibold ${
                                m.qty_change > 0
                                  ? 'text-emerald-700'
                                  : m.qty_change < 0
                                  ? 'text-rose-600'
                                  : 'text-slate-500'
                              }`}
                            >
                              {m.qty_change > 0
                                ? `+${formatNumber(m.qty_change)}`
                                : formatNumber(m.qty_change)}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              余 {formatNumber(m.balance_after)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
                </>
              )}

              {/* Tab 2: 编辑资料 */}
              {activeTab === 'edit' && (
              <form onSubmit={handleSave} className="space-y-3.5">
                <div className="text-xs font-semibold text-[#111318]">货品基础信息</div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">品名</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="field-input w-full px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">主单位</label>
                    <input
                      type="text"
                      required
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      className="field-input w-full px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                {/* 包装换算 */}
                <div className="rounded-xl bg-[#F8F9FB] p-3 ring-1 ring-inset ring-slate-900/6 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-600">包装换算（选填）</span>
                    <div className="segmented-track inline-flex text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          const convRatio =
                            ratioNum > 0 ? ratioNum : item.unit_ratio > 0 ? item.unit_ratio : 1;
                          const toMainUnit = (raw: string) => {
                            const n = Number(raw);
                            return !Number.isNaN(n) && n > 0
                              ? String(Math.round(n * convRatio * 100) / 100)
                              : raw;
                          };
                          if (enableConversion && convRatio > 0) {
                            if (saleBySub) setSalePrice((v) => toMainUnit(v));
                            if (wholesaleBySub) setWholesalePrice((v) => toMainUnit(v));
                            if (costBySub) setCostPrice((v) => toMainUnit(v));
                          }
                          setEnableConversion(false);
                          setSaleBySub(false);
                          setCostBySub(false);
                          setWholesaleBySub(false);
                        }}
                        className={`px-2.5 py-1 rounded-[7px] transition-colors cursor-pointer ${
                          !enableConversion ? 'segmented-btn-active' : 'segmented-btn-idle'
                        }`}
                      >
                        仅按{mainUnitLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEnableConversion(true);
                          if (!subUnit.trim()) setSubUnit('斤');
                          if (!unitRatio || Number(unitRatio) <= 1) setUnitRatio('40');
                        }}
                        className={`px-2.5 py-1 rounded-[7px] transition-colors cursor-pointer ${
                          enableConversion ? 'segmented-btn-active' : 'segmented-btn-idle'
                        }`}
                      >
                        每{mainUnitLabel}固定斤数
                      </button>
                    </div>
                  </div>
                  {privacyMode && !enableConversion && isPriceKindBySubUnit(item, 'cost') && (
                    <div className="rounded-lg bg-amber-50/90 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 ring-1 ring-inset ring-amber-600/15">
                      保存后将自动按 1{item.unit}={formatNumber(item.unit_ratio)}
                      {item.sub_unit} 将隐藏成本折算为按{mainUnitLabel}计价，库存货值保持不变。
                    </div>
                  )}
                  {enableConversion && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            换算单位
                          </label>
                          <input
                            type="text"
                            value={subUnit}
                            onChange={(e) => setSubUnit(e.target.value)}
                            placeholder="如：斤"
                            className="field-input w-full bg-white px-2.5 py-1.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            每{mainUnitLabel}固定含 ({subUnitLabel})
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={unitRatio}
                            onChange={(e) => setUnitRatio(e.target.value)}
                            className="field-input w-full bg-white px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">常用：</span>
                          {['10', '20', '40', '50'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setUnitRatio(preset)}
                              className={`rounded-md px-2 py-0.5 font-mono transition-colors cursor-pointer ${
                                unitRatio === preset
                                  ? 'bg-[#FFF2F0] text-[#D9463B] font-semibold ring-1 ring-inset ring-[#D9463B]/25'
                                  : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {preset}{subUnitLabel}
                            </button>
                          ))}
                        </div>
                        <span className="text-slate-400">下方价格可各自切换计价单位</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                        默认售价 {!hasValidConversion && `(¥/${saleUnitLabel})`}
                      </label>
                      {hasValidConversion && (
                        <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setSaleBySub(false)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              !saleBySub ? 'bg-white text-[#1F2329] font-semibold shadow-2xs' : 'text-slate-500'
                            }`}
                          >
                            /{mainUnitLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSaleBySub(true)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              saleBySub ? 'bg-white text-[#D9463B] font-semibold shadow-2xs' : 'text-slate-500'
                            }`}
                          >
                            /{subUnitLabel}
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={salePrice}
                      onChange={(e) => setSalePrice(e.target.value)}
                      className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                    />
                    {formatConvertedHint(salePrice, saleBySub) && (
                      <div className="mt-0.5 text-right font-mono text-[10px] text-slate-400">
                        {formatConvertedHint(salePrice, saleBySub)}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                        批发价 {!hasValidConversion && `(¥/${wholesaleUnitLabel})`}
                      </label>
                      {hasValidConversion && (
                        <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setWholesaleBySub(false)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              !wholesaleBySub
                                ? 'bg-white text-[#1F2329] font-semibold shadow-2xs'
                                : 'text-slate-500'
                            }`}
                          >
                            /{mainUnitLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWholesaleBySub(true)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              wholesaleBySub
                                ? 'bg-white text-[#D9463B] font-semibold shadow-2xs'
                                : 'text-slate-500'
                            }`}
                          >
                            /{subUnitLabel}
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={wholesalePrice}
                      onChange={(e) => setWholesalePrice(e.target.value)}
                      className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                    />
                    {formatConvertedHint(wholesalePrice, wholesaleBySub) && (
                      <div className="mt-0.5 text-right font-mono text-[10px] text-slate-400">
                        {formatConvertedHint(wholesalePrice, wholesaleBySub)}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                        参考成本 {!hasValidConversion && `(¥/${costUnitLabel})`}
                      </label>
                      {hasValidConversion && !privacyMode && (
                        <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setCostBySub(false)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              !costBySub ? 'bg-white text-[#1F2329] font-semibold shadow-2xs' : 'text-slate-500'
                            }`}
                          >
                            /{mainUnitLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCostBySub(true)}
                            className={`px-1.5 py-0.5 rounded-[4px] cursor-pointer ${
                              costBySub ? 'bg-white text-[#D9463B] font-semibold shadow-2xs' : 'text-slate-500'
                            }`}
                          >
                            /{subUnitLabel}
                          </button>
                        </div>
                      )}
                    </div>
                    {privacyMode ? (
                      <div className="rounded-lg border border-[#ECEEF2] bg-[#F6F7F9] px-2.5 py-1.5 text-sm font-mono text-right text-slate-400">
                        ••••
                      </div>
                    ) : (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={costPrice}
                          onChange={(e) => setCostPrice(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                        />
                        {formatConvertedHint(costPrice, costBySub) && (
                          <div className="mt-0.5 text-right font-mono text-[10px] text-slate-400">
                            {formatConvertedHint(costPrice, costBySub)}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowMore((v) => !v)}
                  className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#111318] transition-colors cursor-pointer"
                >
                  {showMore ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <span>更多字段（编码、规格、库区、预警、备注）</span>
                </button>

                {showMore && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">商品编码</label>
                        <input
                          type="text"
                          value={skuCode}
                          onChange={(e) => setSkuCode(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">分类</label>
                        <input
                          type="text"
                          list="drawer-cats"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm"
                        />
                        <datalist id="drawer-cats">
                          {categories.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">规格</label>
                        <input
                          type="text"
                          value={spec}
                          onChange={(e) => setSpec(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">存放库区</label>
                        <select
                          value={locationId}
                          onChange={(e) => setLocationId(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm"
                        >
                          <option value="">未分配</option>
                          {locations.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">低库存预警</label>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          value={minStock}
                          onChange={(e) => setMinStock(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">备注</label>
                        <input
                          type="text"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          className="field-input w-full px-2.5 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  {!confirmArchive ? (
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(true)}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      停用此商品
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-rose-600 font-medium">确认停用归档？</span>
                      <button
                        type="button"
                        onClick={handleArchive}
                        className="rounded-md bg-rose-600 px-2.5 py-1 text-white hover:bg-rose-700 transition-colors cursor-pointer"
                      >
                        确认
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchive(false)}
                        className="text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-primary rounded-lg px-4 py-1.5 text-xs disabled:opacity-50"
                  >
                    {saving ? '保存中...' : '保存修改'}
                  </button>
                </div>
              </form>
              )}

              {/* Tab 3: 历史流水记录 */}
              {activeTab === 'history' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#111318]">全部库存变动</h3>
                  <span className="text-[11px] text-slate-400">共 {movements.length} 条</span>
                </div>
                {movements.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DFE3EA] py-6 text-center text-xs text-slate-400">
                    暂无出入库记录
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#ECEEF2]">
                    <table className="w-full text-xs">
                      <thead className="surface-header text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">时间</th>
                          <th className="px-2.5 py-2 text-left font-medium">类型</th>
                          <th className="px-2.5 py-2 text-right font-medium">变动</th>
                          <th className="px-2.5 py-2 text-right font-medium">结余</th>
                          <th className="px-3 py-2 text-right font-medium">单价</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF0F4]">
                        {movements.map((m) => (
                          <tr key={m.id} className="transition-colors hover:bg-[#F8F9FB]">
                            <td className="px-3 py-2 text-slate-500 font-mono tabular-nums whitespace-nowrap">
                              {formatDateTime(m.created_at)}
                            </td>
                            <td className="px-2.5 py-2">
                              <OrderTypeBadge type={m.move_type} />
                            </td>
                            <td
                              className={`px-2.5 py-2 text-right font-mono tabular-nums font-medium ${
                                m.qty_change > 0
                                  ? 'text-emerald-700'
                                  : m.qty_change < 0
                                  ? 'text-rose-600'
                                  : 'text-slate-500'
                              }`}
                            >
                              {m.qty_change > 0 ? `+${formatNumber(m.qty_change)}` : formatNumber(m.qty_change)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-700">
                              {formatNumber(m.balance_after)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {(() => {
                                const mp = getMovementPricing(m);
                                const masked = privacyMode && m.move_type === 'IN';
                                return (
                                  <>
                                    {formatMoney(m.unit_price, masked)}
                                    {!masked && mp.isBySubUnit && (
                                      <span className="text-[10px] text-slate-400">/{mp.priceUnit}</span>
                                    )}
                                  </>
                                );
                              })()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              )}
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
};
