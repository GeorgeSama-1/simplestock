import type { DatabaseManager } from '../db/database.ts';
import type { Item } from './types.ts';

export interface ItemFilter {
  q?: string;
  locationId?: number;
  category?: string;
  status?: 'all' | 'low' | 'out' | 'normal' | 'archived';
  includeArchived?: boolean;
  archivedOnly?: boolean;
}

export interface CreateItemRecord {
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
  min_stock: number;
  location_id: number | null;
  note: string;
}

export interface UpdateItemRecord {
  sku_code?: string;
  name?: string;
  pinyin_full?: string;
  pinyin_initials?: string;
  category?: string;
  spec?: string;
  unit?: string;
  sub_unit?: string;
  unit_ratio?: number;
  price_by_sub_unit?: number;
  cost_price_by_sub_unit?: number;
  wholesale_price_by_sub_unit?: number;
  cost_price?: number;
  sale_price?: number;
  wholesale_price?: number;
  min_stock?: number;
  location_id?: number | null;
  note?: string;
  is_archived?: number;
}

export class ItemRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  findAll(filter: ItemFilter = {}): Item[] {
    const db = this.dbManager.getConnection();
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.archivedOnly || filter.status === 'archived') {
      clauses.push('i.is_archived = 1');
    } else if (!filter.includeArchived) {
      clauses.push('i.is_archived = 0');
    }

    if (filter.locationId !== undefined && !Number.isNaN(filter.locationId)) {
      if (filter.locationId === 0) {
        clauses.push('i.location_id IS NULL');
      } else {
        clauses.push('i.location_id = ?');
        params.push(filter.locationId);
      }
    }

    if (filter.category && filter.category.trim()) {
      clauses.push('i.category = ?');
      params.push(filter.category.trim());
    }

    if (filter.status === 'out') {
      clauses.push('i.current_qty <= 0');
    } else if (filter.status === 'low') {
      clauses.push('i.current_qty > 0 AND i.min_stock > 0 AND i.current_qty <= i.min_stock');
    } else if (filter.status === 'normal') {
      clauses.push('(i.current_qty > i.min_stock OR (i.min_stock = 0 AND i.current_qty > 0))');
    }

    if (filter.q && filter.q.trim()) {
      const kw = `%${filter.q.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(i.name) LIKE ? OR LOWER(COALESCE(i.sku_code, '')) LIKE ? OR LOWER(i.spec) LIKE ? OR LOWER(i.category) LIKE ? OR i.pinyin_full LIKE ? OR i.pinyin_initials LIKE ?)`
      );
      params.push(kw, kw, kw, kw, kw, kw);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    return db
      .prepare(
        `
        SELECT
          i.*,
          l.name AS location_name
        FROM items i
        LEFT JOIN locations l ON l.id = i.location_id
        ${whereSql}
        ORDER BY i.updated_at DESC, i.id DESC
      `
      )
      .all(...params) as unknown as Item[];
  }

  findById(id: number): Item | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare(
        `
        SELECT i.*, l.name AS location_name
        FROM items i
        LEFT JOIN locations l ON l.id = i.location_id
        WHERE i.id = ?
      `
      )
      .get(id) as unknown as Item | undefined;
    return row ?? null;
  }

  findBySkuCode(skuCode: string): Item | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT * FROM items WHERE sku_code = ?')
      .get(skuCode.trim()) as unknown as Item | undefined;
    return row ?? null;
  }

  getNextSkuCode(): string {
    const db = this.dbManager.getConnection();
    const rows = db
      .prepare("SELECT sku_code FROM items WHERE sku_code LIKE 'SP-%'")
      .all() as Array<{ sku_code: string }>;

    let maxNum = 0;
    for (const r of rows) {
      const match = /^SP-(\d+)$/.exec(r.sku_code);
      if (match) {
        const n = Number.parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return `SP-${String(maxNum + 1).padStart(4, '0')}`;
  }

  create(record: CreateItemRecord): Item {
    const db = this.dbManager.getConnection();
    const res = db
      .prepare(
        `
        INSERT INTO items (
          sku_code, name, pinyin_full, pinyin_initials, category, spec,
          unit, sub_unit, unit_ratio, price_by_sub_unit, cost_price_by_sub_unit, wholesale_price_by_sub_unit,
          cost_price, sale_price, wholesale_price,
          current_qty, min_stock, location_id, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `
      )
      .run(
        record.sku_code,
        record.name,
        record.pinyin_full,
        record.pinyin_initials,
        record.category,
        record.spec,
        record.unit,
        record.sub_unit,
        record.unit_ratio,
        record.price_by_sub_unit,
        record.cost_price_by_sub_unit,
        record.wholesale_price_by_sub_unit,
        record.cost_price,
        record.sale_price,
        record.wholesale_price,
        record.min_stock,
        record.location_id,
        record.note
      );
    return this.findById(Number(res.lastInsertRowid))!;
  }

  update(id: number, patch: UpdateItemRecord): Item | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const db = this.dbManager.getConnection();
    db.prepare(
      `
      UPDATE items
      SET
        sku_code = ?,
        name = ?,
        pinyin_full = ?,
        pinyin_initials = ?,
        category = ?,
        spec = ?,
        unit = ?,
        sub_unit = ?,
        unit_ratio = ?,
        price_by_sub_unit = ?,
        cost_price_by_sub_unit = ?,
        wholesale_price_by_sub_unit = ?,
        cost_price = ?,
        sale_price = ?,
        wholesale_price = ?,
        min_stock = ?,
        location_id = ?,
        note = ?,
        is_archived = ?,
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `
    ).run(
      patch.sku_code !== undefined ? patch.sku_code : existing.sku_code,
      patch.name !== undefined ? patch.name : existing.name,
      patch.pinyin_full !== undefined ? patch.pinyin_full : existing.pinyin_full,
      patch.pinyin_initials !== undefined ? patch.pinyin_initials : existing.pinyin_initials,
      patch.category !== undefined ? patch.category : existing.category,
      patch.spec !== undefined ? patch.spec : existing.spec,
      patch.unit !== undefined ? patch.unit : existing.unit,
      patch.sub_unit !== undefined ? patch.sub_unit : existing.sub_unit,
      patch.unit_ratio !== undefined ? patch.unit_ratio : existing.unit_ratio,
      patch.price_by_sub_unit !== undefined ? patch.price_by_sub_unit : existing.price_by_sub_unit,
      patch.cost_price_by_sub_unit !== undefined
        ? patch.cost_price_by_sub_unit
        : existing.cost_price_by_sub_unit,
      patch.wholesale_price_by_sub_unit !== undefined
        ? patch.wholesale_price_by_sub_unit
        : existing.wholesale_price_by_sub_unit,
      patch.cost_price !== undefined ? patch.cost_price : existing.cost_price,
      patch.sale_price !== undefined ? patch.sale_price : existing.sale_price,
      patch.wholesale_price !== undefined ? patch.wholesale_price : existing.wholesale_price,
      patch.min_stock !== undefined ? patch.min_stock : existing.min_stock,
      patch.location_id !== undefined ? patch.location_id : existing.location_id,
      patch.note !== undefined ? patch.note : existing.note,
      patch.is_archived !== undefined ? patch.is_archived : existing.is_archived,
      id
    );
    return this.findById(id);
  }

  /**
   * 仅允许在库存事务服务内调用，确保每次库存变动都对应流水记录
   */
  updateStockSnapshot(
    id: number,
    nextQty: number,
    nextCostPrice?: number,
    nextLocationId?: number | null
  ): void {
    const db = this.dbManager.getConnection();
    if (nextCostPrice !== undefined && nextLocationId !== undefined) {
      db.prepare(
        `UPDATE items SET current_qty = ?, cost_price = ?, location_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(nextQty, nextCostPrice, nextLocationId, id);
    } else if (nextCostPrice !== undefined) {
      db.prepare(
        `UPDATE items SET current_qty = ?, cost_price = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(nextQty, nextCostPrice, id);
    } else if (nextLocationId !== undefined) {
      db.prepare(
        `UPDATE items SET current_qty = ?, location_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(nextQty, nextLocationId, id);
    } else {
      db.prepare(
        `UPDATE items SET current_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(nextQty, id);
    }
  }

  archive(id: number): boolean {
    const db = this.dbManager.getConnection();
    const res = db
      .prepare(
        "UPDATE items SET is_archived = 1, updated_at = datetime('now', 'localtime') WHERE id = ?"
      )
      .run(id);
    return Number(res.changes) > 0;
  }

  restore(id: number): Item | null {
    const db = this.dbManager.getConnection();
    const res = db
      .prepare(
        "UPDATE items SET is_archived = 0, updated_at = datetime('now', 'localtime') WHERE id = ?"
      )
      .run(id);
    if (Number(res.changes) === 0) return null;
    return this.findById(id);
  }

  countArchived(): number {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM items WHERE is_archived = 1')
      .get() as { cnt: number };
    return Number(row?.cnt || 0);
  }

  getCategories(): string[] {
    const db = this.dbManager.getConnection();
    const rows = db
      .prepare(
        "SELECT DISTINCT category FROM items WHERE is_archived = 0 AND category != '' ORDER BY category ASC"
      )
      .all() as Array<{ category: string }>;
    return rows.map((r) => r.category);
  }

  getFrequentItems(limit = 30, category?: string): Array<Item & { out_freq: number }> {
    const db = this.dbManager.getConnection();
    const clauses = ['i.is_archived = 0'];
    const params: Array<string | number> = [];

    if (category && category.trim()) {
      clauses.push('i.category = ?');
      params.push(category.trim());
    }
    params.push(limit);

    return db
      .prepare(
        `
        SELECT
          i.*,
          l.name AS location_name,
          COALESCE((
            SELECT COUNT(*)
            FROM stock_movements m
            WHERE m.item_id = i.id
              AND m.move_type = 'OUT'
              AND m.created_at >= datetime('now', 'localtime', '-60 days')
          ), 0) AS out_freq
        FROM items i
        LEFT JOIN locations l ON l.id = i.location_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY out_freq DESC, i.updated_at DESC, i.id ASC
        LIMIT ?
      `
      )
      .all(...params) as unknown as Array<Item & { out_freq: number }>;
  }

  findLowStockAlerts(limit = 20): Item[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare(
        `
        SELECT i.*, l.name AS location_name
        FROM items i
        LEFT JOIN locations l ON l.id = i.location_id
        WHERE i.is_archived = 0
          AND (i.current_qty <= 0 OR (i.min_stock > 0 AND i.current_qty <= i.min_stock))
        ORDER BY
          CASE WHEN i.current_qty <= 0 THEN 0 ELSE 1 END ASC,
          (i.current_qty - i.min_stock) ASC,
          i.id ASC
        LIMIT ?
      `
      )
      .all(limit) as unknown as Item[];
  }
}
