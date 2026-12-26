import type { DatabaseManager } from '../db/database.ts';
import type {
  OrderTag,
  OrderType,
  Partner,
  PartnerLastPrice,
  PartnerStatement,
  PaymentStatus,
  ReportSummary,
  StockOrder,
} from './types.ts';

export interface OrderFilter {
  orderType?: OrderType | 'ALL';
  paymentStatus?: PaymentStatus | 'ALL' | 'OPEN';
  partnerId?: number;
  startDate?: string;
  endDate?: string;
  q?: string;
  includeVoided?: boolean;
  limit?: number;
  offset?: number;
}

export interface CreateOrderRecord {
  order_no: string;
  order_type: OrderType;
  order_tag?: OrderTag;
  ref_order_id?: number | null;
  partner_id: number | null;
  partner_name: string;
  total_amount: number;
  paid_amount: number;
  payment_status: PaymentStatus;
  note: string;
  created_at?: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export class OrderRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  getNextOrderNo(orderType: OrderType, dateStr?: string, prefixOverride?: string): string {
    const db = this.dbManager.getConnection();
    const now = new Date();
    const ymd = dateStr
      ? dateStr.replace(/-/g, '').slice(0, 8)
      : `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
          now.getDate()
        ).padStart(2, '0')}`;
    const prefix = `${prefixOverride || orderType}-${ymd}-`;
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
    const orderTag = record.order_tag ?? '';
    const refOrderId = record.ref_order_id ?? null;
    const res = record.created_at
      ? db
          .prepare(
            `
            INSERT INTO stock_orders (
              order_no, order_type, order_tag, ref_order_id, partner_id, partner_name,
              total_amount, paid_amount, payment_status, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_no,
            record.order_type,
            orderTag,
            refOrderId,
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
              order_no, order_type, order_tag, ref_order_id, partner_id, partner_name,
              total_amount, paid_amount, payment_status, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_no,
            record.order_type,
            orderTag,
            refOrderId,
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

  private buildWhere(filter: OrderFilter): { whereSql: string; params: Array<string | number> } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.includeVoided === false) {
      clauses.push('COALESCE(o.is_voided, 0) = 0');
    }

    if (filter.orderType && filter.orderType !== 'ALL') {
      clauses.push('o.order_type = ?');
      params.push(filter.orderType);
    }

    if (filter.paymentStatus && filter.paymentStatus !== 'ALL') {
      if (filter.paymentStatus === 'OPEN') {
        clauses.push("o.payment_status IN ('UNPAID', 'PARTIAL') AND COALESCE(o.is_voided, 0) = 0");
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
    return { whereSql, params };
  }

  findAll(filter: OrderFilter = {}): StockOrder[] {
    const db = this.dbManager.getConnection();
    const { whereSql, params } = this.buildWhere(filter);
    const limit = filter.limit ? Math.max(1, Math.min(1000, filter.limit)) : 300;
    const offset = filter.offset && filter.offset > 0 ? Math.floor(filter.offset) : 0;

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
        LIMIT ? OFFSET ?
      `
      )
      .all(...params, limit, offset) as unknown as StockOrder[];
  }

  findAllWithTotal(filter: OrderFilter = {}): {
    rows: StockOrder[];
    total: number;
    hasMore: boolean;
  } {
    const db = this.dbManager.getConnection();
    const { whereSql, params } = this.buildWhere(filter);
    const limit = filter.limit ? Math.max(1, Math.min(1000, filter.limit)) : 50;
    const offset = filter.offset && filter.offset > 0 ? Math.floor(filter.offset) : 0;

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM stock_orders o ${whereSql}`)
      .get(...params) as { cnt: number };
    const total = Number(countRow?.cnt || 0);

    const rows = db
      .prepare(
        `
        SELECT
          o.*,
          (SELECT COUNT(*) FROM stock_movements m WHERE m.order_id = o.id) AS item_count,
          COALESCE((SELECT SUM(ABS(m.qty_change)) FROM stock_movements m WHERE m.order_id = o.id), 0) AS total_qty
        FROM stock_orders o
        ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT ? OFFSET ?
      `
      )
      .all(...params, limit, offset) as unknown as StockOrder[];

    return {
      rows,
      total,
      hasMore: offset + rows.length < total,
    };
  }

  updatePayment(id: number, paidAmount: number, status: PaymentStatus): StockOrder | null {
    const db = this.dbManager.getConnection();
    db.prepare(
      'UPDATE stock_orders SET paid_amount = ?, payment_status = ? WHERE id = ?'
    ).run(paidAmount, status, id);
    return this.findById(id);
  }

  markVoided(id: number, reason: string): StockOrder | null {
    const db = this.dbManager.getConnection();
    db.prepare(
      `UPDATE stock_orders
       SET is_voided = 1, void_reason = ?, voided_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(reason, id);
    return this.findById(id);
  }

