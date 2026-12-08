import type { DatabaseManager } from '../db/database.ts';
import type { PaymentRecord } from './types.ts';

export class PaymentRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  create(orderId: number, amount: number, note = ''): PaymentRecord {
    const db = this.dbManager.getConnection();
    const res = db
      .prepare('INSERT INTO payment_records (order_id, amount, note) VALUES (?, ?, ?)')
      .run(orderId, amount, note.trim());

    return db
      .prepare('SELECT * FROM payment_records WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as unknown as PaymentRecord;
  }

  findByOrderId(orderId: number): PaymentRecord[] {
    const db = this.dbManager.getConnection();
    return db
      .prepare('SELECT * FROM payment_records WHERE order_id = ? ORDER BY created_at ASC, id ASC')
      .all(orderId) as unknown as PaymentRecord[];
  }
}
