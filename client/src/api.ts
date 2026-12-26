import type {
  AppSettings,
  BackupSnapshotInfo,
  BackupStatus,
  DashboardData,
  Item,
  Location,
  OrderType,
  PaginatedResult,
  Partner,
  PartnerLastPrice,
  PartnerStatement,
  PartnerType,
  PaymentStatus,
  ReportSummary,
  StockMovement,
  StockOrder,
  StockOrderDetail,
} from './types';

export type AuthMode = 'env' | 'db' | 'unconfigured';

export interface AuthStatus {
  mode: AuthMode;
  configured: boolean;
  authenticated: boolean;
}

// 会话令牌仅存放在 JS 内存中，不写入 localStorage / sessionStorage
let authToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function buildAuthHeaders(extra?: HeadersInit, skipJsonContentType = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'fetch',
  };
  if (!skipJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (extra) {
    if (extra instanceof Headers) {
      extra.forEach((v, k) => {
        headers[k] = v;
      });
    } else if (Array.isArray(extra)) {
      for (const [k, v] of extra) {
        headers[k] = v;
      }
    } else {
      Object.assign(headers, extra);
    }
  }
  return headers;
}

const SKIP_401_LOGOUT_PATHS = ['/api/auth/login', '/api/auth/setup', '/api/auth/change-password'];
const apiPrefix = import.meta.env.BASE_URL.replace(/\/$/, '');

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const skipJsonContentType = init?.body === undefined || init.body instanceof FormData;
  const res = await fetch(apiPrefix + url, {
    credentials: 'include',
    ...init,
    headers: buildAuthHeaders(init?.headers, skipJsonContentType),
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse error
    }
    if (res.status === 401 && !SKIP_401_LOGOUT_PATHS.some((p) => url.startsWith(p))) {
      authToken = null;
      unauthorizedHandler?.();
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

function extractDownloadFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;\n]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      // fallback below
    }
  }
  const plainMatch = /filename="([^"]+)"/i.exec(disposition) || /filename=([^;\n]+)/i.exec(disposition);
  return plainMatch?.[1]?.trim() || fallback;
}

