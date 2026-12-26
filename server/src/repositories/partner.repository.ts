import type { DatabaseManager } from '../db/database.ts';
import type { Partner, PartnerType } from './types.ts';

export interface PartnerFilter {
  q?: string;
  type?: PartnerType | 'ALL';
}

export interface CreatePartnerInput {
  name: string;
  type: PartnerType;
  phone?: string;
  pinyin_full: string;
  pinyin_initials: string;
  note?: string;
}

export interface UpdatePartnerInput {
  name?: string;
  type?: PartnerType;
  phone?: string;
  pinyin_full?: string;
  pinyin_initials?: string;
  note?: string;
}

export class PartnerRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  findAll(filter: PartnerFilter = {}): Partner[] {
    const db = this.dbManager.getConnection();
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.type && filter.type !== 'ALL') {
      if (filter.type === 'CUSTOMER') {
        clauses.push("p.type IN ('CUSTOMER', 'BOTH')");
      } else if (filter.type === 'SUPPLIER') {
        clauses.push("p.type IN ('SUPPLIER', 'BOTH')");
      } else {
        clauses.push('p.type = ?');
        params.push(filter.type);
      }
    }

    if (filter.q && filter.q.trim()) {
      const kw = `%${filter.q.trim().toLowerCase()}%`;
      clauses.push(
        '(LOWER(p.name) LIKE ? OR LOWER(p.phone) LIKE ? OR p.pinyin_full LIKE ? OR p.pinyin_initials LIKE ?)'
      );
      params.push(kw, kw, kw, kw);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    return db
      .prepare(
        `
        SELECT
          p.*,
          COALESCE((
            SELECT ROUND(SUM(o.total_amount - o.paid_amount), 2)
            FROM stock_orders o
            WHERE o.partner_id = p.id
              AND o.order_type = 'OUT'
              AND COALESCE(o.is_voided, 0) = 0
              AND o.payment_status IN ('UNPAID', 'PARTIAL')
          ), 0) AS receivable_amount,
          COALESCE((
            SELECT ROUND(SUM(o.total_amount - o.paid_amount), 2)
            FROM stock_orders o
            WHERE o.partner_id = p.id
              AND o.order_type = 'IN'
              AND COALESCE(o.is_voided, 0) = 0
              AND o.payment_status IN ('UNPAID', 'PARTIAL')
          ), 0) AS payable_amount,
          COALESCE((
            SELECT COUNT(*)
            FROM stock_orders o
            WHERE o.partner_id = p.id
              AND COALESCE(o.is_voided, 0) = 0
          ), 0) AS order_count
        FROM partners p
        ${whereSql}
        ORDER BY (receivable_amount + payable_amount) DESC, p.id DESC
      `
      )
      .all(...params) as unknown as Partner[];
  }

  findById(id: number): Partner | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT * FROM partners WHERE id = ?')
      .get(id) as unknown as Partner | undefined;
    return row ?? null;
  }

  create(input: CreatePartnerInput): Partner {
    const db = this.dbManager.getConnection();
    const res = db
      .prepare(
        `
        INSERT INTO partners (name, type, phone, pinyin_full, pinyin_initials, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        input.name.trim(),
        input.type,
        (input.phone ?? '').trim(),
        input.pinyin_full,
        input.pinyin_initials,
        (input.note ?? '').trim()
      );
    return this.findById(Number(res.lastInsertRowid))!;
  }

  update(id: number, input: UpdatePartnerInput): Partner | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const db = this.dbManager.getConnection();
    db.prepare(
      `
      UPDATE partners
      SET name = ?, type = ?, phone = ?, pinyin_full = ?, pinyin_initials = ?, note = ?
      WHERE id = ?
    `
    ).run(
      input.name !== undefined ? input.name.trim() : existing.name,
      input.type ?? existing.type,
      input.phone !== undefined ? input.phone.trim() : existing.phone,
      input.pinyin_full ?? existing.pinyin_full,
      input.pinyin_initials ?? existing.pinyin_initials,
      input.note !== undefined ? input.note.trim() : existing.note,
      id
    );
    return this.findById(id);
  }

  delete(id: number): boolean {
    const db = this.dbManager.getConnection();
    const res = db.prepare('DELETE FROM partners WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}
