import type { DatabaseManager } from '../db/database.ts';
import type { Location } from './types.ts';

export interface CreateLocationInput {
  name: string;
  description?: string;
  sort_order?: number;
}

export interface UpdateLocationInput {
  name?: string;
  description?: string;
  sort_order?: number;
}

export class LocationRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  findAll(): Location[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare(
        `
        SELECT
          l.*,
          COUNT(CASE WHEN i.is_archived = 0 THEN i.id END) AS item_count,
          COALESCE(SUM(CASE WHEN i.is_archived = 0 THEN i.current_qty ELSE 0 END), 0) AS total_qty
        FROM locations l
        LEFT JOIN items i ON i.location_id = l.id
        GROUP BY l.id
        ORDER BY l.sort_order ASC, l.id ASC
      `
      )
      .all() as unknown as Location[];
  }

  findById(id: number): Location | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT * FROM locations WHERE id = ?')
      .get(id) as unknown as Location | undefined;
    return row ?? null;
  }

  findByName(name: string): Location | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT * FROM locations WHERE name = ?')
      .get(name.trim()) as unknown as Location | undefined;
    return row ?? null;
  }

  create(input: CreateLocationInput): Location {
    const db = this.dbManager.getConnection();
    let sortOrder = input.sort_order;
    if (sortOrder === undefined) {
      const maxRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM locations')
        .get() as { max_sort: number };
      sortOrder = maxRow.max_sort + 1;
    }

    const res = db
      .prepare('INSERT INTO locations (name, description, sort_order) VALUES (?, ?, ?)')
      .run(input.name.trim(), (input.description ?? '').trim(), sortOrder);

    return this.findById(Number(res.lastInsertRowid))!;
  }

  update(id: number, input: UpdateLocationInput): Location | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const db = this.dbManager.getConnection();
    db.prepare(
      'UPDATE locations SET name = ?, description = ?, sort_order = ? WHERE id = ?'
    ).run(
      input.name !== undefined ? input.name.trim() : existing.name,
      input.description !== undefined ? input.description.trim() : existing.description,
      input.sort_order !== undefined ? input.sort_order : existing.sort_order,
      id
    );

    return this.findById(id);
  }

  delete(id: number): boolean {
    const db = this.dbManager.getConnection();
    const res = db.prepare('DELETE FROM locations WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  reorder(orderedIds: number[]): Location[] {
    return this.dbManager.runInTransaction(() => {
      const db = this.dbManager.getConnection();
      const stmt = db.prepare('UPDATE locations SET sort_order = ? WHERE id = ?');
      orderedIds.forEach((id, index) => {
        stmt.run(index, id);
      });
      return this.findAll();
    });
  }
}
