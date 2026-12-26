import fs from 'node:fs';
import { Hono } from 'hono';
import { z } from 'zod';
import type { DatabaseManager } from '../db/database.ts';
import { createRepositories } from '../repositories/index.ts';
import type { OrderType, PartnerType, PaymentStatus } from '../repositories/types.ts';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  TOKEN_TTL_SECONDS,
} from '../services/auth.service.ts';
import { ExcelService } from '../services/excel.service.ts';
import { AppError, StockService } from '../services/stock.service.ts';

const locationCreateSchema = z.object({
  name: z.string().trim().min(1, '库区名称不能为空').max(60),
  description: z.string().max(200).optional(),
  sort_order: z.number().int().optional(),
});

const locationUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().max(200).optional(),
  sort_order: z.number().int().optional(),
});

const locationReorderSchema = z.object({
  orderedIds: z.array(z.number().int().positive()).min(1),
});

const partnerCreateSchema = z.object({
  name: z.string().trim().min(1, '往来单位名称不能为空').max(100),
  type: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']).default('CUSTOMER'),
  phone: z.string().max(40).optional(),
  note: z.string().max(300).optional(),
});

const partnerUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  type: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']).optional(),
  phone: z.string().max(40).optional(),
  note: z.string().max(300).optional(),
});

const itemCreateSchema = z.object({
  sku_code: z.string().max(50).optional(),
  name: z.string().trim().min(1, '商品名称不能为空').max(120),
  category: z.string().max(60).optional(),
  spec: z.string().max(100).optional(),
  unit: z.string().trim().min(1).max(20).default('箱'),
  sub_unit: z.string().max(20).optional(),
  unit_ratio: z.number().positive().optional(),
  price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  cost_price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  wholesale_price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  cost_price: z.number().min(0).optional(),
  sale_price: z.number().min(0).optional(),
  wholesale_price: z.number().min(0).optional(),
  min_stock: z.number().min(0).optional(),
  location_id: z.number().int().positive().nullable().optional(),
  note: z.string().max(400).optional(),
  initial_qty: z.number().min(0).optional(),
});

const itemUpdateSchema = z.object({
  sku_code: z.string().trim().min(1).max(50).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  category: z.string().max(60).optional(),
  spec: z.string().max(100).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  sub_unit: z.string().max(20).optional(),
  unit_ratio: z.number().positive().optional(),
  price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  cost_price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  wholesale_price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  cost_price: z.number().min(0).optional(),
  sale_price: z.number().min(0).optional(),
  wholesale_price: z.number().min(0).optional(),
  min_stock: z.number().min(0).optional(),
  location_id: z.number().int().positive().nullable().optional(),
  note: z.string().max(400).optional(),
  is_archived: z.number().int().min(0).max(1).optional(),
});

const orderLineSchema = z.object({
  item_id: z.number().int().positive(),
  qty: z.number().positive().optional(),
  actual_qty: z.number().min(0).optional(),
  qty_change: z.number().optional(),
  unit_price: z.number().min(0).optional(),
  price_by_sub_unit: z.number().int().min(0).max(1).optional(),
  location_id: z.number().int().positive().nullable().optional(),
  target_location_id: z.number().int().positive().nullable().optional(),
  batch_no: z.string().max(60).optional(),
  note: z.string().max(300).optional(),
});

const orderCreateSchema = z.object({
  order_type: z.enum(['IN', 'OUT', 'ADJUST', 'TRANSFER']),
  partner_id: z.number().int().positive().nullable().optional(),
  partner_name: z.string().max(100).optional(),
  paid_amount: z.number().min(0).optional(),
  total_amount_override: z.number().min(0).optional(),
  payment_mode: z.enum(['PAID', 'PARTIAL', 'UNPAID']).optional(),
  note: z.string().max(500).optional(),
  created_at: z.string().max(30).optional(),
  lines: z.array(orderLineSchema).min(1, '请至少添加一行商品明细'),
});

const paymentCreateSchema = z.object({
  amount: z.number().positive('核销金额必须大于 0'),
  note: z.string().max(200).optional(),
});

