import {
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  History,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  User,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { appToast } from '../components/AppToast';
import { CreateItemModal } from '../components/CreateItemModal';
import type {
  Item,
  Location,
  OrderType,
  Partner,
  PartnerLastPrice,
  StockOrderDetail,
} from '../types';
import {
  formatMoney,
  formatNumber,
  hasSubUnitConversion,
  isPriceKindBySubUnit,
} from '../utils/format';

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
  priceBySubUnit: boolean;
  targetLocationId: string;
  batchNo: string;
}

interface SavedDraftPayload {
  mode: OrderType;
  priceTier: 'sale' | 'wholesale';
  lines: DraftLine[];
  selectedPartner: Partner | null;
  partnerQuery: string;
  orderNote: string;
  paymentMode: 'PAID' | 'PARTIAL' | 'UNPAID';
  customTotal: string;
  paidAmountInput: string;
}

interface ParkedOrderRecord extends SavedDraftPayload {
  id: string;
  parkedAt: string;
  totalEstimate: number;
}

const DRAFT_STORAGE_KEY = 'simplestock_quick_order_draft_v1';
const PARKED_STORAGE_KEY = 'simplestock_parked_orders_v1';
const MAX_PARKED_ORDERS = 5;

function readSavedDraft(): SavedDraftPayload | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDraftPayload>;
    if (!parsed || !Array.isArray(parsed.lines) || parsed.lines.length === 0) return null;
    return {
      mode: parsed.mode || 'OUT',
      priceTier: parsed.priceTier === 'wholesale' ? 'wholesale' : 'sale',
      lines: parsed.lines,
      selectedPartner: parsed.selectedPartner ?? null,
      partnerQuery: parsed.partnerQuery || '',
      orderNote: parsed.orderNote || '',
      paymentMode:
        parsed.paymentMode === 'PARTIAL' || parsed.paymentMode === 'UNPAID'
          ? parsed.paymentMode
          : 'PAID',
      customTotal: parsed.customTotal || '',
      paidAmountInput: parsed.paidAmountInput || '',
    };
  } catch {
    return null;
  }
}

function readParkedOrders(): ParkedOrderRecord[] {
  try {
    const raw = localStorage.getItem(PARKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ParkedOrderRecord[]).slice(0, MAX_PARKED_ORDERS) : [];
  } catch {
    return [];
  }
}