  hasLinkedReturns(orderId: number): boolean {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM stock_orders
         WHERE ref_order_id = ?
           AND order_tag IN ('SALES_RETURN', 'PURCHASE_RETURN')
           AND COALESCE(is_voided, 0) = 0`
      )
      .get(orderId) as { cnt: number };
    return Number(row?.cnt || 0) > 0;
  }

  getReturnedQtyByItem(orderId: number): Record<number, number> {
    const db = this.dbManager.getConnection();
    const rows = db
      .prepare(
        `SELECT m.item_id, COALESCE(SUM(ABS(m.qty_change)), 0) AS returned_qty
         FROM stock_movements m
         JOIN stock_orders o ON o.id = m.order_id
         WHERE o.ref_order_id = ?
           AND o.order_tag IN ('SALES_RETURN', 'PURCHASE_RETURN')
           AND COALESCE(o.is_voided, 0) = 0
         GROUP BY m.item_id`
      )
      .all(orderId) as Array<{ item_id: number; returned_qty: number }>;

    const map: Record<number, number> = {};
    for (const r of rows) {
      map[r.item_id] = Number(r.returned_qty || 0);
    }
    return map;
  }

  findUnpaidByPartner(partnerId: number, orderType: 'OUT' | 'IN'): StockOrder[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare(
        `SELECT *
         FROM stock_orders
         WHERE partner_id = ?
           AND order_type = ?
           AND COALESCE(is_voided, 0) = 0
           AND payment_status IN ('UNPAID', 'PARTIAL')
         ORDER BY created_at ASC, id ASC`
      )
      .all(partnerId, orderType) as unknown as StockOrder[];
  }

  getPartnerLastPrices(partnerId: number, orderType: 'OUT' | 'IN'): PartnerLastPrice[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare(
        `
        SELECT
          m.item_id,
          m.unit_price,
          m.price_unit,
          COALESCE(NULLIF(m.price_ratio, 0), 1) AS price_ratio,
          m.created_at
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE o.partner_id = ?
          AND o.order_type = ?
          AND COALESCE(o.is_voided, 0) = 0
          AND m.id = (
            SELECT m2.id
            FROM stock_movements m2
            JOIN stock_orders o2 ON o2.id = m2.order_id
            WHERE o2.partner_id = ?
              AND o2.order_type = ?
              AND COALESCE(o2.is_voided, 0) = 0
              AND m2.item_id = m.item_id
            ORDER BY m2.created_at DESC, m2.id DESC
            LIMIT 1
          )
      `
      )
      .all(partnerId, orderType, partnerId, orderType) as unknown as PartnerLastPrice[];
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
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount WHEN order_tag = 'SALES_RETURN' THEN -total_amount ELSE 0 END), 2), 0) AS today_sales,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN paid_amount ELSE 0 END), 2), 0) AS today_paid,
          SUM(CASE WHEN order_type = 'OUT' THEN 1 ELSE 0 END) AS today_out_orders
        FROM stock_orders
        WHERE COALESCE(is_voided, 0) = 0
          AND (order_type = 'OUT' OR order_tag = 'SALES_RETURN')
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
          COALESCE(ROUND(SUM(
            CASE
              WHEN o.order_type = 'OUT' THEN m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              WHEN o.order_tag = 'SALES_RETURN' THEN -m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              ELSE 0
            END
          ), 2), 0) AS today_cost,
          COALESCE(ROUND(SUM(CASE WHEN o.order_type = 'OUT' THEN ABS(m.qty_change) ELSE 0 END), 4), 0) AS today_out_qty
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND date(o.created_at) = date('now', 'localtime')
      `
      )
      .get() as { today_cost: number; today_out_qty: number };

    const todaySales = Number(todaySalesRow.today_sales || 0);
    const todayCost = Number(todayCostRow.today_cost || 0);
    const todayProfit = round2(todaySales - todayCost);

