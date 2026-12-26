import { Download, Search } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { OrderTypeBadge } from '../components/StatusBadge';
import type { Location, OrderType, StockMovement } from '../types';
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  getMovementPricing,
} from '../utils/format';

interface LedgerPageProps {
  privacyMode: boolean;
}

const PAGE_SIZE = 100;

export const LedgerPage: React.FC<LedgerPageProps> = ({ privacyMode }) => {
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [query, setQuery] = useState('');
  const [moveType, setMoveType] = useState<OrderType | 'ALL'>('ALL');
  const [locationId, setLocationId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    void api.getLocations().then(setLocations);
  }, []);

  const loadMovements = useCallback(
    async (offset = 0) => {
      if (offset === 0) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }
      try {
        const res = await api.getMovementsPage({
          q: query || undefined,
          moveType,
          locationId: locationId || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          limit: PAGE_SIZE,
          offset,
        });
        setMovements((prev) => (offset === 0 ? res.data : [...prev, ...res.data]));
        setTotal(res.total);
        setHasMore(res.hasMore);
      } finally {
        if (offset === 0) {
          setLoading(false);
        } else {
          setLoadingMore(false);
        }
      }
    },
    [query, moveType, locationId, startDate, endDate]
  );

  useEffect(() => {
    const t = setTimeout(() => void loadMovements(0), 100);
    return () => clearTimeout(t);
  }, [loadMovements]);

  const [exporting, setExporting] = useState(false);

  const handleExportXlsx = async () => {
    const sp = new URLSearchParams();
    if (query) sp.set('q', query);
    if (moveType !== 'ALL') sp.set('moveType', moveType);
    if (locationId) sp.set('locationId', locationId);
    if (startDate) sp.set('startDate', startDate);
    if (endDate) sp.set('endDate', endDate);
    if (privacyMode) sp.set('hideCost', '1');
    const url = `/api/movements/export.xlsx?${sp.toString()}`;
    setExporting(true);
    try {
      await api.downloadFile(url, 'stock-ledger.xlsx');
    } catch {
      // 401 handled globally by unauthorizedHandler
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#1F2329]">
            变动明细
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            所有卖货、进货和盘点记录都在这里 · 已加载 {movements.length} / 共 {total} 条
          </p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportXlsx()}
          className="btn-secondary inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-slate-500" />
          {exporting ? '正在导出...' : '导出明细 (.xlsx)'}
        </button>
      </div>

      {/* 筛选栏（手机端结构化三行，PC 端流式） */}
      <div className="surface-toolbar flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center p-3">
        <div className="relative w-full md:flex-1 md:min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜品名、拼音首字母、单号、往来单位、批次..."
            className="field-input w-full pl-8 pr-3 py-2 md:py-1.5 text-xs"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 md:contents">
          <select
            value={moveType}
            onChange={(e) => setMoveType(e.target.value as OrderType | 'ALL')}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-2 md:py-1.5 text-xs"
          >
            <option value="ALL">全部类型</option>
            <option value="OUT">出库销售</option>
            <option value="IN">入库采购</option>
            <option value="ADJUST">盘点调整</option>
            <option value="TRANSFER">库内移库</option>
          </select>

          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-2 md:py-1.5 text-xs"
          >
            <option value="">全部库区</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] md:flex items-center gap-1.5 text-xs text-slate-500">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-1.5 md:py-1 text-xs font-mono"
          />
          <span className="text-center text-slate-400">至</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="field-input min-w-0 w-full md:w-auto px-2.5 py-1.5 md:py-1 text-xs font-mono"
          />
        </div>
      </div>

      {/* 只读审计列表（移动端卡片，PC 端 10 列表格） */}
      <div className="surface-card overflow-hidden">
        {loading && movements.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载流水记录...</div>
        ) : movements.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-400">暂无库存变动流水</div>
        ) : (
          <>
            {/* 移动端流水卡片列表 */}
            <div className="md:hidden divide-y divide-[#EEF0F4]">
              {movements.map((m) => {
                const maskPrice = privacyMode && m.move_type === 'IN';
                const mp = getMovementPricing(m);
                return (
                  <div key={m.id} className="p-3.5 space-y-2 transition-colors active:bg-[#F8F9FB]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <OrderTypeBadge type={m.move_type} />
                          <span className="text-sm font-medium text-[#111318] truncate">
                            {m.item_name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                          <span className="font-mono">{m.sku_code}</span>
                          {m.spec ? ` · ${m.spec}` : ''}
                          {m.location_name ? ` · ${m.location_name}` : ''}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div
                          className={`text-sm font-semibold ${
                            m.qty_change > 0
                              ? 'text-emerald-700'
                              : m.qty_change < 0
                              ? 'text-rose-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {m.qty_change > 0
                            ? `+${formatNumber(m.qty_change)}`
                            : formatNumber(m.qty_change)}{' '}
                          {m.unit}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {mp.isBySubUnit
                            ? `共 ${formatNumber(Math.abs(m.qty_change) * mp.priceRatio)}${mp.priceUnit} · `
                            : ''}
                          结余 {formatNumber(m.balance_after)} {m.unit}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate">
                        {m.partner_name || '内部操作'}
                        {m.note ? ` · ${m.note}` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[#111318] shrink-0">
                        {!maskPrice && mp.isBySubUnit && (
                          <span className="mr-1.5 text-slate-400 font-normal">
                            {formatMoney(m.unit_price)}/{mp.priceUnit}
                          </span>
                        )}
                        {formatMoney(m.line_amount, maskPrice)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>{m.order_no || '-'}</span>
                      <span>{formatDateTime(m.created_at)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 桌面端审计表格 */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="surface-header text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">时间</th>
                    <th className="px-3 py-2.5 text-left font-medium">单号</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">类型</th>
                    <th className="px-3 py-2.5 text-left font-medium">品名 / 规格</th>
                    <th className="px-3 py-2.5 text-right font-medium">变动量</th>
                    <th className="px-3 py-2.5 text-right font-medium">结余快照</th>
                    <th className="px-3 py-2.5 text-right font-medium">单价</th>
                    <th className="px-3 py-2.5 text-right font-medium">行金额</th>
                    <th className="px-3 py-2.5 text-left font-medium">库区 / 批次</th>
                    <th className="px-4 py-2.5 text-left font-medium">往来方 / 备注</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0F4]">
                  {movements.map((m) => {
                    const maskPrice = privacyMode && m.move_type === 'IN';
                    const mp = getMovementPricing(m);
                    return (
                      <tr key={m.id} className="transition-colors hover:bg-[#F8F9FB]">
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatDateTime(m.created_at)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {m.order_no || '-'}
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <OrderTypeBadge type={m.move_type} />
                        </td>
                        <td className="px-3 py-2.5 min-w-[150px]">
                          <div className="font-medium text-[#111318]">{m.item_name}</div>
                          <div className="text-[11px] text-slate-400">
                            {m.sku_code}
                            {m.spec ? ` · ${m.spec}` : ''}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            m.qty_change > 0
                              ? 'text-emerald-700'
                              : m.qty_change < 0
                              ? 'text-rose-600'
                              : 'text-slate-500'
                          }`}
                        >
                          <div>
                            {m.qty_change > 0
                              ? `+${formatNumber(m.qty_change)}`
                              : formatNumber(m.qty_change)}{' '}
                            {m.unit}
                          </div>
                          {mp.isBySubUnit && (
                            <div className="text-[10px] font-normal text-slate-400">
                              共 {formatNumber(Math.abs(m.qty_change) * mp.priceRatio)}{' '}
                              {mp.priceUnit}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatNumber(m.balance_after)} {m.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatMoney(m.unit_price, maskPrice)}
                          {!maskPrice && mp.isBySubUnit ? `/${mp.priceUnit}` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-[#111318] whitespace-nowrap">
                          {formatMoney(m.line_amount, maskPrice)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                          <div>{m.location_name || '-'}</div>
                          {m.batch_no && (
                            <div className="text-[10px] text-slate-400 font-mono">批 {m.batch_no}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 max-w-[200px]">
                          <div className="truncate text-slate-700">{m.partner_name || '-'}</div>
                          {m.note && (
                            <div className="truncate text-[11px] text-slate-400">{m.note}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* 底部加载更多 */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-[#EEF0F4] bg-[#FAFBFC] px-4 py-2.5 text-xs text-slate-500">
              <span>
                已加载 <span className="font-mono font-medium text-[#111318]">{movements.length}</span> / 共{' '}
                <span className="font-mono font-medium text-[#111318]">{total}</span> 条库存流水
              </span>
              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMovements(movements.length)}
                  className="btn-secondary rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {loadingMore
                    ? '加载中...'
                    : `加载更多（还剩 ${Math.max(0, total - movements.length)} 条）`}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
