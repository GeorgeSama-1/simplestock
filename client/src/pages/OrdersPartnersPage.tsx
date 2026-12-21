import {
  CheckCircle2,
  CreditCard,
  Edit3,
  FileText,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { appToast } from '../components/AppToast';
import { OrderTypeBadge, PaymentStatusBadge } from '../components/StatusBadge';
import type {
  OrderType,
  Partner,
  PartnerType,
  PaymentStatus,
  StockOrder,
  StockOrderDetail,
} from '../types';
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  getMovementPricing,
} from '../utils/format';

interface OrdersPartnersPageProps {
  privacyMode: boolean;
  initialPaymentFilter?: PaymentStatus | 'ALL' | 'OPEN';
  initialPartnerId?: number | null;
  onClearExternalFilter?: () => void;
  onOpenPrintModal: (order: StockOrderDetail) => void;
}

export const OrdersPartnersPage: React.FC<OrdersPartnersPageProps> = ({
  privacyMode,
  initialPaymentFilter = 'ALL',
  initialPartnerId = null,
  onClearExternalFilter,
  onOpenPrintModal,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'partners'>('orders');

  // 单据筛选
  const [orders, setOrders] = useState<StockOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [orderTypeFilter, setOrderTypeFilter] = useState<OrderType | 'ALL'>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<PaymentStatus | 'ALL' | 'OPEN'>(
    initialPaymentFilter
  );
  const [partnerFilter, setPartnerFilter] = useState<string>(
    initialPartnerId ? String(initialPartnerId) : ''
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [orderQuery, setOrderQuery] = useState('');

  // 单据详情抽屉 & 核销
  const [selectedOrder, setSelectedOrder] = useState<StockOrderDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');

  // 往来单位管理
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerTypeFilter, setPartnerTypeFilter] = useState<PartnerType | 'ALL'>('ALL');
  const [partnerSearch, setPartnerSearch] = useState('');
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [showPartnerForm, setShowPartnerForm] = useState(false);
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<PartnerType>('CUSTOMER');
  const [pPhone, setPPhone] = useState('');
  const [pNote, setPNote] = useState('');
  const [pError, setPError] = useState('');

  useEffect(() => {
    setPaymentFilter(initialPaymentFilter);
    if (initialPartnerId) {
      setSubTab('orders');
      setPartnerFilter(String(initialPartnerId));
      onClearExternalFilter?.();
    }
  }, [initialPaymentFilter, initialPartnerId, onClearExternalFilter]);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const list = await api.getOrders({
        orderType: orderTypeFilter,
        paymentStatus: paymentFilter,
        partnerId: partnerFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        q: orderQuery || undefined,
      });
      setOrders(list);
    } finally {
      setLoadingOrders(false);
    }
  }, [orderTypeFilter, paymentFilter, partnerFilter, startDate, endDate, orderQuery]);

  const loadPartners = useCallback(async () => {
    const list = await api.getPartners({
      type: partnerTypeFilter,
      q: partnerSearch || undefined,
    });
    setPartners(list);
  }, [partnerTypeFilter, partnerSearch]);

  useEffect(() => {
    const t = setTimeout(() => void loadOrders(), 100);
    return () => clearTimeout(t);
  }, [loadOrders]);

  useEffect(() => {
    const t = setTimeout(() => void loadPartners(), 100);
    return () => clearTimeout(t);
  }, [loadPartners]);

  const openOrderDetail = async (id: number) => {
    setLoadingDetail(true);
    setPayError('');
    try {
      const detail = await api.getOrderDetail(id);
      setSelectedOrder(detail);
      const rem = Math.max(0, Number((detail.total_amount - detail.paid_amount).toFixed(2)));
      setPayAmount(rem > 0 ? String(rem) : '');
      setPayNote('');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handlePrintOrderById = async (id: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const detail = await api.getOrderDetail(id);
    onOpenPrintModal(detail);
  };

  const handleRecordPayment = async (amountToPay: number, customNote?: string) => {
    if (!selectedOrder) return;
    setPaySubmitting(true);
    setPayError('');
    try {
      const updated = await api.recordPayment(
        selectedOrder.id,
        amountToPay,
        customNote ?? payNote
      );
      setSelectedOrder(updated);
      const rem = Math.max(0, Number((updated.total_amount - updated.paid_amount).toFixed(2)));
      setPayAmount(rem > 0 ? String(rem) : '');
      setPayNote('');
      appToast.success(rem === 0 ? '该笔单据已全部结清' : `已核销 ${formatMoney(amountToPay)}`);
      void loadOrders();
      void loadPartners();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '核销失败';
      setPayError(msg);
      appToast.error(msg);
    } finally {
      setPaySubmitting(false);
    }
  };

  const openPartnerModal = (partner?: Partner) => {
    setPError('');
    if (partner) {
      setEditingPartner(partner);
      setPName(partner.name);
      setPType(partner.type);
      setPPhone(partner.phone);
      setPNote(partner.note);
    } else {
      setEditingPartner(null);
      setPName('');
      setPType('CUSTOMER');
      setPPhone('');
      setPNote('');
    }
    setShowPartnerForm(true);
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) {
      setPError('请输入往来单位名称');
      return;
    }
    try {
      if (editingPartner) {
        await api.updatePartner(editingPartner.id, {
          name: pName.trim(),
          type: pType,
          phone: pPhone.trim(),
          note: pNote.trim(),
        });
        appToast.success('往来单位已更新');
      } else {
        await api.createPartner({
          name: pName.trim(),
          type: pType,
          phone: pPhone.trim(),
          note: pNote.trim(),
        });
        appToast.success(`已添加「${pName.trim()}」`);
      }
      setShowPartnerForm(false);
      void loadPartners();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存失败';
      setPError(msg);
      appToast.error(msg);
    }
  };

  const handleDeletePartner = async (id: number) => {
    await api.deletePartner(id);
    appToast.info('已删除往来单位');
    void loadPartners();
  };

  const viewPartnerOrders = (partner: Partner) => {
    setPartnerFilter(String(partner.id));
    setPaymentFilter('ALL');
    setOrderTypeFilter('ALL');
    setSubTab('orders');
  };

  return (
    <div className="space-y-4">
      {/* 顶部双 Tab */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="segmented-track grid grid-cols-2 w-full sm:w-auto sm:inline-flex text-xs">
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[7px] px-4 py-1.5 font-medium transition-all cursor-pointer ${
              subTab === 'orders' ? 'segmented-btn-active' : 'segmented-btn-idle'
            }`}
          >
            <ReceiptText
              className={`h-3.5 w-3.5 shrink-0 ${
                subTab === 'orders' ? 'text-[#D9463B]' : 'text-slate-400'
              }`}
              strokeWidth={1.9}
            />
            单据列表
          </button>
          <button
            type="button"
            onClick={() => setSubTab('partners')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[7px] px-4 py-1.5 font-medium transition-all cursor-pointer ${
              subTab === 'partners' ? 'segmented-btn-active' : 'segmented-btn-idle'
            }`}
          >
            <Users
              className={`h-3.5 w-3.5 shrink-0 ${
                subTab === 'partners' ? 'text-[#D9463B]' : 'text-slate-400'
              }`}
              strokeWidth={1.9}
            />
            客户与供应商
          </button>
        </div>

        {subTab === 'partners' && (
          <button
            type="button"
            onClick={() => openPartnerModal()}
            className="btn-primary inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            新建往来单位
          </button>
        )}
      </div>

      {subTab === 'orders' ? (
        <>
          {/* 单据筛选栏（手机端结构化分层，桌面端紧凑流式） */}
          <div className="surface-toolbar flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center p-3">
            <div className="relative w-full md:flex-1 md:min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
                placeholder="搜单号、客户/供应商、商品名..."
                className="field-input w-full pl-8 pr-3 py-2 md:py-1.5 text-xs placeholder:text-slate-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 md:contents">
              <select
                value={orderTypeFilter}
                onChange={(e) => setOrderTypeFilter(e.target.value as OrderType | 'ALL')}
                className="field-input min-w-0 w-full md:w-auto px-2.5 py-2 md:py-1.5 text-xs"
              >
                <option value="ALL">全部类型</option>
                <option value="OUT">出库销售</option>
                <option value="IN">入库采购</option>
                <option value="ADJUST">盘点调整</option>
                <option value="TRANSFER">库内移库</option>
              </select>

              <select
                value={partnerFilter}
                onChange={(e) => setPartnerFilter(e.target.value)}
                className="field-input min-w-0 w-full md:w-auto md:max-w-[160px] px-2.5 py-2 md:py-1.5 text-xs"
              >
                <option value="">全部往来单位</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="segmented-track inline-flex w-full md:w-auto text-xs">
              {(
                [
                  { key: 'ALL', label: '全部状态' },
                  { key: 'OPEN', label: '未结清 / 挂账' },
                  { key: 'PAID', label: '已结清' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPaymentFilter(opt.key)}
                  className={`flex-1 md:flex-none rounded-[7px] px-2.5 py-1.5 md:py-1 font-medium transition-all whitespace-nowrap cursor-pointer ${
                    paymentFilter === opt.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] md:flex items-center gap-1.5 text-xs text-slate-500">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="field-input min-w-0 w-full md:w-auto px-2 py-1.5 md:py-1 text-xs font-mono"
              />
              <span className="text-center text-slate-400">至</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="field-input min-w-0 w-full md:w-auto px-2 py-1.5 md:py-1 text-xs font-mono"
              />
            </div>
          </div>

          {/* 单据列表（移动端卡片，PC 端表格） */}
          <div className="surface-card overflow-hidden">
            {loadingOrders && orders.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">加载单据列表...</div>
            ) : orders.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">
                没有符合条件的单据记录
              </div>
            ) : (
              <>
                {/* 移动端单据卡片 */}
                <div className="md:hidden divide-y divide-[#EEF0F4]">
                  {orders.map((ord) => {
                    const unpaid = Math.max(
                      0,
                      Number((ord.total_amount - ord.paid_amount).toFixed(2))
                    );
                    const maskPurchase = privacyMode && ord.order_type === 'IN';
                    return (
                      <div
                        key={ord.id}
                        onClick={() => void openOrderDetail(ord.id)}
                        className="p-3.5 active:bg-[#F8F9FB] space-y-2 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <OrderTypeBadge type={ord.order_type} />
                              <span className="text-sm font-medium text-[#111318] truncate">
                                {ord.partner_name || '散客 / 内部'}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {ord.order_no} · {formatDateTime(ord.created_at)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                              {formatMoney(ord.total_amount, maskPurchase)}
                            </div>
                            {(ord.order_type === 'IN' || ord.order_type === 'OUT') && unpaid > 0 && (
                              <div className="font-mono tabular-nums text-[11px] font-medium text-rose-600">
                                欠 {formatMoney(unpaid, maskPurchase)}
                              </div>
                            )}
                          </div>
                        </div>

                        {ord.note && (
                          <div className="text-[11px] text-slate-500 truncate">备注：{ord.note}</div>
                        )}

                        <div
                          className="flex items-center justify-between pt-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <PaymentStatusBadge status={ord.payment_status} />
                          <div className="inline-flex items-center gap-1.5">
                            {(ord.payment_status === 'UNPAID' ||
                              ord.payment_status === 'PARTIAL') && (
                              <button
                                type="button"
                                onClick={() => void openOrderDetail(ord.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-50/90 ring-1 ring-inset ring-amber-600/20 px-2.5 py-1.5 text-xs font-medium text-amber-800 active:bg-amber-100 whitespace-nowrap"
                              >
                                <CreditCard className="h-3 w-3" />
                                核销
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => void handlePrintOrderById(ord.id, e)}
                              className="btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
                            >
                              <Printer className="h-3 w-3" />
                              对账单
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 桌面端单据表格 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="surface-header text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left font-medium">单号 / 时间</th>
                        <th className="px-3 py-3 text-left font-medium">类型</th>
                        <th className="px-3 py-3 text-left font-medium">往来单位</th>
                        <th className="px-3 py-3 text-right font-medium">整单金额</th>
                        <th className="px-3 py-3 text-right font-medium">已收 / 已付</th>
                        <th className="px-3 py-3 text-right font-medium">尚欠余额</th>
                        <th className="px-3 py-3 text-center font-medium">状态</th>
                        <th className="px-4 py-3 text-right font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F4]">
                      {orders.map((ord) => {
                        const unpaid = Math.max(
                          0,
                          Number((ord.total_amount - ord.paid_amount).toFixed(2))
                        );
                        const maskPurchase = privacyMode && ord.order_type === 'IN';
                        return (
                          <tr
                            key={ord.id}
                            onClick={() => void openOrderDetail(ord.id)}
                            className="hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="font-mono font-medium text-[#111318]">
                                {ord.order_no}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                                {formatDateTime(ord.created_at)}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <OrderTypeBadge type={ord.order_type} />
                            </td>
                            <td className="px-3 py-3">
                              <div className="text-[#111318] font-medium">
                                {ord.partner_name || '散客 / 内部'}
                              </div>
                              {ord.note && (
                                <div className="text-[11px] text-slate-400 truncate max-w-[180px] mt-0.5">
                                  {ord.note}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-[#111318] whitespace-nowrap">
                              {formatMoney(ord.total_amount, maskPurchase)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {ord.order_type === 'IN' || ord.order_type === 'OUT'
                                ? formatMoney(ord.paid_amount, maskPurchase)
                                : '-'}
                            </td>
                            <td
                              className={`px-3 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                unpaid > 0 ? 'text-rose-600' : 'text-slate-400'
                              }`}
                            >
                              {ord.order_type === 'IN' || ord.order_type === 'OUT'
                                ? formatMoney(unpaid, maskPurchase)
                                : '-'}
                            </td>
                            <td className="px-3 py-3 text-center whitespace-nowrap">
                              <PaymentStatusBadge status={ord.payment_status} />
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                {(ord.payment_status === 'UNPAID' ||
                                  ord.payment_status === 'PARTIAL') && (
                                  <button
                                    type="button"
                                    onClick={() => void openOrderDetail(ord.id)}
                                    className="inline-flex items-center gap-1 rounded-md bg-amber-50/90 ring-1 ring-inset ring-amber-600/20 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100 transition-colors cursor-pointer"
                                  >
                                    <CreditCard className="h-3 w-3" />
                                    核销
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => void handlePrintOrderById(ord.id, e)}
                                  className="btn-secondary inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer"
                                >
                                  <Printer className="h-3 w-3 text-slate-500" />
                                  打印/导出
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        /* 客户与供应商 Tab */
        <>
          <div className="surface-toolbar flex flex-col gap-2.5 sm:flex-row sm:items-center p-3">
            <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
                placeholder="搜客户/供应商名称、拼音首字母、电话..."
                className="field-input w-full pl-8 pr-3 py-2 sm:py-1.5 text-xs placeholder:text-slate-400"
              />
            </div>
            <div className="segmented-track inline-flex w-full sm:w-auto text-xs">
              {(
                [
                  { key: 'ALL', label: '全部' },
                  { key: 'CUSTOMER', label: '客户' },
                  { key: 'SUPPLIER', label: '供应商' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPartnerTypeFilter(opt.key)}
                  className={`flex-1 sm:flex-none rounded-[7px] px-3 py-1.5 sm:py-1 font-medium transition-all cursor-pointer ${
                    partnerTypeFilter === opt.key ? 'segmented-btn-active' : 'segmented-btn-idle'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-card overflow-hidden">
            {partners.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">
                暂无往来单位，点击上方「新建往来单位」添加
              </div>
            ) : (
              <>
                {/* 移动端往来单位卡片列表 */}
                <div className="md:hidden divide-y divide-[#EEF0F4]">
                  {partners.map((p) => (
                    <div key={p.id} className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium text-[#111318] truncate">
                              {p.name}
                            </span>
                            <span className="rounded-md bg-slate-100 ring-1 ring-inset ring-slate-600/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 shrink-0">
                              {p.type === 'CUSTOMER'
                                ? '客户'
                                : p.type === 'SUPPLIER'
                                ? '供应商'
                                : '客/供'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            <span className="font-mono">{p.phone || '无电话'}</span>
                            {p.note ? ` · ${p.note}` : ''}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-xs text-slate-500 shrink-0">
                          {p.order_count} 单
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F6F7F9] ring-1 ring-inset ring-slate-900/5 px-3 py-2 text-xs">
                        <div>
                          <div className="text-[10px] text-slate-400">客户欠款 (应收)</div>
                          <div
                            className={`mt-0.5 font-mono tabular-nums font-semibold ${
                              p.receivable_amount > 0 ? 'text-rose-600' : 'text-slate-400'
                            }`}
                          >
                            {formatMoney(p.receivable_amount)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-400">供应商应付</div>
                          <div
                            className={`mt-0.5 font-mono tabular-nums font-semibold ${
                              p.payable_amount > 0 ? 'text-amber-700' : 'text-slate-400'
                            }`}
                          >
                            {formatMoney(p.payable_amount)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-0.5">
                        <button
                          type="button"
                          onClick={() => viewPartnerOrders(p)}
                          className="btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium"
                        >
                          <FileText className="h-3.5 w-3.5 text-slate-500" />
                          查看历史单据
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openPartnerModal(p)}
                            className="btn-secondary rounded-lg p-1.5 text-slate-500"
                            aria-label="编辑往来单位"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePartner(p.id)}
                            className="btn-secondary rounded-lg p-1.5 text-slate-500 active:text-rose-600"
                            aria-label="删除往来单位"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 桌面端往来单位表格 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="surface-header text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left font-medium">名称</th>
                        <th className="px-3 py-3 text-left font-medium">类型</th>
                        <th className="px-3 py-3 text-left font-medium">联系电话</th>
                        <th className="px-3 py-3 text-right font-medium">客户累计欠款 (应收)</th>
                        <th className="px-3 py-3 text-right font-medium">供应商累计应付</th>
                        <th className="px-3 py-3 text-right font-medium">历史单据</th>
                        <th className="px-4 py-3 text-right font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F4]">
                      {partners.map((p) => (
                        <tr key={p.id} className="hover:bg-[#F8F9FB] transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#111318]">{p.name}</div>
                            {p.note && <div className="text-[11px] text-slate-400 mt-0.5">{p.note}</div>}
                          </td>
                          <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                            {p.type === 'CUSTOMER'
                              ? '客户'
                              : p.type === 'SUPPLIER'
                              ? '供应商'
                              : '客户 / 供应商'}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                            {p.phone || '-'}
                          </td>
                          <td
                            className={`px-3 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              p.receivable_amount > 0 ? 'text-rose-600' : 'text-slate-400'
                            }`}
                          >
                            {formatMoney(p.receivable_amount)}
                          </td>
                          <td
                            className={`px-3 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              p.payable_amount > 0 ? 'text-amber-700' : 'text-slate-400'
                            }`}
                          >
                            {formatMoney(p.payable_amount)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                            {p.order_count} 单
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => viewPartnerOrders(p)}
                                className="btn-secondary inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer"
                              >
                                <FileText className="h-3 w-3 text-slate-500" />
                                历史单据
                              </button>
                              <button
                                type="button"
                                onClick={() => openPartnerModal(p)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#111318] transition-colors cursor-pointer"
                                title="编辑"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePartner(p.id)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                                title="删除"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* 单据详情与收付款核销抽屉（移动端原生底部抽屉） */}
      {(selectedOrder || loadingDetail) && (
        <div
          className="fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end bg-[#0F172A]/35 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setSelectedOrder(null)}
        >
          <aside
            className="animate-sheet-up md:animate-slide-in-right flex h-[90dvh] md:h-full w-full md:max-w-xl flex-col rounded-t-3xl md:rounded-none bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.14)] ring-1 ring-slate-900/8 pb-safe md:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="md:hidden flex justify-center pt-2.5 pb-0.5 bg-white rounded-t-3xl shrink-0">
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>
            {loadingDetail && !selectedOrder ? (
              <div className="p-8 text-center text-xs text-slate-400">加载单据详情...</div>
            ) : selectedOrder ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF2] bg-[#FAFBFC] px-4 py-3.5 sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-semibold text-[#111318]">
                        {selectedOrder.order_no}
                      </span>
                      <OrderTypeBadge type={selectedOrder.order_type} />
                      <PaymentStatusBadge status={selectedOrder.payment_status} />
                    </div>
                    <div className="mt-1 text-xs text-slate-500 truncate">
                      {selectedOrder.partner_name || '散客 / 内部'} ·{' '}
                      {formatDateTime(selectedOrder.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenPrintModal(selectedOrder)}
                      className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-slate-500" />
                      <span className="hidden sm:inline">打印 / PNG</span>
                      <span className="sm:hidden">对账单</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(null)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-[#111318] transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                  {/* 结算汇总与核销操作 */}
                  {(selectedOrder.order_type === 'OUT' || selectedOrder.order_type === 'IN') && (
                    <div className="rounded-xl bg-[#F6F7F9] ring-1 ring-inset ring-slate-900/6 p-4 space-y-3.5">
                      <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">整单金额</div>
                          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#111318]">
                            {formatMoney(
                              selectedOrder.total_amount,
                              privacyMode && selectedOrder.order_type === 'IN'
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">
                            已{selectedOrder.order_type === 'OUT' ? '收' : '付'}金额
                          </div>
                          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-emerald-700">
                            {formatMoney(
                              selectedOrder.paid_amount,
                              privacyMode && selectedOrder.order_type === 'IN'
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">尚欠余额</div>
                          <div className="mt-1 font-mono tabular-nums text-base font-semibold text-rose-600">
                            {formatMoney(
                              Math.max(
                                0,
                                selectedOrder.total_amount - selectedOrder.paid_amount
                              ),
                              privacyMode && selectedOrder.order_type === 'IN'
                            )}
                          </div>
                        </div>
                      </div>

                      {selectedOrder.payment_status !== 'PAID' && (
                        <div className="border-t border-[#E4E7EC] pt-3 space-y-2.5">
                          {payError && (
                            <div className="rounded-lg bg-rose-50 ring-1 ring-inset ring-rose-600/15 px-3 py-1.5 text-xs text-rose-700">
                              {payError}
                            </div>
                          )}
                          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              placeholder="本次核销金额"
                              className="field-input col-span-2 sm:w-32 px-2.5 py-2 sm:py-1.5 text-right font-mono tabular-nums text-xs"
                            />
                            <input
                              type="text"
                              value={payNote}
                              onChange={(e) => setPayNote(e.target.value)}
                              placeholder="收付款方式/备注（如微信转账）"
                              className="field-input col-span-2 sm:flex-1 sm:min-w-[140px] px-2.5 py-2 sm:py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              disabled={paySubmitting || !Number(payAmount)}
                              onClick={() => void handleRecordPayment(Number(payAmount))}
                              className="btn-primary rounded-lg px-3 py-2 sm:py-1.5 text-xs font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              记录核销
                            </button>
                            <button
                              type="button"
                              disabled={paySubmitting}
                              onClick={() =>
                                void handleRecordPayment(
                                  Math.max(
                                    0,
                                    Number(
                                      (
                                        selectedOrder.total_amount - selectedOrder.paid_amount
                                      ).toFixed(2)
                                    )
                                  ),
                                  payNote || '一键全额结清'
                                )
                              }
                              className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-50 ring-1 ring-inset ring-emerald-600/20 px-2.5 py-2 sm:py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              全额结清
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 明细表 */}
                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-[#111318]">商品明细</h3>
                    <div className="overflow-x-auto rounded-xl ring-1 ring-slate-900/7">
                      <table className="w-full text-xs">
                        <thead className="surface-header text-slate-500">
                          <tr>
                            <th className="px-3 py-2.5 text-left font-medium">品名 / 规格</th>
                            <th className="px-2.5 py-2.5 text-right font-medium">变动量</th>
                            <th className="px-2.5 py-2.5 text-right font-medium">单价</th>
                            <th className="px-3 py-2.5 text-right font-medium">小计</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF0F4]">
                          {selectedOrder.movements.map((m) => {
                            const mask = privacyMode && m.move_type === 'IN';
                            const mp = getMovementPricing(m);
                            return (
                              <tr key={m.id}>
                                <td className="px-3 py-2.5">
                                  <div className="font-medium text-[#111318]">{m.item_name}</div>
                                  <div className="text-[11px] text-slate-400">
                                    {m.spec || m.sku_code}
                                    {m.note ? ` · ${m.note}` : ''}
                                  </div>
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                                  <div>
                                    {m.qty_change > 0
                                      ? `+${formatNumber(m.qty_change)}`
                                      : formatNumber(m.qty_change)}{' '}
                                    {m.unit}
                                  </div>
                                  {mp.isBySubUnit && (
                                    <div className="text-[10px] text-slate-400">
                                      共 {formatNumber(Math.abs(m.qty_change) * mp.priceRatio)}{' '}
                                      {mp.priceUnit}
                                    </div>
                                  )}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-600">
                                  {formatMoney(m.unit_price, mask)}
                                  {!mask && mp.isBySubUnit ? `/${mp.priceUnit}` : ''}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#111318]">
                                  {formatMoney(m.line_amount, mask)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 核销历史记录 */}
                  {selectedOrder.payments.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-xs font-semibold text-[#111318]">
                        收付款核销流水 ({selectedOrder.payments.length})
                      </h3>
                      <div className="divide-y divide-[#EEF0F4] rounded-xl ring-1 ring-slate-900/7 overflow-hidden">
                        {selectedOrder.payments.map((pay) => (
                          <div
                            key={pay.id}
                            className="flex items-center justify-between px-3.5 py-2.5 text-xs bg-white"
                          >
                            <div>
                              <div className="font-medium text-[#111318]">{pay.note || '收付款核销'}</div>
                              <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                                {formatDateTime(pay.created_at)}
                              </div>
                            </div>
                            <div className="font-mono tabular-nums font-semibold text-emerald-700">
                              +{formatMoney(pay.amount)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </aside>
        </div>
      )}

      {/* 新建 / 编辑往来单位弹窗（移动端原生底部抽屉） */}
      {showPartnerForm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/35 backdrop-blur-[2px] sm:p-4 animate-fade-in"
          onClick={() => setShowPartnerForm(false)}
        >
          <div
            className="animate-sheet-up sm:animate-scale-in w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28),0_0_0_1px_rgba(15,23,42,0.08)] overflow-hidden pb-safe sm:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-white">
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>
            <div className="surface-header flex items-center justify-between px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[#111318]">
                {editingPartner ? '编辑往来单位' : '新建往来单位'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPartnerForm(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-[#111318] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePartner} className="p-5 space-y-4">
              {pError && (
                <div className="rounded-lg bg-rose-50 ring-1 ring-inset ring-rose-600/15 px-3 py-2 text-xs text-rose-700">
                  {pError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  名称 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="如：顺发粮油行"
                  className="field-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">类型</label>
                  <select
                    value={pType}
                    onChange={(e) => setPType(e.target.value as PartnerType)}
                    className="field-input w-full px-3 py-2 text-sm"
                  >
                    <option value="CUSTOMER">客户</option>
                    <option value="SUPPLIER">供应商</option>
                    <option value="BOTH">客户兼供应商</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">联系电话</label>
                  <input
                    type="text"
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    placeholder="手机 / 座机"
                    className="field-input w-full px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">备注</label>
                <input
                  type="text"
                  value={pNote}
                  onChange={(e) => setPNote(e.target.value)}
                  placeholder="地址、账期或送货偏好"
                  className="field-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF0F4]">
                <button
                  type="button"
                  onClick={() => setShowPartnerForm(false)}
                  className="btn-secondary rounded-lg px-4 py-1.5 text-xs font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="btn-primary rounded-lg px-4 py-1.5 text-xs font-medium cursor-pointer"
                >
                  保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
