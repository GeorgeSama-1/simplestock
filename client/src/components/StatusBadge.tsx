import React from 'react';
import type { OrderType, PaymentStatus } from '../types';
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

export const PaymentStatusBadge: React.FC<{ status: PaymentStatus }> = ({ status }) => {
  const meta = PAYMENT_STATUS_META[status] || PAYMENT_STATUS_META.NONE;
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.className}`}
    >
      {meta.label}
    </span>
  );
};

export const OrderTypeBadge: React.FC<{ type: OrderType }> = ({ type }) => {
  const meta = ORDER_TYPE_META[type];
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.color}`}
    >
      {meta.short}
    </span>
  );
};
