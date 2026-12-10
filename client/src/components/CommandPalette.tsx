import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  CornerDownLeft,
  EyeOff,
  FilePlus2,
  Package,
  Search,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Item, NavTab, OrderType, Partner } from '../types';
import { formatMoney, formatNumber } from '../utils/format';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onSelectItem: (item: Item) => void;
  onSelectPartner: (partner: Partner) => void;
  onStartQuickOrder: (mode: OrderType, item?: Item) => void;
  onTogglePrivacy: () => void;
  privacyMode: boolean;
}

type CommandEntry =
  | { kind: 'action'; id: string; label: string; hint: string; run: () => void }
  | { kind: 'item'; id: string; item: Item }
  | { kind: 'partner'; id: string; partner: Partner };

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  onSelectItem,
  onSelectPartner,
  onStartQuickOrder,
  onTogglePrivacy,
  privacyMode,
}) => {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const [fetchedItems, fetchedPartners] = await Promise.all([
          api.getItems({ q: query }),
          api.getPartners({ q: query }),
        ]);
        if (!cancelled) {
          setItems(fetchedItems.slice(0, 8));
          setPartners(fetchedPartners.slice(0, 5));
          setActiveIndex(0);
        }
      } catch {
        // ignore transient search errors
      }
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const entries = useMemo<CommandEntry[]>(() => {
    const list: CommandEntry[] = [];
    if (!query.trim()) {
      list.push(
        {
          kind: 'action',
          id: 'act-out',
          label: '卖货出库',
          hint: '选货收款，可打印或导出小票',
          run: () => onStartQuickOrder('OUT'),
        },
        {
          kind: 'action',
          id: 'act-in',
          label: '进货入库',
          hint: '录入新进货品，自动计算均价',
          run: () => onStartQuickOrder('IN'),
        },
        {
          kind: 'action',
          id: 'act-adjust',
          label: '库存盘点',
          hint: '期初建账或核对实物库存',
          run: () => onStartQuickOrder('ADJUST'),
        },
        {
          kind: 'action',
          id: 'act-privacy',
          label: privacyMode ? '关闭防窥模式' : '开启防窥模式 (Alt+H)',
          hint: '隐藏或显示进价、货值与毛利',
          run: () => onTogglePrivacy(),
        },
        {
          kind: 'action',
          id: 'act-settings',
          label: '设置与备份',
          hint: '店铺信息、访问密码与数据备份',
          run: () => onNavigate('settings'),
        }
      );
    }

    for (const item of items) {
      list.push({ kind: 'item', id: `item-${item.id}`, item });
    }
    for (const partner of partners) {
      list.push({ kind: 'partner', id: `partner-${partner.id}`, partner });
    }
    return list;
  }, [items, partners, query, onNavigate, onStartQuickOrder, onTogglePrivacy, privacyMode]);

  const executeEntry = (entry: CommandEntry) => {
    onClose();
    if (entry.kind === 'action') {
      entry.run();
    } else if (entry.kind === 'item') {
      onSelectItem(entry.item);
    } else {
      onSelectPartner(entry.partner);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        entries.length ? (prev - 1 + entries.length) % entries.length : 0
      );
    } else if (e.key === 'Enter' && entries[activeIndex]) {
      e.preventDefault();
      executeEntry(entries[activeIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F172A]/30 backdrop-blur-[3px] pt-[12vh] px-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28),0_0_0_1px_rgba(15,23,42,0.08)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[#ECEEF2] px-4 py-3">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入品名、首字母（如 dbhm）、编码、规格或客户名..."
            className="w-full bg-transparent text-sm text-[#111318] placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-1.5 space-y-0.5">
          {entries.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-slate-400">
              未找到匹配的商品或往来单位
            </div>
          ) : (
            entries.map((entry, idx) => {
              const active = idx === activeIndex;
              if (entry.kind === 'action') {
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeEntry(entry)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-[#FFF2F0]' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                          active
                            ? 'border-[#D9463B]/20 bg-white text-[#D9463B] shadow-[0_1px_2px_rgba(217,70,59,0.08)]'
                            : 'border-[#F0F1F5] bg-[#F8F9FB] text-slate-500'
                        }`}
                      >
                        {entry.id === 'act-privacy' ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <FilePlus2 className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div>
                        <div className="text-sm font-medium text-[#1F2329]">{entry.label}</div>
                        <div className="text-xs text-slate-500">{entry.hint}</div>
                      </div>
                    </div>
                    <ArrowRight
                      className={`h-3.5 w-3.5 transition-transform ${
                        active ? 'text-[#D9463B] translate-x-0.5' : 'text-slate-300'
                      }`}
                    />
                  </button>
                );
              }
              if (entry.kind === 'item') {
                const it = entry.item;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeEntry(entry)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-[#FFF2F0]' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-xl border shrink-0 transition-colors ${
                          active
                            ? 'border-[#D9463B]/20 bg-white text-[#D9463B] shadow-[0_1px_2px_rgba(217,70,59,0.08)]'
                            : 'border-[#F0F1F5] bg-[#F8F9FB] text-slate-400'
                        }`}
                      >
                        <Package className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[#111318]">
                          {it.name}
                          {it.spec && (
                            <span className="ml-1.5 text-xs font-normal text-slate-500">
                              {it.spec}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          <span className="font-mono">{it.sku_code}</span> · {it.location_name || '未分配'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 pl-3">
                      <div className="font-mono tabular-nums text-xs font-medium text-[#111318]">
                        余 {formatNumber(it.current_qty)} {it.unit}
                      </div>
                      <div className="font-mono tabular-nums text-xs text-slate-500">
                        售 {formatMoney(it.sale_price)}
                      </div>
                    </div>
                  </button>
                );
              }
              const p = entry.partner;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeEntry(entry)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[#FFF2F0]' : 'bg-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-xl border shrink-0 transition-colors ${
                        active
                          ? 'border-[#D9463B]/20 bg-white text-[#D9463B] shadow-[0_1px_2px_rgba(217,70,59,0.08)]'
                          : 'border-[#F0F1F5] bg-[#F8F9FB] text-slate-400'
                      }`}
                    >
                      <Building2 className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#111318]">{p.name}</div>
                      <div className="text-xs text-slate-400">
                        {p.type === 'CUSTOMER'
                          ? '客户'
                          : p.type === 'SUPPLIER'
                          ? '供应商'
                          : '客户/供应商'}
                        {p.phone ? ` · ${p.phone}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-3 font-mono tabular-nums text-xs text-slate-500">
                    {p.receivable_amount > 0 && (
                      <span className="text-rose-600 font-medium">
                        应收 {formatMoney(p.receivable_amount)}
                      </span>
                    )}
                    {p.payable_amount > 0 && (
                      <span className="ml-2 text-amber-700 font-medium">
                        应付 {formatMoney(p.payable_amount)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#ECEEF2] bg-[#F9FAFB] px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <ArrowUpDown className="h-3 w-3 text-slate-400" />
              选择
            </span>
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="h-3 w-3 text-slate-400" />
              确认
            </span>
            <span className="text-slate-300">·</span>
            <span>Esc 关闭</span>
          </div>
          <span className="text-slate-400">支持中文全拼与首字母检索</span>
        </div>
      </div>
    </div>
  );
};
