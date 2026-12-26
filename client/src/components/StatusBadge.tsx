import React from 'react';
import type { OrderTag, OrderType, PaymentStatus } from '../types';
import { ORDER_TYPE_META, PAYMENT_STATUS_META } from '../utils/format';

export const StockStatusBadge: React.FC<{ currentQty: number; minStock: number }> = ({
  currentQty,
  minStock,
}) => {
  if (currentQty <= 0) {
    return (
      <span className="inline-flex items-center rounded-md bg-rose-50/90 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 whitespace-nowrap">
        缺货
      </span>
    );
  }
  if (minStock > 0 && currentQty <= minStock) {
    return (
      <span className="inline-flex items-center rounded-md bg-amber-50/90 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20 whitespace-nowrap">
        低库存
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-emerald-50/90 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 whitespace-nowrap">
      正常
    </span>
  );
};

export const PaymentStatusBadge: React.FC<{ status: PaymentStatus; isVoided?: number }> = ({
  status,
  isVoided,
}) => {
  if (isVoided === 1) {
    return (
      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-slate-400/25 whitespace-nowrap">
        已作废
      </span>
    );
  }
  const meta = PAYMENT_STATUS_META[status] || PAYMENT_STATUS_META.NONE;
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.className}`}
    >
      {meta.label}
    </span>
  );
};

export const OrderTypeBadge: React.FC<{
  type: OrderType;
  orderTag?: OrderTag;
  isVoided?: number;
}> = ({ type, orderTag, isVoided }) => {
  if (orderTag === 'SALES_RETURN') {
    return (
      <span className="inline-flex items-center rounded-md bg-orange-50/90 px-2 py-0.5 text-[11px] font-medium text-orange-700 ring-1 ring-inset ring-orange-600/20 whitespace-nowrap">
        销退
      </span>
    );
  }
  if (orderTag === 'PURCHASE_RETURN') {
    return (
      <span className="inline-flex items-center rounded-md bg-violet-50/90 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-600/20 whitespace-nowrap">
        采退
      </span>
    );
  }
  if (orderTag === 'VOID_REVERSAL') {
    return (
      <span className="inline-flex items-center rounded-md bg-rose-50/90 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 whitespace-nowrap">
        红冲
      </span>
    );
  }
  const meta = ORDER_TYPE_META[type];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span
        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
          isVoided === 1
            ? 'bg-slate-100 text-slate-400 ring-1 ring-inset ring-slate-300/60 line-through'
            : meta.color
        }`}
      >
        {meta.short}
      </span>
    </span>
  );
};
