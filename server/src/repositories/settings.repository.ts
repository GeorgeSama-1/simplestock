import crypto from 'node:crypto';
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

  getAuthPasswordHash(): string | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('auth_password_hash') as { value: string } | undefined;
    const val = row?.value?.trim();
    return val ? val : null;
  }

  claimAuthPasswordHash(hash: string): boolean {
    return this.dbManager.runInTransaction(() => {
      const db = this.dbManager.getConnection();
      const existing = db
        .prepare('SELECT value FROM app_settings WHERE key = ?')
        .get('auth_password_hash') as { value: string } | undefined;
      if (existing?.value?.trim()) {
        return false;
      }
      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, datetime('now', 'localtime'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = datetime('now', 'localtime')
      `).run('auth_password_hash', hash);
      return true;
    });
  }

  setAuthPasswordHash(hash: string): void {
    this.dbManager.runInTransaction(() => {
      const db = this.dbManager.getConnection();
      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, datetime('now', 'localtime'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = datetime('now', 'localtime')
      `).run('auth_password_hash', hash);
    });
  }

  getOrCreateAuthSigningSecret(): string {
    const db = this.dbManager.getConnection();
    const existing = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('auth_signing_secret') as { value: string } | undefined;
    if (existing?.value?.trim()) {
      return existing.value.trim();
    }

    return this.dbManager.runInTransaction(() => {
      const conn = this.dbManager.getConnection();
      const again = conn
        .prepare('SELECT value FROM app_settings WHERE key = ?')
        .get('auth_signing_secret') as { value: string } | undefined;
      if (again?.value?.trim()) {
        return again.value.trim();
      }
      const generated = crypto.randomBytes(32).toString('hex');
      conn
        .prepare(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES ('auth_signing_secret', ?, datetime('now', 'localtime'))`
        )
        .run(generated);
      return generated;
    });
  }

  getAuthTokenVersion(): number {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('auth_token_version') as { value: string } | undefined;
    const parsed = row?.value ? Number.parseInt(row.value, 10) : 1;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  }

  bumpAuthTokenVersion(): number {
    return this.dbManager.runInTransaction(() => {
      const nextVersion = this.getAuthTokenVersion() + 1;
      const db = this.dbManager.getConnection();
      db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('auth_token_version', ?, datetime('now', 'localtime'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = datetime('now', 'localtime')
      `).run(String(nextVersion));
      return nextVersion;
    });
  }

  getLastBackupAt(): string | null {
    const db = this.dbManager.getConnection();
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('last_backup_at') as { value: string } | undefined;
    const val = row?.value?.trim();
    return val ? val : null;
  }

  setLastBackupAt(isoTimestamp?: string): string {
    const ts = isoTimestamp || new Date().toISOString();
    const db = this.dbManager.getConnection();
    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ('last_backup_at', ?, datetime('now', 'localtime'))
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = datetime('now', 'localtime')
    `).run(ts);
    return ts;
  }
}
