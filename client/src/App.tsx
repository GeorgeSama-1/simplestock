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
  Search,
  Settings,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken, setUnauthorizedHandler, type AuthMode } from './api';
import { appToast, AppToastHost } from './components/AppToast';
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

// 严格 6 项极简导航（日常口语化命名，零学习成本）
const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: '今日', shortLabel: '今日', icon: LayoutDashboard },
  { id: 'quick-order', label: '快速开单', shortLabel: '开单', icon: FilePlus2 },
  { id: 'inventory', label: '货品库存', shortLabel: '货品', icon: Boxes },
  { id: 'orders-partners', label: '单据账本', shortLabel: '账本', icon: ClipboardList },
  { id: 'ledger', label: '变动明细', shortLabel: '明细', icon: History },
  { id: 'settings', label: '设置', shortLabel: '设置', icon: Settings },
];

const MOBILE_PRIMARY_TABS: NavTab[] = ['dashboard', 'quick-order', 'inventory', 'orders-partners'];

const DEFAULT_SETTINGS: AppSettings = {
  shop_name: '极简进销存商行',
  shop_phone: '',
  shop_address: '',
  order_footer_note: '',
};

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authNetworkError, setAuthNetworkError] = useState(false);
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
  const [ordersOrderTypeFilter, setOrdersOrderTypeFilter] = useState<OrderType | 'ALL'>('ALL');
  const [ordersPartnerId, setOrdersPartnerId] = useState<number | null>(null);
  const [settingsSection, setSettingsSection] = useState<'shop' | 'backup' | 'security'>('shop');
  const [printOrder, setPrintOrder] = useState<StockOrderDetail | null>(null);

  const checkAuthStatus = useCallback(async (withRetry = true) => {
    setAuthNetworkError(false);
    const maxAttempts = withRetry ? 3 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const status = await api.getAuthStatus();
        setAuthMode(status.mode);
        setAuthenticated(status.authenticated);
        setAuthNetworkError(false);
        setAuthChecking(false);
        return;
      } catch {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt === 1 ? 450 : 1100));
        }
      }
    }
    // 移动端冷启动若因网络尚未唤醒导致请求失败，不误判为退出登录，提示重试
    setAuthNetworkError(true);
    setAuthChecking(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthenticated(false);
      setCmdOpen(false);
      setPrintOrder(null);
      void checkAuthStatus(false);
    });
    void checkAuthStatus(true);
    return () => setUnauthorizedHandler(null);
  }, [checkAuthStatus]);

  useEffect(() => {
    if (!authNetworkError) return;
    const retryWhenOnline = () => {
      if (document.visibilityState !== 'hidden') {
        setAuthChecking(true);
        void checkAuthStatus(true);
      }
    };
    window.addEventListener('online', retryWhenOnline);
    document.addEventListener('visibilitychange', retryWhenOnline);
    return () => {
      window.removeEventListener('online', retryWhenOnline);
      document.removeEventListener('visibilitychange', retryWhenOnline);
    };
  }, [authNetworkError, checkAuthStatus]);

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
    setOrdersOrderTypeFilter('ALL');
    navigate('orders-partners');
  };

  const handleNavClick = (tab: NavTab) => {
    if (tab === 'inventory') setInventoryStatusFilter('all');
    if (tab === 'orders-partners') {
      setOrdersPaymentFilter('ALL');
      setOrdersOrderTypeFilter('ALL');
      setOrdersPartnerId(null);
    }
    if (tab === 'settings') {
      setSettingsSection('shop');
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

  if (authNetworkError && !authenticated) {
    return (
      <div className="min-h-dvh w-full bg-[#F7F8FA] flex items-center justify-center p-5">
        <div className="surface-card w-full max-w-[360px] p-6 text-center space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Lock className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-[#1F2329]">暂时无法连接服务器</h1>
            <p className="text-xs leading-relaxed text-slate-500">
              可能是手机网络刚唤醒或服务正在启动，登录状态尚未失效，请点下方按钮重试。
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAuthChecking(true);
              void checkAuthStatus(true);
            }}
            className="btn-primary w-full rounded-lg py-2.5 text-sm font-medium cursor-pointer"
          >
            重新连接
          </button>
        </div>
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
    <div className="flex h-dvh w-full overflow-hidden bg-[#F7F8FA] text-[#1F2329]">
      {/* PC 左侧极简纯白导航栏（严格 6 项） */}
      <aside
        className={`hidden md:flex flex-col border-r border-[#F0F1F5] bg-white transition-[width] duration-150 shrink-0 ${
          sidebarCollapsed ? 'w-[70px]' : 'w-[228px]'
        }`}
      >
        <div className="flex h-15 items-center justify-between px-4">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[#EA584C] to-[#D9463B] text-white shadow-[0_3px_10px_-2px_rgba(217,70,59,0.4)]">
                <Box className="h-4 w-4" strokeWidth={2.1} />
              </div>
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#1F2329] truncate">
                极简进销存
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-[#1F2329] transition-colors cursor-pointer mx-auto md:mx-0"
            title={sidebarCollapsed ? '展开导航栏' : '收起导航栏'}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#FFF2F0] text-[#C8382E] font-semibold'
                    : 'text-[#596070] font-medium hover:bg-[#F6F7F9] hover:text-[#1F2329]'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    active ? 'text-[#D9463B] stroke-[2.15]' : 'text-[#8C93A1] group-hover:text-[#1F2329]'
                  }`}
                />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!sidebarCollapsed && (
          <div className="border-t border-[#F2F3F7] px-4 py-3.5">
            <div className="rounded-xl bg-[#F7F8FA] px-3 py-2 text-[11px] font-medium text-[#6B7280] truncate">
              {settings.shop_name}
            </div>
          </div>
        )}
      </aside>

      {/* 移动端原生底部弹窗菜单（点击底栏「更多」弹出） */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:hidden bg-[#0F172A]/35 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="animate-sheet-up w-full rounded-t-3xl bg-white pb-safe shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-3 pb-1">
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>
            <div className="flex items-center justify-between px-5 py-2.5 border-b border-[#F2F3F7]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[#EA584C] to-[#D9463B] text-white">
                  <Box className="h-3.5 w-3.5" strokeWidth={2.2} />
                </div>
                <span className="text-sm font-semibold text-[#1F2329] truncate">
                  {settings.shop_name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-full p-2 text-slate-400 active:bg-[#F5F6F8]"
                aria-label="关闭菜单"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {NAV_ITEMS.filter((item) => !MOBILE_PRIMARY_TABS.includes(item.id)).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-sm transition-all ${
                      active
                        ? 'bg-[#FFF2F0] text-[#C8382E] font-semibold'
                        : 'text-[#1F2329] font-medium active:bg-[#F5F6F8]'
                    }`}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-[#D9463B]' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => void handleLockApp()}
                className="flex w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-sm font-medium text-slate-600 active:bg-[#F5F6F8] transition-all"
              >
                <Lock className="h-5 w-5 shrink-0 text-slate-400" />
                <span>锁定应用</span>
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* 右侧主容器 */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* 清透极简顶部 App 导航栏 */}
        <header className="pt-safe shrink-0 border-b border-[#EFEFF4] bg-[#F7F8FA]/88 backdrop-blur-md z-20">
          <div className="flex h-13 md:h-15 items-center justify-between gap-2 px-4 sm:px-5 lg:px-8">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="md:hidden flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-b from-[#EA584C] to-[#D9463B] text-white">
                <Box className="h-3.5 w-3.5" strokeWidth={2.2} />
              </div>
              <span className="text-[16px] md:text-[15px] font-semibold tracking-[-0.015em] text-[#1F2329] whitespace-nowrap truncate">
                {currentNavMeta.label}
              </span>
            </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex h-9 sm:h-8.5 items-center justify-center gap-2 rounded-full bg-white px-3 sm:px-3.5 text-xs text-slate-500 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.06)] hover:text-[#1F2329] hover:shadow-[0_2px_6px_rgba(15,23,42,0.06),0_0_0_1px_rgba(15,23,42,0.1)] transition-all whitespace-nowrap cursor-pointer"
              title="搜索商品或客户 (Ctrl+K)"
              aria-label="全局搜索"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden sm:inline">搜货品 / 客户</span>
            </button>

            {/* 防窥模式常驻切换按钮 (Alt+H) */}
            <button
              type="button"
              onClick={() => {
                const next = !privacyMode;
                togglePrivacyMode();
                appToast.info(next ? '防窥模式已开启，已隐藏进价与利润' : '防窥模式已关闭');
              }}
              title="防窥模式：隐藏进价、库存货值与毛利 (快捷键 Alt+H)"
              aria-label={privacyMode ? '关闭防窥模式' : '开启防窥模式'}
              className={`inline-flex h-9 sm:h-8.5 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
                privacyMode
                  ? 'bg-[#FFF2F0] text-[#C8382E] ring-1 ring-inset ring-[#D9463B]/25'
                  : 'btn-secondary'
              }`}
            >
              {privacyMode ? (
                <>
                  <EyeOff className="h-3.5 w-3.5 text-[#D9463B]" />
                  <span className="hidden sm:inline">防窥</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">防窥</span>
                </>
              )}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => void handleLockApp()}
              title="锁定系统并返回密码门禁"
              aria-label="锁定系统"
              className="btn-secondary hidden md:inline-flex h-8.5 w-8.5 items-center justify-center rounded-full text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-slate-500" />
            </button>
          </div>
          </div>
        </header>

        {/* 主内容视口 */}
        <main className="flex-1 overflow-y-auto px-3.5 pt-4 pb-24 sm:px-5 sm:pt-6 sm:pb-24 md:px-7 md:py-7 lg:px-9">
          <div
            className={`mx-auto animate-page-enter ${
              activeTab === 'dashboard' || activeTab === 'quick-order'
                ? 'max-w-[1080px]'
                : 'max-w-[1360px]'
            }`}
            key={`${activeTab}-${refreshNonce}`}
          >
            {activeTab === 'dashboard' && (
              <DashboardPage
                privacyMode={privacyMode}
                onGoInventoryAlert={() => {
                  setInventoryStatusFilter('low');
                  navigate('inventory');
                }}
                onGoAllOrders={() => {
                  setOrdersPaymentFilter('ALL');
                  setOrdersOrderTypeFilter('ALL');
                  setOrdersPartnerId(null);
                  navigate('orders-partners');
                }}
                onGoUnpaidOrders={(orderType) => {
                  setOrdersPaymentFilter('OPEN');
                  setOrdersOrderTypeFilter(orderType ?? 'ALL');
                  setOrdersPartnerId(null);
                  navigate('orders-partners');
                }}
                onGoBackup={() => {
                  setSettingsSection('backup');
                  navigate('settings');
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
                settings={settings}
                initialPaymentFilter={ordersPaymentFilter}
                initialOrderTypeFilter={ordersOrderTypeFilter}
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
                initialSection={settingsSection}
                onAuthTokenRefreshed={(token) => setAuthToken(token)}
                onSettingsUpdated={(s) => setSettings(s)}
                onDatabaseRestored={() => {
                  void checkAuthStatus(false);
                  void loadSettings();
                  setRefreshNonce((n) => n + 1);
                }}
              />
            )}
          </div>
        </main>

        {/* 移动端底部原生 App 标签栏（适配底部安全区） */}
        <nav
          aria-label="移动端主导航"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 pb-safe border-t border-[#F0F1F5] bg-white/95 backdrop-blur-md shadow-[0_-4px_18px_rgba(15,23,42,0.04)]"
        >
          <div className="grid h-14 grid-cols-5">
            {MOBILE_PRIMARY_TABS.map((tabId) => {
              const item = NAV_ITEMS.find((n) => n.id === tabId)!;
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:scale-95 transition-all ${
                    active ? 'text-[#D9463B]' : 'text-[#8C93A1]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 h-[2.5px] w-6 rounded-b-full bg-[#D9463B]" />
                  )}
                  <Icon className={`h-5 w-5 ${active ? 'stroke-[2.2]' : ''}`} />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:scale-95 transition-all ${
                isSecondaryMobileTab ? 'text-[#D9463B]' : 'text-[#8C93A1]'
              }`}
            >
              {isSecondaryMobileTab && (
                <span className="absolute top-0 h-[2.5px] w-6 rounded-b-full bg-[#D9463B]" />
              )}
              <Ellipsis className="h-5 w-5" />
              <span>{isSecondaryMobileTab ? currentNavMeta.shortLabel : '更多'}</span>
            </button>
          </div>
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

      <AppToastHost />
      <OfflineIndicator />
    </div>
  );
}
