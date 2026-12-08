import {
  Box,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Ellipsis,
  Eye,
  EyeOff,
  FilePlus2,
  History,
  LayoutDashboard,
  Lock,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken, setUnauthorizedHandler, type AuthMode } from './api';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { OrderPrintModal } from './components/OrderPrintModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { usePrivacyMode } from './hooks/usePrivacyMode';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgerPage } from './pages/LedgerPage';
import { OrdersPartnersPage } from './pages/OrdersPartnersPage';
import { QuickOrderPage } from './pages/QuickOrderPage';
import { SettingsPage } from './pages/SettingsPage';
import type {
  AppSettings,
  Item,
  NavTab,
  OrderType,
  Partner,
  PaymentStatus,
  StockOrderDetail,
} from './types';

// 严格 6 项左侧导航
const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: '概览', shortLabel: '概览', icon: LayoutDashboard },
  { id: 'inventory', label: '库存台账', shortLabel: '库存', icon: Boxes },
  { id: 'quick-order', label: '开单出入库', shortLabel: '开单', icon: FilePlus2 },
  { id: 'orders-partners', label: '单据与往来', shortLabel: '单据', icon: ClipboardList },
  { id: 'ledger', label: '流水记录', shortLabel: '流水', icon: History },
  { id: 'settings', label: '设置与数据', shortLabel: '设置', icon: Settings },
];

const MOBILE_PRIMARY_TABS: NavTab[] = ['dashboard', 'inventory', 'quick-order', 'orders-partners'];