    const monthSalesRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount WHEN order_tag = 'SALES_RETURN' THEN -total_amount ELSE 0 END), 2), 0) AS monthly_sales,
          SUM(CASE WHEN order_type = 'OUT' THEN 1 ELSE 0 END) AS monthly_out_orders
        FROM stock_orders
        WHERE COALESCE(is_voided, 0) = 0
          AND (order_type = 'OUT' OR order_tag = 'SALES_RETURN')
          AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
      `
      )
      .get() as { monthly_sales: number; monthly_out_orders: number };

    const monthCostRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(
            CASE
              WHEN o.order_type = 'OUT' THEN m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              WHEN o.order_tag = 'SALES_RETURN' THEN -m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              ELSE 0
            END
          ), 2), 0) AS monthly_cost
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND strftime('%Y-%m', o.created_at) = strftime('%Y-%m', 'now', 'localtime')
      `
      )
      .get() as { monthly_cost: number };

    const monthlySales = Number(monthSalesRow.monthly_sales || 0);
    const monthlyCost = Number(monthCostRow.monthly_cost || 0);
    const monthlyProfit = round2(monthlySales - monthlyCost);

    const creditRow = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount - paid_amount ELSE 0 END), 2), 0) AS total_receivable,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'IN' THEN total_amount - paid_amount ELSE 0 END), 2), 0) AS total_payable,
          COUNT(*) AS unpaid_order_count
        FROM stock_orders
        WHERE COALESCE(is_voided, 0) = 0
          AND payment_status IN ('UNPAID', 'PARTIAL')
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
      monthly_sales: monthlySales,
      monthly_out_orders: Number(monthSalesRow.monthly_out_orders || 0),
      monthly_profit: monthlyProfit,
      total_receivable: Number(creditRow.total_receivable || 0),
      total_payable: Number(creditRow.total_payable || 0),
      unpaid_order_count: Number(creditRow.unpaid_order_count || 0),
    };
  }

  getReportSummary(startDate: string, endDate: string): ReportSummary {
    const db = this.dbManager.getConnection();
    const startTs = `${startDate} 00:00:00`;
    const endTs = `${endDate} 23:59:59`;

    const orderAgg = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount ELSE 0 END), 2), 0) AS sales_total,
          COALESCE(ROUND(SUM(CASE WHEN order_tag = 'SALES_RETURN' THEN total_amount ELSE 0 END), 2), 0) AS return_total,
          SUM(CASE WHEN order_type = 'OUT' THEN 1 ELSE 0 END) AS out_orders,
          SUM(CASE WHEN order_tag = 'SALES_RETURN' THEN 1 ELSE 0 END) AS return_orders,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'IN' THEN total_amount ELSE 0 END), 2), 0) AS in_total,
          SUM(CASE WHEN order_type = 'IN' THEN 1 ELSE 0 END) AS in_orders,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN paid_amount ELSE 0 END), 2), 0) AS collected_total,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN MAX(0, total_amount - paid_amount) ELSE 0 END), 2), 0) AS unpaid_added
        FROM stock_orders
        WHERE COALESCE(is_voided, 0) = 0
          AND created_at >= ?
          AND created_at <= ?
      `
      )
      .get(startTs, endTs) as {
      sales_total: number;
      return_total: number;
      out_orders: number;
      return_orders: number;
      in_total: number;
      in_orders: number;
      collected_total: number;
      unpaid_added: number;
    };

    const costAgg = db
      .prepare(
        `
        SELECT
          COALESCE(ROUND(SUM(
            CASE
              WHEN o.order_type = 'OUT' THEN m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              WHEN o.order_tag = 'SALES_RETURN' THEN -m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              ELSE 0
            END
          ), 2), 0) AS net_cost
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND o.created_at >= ?
          AND o.created_at <= ?
      `
      )
      .get(startTs, endTs) as { net_cost: number };

    const salesTotal = Number(orderAgg?.sales_total || 0);
    const returnTotal = Number(orderAgg?.return_total || 0);
    const netSales = round2(salesTotal - returnTotal);
    const netCost = Number(costAgg?.net_cost || 0);
    const netProfit = round2(netSales - netCost);

    const dailySalesRows = db
      .prepare(
        `
        SELECT
          date(created_at) AS dt,
          COALESCE(ROUND(SUM(CASE WHEN order_type = 'OUT' THEN total_amount WHEN order_tag = 'SALES_RETURN' THEN -total_amount ELSE 0 END), 2), 0) AS sales,
          SUM(CASE WHEN order_type = 'OUT' THEN 1 ELSE 0 END) AS orders
        FROM stock_orders
        WHERE COALESCE(is_voided, 0) = 0
          AND (order_type = 'OUT' OR order_tag = 'SALES_RETURN')
          AND created_at >= ?
          AND created_at <= ?
        GROUP BY date(created_at)
        ORDER BY dt ASC
      `
      )
      .all(startTs, endTs) as Array<{ dt: string; sales: number; orders: number }>;

    const dailyCostRows = db
      .prepare(
        `
        SELECT
          date(o.created_at) AS dt,
          COALESCE(ROUND(SUM(
            CASE
              WHEN o.order_type = 'OUT' THEN m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              WHEN o.order_tag = 'SALES_RETURN' THEN -m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              ELSE 0
            END
          ), 2), 0) AS cost
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND o.created_at >= ?
          AND o.created_at <= ?
        GROUP BY date(o.created_at)
      `
      )
      .all(startTs, endTs) as Array<{ dt: string; cost: number }>;

    const costByDate = new Map<string, number>();
    for (const r of dailyCostRows) {
      costByDate.set(r.dt, Number(r.cost || 0));
    }

    const dailyTrend = dailySalesRows.map((r) => {
      const s = Number(r.sales || 0);
      const c = costByDate.get(r.dt) ?? 0;
      return {
        date: r.dt,
        sales: s,
        cost: c,
        profit: round2(s - c),
        orders: Number(r.orders || 0),
      };
    });

    const topItemsRaw = db
      .prepare(
        `
        SELECT
          i.id AS item_id,
          i.name AS item_name,
          COALESCE(i.sku_code, '') AS sku_code,
          i.unit AS unit,
          COALESCE(ROUND(SUM(CASE WHEN o.order_type = 'OUT' THEN ABS(m.qty_change) WHEN o.order_tag = 'SALES_RETURN' THEN -ABS(m.qty_change) ELSE 0 END), 4), 0) AS total_qty,
          COALESCE(ROUND(SUM(CASE WHEN o.order_type = 'OUT' THEN m.line_amount WHEN o.order_tag = 'SALES_RETURN' THEN -m.line_amount ELSE 0 END), 2), 0) AS total_sales,
          COALESCE(ROUND(SUM(
            CASE
              WHEN o.order_type = 'OUT' THEN m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              WHEN o.order_tag = 'SALES_RETURN' THEN -m.cost_snapshot * ABS(m.qty_change) * COALESCE(NULLIF(m.price_ratio, 0), 1)
              ELSE 0
            END
          ), 2), 0) AS total_cost
        FROM stock_movements m
        JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND o.created_at >= ?
          AND o.created_at <= ?
        GROUP BY i.id
        HAVING total_sales > 0 OR total_qty > 0
        ORDER BY total_sales DESC
        LIMIT 10
      `
      )
      .all(startTs, endTs) as Array<{
      item_id: number;
      item_name: string;
      sku_code: string;
      unit: string;
      total_qty: number;
      total_sales: number;
      total_cost: number;
    }>;

    const topItems = topItemsRaw.map((r) => ({
      ...r,
      total_qty: Number(r.total_qty || 0),
      total_sales: Number(r.total_sales || 0),
      total_cost: Number(r.total_cost || 0),
      total_profit: round2(Number(r.total_sales || 0) - Number(r.total_cost || 0)),
    }));

    const topCustomers = db
      .prepare(
        `
        SELECT
          o.partner_id,
          COALESCE(NULLIF(o.partner_name, ''), '散客 / 零售') AS partner_name,
          SUM(CASE WHEN o.order_type = 'OUT' THEN 1 ELSE 0 END) AS order_count,
          COALESCE(ROUND(SUM(CASE WHEN o.order_type = 'OUT' THEN o.total_amount WHEN o.order_tag = 'SALES_RETURN' THEN -o.total_amount ELSE 0 END), 2), 0) AS total_sales,
          COALESCE(ROUND(SUM(CASE WHEN o.order_type = 'OUT' THEN MAX(0, o.total_amount - o.paid_amount) ELSE 0 END), 2), 0) AS unpaid_amount
        FROM stock_orders o
        WHERE COALESCE(o.is_voided, 0) = 0
          AND (o.order_type = 'OUT' OR o.order_tag = 'SALES_RETURN')
          AND o.created_at >= ?
          AND o.created_at <= ?
        GROUP BY COALESCE(o.partner_id, -1), COALESCE(NULLIF(o.partner_name, ''), '散客 / 零售')
        HAVING total_sales > 0
        ORDER BY total_sales DESC
        LIMIT 10
      `
      )
      .all(startTs, endTs) as Array<{
      partner_id: number | null;
      partner_name: string;
      order_count: number;
      total_sales: number;
      unpaid_amount: number;
    }>;

    return {
      start_date: startDate,
      end_date: endDate,
      summary: {
        sales_total: salesTotal,
        return_total: returnTotal,
        net_sales: netSales,
        net_cost: netCost,
        net_profit: netProfit,
        out_orders: Number(orderAgg?.out_orders || 0),
        return_orders: Number(orderAgg?.return_orders || 0),
        in_total: Number(orderAgg?.in_total || 0),
        in_orders: Number(orderAgg?.in_orders || 0),
        collected_total: Number(orderAgg?.collected_total || 0),
        unpaid_added: Number(orderAgg?.unpaid_added || 0),
      },
      daily_trend: dailyTrend,
      top_items: topItems,
      top_customers: topCustomers.map((c) => ({
        partner_id: c.partner_id,
        partner_name: c.partner_name,
        order_count: Number(c.order_count || 0),
        total_sales: Number(c.total_sales || 0),
        unpaid_amount: Number(c.unpaid_amount || 0),
      })),
    };
  }

  getPartnerStatement(
    partnerId: number,
    startDate?: string,
    endDate?: string,
    onlyUnpaid = false
  ): PartnerStatement | null {
    const db = this.dbManager.getConnection();
    const partner = db
      .prepare(
        `
        SELECT
          p.*,
          COALESCE((
            SELECT ROUND(SUM(o.total_amount - o.paid_amount), 2)
            FROM stock_orders o
            WHERE o.partner_id = p.id
              AND COALESCE(o.is_voided, 0) = 0
              AND o.order_type = 'OUT'
              AND o.payment_status IN ('UNPAID', 'PARTIAL')
          ), 0) AS receivable_amount,
          COALESCE((
            SELECT ROUND(SUM(o.total_amount - o.paid_amount), 2)
            FROM stock_orders o
            WHERE o.partner_id = p.id
              AND COALESCE(o.is_voided, 0) = 0
              AND o.order_type = 'IN'
              AND o.payment_status IN ('UNPAID', 'PARTIAL')
          ), 0) AS payable_amount,
          COALESCE((
            SELECT COUNT(*) FROM stock_orders o WHERE o.partner_id = p.id AND COALESCE(o.is_voided, 0) = 0
          ), 0) AS order_count
        FROM partners p
        WHERE p.id = ?
      `
      )
      .get(partnerId) as unknown as Partner | undefined;

    if (!partner) return null;

    const clauses: string[] = [
      'o.partner_id = ?',
      'COALESCE(o.is_voided, 0) = 0',
      "(o.order_type IN ('OUT', 'IN') OR o.order_tag IN ('SALES_RETURN', 'PURCHASE_RETURN'))",
    ];
    const params: Array<string | number> = [partnerId];

    if (onlyUnpaid) {
      clauses.push("o.payment_status IN ('UNPAID', 'PARTIAL')");
    }
    if (startDate && startDate.trim()) {
      clauses.push('o.created_at >= ?');
      params.push(`${startDate.trim()} 00:00:00`);
    }
    if (endDate && endDate.trim()) {
      clauses.push('o.created_at <= ?');
      params.push(`${endDate.trim()} 23:59:59`);
    }

    const orders = db
      .prepare(
        `
        SELECT
          o.*,
          (SELECT COUNT(*) FROM stock_movements m WHERE m.order_id = o.id) AS item_count,
          COALESCE((SELECT SUM(ABS(m.qty_change)) FROM stock_movements m WHERE m.order_id = o.id), 0) AS total_qty
        FROM stock_orders o
        WHERE ${clauses.join(' AND ')}
        ORDER BY o.created_at ASC, o.id ASC
      `
      )
      .all(...params) as unknown as StockOrder[];

    let salesTotal = 0;
    let purchaseTotal = 0;
    let returnTotal = 0;
    let paidTotal = 0;
    let unpaidTotal = 0;

    for (const o of orders) {
      if (o.order_type === 'OUT') {
        salesTotal = round2(salesTotal + o.total_amount);
        paidTotal = round2(paidTotal + o.paid_amount);
        unpaidTotal = round2(unpaidTotal + Math.max(0, o.total_amount - o.paid_amount));
      } else if (o.order_type === 'IN') {
        purchaseTotal = round2(purchaseTotal + o.total_amount);
        paidTotal = round2(paidTotal + o.paid_amount);
        unpaidTotal = round2(unpaidTotal + Math.max(0, o.total_amount - o.paid_amount));
      } else if (o.order_tag === 'SALES_RETURN' || o.order_tag === 'PURCHASE_RETURN') {
        returnTotal = round2(returnTotal + o.total_amount);
      }
    }

    return {
      partner,
      start_date: startDate || '',
      end_date: endDate || '',
      summary: {
        order_count: orders.length,
        sales_total: salesTotal,
        purchase_total: purchaseTotal,
        return_total: returnTotal,
        paid_total: paidTotal,
        unpaid_total: unpaidTotal,
      },
      orders,
    };
  }
}
