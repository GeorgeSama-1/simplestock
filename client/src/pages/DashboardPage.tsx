import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  HardDriveDownload,
  Plus,
  ReceiptText,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { OrderTypeBadge, PaymentStatusBadge } from '../components/StatusBadge';
import type { DashboardData, Item, OrderType, ReportSummary } from '../types';
import { calcMarginPercent, formatDateTime, formatMoney, formatNumber } from '../utils/format';

interface DashboardPageProps {
  privacyMode: boolean;
  onGoInventoryAlert: () => void;
  onGoAllOrders: () => void;
  onGoUnpaidOrders: (orderType?: 'OUT' | 'IN') => void;
  onGoBackup: () => void;
  onQuickRestock: (item: Item) => void;
  onStartOrder: (mode: OrderType) => void;
  onOpenOrderPrint: (orderId: number) => void;
  onSelectItem: (itemId: number) => void;
}

type ReportPreset = 'this_month' | 'last_month' | 'last_7d' | 'last_30d' | 'custom';

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getPresetRange(preset: Exclude<ReportPreset, 'custom'>): { start: string; end: string } {
  const now = new Date();
  const today = toYmd(now);
  if (preset === 'this_month') {
    return { start: toYmd(new Date(now.getFullYear(), now.getMonth(), 1)), end: today };
  }
  if (preset === 'last_month') {
    return {
      start: toYmd(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      end: toYmd(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  if (preset === 'last_7d') {
    return { start: toYmd(new Date(now.getTime() - 6 * 24 * 3600 * 1000)), end: today };
  }
  return { start: toYmd(new Date(now.getTime() - 29 * 24 * 3600 * 1000)), end: today };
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
  onGoAllOrders,
  onGoUnpaidOrders,
  onGoBackup,
  onQuickRestock,
  onStartOrder,
  onOpenOrderPrint,
  onSelectItem,
}) => {
  const [viewMode, setViewMode] = useState<'today' | 'reports'>('today');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showTodayOrders, setShowTodayOrders] = useState(false);
  const [showMoreStats, setShowMoreStats] = useState(false);
  const [backupBannerDismissed, setBackupBannerDismissed] = useState(false);

  // 经营报表状态
  const [reportPreset, setReportPreset] = useState<ReportPreset>('this_month');
  const [reportStart, setReportStart] = useState(() => getPresetRange('this_month').start);
  const [reportEnd, setReportEnd] = useState(() => getPresetRange('this_month').end);
  const [reportData, setReportData] = useState<ReportSummary | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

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

  const loadReport = useCallback(async () => {
    setReportLoading(true);
    setReportError('');
    try {
      const res = await api.getReportSummary({ startDate: reportStart, endDate: reportEnd });
      setReportData(res);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : '加载经营报表失败');
    } finally {
      setReportLoading(false);
    }
  }, [reportStart, reportEnd]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (viewMode === 'reports') {
      void loadReport();
    }
  }, [viewMode, loadReport]);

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
  const backupMeta = data!.backup;

  const showBackupReminder =
    !backupBannerDismissed &&
    stats.active_item_count > 0 &&
    backupMeta !== undefined &&
    (backupMeta.days_since_backup === null || backupMeta.days_since_backup >= 7);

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

  const applyReportPreset = (p: Exclude<ReportPreset, 'custom'>) => {
    setReportPreset(p);
    const r = getPresetRange(p);
    setReportStart(r.start);
    setReportEnd(r.end);
  };

  const maxDailySales = reportData
    ? Math.max(1, ...reportData.daily_trend.map((d) => Math.max(d.sales, 0)))
    : 1;

  return (
    <div className="space-y-6">
      {/* 顶部问候 + 概览/报表切换 + 刷新 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#1F2329]">
            {viewMode === 'reports'
              ? '经营分析报表'
              : isEmptyShop
                ? `${getGreeting()}，先把货品录进库吧`
                : `${getGreeting()}，准备记点什么？`}
          </h1>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            {stats.today_date}
            <span className="mx-1.5 font-sans">·</span>
            <span className="font-sans">
              {viewMode === 'reports'
                ? '按时间区间统计净销售额、毛利趋势、热销货品与客户排行'
                : isEmptyShop
                  ? '货品库目前为空，点下方红色卡片边盘点边添加'
                  : '选下面任意一项，点一下就开始'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="segmented-track inline-flex text-xs">
            <button
              type="button"
              onClick={() => setViewMode('today')}
              className={`px-3 py-1 font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'today' ? 'segmented-btn-active' : 'segmented-btn-idle'
              }`}
            >
              今日概览
            </button>
            <button
              type="button"
              onClick={() => setViewMode('reports')}
              className={`inline-flex items-center gap-1 px-3 py-1 font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'reports' ? 'segmented-btn-active' : 'segmented-btn-idle'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              经营报表
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (viewMode === 'reports') {
                void loadReport();
              } else {
                void load();
              }
            }}
            disabled={viewMode === 'reports' ? reportLoading : loading}
            title="刷新数据"
            className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${(viewMode === 'reports' ? reportLoading : loading) ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </div>

      {/* 长期未备份提醒条 */}
      {showBackupReminder && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50/90 ring-1 ring-inset ring-amber-600/20 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDriveDownload className="h-4 w-4 text-amber-600 shrink-0" />
            <span className="leading-relaxed">
              {backupMeta.days_since_backup === null
                ? '您尚未导出过本地数据备份，建议定期下载 .db 文件留存，防止设备故障丢失账本。'
                : `距离上次手动备份已过去 ${backupMeta.days_since_backup} 天，建议及时导出最新账本备份。`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onGoBackup}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              去备份
            </button>
            <button
              type="button"
              onClick={() => setBackupBannerDismissed(true)}
              className="rounded-lg p-1 text-amber-600/70 hover:bg-amber-100 hover:text-amber-800 cursor-pointer"
              aria-label="暂时关闭提醒"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {viewMode === 'reports' ? (
        /* ==================== 经营报表视图 ==================== */
        <div className="space-y-5">
          {/* 区间选择条 */}
          <div className="surface-toolbar flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="segmented-track inline-flex text-xs">
              {(
                [
                  ['this_month', '本月'],
                  ['last_month', '上月'],
                  ['last_7d', '近7天'],
                  ['last_30d', '近30天'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyReportPreset(key)}
                  className={`px-3 py-1 font-medium whitespace-nowrap cursor-pointer ${
                    reportPreset === key ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <input
                type="date"
                value={reportStart}
                onChange={(e) => {
                  setReportPreset('custom');
                  setReportStart(e.target.value);
                }}
                className="field-input px-2.5 py-1.5 text-xs font-mono"
              />
              <span>至</span>
              <input
                type="date"
                value={reportEnd}
                onChange={(e) => {
                  setReportPreset('custom');
                  setReportEnd(e.target.value);
                }}
                className="field-input px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          {reportError && (
            <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {reportError}
            </div>
          )}

          {reportLoading && !reportData ? (
            <div className="surface-card p-12 text-center text-xs text-slate-400">
              正在汇总经营报表...
            </div>
          ) : reportData ? (
            <>
              {/* 4 项核心经营指标 */}
              <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <div className="surface-card p-4 sm:p-5">
                  <div className="text-xs text-slate-400">净销售额 ({reportData.summary.out_orders} 单)</div>
                  <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#1F2329]">
                    {formatMoney(reportData.summary.net_sales)}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    {reportData.summary.return_total > 0
                      ? `已扣销退 ${formatMoney(reportData.summary.return_total)} (${reportData.summary.return_orders}单)`
                      : '区间内无销售退货'}
                  </div>
                </div>

                <div className="surface-card p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span>净毛利</span>
                    {!privacyMode && reportData.summary.net_sales > 0 && (
                      <span className="font-mono tabular-nums text-emerald-700 font-medium">
                        {calcMarginPercent(reportData.summary.net_sales, reportData.summary.net_cost)}
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-semibold ${
                      privacyMode
                        ? 'text-[#1F2329]'
                        : reportData.summary.net_profit >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                    }`}
                  >
                    {formatMoney(reportData.summary.net_profit, privacyMode)}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    {privacyMode
                      ? '防窥已隐藏成本与毛利'
                      : `销售成本 ${formatMoney(reportData.summary.net_cost)}`}
                  </div>
                </div>

                <div className="surface-card p-4 sm:p-5">
                  <div className="text-xs text-slate-400">采购入库 ({reportData.summary.in_orders} 单)</div>
                  <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#1F2329]">
                    {formatMoney(reportData.summary.in_total, privacyMode)}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400">
                    {privacyMode ? '防窥已隐藏采购额' : '区间内有效采购入库总额'}
                  </div>
                </div>

                <div className="surface-card p-4 sm:p-5">
                  <div className="text-xs text-slate-400">回款 / 挂账情况</div>
                  <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#1F2329]">
                    {formatMoney(reportData.summary.collected_total)}
                  </div>
                  <div className="mt-1.5 text-[11px] font-mono tabular-nums">
                    <span className="text-slate-400">同期未结 </span>
                    <span
                      className={
                        reportData.summary.unpaid_added > 0
                          ? 'text-rose-600 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {formatMoney(reportData.summary.unpaid_added)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 每日销售与毛利趋势图 */}
              <section className="surface-card overflow-hidden">
                <div className="surface-header flex items-center justify-between px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-[#D9463B]" />
                    <h2 className="text-sm font-semibold text-[#1F2329]">每日净销售趋势</h2>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-[#D9463B]" />
                      净销售额
                    </span>
                    {!privacyMode && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm bg-emerald-500" />
                        毛利
                      </span>
                    )}
                  </div>
                </div>

                {reportData.daily_trend.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    所选区间内暂无有效销售记录
                  </div>
                ) : (
                  <div className="p-5 overflow-x-auto">
                    <div className="flex items-end gap-2 min-w-[420px] h-44 pt-4">
                      {reportData.daily_trend.map((d) => {
                        const salesPct = Math.max(4, Math.round((Math.max(d.sales, 0) / maxDailySales) * 100));
                        const profitPct =
                          !privacyMode && d.profit > 0
                            ? Math.max(3, Math.round((d.profit / maxDailySales) * 100))
                            : 0;
                        return (
                          <div
                            key={d.date}
                            title={`${d.date}：净销售 ${formatMoney(d.sales)}${
                              privacyMode ? '' : ` / 毛利 ${formatMoney(d.profit)}`
                            }（${d.orders} 单）`}
                            className="flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1.5 group"
                          >
                            <div className="w-full flex items-end justify-center gap-0.5 flex-1">
                              <div
                                style={{ height: `${salesPct}%` }}
                                className="w-3 sm:w-3.5 rounded-t bg-[#D9463B]/85 group-hover:bg-[#D9463B] transition-all"
                              />
                              {!privacyMode && (
                                <div
                                  style={{ height: `${profitPct}%` }}
                                  className="w-2 sm:w-2.5 rounded-t bg-emerald-500/80 group-hover:bg-emerald-600 transition-all"
                                />
                              )}
                            </div>
                            <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                              {d.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* 双栏排行：热销货品 Top 10 + 活跃客户 Top 10 */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="surface-card overflow-hidden">
                  <div className="surface-header px-5 py-3.5 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#1F2329]">热销货品 Top 10</h2>
                    <span className="text-[11px] text-slate-400">按净销售额排序</span>
                  </div>
                  {reportData.top_items.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">暂无货品销售数据</div>
                  ) : (
                    <div className="divide-y divide-[#F1F2F6]">
                      {reportData.top_items.map((it, idx) => (
                        <button
                          key={it.item_id}
                          type="button"
                          onClick={() => onSelectItem(it.item_id)}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-xs hover:bg-[#FAFBFD] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold ${
                                idx < 3
                                  ? 'bg-[#FFF2F0] text-[#C8382E]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium text-[#1F2329] truncate">{it.item_name}</div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                售出 {formatNumber(it.total_qty)} {it.unit}
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-semibold text-[#1F2329]">
                              {formatMoney(it.total_sales)}
                            </div>
                            {!privacyMode && (
                              <div className="text-[11px] text-emerald-700">
                                毛利 {formatMoney(it.total_profit)}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="surface-card overflow-hidden">
                  <div className="surface-header px-5 py-3.5 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#1F2329]">活跃客户 Top 10</h2>
                    <span className="text-[11px] text-slate-400">按净成交额排序</span>
                  </div>
                  {reportData.top_customers.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">暂无客户成交数据</div>
                  ) : (
                    <div className="divide-y divide-[#F1F2F6]">
                      {reportData.top_customers.map((cust, idx) => (
                        <div
                          key={`${cust.partner_id ?? 'walkin'}-${cust.partner_name}`}
                          className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold ${
                                idx < 3
                                  ? 'bg-[#FFF2F0] text-[#C8382E]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium text-[#1F2329] truncate">
                                {cust.partner_name}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                {cust.order_count} 笔订单
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-semibold text-[#1F2329]">
                              {formatMoney(cust.total_sales)}
                            </div>
                            {cust.unpaid_amount > 0 && (
                              <div className="text-[11px] text-rose-600">
                                同期未结 {formatMoney(cust.unpaid_amount)}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          ) : null}
        </div>
      ) : (
        /* ==================== 今日概览视图 ==================== */
        <>
          {/* 核心动作入口 */}
          <section aria-label="快捷开单入口" className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {isEmptyShop ? (
              <>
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

          {/* 今日收支轻卡片 */}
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

              <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-3">
                <div className="col-span-2 sm:col-span-1">
                  <div className="text-xs text-slate-400">今日净卖</div>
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
                    {privacyMode ? '已隐藏' : '净卖出金额减去成本'}
                  </div>
                </div>
              </div>
            </div>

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
                      <PaymentStatusBadge status={ord.payment_status} isVoided={ord.is_voided} />
                      <span className="font-mono tabular-nums font-semibold text-[#1F2329]">
                        {formatMoney(ord.total_amount)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {showMoreStats && (
              <div className="border-t border-[#F1F2F6] bg-[#FAFBFD] px-5 py-4 sm:px-6">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
                  <div>
                    <div className="text-slate-400">本月净卖 ({stats.monthly_out_orders} 单)</div>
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

          {/* 下方双栏清单 */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* 左侧：需要留意 */}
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
                  <p className="text-xs text-slate-500">第一次用？按这两步就能轻松记账：</p>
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
                  <p className="mt-1 text-xs text-slate-400">库存充足，也没有未结清的挂账</p>
                </div>
              ) : (
                <div className="divide-y divide-[#F1F2F6]">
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
                        onClick={() => onGoUnpaidOrders('OUT')}
                        className="btn-secondary rounded-xl px-3 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        去收款
                      </button>
                    </div>
                  )}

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
                        onClick={() => onGoUnpaidOrders('IN')}
                        className="btn-secondary rounded-xl px-3 py-1.5 text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        去付款
                      </button>
                    </div>
                  )}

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
                            {item.current_qty <= 0
                              ? '已缺货'
                              : `仅剩 ${formatNumber(item.current_qty)} ${item.unit}`}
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

            {/* 右侧：最近记录 */}
            <section className="surface-card overflow-hidden flex flex-col">
              <div className="surface-header flex items-center justify-between px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-slate-400 shrink-0" strokeWidth={2} />
                  <h2 className="text-sm font-semibold text-[#1F2329]">最近记录</h2>
                </div>
                <button
                  type="button"
                  onClick={onGoAllOrders}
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
                      className={`flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#FAFBFD] transition-colors cursor-pointer ${
                        ord.is_voided === 1 ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <OrderTypeBadge
                            type={ord.order_type}
                            orderTag={ord.order_tag}
                            isVoided={ord.is_voided}
                          />
                          <span className="text-sm font-medium text-[#1F2329] truncate">
                            {ord.partner_name || (ord.order_type === 'OUT' ? '散客' : '默认')}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400 font-mono tabular-nums truncate">
                          {formatDateTime(ord.created_at)}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono tabular-nums text-sm font-semibold text-[#1F2329] ${
                            ord.is_voided === 1 ? 'line-through text-slate-400' : ''
                          }`}
                        >
                          {formatMoney(ord.total_amount, privacyMode && ord.order_type === 'IN')}
                        </div>
                        <div className="mt-0.5 flex justify-end">
                          <PaymentStatusBadge
                            status={ord.payment_status}
                            isVoided={ord.is_voided}
                          />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