const voidOrderSchema = z.object({
  reason: z.string().max(200).optional(),
});

const returnOrderSchema = z.object({
  lines: z
    .array(
      z.object({
        item_id: z.number().int().positive(),
        qty: z.number().positive('退货数量必须大于 0'),
        unit_price: z.number().min(0).optional(),
      })
    )
    .min(1, '请至少选择一行退货商品'),
  offset_unpaid: z.boolean().optional(),
  note: z.string().max(300).optional(),
});

const batchSettleSchema = z.object({
  direction: z.enum(['RECEIVABLE', 'PAYABLE']),
  amount: z.number().positive('核销金额必须大于 0'),
  note: z.string().max(200).optional(),
});

const settingsUpdateSchema = z.object({
  shop_name: z.string().trim().min(1).max(100).optional(),
  shop_phone: z.string().max(50).optional(),
  shop_address: z.string().max(200).optional(),
  order_footer_note: z.string().max(400).optional(),
});

const importBatchSchema = z.object({
  rows: z
    .array(
      z.object({
        sku_code: z.string().optional(),
        name: z.string(),
        category: z.string().optional(),
        spec: z.string().optional(),
        unit: z.string().optional(),
        sub_unit: z.string().optional(),
        unit_ratio: z.coerce.number().optional(),
        price_by_sub_unit: z.union([z.number(), z.boolean(), z.string()]).optional(),
        cost_price: z.coerce.number().optional(),
        sale_price: z.coerce.number().optional(),
        wholesale_price: z.coerce.number().optional(),
        initial_qty: z.coerce.number().optional(),
        min_stock: z.coerce.number().optional(),
        location_name: z.string().optional(),
        note: z.string().optional(),
      })
    )
    .min(1, '导入数据不能为空')
    .max(2000),
});

const authSetupSchema = z.object({
  password: z.string().min(4, '访问密码至少 4 位').max(128, '访问密码不能超过 128 位'),
});

const authLoginSchema = z.object({
  password: z.string().min(1, '请输入访问密码').max(128, '密码长度超出限制'),
});

const authChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码').max(128),
  newPassword: z.string().min(4, '新密码至少 4 位').max(128, '新密码不能超过 128 位'),
});

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function extractBearerToken(headerValue: string | undefined): string | undefined {
  if (!headerValue) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || undefined;
}

function extractCookieTokens(cookieHeader: string | undefined, name: string): string[] {
  if (!cookieHeader) return [];
  const tokens: string[] = [];
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) continue;
    try {
      tokens.push(decodeURIComponent(rawVal));
    } catch {
      tokens.push(rawVal);
    }
  }
  return tokens;
}

function isSecureRequest(c: {
  req: { header: (name: string) => string | undefined; url: string };
}): boolean {
  const origin = c.req.header('origin')?.trim().toLowerCase() || '';
  if (origin.startsWith('http://')) return false;
  if (origin.startsWith('https://')) return true;
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  if (c.req.url.startsWith('https://')) return true;
  const referer = c.req.header('referer')?.trim().toLowerCase() || '';
  if (referer.startsWith('https://')) return true;
  return false;
}

function isCrossSiteRequest(c: {
  req: { header: (name: string) => string | undefined };
}): boolean {
  return c.req.header('sec-fetch-site')?.trim().toLowerCase() === 'cross-site';
}

function canDetermineScheme(c: {
  req: { header: (name: string) => string | undefined; url: string };
}): boolean {
  if (isSecureRequest(c)) return true;
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'http') return true;
  const origin = c.req.header('origin')?.trim().toLowerCase() || '';
  if (origin.startsWith('http://')) return true;
  const referer = c.req.header('referer')?.trim().toLowerCase() || '';
  if (referer.startsWith('http://')) return true;
  const host = (c.req.header('x-forwarded-host')?.split(',')[0] || c.req.header('host') || '')
    .trim()
    .toLowerCase();
  return /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

