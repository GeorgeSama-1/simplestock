import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Package,
  Plus,
  ReceiptText,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { OrderTypeBadge, PaymentStatusBadge, StockStatusBadge } from '../components/StatusBadge';
import type { DashboardData, Item, OrderType } from '../types';
import { calcMarginPercent, formatDateTime, formatMoney, formatNumber } from '../utils/format';

interface DashboardPageProps {
  privacyMode: boolean;
  onGoInventoryAlert: () => void;
  onGoUnpaidOrders: () => void;
  onQuickRestock: (item: Item) => void;
  onStartOrder: (mode: OrderType) => void;
  onOpenOrderPrint: (orderId: number) => void;
  onSelectItem: (itemId: number) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  privacyMode,
  onGoInventoryAlert,
  onGoUnpaidOrders,
  onQuickRestock,
  onStartOrder,
  onOpenOrderPrint,
  onSelectItem,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showTodayOrders, setShowTodayOrders] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载概览数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <div className="h-36 sm:h-32 animate-pulse rounded-xl bg-white/80 ring-1 ring-slate-900/5" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 sm:h-32 animate-pulse rounded-xl bg-white/80 ring-1 ring-slate-900/5"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl bg-white/80 ring-1 ring-slate-900/5" />
          <div className="h-72 animate-pulse rounded-xl bg-white/80 ring-1 ring-slate-900/5" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-rose-50/90 ring-1 ring-inset ring-rose-600/15 p-4 text-sm text-rose-700 flex items-center justify-between gap-3">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void load()}
          className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium text-rose-700 shrink-0 cursor-pointer"
        >
          重试
        </button>
      </div>
    );
  }

  const stats = data!.stats;
  const todayOutOrders = data!.todayOutOrders ?? [];
  const todayUnpaid = Math.max(0, Number((stats.today_sales - stats.today_paid).toFixed(2)));
  const todayProfitColor = privacyMode
    ? 'text-[#111318]'
    : stats.today_profit > 0
    ? 'text-emerald-700'
    : stats.today_profit < 0
    ? 'text-rose-600'
    : 'text-[#111318]';

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* 快捷操作行 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#111318]">
            经营概览
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            实时今日出库盈亏、库存货值、本月毛利与往来挂账总览
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
          <button
            type="button"
            onClick={() => onStartOrder('IN')}
            className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <ArrowDownLeft className="h-3.5 w-3.5 text-slate-500" />
            采购入库
          </button>
          <button
            type="button"
            onClick={() => onStartOrder('OUT')}
            className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            开出库单
          </button>
        </div>
      </div>

      {/* 今日销售额与成本利润快捷卡片 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <TrendingUp className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.85} />
            <h2 className="text-sm font-semibold text-[#111318] whitespace-nowrap">
              今日销售与成本利润
            </h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
              {stats.today_date}
            </span>
            <span aria-hidden="true" className="text-slate-300 text-xs">
              ·
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {stats.today_out_orders} 笔出库
            </span>
            {stats.today_out_qty > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300 text-xs">
                  ·
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                  共 {formatNumber(stats.today_out_qty)} 件
                </span>
              </>
            )}
            {privacyMode && (
              <>
                <span aria-hidden="true" className="text-slate-300 text-xs">
                  ·
                </span>
                <span className="text-xs text-slate-400 whitespace-nowrap">防窥已隐藏成本利润</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              title="刷新今日汇总"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-200/60 hover:text-[#111318] transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">刷新</span>
            </button>

            {todayOutOrders.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowTodayOrders((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/60 hover:text-[#111318] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>今日明细 ({todayOutOrders.length})</span>
                {showTodayOrders ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartOrder('OUT')}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-600 hover:text-[#111318] transition-colors whitespace-nowrap cursor-pointer"
              >
                记一笔出库 <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3">
          {/* 今日销售额 */}
          <div className="col-span-2 sm:col-span-1 p-4 sm:p-5 border-b sm:border-b-0 sm:border-r border-[#EEF0F4] flex flex-col justify-between">
            <div className="text-xs font-medium text-slate-500">今日销售额</div>
            <div className="mt-2 font-mono tabular-nums text-2xl sm:text-[28px] leading-none font-semibold tracking-[-0.03em] text-[#111318] truncate">
              {formatMoney(stats.today_sales)}
            </div>
            <div className="mt-3 text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {stats.today_out_orders === 0 ? (
                <span className="text-slate-400">今日暂无出库单据</span>
              ) : (
                <>
                  <span>
                    实收{' '}
                    <span className="font-mono tabular-nums font-medium text-slate-700">
                      {formatMoney(stats.today_paid)}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  {todayUnpaid > 0 ? (
                    <span className="text-rose-600 font-medium">
                      挂账{' '}
                      <span className="font-mono tabular-nums">{formatMoney(todayUnpaid)}</span>
                    </span>
                  ) : (
                    <span className="text-slate-400">已全部结清</span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* 今日出库成本 */}
          <div className="p-4 sm:p-5 border-r border-[#EEF0F4] flex flex-col justify-between">
            <div className="text-xs font-medium text-slate-500">今日出库成本</div>
            <div className="mt-2 font-mono tabular-nums text-xl sm:text-[26px] leading-none font-semibold tracking-[-0.03em] text-[#111318] truncate">
              {formatMoney(stats.today_cost, privacyMode)}
            </div>
            <div className="mt-3 text-[11px] sm:text-xs text-slate-400 truncate">
              {privacyMode ? '防窥模式已脱敏' : '按出库加权成本快照汇总'}
            </div>
          </div>

          {/* 今日毛利与毛利率 */}
          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="truncate">今日毛利</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                毛利率{' '}
                <span className="font-semibold text-[#111318]">
                  {privacyMode
                    ? '••••'
                    : stats.today_sales > 0
                    ? calcMarginPercent(stats.today_sales, stats.today_cost)
                    : '—'}
                </span>
              </span>
            </div>
            <div
              className={`mt-2 font-mono tabular-nums text-xl sm:text-[26px] leading-none font-semibold tracking-[-0.03em] truncate ${todayProfitColor}`}
            >
              {formatMoney(stats.today_profit, privacyMode)}
            </div>
            <div className="mt-3 text-[11px] sm:text-xs text-slate-400 truncate">
              {privacyMode
                ? '防窥模式已脱敏'
                : stats.today_out_orders > 0
                ? '销售额减去出库成本'
                : '开出库单后自动计算'}
            </div>
          </div>
        </div>

        {/* 可折叠的今日出库单据快捷明细 */}
        {showTodayOrders && todayOutOrders.length > 0 && (
          <div className="border-t border-[#ECEEF2] bg-[#FAFBFD]">
            <div className="divide-y divide-[#EEF0F4]">
              {todayOutOrders.map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onOpenOrderPrint(ord.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-2.5 text-left text-xs hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-slate-500 shrink-0">
                      {ord.created_at.slice(11, 16)}
                    </span>
                    <span className="font-mono font-medium text-[#111318] shrink-0">
                      {ord.order_no}
                    </span>
                    <span className="text-slate-600 truncate">
                      {ord.partner_name || '散客 / 默认'}
                    </span>
                    {ord.total_qty !== undefined && (
                      <span className="hidden sm:inline text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                        {ord.item_count || 0} 项 · {formatNumber(ord.total_qty)} 件
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <PaymentStatusBadge status={ord.payment_status} />
                    <span className="font-mono tabular-nums font-semibold text-[#111318]">
                      {formatMoney(ord.total_amount)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 顶部 4 张极简指标卡（手机端 2x2 紧凑网格，桌面端 4 列） */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="surface-card p-3.5 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-medium text-slate-500">
            <span className="truncate">在管商品 / 库存</span>
            <Package className="h-3.5 w-3.5 text-slate-400 shrink-0" strokeWidth={1.85} />
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="font-mono tabular-nums text-xl sm:text-[26px] leading-none font-semibold tracking-[-0.03em] text-[#111318]">
              {formatNumber(stats.active_item_count)}
              <span className="ml-1 text-[11px] sm:text-xs font-sans font-normal tracking-normal text-slate-400">
                种
              </span>
            </span>
            <span className="font-mono tabular-nums text-xs sm:text-sm font-medium text-slate-600">
              {formatNumber(stats.total_qty)} 件
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-[#EEF0F4] text-[11px] sm:text-xs text-slate-400 flex items-center justify-between">
            <span>缺货 {stats.out_of_stock_count}</span>
            <span>低库存 {stats.low_stock_count}</span>
          </div>
        </div>

        <div className="surface-card p-3.5 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-medium text-slate-500">
            <span className="truncate">库存总货值</span>
            {privacyMode ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 shrink-0">
                防窥
              </span>
            ) : (
              <Wallet className="h-3.5 w-3.5 text-slate-400 shrink-0" strokeWidth={1.85} />
            )}
          </div>
          <div className="mt-2.5 font-mono tabular-nums text-xl sm:text-[26px] leading-none font-semibold tracking-[-0.03em] text-[#111318] truncate">
            {formatMoney(stats.total_stock_value, privacyMode)}
          </div>
          <div className="mt-3 pt-2.5 border-t border-[#EEF0F4] text-[11px] sm:text-xs text-slate-400 truncate">
            按移动加权成本实时折算
          </div>
        </div>

        <div className="surface-card p-3.5 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5 truncate">
              <BarChart3 className="h-3.5 w-3.5 text-slate-400 shrink-0" strokeWidth={1.85} />
              <span className="truncate">本月销售额</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] sm:text-[11px] text-slate-400 shrink-0">
              {stats.monthly_out_orders} 单
            </span>
          </div>
          <div className="mt-2.5 font-mono tabular-nums text-xl sm:text-[26px] leading-none font-semibold tracking-[-0.03em] text-[#111318] truncate">
            {formatMoney(stats.monthly_sales)}
          </div>
          <div className="mt-3 pt-2.5 border-t border-[#EEF0F4] flex items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="text-slate-500 shrink-0">本月毛利</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-700 truncate">
              {formatMoney(stats.monthly_profit, privacyMode)}
            </span>
          </div>
        </div>

        <div className="surface-card p-3.5 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5 truncate">
                <ReceiptText className="h-3.5 w-3.5 text-slate-400 shrink-0" strokeWidth={1.85} />
                <span className="truncate">往来挂账</span>
              </span>
              <button
                type="button"
                onClick={onGoUnpaidOrders}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-[#111318] transition-colors shrink-0 cursor-pointer"
              >
                核销 <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-1">
              <span className="text-[11px] sm:text-xs text-slate-500 shrink-0">应收</span>
              <span className="font-mono tabular-nums text-base sm:text-lg font-semibold tracking-[-0.02em] text-rose-600 truncate">
                {formatMoney(stats.total_receivable)}
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-1">
              <span className="text-[11px] sm:text-xs text-slate-500 shrink-0">应付</span>
              <span className="font-mono tabular-nums text-xs sm:text-sm font-medium text-amber-700 truncate">
                {formatMoney(stats.total_payable)}
              </span>
            </div>
          </div>
          <div className="mt-2.5 pt-2.5 border-t border-[#EEF0F4] flex items-center justify-between text-[11px] sm:text-xs">
            <span className="text-slate-500">库存预警</span>
            <button
              type="button"
              onClick={onGoInventoryAlert}
              className={`inline-flex items-center gap-0.5 font-mono tabular-nums font-medium hover:underline cursor-pointer ${
                stats.alert_count > 0 ? 'text-amber-700' : 'text-slate-500'
              }`}
            >
              {stats.alert_count} 项 <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 下方两栏：低库存预警清单 + 最近 10 笔出入库单据 */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* 左侧：低库存预警清单 */}
        <section className="surface-card overflow-hidden flex flex-col">
          <div className="surface-header flex items-center justify-between px-4 sm:px-5 py-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" strokeWidth={1.85} />
              <h2 className="text-sm font-semibold text-[#111318]">低库存预警清单</h2>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                {data!.lowStockItems.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onGoInventoryAlert}
              className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-[#111318] transition-colors cursor-pointer"
            >
              查看全部 <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {data!.lowStockItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center px-4">
              <CheckCircle2 className="h-7 w-7 text-emerald-500/75 mb-2" strokeWidth={1.65} />
              <p className="text-sm font-medium text-slate-600">当前无缺货或低库存商品</p>
              <p className="mt-1 text-xs text-slate-400">
                在商品档案中设置「低库存预警值」后，低于阈值会自动出现在此清单
              </p>
            </div>
          ) : (
            <>
              {/* 移动端卡片列表 */}
              <div className="md:hidden divide-y divide-[#EEF0F4]">
                {data!.lowStockItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectItem(item.id)}
                    className="p-3.5 active:bg-[#F8F9FB] flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-[#111318] truncate">
                          {item.name}
                        </span>
                        <StockStatusBadge
                          currentQty={item.current_qty}
                          minStock={item.min_stock}
                        />
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                        <span className="font-semibold text-[#111318]">
                          余 {formatNumber(item.current_qty)} {item.unit}
                        </span>
                        <span className="text-slate-400">
                          / 预警 {formatNumber(item.min_stock)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                        {item.location_name || '未分配'}
                        {item.spec ? ` · ${item.spec}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickRestock(item);
                      }}
                      className="btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      补货
                    </button>
                  </div>
                ))}
              </div>

              {/* 桌面端表格 */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#ECEEF2] bg-white text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 text-left font-medium">品名 / 库区</th>
                      <th className="px-3 py-2.5 text-right font-medium">当前库存</th>
                      <th className="px-3 py-2.5 text-right font-medium">预警线</th>
                      <th className="px-3 py-2.5 text-center font-medium">状态</th>
                      <th className="px-5 py-2.5 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F4]">
                    {data!.lowStockItems.map((item) => (
                      <tr key={item.id} className="hover:bg-[#F8F9FB] transition-colors">
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => onSelectItem(item.id)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-medium text-[#111318] group-hover:underline">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {item.location_name || '未分配'}
                              {item.spec ? ` · ${item.spec}` : ''}
                            </div>
                          </button>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-[#111318] whitespace-nowrap">
                          {formatNumber(item.current_qty)} {item.unit}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatNumber(item.min_stock)} {item.unit}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StockStatusBadge
                            currentQty={item.current_qty}
                            minStock={item.min_stock}
                          />
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onQuickRestock(item)}
                            className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            补货
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* 右侧：最近 10 笔出入库单据 */}
        <section className="surface-card overflow-hidden flex flex-col">
          <div className="surface-header flex items-center justify-between px-4 sm:px-5 py-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.85} />
              <h2 className="text-sm font-semibold text-[#111318]">最近 10 笔出入库单据</h2>
            </div>
            <button
              type="button"
              onClick={onGoUnpaidOrders}
              className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-[#111318] transition-colors cursor-pointer"
            >
              单据管理 <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {data!.recentOrders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center px-4">
              <ClipboardList className="h-7 w-7 text-slate-300 mb-2" strokeWidth={1.65} />
              <p className="text-sm font-medium text-slate-600">暂无出入库单据</p>
              <p className="mt-1 text-xs text-slate-400">
                首次上线请先通过「期初盘点」录入货架现有库存，日常新进货再走「采购入库」
              </p>
              <button
                type="button"
                onClick={() => onStartOrder('ADJUST')}
                className="btn-primary mt-3.5 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
              >
                录入首次期初盘点
              </button>
            </div>
          ) : (
            <>
              {/* 移动端卡片列表 */}
              <div className="md:hidden divide-y divide-[#EEF0F4]">
                {data!.recentOrders.map((ord) => (
                  <div
                    key={ord.id}
                    onClick={() => onOpenOrderPrint(ord.id)}
                    className="p-3.5 active:bg-[#F8F9FB] space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <OrderTypeBadge type={ord.order_type} />
                        <span className="text-sm font-medium text-[#111318] truncate">
                          {ord.partner_name || '默认 / 散客'}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-sm font-semibold text-[#111318] shrink-0">
                        {formatMoney(ord.total_amount, privacyMode && ord.order_type === 'IN')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-mono truncate">
                        {ord.order_no} · {formatDateTime(ord.created_at)}
                      </span>
                      <PaymentStatusBadge status={ord.payment_status} />
                    </div>
                  </div>
                ))}
              </div>

              {/* 桌面端表格 */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#ECEEF2] bg-white text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 text-left font-medium">单号 / 时间</th>
                      <th className="px-3 py-2.5 text-left font-medium">类型 / 往来</th>
                      <th className="px-3 py-2.5 text-right font-medium">金额</th>
                      <th className="px-5 py-2.5 text-right font-medium">结算</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F4]">
                    {data!.recentOrders.map((ord) => (
                      <tr
                        key={ord.id}
                        onClick={() => onOpenOrderPrint(ord.id)}
                        className="hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                      >
                        <td className="px-5 py-3">
                          <div className="font-mono font-medium text-[#111318]">{ord.order_no}</div>
                          <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                            {formatDateTime(ord.created_at)}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <OrderTypeBadge type={ord.order_type} />
                            <span className="truncate max-w-[140px] text-slate-700 font-medium">
                              {ord.partner_name || '默认 / 散客'}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-[#111318] whitespace-nowrap">
                          {formatMoney(
                            ord.total_amount,
                            privacyMode && ord.order_type === 'IN'
                          )}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <PaymentStatusBadge status={ord.payment_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
