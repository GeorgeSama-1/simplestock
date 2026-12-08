import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Item, Location, OrderType, Partner, StockOrderDetail } from '../types';
import { formatMoney, formatNumber } from '../utils/format';

interface QuickOrderPageProps {
  initialMode?: OrderType;
  preloadItem?: Item | null;
  onClearPreload?: () => void;
  onOpenPrintModal: (order: StockOrderDetail) => void;
}

interface DraftLine {
  uid: string;
  item: Item;
  qty: string;
  actualQty: string;
  unitPrice: string;
  targetLocationId: string;
  batchNo: string;
}

export const QuickOrderPage: React.FC<QuickOrderPageProps> = ({
  initialMode = 'OUT',
  preloadItem,
  onClearPreload,
  onOpenPrintModal,
}) => {
  const [mode, setMode] = useState<OrderType>(initialMode);
  const [priceTier, setPriceTier] = useState<'sale' | 'wholesale'>('sale');
  const [lines, setLines] = useState<DraftLine[]>([]);

  // 往来单位
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
  const [partnerDropdownOpen, setPartnerDropdownOpen] = useState(false);
  const [showNewPartner, setShowNewPartner] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerPhone, setNewPartnerPhone] = useState('');
  const [orderNote, setOrderNote] = useState('');

  // 结算区
  const [paymentMode, setPaymentMode] = useState<'PAID' | 'PARTIAL' | 'UNPAID'>('PAID');
  const [customTotal, setCustomTotal] = useState<string>('');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');

  // 商品拼音搜索 + 纯键盘循环
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Item[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // 右侧高频/分类快捷点选栏
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [sideCategory, setSideCategory] = useState('');
  const [frequentItems, setFrequentItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);

  // 提交状态与结果轻提示
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastCreatedOrder, setLastCreatedOrder] = useState<StockOrderDetail | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const loadReferenceData = useCallback(async () => {
    const [locs, cats, parts] = await Promise.all([
      api.getLocations(),
      api.getCategories(),
      api.getPartners({
        type: mode === 'OUT' ? 'CUSTOMER' : mode === 'IN' ? 'SUPPLIER' : 'ALL',
      }),
    ]);
    setLocations(locs);
    setCategories(cats);
    setPartners(parts);
  }, [mode]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  const loadFrequent = useCallback(async () => {
    const list = await api.getFrequentItems(sideCategory || undefined, 40);
    setFrequentItems(list);
  }, [sideCategory]);

  useEffect(() => {
    void loadFrequent();
  }, [loadFrequent]);

  // 实时拼音商品搜索
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await api.getItems({ q: searchQuery });
        if (!cancelled) {
          setSearchResults(res.slice(0, 12));
          setHighlightIdx(0);
        }
      } catch {
        // ignore
      }
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const getDefaultPrice = useCallback(
    (item: Item, targetMode: OrderType, tier: 'sale' | 'wholesale') => {
      if (targetMode === 'IN') return item.cost_price;
      if (targetMode === 'OUT') {
        if (tier === 'wholesale' && item.wholesale_price > 0) return item.wholesale_price;
        return item.sale_price;
      }
      return item.cost_price;
    },
    []
  );

  const addItemToOrder = useCallback(
    (item: Item, focusQty = true) => {
      setError('');
      setLines((prev) => {
        const existing = prev.find((l) => l.item.id === item.id);
        if (existing && (mode === 'IN' || mode === 'OUT')) {
          const nextQty = String(Number(existing.qty || 0) + 1);
          const updated = prev.map((l) =>
            l.uid === existing.uid ? { ...l, qty: nextQty } : l
          );
          if (focusQty) {
            setTimeout(() => {
              const el = qtyRefs.current[existing.uid];
              el?.focus();
              el?.select();
            }, 20);
          }
          return updated;
        }
        if (existing) {
          if (focusQty) {
            setTimeout(() => {
              const el = qtyRefs.current[existing.uid];
              el?.focus();
              el?.select();
            }, 20);
          }
          return prev;
        }

        const uid = `${item.id}-${Date.now()}`;
        const defaultTargetLoc =
          locations.find((l) => l.id !== item.location_id)?.id ||
          locations[0]?.id ||
          '';

        const newLine: DraftLine = {
          uid,
          item,
          qty: '1',
          actualQty: String(item.current_qty),
          unitPrice: String(getDefaultPrice(item, mode, priceTier)),
          targetLocationId: String(defaultTargetLoc),
          batchNo: '',
        };

        if (focusQty) {
          setTimeout(() => {
            const el = qtyRefs.current[uid];
            el?.focus();
            el?.select();
          }, 20);
        }
        return [...prev, newLine];
      });

      setSearchQuery('');
      setDropdownOpen(false);
    },
    [mode, priceTier, locations, getDefaultPrice]
  );

  // 处理从首页/台账快捷跳转预填商品
  useEffect(() => {
    if (preloadItem) {
      addItemToOrder(preloadItem, true);
      onClearPreload?.();
    }
  }, [preloadItem, addItemToOrder, onClearPreload]);

  // 切换价格档位（出库默认售价 / 批发价）时同步更新明细行价格
  const handleSwitchPriceTier = (tier: 'sale' | 'wholesale') => {
    setPriceTier(tier);
    if (mode === 'OUT') {
      setLines((prev) =>
        prev.map((l) => ({
          ...l,
          unitPrice: String(getDefaultPrice(l.item, 'OUT', tier)),
        }))
      );
    }
  };

  // 切换单据类型
  const handleSwitchMode = (nextMode: OrderType) => {
    setMode(nextMode);
    setSelectedPartner(null);
    setPartnerQuery('');
    setCustomTotal('');
    setPaidAmountInput('');
    setPaymentMode('PAID');
    setError('');
    setLines((prev) =>
      prev.map((l) => ({
        ...l,
        unitPrice: String(getDefaultPrice(l.item, nextMode, priceTier)),
      }))
    );
    setTimeout(() => searchInputRef.current?.focus(), 20);
  };

  // 金额计算
  const linesTotal = useMemo(() => {
    if (mode !== 'IN' && mode !== 'OUT') return 0;
    const sum = lines.reduce((acc, l) => {
      const q = Number(l.qty) || 0;
      const p = Number(l.unitPrice) || 0;
      return acc + q * p;
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [lines, mode]);

  const effectiveTotal =
    customTotal.trim() !== '' && !Number.isNaN(Number(customTotal))
      ? Math.max(0, Math.round(Number(customTotal) * 100) / 100)
      : linesTotal;

  const effectivePaid =
    paymentMode === 'PAID'
      ? effectiveTotal
      : paymentMode === 'UNPAID'
      ? 0
      : Math.min(effectiveTotal, Math.max(0, Number(paidAmountInput) || 0));

  const remainingBalance = Math.max(0, Math.round((effectiveTotal - effectivePaid) * 100) / 100);

  // 往来单位过滤
  const filteredPartners = useMemo(() => {
    const kw = partnerQuery.trim().toLowerCase();
    if (!kw) return partners.slice(0, 12);
    return partners
      .filter(
        (p) =>
          p.name.toLowerCase().includes(kw) ||
          p.phone.toLowerCase().includes(kw) ||
          p.pinyin_full.includes(kw) ||
          p.pinyin_initials.includes(kw)
      )
      .slice(0, 12);
  }, [partners, partnerQuery]);

  const handleQuickCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPartnerName.trim()) return;
    try {
      const created = await api.createPartner({
        name: newPartnerName.trim(),
        phone: newPartnerPhone.trim(),
        type: mode === 'IN' ? 'SUPPLIER' : 'CUSTOMER',
      });
      setPartners((prev) => [created, ...prev]);
      setSelectedPartner(created);
      setPartnerQuery(created.name);
      setNewPartnerName('');
      setNewPartnerPhone('');
      setShowNewPartner(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '新建往来单位失败');
    }
  };

  // 搜索框键盘导航（↑/↓ -> Enter 加入明细行 -> 自动聚焦数量框）
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightIdx((prev) =>
        searchResults.length ? (prev + 1) % searchResults.length : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightIdx((prev) =>
        searchResults.length ? (prev - 1 + searchResults.length) % searchResults.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (searchResults[highlightIdx]) {
        addItemToOrder(searchResults[highlightIdx], true);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const focusSearchBox = () => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  const updateLine = (uid: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.uid === uid ? { ...l, ...patch } : l)));
  };

  const removeLine = (uid: string) => {
    setLines((prev) => prev.filter((l) => l.uid !== uid));
  };

  // 提交单据
  const handleSubmitOrder = async () => {
    if (lines.length === 0) {
      setError('请至少添加一行商品明细');
      return;
    }

    if (mode === 'OUT') {
      for (const l of lines) {
        const q = Number(l.qty) || 0;
        if (q <= 0) {
          setError(`请填写「${l.item.name}」的出库数量`);
          return;
        }
        if (q > l.item.current_qty) {
          setError(
            `「${l.item.name}」库存不足：当前可用 ${formatNumber(l.item.current_qty)} ${l.item.unit}，请求出库 ${formatNumber(q)} ${l.item.unit}`
          );
          return;
        }
      }
    }

    setSubmitting(true);
    setError('');
    try {
      const payloadLines = lines.map((l) => {
        if (mode === 'ADJUST') {
          const parsedCost = l.unitPrice.trim() !== '' ? Number(l.unitPrice) : undefined;
          return {
            item_id: l.item.id,
            actual_qty: Number(l.actualQty) || 0,
            unit_price:
              parsedCost !== undefined && !Number.isNaN(parsedCost) && parsedCost >= 0
                ? parsedCost
                : undefined,
          };
        }
        if (mode === 'TRANSFER') {
          return {
            item_id: l.item.id,
            target_location_id: l.targetLocationId ? Number(l.targetLocationId) : null,
          };
        }
        return {
          item_id: l.item.id,
          qty: Number(l.qty) || 0,
          unit_price: Number(l.unitPrice) || 0,
          batch_no: l.batchNo.trim(),
        };
      });

      const created = await api.createOrder({
        order_type: mode,
        partner_id: selectedPartner?.id ?? null,
        partner_name: selectedPartner ? selectedPartner.name : partnerQuery.trim(),
        payment_mode: mode === 'IN' || mode === 'OUT' ? paymentMode : undefined,
        paid_amount: mode === 'IN' || mode === 'OUT' ? effectivePaid : undefined,
        total_amount_override:
          (mode === 'IN' || mode === 'OUT') && customTotal.trim() !== ''
            ? effectiveTotal
            : undefined,
        note: orderNote.trim(),
        lines: payloadLines,
      });

      setLastCreatedOrder(created);
      setLines([]);
      setCustomTotal('');
      setPaidAmountInput('');
      setOrderNote('');
      setPaymentMode('PAID');
      // 刷新快捷商品库存数据
      void loadFrequent();
      const refreshed = await api.getItems({ q: '' });
      setSearchResults(refreshed.slice(0, 12));
      setTimeout(() => focusSearchBox(), 40);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交单据失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 顶部模式 Tab 与右侧快捷栏切换 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="segmented-track grid grid-cols-4 w-full sm:w-auto sm:inline-flex text-xs">
          {(
            [
              { key: 'OUT', shortLabel: '出库', label: '出库销售 (OUT)', icon: ArrowUpRight },
              { key: 'IN', shortLabel: '入库', label: '入库采购 (IN)', icon: ArrowDownLeft },
              { key: 'ADJUST', shortLabel: '盘点', label: '盘点调整 (ADJUST)', icon: SlidersHorizontal },
              { key: 'TRANSFER', shortLabel: '移库', label: '移库 (TRANSFER)', icon: ArrowLeftRight },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleSwitchMode(t.key)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[7px] px-2 sm:px-3.5 py-1.5 font-medium transition-all whitespace-nowrap text-center cursor-pointer ${
                  mode === t.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    mode === t.key ? 'text-[#111318]' : 'text-slate-400'
                  }`}
                  strokeWidth={1.9}
                />
                <span className="sm:hidden">{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          {mode === 'OUT' ? (
            <div className="segmented-track inline-flex text-xs">
              <button
                type="button"
                onClick={() => handleSwitchPriceTier('sale')}
                className={`rounded-[7px] px-2.5 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  priceTier === 'sale' ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                默认售价
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPriceTier('wholesale')}
                className={`rounded-[7px] px-2.5 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  priceTier === 'wholesale' ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                批发价
              </button>
            </div>
          ) : (
            <div className="sm:hidden" />
          )}

          <button
            type="button"
            onClick={() => setShowSidePanel((v) => !v)}
            className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            {showSidePanel ? (
              <>
                <PanelRightClose className="h-3.5 w-3.5 text-slate-500" />
                <span>收起常用货品</span>
              </>
            ) : (
              <>
                <PanelRightOpen className="h-3.5 w-3.5 text-slate-500" />
                <span>展开常用货品</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 开单成功轻提示 + 立即打印/导出出库单 */}
      {lastCreatedOrder && (
        <div className="animate-fade-in flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50/90 ring-1 ring-inset ring-emerald-600/15 px-4 py-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              单据 <span className="font-mono font-semibold">{lastCreatedOrder.order_no}</span>{' '}
              已入账，共 {lastCreatedOrder.movements.length} 项明细，金额{' '}
              <span className="font-mono font-semibold">
                {formatMoney(lastCreatedOrder.total_amount)}
              </span>
              。
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenPrintModal(lastCreatedOrder)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              立即打印 / 导出对账单
            </button>
            <button
              type="button"
              onClick={() => setLastCreatedOrder(null)}
              className="text-emerald-700 font-medium hover:underline cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50/90 ring-1 ring-inset ring-rose-600/15 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* 主体：左侧主开单区 + 右侧高频快捷点选栏 */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-start">
        <div
          className={`space-y-4 min-w-0 ${showSidePanel ? 'md:col-span-8' : 'md:col-span-12'}`}
        >
          {/* 单据头：往来单位 + 备注 */}
          <div className="surface-card p-4 sm:p-5 space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {(mode === 'OUT' || mode === 'IN') && (
                <div className="relative">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      {mode === 'OUT' ? '客户名称' : '供应商名称'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowNewPartner((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#111318] transition-colors cursor-pointer"
                    >
                      <UserPlus className="h-3 w-3" />
                      快速新建
                    </button>
                  </div>
                  <input
                    type="text"
                    value={partnerQuery}
                    onFocus={() => setPartnerDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setPartnerDropdownOpen(false), 160)}
                    onChange={(e) => {
                      setPartnerQuery(e.target.value);
                      setSelectedPartner(null);
                      setPartnerDropdownOpen(true);
                    }}
                    placeholder={
                      mode === 'OUT'
                        ? '输入客户名/拼音首字母，留空记为散客'
                        : '输入供应商名/拼音首字母'
                    }
                    className="field-input w-full px-3 py-2 text-xs placeholder:text-slate-400"
                  />
                  {partnerDropdownOpen && filteredPartners.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-48 overflow-y-auto rounded-xl bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18),0_0_0_1px_rgba(15,23,42,0.08)] divide-y divide-[#EEF0F4]">
                      {filteredPartners.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSelectedPartner(p);
                            setPartnerQuery(p.name);
                            setPartnerDropdownOpen(false);
                          }}
                          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                        >
                          <span className="font-medium text-[#111318]">{p.name}</span>
                          <span className="text-slate-400 font-mono">{p.phone || ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className={mode === 'ADJUST' || mode === 'TRANSFER' ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {mode === 'ADJUST' ? '盘点说明 / 备注' : '单据备注'}
                </label>
                <input
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder={
                    mode === 'ADJUST'
                      ? '如：首次上线期初盘点、月底核库（不计入采购应付）'
                      : '物流车牌、送货地址或盘点说明（可选）'
                  }
                  className="field-input w-full px-3 py-2 text-xs placeholder:text-slate-400"
                />
              </div>
            </div>

            {showNewPartner && (
              <form
                onSubmit={handleQuickCreatePartner}
                className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 rounded-xl bg-[#F6F7F9] ring-1 ring-inset ring-slate-900/5 p-3"
              >
                <input
                  type="text"
                  required
                  value={newPartnerName}
                  onChange={(e) => setNewPartnerName(e.target.value)}
                  placeholder={`新${mode === 'IN' ? '供应商' : '客户'}名称`}
                  className="field-input w-full sm:flex-1 sm:min-w-[140px] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={newPartnerPhone}
                  onChange={(e) => setNewPartnerPhone(e.target.value)}
                  placeholder="联系电话（可选）"
                  className="field-input w-full sm:w-36 px-2.5 py-1.5 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="btn-primary w-full sm:w-auto rounded-lg px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  保存并选中
                </button>
              </form>
            )}

            {/* 免扫码拼音搜索框（键盘循环起点） */}
            <div className="relative pt-1">
              <Search className="pointer-events-none absolute left-3.5 top-[calc(50%+2px)] h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={searchQuery}
                onFocus={() => setDropdownOpen(true)}
                onBlur={() => setTimeout(() => setDropdownOpen(false), 160)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="输入拼音首字母 / 品名 / 编码添加货品（↑↓选择，Enter 加入并跳数量，Tab 切单价，Enter 回此框）"
                className="field-input w-full bg-[#F8F9FB] focus:bg-white pl-10 pr-3.5 py-2.5 text-sm placeholder:text-slate-400"
              />

              {dropdownOpen && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-xl bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18),0_0_0_1px_rgba(15,23,42,0.08)] divide-y divide-[#EEF0F4]">
                  {searchResults.map((it, idx) => (
                    <button
                      key={it.id}
                      type="button"
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addItemToOrder(it, true);
                      }}
                      className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                        idx === highlightIdx
                          ? 'bg-[#111318] text-white'
                          : 'bg-white text-[#111318] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {it.name}
                          {it.spec && (
                            <span
                              className={`ml-1.5 font-normal ${
                                idx === highlightIdx ? 'text-slate-300' : 'text-slate-400'
                              }`}
                            >
                              {it.spec}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-[11px] font-mono mt-0.5 ${
                            idx === highlightIdx ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {it.sku_code} · {it.location_name || '未分配'}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0 pl-3">
                        <div className="font-medium">
                          余 {formatNumber(it.current_qty)} {it.unit}
                        </div>
                        <div
                          className={
                            idx === highlightIdx ? 'text-slate-300' : 'text-slate-500'
                          }
                        >
                          {mode === 'IN'
                            ? `进 ${formatMoney(it.cost_price)}`
                            : `售 ${formatMoney(getDefaultPrice(it, 'OUT', priceTier))}`}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 明细列表（手机端卡片录入，PC 端纯键盘表格） */}
          <div className="surface-card overflow-hidden">
            {lines.length === 0 ? (
              <div className="py-12 sm:py-16 text-center px-4">
                <p className="text-sm font-medium text-slate-600">尚未添加货品明细</p>
                <p className="mt-1 text-xs text-slate-400">
                  在上方搜索框输入拼音首字母录入，或在下方 / 右侧「常用货品栏」直接点选添加
                </p>
              </div>
            ) : (
              <>
                {/* 移动端明细卡片列表 */}
                <div className="md:hidden divide-y divide-[#EEF0F4]">
                  {lines.map((line) => {
                    const qNum = Number(line.qty) || 0;
                    const pNum = Number(line.unitPrice) || 0;
                    const overStock = mode === 'OUT' && qNum > line.item.current_qty;
                    const diff = (Number(line.actualQty) || 0) - line.item.current_qty;

                    return (
                      <div
                        key={line.uid}
                        className={`p-3.5 space-y-2.5 ${overStock ? 'bg-rose-50/60' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#111318] truncate">
                              {line.item.name}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {line.item.spec || line.item.sku_code} · 余{' '}
                              <span className="font-mono tabular-nums text-slate-600">
                                {formatNumber(line.item.current_qty)} {line.item.unit}
                              </span>
                            </div>
                            {overStock && (
                              <div className="mt-0.5 text-[11px] font-medium text-rose-600">
                                库存不足（当前仅余 {formatNumber(line.item.current_qty)}）
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(line.uid)}
                            className="rounded-lg p-1.5 text-slate-400 active:bg-rose-50 active:text-rose-600 shrink-0"
                            aria-label="移除此行"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {mode === 'TRANSFER' ? (
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              目标库区
                            </label>
                            <select
                              value={line.targetLocationId}
                              onChange={(e) =>
                                updateLine(line.uid, { targetLocationId: e.target.value })
                              }
                              className="field-input w-full px-2.5 py-2 text-xs"
                            >
                              {locations.map((loc) => (
                                <option key={loc.id} value={loc.id}>
                                  {loc.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : mode === 'ADJUST' ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">
                                  实际盘点数 ({line.item.unit})
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={line.actualQty}
                                  onChange={(e) =>
                                    updateLine(line.uid, { actualQty: e.target.value })
                                  }
                                  className="field-input w-full px-2.5 py-2 text-right font-mono tabular-nums text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">
                                  成本单价 (¥)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={line.unitPrice}
                                  onChange={(e) =>
                                    updateLine(line.uid, { unitPrice: e.target.value })
                                  }
                                  className="field-input w-full px-2.5 py-2 text-right font-mono tabular-nums text-sm"
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-between rounded-lg bg-[#F6F7F9] ring-1 ring-inset ring-slate-900/5 px-2.5 py-1.5 text-xs">
                              <span className="text-slate-500">盈亏差额</span>
                              <span
                                className={`font-mono tabular-nums font-semibold ${
                                  diff > 0
                                    ? 'text-emerald-700'
                                    : diff < 0
                                    ? 'text-rose-600'
                                    : 'text-slate-500'
                                }`}
                              >
                                {diff > 0 ? `+${formatNumber(diff)}` : formatNumber(diff)}{' '}
                                {line.item.unit}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">
                                  {mode === 'IN' ? '入库数量' : '出库数量'} ({line.item.unit})
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={line.qty}
                                  onChange={(e) => updateLine(line.uid, { qty: e.target.value })}
                                  className={`field-input w-full px-2.5 py-2 text-right font-mono tabular-nums text-sm ${
                                    overStock ? '!border-rose-400 text-rose-700' : ''
                                  }`}
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">
                                  成交单价 (¥)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={line.unitPrice}
                                  onChange={(e) =>
                                    updateLine(line.uid, { unitPrice: e.target.value })
                                  }
                                  className="field-input w-full px-2.5 py-2 text-right font-mono tabular-nums text-sm"
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-between pt-1 text-xs">
                              <span className="text-slate-400">行小计</span>
                              <span className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                                {formatMoney(qNum * pNum)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 桌面端键盘明细表 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="surface-header text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left font-medium">商品</th>
                        <th className="px-2.5 py-3 text-right font-medium">当前库存</th>
                        {mode === 'TRANSFER' ? (
                          <th className="px-2.5 py-3 text-left font-medium">目标库区</th>
                        ) : mode === 'ADJUST' ? (
                          <>
                            <th className="px-2.5 py-3 text-right font-medium w-28">实际盘点数</th>
                            <th className="px-2.5 py-3 text-right font-medium w-28">成本单价</th>
                            <th className="px-2.5 py-3 text-right font-medium w-24">盈亏差额</th>
                          </>
                        ) : (
                          <>
                            <th className="px-2.5 py-3 text-right font-medium w-28">
                              {mode === 'IN' ? '入库数量' : '出库数量'}
                            </th>
                            <th className="px-2.5 py-3 text-right font-medium w-28">成交单价</th>
                            <th className="px-2.5 py-3 text-right font-medium w-24">小计</th>
                          </>
                        )}
                        <th className="px-2.5 py-3 text-center font-medium w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F4]">
                      {lines.map((line) => {
                        const qNum = Number(line.qty) || 0;
                        const pNum = Number(line.unitPrice) || 0;
                        const overStock = mode === 'OUT' && qNum > line.item.current_qty;
                        const diff = (Number(line.actualQty) || 0) - line.item.current_qty;

                        return (
                          <tr
                            key={line.uid}
                            className={`transition-colors ${
                              overStock ? 'bg-rose-50/60' : 'hover:bg-[#F8F9FB]'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#111318]">{line.item.name}</div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {line.item.spec || line.item.sku_code}
                                {overStock && (
                                  <span className="ml-1.5 font-medium text-rose-600">
                                    库存不足（余 {formatNumber(line.item.current_qty)}）
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {formatNumber(line.item.current_qty)} {line.item.unit}
                            </td>

                            {mode === 'TRANSFER' ? (
                              <td className="px-2.5 py-3">
                                <select
                                  value={line.targetLocationId}
                                  onChange={(e) =>
                                    updateLine(line.uid, { targetLocationId: e.target.value })
                                  }
                                  className="field-input px-2.5 py-1 text-xs"
                                >
                                  {locations.map((loc) => (
                                    <option key={loc.id} value={loc.id}>
                                      {loc.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            ) : mode === 'ADJUST' ? (
                              <>
                                <td className="px-2.5 py-3">
                                  <input
                                    ref={(el) => {
                                      qtyRefs.current[line.uid] = el;
                                    }}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={line.actualQty}
                                    onChange={(e) =>
                                      updateLine(line.uid, { actualQty: e.target.value })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const pEl = priceRefs.current[line.uid];
                                        if (pEl) {
                                          pEl.focus();
                                          pEl.select();
                                        } else {
                                          focusSearchBox();
                                        }
                                      }
                                    }}
                                    className="field-input w-full px-2 py-1 text-right font-mono tabular-nums text-xs"
                                  />
                                </td>
                                <td className="px-2.5 py-3">
                                  <input
                                    ref={(el) => {
                                      priceRefs.current[line.uid] = el;
                                    }}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={line.unitPrice}
                                    onChange={(e) =>
                                      updateLine(line.uid, { unitPrice: e.target.value })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        focusSearchBox();
                                      }
                                    }}
                                    className="field-input w-full px-2 py-1 text-right font-mono tabular-nums text-xs"
                                  />
                                </td>
                                <td
                                  className={`px-2.5 py-3 text-right font-mono tabular-nums font-semibold ${
                                    diff > 0
                                      ? 'text-emerald-700'
                                      : diff < 0
                                      ? 'text-rose-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {diff > 0 ? `+${formatNumber(diff)}` : formatNumber(diff)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-2.5 py-3">
                                  <div className="flex items-center justify-end gap-1">
                                    <input
                                      ref={(el) => {
                                        qtyRefs.current[line.uid] = el;
                                      }}
                                      type="number"
                                      step="0.01"
                                      min="0.01"
                                      value={line.qty}
                                      onChange={(e) =>
                                        updateLine(line.uid, { qty: e.target.value })
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          const priceEl = priceRefs.current[line.uid];
                                          if (priceEl) {
                                            priceEl.focus();
                                            priceEl.select();
                                          } else {
                                            focusSearchBox();
                                          }
                                        }
                                      }}
                                      className={`field-input w-20 px-2 py-1 text-right font-mono tabular-nums text-xs ${
                                        overStock ? '!border-rose-400 text-rose-700' : ''
                                      }`}
                                    />
                                    <span className="text-slate-400">{line.item.unit}</span>
                                  </div>
                                </td>
                                <td className="px-2.5 py-3">
                                  <input
                                    ref={(el) => {
                                      priceRefs.current[line.uid] = el;
                                    }}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={line.unitPrice}
                                    onChange={(e) =>
                                      updateLine(line.uid, { unitPrice: e.target.value })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        focusSearchBox();
                                      }
                                    }}
                                    className="field-input w-24 px-2 py-1 text-right font-mono tabular-nums text-xs"
                                  />
                                </td>
                                <td className="px-2.5 py-3 text-right font-mono tabular-nums font-semibold text-[#111318] whitespace-nowrap">
                                  {formatMoney(qNum * pNum)}
                                </td>
                              </>
                            )}

                            <td className="px-2.5 py-3 text-center">
                              <button
                                type="button"
                                onClick={() => removeLine(line.uid)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                                title="移除此行"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {/* 底部结算栏 */}
            <div className="border-t border-[#ECEEF2] bg-[#FAFBFC] p-4 sm:p-5 space-y-3.5">
              {(mode === 'IN' || mode === 'OUT') && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-12 items-end">
                  <div className="col-span-2 sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1.5">
                      结算方式
                    </label>
                    <div className="segmented-track inline-flex w-full text-xs">
                      {(
                        [
                          { key: 'PAID', label: '全额结清' },
                          { key: 'PARTIAL', label: '部分收付' },
                          { key: 'UNPAID', label: '挂账未结' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            setPaymentMode(opt.key);
                            if (opt.key === 'PARTIAL' && !paidAmountInput) {
                              setPaidAmountInput('0');
                            }
                          }}
                          className={`flex-1 rounded-[7px] py-1.5 sm:py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                            paymentMode === opt.key
                              ? 'segmented-btn-active'
                              : 'segmented-btn-idle'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1.5">
                      整单总额（可抹零）
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={customTotal}
                      onChange={(e) => setCustomTotal(e.target.value)}
                      placeholder={linesTotal.toFixed(2)}
                      className="field-input w-full px-2.5 py-2 sm:py-1.5 text-right font-mono tabular-nums text-xs"
                    />
                  </div>

                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1.5">
                      本次{mode === 'OUT' ? '实收' : '实付'}金额
                    </label>
                    {paymentMode === 'PARTIAL' ? (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={effectiveTotal}
                        value={paidAmountInput}
                        onChange={(e) => setPaidAmountInput(e.target.value)}
                        className="field-input w-full px-2.5 py-2 sm:py-1.5 text-right font-mono tabular-nums text-xs"
                      />
                    ) : (
                      <div className="rounded-lg bg-[#EEF0F4]/70 px-2.5 py-2 sm:py-1.5 text-right font-mono tabular-nums text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-900/5">
                        {formatMoney(effectivePaid)}
                      </div>
                    )}
                  </div>

                  <div className="col-span-2 sm:col-span-2 flex items-center justify-between sm:block sm:text-right pt-0.5 sm:pt-0">
                    <div className="text-[11px] font-medium text-slate-500">尚欠余额</div>
                    <div
                      className={`sm:mt-1 font-mono tabular-nums text-sm font-semibold ${
                        remainingBalance > 0 ? 'text-rose-600' : 'text-slate-400'
                      }`}
                    >
                      {formatMoney(remainingBalance)}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between pt-3 border-t border-[#ECEEF2]">
                <div className="flex items-center justify-between sm:justify-start gap-4 text-xs text-slate-500">
                  <span>
                    共{' '}
                    <span className="font-mono font-semibold text-[#111318]">{lines.length}</span>{' '}
                    行明细
                  </span>
                  {(mode === 'IN' || mode === 'OUT') && (
                    <span>
                      合计：
                      <span className="font-mono text-lg font-semibold tracking-[-0.02em] text-[#111318]">
                        {formatMoney(effectiveTotal)}
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 w-full sm:w-auto">
                  {lines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLines([])}
                      className="btn-secondary rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 whitespace-nowrap cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitting || lines.length === 0}
                    onClick={handleSubmitOrder}
                    className="btn-primary flex-1 sm:flex-none rounded-lg px-5 py-2.5 sm:py-2 text-xs font-medium disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {submitting
                      ? '写入事务中...'
                      : mode === 'OUT'
                      ? '确认出库开单'
                      : mode === 'IN'
                      ? '确认入库并更新成本'
                      : mode === 'ADJUST'
                      ? '确认提交盘点单'
                      : '确认执行移库'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 右侧可折叠高频/分类快捷点选面板 */}
        {showSidePanel && (
          <aside className="surface-card md:col-span-4 overflow-hidden">
            <div className="surface-header px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111318] whitespace-nowrap">
                常用货品栏
              </span>
              <span className="text-[11px] text-slate-400 truncate">分类 / 高频快捷点选</span>
            </div>

            {/* 分类过滤行 */}
            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#ECEEF2] bg-white px-3 py-2.5">
              <button
                type="button"
                onClick={() => setSideCategory('')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                  sideCategory === ''
                    ? 'bg-[#111318] text-white shadow-xs'
                    : 'bg-[#F1F3F6] text-slate-600 hover:bg-[#E7EAF0] hover:text-[#111318]'
                }`}
              >
                全部高频
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSideCategory(cat)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                    sideCategory === cat
                      ? 'bg-[#111318] text-white shadow-xs'
                      : 'bg-[#F1F3F6] text-slate-600 hover:bg-[#E7EAF0] hover:text-[#111318]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="max-h-[420px] md:max-h-[540px] overflow-y-auto p-3 grid grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-2.5 bg-[#FAFBFC]/50">
              {frequentItems.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs text-slate-400">
                  暂无商品，请先在库存台账新建
                </div>
              ) : (
                frequentItems.map((it) => {
                  const disabled = mode === 'OUT' && it.current_qty <= 0;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => addItemToOrder(it, false)}
                      className={`group flex flex-col justify-between rounded-lg border p-2.5 text-left transition-all ${
                        disabled
                          ? 'border-slate-100 bg-slate-50/70 opacity-50 cursor-not-allowed'
                          : 'border-[#E6E8EC] bg-white hover:border-[#111318]/35 hover:shadow-[0_2px_8px_rgba(15,23,42,0.06)] active:scale-[0.985] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-xs font-medium text-[#111318] line-clamp-1">
                          {it.name}
                        </span>
                        <Plus className="h-3.5 w-3.5 text-slate-300 group-hover:text-[#111318] transition-colors shrink-0" />
                      </div>
                      {it.spec && (
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">{it.spec}</div>
                      )}
                      <div className="mt-2.5 flex items-center justify-between font-mono tabular-nums text-[11px]">
                        <span className={it.current_qty <= 0 ? 'text-rose-500' : 'text-slate-500'}>
                          余 {formatNumber(it.current_qty)} {it.unit}
                        </span>
                        <span className="font-semibold text-[#111318]">
                          {formatMoney(
                            mode === 'IN'
                              ? it.cost_price
                              : getDefaultPrice(it, 'OUT', priceTier)
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