export const QuickOrderPage: React.FC<QuickOrderPageProps> = ({
  initialMode = 'OUT',
  preloadItem,
  onClearPreload,
  onOpenPrintModal,
}) => {
  const initialDraft = useMemo(() => {
    const d = readSavedDraft();
    if (!d) return null;
    if (preloadItem && d.mode !== initialMode) return null;
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<OrderType>(initialDraft?.mode ?? initialMode);
  const [priceTier, setPriceTier] = useState<'sale' | 'wholesale'>(
    initialDraft?.priceTier ?? 'sale'
  );
  const [lines, setLines] = useState<DraftLine[]>(initialDraft?.lines ?? []);

  // 挂单箱与老客户历史价记忆
  const [parkedOrders, setParkedOrders] = useState<ParkedOrderRecord[]>(() => readParkedOrders());
  const [parkedPanelOpen, setParkedPanelOpen] = useState(false);
  const [partnerPriceMap, setPartnerPriceMap] = useState<Map<number, PartnerLastPrice>>(
    () => new Map()
  );

  // 渐进展开：客户/备注与收款/抹零默认收起，保持极简操作感
  const [showPartnerNote, setShowPartnerNote] = useState(
    Boolean(initialDraft?.selectedPartner || initialDraft?.orderNote)
  );
  const [showPaymentOptions, setShowPaymentOptions] = useState(
    Boolean(
      initialDraft &&
        (initialDraft.paymentMode !== 'PAID' || initialDraft.customTotal.trim() !== '')
    )
  );

  // 往来单位
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerQuery, setPartnerQuery] = useState(initialDraft?.partnerQuery ?? '');
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(
    initialDraft?.selectedPartner ?? null
  );
  const [partnerDropdownOpen, setPartnerDropdownOpen] = useState(false);
  const [showNewPartner, setShowNewPartner] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerPhone, setNewPartnerPhone] = useState('');
  const [orderNote, setOrderNote] = useState(initialDraft?.orderNote ?? '');

  // 结算区
  const [paymentMode, setPaymentMode] = useState<'PAID' | 'PARTIAL' | 'UNPAID'>(
    initialDraft?.paymentMode ?? 'PAID'
  );
  const [customTotal, setCustomTotal] = useState<string>(initialDraft?.customTotal ?? '');
  const [paidAmountInput, setPaidAmountInput] = useState<string>(
    initialDraft?.paidAmountInput ?? ''
  );

  // 商品拼音搜索 + 键盘快捷键
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Item[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // 右侧常用货品点选栏
  const [categories, setCategories] = useState<string[]>([]);
  const [sideCategory, setSideCategory] = useState('');
  const [frequentItems, setFrequentItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);

  // 盘点/开单过程中快捷新建货品弹窗
  const [createItemOpen, setCreateItemOpen] = useState(false);
  const [createItemPrefill, setCreateItemPrefill] = useState('');

  // 移动端原生购物车底部抽屉（< lg 屏幕下避免重复结账按钮与挤压常用货品）
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // 提交状态与结果轻提示
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastCreatedOrder, setLastCreatedOrder] = useState<StockOrderDetail | null>(null);

  const prevInitialModeRef = useRef<OrderType>(initialMode);

  // 自动暂存当前开单草稿至 localStorage（切换页面不丢失）
  useEffect(() => {
    try {
      if (lines.length === 0) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        const payload: SavedDraftPayload = {
          mode,
          priceTier,
          lines,
          selectedPartner,
          partnerQuery,
          orderNote,
          paymentMode,
          customTotal,
          paidAmountInput,
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [
    mode,
    priceTier,
    lines,
    selectedPartner,
    partnerQuery,
    orderNote,
    paymentMode,
    customTotal,
    paidAmountInput,
  ]);

  // 同步挂单箱至 localStorage
  useEffect(() => {
    try {
      localStorage.setItem(PARKED_STORAGE_KEY, JSON.stringify(parkedOrders));
    } catch {
      // ignore
    }
  }, [parkedOrders]);

  // 选中往来单位时，自动拉取该客户/供应商的历史成交价
  useEffect(() => {
    if (!selectedPartner || (mode !== 'OUT' && mode !== 'IN')) {
      setPartnerPriceMap(new Map());
      return;
    }
    let cancelled = false;
    api
      .getPartnerLastPrices(selectedPartner.id, mode)
      .then((list) => {
        if (cancelled) return;
        const map = new Map<number, PartnerLastPrice>();
        for (const p of list) {
          map.set(p.item_id, p);
        }
        setPartnerPriceMap(map);
      })
      .catch(() => {
        if (!cancelled) setPartnerPriceMap(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPartner, mode]);

  const resetDraftState = useCallback((nextMode: OrderType) => {
    setMode(nextMode);
    setLines([]);
    setSelectedPartner(null);
    setPartnerQuery('');
    setPartnerPriceMap(new Map());
    setPartnerDropdownOpen(false);
    setShowPartnerNote(false);
    setShowNewPartner(false);
    setNewPartnerName('');
    setNewPartnerPhone('');
    setOrderNote('');
    setCustomTotal('');
    setPaidAmountInput('');
    setPaymentMode('PAID');
    setShowPaymentOptions(false);
    setMobileCartOpen(false);
    setSearchQuery('');
    setDropdownOpen(false);
    setError('');
  }, []);

  useEffect(() => {
    if (prevInitialModeRef.current !== initialMode) {
      prevInitialModeRef.current = initialMode;
      resetDraftState(initialMode);
    }
  }, [initialMode, resetDraftState]);

  // 单库区店铺自动隐藏移库，如果当前处于移库模式则回退到卖货
  useEffect(() => {
    if (locations.length === 1 && mode === 'TRANSFER') {
      resetDraftState('OUT');
    }
  }, [locations.length, mode, resetDraftState]);

  useEffect(() => {
    if (lines.length === 0) {
      setMobileCartOpen(false);
    }
  }, [lines.length]);

  useEffect(() => {
    if (!mobileCartOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileCartOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileCartOpen]);

  const loadReferenceData = useCallback(async () => {
    try {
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
    } catch {
      // ignore transient reference data load errors
    }
  }, [mode]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  const loadFrequent = useCallback(async () => {
    try {
      const list = await api.getFrequentItems(sideCategory || undefined, 40);
      setFrequentItems(list);
    } catch {
      // ignore transient frequent list load errors
    }
  }, [sideCategory]);

  useEffect(() => {
    void loadFrequent();
  }, [loadFrequent, mode]);

  // 实时拼音商品搜索（切换开单模式时同步刷新最新库存）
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
  }, [searchQuery, mode]);

  const getDefaultPricing = useCallback(
    (
      item: Item,
      targetMode: OrderType,
      tier: 'sale' | 'wholesale'
    ): { price: number; bySubUnit: boolean; unitLabel: string } => {
      if (targetMode === 'IN' || targetMode === 'ADJUST' || targetMode === 'TRANSFER') {
        const bySub = isPriceKindBySubUnit(item, 'cost');
        return {
          price: item.cost_price,
          bySubUnit: bySub,
          unitLabel: bySub ? item.sub_unit.trim() : item.unit,
        };
      }
      if (tier === 'wholesale' && item.wholesale_price > 0) {
        const bySub = isPriceKindBySubUnit(item, 'wholesale');
        return {
          price: item.wholesale_price,
          bySubUnit: bySub,
          unitLabel: bySub ? item.sub_unit.trim() : item.unit,
        };
      }
      const bySub = isPriceKindBySubUnit(item, 'sale');
      return {
        price: item.sale_price,
        bySubUnit: bySub,
        unitLabel: bySub ? item.sub_unit.trim() : item.unit,
      };
    },
    []
  );

  const resolveInitialLinePricing = useCallback(
    (item: Item, targetMode: OrderType, tier: 'sale' | 'wholesale') => {
      const base = getDefaultPricing(item, targetMode, tier);
      if (targetMode === 'OUT' || targetMode === 'IN') {
        const hist = partnerPriceMap.get(item.id);
        if (hist && hist.unit_price >= 0) {
          const histBySub =
            hasSubUnitConversion(item) &&
            hist.price_unit.trim() === item.sub_unit.trim() &&
            Math.abs((hist.price_ratio || 1) - item.unit_ratio) < 0.001;
          return {
            price: hist.unit_price,
            bySubUnit: histBySub,
            unitLabel: histBySub ? item.sub_unit.trim() : item.unit,
          };
        }
      }
      return base;
    },
    [getDefaultPricing, partnerPriceMap]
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
          locations.find((l) => l.id !== item.location_id)?.id || locations[0]?.id || '';
        const defaultPricing = resolveInitialLinePricing(item, mode, priceTier);

        const newLine: DraftLine = {
          uid,
          item,
          qty: '1',
          actualQty: String(item.current_qty),
          unitPrice: String(defaultPricing.price),
          priceBySubUnit: defaultPricing.bySubUnit,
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
    [mode, priceTier, locations, resolveInitialLinePricing]
  );

  // 处理从首页/货品库跳转预填商品
  useEffect(() => {
    if (preloadItem) {
      addItemToOrder(preloadItem, true);
      onClearPreload?.();
    }
  }, [preloadItem, addItemToOrder, onClearPreload]);

  const openCreateItemModal = (prefill = '') => {
    setCreateItemPrefill(prefill.trim());
    setDropdownOpen(false);
    setCreateItemOpen(true);
  };

  const handleItemCreatedInline = (created: Item, options?: { keepOpen?: boolean }) => {
    // 立即同步分类、常用货品与搜索列表
    if (created.category && !categories.includes(created.category)) {
      setCategories((prev) => [...prev, created.category]);
    }
    setSearchResults((prev) => [created, ...prev.filter((x) => x.id !== created.id)].slice(0, 12));
    void loadReferenceData();
    void loadFrequent();
    // 若在盘点模式下已直接录入当前实物库存，后端已完成期初盘点，不再重复加入待提交清单
    if (mode === 'ADJUST' && created.current_qty > 0) {
      return;
    }
    addItemToOrder(created, !options?.keepOpen);
  };

  const handleSwitchPriceTier = (tier: 'sale' | 'wholesale') => {
    if (tier === priceTier) return;
    setPriceTier(tier);
    if (mode === 'OUT') {
      setLines((prev) =>
        prev.map((l) => {
          const next = getDefaultPricing(l.item, 'OUT', tier);
          return {
            ...l,
            unitPrice: String(next.price),
            priceBySubUnit: next.bySubUnit,
          };
        })
      );
    }
  };

  const removeItemFromOrder = useCallback((itemId: number) => {
    setError('');
    setLines((prev) => prev.filter((l) => l.item.id !== itemId));
  }, []);

  const toggleCardItem = useCallback(
    (item: Item) => {
      setError('');
      setLines((prev) => {
        const exists = prev.some((l) => l.item.id === item.id);
        if (exists) {
          return prev.filter((l) => l.item.id !== item.id);
        }
        const uid = `${item.id}-${Date.now()}`;
        const defaultTargetLoc =
          locations.find((l) => l.id !== item.location_id)?.id || locations[0]?.id || '';
        const defaultPricing = resolveInitialLinePricing(item, mode, priceTier);
        const newLine: DraftLine = {
          uid,
          item,
          qty: '1',
          actualQty: String(item.current_qty),
          unitPrice: String(defaultPricing.price),
          priceBySubUnit: defaultPricing.bySubUnit,
          targetLocationId: String(defaultTargetLoc),
          batchNo: '',
        };
        return [...prev, newLine];
      });
    },
    [mode, priceTier, locations, resolveInitialLinePricing]
  );

  const handleSwitchMode = (nextMode: OrderType) => {
    if (nextMode === mode) return;
    resetDraftState(nextMode);
    setTimeout(() => searchInputRef.current?.focus(), 20);
  };

  // 已选货品映射（用于在常用货品卡片与搜索列表实时显示选中状态与数量）
  const selectedLineMap = useMemo(() => {
    const map = new Map<number, DraftLine>();
    for (const l of lines) {
      map.set(l.item.id, l);
    }
    return map;
  }, [lines]);

  // 金额计算（按辅助单位计价时自动乘以固定换算比例）
  const linesTotal = useMemo(() => {
    if (mode !== 'IN' && mode !== 'OUT') return 0;
    const sum = lines.reduce((acc, l) => {
      const q = Number(l.qty) || 0;
      const p = Number(l.unitPrice) || 0;
      const ratio = l.priceBySubUnit && hasSubUnitConversion(l.item) ? l.item.unit_ratio : 1;
      return acc + q * ratio * p;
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

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightIdx((prev) => (searchResults.length ? (prev + 1) % searchResults.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightIdx((prev) =>
        searchResults.length ? (prev - 1 + searchResults.length) % searchResults.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = searchResults[highlightIdx];
      if (target && !(mode === 'OUT' && target.current_qty <= 0)) {
        addItemToOrder(target, true);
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

  const toggleLinePriceUnit = (uid: string, nextBySub: boolean) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.uid !== uid || !hasSubUnitConversion(l.item) || l.priceBySubUnit === nextBySub) {
          return l;
        }
        const curPrice = Number(l.unitPrice);
        const nextPrice =
          !Number.isNaN(curPrice) && curPrice > 0
            ? String(
                Math.round(
                  (nextBySub ? curPrice / l.item.unit_ratio : curPrice * l.item.unit_ratio) * 100
                ) / 100
              )
            : l.unitPrice;
        return { ...l, priceBySubUnit: nextBySub, unitPrice: nextPrice };
      })
    );
  };

  const stepQty = (uid: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.uid !== uid) return l;
          const next = Math.round(((Number(l.qty) || 0) + delta) * 100) / 100;
          if (next <= 0) return null;
          return { ...l, qty: String(next) };
        })
        .filter((x): x is DraftLine => x !== null)
    );
  };

  const removeLine = (uid: string) => {
    setLines((prev) => prev.filter((l) => l.uid !== uid));
  };

  const applyAllPartnerPrices = () => {
    if (partnerPriceMap.size === 0) return;
    let applied = 0;
    setLines((prev) =>
      prev.map((l) => {
        const hist = partnerPriceMap.get(l.item.id);
        if (!hist) return l;
        applied++;
        const histBySub =
          hasSubUnitConversion(l.item) &&
          hist.price_unit.trim() === l.item.sub_unit.trim() &&
          Math.abs((hist.price_ratio || 1) - l.item.unit_ratio) < 0.001;
        return {
          ...l,
          unitPrice: String(hist.unit_price),
          priceBySubUnit: histBySub,
        };
      })
    );
    if (applied > 0) {
      appToast.success(`已为 ${applied} 项货品套用「${selectedPartner?.name}」的历史成交价`);
    }
  };

  const handleParkCurrentOrder = () => {
    if (lines.length === 0) return;
    if (parkedOrders.length >= MAX_PARKED_ORDERS) {
      appToast.error(`挂单箱最多暂存 ${MAX_PARKED_ORDERS} 笔，请先处理或删除旧挂单`);
      return;
    }
    const record: ParkedOrderRecord = {
      id: `park-${Date.now()}`,
      parkedAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      totalEstimate: effectiveTotal,
      mode,
      priceTier,
      lines,
      selectedPartner,
      partnerQuery,
      orderNote,
      paymentMode,
      customTotal,
      paidAmountInput,
    };
    setParkedOrders((prev) => [record, ...prev].slice(0, MAX_PARKED_ORDERS));
    resetDraftState(mode);
    appToast.info('当前单据已挂起，可随时在顶部「挂单」取回');
  };

  const handleRestoreParkedOrder = (record: ParkedOrderRecord) => {
    setMode(record.mode);
    setPriceTier(record.priceTier);
    setLines(record.lines);
    setSelectedPartner(record.selectedPartner);
    setPartnerQuery(record.partnerQuery);
    setOrderNote(record.orderNote);
    setPaymentMode(record.paymentMode);
    setCustomTotal(record.customTotal);
    setPaidAmountInput(record.paidAmountInput);
    setShowPartnerNote(Boolean(record.selectedPartner || record.orderNote));
    setShowPaymentOptions(
      record.paymentMode !== 'PAID' || record.customTotal.trim() !== ''
    );
    setParkedOrders((prev) => prev.filter((p) => p.id !== record.id));
    setParkedPanelOpen(false);
    appToast.success('已取回挂单，可继续编辑并提交');
  };

  const handleDeleteParkedOrder = (id: string) => {
    setParkedOrders((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSubmitOrder = async () => {
    if (lines.length === 0) {
      setError('请先选至少一件货品');
      return;
    }

    if (mode === 'OUT') {
      for (const l of lines) {
        const q = Number(l.qty) || 0;
        if (q <= 0) {
          setError(`请填写「${l.item.name}」的数量`);
          return;
        }
        if (q > l.item.current_qty) {
          setError(
            `「${l.item.name}」库存不够：目前剩 ${formatNumber(l.item.current_qty)} ${l.item.unit}，填写了 ${formatNumber(q)} ${l.item.unit}`
          );
          return;
        }
      }
    }

    setSubmitting(true);
    setError('');
    try {
      const payloadLines = lines.map((l) => {
        const lineBySub = l.priceBySubUnit && hasSubUnitConversion(l.item) ? 1 : 0;
        if (mode === 'ADJUST') {
          const parsedCost = l.unitPrice.trim() !== '' ? Number(l.unitPrice) : undefined;
          return {
            item_id: l.item.id,
            actual_qty: Number(l.actualQty) || 0,
            unit_price:
              parsedCost !== undefined && !Number.isNaN(parsedCost) && parsedCost >= 0
                ? parsedCost
                : undefined,
            price_by_sub_unit: lineBySub,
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
          price_by_sub_unit: lineBySub,
          batch_no: l.batchNo.trim(),
        };
      });

      let created: StockOrderDetail;
      try {
        created = await api.createOrder({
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
      } catch (err) {
        const msg = err instanceof Error ? err.message : '保存单据失败';
        setError(msg);
        appToast.error(msg);
        return;
      }

      // 单据已成功落库，弹出原生悬浮轻提示（附带一键打印）并独立刷新货品列表
      setLastCreatedOrder(created);
      const toastLabel =
        mode === 'OUT'
          ? `已出库 · ${formatMoney(created.total_amount)}`
          : mode === 'IN'
          ? `已入库 · ${formatMoney(created.total_amount)}`
          : mode === 'ADJUST'
          ? `盘点已保存（${created.movements.length} 项）`
          : `移库已完成（${created.movements.length} 项）`;
      appToast.success(toastLabel, {
        label: '打印小票',
        onClick: () => onOpenPrintModal(created),
      });

      setLines([]);
      setMobileCartOpen(false);
      setCustomTotal('');
      setPaidAmountInput('');
      setOrderNote('');
      setPaymentMode('PAID');
      setShowPaymentOptions(false);
      setTimeout(() => focusSearchBox(), 40);

      void loadFrequent();
      try {
        const refreshed = await api.getItems({ q: '' });
        setSearchResults(refreshed.slice(0, 12));
      } catch {
        // ignore post-save search refresh error
      }
    } finally {
      setSubmitting(false);
    }
  };

  const partnerSummaryLabel = selectedPartner
    ? selectedPartner.name
    : partnerQuery.trim()
    ? partnerQuery.trim()
    : mode === 'OUT'
    ? '散客'
    : mode === 'IN'
    ? '未填供应商'
    : '添加备注';

  const paymentSummaryLabel =
    paymentMode === 'PAID'
      ? customTotal.trim() !== ''
        ? '已结清 · 已抹零'
        : mode === 'OUT'
        ? '已全额收款'
        : '已全额付款'
      : paymentMode === 'UNPAID'
      ? mode === 'OUT'
        ? '记挂账（待收）'
        : '记赊账（待付）'
      : `部分结清 ${formatMoney(effectivePaid)}`;

  const showTransferTab = locations.length > 1;
  const modeTabs = showTransferTab
    ? ([
        { key: 'OUT', shortLabel: '卖货', label: '卖货出库', icon: ArrowUpRight },
        { key: 'IN', shortLabel: '进货', label: '进货入库', icon: ArrowDownLeft },
        { key: 'ADJUST', shortLabel: '盘点', label: '库存盘点', icon: SlidersHorizontal },
        { key: 'TRANSFER', shortLabel: '移库', label: '调拨移库', icon: ArrowLeftRight },
      ] as const)
    : ([
        { key: 'OUT', shortLabel: '卖货', label: '卖货出库', icon: ArrowUpRight },
        { key: 'IN', shortLabel: '进货', label: '进货入库', icon: ArrowDownLeft },
        { key: 'ADJUST', shortLabel: '盘点', label: '库存盘点', icon: SlidersHorizontal },
      ] as const);

  const cartTitle =
    mode === 'OUT'
      ? '待卖清单'
      : mode === 'IN'
      ? '本次进货清单'
      : mode === 'ADJUST'
      ? '盘点数量核对'
      : '移库清单';

  const renderCartLines = () => (
    <div className="divide-y divide-[#F1F2F6]">
      {lines.map((line) => {
        const qtyNum = Number(line.qty) || 0;
        const priceNum = Number(line.unitPrice) || 0;
        const hasSub = hasSubUnitConversion(line.item);
        const bySub = line.priceBySubUnit && hasSub;
        const ratio = bySub ? line.item.unit_ratio : 1;
        const pUnit = bySub ? line.item.sub_unit.trim() : line.item.unit;
        const subTotal = Math.round(qtyNum * ratio * priceNum * 100) / 100;
        const adjustDiff = (Number(line.actualQty) || 0) - line.item.current_qty;
        const overStock = mode === 'OUT' && qtyNum > line.item.current_qty;

        return (
          <div key={line.uid} className="px-4 py-3.5 sm:px-5 space-y-2.5">
            {/* 第一行：货品名与库存信息（左）+ 小计/盘点差额与删除（右），确保所有行严格对齐 */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-sm font-semibold text-[#1F2329] truncate">
                    {line.item.name}
                  </span>
                  {overStock && (
                    <span className="shrink-0 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-600">
                      库存不足
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                  {line.item.spec && (
                    <>
                      <span className="font-sans text-slate-500">{line.item.spec}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>
                    现有 {formatNumber(line.item.current_qty)} {line.item.unit}
                  </span>
                  {hasSub && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        1{line.item.unit}={formatNumber(line.item.unit_ratio)}
                        {line.item.sub_unit}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(mode === 'IN' || mode === 'OUT') && (
                  <div className="text-right font-mono tabular-nums text-[15px] font-semibold text-[#1F2329] whitespace-nowrap">
                    {formatMoney(subTotal)}
                  </div>
                )}
                {mode === 'ADJUST' && (
                  <span
                    className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
                      adjustDiff > 0
                        ? 'text-emerald-700'
                        : adjustDiff < 0
                        ? 'text-rose-600'
                        : 'text-slate-400'
                    }`}
                  >
                    {adjustDiff > 0
                      ? `盘盈 +${formatNumber(adjustDiff)}`
                      : adjustDiff < 0
                      ? `盘亏 ${formatNumber(adjustDiff)}`
                      : '数量一致'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeLine(line.uid)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                  title="移除这项"
                  aria-label="移除货品"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 第二行（卖货 / 进货）：左数量步进器 + 右单价与单位切换，窄屏单行不换行不错位 */}
            {(mode === 'IN' || mode === 'OUT') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="inline-flex h-9 items-center rounded-xl bg-[#F4F5F8] p-0.5">
                      <button
                        type="button"
                        onClick={() => stepQty(line.uid, -1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-[#1F2329] transition-colors cursor-pointer"
                        aria-label="减少数量"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        ref={(el) => {
                          qtyRefs.current[line.uid] = el;
                        }}
                        type="number"
                        step="any"
                        min="0"
                        value={line.qty}
                        onChange={(e) => updateLine(line.uid, { qty: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const priceEl = priceRefs.current[line.uid];
                            priceEl?.focus();
                            priceEl?.select();
                          }
                        }}
                        className={`w-12 bg-transparent text-center font-mono tabular-nums text-sm font-semibold focus:outline-none ${
                          overStock ? 'text-rose-600' : 'text-[#1F2329]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => stepQty(line.uid, 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-[#1F2329] transition-colors cursor-pointer"
                        aria-label="增加数量"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {line.item.unit}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      {mode === 'IN' ? '进价' : '单价'}
                    </span>
                    <div className="inline-flex items-center">
                      <input
                        ref={(el) => {
                          priceRefs.current[line.uid] = el;
                        }}
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unitPrice}
                        onChange={(e) => updateLine(line.uid, { unitPrice: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            focusSearchBox();
                          }
                        }}
                        className={`field-input relative focus:z-10 h-9 w-[74px] sm:w-[86px] px-2 text-right font-mono tabular-nums text-xs font-semibold text-[#1F2329] ${
                          hasSub ? 'rounded-r-none border-r-0' : ''
                        }`}
                      />
                      {hasSub ? (
                        <button
                          type="button"
                          onClick={() => toggleLinePriceUnit(line.uid, !bySub)}
                          title={`点击切换按${line.item.unit}或按${line.item.sub_unit}计价`}
                          className={`h-9 rounded-r-[10px] border px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            bySub
                              ? 'border-[#D9463B]/35 bg-[#FFF2F0] text-[#C8382E]'
                              : 'border-[#E6E8EE] bg-[#F5F6F8] text-slate-600 hover:bg-[#ECEEF2]'
                          }`}
                        >
                          /{pUnit}
                        </button>
                      ) : (
                        <span className="ml-1 text-[11px] text-slate-400 whitespace-nowrap">
                          /{pUnit}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {(() => {
                  const hist = partnerPriceMap.get(line.item.id);
                  if (!hist || !selectedPartner) return null;
                  const histBySub =
                    hasSubUnitConversion(line.item) &&
                    hist.price_unit.trim() === line.item.sub_unit.trim() &&
                    Math.abs((hist.price_ratio || 1) - line.item.unit_ratio) < 0.001;
                  const samePrice =
                    Math.abs((Number(line.unitPrice) || 0) - hist.unit_price) < 0.001 &&
                    line.priceBySubUnit === histBySub;
                  const histUnit = hist.price_unit || line.item.unit;
                  return (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <History className="h-3 w-3 text-[#D9463B]/75" />
                        <span>
                          {selectedPartner.name}上次成交：
                          <span className="font-mono tabular-nums font-medium text-slate-600">
                            {formatMoney(hist.unit_price)}/{histUnit}
                          </span>
                        </span>
                      </span>
                      {samePrice ? (
                        <button
                          type="button"
                          onClick={() => {
                            const dp = getDefaultPricing(line.item, mode, priceTier);
                            updateLine(line.uid, {
                              unitPrice: String(dp.price),
                              priceBySubUnit: dp.bySubUnit,
                            });
                          }}
                          className="text-slate-400 hover:text-slate-600 cursor-pointer whitespace-nowrap"
                        >
                          恢复标价
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            updateLine(line.uid, {
                              unitPrice: String(hist.unit_price),
                              priceBySubUnit: histBySub,
                            })
                          }
                          className="font-medium text-[#D9463B] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          套用历史价
                        </button>
                      )}
                    </div>
                  );
                })()}

                {bySub && qtyNum > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FAFBFD] px-2.5 py-1 text-[11px] font-mono tabular-nums text-slate-500">
                    <span className="truncate">
                      {formatNumber(qtyNum)}
                      {line.item.unit} × {formatNumber(ratio)}
                      {pUnit} ={' '}
                      <strong className="font-semibold text-[#C8382E]">
                        {formatNumber(qtyNum * ratio)} {pUnit}
                      </strong>
                    </span>
                    <span className="font-sans text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                      按{pUnit}计价
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* 第二行（盘点）：两列等高对齐（实盘数量 + 可选成本校准） */}
            {mode === 'ADJUST' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="block text-[11px] text-slate-400 mb-1 truncate">
                    实盘数量 ({line.item.unit})
                  </label>
                  <input
                    ref={(el) => {
                      qtyRefs.current[line.uid] = el;
                    }}
                    type="number"
                    step="any"
                    min="0"
                    value={line.actualQty}
                    onChange={(e) => updateLine(line.uid, { actualQty: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        focusSearchBox();
                      }
                    }}
                    className="field-input h-9 w-full px-3 text-right font-mono tabular-nums text-sm font-semibold"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[11px] text-slate-400 mb-1 truncate">
                    单位成本 (可选)
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unitPrice}
                      onChange={(e) => updateLine(line.uid, { unitPrice: e.target.value })}
                      placeholder="保持原价"
                      className={`field-input relative focus:z-10 h-9 w-full min-w-0 px-2.5 text-right font-mono tabular-nums text-xs ${
                        hasSub ? 'rounded-r-none border-r-0' : ''
                      }`}
                    />
                    {hasSub ? (
                      <button
                        type="button"
                        onClick={() => toggleLinePriceUnit(line.uid, !bySub)}
                        title={`点击切换按${line.item.unit}或按${line.item.sub_unit}校准成本`}
                        className={`h-9 rounded-r-[10px] border px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          bySub
                            ? 'border-[#D9463B]/35 bg-[#FFF2F0] text-[#C8382E]'
                            : 'border-[#E6E8EE] bg-[#F5F6F8] text-slate-600 hover:bg-[#ECEEF2]'
                        }`}
                      >
                        /{pUnit}
                      </button>
                    ) : (
                      <span className="ml-1.5 text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                        /{pUnit}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 第二行（移库）：目标库区 */}
            {mode === 'TRANSFER' && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">调入库区</span>
                <select
                  value={line.targetLocationId}
                  onChange={(e) => updateLine(line.uid, { targetLocationId: e.target.value })}
                  className="field-input h-9 flex-1 max-w-[220px] px-3 text-xs"
                >
                  <option value="">未分配库区</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderOrderOptions = () => (
    <div className="space-y-3">
      {/* 两个轻量按需展开开关 */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowPartnerNote((v) => !v)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            showPartnerNote || selectedPartner || orderNote.trim()
              ? 'bg-[#FFF2F0] text-[#C8382E] ring-1 ring-inset ring-[#D9463B]/20'
              : 'bg-white text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.06)] hover:text-[#1F2329]'
          }`}
        >
          <User className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[130px] truncate">{partnerSummaryLabel}</span>
          {orderNote.trim() && <span className="text-[11px] opacity-75">· 有备注</span>}
          {showPartnerNote ? (
            <ChevronUp className="h-3 w-3 shrink-0" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0" />
          )}
        </button>

        {(mode === 'IN' || mode === 'OUT') && (
          <button
            type="button"
            onClick={() => setShowPaymentOptions((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              showPaymentOptions || paymentMode !== 'PAID' || customTotal.trim() !== ''
                ? 'bg-[#FFF2F0] text-[#C8382E] ring-1 ring-inset ring-[#D9463B]/20'
                : 'bg-white text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.06)] hover:text-[#1F2329]'
            }`}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            <span>{paymentSummaryLabel}</span>
            {showPaymentOptions ? (
              <ChevronUp className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronDown className="h-3 w-3 shrink-0" />
            )}
          </button>
        )}
      </div>

      {/* 展开区 1：客户 / 供应商 + 备注 */}
      {showPartnerNote && (
        <div className="rounded-xl bg-white p-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.05)] space-y-3 animate-fade-in">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(mode === 'OUT' || mode === 'IN') && (
              <div className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-500">
                    {mode === 'OUT' ? '客户（留空即散客）' : '供应商'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewPartner((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D9463B] hover:underline cursor-pointer"
                  >
                    <UserPlus className="h-3 w-3" />
                    新建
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
                  placeholder={mode === 'OUT' ? '搜客户名字或拼音...' : '搜供应商名字或拼音...'}
                  className="field-input h-9 w-full px-3 text-xs"
                />
                {partnerDropdownOpen && filteredPartners.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-44 overflow-y-auto rounded-xl bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.06)] divide-y divide-[#F1F2F6]">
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
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#FAFBFD] cursor-pointer"
                      >
                        <span className="font-medium text-[#1F2329]">{p.name}</span>
                        <span className="text-slate-400 font-mono">{p.phone || ''}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className={mode === 'ADJUST' || mode === 'TRANSFER' ? 'sm:col-span-2' : ''}>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                {mode === 'ADJUST' ? '盘点说明' : '单据备注'}
              </label>
              <input
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder={
                  mode === 'ADJUST'
                    ? '例如：首次启用期初盘点 / 月末核对'
                    : '选填，如送货地址或特殊说明'
                }
                className="field-input h-9 w-full px-3 text-xs"
              />
            </div>
          </div>

          {showNewPartner && (
            <form
              onSubmit={handleQuickCreatePartner}
              className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F1F2F6]"
            >
              <input
                type="text"
                required
                value={newPartnerName}
                onChange={(e) => setNewPartnerName(e.target.value)}
                placeholder={mode === 'IN' ? '新供应商名称' : '新客户姓名'}
                className="field-input h-9 flex-1 min-w-[120px] px-2.5 text-xs"
              />
              <input
                type="text"
                value={newPartnerPhone}
                onChange={(e) => setNewPartnerPhone(e.target.value)}
                placeholder="手机号（选填）"
                className="field-input h-9 w-32 px-2.5 text-xs font-mono"
              />
              <button
                type="submit"
                className="btn-primary h-9 rounded-lg px-3.5 text-xs font-medium cursor-pointer"
              >
                保存
              </button>
            </form>
          )}
        </div>
      )}

      {/* 展开区 2：收款状态 / 抹零 */}
      {showPaymentOptions && (mode === 'IN' || mode === 'OUT') && (
        <div className="rounded-xl bg-white p-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.05)] grid grid-cols-2 sm:grid-cols-4 gap-3 animate-fade-in">
          <div className="col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">收付款方式</label>
            <div className="segmented-track grid grid-cols-3 text-xs">
              {(
                [
                  { key: 'PAID', label: '已结清' },
                  { key: 'PARTIAL', label: '部分结清' },
                  { key: 'UNPAID', label: mode === 'OUT' ? '先挂账' : '先赊账' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setPaymentMode(opt.key);
                    if (opt.key === 'PARTIAL' && !paidAmountInput) {
                      setPaidAmountInput(String(effectiveTotal));
                    }
                  }}
                  className={`rounded-[8px] py-1.5 font-medium whitespace-nowrap transition-all cursor-pointer ${
                    paymentMode === opt.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1 whitespace-nowrap">
              整单抹零
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={customTotal}
              onChange={(e) => setCustomTotal(e.target.value)}
              placeholder={linesTotal.toFixed(2)}
              className="field-input h-9 w-full px-2.5 text-right font-mono tabular-nums text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1 whitespace-nowrap">
              {paymentMode === 'PARTIAL'
                ? mode === 'OUT'
                  ? '本次实收'
                  : '本次实付'
                : '尚欠余额'}
            </label>
            {paymentMode === 'PARTIAL' ? (
              <input
                type="number"
                step="0.01"
                min="0"
                max={effectiveTotal}
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                className="field-input h-9 w-full px-2.5 text-right font-mono tabular-nums text-xs"
              />
            ) : (
              <div
                className={`flex h-9 items-center justify-end font-mono tabular-nums text-xs font-semibold ${
                  remainingBalance > 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              >
                {formatMoney(remainingBalance)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const submitButtonLabel = submitting
    ? '正在保存...'
    : mode === 'OUT'
    ? '确认卖货开单'
    : mode === 'IN'
    ? '确认进货入库'
    : mode === 'ADJUST'
    ? '确认提交盘点'
    : '确认调拨移库';

  const renderDesktopCheckout = () => (
    <div className="border-t border-[#F1F2F6] bg-[#FAFBFD]/90 p-4 sm:p-5 space-y-3.5 rounded-b-2xl">
      {renderOrderOptions()}

      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-baseline gap-3 min-w-0">
          <span className="text-xs text-slate-400 whitespace-nowrap">
            已选 <span className="font-mono font-semibold text-[#1F2329]">{lines.length}</span> 项
          </span>
          {(mode === 'IN' || mode === 'OUT') && (
            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-xs text-slate-500">合计</span>
              <span className="font-mono tabular-nums text-xl font-semibold tracking-[-0.02em] text-[#1F2329]">
                {formatMoney(effectiveTotal)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {lines.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleParkCurrentOrder}
                className="btn-secondary inline-flex h-10 items-center gap-1 rounded-xl px-3 text-xs font-medium text-slate-600 whitespace-nowrap cursor-pointer"
                title="暂存当前单据到挂单箱，方便先服务下一位顾客"
              >
                <Archive className="h-3.5 w-3.5 text-slate-400" />
                挂单
              </button>
              <button
                type="button"
                onClick={() => setLines([])}
                className="btn-secondary h-10 rounded-xl px-3.5 text-xs font-medium text-slate-500 whitespace-nowrap cursor-pointer"
              >
                清空
              </button>
            </>
          )}
          <button
            type="button"
            disabled={submitting || lines.length === 0}
            onClick={handleSubmitOrder}
            className="btn-primary h-10 rounded-xl px-6 text-xs font-semibold disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            {submitButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className={`space-y-4 ${lines.length > 0 ? 'pb-28 lg:pb-0' : ''}`}>
      {/* 顶部模式切换：单库区店铺自动隐藏移库，保持 3 个清爽选项 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className={`segmented-track grid ${
            showTransferTab ? 'grid-cols-4' : 'grid-cols-3'
          } w-full sm:w-auto sm:inline-flex text-xs`}
        >
          {modeTabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleSwitchMode(t.key)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] px-2.5 sm:px-4 py-1.5 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  mode === t.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    mode === t.key ? 'text-[#D9463B]' : 'text-slate-400'
                  }`}
                  strokeWidth={2}
                />
                <span className="sm:hidden">{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {parkedOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setParkedPanelOpen((v) => !v)}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#C8382E] bg-[#FFF2F0] whitespace-nowrap cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#D9463B]" />
              <span>挂单 ({parkedOrders.length})</span>
            </button>
          )}
          {lastCreatedOrder && (
            <button
              type="button"
              onClick={() => onOpenPrintModal(lastCreatedOrder)}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#1F2329] whitespace-nowrap cursor-pointer"
              title={`打印最近一笔单据 ${lastCreatedOrder.order_no}`}
            >
              <Printer className="h-3.5 w-3.5 text-[#D9463B]" />
              <span>打印刚开的单</span>
            </button>
          )}
          {mode === 'OUT' && (
            <div className="segmented-track inline-flex text-xs">
              <button
                type="button"
                onClick={() => handleSwitchPriceTier('sale')}
                className={`rounded-[9px] px-3 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  priceTier === 'sale' ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                零售价
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPriceTier('wholesale')}
                className={`rounded-[9px] px-3 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  priceTier === 'wholesale' ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                批发价
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 挂单箱列表展开卡 */}
      {parkedPanelOpen && parkedOrders.length > 0 && (
        <div className="surface-card p-3.5 space-y-2 animate-fade-in">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1F2329]">暂存挂单箱（最多 {MAX_PARKED_ORDERS} 笔）</span>
            <button
              type="button"
              onClick={() => setParkedPanelOpen(false)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              收起
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {parkedOrders.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#EEF0F4] bg-[#FAFBFD] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#1F2329] truncate">
                    {p.selectedPartner?.name || p.partnerQuery || '散客'} · {p.lines.length} 项
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    {p.parkedAt} · {formatMoney(p.totalEstimate)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRestoreParkedOrder(p)}
                    className="btn-primary rounded-lg px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    取回
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteParkedOrder(p.id)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    aria-label="删除挂单"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-50/90 ring-1 ring-inset ring-rose-600/15 px-4 py-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* 两栏轻快布局：左侧「搜货 + 已选清单 + 确认」，右侧「常用货品点选」 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* 左侧主操作区 */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          <div className="surface-card overflow-visible">
            {/* 顶部搜索输入 + 快捷新建货品/品类 */}
            <div className="p-4 sm:p-5 border-b border-[#F1F2F6] relative">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setDropdownOpen(false), 180)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setDropdownOpen(true);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="搜货品名或拼音首字母（如 dbhm），回车直接加入..."
                    className="field-input w-full pl-10 pr-4 py-2.5 text-sm placeholder:text-slate-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openCreateItemModal(searchQuery)}
                  className="btn-secondary inline-flex h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#1F2329] whitespace-nowrap shrink-0 cursor-pointer"
                  title="当前没有该货品？直接新建货品与品类"
                >
                  <Plus className="h-3.5 w-3.5 text-[#D9463B]" />
                  <span>{mode === 'ADJUST' ? '新增货品' : '新货品'}</span>
                </button>
              </div>

              {dropdownOpen && (
                <div className="absolute left-4 right-4 sm:left-5 sm:right-5 top-[calc(100%-8px)] z-30 max-h-72 overflow-y-auto rounded-2xl bg-white shadow-[0_16px_40px_-8px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.06)] divide-y divide-[#F1F2F6]">
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-5 text-center space-y-2.5">
                      <div className="text-xs text-slate-400">
                        {searchQuery.trim()
                          ? `库里还没有「${searchQuery.trim()}」`
                          : '货品库目前为空，可以直接边盘点边添加货品与品类'}
                      </div>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          openCreateItemModal(searchQuery);
                        }}
                        className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>
                          {searchQuery.trim()
                            ? `新建货品「${searchQuery.trim()}」并加入`
                            : '新建第一个货品与品类'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {searchResults.map((it, idx) => {
                        const active = idx === highlightIdx;
                        const pickedLine = selectedLineMap.get(it.id);
                        const outOfStock = mode === 'OUT' && it.current_qty <= 0;
                        return (
                          <button
                            key={it.id}
                            type="button"
                            disabled={outOfStock}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              if (!outOfStock) addItemToOrder(it, true);
                            }}
                            onMouseEnter={() => setHighlightIdx(idx)}
                            className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs transition-colors ${
                              outOfStock
                                ? 'opacity-45 cursor-not-allowed'
                                : active
                                ? 'bg-[#FFF2F0] text-[#C8382E] cursor-pointer'
                                : 'hover:bg-[#FAFBFD] cursor-pointer'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 font-medium text-[#1F2329]">
                                <span className="truncate">{it.name}</span>
                                {it.spec && (
                                  <span className="text-slate-400 font-normal truncate">
                                    {it.spec}
                                  </span>
                                )}
                                {pickedLine && (
                                  <span className="shrink-0 text-[11px] font-medium text-[#C8382E]">
                                    · 已选
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                                {it.location_name || '未分库区'} · {it.category}
                                {hasSubUnitConversion(it) && (
                                  <span className="ml-1 font-mono text-slate-500">
                                    · 1{it.unit}={formatNumber(it.unit_ratio)}
                                    {it.sub_unit}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <div
                                className={`font-semibold ${
                                  outOfStock ? 'text-rose-500' : 'text-[#1F2329]'
                                }`}
                              >
                                {outOfStock
                                  ? '无库存'
                                  : `余 ${formatNumber(it.current_qty)} ${it.unit}`}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {(() => {
                                  const dp = getDefaultPricing(
                                    it,
                                    mode === 'IN' ? 'IN' : 'OUT',
                                    priceTier
                                  );
                                  return `${mode === 'IN' ? '进价' : '售价'} ${formatMoney(dp.price)}/${dp.unitLabel}`;
                                })()}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          openCreateItemModal(searchQuery);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#D9463B] bg-[#FAFBFD] hover:bg-[#FFF2F0] transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>
                          {searchQuery.trim()
                            ? `没找到想要的？新建「${searchQuery.trim()}」`
                            : '添加新货品与品类'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 桌面端内联已选清单与结账栏（移动端收进原生底部购物车抽屉，让常用货品直接占据首屏） */}
            <div className="hidden lg:block">
              {lines.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-sm font-medium text-slate-600">
                    {mode === 'OUT'
                      ? '先选要卖的货品'
                      : mode === 'IN'
                      ? '先选本次进货的货品'
                      : mode === 'ADJUST'
                      ? frequentItems.length === 0
                        ? '初次盘点？直接边盘点边添加货品与品类'
                        : '先选要盘点的货品，或随时新增货品'
                      : '先选要移库的货品'}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {frequentItems.length === 0
                      ? '点击下方按钮添加第一种货品，支持直接录入实物库存并连续添加'
                      : '在上面搜名字或拼音，或者直接点旁边「常用货品」里的卡片'}
                  </p>
                  {(mode === 'ADJUST' || frequentItems.length === 0) && (
                    <button
                      type="button"
                      onClick={() => openCreateItemModal(searchQuery)}
                      className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>添加新货品 / 品类</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-[#F1F2F6] bg-[#FAFBFD]/70 px-5 py-2.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#1F2329]">{cartTitle}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {lines.length} 项
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      {selectedPartner &&
                        (mode === 'OUT' || mode === 'IN') &&
                        lines.some((l) => partnerPriceMap.has(l.item.id)) && (
                          <button
                            type="button"
                            onClick={applyAllPartnerPrices}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#D9463B] hover:underline cursor-pointer"
                          >
                            <History className="h-3 w-3" />
                            一键套用历史价
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setLines([])}
                        className="text-xs text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        清空清单
                      </button>
                    </div>
                  </div>
                  {renderCartLines()}
                </>
              )}

              {renderDesktopCheckout()}
            </div>
          </div>
        </div>

        {/* 右侧：常用货品一键点选栏（点选加入，再点取消） */}
        <aside className="surface-card lg:col-span-5 overflow-hidden">
          <div className="surface-header px-4 py-3.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1F2329]">常用货品</span>
            <span className="text-[11px] text-slate-400">点选加入 · 再点取消</span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#F1F2F6] bg-white px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setSideCategory('')}
              className={`rounded-lg px-3 py-1 text-[11px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                sideCategory === ''
                  ? 'bg-[#FFF2F0] text-[#C8382E] font-semibold'
                  : 'bg-[#F5F6F8] text-slate-500 hover:bg-[#ECEEF2] hover:text-[#1F2329]'
              }`}
            >
              全部
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSideCategory(cat)}
                className={`rounded-lg px-3 py-1 text-[11px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                  sideCategory === cat
                    ? 'bg-[#FFF2F0] text-[#C8382E] font-semibold'
                    : 'bg-[#F5F6F8] text-slate-500 hover:bg-[#ECEEF2] hover:text-[#1F2329]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="max-h-[460px] lg:max-h-[560px] overflow-y-auto p-3.5 grid grid-cols-2 gap-2.5 bg-[#FAFBFD]/60">
            {frequentItems.length === 0 ? (
              <div className="col-span-full py-12 text-center space-y-3">
                <div className="text-xs text-slate-400">
                  {sideCategory ? `「${sideCategory}」分类下还没有货品` : '还没有录入任何货品'}
                </div>
                <button
                  type="button"
                  onClick={() => openCreateItemModal('')}
                  className="btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-[#1F2329] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-[#D9463B]" />
                  <span>直接新建货品 / 品类</span>
                </button>
              </div>
            ) : (
              frequentItems.map((it) => {
                const disabled = mode === 'OUT' && it.current_qty <= 0;
                const pickedLine = selectedLineMap.get(it.id);
                const isSelected = pickedLine !== undefined;
                const pickedQtyNum = pickedLine ? Number(pickedLine.qty) || 0 : 0;
                const dp = getDefaultPricing(it, mode === 'IN' ? 'IN' : 'OUT', priceTier);

                return (
                  <div
                    key={it.id}
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    aria-disabled={disabled}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (!disabled) toggleCardItem(it);
                    }}
                    onKeyDown={(e) => {
                      if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        toggleCardItem(it);
                      }
                    }}
                    className={`group relative flex flex-col justify-between rounded-xl p-3 text-left transition-all select-none ${
                      disabled
                        ? 'bg-slate-50/70 opacity-45 cursor-not-allowed'
                        : isSelected
                        ? 'bg-[#FFF7F6] ring-1 ring-[#D9463B]/45 shadow-[0_2px_8px_-2px_rgba(217,70,59,0.14)] cursor-pointer'
                        : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_4px_12px_rgba(15,23,42,0.07)] active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        className={`text-xs leading-snug line-clamp-2 ${
                          isSelected ? 'font-semibold text-[#1F2329]' : 'font-medium text-[#1F2329]'
                        }`}
                      >
                        {it.name}
                      </span>
                      {isSelected ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItemFromOrder(it.id);
                          }}
                          title="取消选中"
                          aria-label={`取消选中 ${it.name}`}
                          className="flex h-6 w-6 -mr-0.5 -mt-0.5 items-center justify-center rounded-full bg-[#D9463B]/12 text-[#C8382E] hover:bg-[#D9463B] hover:text-white transition-colors shrink-0 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                        </button>
                      ) : (
                        <Plus className="h-3.5 w-3.5 text-slate-300 group-hover:text-[#D9463B] transition-colors shrink-0 mt-0.5" />
                      )}
                    </div>

                    <div className="mt-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-1 font-mono tabular-nums text-[11px]">
                        <span
                          className={`truncate ${
                            it.current_qty <= 0 ? 'text-rose-500' : 'text-slate-400'
                          }`}
                        >
                          余 {formatNumber(it.current_qty)}
                          {it.unit}
                        </span>
                        <span className="font-semibold text-[#1F2329] shrink-0">
                          {formatMoney(dp.price)}
                          {dp.bySubUnit && (
                            <span className="text-[10px] font-normal text-slate-400">
                              /{dp.unitLabel}
                            </span>
                          )}
                        </span>
                      </div>

                      {isSelected && (mode === 'IN' || mode === 'OUT') && pickedLine && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center justify-between rounded-lg bg-white p-0.5 ring-1 ring-[#D9463B]/20"
                        >
                          <button
                            type="button"
                            onClick={() => stepQty(pickedLine.uid, -1)}
                            aria-label="减少数量或取消选中"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#C8382E] hover:bg-[#FFF2F0] active:scale-95 transition-colors cursor-pointer shrink-0"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="flex-1 text-center font-mono tabular-nums text-xs font-semibold text-[#C8382E] px-1 truncate">
                            {formatNumber(pickedQtyNum)} {it.unit}
                          </span>
                          <button
                            type="button"
                            disabled={mode === 'OUT' && pickedQtyNum >= it.current_qty}
                            onClick={() => stepQty(pickedLine.uid, 1)}
                            aria-label="增加数量"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#C8382E] hover:bg-[#FFF2F0] active:scale-95 disabled:opacity-30 transition-colors cursor-pointer shrink-0"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      {isSelected && (mode === 'ADJUST' || mode === 'TRANSFER') && (
                        <div className="flex items-center justify-between rounded-lg bg-[#FFF2F0] px-2 py-1 text-[11px] font-medium text-[#C8382E]">
                          <span>已加入清单</span>
                          <span className="text-[10px] opacity-80">再点取消</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* 移动端唯一吸底购物车结账条（< lg 屏幕：点左侧展开完整购物车抽屉改数量/客户，点右侧直接提交或核对） */}
      {lines.length > 0 && (
        <div className="lg:hidden fixed left-0 right-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-20 border-t border-[#EFEFF4] bg-white/95 backdrop-blur-md px-4 py-2.5 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] animate-fade-in">
          <div className="flex items-center justify-between gap-3 max-w-2xl mx-auto">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left active:opacity-80 cursor-pointer"
            >
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF2F0] text-[#D9463B]">
                <ShoppingBag className="h-4.5 w-4.5" strokeWidth={2} />
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D9463B] px-1 font-mono text-[10px] font-semibold text-white">
                  {lines.length}
                </span>
              </div>
              <div className="min-w-0">
                {mode === 'IN' || mode === 'OUT' ? (
                  <>
                    <div className="font-mono tabular-nums text-base font-semibold text-[#1F2329] leading-tight">
                      {formatMoney(effectiveTotal)}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      点此打开{cartTitle}、改数量或单价
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-[#1F2329] leading-tight">
                      已选 {lines.length} 种货品
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {mode === 'ADJUST' ? '点此填写实盘数量并提交' : '点此选择调入库区并提交'}
                    </div>
                  </>
                )}
              </div>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (mode === 'ADJUST' || mode === 'TRANSFER') {
                  setMobileCartOpen(true);
                } else {
                  void handleSubmitOrder();
                }
              }}
              className="btn-primary h-10 rounded-xl px-5 text-xs font-semibold disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting
                ? '保存中...'
                : mode === 'OUT'
                ? '确认卖货'
                : mode === 'IN'
                ? '确认进货'
                : mode === 'ADJUST'
                ? '核对盘点'
                : '核对移库'}
            </button>
          </div>
        </div>
      )}

      {/* 移动端原生底部购物车与结算抽屉 */}
      {mobileCartOpen && lines.length > 0 && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setMobileCartOpen(false)}
        >
          <div
            className="w-full max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-16px_44px_rgba(15,23,42,0.2)] animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>

            <div className="surface-header flex items-center justify-between gap-2 px-4 py-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-[#1F2329] truncate">{cartTitle}</span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                  {lines.length} 项
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleParkCurrentOrder}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  挂单
                </button>
                <button
                  type="button"
                  onClick={() => setLines([])}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  清空
                </button>
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 hover:bg-[#F5F6F8] hover:text-[#1F2329] cursor-pointer"
                  aria-label="收起清单"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 清单明细 + 客户/收款展开区统一在滚动区内，避免小屏展开时挤压错位 */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              {renderCartLines()}
              <div className="border-t border-[#F1F2F6] bg-[#FAFBFD]/80 p-4">
                {renderOrderOptions()}
              </div>
            </div>

            {/* 底部固定结算条：单行精准对齐 */}
            <div className="shrink-0 border-t border-[#EFEFF4] bg-white px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_16px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  {mode === 'IN' || mode === 'OUT' ? (
                    <>
                      <div className="text-[11px] text-slate-400">
                        共 {lines.length} 项 · 合计
                      </div>
                      <div className="font-mono tabular-nums text-xl font-semibold tracking-[-0.02em] text-[#1F2329] leading-tight">
                        {formatMoney(effectiveTotal)}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-semibold text-[#1F2329]">
                        共 {lines.length} 项货品
                      </div>
                      <div className="text-[11px] text-slate-400">核对无误后点击提交</div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={submitting || lines.length === 0}
                  onClick={handleSubmitOrder}
                  className="btn-primary h-11 rounded-xl px-6 text-sm font-semibold disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {submitButtonLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 盘点 / 开单过程中快捷新建货品与品类弹窗 */}
      <CreateItemModal
        open={createItemOpen}
        locations={locations}
        categories={categories}
        initialName={createItemPrefill}
        defaultCategory={sideCategory}
        contextMode={mode}
        onClose={() => setCreateItemOpen(false)}
        onCreated={handleItemCreatedInline}
      />
    </div>
  );
};
