import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'utf8');

export interface DatabaseOptions {
  dataDir?: string;
  dbPath?: string;
}

export interface BackupSnapshotInfo {
  filename: string;
  size: number;
  created_at: string;
  kind: 'auto' | 'manual' | 'pre-restore';
}

const SAFE_BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.db$/;

export class DatabaseManager {
  private db: DatabaseSync | null = null;
  public readonly dataDir: string;
  public readonly dbPath: string;
  public readonly backupsDir: string;
  public readonly tmpDir: string;

  constructor(options: DatabaseOptions = {}) {
    this.dataDir = path.resolve(
      options.dataDir || process.env.DATA_DIR || path.resolve(process.cwd(), 'data')
    );
    this.dbPath = options.dbPath
      ? path.resolve(options.dbPath)
      : path.join(this.dataDir, 'inventory.db');
    this.backupsDir = path.join(this.dataDir, 'backups');
    this.tmpDir = path.join(this.dataDir, 'tmp');

    this.ensureDirectories();
    this.open();
  }

  private ensureDirectories(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });
    fs.mkdirSync(this.tmpDir, { recursive: true });
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
  }

  public open(): void {
    if (this.db) return;
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.runMigrations();
  }

  public getConnection(): DatabaseSync {
    if (!this.db) {
      this.open();
    }
    return this.db!;
  }

  public close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  public runInTransaction<T>(fn: () => T): T {
    const db = this.getConnection();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if already rolled back
      }
      throw err;
    }
  }

  public runMigrations(): void {
    const db = this.getConnection();

    db.exec(`
      -- 1. 存放区域 / 库位表
      CREATE TABLE IF NOT EXISTS locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        sort_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 2. 往来单位表（客户 / 供应商）
      CREATE TABLE IF NOT EXISTS partners (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')) DEFAULT 'CUSTOMER',
        phone TEXT DEFAULT '',
        pinyin_full TEXT DEFAULT '',
        pinyin_initials TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 3. 商品档案表
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sku_code TEXT UNIQUE,
        name TEXT NOT NULL,
        pinyin_full TEXT DEFAULT '',
        pinyin_initials TEXT DEFAULT '',
        category TEXT DEFAULT '',
        spec TEXT DEFAULT '',
        unit TEXT NOT NULL DEFAULT '箱',
        sub_unit TEXT DEFAULT '',
        unit_ratio REAL DEFAULT 1,
        price_by_sub_unit INTEGER NOT NULL DEFAULT 0,
        cost_price_by_sub_unit INTEGER NOT NULL DEFAULT 0,
        wholesale_price_by_sub_unit INTEGER NOT NULL DEFAULT 0,
        cost_price REAL NOT NULL DEFAULT 0,
        sale_price REAL NOT NULL DEFAULT 0,
        wholesale_price REAL NOT NULL DEFAULT 0,
        current_qty REAL NOT NULL DEFAULT 0,
        min_stock REAL NOT NULL DEFAULT 0,
        location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
        note TEXT DEFAULT '',
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 4. 出入库单据头
      CREATE TABLE IF NOT EXISTS stock_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_no TEXT NOT NULL UNIQUE,
        order_type TEXT NOT NULL CHECK(order_type IN ('IN', 'OUT', 'ADJUST', 'TRANSFER')),
        partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
        partner_name TEXT DEFAULT '',
        total_amount REAL NOT NULL DEFAULT 0,
        paid_amount REAL NOT NULL DEFAULT 0,
        payment_status TEXT NOT NULL CHECK(payment_status IN ('PAID', 'PARTIAL', 'UNPAID', 'NONE')) DEFAULT 'NONE',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 5. 库存流水明细表（只追加，不可篡改）
      CREATE TABLE IF NOT EXISTS stock_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER REFERENCES stock_orders(id) ON DELETE SET NULL,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
        move_type TEXT NOT NULL CHECK(move_type IN ('IN', 'OUT', 'ADJUST', 'TRANSFER')),
        qty_change REAL NOT NULL,
        balance_after REAL NOT NULL,
        unit_price REAL NOT NULL DEFAULT 0,
        price_unit TEXT DEFAULT '',
        price_ratio REAL NOT NULL DEFAULT 1,
        cost_snapshot REAL NOT NULL DEFAULT 0,
        line_amount REAL NOT NULL DEFAULT 0,
        location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
        batch_no TEXT DEFAULT '',
        partner_name TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 6. 往来收付款核销记录表
      CREATE TABLE IF NOT EXISTS payment_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES stock_orders(id) ON DELETE CASCADE,
        amount REAL NOT NULL,
        note TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 7. 系统基础设置表
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT DEFAULT (datetime('now', 'localtime'))
      );

      -- 索引
      CREATE INDEX IF NOT EXISTS idx_items_pinyin_full ON items(pinyin_full);
      CREATE INDEX IF NOT EXISTS idx_items_pinyin_initials ON items(pinyin_initials);
      CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
      CREATE INDEX IF NOT EXISTS idx_items_location ON items(location_id);
      CREATE INDEX IF NOT EXISTS idx_partners_pinyin ON partners(pinyin_full, pinyin_initials);
      CREATE INDEX IF NOT EXISTS idx_orders_type_status ON stock_orders(order_type, payment_status);
      CREATE INDEX IF NOT EXISTS idx_orders_partner ON stock_orders(partner_id);
      CREATE INDEX IF NOT EXISTS idx_orders_created ON stock_orders(created_at);
      CREATE INDEX IF NOT EXISTS idx_movements_item ON stock_movements(item_id);
      CREATE INDEX IF NOT EXISTS idx_movements_order ON stock_movements(order_id);
      CREATE INDEX IF NOT EXISTS idx_movements_created ON stock_movements(created_at);
      CREATE INDEX IF NOT EXISTS idx_payments_order ON payment_records(order_id);
    `);

    // 轻量字段迁移检查（兼容历史备份文件升级）
    this.ensureColumn('items', 'wholesale_price', 'REAL NOT NULL DEFAULT 0');
    this.ensureColumn('items', 'sub_unit', "TEXT DEFAULT ''");
    this.ensureColumn('items', 'unit_ratio', 'REAL DEFAULT 1');
    this.ensureColumn('items', 'price_by_sub_unit', 'INTEGER NOT NULL DEFAULT 0');
    if (this.ensureColumn('items', 'cost_price_by_sub_unit', 'INTEGER NOT NULL DEFAULT 0')) {
      db.exec('UPDATE items SET cost_price_by_sub_unit = price_by_sub_unit');
    }
    if (this.ensureColumn('items', 'wholesale_price_by_sub_unit', 'INTEGER NOT NULL DEFAULT 0')) {
      db.exec('UPDATE items SET wholesale_price_by_sub_unit = price_by_sub_unit');
    }
    this.ensureColumn('stock_movements', 'price_unit', "TEXT DEFAULT ''");
    this.ensureColumn('stock_movements', 'price_ratio', 'REAL NOT NULL DEFAULT 1');
    this.ensureColumn('items', 'pinyin_full', "TEXT DEFAULT ''");
    this.ensureColumn('items', 'pinyin_initials', "TEXT DEFAULT ''");
    this.ensureColumn('items', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('partners', 'pinyin_full', "TEXT DEFAULT ''");
    this.ensureColumn('partners', 'pinyin_initials', "TEXT DEFAULT ''");
    this.ensureColumn('stock_orders', 'is_voided', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('stock_orders', 'void_reason', "TEXT DEFAULT ''");
    this.ensureColumn('stock_orders', 'voided_at', "TEXT DEFAULT ''");
    this.ensureColumn('stock_orders', 'ref_order_id', 'INTEGER REFERENCES stock_orders(id) ON DELETE SET NULL');
    this.ensureColumn('stock_orders', 'order_tag', "TEXT DEFAULT ''");

    // 冷启动默认仅在库区为空时创建「默认库区」，不自动写入演示数据
    const locCount = db.prepare('SELECT COUNT(*) AS cnt FROM locations').get() as { cnt: number };
    if (locCount.cnt === 0) {
      db.prepare(
        'INSERT INTO locations (name, description, sort_order) VALUES (?, ?, ?)'
      ).run('默认库区', '默认存放区域', 0);
    }

    // 初始化默认基础设置（如果不存在）
    const defaultSettings: Array<[string, string]> = [
      ['shop_name', '极简进销存商行'],
      ['shop_phone', ''],
      ['shop_address', ''],
      ['order_footer_note', '请当面核对货品数量与规格，如有疑问请在收货后 24 小时内联系。'],
    ];
    const insertSetting = db.prepare(
      'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
    );
    for (const [k, v] of defaultSettings) {
      insertSetting.run(k, v);
    }
  }

  private ensureColumn(table: string, column: string, definition: string): boolean {
    const db = this.getConnection();
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      return true;
    }
    return false;
  }

  /**
   * 生成一致的 SQLite 快照（VACUUM INTO）防止 WAL 未刷盘导致损坏
   */
  public createBackupSnapshot(): string {
    this.ensureDirectories();
    const filename = `snapshot-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.db`;
    const targetPath = path.resolve(this.tmpDir, filename);
    if (!targetPath.startsWith(this.tmpDir + path.sep)) {
      throw new Error('Invalid snapshot path');
    }
    const db = this.getConnection();
    // VACUUM INTO accepts a SQL string literal; path is strictly server-generated inside tmpDir
    const escapedPath = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    return targetPath;
  }

  public listBackups(): BackupSnapshotInfo[] {
    this.ensureDirectories();
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(this.backupsDir);
    } catch {
      return [];
    }

    const list: BackupSnapshotInfo[] = [];
    for (const filename of entries) {
      if (!SAFE_BACKUP_FILENAME_RE.test(filename)) continue;
      const fullPath = path.resolve(this.backupsDir, filename);
      if (!fullPath.startsWith(this.backupsDir + path.sep)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const kind: BackupSnapshotInfo['kind'] = filename.startsWith('auto-')
          ? 'auto'
          : filename.startsWith('pre-restore-')
            ? 'pre-restore'
            : 'manual';
        list.push({
          filename,
          size: stat.size,
          created_at: stat.mtime.toISOString(),
          kind,
        });
      } catch {
        // ignore unreadable file
      }
    }

    return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  public createNamedBackup(prefix: 'auto' | 'manual'): BackupSnapshotInfo {
    this.ensureDirectories();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${prefix}-${stamp}-${crypto.randomUUID().slice(0, 4)}.db`;
    const targetPath = path.resolve(this.backupsDir, filename);
    if (!targetPath.startsWith(this.backupsDir + path.sep)) {
      throw new Error('Invalid backup path');
    }
    const escapedPath = targetPath.replace(/'/g, "''");
    this.getConnection().exec(`VACUUM INTO '${escapedPath}'`);
    const stat = fs.statSync(targetPath);
    return {
      filename,
      size: stat.size,
      created_at: stat.mtime.toISOString(),
      kind: prefix,
    };
  }

  public createAutoBackupIfDue(intervalHours = 24, keepAuto = 7): BackupSnapshotInfo | null {
    try {
      const db = this.getConnection();
      const hasData = db
        .prepare(
          'SELECT (SELECT COUNT(*) FROM items) + (SELECT COUNT(*) FROM stock_orders) AS total'
        )
        .get() as { total: number };
      if (!hasData || Number(hasData.total || 0) === 0) {
        return null;
      }

      const existing = this.listBackups().filter((b) => b.kind === 'auto');
      if (existing.length > 0) {
        const latestMs = Date.parse(existing[0].created_at);
        if (!Number.isNaN(latestMs) && Date.now() - latestMs < intervalHours * 3600 * 1000) {
          return null;
        }
      }

      const created = this.createNamedBackup('auto');
      const allAuto = this.listBackups().filter((b) => b.kind === 'auto');
      for (const stale of allAuto.slice(keepAuto)) {
        const p = this.resolveBackupFilePath(stale.filename);
        if (p) {
          try {
            fs.unlinkSync(p);
          } catch {
            // ignore cleanup error
          }
        }
      }
      return created;
    } catch {
      return null;
    }
  }

  public resolveBackupFilePath(filename: string): string | null {
    if (!SAFE_BACKUP_FILENAME_RE.test(filename)) return null;
    const targetPath = path.resolve(this.backupsDir, filename);
    if (!targetPath.startsWith(this.backupsDir + path.sep)) return null;
    if (!fs.existsSync(targetPath)) return null;
    try {
      if (!fs.statSync(targetPath).isFile()) return null;
    } catch {
      return null;
    }
    return targetPath;
  }

  /**
   * 安全恢复上传的 .db 文件：
   * 1. 校验 SQLite 文件头与 PRAGMA integrity_check
   * 2. 自动备份当前库至 data/backups/
   * 3. 关闭当前连接并清理 -wal/-shm
   * 4. 替换 inventory.db
   * 5. 重新打开连接并执行表结构兼容迁移
   */
  public restoreFromBuffer(buffer: Buffer): { backupFile: string } {
    if (!buffer || buffer.length < 100) {
      throw new Error('上传的文件过小，不是有效的 SQLite 数据库文件');
    }
    if (!buffer.subarray(0, 16).equals(SQLITE_HEADER)) {
      throw new Error('文件格式无效：缺少标准的 SQLite 文件头');
    }

    this.ensureDirectories();
    const tempRestorePath = path.resolve(
      this.tmpDir,
      `restore-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.db`
    );
    if (!tempRestorePath.startsWith(this.tmpDir + path.sep)) {
      throw new Error('Invalid restore path');
    }

    fs.writeFileSync(tempRestorePath, buffer);

    // 校验上传的数据库完整性与核心表
    let checkDb: DatabaseSync | null = null;
    try {
      checkDb = new DatabaseSync(tempRestorePath, { open: true });
      const checkResult = checkDb.prepare('PRAGMA integrity_check;').all() as Array<
        Record<string, unknown>
      >;
      const firstVal = checkResult[0] ? String(Object.values(checkResult[0])[0]) : '';
      if (firstVal.toLowerCase() !== 'ok') {
        throw new Error(`数据库完整性校验失败: ${firstVal}`);
      }
      // 校验是否包含至少核心表 items 或 stock_orders
      const tables = checkDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all() as Array<{ name: string }>;
      const tableNames = new Set(tables.map((t) => t.name));
      const requiredTables = ['locations', 'partners', 'items', 'stock_orders', 'stock_movements'];
      const missing = requiredTables.filter((t) => !tableNames.has(t));
      if (missing.length > 0) {
        throw new Error(`数据库结构不兼容，缺少必要数据表: ${missing.join(', ')}`);
      }
    } catch (err) {
      if (checkDb) {
        try {
          checkDb.close();
        } catch {
          // ignore
        }
      }
      try {
        fs.unlinkSync(tempRestorePath);
      } catch {
        // ignore
      }
      throw err;
    }

    if (checkDb) {
      checkDb.close();
    }

    // 备份当前数据库到 data/backups/
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFilename = `pre-restore-${timestamp}.db`;
    const backupPath = path.resolve(this.backupsDir, backupFilename);
    const escapedBackupPath = backupPath.replace(/'/g, "''");
    this.getConnection().exec(`VACUUM INTO '${escapedBackupPath}'`);

    // 关闭当前连接并清理 WAL/SHM
    this.close();
    for (const suffix of ['-wal', '-shm']) {
      const auxFile = `${this.dbPath}${suffix}`;
      if (fs.existsSync(auxFile)) {
        fs.unlinkSync(auxFile);
      }
    }

    try {
      fs.copyFileSync(tempRestorePath, this.dbPath);
      fs.unlinkSync(tempRestorePath);
      this.open();
      return { backupFile: backupFilename };
    } catch (err) {
      // 发生异常时尝试从刚刚生成的备份回滚
      try {
        if (fs.existsSync(backupPath)) {
          fs.copyFileSync(backupPath, this.dbPath);
        }
        this.open();
      } catch {
        // ignore secondary recovery error
      }
      throw err;
    }
  }
}

let defaultManager: DatabaseManager | null = null;

export function getDatabaseManager(): DatabaseManager {
  if (!defaultManager) {
    defaultManager = new DatabaseManager();
  }
  return defaultManager;
}