const DEFAULT_SETTINGS: AppSettings = {
  shop_name: '极简进销存商行',
  shop_phone: '',
  shop_address: '',
  order_footer_note: '',
};

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>('db');
  const [authenticated, setAuthenticated] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const { privacyMode, togglePrivacyMode } = usePrivacyMode();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // 跨页联动状态
  const [inventoryStatusFilter, setInventoryStatusFilter] = useState<'all' | 'low' | 'out'>('all');
  const [externalItemId, setExternalItemId] = useState<number | null>(null);
  const [quickOrderMode, setQuickOrderMode] = useState<OrderType>('OUT');
  const [preloadOrderItem, setPreloadOrderItem] = useState<Item | null>(null);
  const [ordersPaymentFilter, setOrdersPaymentFilter] = useState<PaymentStatus | 'ALL' | 'OPEN'>('ALL');
  const [ordersPartnerId, setOrdersPartnerId] = useState<number | null>(null);
  const [printOrder, setPrintOrder] = useState<StockOrderDetail | null>(null);

  const checkAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthMode(status.mode);
      setAuthenticated(status.authenticated);
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthenticated(false);
      setCmdOpen(false);
      setPrintOrder(null);
      void checkAuthStatus();
    });
    void checkAuthStatus();
    return () => setUnauthorizedHandler(null);
  }, [checkAuthStatus]);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
    } catch {
      // ignore initial error
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      void loadSettings();
    }
  }, [authenticated, loadSettings]);

  // 全局 Ctrl+K / Cmd+K 快捷命令面板（仅解锁后响应）
  useEffect(() => {
    if (!authenticated) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authenticated]);

  const handleLockApp = async () => {
    try {
      await api.logout();
    } catch {
      // ignore logout network error
    }
    setAuthToken(null);
    setAuthenticated(false);
    setCmdOpen(false);
    setPrintOrder(null);
    setMobileMenuOpen(false);
    void checkAuthStatus();
  };

  const navigate = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleOpenOrderPrintById = async (orderId: number) => {
    const detail = await api.getOrderDetail(orderId);
    setPrintOrder(detail);
  };

  const handleStartOrder = (mode: OrderType, item?: Item) => {
    setQuickOrderMode(mode);
    if (item) setPreloadOrderItem(item);
    navigate('quick-order');
  };

  const handleSelectItemGlobal = (itemOrId: Item | number) => {
    const id = typeof itemOrId === 'number' ? itemOrId : itemOrId.id;
    setExternalItemId(id);
    navigate('inventory');
  };

  const handleSelectPartnerGlobal = (partner: Partner) => {
    setOrdersPartnerId(partner.id);
    setOrdersPaymentFilter('ALL');
    navigate('orders-partners');
  };

  const handleNavClick = (tab: NavTab) => {
    if (tab === 'inventory') setInventoryStatusFilter('all');
    if (tab === 'orders-partners') {
      setOrdersPaymentFilter('ALL');
      setOrdersPartnerId(null);
    }
    navigate(tab);
  };

  const currentNavMeta = NAV_ITEMS.find((n) => n.id === activeTab)!;
  const isSecondaryMobileTab = !MOBILE_PRIMARY_TABS.includes(activeTab);

  if (authChecking) {
    return (
      <div className="min-h-dvh w-full bg-[#F6F7F9] flex items-center justify-center">
        <div className="text-xs text-slate-400">正在检查访问权限...</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthGate
        mode={authMode}
        onAuthenticated={(token, nextMode) => {
          setAuthToken(token);
          setAuthMode(nextMode);
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#F6F7F9] text-[#111318]">
      {/* PC 左侧可折叠窄导航栏（严格 6 项） */}
      <aside
        className={`hidden md:flex flex-col border-r border-[#E6E8EC] bg-[#FAFAFB] transition-[width] duration-150 shrink-0 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[228px]'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#ECEEF2] px-3.5">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-b from-[#232833] to-[#111318] text-white shadow-[0_1px_2px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.16)]">
                <Box className="h-4 w-4" strokeWidth={2.1} />
              </div>
              <span className="text-[14px] font-semibold tracking-[-0.02em] text-[#111318] truncate">
                极简进销存
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-[#111318] transition-colors cursor-pointer mx-auto md:mx-0"
            title={sidebarCollapsed ? '展开导航栏' : '收起导航栏'}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-[#111318] shadow-[0_1px_2.5px_rgba(15,23,42,0.07),0_0_0_1px_rgba(15,23,42,0.06)]'
                    : 'text-[#5B6475] hover:bg-[#EFEFF3]/80 hover:text-[#111318]'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    active ? 'text-[#111318] stroke-[2.1]' : 'text-[#7A8394] group-hover:text-[#111318]'
                  }`}
                />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!sidebarCollapsed && (
          <div className="border-t border-[#ECEEF2] px-3.5 py-3">
            <div className="rounded-lg bg-[#F1F3F6]/80 px-2.5 py-2 text-[11px] font-medium text-[#5B6475] truncate">
              {settings.shop_name}
            </div>
          </div>
        )}
      </aside>

      {/* 移动端侧边抽屉导航 */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden bg-[#0F172A]/30 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col bg-[#FAFAFB] border-r border-[#E6E8EC] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-13 items-center justify-between border-b border-[#ECEEF2] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-b from-[#232833] to-[#111318] text-white shadow-sm">
                  <Box className="h-4 w-4" strokeWidth={2.1} />
                </div>
                <span className="text-sm font-semibold tracking-[-0.02em] text-[#111318]">
                  极简进销存
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/70 hover:text-[#111318]"
                aria-label="关闭菜单"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all ${
                      active
                        ? 'bg-white text-[#111318] shadow-[0_1px_2.5px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.06)]'
                        : 'text-[#5B6475] active:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#111318]' : 'text-[#7A8394]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-[#ECEEF2] px-4 py-3 text-xs text-slate-400 truncate">
              {settings.shop_name}
            </div>
          </aside>
        </div>
      )}

      {/* 右侧主容器 */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* 磨砂玻璃质感顶部栏 */}
        <header className="flex h-12 md:h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E6E8EC]/90 bg-white/85 backdrop-blur-md px-3 sm:px-5 lg:px-7 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
              aria-label="打开导航菜单"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden lg:inline text-xs font-medium text-slate-400 whitespace-nowrap">
                {settings.shop_name}
              </span>
              <span className="hidden lg:inline text-slate-300 text-xs">/</span>
              <span className="text-[14px] font-semibold tracking-[-0.015em] text-[#111318] whitespace-nowrap truncate">
                {currentNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex h-9 sm:h-8 items-center justify-center gap-2 rounded-lg bg-[#F1F3F6]/90 px-2.5 sm:px-3 text-xs text-slate-500 shadow-[inset_0_1px_1px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.06)] hover:bg-[#E9ECF1] hover:text-[#111318] transition-colors whitespace-nowrap cursor-pointer"
              title="全局拼音搜索 (Ctrl+K)"
              aria-label="全局拼音搜索"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden sm:inline">拼音速查...</span>
              <kbd className="hidden md:inline-block rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 shadow-[0_1px_1px_rgba(15,23,42,0.06),0_0_0_1px_rgba(15,23,42,0.06)]">
                Ctrl K
              </kbd>
            </button>

            {/* 防窥模式常驻切换按钮 (Alt+H) */}
            <button
              type="button"
              onClick={togglePrivacyMode}
              title="防窥模式：隐藏进价、库存货值与毛利 (快捷键 Alt+H)"
              aria-label={privacyMode ? '关闭防窥模式' : '开启防窥模式'}
              className={`inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap cursor-pointer ${
                privacyMode ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {privacyMode ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">防窥已开</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">防窥模式</span>
                </>
              )}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => void handleLockApp()}
              title="锁定系统并返回密码门禁"
              aria-label="锁定系统"
              className="btn-secondary inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden lg:inline">锁定</span>
            </button>
          </div>
        </header>

        {/* 主内容视口 */}
        <main className="flex-1 overflow-y-auto px-3.5 pt-4 pb-20 sm:px-5 sm:pt-5 sm:pb-20 md:px-6 md:py-6 lg:px-7">
          <div className="mx-auto max-w-[1400px]" key={refreshNonce}>
            {activeTab === 'dashboard' && (
              <DashboardPage
                privacyMode={privacyMode}
                onGoInventoryAlert={() => {
                  setInventoryStatusFilter('low');
                  navigate('inventory');
                }}
                onGoUnpaidOrders={() => {
                  setOrdersPaymentFilter('OPEN');
                  setOrdersPartnerId(null);
                  navigate('orders-partners');
                }}
                onQuickRestock={(item) => handleStartOrder('IN', item)}
                onStartOrder={(mode) => handleStartOrder(mode)}
                onOpenOrderPrint={(id) => void handleOpenOrderPrintById(id)}
                onSelectItem={(id) => handleSelectItemGlobal(id)}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryPage
                privacyMode={privacyMode}
                initialStatusFilter={inventoryStatusFilter}
                externalSelectedItemId={externalItemId}
                onClearExternalItem={() => setExternalItemId(null)}
                onQuickOrderWithItem={(mode, item) => handleStartOrder(mode, item)}
              />
            )}

            {activeTab === 'quick-order' && (
              <QuickOrderPage
                initialMode={quickOrderMode}
                preloadItem={preloadOrderItem}
                onClearPreload={() => setPreloadOrderItem(null)}
                onOpenPrintModal={(order) => setPrintOrder(order)}
              />
            )}

            {activeTab === 'orders-partners' && (
              <OrdersPartnersPage
                privacyMode={privacyMode}
                initialPaymentFilter={ordersPaymentFilter}
                initialPartnerId={ordersPartnerId}
                onClearExternalFilter={() => setOrdersPartnerId(null)}
                onOpenPrintModal={(order) => setPrintOrder(order)}
              />
            )}

            {activeTab === 'ledger' && <LedgerPage privacyMode={privacyMode} />}

            {activeTab === 'settings' && (
              <SettingsPage
                privacyMode={privacyMode}
                authMode={authMode}
                onAuthTokenRefreshed={(token) => setAuthToken(token)}
                onSettingsUpdated={(s) => setSettings(s)}
                onDatabaseRestored={() => {
                  void loadSettings();
                  setRefreshNonce((n) => n + 1);
                }}
              />
            )}
          </div>
        </main>

        {/* 移动端底部磨砂导航栏 */}
        <nav
          aria-label="移动端主导航"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid h-14 grid-cols-5 border-t border-[#E6E8EC] bg-white/92 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.04)]"
        >
          {MOBILE_PRIMARY_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#111318]' : 'text-slate-400'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-[#111318]" />
                )}
                <Icon className={`h-4.5 w-4.5 ${active ? 'stroke-[2.25]' : ''}`} />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isSecondaryMobileTab ? 'text-[#111318]' : 'text-slate-400'
            }`}
          >
            {isSecondaryMobileTab && (
              <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-[#111318]" />
            )}
            <Ellipsis className="h-4.5 w-4.5" />
            <span>{isSecondaryMobileTab ? currentNavMeta.shortLabel : '更多'}</span>
          </button>
        </nav>
      </div>

      {/* 全局 Ctrl+K 命令面板 */}
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={navigate}
        onSelectItem={(it) => handleSelectItemGlobal(it)}
        onSelectPartner={handleSelectPartnerGlobal}
        onStartQuickOrder={handleStartOrder}
        onTogglePrivacy={togglePrivacyMode}
        privacyMode={privacyMode}
      />

      {/* A4 / 80mm 出库单打印与 PNG 导出弹窗 */}
      <OrderPrintModal
        order={printOrder}
        settings={settings}
        onClose={() => setPrintOrder(null)}
      />

      <OfflineIndicator />
    </div>
  );
}
