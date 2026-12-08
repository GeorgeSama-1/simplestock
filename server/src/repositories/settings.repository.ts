import type { DatabaseManager } from '../db/database.ts';
import type { AppSettings } from './types.ts';

const DEFAULT_SETTINGS: AppSettings = {
  shop_name: '极简进销存商行',
  shop_phone: '',
  shop_address: '',
  order_footer_note: '请当面核对货品数量与规格，如有疑问请在收货后 24 小时内联系。',
};

export class SettingsRepository {
  constructor(private readonly dbManager: DatabaseManager) {}

  getAll(): AppSettings {
    const db = this.dbManager.getConnection();
    const rows = db
      .prepare('SELECT key, value FROM app_settings')
      .all() as Array<{ key: string; value: string }>;

    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.key] = r.value;
    }

    return {
      shop_name: map.shop_name ?? DEFAULT_SETTINGS.shop_name,
      shop_phone: map.shop_phone ?? DEFAULT_SETTINGS.shop_phone,
      shop_address: map.shop_address ?? DEFAULT_SETTINGS.shop_address,
      order_footer_note: map.order_footer_note ?? DEFAULT_SETTINGS.order_footer_note,
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    return this.dbManager.runInTransaction(() => {
      const db = this.dbManager.getConnection();
      const stmt = db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, datetime('now', 'localtime'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = datetime('now', 'localtime')
      `);

      const allowedKeys: Array<keyof AppSettings> = [
        'shop_name',
        'shop_phone',
        'shop_address',
        'order_footer_note',
      ];

      for (const k of allowedKeys) {
        if (patch[k] !== undefined) {
          stmt.run(k, String(patch[k]).trim());
        }
      }
      return this.getAll();
    });
  }
}