async function downloadFile(url: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(apiPrefix + url, {
    credentials: 'include',
    headers: buildAuthHeaders(undefined, true),
  });

  if (!res.ok) {
    let message = `下载失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse error
    }
    if (res.status === 401) {
      authToken = null;
      unauthorizedHandler?.();
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const filename = extractDownloadFilename(res.headers.get('content-disposition'), fallbackFilename);
  const blobUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const api = {
  // Auth
  getAuthStatus: () => request<AuthStatus>(`/api/auth/status?_t=${Date.now()}`, { cache: 'no-store' }),
  setupAuthPassword: (password: string) =>
    request<{ ok: boolean; token: string; mode: AuthMode }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  login: (password: string) =>
    request<{ ok: boolean; token: string; mode: AuthMode }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; token: string; mode: AuthMode }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  downloadFile,

  getDashboard: () => request<DashboardData>('/api/dashboard'),
  getReportSummary: (params?: { startDate?: string; endDate?: string }) =>
    request<{ data: ReportSummary }>(`/api/reports/summary${buildQuery(params || {})}`).then(
      (r) => r.data
    ),

  // Locations
  getLocations: () => request<{ data: Location[] }>('/api/locations').then((r) => r.data),
  createLocation: (body: { name: string; description?: string }) =>
    request<{ data: Location }>('/api/locations', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  updateLocation: (id: number, body: { name?: string; description?: string }) =>
    request<{ data: Location }>(`/api/locations/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  deleteLocation: (id: number) =>
    request<{ ok: boolean }>(`/api/locations/${id}`, { method: 'DELETE' }),
  reorderLocations: (orderedIds: number[]) =>
    request<{ data: Location[] }>('/api/locations/reorder', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    }).then((r) => r.data),

  // Partners
  getPartners: (params?: { q?: string; type?: PartnerType | 'ALL' }) =>
    request<{ data: Partner[] }>(`/api/partners${buildQuery(params || {})}`).then((r) => r.data),
  createPartner: (body: { name: string; type: PartnerType; phone?: string; note?: string }) =>
    request<{ data: Partner }>('/api/partners', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  updatePartner: (
    id: number,
    body: { name?: string; type?: PartnerType; phone?: string; note?: string }
  ) =>
    request<{ data: Partner }>(`/api/partners/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  deletePartner: (id: number) =>
    request<{ ok: boolean }>(`/api/partners/${id}`, { method: 'DELETE' }),
  getPartnerLastPrices: (partnerId: number, orderType: 'OUT' | 'IN' = 'OUT') =>
    request<{ data: PartnerLastPrice[] }>(
      `/api/partners/${partnerId}/last-prices${buildQuery({ orderType })}`
    ).then((r) => r.data),
  getPartnerStatement: (
    partnerId: number,
    params?: { startDate?: string; endDate?: string; onlyUnpaid?: boolean }
  ) =>
    request<{ data: PartnerStatement }>(
      `/api/partners/${partnerId}/statement${buildQuery({
        startDate: params?.startDate,
        endDate: params?.endDate,
        onlyUnpaid: params?.onlyUnpaid ? '1' : undefined,
      })}`
    ).then((r) => r.data),
  batchSettlePartner: (
    partnerId: number,
    body: { direction: 'RECEIVABLE' | 'PAYABLE'; amount: number; note?: string }
  ) =>
    request<{
      data: {
        partner_id: number;
        direction: 'RECEIVABLE' | 'PAYABLE';
        settled_amount: number;
        settled_orders: Array<{
          order_id: number;
          order_no: string;
          applied_amount: number;
          next_status: PaymentStatus;
        }>;
      };
    }>(`/api/partners/${partnerId}/settle`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.data),

  // Items
  getItems: (params?: {
    q?: string;
    locationId?: number | string;
    category?: string;
    status?: string;
  }) => request<{ data: Item[] }>(`/api/items${buildQuery(params || {})}`).then((r) => r.data),
  getItemsWithMeta: (params?: {
    q?: string;
    locationId?: number | string;
    category?: string;
    status?: string;
  }) =>
    request<{ data: Item[]; archivedCount?: number }>(`/api/items${buildQuery(params || {})}`),
  getItemDetail: (id: number) =>
    request<{ data: Item; movements: StockMovement[] }>(`/api/items/${id}`),
  getCategories: () => request<{ data: string[] }>('/api/items/categories').then((r) => r.data),
  getFrequentItems: (category?: string, limit = 36) =>
    request<{ data: Item[] }>(`/api/items/frequent${buildQuery({ category, limit })}`).then(
      (r) => r.data
    ),
  createItem: (body: {
    sku_code?: string;
    name: string;
    category?: string;
    spec?: string;
    unit: string;
    sub_unit?: string;
    unit_ratio?: number;
    price_by_sub_unit?: number;
    cost_price_by_sub_unit?: number;
    wholesale_price_by_sub_unit?: number;
    cost_price?: number;
    sale_price?: number;
    wholesale_price?: number;
    min_stock?: number;
    location_id?: number | null;
    note?: string;
    initial_qty?: number;
  }) =>
    request<{ data: Item }>('/api/items', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  updateItem: (id: number, body: Partial<Item>) =>
    request<{ data: Item }>(`/api/items/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  archiveItem: (id: number) =>
    request<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }),
  restoreItem: (id: number) =>
    request<{ data: Item }>(`/api/items/${id}/restore`, { method: 'PUT' }).then((r) => r.data),
  importItems: (rows: Array<Record<string, unknown>>) =>
    request<{
      data: {
        total: number;
        imported: number;
        skipped: number;
        errors: Array<{ row: number; name: string; reason: string }>;
      };
    }>('/api/items/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }).then((r) => r.data),

  // Orders & Payments
  getOrders: (params?: {
    orderType?: OrderType | 'ALL';
    paymentStatus?: PaymentStatus | 'ALL' | 'OPEN';
    partnerId?: number | string;
    startDate?: string;
    endDate?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) =>
    request<PaginatedResult<StockOrder>>(`/api/orders${buildQuery(params || {})}`).then(
      (r) => r.data
    ),
  getOrdersPage: (params?: {
    orderType?: OrderType | 'ALL';
    paymentStatus?: PaymentStatus | 'ALL' | 'OPEN';
    partnerId?: number | string;
    startDate?: string;
    endDate?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) => request<PaginatedResult<StockOrder>>(`/api/orders${buildQuery(params || {})}`),
  getOrderDetail: (id: number) =>
    request<{ data: StockOrderDetail }>(`/api/orders/${id}`).then((r) => r.data),
  createOrder: (body: {
    order_type: OrderType;
    partner_id?: number | null;
    partner_name?: string;
    paid_amount?: number;
    total_amount_override?: number;
    payment_mode?: 'PAID' | 'PARTIAL' | 'UNPAID';
    note?: string;
    lines: Array<{
      item_id: number;
      qty?: number;
      actual_qty?: number;
      qty_change?: number;
      unit_price?: number;
      price_by_sub_unit?: number;
      location_id?: number | null;
      target_location_id?: number | null;
      batch_no?: string;
      note?: string;
    }>;
  }) =>
    request<{ data: StockOrderDetail }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.data),
  recordPayment: (orderId: number, amount: number, note?: string) =>
    request<{ data: StockOrderDetail }>(`/api/orders/${orderId}/payments`, {
      method: 'POST',
      body: JSON.stringify({ amount, note }),
    }).then((r) => r.data),
  voidOrder: (orderId: number, reason?: string) =>
    request<{ data: { original: StockOrderDetail; reversal: StockOrderDetail } }>(
      `/api/orders/${orderId}/void`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ).then((r) => r.data),
  returnOrder: (
    orderId: number,
    body: {
      lines: Array<{ item_id: number; qty: number; unit_price?: number }>;
      offset_unpaid?: boolean;
      note?: string;
    }
  ) =>
    request<{ data: { returnOrder: StockOrderDetail; originalOrder: StockOrderDetail } }>(
      `/api/orders/${orderId}/return`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ).then((r) => r.data),

  // Movements
  getMovements: (params?: {
    itemId?: number;
    moveType?: OrderType | 'ALL';
    locationId?: number | string;
    startDate?: string;
    endDate?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) =>
    request<PaginatedResult<StockMovement>>(`/api/movements${buildQuery(params || {})}`).then(
      (r) => r.data
    ),
  getMovementsPage: (params?: {
    itemId?: number;
    moveType?: OrderType | 'ALL';
    locationId?: number | string;
    startDate?: string;
    endDate?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) => request<PaginatedResult<StockMovement>>(`/api/movements${buildQuery(params || {})}`),

  // Settings
  getSettings: () => request<{ data: AppSettings }>('/api/settings').then((r) => r.data),
  updateSettings: (body: Partial<AppSettings>) =>
    request<{ data: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then((r) => r.data),

  // Backup status, snapshots & restore
  getBackupStatus: () => request<{ data: BackupStatus }>('/api/backup/status').then((r) => r.data),
  createBackupSnapshot: () =>
    request<{ data: BackupSnapshotInfo }>('/api/backup/snapshot', { method: 'POST' }).then(
      (r) => r.data
    ),
  restoreDatabase: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ ok: boolean; message: string; backupFile: string }>('/api/backup/restore', {
      method: 'POST',
      body: fd,
    });
  },
};
