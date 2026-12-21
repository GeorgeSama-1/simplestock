export type PartnerType = 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
export type OrderType = 'IN' | 'OUT' | 'ADJUST' | 'TRANSFER';
export type PaymentStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'NONE';

export interface Location {
  id: number;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
  item_count?: number;
  total_qty?: number;
}

export interface Partner {
  id: number;
  name: string;
  type: PartnerType;
  phone: string;
  pinyin_full: string;
  pinyin_initials: string;
  note: string;
  created_at: string;
  receivable_amount?: number; // 客户待收欠款
  payable_amount?: number; // 供应商待付欠款
  order_count?: number;
}

export interface Item {
  id: number;
  sku_code: string;
  name: string;
  pinyin_full: string;
  pinyin_initials: string;
  category: string;
  spec: string;
  unit: string;
  sub_unit: string;
  unit_ratio: number;
  price_by_sub_unit: number;
  cost_price_by_sub_unit: number;
  wholesale_price_by_sub_unit: number;
  cost_price: number;
  sale_price: number;
  wholesale_price: number;
  current_qty: number;
  min_stock: number;
  location_id: number | null;
  location_name?: string | null;
  note: string;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

export interface StockOrder {
  id: number;
  order_no: string;
  order_type: OrderType;
  partner_id: number | null;
  partner_name: string;
  total_amount: number;
  paid_amount: number;
  payment_status: PaymentStatus;
  note: string;
  created_at: string;
  item_count?: number;
  total_qty?: number;
}

export interface StockMovement {
  id: number;
  order_id: number | null;
  order_no?: string | null;
  item_id: number;
  item_name?: string;
  sku_code?: string;
  spec?: string;
  unit?: string;
  move_type: OrderType;
  qty_change: number;
  balance_after: number;
  unit_price: number;
  price_unit?: string;
  price_ratio?: number;
  cost_snapshot: number;
  line_amount: number;
  location_id: number | null;
  location_name?: string | null;
  batch_no: string;
  partner_name: string;
  note: string;
  created_at: string;
}

export interface PaymentRecord {
  id: number;
  order_id: number;
  amount: number;
  note: string;
  created_at: string;
}

export interface StockOrderDetail extends StockOrder {
  movements: StockMovement[];
  payments: PaymentRecord[];
}

export interface AppSettings {
  shop_name: string;
  shop_phone: string;
  shop_address: string;
  order_footer_note: string;
}
