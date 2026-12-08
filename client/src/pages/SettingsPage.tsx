import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../api';
import type { AppSettings, Location } from '../types';

interface SettingsPageProps {
  privacyMode: boolean;
  onSettingsUpdated: (settings: AppSettings) => void;
  onDatabaseRestored: () => void;
}

interface ParsedImportRow {
  sku_code?: string;
  name: string;
  category?: string;
  spec?: string;
  unit?: string;
  sub_unit?: string;
  unit_ratio?: number;
  cost_price?: number;
  sale_price?: number;
  wholesale_price?: number;
  initial_qty?: number;
  min_stock?: number;
  location_name?: string;
  note?: string;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  privacyMode,
  onSettingsUpdated,
  onDatabaseRestored,
}) => {
  // 基础设置
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [orderFooterNote, setOrderFooterNote] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');

  // 库区管理
  const [locations, setLocations] = useState<Location[]>([]);
  const [newLocName, setNewLocName] = useState('');
  const [newLocDesc, setNewLocDesc] = useState('');
  const [locError, setLocError] = useState('');

  // Excel 批量导入
  const [previewRows, setPreviewRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    total: number;
    imported: number;
    skipped: number;
    errors: Array<{ row: number; name: string; reason: string }>;
  } | null>(null);
  const [importError, setImportError] = useState('');

  // 数据库恢复
  const [pendingDbFile, setPendingDbFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [settings, locs] = await Promise.all([api.getSettings(), api.getLocations()]);
    setShopName(settings.shop_name);
    setShopPhone(settings.shop_phone);
    setShopAddress(settings.shop_address);
    setOrderFooterNote(settings.order_footer_note);
    setLocations(locs);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg('');
    try {
      const updated = await api.updateSettings({
        shop_name: shopName,
        shop_phone: shopPhone,
        shop_address: shopAddress,
        order_footer_note: orderFooterNote,
      });
      onSettingsUpdated(updated);
      setSettingsMsg('抬头与打印设置已保存');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    setLocError('');
    try {
      await api.createLocation({ name: newLocName.trim(), description: newLocDesc.trim() });
      setNewLocName('');
      setNewLocDesc('');
      const locs = await api.getLocations();
      setLocations(locs);
    } catch (err) {
      setLocError(err instanceof Error ? err.message : '添加库区失败');
    }
  };

  const handleDeleteLocation = async (id: number) => {
    setLocError('');
    try {
      await api.deleteLocation(id);
      const locs = await api.getLocations();
      setLocations(locs);
    } catch (err) {
      setLocError(err instanceof Error ? err.message : '删除库区失败');
    }
  };

  const handleMoveLocation = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= locations.length) return;
    const next = [...locations];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setLocations(next);
    const updated = await api.reorderLocations(next.map((l) => l.id));
    setLocations(updated);
  };

  // 客户端解析上传的 Excel 文件用于预览与校验
  const handleExcelFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImportResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
      });

      const pick = (row: Record<string, unknown>, keys: string[]) => {
        for (const k of keys) {
          if (row[k] !== undefined && row[k] !== '') return row[k];
        }
        return '';
      };

      const parsed: ParsedImportRow[] = rawRows.map((r) => ({
        sku_code: String(pick(r, ['商品编码(留空自动生成)', '商品编码', 'sku_code'])).trim(),
        name: String(pick(r, ['品名(必填)', '品名', '商品名称', 'name'])).trim(),
        category: String(pick(r, ['分类', '商品分类', 'category'])).trim(),
        spec: String(pick(r, ['规格', 'spec'])).trim(),
        unit: String(pick(r, ['主单位(必填)', '主单位', '单位', 'unit']) || '箱').trim(),
        sub_unit: String(pick(r, ['辅助单位', 'sub_unit'])).trim(),
        unit_ratio: Number(pick(r, ['换算比例', 'unit_ratio'])) || 1,
        cost_price: Number(pick(r, ['参考进价', '移动加权成本', '进价', 'cost_price'])) || 0,
        sale_price: Number(pick(r, ['默认售价', '售价', 'sale_price'])) || 0,
        wholesale_price: Number(pick(r, ['批发价', 'wholesale_price'])) || 0,
        initial_qty: Number(pick(r, ['期初库存', '当前库存', 'initial_qty'])) || 0,
        min_stock: Number(pick(r, ['低库存预警', '预警值', 'min_stock'])) || 0,
        location_name: String(pick(r, ['存放库区', '库区', 'location_name'])).trim(),
        note: String(pick(r, ['备注', 'note'])).trim(),
      }));

      if (parsed.length === 0) {
        setImportError('表格中未读取到任何数据行');
        return;
      }
      setPreviewRows(parsed);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析 Excel 文件失败');
    }
  };

  const handleConfirmImport = async () => {
    if (previewRows.length === 0) return;
    setImporting(true);
    setImportError('');
    try {
      const res = await api.importItems(
        previewRows as unknown as Array<Record<string, unknown>>
      );
      setImportResult(res);
      setPreviewRows([]);
      void loadAll();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '批量导入失败');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadBackup = () => {
    const a = document.createElement('a');
    a.href = '/api/backup/export';
    a.download = '';
    a.click();
  };

  const handleConfirmRestore = async () => {
    if (!pendingDbFile) return;
    setRestoring(true);
    setRestoreMsg(null);
    try {
      const res = await api.restoreDatabase(pendingDbFile);
      setRestoreMsg({
        type: 'ok',
        text: `${res.message}（旧库备份：data/backups/${res.backupFile}）`,
      });
      setPendingDbFile(null);
      await loadAll();
      onDatabaseRestored();
    } catch (err) {
      setRestoreMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '数据库恢复失败',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-5xl">
      <div>
        <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#111318]">
          设置与数据迁移
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          管理出库单抬头、存放库区、Excel 批量建档以及本地与服务器之间的 .db 零损迁移
        </p>
      </div>

      {/* 1. 单据抬头与基础设置 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3">
          <h2 className="text-sm font-semibold text-[#111318]">单据抬头与店铺信息</h2>
        </div>
        <form onSubmit={handleSaveSettings} className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                店铺 / 商行抬头名称
              </label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="显示在 A4 出库单与 80mm 小票顶部"
                className="field-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">联系电话</label>
              <input
                type="text"
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                placeholder="选填，印在单据抬头下方"
                className="field-input w-full px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">商行地址</label>
            <input
              type="text"
              value={shopAddress}
              onChange={(e) => setShopAddress(e.target.value)}
              placeholder="如：农贸批发市场 B 区 18 号档口"
              className="field-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">单据底部提示语</label>
            <input
              type="text"
              value={orderFooterNote}
              onChange={(e) => setOrderFooterNote(e.target.value)}
              className="field-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-emerald-700">{settingsMsg}</span>
            <button
              type="submit"
              disabled={savingSettings}
              className="btn-primary rounded-lg px-4 py-2 text-xs disabled:opacity-50"
            >
              {savingSettings ? '保存中...' : '保存抬头设置'}
            </button>
          </div>
        </form>
      </section>

      {/* 2. 存放库区管理 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3">
          <h2 className="text-sm font-semibold text-[#111318]">存放库区 / 堆位分区管理</h2>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          {locError && (
            <div className="rounded-lg bg-rose-50 px-3.5 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/15">
              {locError}
            </div>
          )}

          <form
            onSubmit={handleAddLocation}
            className="grid grid-cols-1 sm:grid-cols-[1fr_14rem_auto] gap-2"
          >
            <input
              type="text"
              required
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              placeholder="新库区名称（如：A区干货地堆、冷库1号）"
              className="field-input w-full px-3 py-2 sm:py-1.5 text-xs"
            />
            <input
              type="text"
              value={newLocDesc}
              onChange={(e) => setNewLocDesc(e.target.value)}
              placeholder="位置说明（可选）"
              className="field-input w-full px-3 py-2 sm:py-1.5 text-xs"
            />
            <button
              type="submit"
              className="btn-primary inline-flex items-center justify-center gap-1 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              添加库区
            </button>
          </form>

          <div className="divide-y divide-[#EEF0F4] rounded-xl border border-[#ECEEF2] overflow-hidden">
            {locations.map((loc, idx) => (
              <div
                key={loc.id}
                className="flex items-center justify-between px-3.5 py-2.5 text-xs transition-colors hover:bg-[#F8F9FB]"
              >
                <div>
                  <div className="font-medium text-[#111318]">{loc.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {loc.description || '无说明'} · {loc.item_count || 0} 种商品
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleMoveLocation(idx, -1)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#111318] disabled:opacity-30 transition-colors cursor-pointer"
                    title="上移"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === locations.length - 1}
                    onClick={() => void handleMoveLocation(idx, 1)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#111318] disabled:opacity-30 transition-colors cursor-pointer"
                    title="下移"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={locations.length <= 1}
                    onClick={() => void handleDeleteLocation(loc.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 transition-colors cursor-pointer"
                    title="删除库区"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Excel 批量导入导出 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-[#111318]">Excel 批量导入与库存导出</h2>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2.5">
            <a
              href="/api/items/template.xlsx"
              download
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              下载商品导入模板 (.xlsx)
            </a>

            <label className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              上传 Excel 预览导入
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleExcelFileSelect}
                className="hidden"
              />
            </label>

            <a
              href={`/api/items/export.xlsx${privacyMode ? '?hideCost=1' : ''}`}
              download
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap sm:ml-auto"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              导出全量库存台账 (.xlsx)
            </a>
          </div>

          {importError && (
            <div className="rounded-lg bg-rose-50 px-3.5 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/15">
              {importError}
            </div>
          )}

          {importResult && (
            <div className="rounded-xl bg-emerald-50/80 p-3.5 text-xs text-emerald-900 ring-1 ring-inset ring-emerald-600/20 space-y-1.5">
              <div className="font-medium flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                导入完成：共 {importResult.total} 行，成功导入 {importResult.imported} 项，跳过{' '}
                {importResult.skipped} 项
              </div>
              {importResult.errors.length > 0 && (
                <ul className="list-disc pl-5 text-[11px] text-amber-800 space-y-0.5">
                  {importResult.errors.slice(0, 8).map((e, i) => (
                    <li key={i}>
                      第 {e.row} 行（{e.name}）：{e.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {previewRows.length > 0 && (
            <div className="space-y-3 rounded-xl border border-[#ECEEF2] bg-[#F8F9FB] p-3.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs font-medium text-[#111318]">
                  已解析 {previewRows.length} 条商品数据，确认无误后导入：
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewRows([])}
                    className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleConfirmImport}
                    className="btn-primary rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    {importing ? '导入中...' : `确认批量导入 (${previewRows.length})`}
                  </button>
                </div>
              </div>

              <div className="max-h-56 overflow-auto rounded-lg border border-[#ECEEF2] bg-white">
                <table className="w-full text-xs">
                  <thead className="surface-header text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">品名</th>
                      <th className="px-3 py-2 text-left font-medium">规格 / 单位</th>
                      <th className="px-3 py-2 text-right font-medium">进价</th>
                      <th className="px-3 py-2 text-right font-medium">售价</th>
                      <th className="px-3 py-2 text-right font-medium">期初库存</th>
                      <th className="px-3 py-2 text-left font-medium">库区</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F4]">
                    {previewRows.slice(0, 50).map((r, i) => (
                      <tr key={i} className={!r.name ? 'bg-rose-50/70' : 'hover:bg-[#F8F9FB]'}>
                        <td className="px-3 py-2 font-medium text-[#111318]">
                          {r.name || <span className="text-rose-600">（缺少品名）</span>}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {r.spec || '-'} / {r.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {r.cost_price}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#111318]">
                          {r.sale_price}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {r.initial_qty}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {r.location_name || '默认库区'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. 平滑迁移中心：本地 -> 服务器零损迁移 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center gap-2">
          <Database className="h-4 w-4 text-slate-500 shrink-0" />
          <h2 className="text-sm font-semibold text-[#111318]">
            平滑迁移中心（本地 → 服务器零损迁移）
          </h2>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            系统底层采用 SQLite 单文件存储（
            <code className="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[11px] text-[#111318]">
              ./data/inventory.db
            </code>
            ）。导出时自动调用{' '}
            <code className="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[11px] text-[#111318]">
              VACUUM INTO
            </code>{' '}
            生成完整一致的快照文件，避免 WAL 未刷盘损坏；上传恢复时将严格校验文件完整性，并在覆盖前自动备份旧库至{' '}
            <code className="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[11px] text-[#111318]">
              data/backups/
            </code>
            。
          </p>

          {restoreMsg && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs ring-1 ring-inset ${
                restoreMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/20'
                  : 'bg-rose-50 text-rose-700 ring-rose-600/15'
              }`}
            >
              {restoreMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              导出完整数据库 (.db)
            </button>

            <label className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs whitespace-nowrap cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              上传并恢复数据库 (.db)
              <input
                type="file"
                accept=".db,.sqlite,.sqlite3"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = '';
                  setRestoreMsg(null);
                  setPendingDbFile(file);
                }}
                className="hidden"
              />
            </label>
          </div>

          {pendingDbFile && (
            <div className="rounded-xl bg-amber-50/80 p-4 ring-1 ring-inset ring-amber-600/20 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    确认使用「{pendingDbFile.name}」（{(pendingDbFile.size / 1024).toFixed(1)} KB）覆盖当前数据库？
                  </div>
                  <div className="mt-1 text-amber-800/90">
                    执行前后端会自动备份当前数据库到 data/backups/，并通过 PRAGMA integrity_check 校验新库完整性。
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDbFile(null)}
                  className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={handleConfirmRestore}
                  className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-medium text-white shadow-[0_1px_2px_rgba(120,53,15,0.28)] hover:bg-amber-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {restoring ? '校验并恢复中...' : '确认安全恢复'}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
