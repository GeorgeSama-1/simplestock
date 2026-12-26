import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { getRequestListener, serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import 'dotenv/config';
import { Hono } from 'hono';
import { DatabaseManager, getDatabaseManager } from './db/database.ts';
import { createApiApp } from './routes/api.ts';

export interface ServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  clientDistDir?: string;
}

export function createFullApp(dbManager: DatabaseManager, clientDistDir: string): Hono {
  const app = new Hono();
  const apiApp = createApiApp(dbManager);

  app.route('/api', apiApp);

  // 生产模式托管 client/dist 静态资源与 SPA 回退
  if (fs.existsSync(clientDistDir)) {
    const relativeDist = path.relative(process.cwd(), clientDistDir) || './client/dist';

    // 防止安卓/iOS PWA 长期缓存旧版 Service Worker 或 index.html 导致无法及时生效
    app.use('*', async (c, next) => {
      await next();
      const p = c.req.path;
      if (
        p === '/' ||
        p === '/index.html' ||
        p === '/sw.js' ||
        p === '/registerSW.js' ||
        p === '/manifest.webmanifest'
      ) {
        c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    });

    app.use(
      '/assets/*',
      serveStatic({
        root: relativeDist,
      })
    );

    app.use(
      '*',
      serveStatic({
        root: relativeDist,
      })
    );

    // SPA 路由回退（仅非 /api 请求）
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/')) {
        return c.json({ error: 'Not Found', code: 'NOT_FOUND' }, 404);
      }
      const indexFile = path.join(clientDistDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const html = fs.readFileSync(indexFile, 'utf8');
        c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
        return c.html(html);
      }
      return c.text('Frontend build not found. Run npm run build first.', 404);
    });
  }

  return app;
}

export async function startServer(options: ServerOptions = {}) {
  const port = Number(options.port || process.env.PORT || 3000);
  const host = options.host || process.env.HOST || '0.0.0.0';
  const dbManager = options.dataDir
    ? new DatabaseManager({ dataDir: options.dataDir })
    : getDatabaseManager();

  // 自动每日本地快照（有业务数据时每 24 小时生成一份，保留最近 7 份）
  dbManager.createAutoBackupIfDue(24, 7);
  const backupTimer = setInterval(() => {
    dbManager.createAutoBackupIfDue(24, 7);
  }, 6 * 3600 * 1000);
  if (typeof backupTimer.unref === 'function') {
    backupTimer.unref();
  }

  const clientDistDir = path.resolve(
    options.clientDistDir || path.resolve(process.cwd(), 'client', 'dist')
  );

  // 开发模式：单端口挂载 Vite dev 中间件 + Hono /api/*
  if (process.env.VITE_DEV === 'true') {
    const app = new Hono();
    app.route('/api', createApiApp(dbManager));
    const apiListener = getRequestListener(app.fetch);

    const disableHmr = process.env.DISABLE_HMR === 'true';

    // When DISABLE_HMR=true (e.g. AI Studio preview), Vite 8 still injects /@vite/client
    // which attempts to open a WebSocket; serve a zero-WebSocket shim that preserves CSS injection.
    const NO_HMR_VITE_CLIENT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`;

    let viteMiddlewares: ((req: http.IncomingMessage, res: http.ServerResponse) => void) | null =
      null;

    const server = http.createServer((req, res) => {
      const url = req.url || '/';
      if (url === '/api' || url.startsWith('/api/')) {
        void apiListener(req, res);
        return;
      }
      if (disableHmr && (url === '/@vite/client' || url.startsWith('/@vite/client?'))) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(NO_HMR_VITE_CLIENT);
        return;
      }
      if (viteMiddlewares) {
        viteMiddlewares(req, res);
        return;
      }
      res.statusCode = 503;
      res.end('Starting dev server...');
    });

    const viteModuleName = 'vite';
    const viteMod = await import(viteModuleName);
    const viteServer = await viteMod.createServer({
      configFile: path.resolve(process.cwd(), 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : { server },
      },
      appType: 'spa',
    });
    viteMiddlewares = viteServer.middlewares;

    await new Promise<void>((resolve) => {
      server.listen(port, host, () => resolve());
    });

    console.log(`[Simple Inventory] Dev server running at http://${host}:${port}`);
    console.log(`[Simple Inventory] SQLite database: ${dbManager.dbPath}`);
    return { server, dbManager, viteServer };
  }

  // 生产模式：单进程单端口同时托管 /api/* 与 client/dist
  const app = createFullApp(dbManager, clientDistDir);
  const server = serve({
    fetch: app.fetch,
    hostname: host,
    port,
  });

  console.log(`[Simple Inventory] Production server running at http://${host}:${port}`);
  console.log(`[Simple Inventory] SQLite database: ${dbManager.dbPath}`);
  return { server, dbManager };
}

// 仅在直接作为主模块启动时监听端口（便于测试导入）
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('app.ts') || process.argv[1].endsWith('app.mjs'));

if (isMain) {
  startServer().catch((err) => {
    console.error('[Simple Inventory] Failed to start server:', err);
    process.exit(1);
  });
}
