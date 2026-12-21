import type { DatabaseManager } from '../db/database.ts';
import type { OrderType, PaymentStatus, StockOrder } from './types.ts';

export interface OrderFilter {
  orderType?: OrderType | 'ALL';
  paymentStatus?: PaymentStatus | 'ALL' | 'OPEN';
  partnerId?: number;
  startDate?: string;
  endDate?: string;
  q?: string;
  limit?: number;
}

export interface CreateOrderRecord {
  order_no: string;
  order_type: OrderType;
  partner_id: number | null;
  partner_name: string;
  total_amount: number;
  paid_amount: number;
  payment_status: PaymentStatus;
  note: string;
  created_at?: string;
}

export class OrderRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  getNextOrderNo(orderType: OrderType, dateStr?: string): string {
    const db = this.dbManager.getConnection();
    const now = new Date();
    const ymd = dateStr
      ? dateStr.replace(/-/g, '').slice(0, 8)
      : `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
          now.getDate()
        ).padStart(2, '0')}`;
    const prefix = `${orderType}-${ymd}-`;
    const rows = db
      .prepare('SELECT order_no FROM stock_orders WHERE order_no LIKE ?')
      .all(`${prefix}%`) as Array<{ order_no: string }>;

    let maxSeq = 0;
    for (const r of rows) {
      const seqStr = r.order_no.slice(prefix.length);
      const n = Number.parseInt(seqStr, 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  create(record: CreateOrderRecord): StockOrder {
    const db = this.dbManager.getConnection();
    const res = record.created_at
      ? db
          .prepare(
            `
            INSERT INTO stock_orders (
              order_no, order_type, partner_id, partner_name,
              total_amount, paid_amount, payment_status, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_no,
            record.order_type,
            record.partner_id,
            record.partner_name,
            record.total_amount,
            record.paid_amount,
            record.payment_status,
            record.note,
            record.created_at
          )
      : db
          .prepare(
            `
            INSERT INTO stock_orders (
              order_no, order_type, partner_id, partner_name,
              total_amount, paid_amount, payment_status, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_no,
            record.order_type,
            record.partner_id,
            record.partner_name,
            record.total_amount,
            record.paid_amount,
            record.payment_status,
            record.note
          );

    return this.findById(Number(res.lastInsertRowid))!;
  }

  findById(id: number): StockOrder | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT * FROM stock_orders WHERE id = ?')
      .get(id) as unknown as StockOrder | undefined;
    return row ?? null;
  }

  findAll(filter: OrderFilter = {}): StockOrder[] {
    const db = this.dbManager.getConnection();
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.orderType && filter.orderType !== 'ALL') {
      clauses.push('o.order_type = ?');
      params.push(filter.orderType);
    }

    if (filter.paymentStatus && filter.paymentStatus !== 'ALL') {
      if (filter.paymentStatus === 'OPEN') {
        clauses.push("o.payment_status IN ('UNPAID', 'PARTIAL')");
      } else {
        clauses.push('o.payment_status = ?');
        params.push(filter.paymentStatus);
      }
    }

    if (filter.partnerId !== undefined && !Number.isNaN(filter.partnerId)) {
      clauses.push('o.partner_id = ?');
      params.push(filter.partnerId);
    }

    if (filter.startDate && filter.startDate.trim()) {
      clauses.push('o.created_at >= ?');
      params.push(`${filter.startDate.trim()} 00:00:00`);
    }

    if (filter.endDate && filter.endDate.trim()) {
      clauses.push('o.created_at <= ?');
      params.push(`${filter.endDate.trim()} 23:59:59`);
    }

    if (filter.q && filter.q.trim()) {
      const kw = `%${filter.q.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(o.order_no) LIKE ? OR LOWER(o.partner_name) LIKE ? OR LOWER(o.note) LIKE ? OR EXISTS (
          SELECT 1 FROM stock_movements m
          JOIN items i ON i.id = m.item_id
          WHERE m.order_id = o.id
            AND (LOWER(i.name) LIKE ? OR i.pinyin_full LIKE ? OR i.pinyin_initials LIKE ?)
        ))`
      );
      params.push(kw, kw, kw, kw, kw, kw);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = filter.limit ? `LIMIT ${Math.max(1, Math.min(500, filter.limit))}` : 'LIMIT 300';

    return db
      .prepare(
        `
        SELECT
          o.*,
          (SELECT COUNT(*) FROM stock_movements m WHERE m.order_id = o.id) AS item_count,
          COALESCE((SELECT SUM(ABS(m.qty_change)) FROM stock_movements m WHERE m.order_id = o.id), 0) AS total_qty
        FROM stock_orders o
        ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        ${limitSql}
      `
      )
      .all(...params) as unknown as StockOrder[];
  }

  updatePayment(id: number, paidAmount: number, status: PaymentStatus): StockOrder | null {
    const db = this.dbManager.getConnection();
    db.prepare(
      'UPDATE stock_orders SET paid_amount = ?, payment_status = ? WHERE id = ?'
    ).run(paidAmount, status, id);
    return this.findById(id);
  }

  getDashboardStats() {
    const db = this.dbManager.getConnection();

    const inventoryRow = db
      .prepare(
        `
        SELECT
          COUNT(*) AS active_item_count,
          COALESCE(SUM(current_qty), 0) AS total_qty,
          COALESCE(ROUND(SUM(
            CASE WHEN current_qty > 0
            THEN current_qty * cost_price * (CASE WHEN cost_price_by_sub_unit = 1 AND sub_unit != '' AND unit_ratio > 0 THEN unit_ratio ELSE 1 END)
            ELSE 0 END
          ), 2), 0) AS total_stock_value,
          SUM(CASE WHEN current_qty <= 0 THEN 1 ELSE 0 END) AS out_of_stock_count,
          SUM(CASE WHEN current_qty > 0 AND min_stock > 0 AND current_qty <= min_stock THEN 1 ELSE 0 END) AS low_stock_count
        FROM items
        WHERE is_archived = 0
      `
      )
      .get() as {
      active_item_count: number;
      total_qty: number;
      total_stock_value: number;
      out_of_stock_count: number;
      low_stock_count: number;
    };

    const todaySalesRow = db
      .prepare(
        `
        SELECT
          date('now', 'localtime') AS today_date,
          COALESCE(ROUND(SUM(total_amount), 2), 0) AS today_sales,
          COALESCE(ROUND(SUM(paid_amount), 2), 0) AS today_paid,
          COUNT(*) AS today_out_orders
        FROM stock_orders
        WHERE order_type = 'OUT'
          AND date(created_at) = date('now', 'localtime')
      `
      )
      .get() as {
      today_date: string;
      today_sales: number;
      today_paid: number;
      today_out_orders: number;
    };

    const todayCostRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)), 2), 0) AS today_cost,
          COALESCE(ROUND(SUM(ABS(m.qty_change)), 4), 0) AS today_out_qty
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE o.order_type = 'OUT'
          AND date(o.created_at) = date('now', 'localtime')
      `
      )
      .get() as { today_cost: number; today_out_qty: number };

    const todaySales = Number(todaySalesRow.today_sales || 0);
    const todayCost = Number(todayCostRow.today_cost || 0);
    const todayProfit = Math.round((todaySales - todayCost + Number.EPSILON) * 100) / 100;

    const monthSalesRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(total_amount), 2), 0) AS monthly_sales,
          COUNT(*) AS monthly_out_orders
        FROM stock_orders
        WHERE order_type = 'OUT'
          AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
      `
      )
      .get() as { monthly_sales: number; monthly_out_orders: number };

    const monthProfitRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM((unit_price - cost_snapshot) * ABS(qty_change) * COALESCE(NULLIF(price_ratio, 0), 1)), 2), 0) AS monthly_profit
        FROM stock_movements
        WHERE move_type = 'OUT'
          AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
      `
      )
      .get() as { monthly_profit: number };

    const creditRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount - paid_amount ELSE 0 END), 2), 0) AS total_receivable,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'IN' THEN total_amount - paid_amount ELSE 0 END), 2), 0) AS total_payable,
          COUNT(*) AS unpaid_order_count
        FROM stock_orders
        WHERE payment_status IN ('UNPAID', 'PARTIAL')
      `
      )
      .get() as {
      total_receivable: number;
      total_payable: number;
      unpaid_order_count: number;
    };

    return {
      active_item_count: Number(inventoryRow.active_item_count || 0),
      total_qty: Number(inventoryRow.total_qty || 0),
      total_stock_value: Number(inventoryRow.total_stock_value || 0),
      out_of_stock_count: Number(inventoryRow.out_of_stock_count || 0),
      low_stock_count: Number(inventoryRow.low_stock_count || 0),
      alert_count:
        Number(inventoryRow.out_of_stock_count || 0) + Number(inventoryRow.low_stock_count || 0),
      today_date: todaySalesRow.today_date,
      today_sales: todaySales,
      today_paid: Number(todaySalesRow.today_paid || 0),
      today_cost: todayCost,
      today_profit: todayProfit,
      today_out_orders: Number(todaySalesRow.today_out_orders || 0),
      today_out_qty: Number(todayCostRow.today_out_qty || 0),
      monthly_sales: Number(monthSalesRow.monthly_sales || 0),
      monthly_out_orders: Number(monthSalesRow.monthly_out_orders || 0),
      monthly_profit: Number(monthProfitRow.monthly_profit || 0),
      total_receivable: Number(creditRow.total_receivable || 0),
      total_payable: Number(creditRow.total_payable || 0),
      unpaid_order_count: Number(creditRow.unpaid_order_count || 0),
    };
  }
}
