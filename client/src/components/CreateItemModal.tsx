import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Item, Location } from '../types';
import { appToast } from './AppToast';

interface CreateItemModalProps {
  open: boolean;
  locations: Location[];
  categories: string[];
  initialName?: string;
  defaultCategory?: string;
  contextMode?: 'standalone' | 'ADJUST' | 'IN' | 'OUT' | 'TRANSFER';
  onClose: () => void;
  onCreated: (item: Item, options?: { keepOpen?: boolean }) => void;
}

export const CreateItemModal: React.FC<CreateItemModalProps> = ({
  open,
  locations,
  categories,
  initialName = '',
  defaultCategory = '',
  contextMode = 'standalone',
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('箱');
  const [salePrice, setSalePrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [initialQty, setInitialQty] = useState('');

  // 包装换算 + 独立计价单位（填写一箱多少斤后，售价/进价/批发价可各自独立选择按箱或按斤）
  const [enableConversion, setEnableConversion] = useState(false);
  const [subUnit, setSubUnit] = useState('');
  const [unitRatio, setUnitRatio] = useState('1');
  const [saleBySub, setSaleBySub] = useState(false);
  const [costBySub, setCostBySub] = useState(false);
  const [wholesaleBySub, setWholesaleBySub] = useState(false);

  // 折叠更多选项
  const [showMore, setShowMore] = useState(false);
  const [skuCode, setSkuCode] = useState('');
  const [spec, setSpec] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [minStock, setMinStock] = useState('');
  const [locationId, setLocationId] = useState<string>('');
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sessionAddedCount, setSessionAddedCount] = useState(0);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // 仅在进货入库模式下隐藏期初库存（进货数量应走采购单以核算应付账款）；盘点与建档可直接填当前实物库存
  const hideInitialQty = contextMode === 'IN';
  const supportsContinuousAdd = contextMode === 'ADJUST' || contextMode === 'standalone';
  const mainUnitLabel = unit.trim() || '箱';
  const subUnitLabel = subUnit.trim() || '斤';
  const ratioNum = Number(unitRatio) || 0;
  const hasValidConversion = enableConversion && Boolean(subUnit.trim()) && ratioNum > 0;
  const saleUnitLabel = hasValidConversion && saleBySub ? subUnitLabel : mainUnitLabel;
  const costUnitLabel = hasValidConversion && costBySub ? subUnitLabel : mainUnitLabel;
  const wholesaleUnitLabel = hasValidConversion && wholesaleBySub ? subUnitLabel : mainUnitLabel;

  useEffect(() => {
    if (open) {
      setName(initialName.trim());
      setCategory(defaultCategory.trim());
      setUnit('箱');
      setSalePrice('');
      setCostPrice('');
      setInitialQty('');
      setEnableConversion(false);
      setSubUnit('');
      setUnitRatio('1');
      setSaleBySub(false);
      setCostBySub(false);
      setWholesaleBySub(false);
      setShowMore(false);
      setSkuCode('');
      setSpec('');
      setWholesalePrice('');
      setMinStock('');
      setLocationId(locations[0] ? String(locations[0].id) : '');
      setNote('');
      setError('');
      setSessionAddedCount(0);
    }
  }, [open, locations, initialName, defaultCategory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleConversion = (enabled: boolean) => {
    setEnableConversion(enabled);
    if (enabled) {
      if (!subUnit.trim()) setSubUnit('斤');
      if (!unitRatio || Number(unitRatio) <= 1) setUnitRatio('40');
      setSaleBySub(true);
      setCostBySub(true);
      setWholesaleBySub(true);
    } else {
      setSaleBySub(false);
      setCostBySub(false);
      setWholesaleBySub(false);
    }
  };

  const formatConvertedHint = (rawVal: string, isBySub: boolean): string | null => {
    const n = Number(rawVal);
    if (!hasValidConversion || !n || n <= 0) return null;
    if (isBySub) {
      return `折合 ¥${(n * ratioNum).toFixed(2)}/${mainUnitLabel}`;
    }
    return `折合 ¥${(n / ratioNum).toFixed(2)}/${subUnitLabel}`;
  };

  const salePerMain =
    Number(salePrice) > 0
      ? Number(salePrice) * (hasValidConversion && saleBySub ? ratioNum : 1)
      : 0;
  const costPerMain =
    Number(costPrice) > 0
      ? Number(costPrice) * (hasValidConversion && costBySub ? ratioNum : 1)
      : 0;
  const estimatedMarginPerMain = salePerMain > 0 && costPerMain > 0 ? salePerMain - costPerMain : null;

  const submitItem = async (keepOpen: boolean) => {
    if (!name.trim()) {
      setError('请输入货品名称');
      nameInputRef.current?.focus();
      return;
    }
    const cleanSubUnit = enableConversion ? subUnit.trim() : '';
    const parsedRatio = enableConversion ? Number(unitRatio) : 1;
    if (enableConversion && (!cleanSubUnit || !parsedRatio || parsedRatio <= 0)) {
      setError('请填写换算单位（如：斤）以及每箱/袋的固定换算数量');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const parsedInitialQty = !hideInitialQty && Number(initialQty) > 0 ? Number(initialQty) : 0;
      const created = await api.createItem({
        sku_code: skuCode.trim() || undefined,
        name: name.trim(),
        unit: mainUnitLabel,
        sale_price: Number(salePrice) || 0,
        cost_price: Number(costPrice) || 0,
        initial_qty: parsedInitialQty,
        category: category.trim(),
        spec: spec.trim(),
        sub_unit: cleanSubUnit,
        unit_ratio: parsedRatio > 0 ? parsedRatio : 1,
        price_by_sub_unit: cleanSubUnit && saleBySub ? 1 : 0,
        cost_price_by_sub_unit: cleanSubUnit && costBySub ? 1 : 0,
        wholesale_price_by_sub_unit: cleanSubUnit && wholesaleBySub ? 1 : 0,
        wholesale_price: Number(wholesalePrice) || 0,
        min_stock: Number(minStock) || 0,
        location_id: locationId ? Number(locationId) : null,
        note: note.trim(),
      });
      onCreated(created, { keepOpen });
      appToast.success(
        contextMode === 'ADJUST' && parsedInitialQty > 0
          ? `已盘点入库「${created.name}」${parsedInitialQty} ${created.unit}`
          : contextMode === 'ADJUST'
          ? `已添加「${created.name}」并加入盘点`
          : contextMode === 'IN'
          ? `已添加「${created.name}」并加入进货单`
          : `已添加货品「${created.name}」`
      );
      if (keepOpen) {
        setSessionAddedCount((c) => c + 1);
        setName('');
        setSpec('');
        setSalePrice('');
        setCostPrice('');
        setInitialQty('');
        setSkuCode('');
        setWholesalePrice('');
        setMinStock('');
        setNote('');
        setTimeout(() => nameInputRef.current?.focus(), 30);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '新建货品失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitItem(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/35 backdrop-blur-[2px] sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white shadow-[0_24px_54px_-12px_rgba(15,23,42,0.24),0_0_0_1px_rgba(15,23,42,0.06)] animate-sheet-up sm:animate-scale-in pb-safe sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 移动端原生底部抽屉拖拽指示条 */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-white">
          <div className="h-1.5 w-10 rounded-full bg-slate-200" />
        </div>
        <div className="surface-header flex items-center justify-between px-5 py-3.5 sm:py-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#1F2329]">
                {contextMode === 'ADJUST' ? '添加盘点货品 / 品类' : '添加新货品'}
              </h2>
              {sessionAddedCount > 0 && (
                <span className="rounded-full bg-[#FFF2F0] px-2 py-0.5 text-[11px] font-medium text-[#D9463B]">
                  本次已连录 {sessionAddedCount} 种
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {contextMode === 'ADJUST'
                ? '填好名称、品类与实物库存即可，支持连续添加多种货品'
                : contextMode === 'IN'
                ? '填好名称、品类与单位即可，保存后自动加入当前进货单'
                : '只需填写品名、品类、单位与价格即可快速保存，编码自动生成'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-[#1F2329] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/15">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                货品名称 <span className="text-rose-500">*</span>
              </label>
              <input
                ref={nameInputRef}
                type="text"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：东北黄米、宁夏枸杞"
                className="field-input w-full px-3 py-2 text-sm text-[#1F2329]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                库存/售卖单位 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                list="common-main-units"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="箱 / 袋 / 件"
                className="field-input w-full px-3 py-2 text-sm text-[#1F2329]"
              />
              <datalist id="common-main-units">
                <option value="箱" />
                <option value="袋" />
                <option value="件" />
                <option value="包" />
                <option value="桶" />
                <option value="斤" />
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                货品品类（可直接输入新分类）
              </label>
              <input
                type="text"
                list="item-categories-list"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="如：杂粮干货、饮品酒水"
                className="field-input w-full px-3 py-2 text-sm text-[#1F2329]"
              />
              <datalist id="item-categories-list">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                规格（选填）
              </label>
              <input
                type="text"
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="如：25kg/袋、500g*20包"
                className="field-input w-full px-3 py-2 text-sm text-[#1F2329]"
              />
            </div>
          </div>

          {/* 包装换算：填写每箱/每袋固定斤数后，售价、进价、批发价可分别独立选择按箱或按斤 */}
          <div className="rounded-xl bg-[#F8F9FB] p-3 ring-1 ring-inset ring-slate-900/6 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">包装换算（选填）</span>
              <div className="segmented-track inline-flex text-[11px]">
                <button
                  type="button"
                  onClick={() => toggleConversion(false)}
                  className={`px-2.5 py-1 rounded-[7px] transition-colors cursor-pointer ${
                    !enableConversion ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  仅按{mainUnitLabel}
                </button>
                <button
                  type="button"
                  onClick={() => toggleConversion(true)}
                  className={`px-2.5 py-1 rounded-[7px] transition-colors cursor-pointer ${
                    enableConversion ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  每{mainUnitLabel}固定斤数
                </button>
              </div>
            </div>

            {enableConversion && (
              <div className="space-y-2 pt-0.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      换算单位
                    </label>
                    <input
                      type="text"
                      value={subUnit}
                      onChange={(e) => setSubUnit(e.target.value)}
                      placeholder="如：斤、公斤"
                      className="field-input w-full bg-white px-2.5 py-1.5 text-sm text-[#1F2329]"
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
                      placeholder="如：40 或 50"
                      className="field-input w-full bg-white px-2.5 py-1.5 text-sm font-mono tabular-nums text-right text-[#1F2329]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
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
                  <span className="text-slate-400">下方售价/进价可各自选按{mainUnitLabel}或按{subUnitLabel}</span>
                </div>
              </div>
            )}
          </div>

          <div
            className={`grid grid-cols-1 gap-3.5 ${
              hideInitialQty ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  默认售价 {!hasValidConversion && `(¥/${saleUnitLabel})`}
                </label>
                {hasValidConversion && (
                  <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSaleBySub(false)}
                      className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
                        !saleBySub ? 'bg-white text-[#1F2329] font-semibold shadow-2xs' : 'text-slate-500'
                      }`}
                    >
                      /{mainUnitLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSaleBySub(true)}
                      className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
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
                placeholder="0.00"
                className="field-input w-full px-3 py-2 text-sm font-mono tabular-nums text-right text-[#1F2329]"
              />
              {formatConvertedHint(salePrice, saleBySub) && (
                <div className="mt-1 text-right font-mono text-[11px] text-slate-400">
                  {formatConvertedHint(salePrice, saleBySub)}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  参考进价 {!hasValidConversion && `(¥/${costUnitLabel})`}
                </label>
                {hasValidConversion && (
                  <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setCostBySub(false)}
                      className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
                        !costBySub ? 'bg-white text-[#1F2329] font-semibold shadow-2xs' : 'text-slate-500'
                      }`}
                    >
                      /{mainUnitLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostBySub(true)}
                      className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
                        costBySub ? 'bg-white text-[#D9463B] font-semibold shadow-2xs' : 'text-slate-500'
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
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="0.00"
                className="field-input w-full px-3 py-2 text-sm font-mono tabular-nums text-right text-[#1F2329]"
              />
              {formatConvertedHint(costPrice, costBySub) && (
                <div className="mt-1 text-right font-mono text-[11px] text-slate-400">
                  {formatConvertedHint(costPrice, costBySub)}
                </div>
              )}
            </div>

            {!hideInitialQty && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {contextMode === 'ADJUST'
                    ? `当前实物库存 (${mainUnitLabel})`
                    : `期初库存 (${mainUnitLabel})`}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={initialQty}
                  onChange={(e) => setInitialQty(e.target.value)}
                  placeholder="0"
                  className="field-input w-full px-3 py-2 text-sm font-mono tabular-nums text-right text-[#1F2329]"
                />
                {hasValidConversion && Number(initialQty) > 0 && (
                  <div className="mt-1 text-right font-mono text-[11px] text-slate-400">
                    共 {Number((Number(initialQty) * ratioNum).toFixed(2))} {subUnitLabel}
                  </div>
                )}
              </div>
            )}
          </div>

          {hasValidConversion && estimatedMarginPerMain !== null && (
            <div className="flex items-center justify-between rounded-lg bg-emerald-50/70 px-3 py-1.5 text-[11px] text-emerald-800 ring-1 ring-inset ring-emerald-600/15 font-mono tabular-nums">
              <span className="font-sans">折算参考毛利</span>
              <span>
                ¥{estimatedMarginPerMain.toFixed(2)}/{mainUnitLabel} · ¥
                {(estimatedMarginPerMain / ratioNum).toFixed(2)}/{subUnitLabel} (
                {((estimatedMarginPerMain / salePerMain) * 100).toFixed(1)}%)
              </span>
            </div>
          )}

          <p className="text-[11px] text-slate-400 -mt-1.5">
            {contextMode === 'ADJUST'
              ? '填了「当前实物库存」将直接完成盘点建库；留空为 0 则加入下方盘点清单。点「保存并继续添加」可保留品类连录下一件。'
              : contextMode === 'IN'
              ? '保存后会自动加入当前进货单，直接在单据里填写本次进货数量即可。'
              : '填写「期初库存」会自动记为「期初盘点」并初始化库存，不会计入采购应付账款。'}
          </p>

          {/* 渐进式披露：更多选项 */}
          <div className="border-t border-[#F1F2F6] pt-3">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1F2329] transition-colors cursor-pointer"
            >
              {showMore ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span>更多选项（批发价、编码、库区、预警与备注）</span>
            </button>

            {showMore && (
              <div className="mt-3.5 space-y-3.5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                        批发价 {!hasValidConversion && `(¥/${wholesaleUnitLabel})`}
                      </label>
                      {hasValidConversion && (
                        <div className="inline-flex rounded-md bg-[#F1F2F6] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setWholesaleBySub(false)}
                            className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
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
                            className={`px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer ${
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
                      placeholder="0.00"
                      className="field-input w-full px-3 py-1.5 text-sm font-mono tabular-nums text-right text-[#1F2329]"
                    />
                    {formatConvertedHint(wholesalePrice, wholesaleBySub) && (
                      <div className="mt-1 text-right font-mono text-[11px] text-slate-400">
                        {formatConvertedHint(wholesalePrice, wholesaleBySub)}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">存放库区</label>
                    <select
                      value={locationId}
                      onChange={(e) => setLocationId(e.target.value)}
                      className="field-input w-full px-3 py-1.5 text-sm text-[#1F2329]"
                    >
                      <option value="">未分配</option>
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      货品编码（留空自动生成 SP-0001）
                    </label>
                    <input
                      type="text"
                      value={skuCode}
                      onChange={(e) => setSkuCode(e.target.value)}
                      placeholder="自动生成"
                      className="field-input w-full px-3 py-1.5 text-sm font-mono text-[#1F2329]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">低库存预警值</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={minStock}
                      onChange={(e) => setMinStock(e.target.value)}
                      placeholder="0"
                      className="field-input w-full px-3 py-1.5 text-sm font-mono tabular-nums text-right text-[#1F2329]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">备注</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="产地、保质期或码放说明"
                    className="field-input w-full px-3 py-1.5 text-sm text-[#1F2329]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#F1F2F6] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary rounded-xl px-4 py-2 text-xs cursor-pointer"
            >
              {sessionAddedCount > 0 ? '完成' : '取消'}
            </button>
            {supportsContinuousAdd && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitItem(true)}
                className="btn-secondary inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-medium text-[#D9463B] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>保存并继续添加</span>
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary rounded-xl px-4 py-2 text-xs disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? '保存中...'
                : contextMode === 'ADJUST'
                ? Number(initialQty) > 0
                  ? '保存并完成'
                  : '保存并加入盘点'
                : contextMode === 'IN'
                ? '保存并加入进货单'
                : '保存货品'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
