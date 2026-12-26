import { flexRender, type SortingState } from '@tanstack/react-table';
import {
  getCoreRowModel,
  getSortedRowModel,
  legacyCreateColumnHelper,
  type LegacyColumnDef,
  useLegacyTable,
} from '@tanstack/react-table/legacy';
import {
  ArrowDownLeft,
  ArrowUpDown,
  ArrowUpRight,
  LayoutGrid,
  Plus,
  RotateCcw,
  Search,
  Table2,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { appToast } from '../components/AppToast';
import { CreateItemModal } from '../components/CreateItemModal';
import { ItemDrawer } from '../components/ItemDrawer';
import { StockStatusBadge } from '../components/StatusBadge';
import type { Item, Location, OrderType } from '../types';
import {
  formatMoney,
  formatNumber,
  formatSubUnit,
  getPriceKindRatio,
  getPriceKindUnit,
  isPriceKindBySubUnit,
} from '../utils/format';

interface InventoryPageProps {
  privacyMode: boolean;
  initialStatusFilter?: 'all' | 'low' | 'out';
  externalSelectedItemId?: number | null;
  onClearExternalItem?: () => void;
  onQuickOrderWithItem: (mode: OrderType, item: Item) => void;
}

const columnHelper = legacyCreateColumnHelper<Item>();

export const InventoryPage: React.FC<InventoryPageProps> = ({
  privacyMode,
  initialStatusFilter = 'all',
  externalSelectedItemId,
  onClearExternalItem,
  onQuickOrderWithItem,
}) => {
  const [items, setItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'low' | 'out' | 'archived'>(
    initialStatusFilter
  );
  const [archivedCount, setArchivedCount] = useState(0);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'zones'>('table');
  const [showCostCol, setShowCostCol] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);

  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  useEffect(() => {
    if (externalSelectedItemId) {
      setSelectedItemId(externalSelectedItemId);
      onClearExternalItem?.();
    }
  }, [externalSelectedItemId, onClearExternalItem]);

  // 防窥模式开启时强制关闭进价列
  const effectiveShowCost = showCostCol && !privacyMode;

  const loadMeta = useCallback(async () => {
    const [locs, cats] = await Promise.all([api.getLocations(), api.getCategories()]);
    setLocations(locs);
    setCategories(cats);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getItemsWithMeta({
        q: query,
        locationId: locationFilter || undefined,
        category: categoryFilter || undefined,
        status: statusFilter,
      });
      setItems(res.data);
      setArchivedCount(res.archivedCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, [query, locationFilter, categoryFilter, statusFilter]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadItems();
    }, 100);
    return () => clearTimeout(timer);
  }, [loadItems]);

  const handleRefreshAll = useCallback(() => {
    void loadItems();
    void loadMeta();
  }, [loadItems, loadMeta]);

  const handleRestoreItem = useCallback(
    async (item: Item) => {
      setRestoringId(item.id);
      try {
        await api.restoreItem(item.id);
        appToast.success(`已恢复启用「${item.name}」`);
        handleRefreshAll();
      } catch (err) {
        appToast.error(err instanceof Error ? err.message : '恢复失败');
      } finally {
        setRestoringId(null);
      }
    },
    [handleRefreshAll]
  );

  const columns = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cols: Array<LegacyColumnDef<Item, any>> = [
      columnHelper.accessor('name', {
        header: '品名 / 规格',
        cell: (info) => {
          const it = info.row.original;
          return (
            <div className="min-w-[160px]">
              <div className="font-medium text-[#111318]">{it.name}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                <span className="font-mono">{it.sku_code}</span>
                {it.spec && <span> · {it.spec}</span>}
                {it.category && <span> · {it.category}</span>}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('location_name', {
        header: '存放库区',
        cell: (info) => (
          <span className="text-slate-600 whitespace-nowrap">{info.getValue() || '未分配'}</span>
        ),
      }),
      columnHelper.accessor('current_qty', {
        header: () => <div className="text-right">当前库存</div>,
        cell: (info) => {
          const it = info.row.original;
          const sub = formatSubUnit(it);
          return (
            <div className="text-right whitespace-nowrap">
              <span className="font-mono tabular-nums font-semibold text-[#111318]">
                {formatNumber(it.current_qty)} {it.unit}
              </span>
              {sub && (
                <span className="ml-1.5 font-mono tabular-nums text-[11px] text-slate-400">
                  ({sub})
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('sale_price', {
        header: () => <div className="text-right">默认售价</div>,
        cell: (info) => {
          const it = info.row.original;
          const saleUnit = getPriceKindUnit(it, 'sale');
          const wholesaleUnit = getPriceKindUnit(it, 'wholesale');
          const saleBySub = isPriceKindBySubUnit(it, 'sale');
          return (
            <div
              className="text-right font-mono tabular-nums font-medium text-[#111318] whitespace-nowrap"
              title={
                it.wholesale_price > 0
                  ? `批发价：${formatMoney(it.wholesale_price)}/${wholesaleUnit}`
                  : saleBySub
                  ? `折合 ${formatMoney(it.sale_price * getPriceKindRatio(it, 'sale'))}/${it.unit}`
                  : '未设置批发价'
              }
            >
              {formatMoney(it.sale_price)}
              <span className="text-[10px] font-normal text-slate-400">/{saleUnit}</span>
              {it.wholesale_price > 0 ? (
                <span className="block text-[10px] font-normal text-slate-400">
                  批 {formatMoney(it.wholesale_price)}/{wholesaleUnit}
                </span>
              ) : saleBySub ? (
                <span className="block text-[10px] font-normal text-slate-400">
                  ≈ {formatMoney(it.sale_price * getPriceKindRatio(it, 'sale'))}/{it.unit}
                </span>
              ) : null}
            </div>
          );
        },
      }),
    ];

    if (effectiveShowCost) {
      cols.push(
        columnHelper.accessor('cost_price', {
          header: () => <div className="text-right">加权进价</div>,
          cell: (info) => {
            const it = info.row.original;
            return (
              <div className="text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                {formatMoney(info.getValue())}
                <span className="text-[10px] text-slate-400">/{getPriceKindUnit(it, 'cost')}</span>
              </div>
            );
          },
        })
      );
    }

    cols.push(
      columnHelper.display({
        id: 'status',
        header: () => <div className="text-center">状态</div>,
        cell: (info) => {
          const it = info.row.original;
          if (it.is_archived === 1) {
            return (
              <div className="text-center">
                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-slate-400/20 whitespace-nowrap">
                  已停用
                </span>
              </div>
            );
          }
          return (
            <div className="text-center">
              <StockStatusBadge currentQty={it.current_qty} minStock={it.min_stock} />
            </div>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: () => <div className="text-right">快捷操作</div>,
        cell: (info) => {
          const it = info.row.original;
          if (it.is_archived === 1) {
            return (
              <div
                className="flex items-center justify-end gap-1.5 whitespace-nowrap"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={restoringId === it.id}
                  onClick={() => void handleRestoreItem(it)}
                  className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  {restoringId === it.id ? '恢复中...' : '恢复启用'}
                </button>
              </div>
            );
          }
          return (
            <div
              className="flex items-center justify-end gap-1.5 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onQuickOrderWithItem('IN', it)}
                className="btn-secondary inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium text-slate-700 cursor-pointer"
              >
                <ArrowDownLeft className="h-3 w-3 text-slate-400" />
                入库
              </button>
              <button
                type="button"
                onClick={() => onQuickOrderWithItem('OUT', it)}
                className="btn-primary inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer"
              >
                <ArrowUpRight className="h-3 w-3" />
                出库
              </button>
            </div>
          );
        },
      })
    );

    return cols;
  }, [effectiveShowCost, onQuickOrderWithItem, handleRestoreItem, restoringId]);

  const table = useLegacyTable({
    data: items,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // 按库区分组视图数据
  const groupedByZone = useMemo(() => {
    const groups: Array<{
      id: number | null;
      name: string;
      description: string;
      items: Item[];
      totalQty: number;
    }> = locations.map((loc) => ({
      id: loc.id,
      name: loc.name,
      description: loc.description,
      items: [],
      totalQty: 0,
    }));

    const unassigned: Item[] = [];
    for (const item of items) {
      const target = groups.find((g) => g.id === item.location_id);
      if (target) {
        target.items.push(item);
        target.totalQty += item.current_qty;
      } else {
        unassigned.push(item);
      }
    }

    if (unassigned.length > 0) {
      groups.push({
        id: null,
        name: '未分配库区',
        description: '',
        items: unassigned,
        totalQty: unassigned.reduce((s, it) => s + it.current_qty, 0),
      });
    }

    return groups.filter((g) => !locationFilter || String(g.id ?? 0) === locationFilter);
  }, [items, locations, locationFilter]);

  return (
    <div className="space-y-4">
      {/* 顶部标题与新建按钮 */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#1F2329]">
            货品库存
          </h1>
          <p className="text-xs text-slate-400 mt-0.5 truncate">
            共 {items.length} 种货品 · 点任意一行可查看详情或修改
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!privacyMode && viewMode === 'table' && (
            <label className="btn-secondary hidden md:inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showCostCol}
                onChange={(e) => setShowCostCol(e.target.checked)}
                className="rounded border-slate-300 accent-[#D9463B]"
              />
              显示进价
            </label>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            添加货品
          </button>
        </div>
      </div>

      {/* 工具筛选栏（移动端三行整齐排布，PC 端单行） */}
      <div className="surface-toolbar flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center p-3">
        <div className="relative w-full md:flex-1 md:min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜货品名、拼音首字母、编码或规格..."
            className="field-input w-full pl-8.5 pr-3 py-2 md:py-1.5 text-xs placeholder:text-slate-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 md:contents">
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-2 md:py-1.5 text-xs"
          >
            <option value="">全部库区</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-2 md:py-1.5 text-xs"
          >
            <option value="">全部分类</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 md:contents">
          <div className="segmented-track inline-flex flex-1 md:flex-none text-xs">
            {(
              [
                { key: 'all', label: '全部' },
                { key: 'low', label: '低库存' },
                { key: 'out', label: '零库存' },
                ...(archivedCount > 0 || statusFilter === 'archived'
                  ? [{ key: 'archived' as const, label: `已停用${archivedCount > 0 ? ` (${archivedCount})` : ''}` }]
                  : []),
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`flex-1 md:flex-none rounded-[7px] px-2.5 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  statusFilter === opt.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="segmented-track inline-flex text-xs shrink-0 md:ml-auto">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-[7px] px-2.5 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                viewMode === 'table' ? 'segmented-btn-active' : 'segmented-btn-idle'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">表格</span>
              <span className="sm:hidden">列表</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('zones')}
              className={`inline-flex items-center gap-1 rounded-[7px] px-2.5 py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                viewMode === 'zones' ? 'segmented-btn-active' : 'segmented-btn-idle'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">库区视图</span>
              <span className="sm:hidden">库区</span>
            </button>
          </div>
        </div>
      </div>

      {/* 主视图区域 */}
      {loading && items.length === 0 ? (
        <div className="surface-card p-12 text-center text-xs text-slate-400">
          正在加载库存台账...
        </div>
      ) : items.length === 0 ? (
        <div className="surface-card py-16 text-center px-4">
          <p className="text-sm font-medium text-slate-700">暂无匹配的商品档案</p>
          <p className="mt-1 text-xs text-slate-400">
            可点击右上角「新建商品」，或前往「设置与数据」通过 Excel 批量导入
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            立即新建商品
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <>
          {/* PC 表格视图（TanStack Table） */}
          <div className="surface-card hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="surface-header text-slate-500">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th
                          key={header.id}
                          onClick={
                            canSort ? header.column.getToggleSortingHandler() : undefined
                          }
                          className={`px-4 py-3 text-left font-medium select-none ${
                            canSort ? 'cursor-pointer hover:text-[#111318] transition-colors' : ''
                          }`}
                        >
                          <div
                            className={`flex items-center gap-1 ${
                              header.id === 'current_qty' ||
                              header.id === 'sale_price' ||
                              header.id === 'cost_price' ||
                              header.id === 'actions'
                                ? 'justify-end'
                                : header.id === 'status'
                                ? 'justify-center'
                                : ''
                            }`}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {canSort && <ArrowUpDown className="h-3 w-3 text-slate-300" />}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[#EEF0F4]">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedItemId(row.original.id)}
                    className="hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 移动端竖屏查价/查库列表 */}
          <div className="surface-card md:hidden divide-y divide-[#EEF0F4] overflow-hidden">
            {items.map((it) => {
              const sub = formatSubUnit(it);
              return (
                <div
                  key={it.id}
                  onClick={() => setSelectedItemId(it.id)}
                  className="p-3.5 active:bg-[#F8F9FB] space-y-2.5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111318] truncate">{it.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        <span className="font-mono">{it.sku_code}</span>
                        {it.spec ? ` · ${it.spec}` : ''} · {it.location_name || '未分配'}
                      </div>
                    </div>
                    <StockStatusBadge currentQty={it.current_qty} minStock={it.min_stock} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                        余 {formatNumber(it.current_qty)} {it.unit}
                      </div>
                      {sub && (
                        <div className="font-mono text-[11px] text-slate-400">≈ {sub}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono tabular-nums mr-1">
                        <div className="text-sm font-semibold text-[#111318]">
                          {formatMoney(it.sale_price)}
                          <span className="text-[10px] font-normal text-slate-400">
                            /{getPriceKindUnit(it, 'sale')}
                          </span>
                        </div>
                        {it.wholesale_price > 0 ? (
                          <div className="text-[10px] text-slate-400">
                            批 {formatMoney(it.wholesale_price)}/{getPriceKindUnit(it, 'wholesale')}
                          </div>
                        ) : isPriceKindBySubUnit(it, 'sale') ? (
                          <div className="text-[10px] text-slate-400">
                            1{it.unit}={formatNumber(it.unit_ratio)}{it.sub_unit}
                          </div>
                        ) : null}
                      </div>
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {it.is_archived === 1 ? (
                          <button
                            type="button"
                            disabled={restoringId === it.id}
                            onClick={() => void handleRestoreItem(it)}
                            className="btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            恢复
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onQuickOrderWithItem('IN', it)}
                              className="btn-secondary rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap"
                            >
                              入库
                            </button>
                            <button
                              type="button"
                              onClick={() => onQuickOrderWithItem('OUT', it)}
                              className="btn-primary rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap"
                            >
                              出库
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        /* 库区分组视图 */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {groupedByZone.map((zone) => (
            <div key={String(zone.id)} className="surface-card overflow-hidden">
              <div className="surface-header flex items-center justify-between px-4 sm:px-5 py-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#111318]">{zone.name}</h3>
                  {zone.description && (
                    <p className="text-[11px] text-slate-500 mt-0.5">{zone.description}</p>
                  )}
                </div>
                <div className="text-right font-mono tabular-nums text-xs text-slate-600">
                  <div className="font-medium text-[#111318]">{zone.items.length} 种货品</div>
                  <div className="text-[11px] text-slate-400">
                    合计 {formatNumber(zone.totalQty)} 件
                  </div>
                </div>
              </div>

              {zone.items.length === 0 ? (
                <div className="py-9 text-center text-xs text-slate-400">该库区暂无存放货品</div>
              ) : (
                <div className="divide-y divide-[#EEF0F4]">
                  {zone.items.map((it) => (
                    <div
                      key={it.id}
                      onClick={() => setSelectedItemId(it.id)}
                      className="flex items-center justify-between px-4 sm:px-5 py-3 hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 pr-3">
                        <div className="text-xs font-medium text-[#111318] truncate">
                          {it.name}
                          {it.spec && (
                            <span className="ml-1.5 font-normal text-slate-400">{it.spec}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {it.sku_code} · 售 {formatMoney(it.sale_price)}/{getPriceKindUnit(it, 'sale')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right font-mono tabular-nums text-xs">
                          <div className="font-semibold text-[#111318]">
                            {formatNumber(it.current_qty)} {it.unit}
                          </div>
                          {formatSubUnit(it) && (
                            <div className="text-[10px] text-slate-400">{formatSubUnit(it)}</div>
                          )}
                        </div>
                        <StockStatusBadge
                          currentQty={it.current_qty}
                          minStock={it.min_stock}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 右侧商品详情抽屉 */}
      <ItemDrawer
        itemId={selectedItemId}
        locations={locations}
        categories={categories}
        privacyMode={privacyMode}
        onClose={() => setSelectedItemId(null)}
        onUpdated={handleRefreshAll}
      />

      {/* 新建商品弹窗 */}
      <CreateItemModal
        open={createOpen}
        locations={locations}
        categories={categories}
        onClose={() => setCreateOpen(false)}
        onCreated={() => handleRefreshAll()}
      />
    </div>
  );
};
