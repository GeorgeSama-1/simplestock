import type { Item, OrderType, PaymentStatus, StockMovement } from '../types';

export function formatMoney(val: number, masked = false): string {
  if (masked) return '••••';
  const n = Number(val || 0);
  return `¥${n.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumber(val: number, maxDecimals = 2): string {
  const n = Number(val || 0);
  if (Number.isInteger(n)) return n.toLocaleString('zh-CN');
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatDateTime(str?: string): string {
  if (!str) return '-';
  return str.slice(0, 16);
}

export function formatSubUnit(item: Pick<Item, 'current_qty' | 'sub_unit' | 'unit_ratio'>): string {
  if (!item.sub_unit || !item.unit_ratio || item.unit_ratio <= 0) return '';
  const subQty = Number((item.current_qty * item.unit_ratio).toFixed(2));
  return `${formatNumber(subQty)} ${item.sub_unit}`;
}

export type PriceKind = 'sale' | 'cost' | 'wholesale';

export function hasSubUnitConversion(item: Pick<Item, 'sub_unit' | 'unit_ratio'>): boolean {
  return Boolean(item.sub_unit?.trim()) && item.unit_ratio > 0;
}

export function isPriceKindBySubUnit(
  item: Pick<
    Item,
    'sub_unit' | 'unit_ratio' | 'price_by_sub_unit' | 'cost_price_by_sub_unit' | 'wholesale_price_by_sub_unit'
  >,
  kind: PriceKind
): boolean {
  if (!hasSubUnitConversion(item)) return false;
  if (kind === 'cost') return item.cost_price_by_sub_unit === 1;
  if (kind === 'wholesale') return item.wholesale_price_by_sub_unit === 1;
  return item.price_by_sub_unit === 1;
}

export function getPriceKindUnit(
  item: Pick<
    Item,
    | 'unit'
    | 'sub_unit'
    | 'unit_ratio'
    | 'price_by_sub_unit'
    | 'cost_price_by_sub_unit'
    | 'wholesale_price_by_sub_unit'
  >,
  kind: PriceKind
): string {
  return isPriceKindBySubUnit(item, kind) ? item.sub_unit.trim() : item.unit;
}

export function getPriceKindRatio(
  item: Pick<
    Item,
    'sub_unit' | 'unit_ratio' | 'price_by_sub_unit' | 'cost_price_by_sub_unit' | 'wholesale_price_by_sub_unit'
  >,
  kind: PriceKind
): number {
  return isPriceKindBySubUnit(item, kind) ? item.unit_ratio : 1;
}

export function isPricedBySubUnit(
  item: Pick<Item, 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit'>
): boolean {
  return item.price_by_sub_unit === 1 && hasSubUnitConversion(item);
}

export function getPricingUnit(
  item: Pick<Item, 'unit' | 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit'>
): string {
  return isPricedBySubUnit(item) ? item.sub_unit.trim() : item.unit;
}

export function getPricingRatio(
  item: Pick<Item, 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit'>
): number {
  return isPricedBySubUnit(item) ? item.unit_ratio : 1;
}

export function getMovementPricing(
  m: Pick<StockMovement, 'unit' | 'price_unit' | 'price_ratio'>
): { priceUnit: string; priceRatio: number; isBySubUnit: boolean } {
  const priceUnit = m.price_unit?.trim() || m.unit || '';
  const priceRatio = m.price_ratio && m.price_ratio > 0 ? m.price_ratio : 1;
  const isBySubUnit = Boolean(m.price_unit?.trim() && m.unit && m.price_unit.trim() !== m.unit && priceRatio > 0);
  return { priceUnit, priceRatio, isBySubUnit };
}

export function getStockStatus(item: Pick<Item, 'current_qty' | 'min_stock'>): {
  label: string;
  tone: 'normal' | 'low' | 'out';
} {
  if (item.current_qty <= 0) {
    return { label: '缺货', tone: 'out' };
  }
  if (item.min_stock > 0 && item.current_qty <= item.min_stock) {
    return { label: '低库存', tone: 'low' };
  }
  return { label: '正常', tone: 'normal' };
}

export const ORDER_TYPE_META: Record<OrderType, { label: string; short: string; color: string }> = {
  OUT: {
    label: '出库销售',
    short: '出库',
    color: 'text-slate-800 bg-slate-100/90 ring-1 ring-inset ring-slate-600/15',
  },
  IN: {
    label: '入库采购',
    short: '入库',
    color: 'text-emerald-700 bg-emerald-50/90 ring-1 ring-inset ring-emerald-600/20',
  },
  ADJUST: {
    label: '盘点调整',
    short: '盘点',
    color: 'text-amber-800 bg-amber-50/90 ring-1 ring-inset ring-amber-600/20',
  },
  TRANSFER: {
    label: '库内移库',
    short: '移库',
    color: 'text-sky-700 bg-sky-50/90 ring-1 ring-inset ring-sky-600/20',
  },
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; className: string }
> = {
  PAID: {
    label: '已结清',
    className: 'bg-slate-100/80 text-slate-600 ring-1 ring-inset ring-slate-500/15',
  },
  PARTIAL: {
    label: '部分结清',
    className: 'bg-amber-50/90 text-amber-800 ring-1 ring-inset ring-amber-600/20',
  },
  UNPAID: {
    label: '挂账未结',
    className: 'bg-rose-50/90 text-rose-700 ring-1 ring-inset ring-rose-600/20',
  },
  NONE: {
    label: '无需结算',
    className: 'bg-slate-50 text-slate-400 ring-1 ring-inset ring-slate-400/15',
  },
};

export function calcMarginPercent(salePrice: number, costPrice: number): string {
  if (salePrice <= 0) return '0.0%';
  const margin = ((salePrice - costPrice) / salePrice) * 100;
  return `${margin.toFixed(1)}%`;
}

export function calcItemMarginPercent(
  item: Pick<
    Item,
    | 'sale_price'
    | 'cost_price'
    | 'sub_unit'
    | 'unit_ratio'
    | 'price_by_sub_unit'
    | 'cost_price_by_sub_unit'
    | 'wholesale_price_by_sub_unit'
  >
): string {
  const salePerMain = item.sale_price * getPriceKindRatio(item, 'sale');
  const costPerMain = item.cost_price * getPriceKindRatio(item, 'cost');
  return calcMarginPercent(salePerMain, costPerMain);
}
