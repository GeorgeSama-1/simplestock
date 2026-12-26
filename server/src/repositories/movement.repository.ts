import type { DatabaseManager } from '../db/database.ts';
import type { OrderType, StockMovement } from './types.ts';

export interface MovementFilter {
  itemId?: number;
  orderId?: number;
  moveType?: OrderType | 'ALL';
  locationId?: number;
  partnerName?: string;
  startDate?: string;
  endDate?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface CreateMovementRecord {
  order_id: number | null;
  item_id: number;
  move_type: OrderType;
  qty_change: number;
  balance_after: number;
  unit_price: number;
  price_unit?: string;
  price_ratio?: number;
  cost_snapshot: number;
  line_amount: number;
  location_id: number | null;
  batch_no: string;
  partner_name: string;
  note: string;
  created_at?: string;
}

export class MovementRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  create(record: CreateMovementRecord): StockMovement {
    const db = this.dbManager.getConnection();
    const priceUnit = record.price_unit ?? '';
    const priceRatio = record.price_ratio && record.price_ratio > 0 ? record.price_ratio : 1;
    const res = record.created_at
      ? db
          .prepare(
            `
            INSERT INTO stock_movements (
              order_id, item_id, move_type, qty_change, balance_after,
              unit_price, price_unit, price_ratio, cost_snapshot, line_amount, location_id,
              batch_no, partner_name, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_id,
            record.item_id,
            record.move_type,
            record.qty_change,
            record.balance_after,
            record.unit_price,
            priceUnit,
            priceRatio,
            record.cost_snapshot,
            record.line_amount,
            record.location_id,
            record.batch_no,
            record.partner_name,
            record.note,
            record.created_at
          )
      : db
          .prepare(
            `
            INSERT INTO stock_movements (
              order_id, item_id, move_type, qty_change, balance_after,
              unit_price, price_unit, price_ratio, cost_snapshot, line_amount, location_id,
              batch_no, partner_name, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            record.order_id,
            record.item_id,
            record.move_type,
            record.qty_change,
            record.balance_after,
            record.unit_price,
            priceUnit,
            priceRatio,
            record.cost_snapshot,
            record.line_amount,
            record.location_id,
            record.batch_no,
            record.partner_name,
            record.note
          );

    return this.findById(Number(res.lastInsertRowid))!;
  }

  findById(id: number): StockMovement | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare(
        `
        SELECT
          m.*,
          o.order_no,
          i.name AS item_name,
          i.sku_code,
          i.spec,
          i.unit,
          l.name AS location_name
        FROM stock_movements m
        LEFT JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        LEFT JOIN locations l ON l.id = m.location_id
        WHERE m.id = ?
      `
      )
      .get(id) as unknown as StockMovement | undefined;
    return row ?? null;
  }

  findByOrderId(orderId: number): StockMovement[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare(
        `
        SELECT
          m.*,
          o.order_no,
          i.name AS item_name,
          i.sku_code,
          i.spec,
          i.unit,
          l.name AS location_name
        FROM stock_movements m
        LEFT JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        LEFT JOIN locations l ON l.id = m.location_id
        WHERE m.order_id = ?
        ORDER BY m.id ASC
      `
      )
      .all(orderId) as unknown as StockMovement[];
  }

  private buildWhere(filter: MovementFilter): {
    whereSql: string;
    params: Array<string | number>;
  } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.itemId !== undefined && !Number.isNaN(filter.itemId)) {
      clauses.push('m.item_id = ?');
      params.push(filter.itemId);
    }

    if (filter.orderId !== undefined && !Number.isNaN(filter.orderId)) {
      clauses.push('m.order_id = ?');
      params.push(filter.orderId);
    }

    if (filter.moveType && filter.moveType !== 'ALL') {
      clauses.push('m.move_type = ?');
      params.push(filter.moveType);
    }

    if (filter.locationId !== undefined && !Number.isNaN(filter.locationId)) {
      clauses.push('m.location_id = ?');
      params.push(filter.locationId);
    }

    if (filter.partnerName && filter.partnerName.trim()) {
      clauses.push('LOWER(m.partner_name) LIKE ?');
      params.push(`%${filter.partnerName.trim().toLowerCase()}%`);
    }

    if (filter.startDate && filter.startDate.trim()) {
      clauses.push('m.created_at >= ?');
      params.push(`${filter.startDate.trim()} 00:00:00`);
    }

    if (filter.endDate && filter.endDate.trim()) {
      clauses.push('m.created_at <= ?');
      params.push(`${filter.endDate.trim()} 23:59:59`);
    }

    if (filter.q && filter.q.trim()) {
      const kw = `%${filter.q.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(i.name) LIKE ? OR LOWER(COALESCE(i.sku_code, '')) LIKE ? OR i.pinyin_full LIKE ? OR i.pinyin_initials LIKE ? OR LOWER(COALESCE(o.order_no, '')) LIKE ? OR LOWER(m.partner_name) LIKE ? OR LOWER(m.batch_no) LIKE ? OR LOWER(m.note) LIKE ?)`
      );
      params.push(kw, kw, kw, kw, kw, kw, kw, kw);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return { whereSql, params };
  }

  findAll(filter: MovementFilter = {}): StockMovement[] {
    const db = this.dbManager.getConnection();
    const { whereSql, params } = this.buildWhere(filter);
    const limit = filter.limit ? Math.max(1, Math.min(2000, filter.limit)) : 500;
    const offset = filter.offset && filter.offset > 0 ? Math.floor(filter.offset) : 0;

    return db
      .prepare(
        `
        SELECT
          m.*,
          o.order_no,
          i.name AS item_name,
          i.sku_code,
          i.spec,
          i.unit,
          l.name AS location_name
        FROM stock_movements m
        LEFT JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        LEFT JOIN locations l ON l.id = m.location_id
        ${whereSql}
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ? OFFSET ?
      `
      )
      .all(...params, limit, offset) as unknown as StockMovement[];
  }

  findAllWithTotal(filter: MovementFilter = {}): {
    rows: StockMovement[];
    total: number;
    hasMore: boolean;
  } {
    const db = this.dbManager.getConnection();
    const { whereSql, params } = this.buildWhere(filter);
    const limit = filter.limit ? Math.max(1, Math.min(2000, filter.limit)) : 100;
    const offset = filter.offset && filter.offset > 0 ? Math.floor(filter.offset) : 0;

    const countRow = db
      .prepare(
        `
        SELECT COUNT(*) AS cnt
        FROM stock_movements m
        LEFT JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        ${whereSql}
      `
      )
      .get(...params) as { cnt: number };
    const total = Number(countRow?.cnt || 0);

    const rows = db
      .prepare(
        `
        SELECT
          m.*,
          o.order_no,
          i.name AS item_name,
          i.sku_code,
          i.spec,
          i.unit,
          l.name AS location_name
        FROM stock_movements m
        LEFT JOIN stock_orders o ON o.id = m.order_id
        JOIN items i ON i.id = m.item_id
        LEFT JOIN locations l ON l.id = m.location_id
        ${whereSql}
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ? OFFSET ?
      `
      )
      .all(...params, limit, offset) as unknown as StockMovement[];

    return {
      rows,
      total,
      hasMore: offset + rows.length < total,
    };
  }
}
