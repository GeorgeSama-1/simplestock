import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Plus,
  ReceiptText,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { OrderTypeBadge, PaymentStatusBadge } from '../components/StatusBadge';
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

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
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
  const [showMoreStats, setShowMoreStats] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载今日数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/80" />
          ))}
        </div>
        <div className="h-32 animate-pulse rounded-2xl bg-white/80" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl bg-white/80" />
          <div className="h-64 animate-pulse rounded-2xl bg-white/80" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl bg-rose-50/90 ring-1 ring-inset ring-rose-600/15 p-4 text-sm text-rose-700 flex items-center justify-between gap-3">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void load()}
          className="btn-secondary rounded-xl px-3.5 py-1.5 text-xs font-medium text-rose-700 shrink-0 cursor-pointer"
        >
          重试
        </button>
      </div>
    );
  }

  const stats = data!.stats;
  const todayOutOrders = data!.todayOutOrders ?? [];
  const lowStockItems = data!.lowStockItems ?? [];
  const recentOrders = data!.recentOrders ?? [];

  const todayUnpaid = Math.max(0, Number((stats.today_sales - stats.today_paid).toFixed(2)));
  const todayProfitColor = privacyMode
    ? 'text-[#1F2329]'
    : stats.today_profit > 0
    ? 'text-emerald-700'
    : stats.today_profit < 0
    ? 'text-rose-600'
    : 'text-[#1F2329]';

  const isEmptyShop = stats.active_item_count === 0;
  const isBrandNewShop = isEmptyShop && recentOrders.length === 0;
  const todoCount =
    lowStockItems.length +
    (stats.total_receivable > 0 ? 1 : 0) +
    (stats.total_payable > 0 ? 1 : 0);

  return (
    <div className="space-y-6">
      {/* 顶部问候与日期：极简留白，不堆砌数字 */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#1F2329]">
            {isEmptyShop ? `${getGreeting()}，先把货品录进库吧` : `${getGreeting()}，准备记点什么？`}
          </h1>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            {stats.today_date}
            <span className="mx-1.5 font-sans">·</span>
            <span className="font-sans">
              {isEmptyShop
                ? '货品库目前为空，点下方红色卡片边盘点边添加'
                : '选下面任意一项，点一下就开始'}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          title="刷新今日数据"
          className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">刷新</span>
        </button>
      </div>

      {/* 核心动作入口：首次空库时将「录入首批货品 / 盘点」设为唯一视觉重心，日常运营时「卖货出库」为主重心 */}
      <section aria-label="快捷开单入口" className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {isEmptyShop ? (
          <>
            {/* 空库主动作：录入首批货品（盘点建库） */}
            <button
              type="button"
              onClick={() => onStartOrder('ADJUST')}
              className="group relative flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-br from-[#EA584C] to-[#D9463B] p-5 text-left text-white shadow-[0_10px_24px_-8px_rgba(217,70,59,0.45)] hover:from-[#DF4B3F] hover:to-[#C83A30] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em]">录入首批货品</div>
                <div className="mt-1 text-xs text-white/85">边盘点边建档，支持连续录入</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/18 text-white transition-transform group-hover:translate-x-0.5">
                <SlidersHorizontal className="h-5 w-5" strokeWidth={2.2} />
              </div>
            </button>

            {/* 次动作：进货入库 */}
            <button
              type="button"
              onClick={() => onStartOrder('IN')}
              className="surface-card group flex items-center justify-between gap-4 p-5 text-left hover:shadow-[0_6px_22px_-4px_rgba(15,23,42,0.08)] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em] text-[#1F2329]">
                  进货入库
                </div>
                <div className="mt-1 text-xs text-slate-500">日常补货，自动算成本</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F6F9] text-slate-600 group-hover:bg-[#FFF2F0] group-hover:text-[#D9463B] transition-colors">
                <ArrowDownLeft className="h-5 w-5" strokeWidth={2} />
              </div>
            </button>

            {/* 次动作：卖货出库 */}
            <button
              type="button"
              onClick={() => onStartOrder('OUT')}
              className="surface-card group flex items-center justify-between gap-4 p-5 text-left hover:shadow-[0_6px_22px_-4px_rgba(15,23,42,0.08)] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em] text-[#1F2329]">
                  卖货出库
                </div>
                <div className="mt-1 text-xs text-slate-500">录好货品后，点这里快速收款</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F6F9] text-slate-600 group-hover:bg-[#FFF2F0] group-hover:text-[#D9463B] transition-colors">
                <ArrowUpRight className="h-5 w-5" strokeWidth={2} />
              </div>
            </button>
          </>
        ) : (
          <>
            {/* 主动作：卖货出库 */}
            <button
              type="button"
              onClick={() => onStartOrder('OUT')}
              className="group relative flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-br from-[#EA584C] to-[#D9463B] p-5 text-left text-white shadow-[0_10px_24px_-8px_rgba(217,70,59,0.45)] hover:from-[#DF4B3F] hover:to-[#C83A30] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em]">卖货出库</div>
                <div className="mt-1 text-xs text-white/85">选货收款，可打印小票</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/18 text-white transition-transform group-hover:translate-x-0.5">
                <ArrowUpRight className="h-5 w-5" strokeWidth={2.2} />
              </div>
            </button>

            {/* 次动作：进货入库 */}
            <button
              type="button"
              onClick={() => onStartOrder('IN')}
              className="surface-card group flex items-center justify-between gap-4 p-5 text-left hover:shadow-[0_6px_22px_-4px_rgba(15,23,42,0.08)] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em] text-[#1F2329]">
                  进货入库
                </div>
                <div className="mt-1 text-xs text-slate-500">日常补货，自动算成本</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F6F9] text-slate-600 group-hover:bg-[#FFF2F0] group-hover:text-[#D9463B] transition-colors">
                <ArrowDownLeft className="h-5 w-5" strokeWidth={2} />
              </div>
            </button>

            {/* 次动作：库存盘点 */}
            <button
              type="button"
              onClick={() => onStartOrder('ADJUST')}
              className="surface-card group flex items-center justify-between gap-4 p-5 text-left hover:shadow-[0_6px_22px_-4px_rgba(15,23,42,0.08)] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-base font-semibold tracking-[-0.01em] text-[#1F2329]">
                  库存盘点
                </div>
                <div className="mt-1 text-xs text-slate-500">核对实物，校正盈亏</div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F6F9] text-slate-600 group-hover:bg-[#FFF2F0] group-hover:text-[#D9463B] transition-colors">
                <SlidersHorizontal className="h-5 w-5" strokeWidth={2} />
              </div>
            </button>
          </>
        )}
      </section>

      {/* 今日收支轻卡片（仅保留今日 3 个核心数字；更多月度/货值指标默认收起，按需展开） */}
      <section className="surface-card overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-sm text-[#1F2329]">今日收支</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {stats.today_out_orders} 笔出库
                {stats.today_out_qty > 0 ? ` / ${formatNumber(stats.today_out_qty)} 件` : ''}
              </span>
              {privacyMode && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-slate-400">防窥已隐藏成本与利润</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-3">
              {todayOutOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTodayOrders((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#1F2329] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>今日明细</span>
                  {showTodayOrders ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMoreStats((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#D9463B] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{showMoreStats ? '收起经营统计' : '更多统计'}</span>
                {showMoreStats ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* 3 列舒展数字 */}
          <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <div className="text-xs text-slate-400">今日卖出</div>
              <div className="mt-1.5 font-mono tabular-nums text-2xl sm:text-[30px] leading-none font-semibold tracking-[-0.03em] text-[#1F2329]">
                {formatMoney(stats.today_sales)}
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {stats.today_out_orders === 0 ? (
                  '今天还没有卖货记录'
                ) : todayUnpaid > 0 ? (
                  <span>
                    已收{' '}
                    <span className="font-mono tabular-nums text-slate-600">
                      {formatMoney(stats.today_paid)}
                    </span>
                    <span className="mx-1.5">·</span>
                    <span className="text-rose-600 font-medium">
                      挂账 {formatMoney(todayUnpaid)}
                    </span>
                  </span>
                ) : (
                  '今日货款已全部结清'
                )}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-400">今日成本</div>
              <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl leading-none font-semibold tracking-[-0.03em] text-[#1F2329]">
                {formatMoney(stats.today_cost, privacyMode)}
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {privacyMode ? '已隐藏' : '按加权成本自动计算'}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>今日毛利</span>
                {!privacyMode && stats.today_sales > 0 && (
                  <span className="font-mono tabular-nums text-slate-500">
                    毛利率 {calcMarginPercent(stats.today_sales, stats.today_cost)}
                  </span>
                )}
              </div>
              <div
                className={`mt-1.5 font-mono tabular-nums text-xl sm:text-2xl leading-none font-semibold tracking-[-0.03em] ${todayProfitColor}`}
              >
                {formatMoney(stats.today_profit, privacyMode)}
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {privacyMode ? '已隐藏' : '卖出金额减去成本'}
              </div>
            </div>
          </div>
        </div>

        {/* 渐进展开：今日出库明细 */}
        {showTodayOrders && todayOutOrders.length > 0 && (
          <div className="border-t border-[#F1F2F6] bg-[#FAFBFD] divide-y divide-[#F1F2F6]">
            {todayOutOrders.map((ord) => (
              <button
                key={ord.id}
                type="button"
                onClick={() => onOpenOrderPrint(ord.id)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-xs hover:bg-[#F3F5F8] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-slate-400 shrink-0">
                    {ord.created_at.slice(11, 16)}
                  </span>
                  <span className="font-medium text-[#1F2329] truncate">
                    {ord.partner_name || '散客'}
                  </span>
                  {ord.total_qty !== undefined && (
                    <span className="hidden sm:inline text-slate-400 font-mono tabular-nums shrink-0">
                      {formatNumber(ord.total_qty)} 件
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <PaymentStatusBadge status={ord.payment_status} />
                  <span className="font-mono tabular-nums font-semibold text-[#1F2329]">
                    {formatMoney(ord.total_amount)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* 渐进展开：月度与总库存统计（平时收起，避免满屏数据压迫感） */}
        {showMoreStats && (
          <div className="border-t border-[#F1F2F6] bg-[#FAFBFD] px-5 py-4 sm:px-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
              <div>
                <div className="text-slate-400">本月卖出 ({stats.monthly_out_orders} 单)</div>
                <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#1F2329]">
                  {formatMoney(stats.monthly_sales)}
                </div>
                <div className="mt-0.5 text-slate-400">
                  毛利{' '}
                  <span className="font-mono tabular-nums text-emerald-700 font-medium">
                    {formatMoney(stats.monthly_profit, privacyMode)}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-slate-400">库存货品</div>
                <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#1F2329]">
                  {formatNumber(stats.active_item_count)} 种
                </div>
                <div className="mt-0.5 text-slate-400 font-mono tabular-nums">
                  共 {formatNumber(stats.total_qty)} 件
                </div>
              </div>

              <div>
                <div className="text-slate-400">库存总货值</div>
                <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#1F2329]">
                  {formatMoney(stats.total_stock_value, privacyMode)}
                </div>
                <div className="mt-0.5 text-slate-400">
                  {privacyMode ? '防窥已隐藏' : '按加权成本折算'}
                </div>
              </div>

              <div>
                <div className="text-slate-400">往来挂账</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-slate-400">应收</span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-rose-600">
                    {formatMoney(stats.total_receivable)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="text-slate-400">应付</span>
                  <span className="font-mono tabular-nums text-xs font-medium text-amber-700">
                    {formatMoney(stats.total_payable)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 下方双栏清单：左侧「今日待办」，右侧「最近记录」（像清单而非复杂报表） */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 左侧：今日待办（补货、收账、新手上手） */}
        <section className="surface-card overflow-hidden flex flex-col">
          <div className="surface-header flex items-center justify-between px-5 py-3.5">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-[#D9463B] shrink-0" strokeWidth={2} />
              <h2 className="text-sm font-semibold text-[#1F2329]">需要留意</h2>
              {todoCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {todoCount} 项
                </span>
              )}
            </div>
            {lowStockItems.length > 0 && (
              <button
                type="button"
                onClick={onGoInventoryAlert}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-400 hover:text-[#1F2329] transition-colors cursor-pointer"
              >
                全部货品 <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>

          {isBrandNewShop ? (
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-500">
                第一次用？按这两步就能轻松记账：
              </p>
              <button
                type="button"
                onClick={() => onStartOrder('ADJUST')}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-[#FAFBFD] hover:bg-[#FFF2F0]/60 px-4 py-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#1F2329]">
                    1. 盘点登记现在手头有的货
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    先把货品建档或录个期初库存，不用记成采购账
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#D9463B] shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => onStartOrder('OUT')}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-[#FAFBFD] hover:bg-[#F3F5F8] px-4 py-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#1F2329]">
                    2. 以后卖货直接点「卖货出库」
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    拼音搜货点几下，自动扣库存并算出今天赚了多少
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
              </button>
            </div>
          ) : todoCount === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center px-5">
              <CheckCircle2 className="h-8 w-8 text-emerald-500/75 mb-2.5" strokeWidth={1.65} />
              <p className="text-sm font-medium text-[#1F2329]">今天都很稳妥，没有待办提醒</p>
              <p className="mt-1 text-xs text-slate-400">
                库存充足，也没有未结清的挂账
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F2F6]">
              {/* 应收提醒 */}
              {stats.total_receivable > 0 && (
                <div className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#FAFBFD] transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                      <ReceiptText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#1F2329] truncate">
                        客户还有{' '}
                        <span className="font-mono tabular-nums font-semibold text-rose-600">
                          {formatMoney(stats.total_receivable)}
                        </span>{' '}
                        未结清
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">记得跟进收款核销</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoUnpaidOrders}
                    className="btn-secondary rounded-xl px-3 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    去收款
                  </button>
                </div>
              )}

              {/* 应付提醒 */}
              {stats.total_payable > 0 && (
                <div className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#FAFBFD] transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                      <ReceiptText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#1F2329] truncate">
                        待付供应商{' '}
                        <span className="font-mono tabular-nums font-semibold text-amber-700">
                          {formatMoney(stats.total_payable)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">可在单据账本里登记付款</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoUnpaidOrders}
                    className="btn-secondary rounded-xl px-3 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    去查看
                  </button>
                </div>
              )}

              {/* 低库存货品清单（最多展示 6 条，极简清单风格） */}
              {lowStockItems.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  onClick={() => onSelectItem(item.id)}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#FAFBFD] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        item.current_qty <= 0
                          ? 'bg-rose-50 text-rose-600'
                          : 'bg-amber-50 text-amber-600'
                      }`}
                    >
                      <AlertCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#1F2329] truncate">
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums truncate">
                        {item.current_qty <= 0 ? '已缺货' : `仅剩 ${formatNumber(item.current_qty)} ${item.unit}`}
                        <span className="mx-1.5 font-sans">·</span>
                        预警线 {formatNumber(item.min_stock)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickRestock(item);
                    }}
                    className="btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    补货
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 右侧：最近记录（清爽动态列表，点一下直接看单据/打印） */}
        <section className="surface-card overflow-hidden flex flex-col">
          <div className="surface-header flex items-center justify-between px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={2} />
              <h2 className="text-sm font-semibold text-[#1F2329]">最近记录</h2>
            </div>
            <button
              type="button"
              onClick={onGoUnpaidOrders}
              className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-400 hover:text-[#1F2329] transition-colors cursor-pointer"
            >
              全部账本 <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {recentOrders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center px-5">
              <p className="text-sm font-medium text-slate-600">还没有开过单</p>
              <p className="mt-1 text-xs text-slate-400">
                点上面任意快捷卡片记一笔，记录就会出现在这里
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F2F6]">
              {recentOrders.slice(0, 7).map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onOpenOrderPrint(ord.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#FAFBFD] transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <OrderTypeBadge type={ord.order_type} />
                      <span className="text-sm font-medium text-[#1F2329] truncate">
                        {ord.partner_name || (ord.order_type === 'OUT' ? '散客' : '默认')}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400 font-mono tabular-nums truncate">
                      {formatDateTime(ord.created_at)}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-sm font-semibold text-[#1F2329]">
                      {formatMoney(ord.total_amount, privacyMode && ord.order_type === 'IN')}
                    </div>
                    <div className="mt-0.5 flex justify-end">
                      <PaymentStatusBadge status={ord.payment_status} />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
