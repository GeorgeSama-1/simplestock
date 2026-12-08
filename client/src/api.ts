import type {
  AppSettings,
  DashboardData,
  Item,
  Location,
  OrderType,
  Partner,
  PartnerType,
  PaymentStatus,
  StockMovement,
  StockOrder,
  StockOrderDetail,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse error
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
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
  getDashboard: () => request<DashboardData>('/api/dashboard'),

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

  // Items
  getItems: (params?: {
    q?: string;
    locationId?: number | string;
    category?: string;
    status?: string;
  }) => request<{ data: Item[] }>(`/api/items${buildQuery(params || {})}`).then((r) => r.data),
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
  }) =>
    request<{ data: StockOrder[] }>(`/api/orders${buildQuery(params || {})}`).then((r) => r.data),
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

  // Movements
  getMovements: (params?: {
    itemId?: number;
    moveType?: OrderType | 'ALL';
    locationId?: number | string;
    startDate?: string;
    endDate?: string;
    q?: string;
    limit?: number;
  }) =>
    request<{ data: StockMovement[] }>(`/api/movements${buildQuery(params || {})}`).then(
      (r) => r.data
    ),

  // Settings
  getSettings: () => request<{ data: AppSettings }>('/api/settings').then((r) => r.data),
  updateSettings: (body: Partial<AppSettings>) =>
    request<{ data: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then((r) => r.data),

  // Backup restore
  restoreDatabase: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ ok: boolean; message: string; backupFile: string }>('/api/backup/restore', {
      method: 'POST',
      body: fd,
    });
  },
};