function buildSessionCookie(
  token: string,
  secure: boolean,
  crossSite: boolean,
  maxAgeSeconds: number
): string {
  // 同时输出 Max-Age 与 Expires，兼容安卓国产浏览器 / WebView / WebAPK，避免退出应用后被当作临时会话 Cookie 清理；
  // 跨站 iframe 使用 SameSite=None; Partitioned，独立手机 App / 直接访问的 HTTPS 站点使用 SameSite=Lax
  const expires = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();
  const attrs = secure
    ? crossSite
      ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAgeSeconds}; Expires=${expires}`
      : `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}; Expires=${expires}`
    : `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}; Expires=${expires}`;
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`;
}

function buildClearSessionCookie(secure: boolean, crossSite: boolean): string {
  const expired = 'Thu, 01 Jan 1970 00:00:00 GMT';
  const attrs = secure
    ? crossSite
      ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0; Expires=${expired}`
      : `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Expires=${expired}`
    : `HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Expires=${expired}`;
  return `${SESSION_COOKIE_NAME}=; ${attrs}`;
}

function resolveVerifiedAuth(
  c: { req: { header: (name: string) => string | undefined } },
  authService: AuthService
): { valid: boolean; source: 'bearer' | 'cookie' | 'none' } {
  const bearer = extractBearerToken(c.req.header('authorization'));
  if (bearer && authService.verifyToken(bearer).valid) {
    return { valid: true, source: 'bearer' };
  }
  // 浏览器可能同时携带多个同名 Cookie（例如不同 Path 残留的旧 Cookie），逐一验证直至命中有效令牌
  const cookieTokens = extractCookieTokens(c.req.header('cookie'), SESSION_COOKIE_NAME);
  for (const cookieToken of cookieTokens) {
    if (authService.verifyToken(cookieToken).valid) {
      return { valid: true, source: 'cookie' };
    }
  }
  return { valid: false, source: 'none' };
}

function isSafeCsrfRequest(c: {
  req: { header: (name: string) => string | undefined };
}): boolean {
  if (c.req.header('x-requested-with')?.trim().toLowerCase() === 'fetch') {
    return true;
  }
  const origin = c.req.header('origin')?.trim();
  const host = (
    c.req.header('x-forwarded-host')?.split(',')[0] ||
    c.req.header('host') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function getClientRateLimitKey(c: {
  req: { header: (name: string) => string | undefined };
  env: unknown;
}): string {
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  const remoteAddr = incoming?.socket?.remoteAddress?.trim() || '';
  const isLoopbackProxy =
    !remoteAddr ||
    remoteAddr === '127.0.0.1' ||
    remoteAddr === '::1' ||
    remoteAddr === '::ffff:127.0.0.1';

  if (isLoopbackProxy) {
    const forwarded = c.req.header('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) return realIp;
  }

  return remoteAddr || 'direct-client';
}

export function createApiApp(dbManager: DatabaseManager): Hono {
  const repos = createRepositories(dbManager);
  const authService = new AuthService(repos.settings);
  const stockService = new StockService(dbManager, repos);
  const excelService = new ExcelService(repos, stockService);

  const api = new Hono();

  api.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        {
          error: err.message,
          code: err.code,
          details: err.details,
        },
        err.statusCode as 400 | 401 | 403 | 404 | 409 | 429 | 500
      );
    }
    if (err instanceof z.ZodError) {
      const firstIssue = err.issues[0];
      return c.json(
        {
          error: firstIssue?.message || '请求参数校验失败',
          code: 'VALIDATION_ERROR',
          details: err.issues,
        },
        400
      );
    }
    console.error('[API Error]', err);
    return c.json(
      {
        error: err instanceof Error ? err.message : '服务器内部错误',
        code: 'INTERNAL_ERROR',
      },
      500
    );
  });

  // 健康检查（公开）
  api.get('/health', (c) => c.json({ ok: true, timestamp: new Date().toISOString() }));

  // 0. 门禁认证接口（公开，禁用任何浏览器/代理缓存避免返回过期登录态）
  api.get('/auth/status', (c) => {
    const mode = authService.getMode();
    const resolved = resolveVerifiedAuth(c, authService);
    const authenticated = mode !== 'unconfigured' && resolved.valid;
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('Pragma', 'no-cache');
    c.header('Vary', 'Cookie, Authorization');
    if (authenticated && canDetermineScheme(c)) {
      // 滑动续期：每次打开应用自动刷新 30 天持久会话 Cookie（含 Expires），避免旧 Cookie 过期或被移动端清理
      const refreshedToken = authService.issueToken();
      c.header(
        'Set-Cookie',
        buildSessionCookie(refreshedToken, isSecureRequest(c), isCrossSiteRequest(c), TOKEN_TTL_SECONDS)
      );
    }
    return c.json({
      mode,
      configured: mode !== 'unconfigured',
      authenticated,
    });
  });

  api.post('/auth/setup', async (c) => {
    const body = authSetupSchema.parse(await c.req.json());
    const result = authService.setupInitialPassword(body.password);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('Pragma', 'no-cache');
    c.header(
      'Set-Cookie',
      buildSessionCookie(result.token, isSecureRequest(c), isCrossSiteRequest(c), TOKEN_TTL_SECONDS)
    );
    return c.json({ ok: true, token: result.token, mode: result.mode }, 201);
  });

  api.post('/auth/login', async (c) => {
    const body = authLoginSchema.parse(await c.req.json());
    const clientKey = getClientRateLimitKey(c);
    const result = authService.login(body.password, clientKey);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('Pragma', 'no-cache');
    c.header(
      'Set-Cookie',
      buildSessionCookie(result.token, isSecureRequest(c), isCrossSiteRequest(c), TOKEN_TTL_SECONDS)
    );
    return c.json({ ok: true, token: result.token, mode: result.mode });
  });

  // 强制全站 API 鉴权中间件：支持 Bearer 令牌或 HttpOnly 持久会话 Cookie（Cookie 写操作强制 CSRF 校验）
  api.use('*', async (c, next) => {
    const resolved = resolveVerifiedAuth(c, authService);
    if (!resolved.valid) {
      return c.json(
        {
          error: '请先输入访问密码解锁系统',
          code: 'UNAUTHORIZED',
        },
        401
      );
    }
    const method = c.req.method.toUpperCase();
    const isMutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    if (resolved.source === 'cookie' && isMutating && !isSafeCsrfRequest(c)) {
      return c.json(
        {
          error: '请求来源校验未通过，请刷新页面后重试',
          code: 'CSRF_REJECTED',
        },
        403
      );
    }
    await next();
  });

  api.post('/auth/logout', (c) => {
    const bearer = extractBearerToken(c.req.header('authorization'));
    const cookieTokens = extractCookieTokens(c.req.header('cookie'), SESSION_COOKIE_NAME);
    authService.revokeToken(bearer);
    for (const cookieToken of cookieTokens) {
      if (cookieToken !== bearer) {
        authService.revokeToken(cookieToken);
      }
    }
    const secure = isSecureRequest(c);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('Pragma', 'no-cache');
    if (secure) {
      c.header('Set-Cookie', buildClearSessionCookie(true, false), { append: true });
      c.header('Set-Cookie', buildClearSessionCookie(true, true), { append: true });
    } else {
      c.header('Set-Cookie', buildClearSessionCookie(false, false));
    }
    return c.json({ ok: true });
  });

  api.post('/auth/change-password', async (c) => {
    const body = authChangePasswordSchema.parse(await c.req.json());
    const result = authService.changePassword(body.currentPassword, body.newPassword);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('Pragma', 'no-cache');
    c.header(
      'Set-Cookie',
      buildSessionCookie(result.token, isSecureRequest(c), isCrossSiteRequest(c), TOKEN_TTL_SECONDS)
    );
    return c.json({ ok: true, token: result.token, mode: result.mode });
  });

  // 1. 概览统计与经营报表
  const computeBackupMeta = () => {
    const lastBackupAt = repos.settings.getLastBackupAt();
    const snapshots = dbManager.listBackups();
    let daysSinceBackup: number | null = null;
    if (lastBackupAt) {
      const ms = Date.parse(lastBackupAt);
      if (!Number.isNaN(ms)) {
        daysSinceBackup = Math.max(0, Math.floor((Date.now() - ms) / (24 * 3600 * 1000)));
      }
    }
    return {
      last_backup_at: lastBackupAt,
      days_since_backup: daysSinceBackup,
      snapshot_count: snapshots.length,
      snapshots,
    };
  };

  api.get('/dashboard', (c) => {
    const stats = repos.orders.getDashboardStats();
    const todayOutOrders = repos.orders.findAll({
      orderType: 'OUT',
      startDate: stats.today_date,
      endDate: stats.today_date,
      includeVoided: false,
      limit: 50,
    });
    const lowStockItems = repos.items.findLowStockAlerts(15);
    const recentOrders = repos.orders.findAll({ limit: 10 });
    const backupMeta = computeBackupMeta();
    return c.json({
      stats,
      todayOutOrders,
      lowStockItems,
      recentOrders,
      backup: {
        last_backup_at: backupMeta.last_backup_at,
        days_since_backup: backupMeta.days_since_backup,
        snapshot_count: backupMeta.snapshot_count,
      },
    });
  });

  api.get('/reports/summary', (c) => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const rawStart = (c.req.query('startDate') || '').trim();
    const rawEnd = (c.req.query('endDate') || '').trim();
    const startDate = dateRe.test(rawStart) ? rawStart : monthStart;
    const endDate = dateRe.test(rawEnd) ? rawEnd : today;
    const summary = repos.orders.getReportSummary(startDate, endDate);
    return c.json({ data: summary });
  });

  // 2. 库区管理
  api.get('/locations', (c) => {
    return c.json({ data: repos.locations.findAll() });
  });

  api.post('/locations', async (c) => {
    const body = locationCreateSchema.parse(await c.req.json());
    if (repos.locations.findByName(body.name)) {
      throw new AppError(409, 'DUPLICATE_LOCATION', `库区「${body.name}」已存在`);
    }
    const created = repos.locations.create(body);
    return c.json({ data: created }, 201);
  });

  api.put('/locations/reorder', async (c) => {
    const body = locationReorderSchema.parse(await c.req.json());
    const data = repos.locations.reorder(body.orderedIds);
    return c.json({ data });
  });

  api.put('/locations/:id', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的库区 ID');
    const body = locationUpdateSchema.parse(await c.req.json());
    if (body.name) {
      const existing = repos.locations.findByName(body.name);
      if (existing && existing.id !== id) {
        throw new AppError(409, 'DUPLICATE_LOCATION', `库区「${body.name}」已存在`);
      }
    }
    const updated = repos.locations.update(id, body);
    if (!updated) throw new AppError(404, 'LOCATION_NOT_FOUND', '库区不存在');
    return c.json({ data: updated });
  });

  api.delete('/locations/:id', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的库区 ID');
    const all = repos.locations.findAll();
    if (all.length <= 1) {
      throw new AppError(400, 'LAST_LOCATION', '至少保留一个存放库区');
    }
    const ok = repos.locations.delete(id);
    if (!ok) throw new AppError(404, 'LOCATION_NOT_FOUND', '库区不存在');
    return c.json({ ok: true });
  });

  // 3. 往来单位管理
  api.get('/partners', (c) => {
    const q = c.req.query('q');
    const type = c.req.query('type') as PartnerType | 'ALL' | undefined;
    return c.json({ data: repos.partners.findAll({ q, type }) });
  });

  api.post('/partners', async (c) => {
    const body = partnerCreateSchema.parse(await c.req.json());
    const created = stockService.createPartner(body);
    return c.json({ data: created }, 201);
  });

  api.put('/partners/:id', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的往来单位 ID');
    const body = partnerUpdateSchema.parse(await c.req.json());
    const updated = stockService.updatePartner(id, body);
    return c.json({ data: updated });
  });

  api.delete('/partners/:id', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的往来单位 ID');
    const ok = repos.partners.delete(id);
    if (!ok) throw new AppError(404, 'PARTNER_NOT_FOUND', '往来单位不存在');
    return c.json({ ok: true });
  });

  api.get('/partners/:id/last-prices', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的往来单位 ID');
    const rawType = c.req.query('orderType');
    const orderType = rawType === 'IN' ? 'IN' : 'OUT';
    return c.json({ data: repos.orders.getPartnerLastPrices(id, orderType) });
  });

  api.get('/partners/:id/statement', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的往来单位 ID');
    const startDate = c.req.query('startDate') || undefined;
    const endDate = c.req.query('endDate') || undefined;
    const onlyUnpaid = c.req.query('onlyUnpaid') === '1';
    const statement = repos.orders.getPartnerStatement(id, startDate, endDate, onlyUnpaid);
    if (!statement) throw new AppError(404, 'PARTNER_NOT_FOUND', '往来单位不存在');
    return c.json({ data: statement });
  });

  api.post('/partners/:id/settle', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的往来单位 ID');
    const body = batchSettleSchema.parse(await c.req.json());
    const result = stockService.batchSettlePartner(id, body.direction, body.amount, body.note);
    return c.json({ data: result });
  });

  // 4. 商品档案管理
  api.get('/items/categories', (c) => {
    return c.json({ data: repos.items.getCategories() });
  });

  api.get('/items/frequent', (c) => {
    const limit = Number.parseInt(c.req.query('limit') || '36', 10) || 36;
    const category = c.req.query('category') || undefined;
    return c.json({ data: repos.items.getFrequentItems(limit, category) });
  });

  api.get('/items/template.xlsx', () => {
    const buf = excelService.buildImportTemplateBuffer();
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="inventory-import-template.xlsx"`,
      },
    });
  });

  api.get('/items/export.xlsx', (c) => {
    const hideCost = c.req.query('hideCost') === '1';
    const items = repos.items.findAll({
      q: c.req.query('q'),
      category: c.req.query('category'),
      locationId: c.req.query('locationId')
        ? Number.parseInt(c.req.query('locationId')!, 10)
        : undefined,
      status: (c.req.query('status') as 'all' | 'low' | 'out' | 'normal') || 'all',
    });
    const buf = excelService.buildItemsExportBuffer(items, hideCost);
    const ymd = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="inventory-${ymd}.xlsx"`,
      },
    });
  });

  api.post('/items/import', async (c) => {
    const body = importBatchSchema.parse(await c.req.json());
    const result = excelService.importItemsBatch(body.rows);
    return c.json({ data: result });
  });

  api.get('/items', (c) => {
    const locationIdRaw = c.req.query('locationId');
    const locationId =
      locationIdRaw !== undefined && locationIdRaw !== ''
        ? Number.parseInt(locationIdRaw, 10)
        : undefined;
    const status =
      (c.req.query('status') as 'all' | 'low' | 'out' | 'normal' | 'archived') || 'all';
    const includeArchived = c.req.query('includeArchived') === '1';

    const items = repos.items.findAll({
      q: c.req.query('q'),
      locationId,
      category: c.req.query('category'),
      status,
      includeArchived,
    });
    const archivedCount = repos.items.countArchived();
    return c.json({ data: items, archivedCount });
  });

  api.get('/items/:id', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的商品 ID');
    const item = repos.items.findById(id);
    if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', '商品不存在');
    const movements = repos.movements.findAll({ itemId: id, limit: 30 });
    return c.json({ data: item, movements });
  });

  api.post('/items', async (c) => {
    const body = itemCreateSchema.parse(await c.req.json());
    const created = stockService.createItem(body);
    return c.json({ data: created }, 201);
  });

  api.put('/items/:id', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的商品 ID');
    const body = itemUpdateSchema.parse(await c.req.json());
    const updated = stockService.updateItem(id, body);
    return c.json({ data: updated });
  });

  api.put('/items/:id/restore', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的商品 ID');
    const restored = repos.items.restore(id);
    if (!restored) throw new AppError(404, 'ITEM_NOT_FOUND', '商品不存在');
    return c.json({ data: restored });
  });

  api.delete('/items/:id', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的商品 ID');
    const ok = repos.items.archive(id);
    if (!ok) throw new AppError(404, 'ITEM_NOT_FOUND', '商品不存在');
    return c.json({ ok: true });
  });

  // 5. 出入库单据与核销
  api.get('/orders/export.xlsx', (c) => {
    const hideCost = c.req.query('hideCost') === '1';
    const partnerIdRaw = c.req.query('partnerId');
    const orders = repos.orders.findAll({
      orderType: (c.req.query('orderType') as OrderType | 'ALL') || 'ALL',
      paymentStatus: (c.req.query('paymentStatus') as PaymentStatus | 'ALL' | 'OPEN') || 'ALL',
      partnerId: partnerIdRaw ? Number.parseInt(partnerIdRaw, 10) : undefined,
      startDate: c.req.query('startDate'),
      endDate: c.req.query('endDate'),
      q: c.req.query('q'),
      limit: 1000,
    });
    const buf = excelService.buildOrdersExportBuffer(orders, hideCost);
    const ymd = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="orders-${ymd}.xlsx"`,
      },
    });
  });

  api.get('/orders', (c) => {
    const partnerIdRaw = c.req.query('partnerId');
    const limitRaw = c.req.query('limit');
    const offsetRaw = c.req.query('offset');
    const includeVoidedRaw = c.req.query('includeVoided');
    const result = repos.orders.findAllWithTotal({
      orderType: (c.req.query('orderType') as OrderType | 'ALL') || 'ALL',
      paymentStatus: (c.req.query('paymentStatus') as PaymentStatus | 'ALL' | 'OPEN') || 'ALL',
      partnerId: partnerIdRaw ? Number.parseInt(partnerIdRaw, 10) : undefined,
      startDate: c.req.query('startDate'),
      endDate: c.req.query('endDate'),
      q: c.req.query('q'),
      includeVoided: includeVoidedRaw === '0' ? false : true,
      limit: limitRaw ? Number.parseInt(limitRaw, 10) : 50,
      offset: offsetRaw ? Number.parseInt(offsetRaw, 10) : 0,
    });
    return c.json({ data: result.rows, total: result.total, hasMore: result.hasMore });
  });

  api.get('/orders/:id', (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的单据 ID');
    const detail = stockService.getOrderDetail(id);
    if (!detail) throw new AppError(404, 'ORDER_NOT_FOUND', '单据不存在');
    return c.json({ data: detail });
  });

  api.post('/orders', async (c) => {
    const body = orderCreateSchema.parse(await c.req.json());
    const created = stockService.createOrder(body);
    return c.json({ data: created }, 201);
  });

  api.post('/orders/:id/payments', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的单据 ID');
    const body = paymentCreateSchema.parse(await c.req.json());
    const updated = stockService.recordPayment(id, body.amount, body.note);
    return c.json({ data: updated });
  });

  api.post('/orders/:id/void', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的单据 ID');
    let rawBody: unknown = {};
    try {
      rawBody = await c.req.json();
    } catch {
      rawBody = {};
    }
    const body = voidOrderSchema.parse(rawBody);
    const result = stockService.voidOrder(id, body.reason || '');
    return c.json({ data: result });
  });

  api.post('/orders/:id/return', async (c) => {
    const id = parsePositiveInt(c.req.param('id'));
    if (!id) throw new AppError(400, 'INVALID_ID', '无效的单据 ID');
    const body = returnOrderSchema.parse(await c.req.json());
    const result = stockService.returnOrder(id, body);
    return c.json({ data: result }, 201);
  });

  // 6. 库存流水记录（只读）
  api.get('/movements/export.xlsx', (c) => {
    const hideCost = c.req.query('hideCost') === '1';
    const movements = repos.movements.findAll({
      itemId: c.req.query('itemId') ? Number.parseInt(c.req.query('itemId')!, 10) : undefined,
      moveType: (c.req.query('moveType') as OrderType | 'ALL') || 'ALL',
      locationId: c.req.query('locationId')
        ? Number.parseInt(c.req.query('locationId')!, 10)
        : undefined,
      startDate: c.req.query('startDate'),
      endDate: c.req.query('endDate'),
      q: c.req.query('q'),
      limit: 2000,
    });
    const buf = excelService.buildMovementsExportBuffer(movements, hideCost);
    const ymd = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="stock-ledger-${ymd}.xlsx"`,
      },
    });
  });

  api.get('/movements', (c) => {
    const itemIdRaw = c.req.query('itemId');
    const locationIdRaw = c.req.query('locationId');
    const limitRaw = c.req.query('limit');
    const offsetRaw = c.req.query('offset');
    const result = repos.movements.findAllWithTotal({
      itemId: itemIdRaw ? Number.parseInt(itemIdRaw, 10) : undefined,
      moveType: (c.req.query('moveType') as OrderType | 'ALL') || 'ALL',
      locationId: locationIdRaw ? Number.parseInt(locationIdRaw, 10) : undefined,
      startDate: c.req.query('startDate'),
      endDate: c.req.query('endDate'),
      q: c.req.query('q'),
      limit: limitRaw ? Number.parseInt(limitRaw, 10) : 100,
      offset: offsetRaw ? Number.parseInt(offsetRaw, 10) : 0,
    });
    return c.json({ data: result.rows, total: result.total, hasMore: result.hasMore });
  });

  // 7. 基础设置
  api.get('/settings', (c) => {
    return c.json({ data: repos.settings.getAll() });
  });

  api.put('/settings', async (c) => {
    const body = settingsUpdateSchema.parse(await c.req.json());
    const updated = repos.settings.update(body);
    return c.json({ data: updated });
  });

  // 8. 平滑迁移中心：SQLite VACUUM INTO 备份导出、本地快照管理 & 校验恢复
  api.get('/backup/status', (c) => {
    return c.json({ data: computeBackupMeta() });
  });

  api.post('/backup/snapshot', (c) => {
    const snapshot = dbManager.createNamedBackup('manual');
    repos.settings.setLastBackupAt(snapshot.created_at);
    return c.json({ data: snapshot }, 201);
  });

  api.get('/backup/snapshots/:filename', (c) => {
    const filename = c.req.param('filename');
    const fullPath = dbManager.resolveBackupFilePath(filename);
    if (!fullPath) {
      throw new AppError(404, 'SNAPSHOT_NOT_FOUND', '备份快照文件不存在');
    }
    const fileBuffer = fs.readFileSync(fullPath);
    return new Response(new Uint8Array(fileBuffer), {
      headers: {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  });

  api.get('/backup/export', () => {
    const snapshotPath = dbManager.createBackupSnapshot();
    try {
      const fileBuffer = fs.readFileSync(snapshotPath);
      repos.settings.setLastBackupAt();
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      return new Response(new Uint8Array(fileBuffer), {
        headers: {
          'Content-Type': 'application/x-sqlite3',
          'Content-Disposition': `attachment; filename="simple-inventory-${stamp}.db"`,
          'Cache-Control': 'no-store',
        },
      });
    } finally {
      try {
        if (fs.existsSync(snapshotPath)) {
          fs.unlinkSync(snapshotPath);
        }
      } catch {
        // ignore cleanup error
      }
    }
  });

  api.post('/backup/restore', async (c) => {
    const contentType = c.req.header('content-type') || '';
    let buffer: Buffer;

    if (contentType.includes('multipart/form-data')) {
      const formData = await c.req.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string') {
        throw new AppError(400, 'MISSING_FILE', '请上传有效的 .db 数据库文件');
      }
      const arrayBuf = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuf);
    } else {
      const arrayBuf = await c.req.arrayBuffer();
      buffer = Buffer.from(arrayBuf);
    }

    try {
      const result = dbManager.restoreFromBuffer(buffer);
      return c.json({
        ok: true,
        message: '数据库恢复成功，旧数据已自动备份',
        backupFile: result.backupFile,
      });
    } catch (err) {
      throw new AppError(
        400,
        'RESTORE_FAILED',
        err instanceof Error ? err.message : '数据库恢复失败'
      );
    }
  });

  return api;
}
