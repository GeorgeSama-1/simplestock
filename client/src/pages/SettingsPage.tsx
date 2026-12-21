import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  MapPin,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { api, type AuthMode } from '../api';
import { appToast } from '../components/AppToast';
import { InstallApp } from '../components/InstallApp';
import type { AppSettings, Location } from '../types';

interface SettingsPageProps {
  privacyMode: boolean;
  authMode: AuthMode;
  onAuthTokenRefreshed: (token: string) => void;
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
  price_by_sub_unit?: number;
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
  authMode,
  onAuthTokenRefreshed,
  onSettingsUpdated,
  onDatabaseRestored,
}) => {
  const [activeSection, setActiveSection] = useState<'shop' | 'backup' | 'security'>('shop');

  // 基础设置（支持修改后失焦/回车自动保存，像原生 App 设置页一样免点保存按钮）
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [orderFooterNote, setOrderFooterNote] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');
  const savedSettingsRef = useRef<AppSettings | null>(null);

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
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // 访问密码修改（仅数据库模式）
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [settings, locs] = await Promise.all([api.getSettings(), api.getLocations()]);
    setShopName(settings.shop_name);
    setShopPhone(settings.shop_phone);
    setShopAddress(settings.shop_address);
    setOrderFooterNote(settings.order_footer_note);
    savedSettingsRef.current = settings;
    setLocations(locs);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const persistShopSettings = useCallback(
    async (forceToast = false) => {
      const next: AppSettings = {
        shop_name: shopName.trim(),
        shop_phone: shopPhone.trim(),
        shop_address: shopAddress.trim(),
        order_footer_note: orderFooterNote.trim(),
      };
      if (!next.shop_name) return;
      const prev = savedSettingsRef.current;
      if (
        !forceToast &&
        prev &&
        prev.shop_name === next.shop_name &&
        prev.shop_phone === next.shop_phone &&
        prev.shop_address === next.shop_address &&
        prev.order_footer_note === next.order_footer_note
      ) {
        return;
      }
      setSavingSettings(true);
      try {
        const updated = await api.updateSettings(next);
        savedSettingsRef.current = updated;
        onSettingsUpdated(updated);
        setSettingsMsg('已自动保存');
        appToast.success('店铺信息已自动保存');
      } catch (err) {
        appToast.error(err instanceof Error ? err.message : '自动保存失败');
      } finally {
        setSavingSettings(false);
      }
    },
    [shopName, shopPhone, shopAddress, orderFooterNote, onSettingsUpdated]
  );

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistShopSettings(true);
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    setLocError('');
    try {
      const addedName = newLocName.trim();
      await api.createLocation({ name: addedName, description: newLocDesc.trim() });
      setNewLocName('');
      setNewLocDesc('');
      const locs = await api.getLocations();
      setLocations(locs);
      appToast.success(`已添加库区「${addedName}」`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '添加库区失败';
      setLocError(msg);
      appToast.error(msg);
    }
  };

  const handleDeleteLocation = async (id: number) => {
    setLocError('');
    try {
      await api.deleteLocation(id);
      const locs = await api.getLocations();
      setLocations(locs);
      appToast.info('已删除库区');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '删除库区失败';
      setLocError(msg);
      appToast.error(msg);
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
    appToast.success('库区顺序已更新');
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
        price_by_sub_unit: (() => {
          const v = String(pick(r, ['按辅助单位计价(是/否)', '按辅助单位计价', '按斤计价', 'price_by_sub_unit'])).trim().toLowerCase();
          return v === '是' || v === '1' || v === 'true' ? 1 : 0;
        })(),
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

  const handleDownloadFile = async (key: string, url: string, fallbackName: string) => {
    setDownloadingKey(key);
    try {
      await api.downloadFile(url, fallbackName);
    } catch (err) {
      if (key === 'backup') {
        setRestoreMsg({
          type: 'err',
          text: err instanceof Error ? err.message : '数据库导出失败',
        });
      } else {
        setImportError(err instanceof Error ? err.message : '文件导出失败');
      }
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 4) {
      setPwdMsg({ type: 'err', text: '新密码至少 4 位' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdMsg({ type: 'err', text: '两次输入的新密码不一致' });
      return;
    }
    setChangingPwd(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      onAuthTokenRefreshed(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwdMsg({ type: 'ok', text: '访问密码已更新，其他已登录设备将自动失效' });
      appToast.success('访问密码已更新');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '修改密码失败';
      setPwdMsg({ type: 'err', text: msg });
      appToast.error(msg);
    } finally {
      setChangingPwd(false);
    }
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
      appToast.success('数据库已恢复');
      setPendingDbFile(null);
      await loadAll();
      onDatabaseRestored();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '数据库恢复失败';
      setRestoreMsg({
        type: 'err',
        text: msg,
      });
      appToast.error(msg);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="space-y-3.5">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-x-2">
            <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#1F2329]">
              设置
            </h1>
            <InstallApp />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            管理店铺信息、数据备份与安全设置
          </p>
        </div>

        {/* 3 栏轻量分段切换：店铺设置 / 数据备份 / 安全与账号 */}
        <div className="segmented-track grid grid-cols-3 w-full sm:w-auto sm:inline-flex text-xs">
          {(
            [
              { id: 'shop', label: '店铺设置', icon: Store },
              { id: 'backup', label: '数据备份', icon: Database },
              { id: 'security', label: '安全与账号', icon: ShieldCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] px-3 sm:px-4 py-1.5 font-medium transition-all whitespace-nowrap cursor-pointer ${
                  active ? 'segmented-btn-active' : 'segmented-btn-idle'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#D9463B]' : 'text-slate-400'}`}
                  strokeWidth={2}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 标签 1：店铺设置（抬头信息 + 存放库区） */}
      {activeSection === 'shop' && (
        <div key="shop" className="space-y-5 animate-page-enter">
          {/* 1. 单据抬头与基础设置（原生 App 自动保存，无需反复点击保存按钮） */}
          <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Store className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.85} />
            <h2 className="text-sm font-semibold text-[#1F2329]">单据抬头与店铺信息</h2>
          </div>
          <span className="text-[11px] text-slate-400">
            {savingSettings ? '正在保存...' : settingsMsg || '修改后自动保存'}
          </span>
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
                onBlur={() => void persistShopSettings()}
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
                onBlur={() => void persistShopSettings()}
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
              onBlur={() => void persistShopSettings()}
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
              onBlur={() => void persistShopSettings()}
              className="field-input w-full px-3 py-2 text-sm"
            />
          </div>
          <button type="submit" className="sr-only">
            保存抬头设置
          </button>
        </form>
      </section>

      {/* 2. 存放库区管理 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center gap-2">
          <MapPin className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.85} />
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
        </div>
      )}

      {/* 标签 2：数据备份（一键备份与恢复 + Excel 导入导出） */}
      {activeSection === 'backup' && (
        <div key="backup" className="space-y-5 animate-page-enter">
          {/* Excel 批量导入导出 */}
          <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-[#111318]">Excel 批量导入与库存导出</h2>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2.5">
            <button
              type="button"
              disabled={downloadingKey === 'template'}
              onClick={() =>
                void handleDownloadFile(
                  'template',
                  '/api/items/template.xlsx',
                  'inventory-import-template.xlsx'
                )
              }
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              {downloadingKey === 'template' ? '下载中...' : '下载商品导入模板 (.xlsx)'}
            </button>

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

            <button
              type="button"
              disabled={downloadingKey === 'items'}
              onClick={() =>
                void handleDownloadFile(
                  'items',
                  `/api/items/export.xlsx${privacyMode ? '?hideCost=1' : ''}`,
                  'inventory-export.xlsx'
                )
              }
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs whitespace-nowrap sm:ml-auto disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              {downloadingKey === 'items' ? '导出中...' : '导出全量库存台账 (.xlsx)'}
            </button>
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

      {/* 4. 数据备份与恢复 */}
      <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center gap-2">
          <Database className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.85} />
          <h2 className="text-sm font-semibold text-[#1F2329]">数据备份与恢复</h2>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            定期把整店货品、单据和账目导出为一个备份文件保存，换手机、换电脑或迁移服务器时直接上传即可恢复。恢复前系统会自动留一份旧数据备份，防止误操作覆盖。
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
              disabled={downloadingKey === 'backup'}
              onClick={() =>
                void handleDownloadFile('backup', '/api/backup/export', 'simple-inventory.db')
              }
              className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingKey === 'backup' ? '正在生成快照...' : '导出完整数据库 (.db)'}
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
      )}

      {/* 标签 3：安全与账号（访问密码） */}
      {activeSection === 'security' && (
        <div key="security" className="space-y-5 animate-page-enter">
          <section className="surface-card overflow-hidden">
        <div className="surface-header px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-slate-500 shrink-0" />
            <h2 className="text-sm font-semibold text-[#111318]">全站访问密码门禁</h2>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            {authMode === 'env' ? '环境变量接管模式' : '数据库哈希模式'}
          </span>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          {authMode === 'env' ? (
            <p className="text-xs leading-relaxed text-slate-600">
              当前访问密码由服务器环境变量{' '}
              <code className="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[11px] text-[#111318]">
                ACCESS_PASSWORD
              </code>{' '}
              统一控制。如需修改，请直接更新服务器环境配置并重启服务。
            </p>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <p className="text-xs leading-relaxed text-slate-500">
                密码经服务端加盐哈希保存在数据库中；修改密码后，其他已登录会话将立即失效。
              </p>

              {pwdMsg && (
                <div
                  className={`rounded-lg px-3.5 py-2 text-xs ring-1 ring-inset ${
                    pwdMsg.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/20'
                      : 'bg-rose-50 text-rose-700 ring-rose-600/15'
                  }`}
                >
                  {pwdMsg.text}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    当前密码
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="输入当前密码"
                    className="field-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    新密码
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="至少 4 位"
                    className="field-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    确认新密码
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="再次输入新密码"
                    className="field-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={changingPwd}
                  className="btn-primary rounded-lg px-4 py-2 text-xs disabled:opacity-50 cursor-pointer"
                >
                  {changingPwd ? '更新中...' : '更新访问密码'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
        </div>
      )}
    </div>
  );
};
