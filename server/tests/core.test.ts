import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { DatabaseManager } from '../src/db/database.ts';
import { createRepositories } from '../src/repositories/index.ts';
import { createApiApp } from '../src/routes/api.ts';
import { AppError, StockService } from '../src/services/stock.service.ts';

describe('Simple Inventory 核心事务、成本核算与迁移完整性测试', () => {
  let tmpRoot: string;
  let dbManager: DatabaseManager;
  let repos: ReturnType<typeof createRepositories>;
  let stockService: StockService;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'simple-inv-test-'));
    dbManager = new DatabaseManager({ dataDir: tmpRoot });
    repos = createRepositories(dbManager);
    stockService = new StockService(dbManager, repos);
  });

  after(() => {
    dbManager.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('冷启动仅创建「默认库区」，不自动写入演示商品', () => {
    const locations = repos.locations.findAll();
    assert.equal(locations.length, 1);
    assert.equal(locations[0].name, '默认库区');

    const items = repos.items.findAll();
    assert.equal(items.length, 0);
  });

  it('自动生成短编码 SP-0001 与中文全拼/首字母索引', () => {
    const item = stockService.createItem({
      name: '东北黄米',
      unit: '袋',
      spec: '25kg/袋',
      cost_price: 100,
      sale_price: 140,
    });

    assert.equal(item.sku_code, 'SP-0001');
    assert.equal(item.pinyin_full, 'dongbeihuangmi');
    assert.equal(item.pinyin_initials, 'dbhm');

    const byInitials = repos.items.findAll({ q: 'dbhm' });
    assert.equal(byInitials.length, 1);
    assert.equal(byInitials[0].id, item.id);

    const byFull = repos.items.findAll({ q: 'huangmi' });
    assert.equal(byFull.length, 1);
  });

  it('采购入库自动按移动加权平均更新成本价', () => {
    const item = stockService.createItem({
      name: '宁夏枸杞',
      unit: '箱',
      cost_price: 0,
      sale_price: 260,
    });

    // 第 1 次入库：原有库存 0 -> 直接采用本次单价 100
    stockService.createOrder({
      order_type: 'IN',
      partner_name: '宁夏源头供货商',
      lines: [{ item_id: item.id, qty: 10, unit_price: 100 }],
    });

    let updated = repos.items.findById(item.id)!;
    assert.equal(updated.current_qty, 10);
    assert.equal(updated.cost_price, 100);

    // 第 2 次入库：原有 10 箱 @100 + 新入 10 箱 @130 => (1000 + 1300) / 20 = 115
    stockService.createOrder({
      order_type: 'IN',
      partner_name: '宁夏源头供货商',
      lines: [{ item_id: item.id, qty: 10, unit_price: 130 }],
    });

    updated = repos.items.findById(item.id)!;
    assert.equal(updated.current_qty, 20);
    assert.equal(updated.cost_price, 115);

    // 第 3 次入库：20 @115 + 10 @142 => (2300 + 1420) / 30 = 124
    stockService.createOrder({
      order_type: 'IN',
      partner_name: '宁夏源头供货商',
      lines: [{ item_id: item.id, qty: 10, unit_price: 142 }],
    });

    updated = repos.items.findById(item.id)!;
    assert.equal(updated.current_qty, 30);
    assert.equal(updated.cost_price, 124);
  });

  it('出库锁定历史成本快照，后续进价波动不篡改历史毛利', () => {
    const item = stockService.createItem({
      name: '新疆红枣',
      unit: '箱',
      cost_price: 80,
      sale_price: 120,
    });

    // 入库 10 箱 @80
    stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 10, unit_price: 80 }],
    });

    // 销售出库 4 箱 @120 -> 此时成本快照应为 80，单行毛利 = (120 - 80) * 4 = 160
    const outOrder = stockService.createOrder({
      order_type: 'OUT',
      partner_name: '宏达副食店',
      payment_mode: 'PAID',
      lines: [{ item_id: item.id, qty: 4, unit_price: 120 }],
    });

    const outMove = outOrder.movements[0];
    assert.equal(outMove.cost_snapshot, 80);
    assert.equal((outMove.unit_price - outMove.cost_snapshot) * Math.abs(outMove.qty_change), 160);

    // 后续涨价入库 6 箱 @150 -> 加权成本变为 (6*80 + 6*150)/12 = 115
    stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 6, unit_price: 150 }],
    });

    const afterItem = repos.items.findById(item.id)!;
    assert.equal(afterItem.cost_price, 115);

    // 重新查询刚才的历史出库流水，cost_snapshot 仍为 80，历史毛利保持 160 不变
    const reloadedOrder = stockService.getOrderDetail(outOrder.id)!;
    assert.equal(reloadedOrder.movements[0].cost_snapshot, 80);
    const historicalProfit =
      (reloadedOrder.movements[0].unit_price - reloadedOrder.movements[0].cost_snapshot) *
      Math.abs(reloadedOrder.movements[0].qty_change);
    assert.equal(historicalProfit, 160);
  });

  it('超库存出库拒绝且事务原子回滚（不残留半截单据与流水）', () => {
    const itemA = stockService.createItem({
      name: '黑龙江木耳',
      unit: '箱',
      cost_price: 90,
      sale_price: 130,
    });
    const itemB = stockService.createItem({
      name: '古田银耳',
      unit: '箱',
      cost_price: 60,
      sale_price: 95,
    });

    stockService.createOrder({
      order_type: 'IN',
      lines: [
        { item_id: itemA.id, qty: 5, unit_price: 90 },
        { item_id: itemB.id, qty: 2, unit_price: 60 },
      ],
    });

    const ordersBefore = repos.orders.findAll().length;
    const movementsBefore = repos.movements.findAll().length;

    // 同一单中 itemA 合法 (3 <= 5)，但 itemB 超库存 (5 > 2) -> 整单回滚
    assert.throws(
      () => {
        stockService.createOrder({
          order_type: 'OUT',
          partner_name: '测试客户',
          lines: [
            { item_id: itemA.id, qty: 3, unit_price: 130 },
            { item_id: itemB.id, qty: 5, unit_price: 95 },
          ],
        });
      },
      (err: unknown) => err instanceof AppError && err.code === 'INSUFFICIENT_STOCK'
    );

    // 验证 itemA 库存未被扣减，单据与流水数量未增加
    assert.equal(repos.items.findById(itemA.id)!.current_qty, 5);
    assert.equal(repos.items.findById(itemB.id)!.current_qty, 2);
    assert.equal(repos.orders.findAll().length, ordersBefore);
    assert.equal(repos.movements.findAll().length, movementsBefore);
  });

  it('挂账与分批核销状态流转：UNPAID -> PARTIAL -> PAID', () => {
    const customer = stockService.createPartner({
      name: '顺发粮油行',
      type: 'CUSTOMER',
      phone: '13800138000',
    });
    assert.equal(customer.pinyin_initials, 'sflyh');

    const item = stockService.createItem({
      name: '五常稻花香米',
      unit: '袋',
      cost_price: 100,
      sale_price: 150,
    });

    stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 20, unit_price: 100 }],
    });

    // 全额挂账出库：10 袋 * 150 = 1500
    const order = stockService.createOrder({
      order_type: 'OUT',
      partner_id: customer.id,
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 10, unit_price: 150 }],
    });

    assert.equal(order.total_amount, 1500);
    assert.equal(order.paid_amount, 0);
    assert.equal(order.payment_status, 'UNPAID');
    assert.equal(order.payments.length, 0);

    // 第 1 次回款 600 -> PARTIAL
    const partialOrder = stockService.recordPayment(order.id, 600, '微信首笔回款');
    assert.equal(partialOrder.paid_amount, 600);
    assert.equal(partialOrder.payment_status, 'PARTIAL');
    assert.equal(partialOrder.payments.length, 1);

    // 校验超额核销被拒绝（剩余 900，尝试核销 950）
    assert.throws(
      () => stockService.recordPayment(order.id, 950),
      (err: unknown) => err instanceof AppError && err.code === 'EXCEEDS_REMAINING'
    );

    // 第 2 次回款 900 -> PAID
    const paidOrder = stockService.recordPayment(order.id, 900, '尾款结清');
    assert.equal(paidOrder.paid_amount, 1500);
    assert.equal(paidOrder.payment_status, 'PAID');
    assert.equal(paidOrder.payments.length, 2);

    // 已结清后再次核销被拒绝
    assert.throws(
      () => stockService.recordPayment(order.id, 10),
      (err: unknown) => err instanceof AppError && err.code === 'ALREADY_PAID'
    );
  });

  it('VACUUM INTO 备份快照与上传安全恢复完整性校验', async () => {
    // 1. 生成当前完整快照
    const snapshotPath = dbManager.createBackupSnapshot();
    const snapshotBuffer = fs.readFileSync(snapshotPath);
    fs.unlinkSync(snapshotPath);

    assert.ok(snapshotBuffer.length > 4096);
    assert.equal(snapshotBuffer.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');

    const itemsCountBefore = repos.items.findAll().length;

    // 2. 在当前库中新增一个临时商品
    stockService.createItem({
      name: '恢复后将被覆盖的临时商品',
      unit: '箱',
      sale_price: 50,
    });
    assert.equal(repos.items.findAll().length, itemsCountBefore + 1);

    // 3. 拒绝非法文件头恢复
    assert.throws(() => dbManager.restoreFromBuffer(Buffer.from('not a sqlite db file')));

    // 4. 用备份快照恢复，验证旧库已备份且数据还原至快照时刻
    const { backupFile } = dbManager.restoreFromBuffer(snapshotBuffer);
    assert.ok(fs.existsSync(path.join(dbManager.backupsDir, backupFile)));
    assert.equal(repos.items.findAll().length, itemsCountBefore);

    // 5. 验证 API 层的鉴权门禁与备份导出接口返回合法 SQLite 流
    const api = createApiApp(dbManager);
    const unauthRes = await api.request('/backup/export');
    assert.equal(unauthRes.status, 401);

    const setupRes = await api.request('/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-pass-1234' }),
    });
    assert.equal(setupRes.status, 201);
    const setupBody = (await setupRes.json()) as { token: string };

    const res = await api.request('/backup/export', {
      headers: { Authorization: `Bearer ${setupBody.token}` },
    });
    assert.equal(res.status, 200);
    const exportedBuf = Buffer.from(await res.arrayBuffer());
    assert.equal(exportedBuf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');
  });

  it('建档期初库存走期初盘点 (ADJUST) 而非采购入库，且盘点支持校准成本单价', () => {
    const inOrdersBefore = repos.orders.findAll({ orderType: 'IN' }).length;

    const item = stockService.createItem({
      name: '五常稻花香大米',
      unit: '袋',
      cost_price: 85,
      sale_price: 118,
      initial_qty: 20,
    });

    assert.equal(item.current_qty, 20);
    assert.equal(item.cost_price, 85);

    // 不应增加采购入库单
    assert.equal(repos.orders.findAll({ orderType: 'IN' }).length, inOrdersBefore);

    // 应生成一条 ADJUST 期初盘点单，且无采购付款状态
    const adjOrders = repos.orders.findAll({ orderType: 'ADJUST', q: '五常稻花香大米' });
    assert.ok(adjOrders.length >= 1);
    assert.equal(adjOrders[0].order_type, 'ADJUST');
    assert.equal(adjOrders[0].payment_status, 'NONE');
    assert.equal(adjOrders[0].paid_amount, 0);

    // 盘点调整支持校准实盘数量与初始成本价
    const calibrated = stockService.createOrder({
      order_type: 'ADJUST',
      note: '首次上线期初盘点',
      lines: [{ item_id: item.id, actual_qty: 25, unit_price: 88 }],
    });
    assert.equal(calibrated.order_type, 'ADJUST');
    assert.equal(calibrated.payment_status, 'NONE');

    const reloaded = repos.items.findById(item.id)!;
    assert.equal(reloaded.current_qty, 25);
    assert.equal(reloaded.cost_price, 88);
  });

  it('持久 HttpOnly 会话 Cookie 支持刷新免重登、写操作 CSRF 防护与退出吊销', async () => {
    const api = createApiApp(dbManager);

    // 使用前面已初始化好的密码登录
    const loginRes = await api.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-pass-1234' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('simplestock_session='));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('Max-Age='));
    assert.ok(setCookie.includes('Expires='));

    const cookiePair = setCookie.split(';')[0]!;

    // 仅带 Cookie 访问 /auth/status 应返回 authenticated: true 并滑动续期 Cookie
    const statusRes = await api.request('/auth/status', {
      headers: { Cookie: cookiePair, Referer: 'http://localhost:3000/' },
    });
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { authenticated: boolean };
    assert.equal(statusJson.authenticated, true);
    const refreshedCookie = statusRes.headers.get('set-cookie') || '';
    assert.ok(refreshedCookie.includes('simplestock_session='));
    assert.ok(refreshedCookie.includes('Expires='));

    // 当浏览器残留同名旧 Cookie 且排在前面时，仍应命中后续有效的会话 Cookie
    const dupCookieStatus = await api.request('/auth/status', {
      headers: {
        Cookie: `simplestock_session=stale.invalid; ${cookiePair}`,
        Referer: 'http://localhost:3000/',
      },
    });
    assert.equal(dupCookieStatus.status, 200);
    const dupJson = (await dupCookieStatus.json()) as { authenticated: boolean };
    assert.equal(dupJson.authenticated, true);

    // 仅带 Cookie 进行写操作但缺少 X-Requested-With / Origin -> 403 CSRF_REJECTED
    const csrfBlocked = await api.request('/settings', {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ shop_name: '跨站伪造测试' }),
    });
    assert.equal(csrfBlocked.status, 403);

    // 带 Cookie 且携带 X-Requested-With: fetch -> 写操作放行
    const csrfAllowed = await api.request('/settings', {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({ shop_name: '极简测试商行' }),
    });
    assert.equal(csrfAllowed.status, 200);

    // 模拟服务器重启 / 容器冷启动（重新创建 createApiApp 实例）后，持久 Cookie 依然保持有效
    const restartedApi = createApiApp(dbManager);
    const afterRestartStatus = await restartedApi.request('/auth/status', {
      headers: { Cookie: cookiePair },
    });
    assert.equal(afterRestartStatus.status, 200);
    const restartedJson = (await afterRestartStatus.json()) as { authenticated: boolean };
    assert.equal(restartedJson.authenticated, true);

    // 验证 HTTPS 跨站 iframe 下发 SameSite=None; Partitioned，独立 HTTPS 访问下发 SameSite=Lax
    const iframeLogin = await restartedApi.request('/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://example.com',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify({ password: 'test-pass-1234' }),
    });
    const iframeCookie = iframeLogin.headers.get('set-cookie') || '';
    assert.ok(iframeCookie.includes('Secure'));
    assert.ok(iframeCookie.includes('SameSite=None'));
    assert.ok(iframeCookie.includes('Partitioned'));
    assert.ok(iframeCookie.includes('Expires='));

    const pwaLogin = await restartedApi.request('/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://example.com',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({ password: 'test-pass-1234' }),
    });
    const pwaCookie = pwaLogin.headers.get('set-cookie') || '';
    assert.ok(pwaCookie.includes('Secure'));
    assert.ok(pwaCookie.includes('SameSite=Lax'));
    assert.ok(pwaCookie.includes('Expires='));

    // 退出登录应吊销会话并清除 Cookie
    const logoutRes = await restartedApi.request('/auth/logout', {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'X-Requested-With': 'fetch',
      },
    });
    assert.equal(logoutRes.status, 200);
    const clearCookieHeader = logoutRes.headers.get('set-cookie') || '';
    assert.ok(clearCookieHeader.includes('Max-Age=0'));
    assert.ok(clearCookieHeader.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));

    // 退出后原 Cookie 立即失效
    const afterLogout = await restartedApi.request('/dashboard', {
      headers: { Cookie: cookiePair },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('按箱/袋管库存、按斤固定换算计价：金额、移动加权成本、库存货值与历史毛利快照准确', () => {
    const statsBefore = repos.orders.getDashboardStats();

    // 1 箱 = 40 斤，按斤计价：期初 2 箱，进价 10 元/斤，售价 12.5 元/斤
    const item = stockService.createItem({
      name: '散装原味瓜子',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 40,
      price_by_sub_unit: 1,
      cost_price: 10,
      sale_price: 12.5,
      initial_qty: 2,
    });
    assert.equal(item.price_by_sub_unit, 1);
    assert.equal(item.current_qty, 2);

    // 采购入库 3 箱，进价 12 元/斤 -> 总额 = 3 * 40 * 12 = 1440，移动加权成本 = (2*10 + 3*12)/5 = 11.20 元/斤
    const inOrder = stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 3, unit_price: 12 }],
    });
    assert.equal(inOrder.total_amount, 1440);
    assert.equal(inOrder.movements[0].price_unit, '斤');
    assert.equal(inOrder.movements[0].price_ratio, 40);

    const afterIn = repos.items.findById(item.id)!;
    assert.equal(afterIn.current_qty, 5);
    assert.equal(afterIn.cost_price, 11.2);

    // 销售出库 2 箱，售价 13 元/斤 -> 总额 = 2 * 40 * 13 = 1040，成本 = 2 * 40 * 11.2 = 896，毛利 = 144
    const outOrder = stockService.createOrder({
      order_type: 'OUT',
      lines: [{ item_id: item.id, qty: 2, unit_price: 13 }],
    });
    assert.equal(outOrder.total_amount, 1040);
    assert.equal(outOrder.movements[0].price_unit, '斤');
    assert.equal(outOrder.movements[0].price_ratio, 40);
    assert.equal(outOrder.movements[0].cost_snapshot, 11.2);

    const afterOut = repos.items.findById(item.id)!;
    assert.equal(afterOut.current_qty, 3);

    // 剩余 3 箱货值 = 3 * 40 * 11.2 = 1344
    const statsAfter = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfter.total_stock_value - statsBefore.total_stock_value).toFixed(2)),
      1344
    );
    assert.equal(Number((statsAfter.today_sales - statsBefore.today_sales).toFixed(2)), 1040);
    assert.equal(Number((statsAfter.today_cost - statsBefore.today_cost).toFixed(2)), 896);
    assert.equal(Number((statsAfter.today_profit - statsBefore.today_profit).toFixed(2)), 144);
    assert.equal(Number((statsAfter.monthly_profit - statsBefore.monthly_profit).toFixed(2)), 144);

    // 后续把换算比例改成 50 斤/箱，历史出库流水的 price_ratio 快照仍锁定为 40，历史毛利不变
    stockService.updateItem(item.id, { unit_ratio: 50 });
    const statsAfterEdit = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfterEdit.today_profit - statsBefore.today_profit).toFixed(2)),
      144
    );
  });

  it('进价、售价、批发价可独立按箱/按斤计价，跨单位开单自动对齐加权成本与毛利', () => {
    const statsBefore = repos.orders.getDashboardStats();

    // 1 箱 = 40 斤：进价按箱 (120 元/箱)，售价按斤 (3.8 元/斤)，批发价按箱 (140 元/箱)
    const item = stockService.createItem({
      name: '冰糖心苹果',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 40,
      price_by_sub_unit: 1,
      cost_price_by_sub_unit: 0,
      wholesale_price_by_sub_unit: 0,
      cost_price: 120,
      sale_price: 3.8,
      wholesale_price: 140,
      initial_qty: 0,
    });
    assert.equal(item.price_by_sub_unit, 1);
    assert.equal(item.cost_price_by_sub_unit, 0);
    assert.equal(item.wholesale_price_by_sub_unit, 0);

    // 采购入库 10 箱，按默认进价单位(箱) 120 元/箱 -> 总额 1200，成本 120 元/箱
    const inBox = stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 10, unit_price: 120 }],
    });
    assert.equal(inBox.total_amount, 1200);
    assert.equal(inBox.movements[0].price_unit, '箱');
    assert.equal(inBox.movements[0].price_ratio, 1);
    assert.equal(repos.items.findById(item.id)!.cost_price, 120);

    // 临时按斤采购入库 5 箱，单价 3.5 元/斤 (折合 140 元/箱) -> 总额 5 * 40 * 3.5 = 700
    // 移动加权成本 (按箱) = (10 * 120 + 5 * 140) / 15 = 126.67 元/箱
    const inJin = stockService.createOrder({
      order_type: 'IN',
      lines: [{ item_id: item.id, qty: 5, unit_price: 3.5, price_by_sub_unit: 1 }],
    });
    assert.equal(inJin.total_amount, 700);
    assert.equal(inJin.movements[0].price_unit, '斤');
    assert.equal(inJin.movements[0].price_ratio, 40);
    assert.equal(repos.items.findById(item.id)!.cost_price, 126.67);

    // 销售出库 2 箱，按默认售价单位(斤) 3.8 元/斤 -> 总额 = 2 * 40 * 3.8 = 304
    // 成本快照折算为元/斤 = 126.67 / 40 = 3.1668 -> 2 * 40 * 3.1668 = 253.34 -> 毛利 = 50.66
    const outJin = stockService.createOrder({
      order_type: 'OUT',
      lines: [{ item_id: item.id, qty: 2, unit_price: 3.8 }],
    });
    assert.equal(outJin.total_amount, 304);
    assert.equal(outJin.movements[0].price_unit, '斤');
    assert.equal(outJin.movements[0].price_ratio, 40);
    assert.equal(outJin.movements[0].cost_snapshot, 3.1668);

    // 再按整箱批发价出库 3 箱 (140 元/箱) -> 总额 420，成本 = 3 * 126.67 = 380.01，毛利 = 39.99
    const outBox = stockService.createOrder({
      order_type: 'OUT',
      lines: [{ item_id: item.id, qty: 3, unit_price: 140, price_by_sub_unit: 0 }],
    });
    assert.equal(outBox.total_amount, 420);
    assert.equal(outBox.movements[0].price_unit, '箱');
    assert.equal(outBox.movements[0].price_ratio, 1);
    assert.equal(outBox.movements[0].cost_snapshot, 126.67);

    // 剩余 10 箱货值 = 10 * 126.67 = 1266.70，总销售额 = 724，总毛利 = 50.66 + 39.99 = 90.65
    const statsAfter = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfter.total_stock_value - statsBefore.total_stock_value).toFixed(2)),
      1266.7
    );
    assert.equal(Number((statsAfter.today_sales - statsBefore.today_sales).toFixed(2)), 724);
    assert.equal(Number((statsAfter.today_profit - statsBefore.today_profit).toFixed(2)), 90.65);
  });

  it('防窥模式或局部更新切回「仅按箱」且省略成本字段时，自动按原换算比折算成本，库存货值不缩水', () => {
    const statsBefore = repos.orders.getDashboardStats();

    // 1 箱 = 40 斤，库存 10 箱，隐藏成本 ¥3/斤（折合 ¥120/箱，总货值 ¥1,200）
    const item = stockService.createItem({
      name: '红富士礼盒',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 40,
      price_by_sub_unit: 1,
      cost_price_by_sub_unit: 1,
      wholesale_price_by_sub_unit: 1,
      cost_price: 3,
      sale_price: 4.5,
      wholesale_price: 4,
      initial_qty: 10,
    });
    const statsInitial = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsInitial.total_stock_value - statsBefore.total_stock_value).toFixed(2)),
      1200
    );

    // 模拟防窥模式下切回「仅按箱」并保存：省略 cost_price 与 cost_price_by_sub_unit
    const switchedToBox = stockService.updateItem(item.id, {
      sub_unit: '',
      unit_ratio: 1,
      price_by_sub_unit: 0,
      wholesale_price_by_sub_unit: 0,
      sale_price: 180,
      wholesale_price: 160,
    });
    assert.equal(switchedToBox.cost_price_by_sub_unit, 0);
    assert.equal(switchedToBox.cost_price, 120);

    const statsAfterBox = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfterBox.total_stock_value - statsBefore.total_stock_value).toFixed(2)),
      1200
    );

    // 再次开启换算并切回按斤成本（省略 cost_price）应自动折回 ¥3/斤，货值仍为 ¥1,200
    const switchedBackToJin = stockService.updateItem(item.id, {
      sub_unit: '斤',
      unit_ratio: 40,
      cost_price_by_sub_unit: 1,
    });
    assert.equal(switchedBackToJin.cost_price_by_sub_unit, 1);
    assert.equal(switchedBackToJin.cost_price, 3);

    const statsAfterJin = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfterJin.total_stock_value - statsBefore.total_stock_value).toFixed(2)),
      1200
    );
  });

  it('整单抹零优惠后，今日毛利与本月毛利口径一致（按实收口径扣除抹零金额）', () => {
    const statsBefore = repos.orders.getDashboardStats();

    const item = stockService.createItem({
      name: '抹零测试花茶',
      unit: '罐',
      cost_price: 50,
      sale_price: 83,
      initial_qty: 10,
    });

    // 原明细合计 3 * 83 = 249，整单抹零为 240（优惠 9 元），成本 3 * 50 = 150 -> 毛利应为 90
    const order = stockService.createOrder({
      order_type: 'OUT',
      payment_mode: 'PAID',
      total_amount_override: 240,
      lines: [{ item_id: item.id, qty: 3, unit_price: 83 }],
    });
    assert.equal(order.total_amount, 240);

    const statsAfter = repos.orders.getDashboardStats();
    assert.equal(Number((statsAfter.today_sales - statsBefore.today_sales).toFixed(2)), 240);
    assert.equal(Number((statsAfter.today_profit - statsBefore.today_profit).toFixed(2)), 90);
    assert.equal(Number((statsAfter.monthly_profit - statsBefore.monthly_profit).toFixed(2)), 90);
  });

  it('单据作废红冲：销售单与采购单原子回滚库存、剔除毛利与欠款、防止超扣与重复作废', () => {
    const customer = stockService.createPartner({ name: '作废测试客户', type: 'CUSTOMER' });
    const item = stockService.createItem({
      name: '红冲测试核桃',
      unit: '箱',
      cost_price: 100,
      sale_price: 150,
      initial_qty: 0,
    });

    const inOrder = stockService.createOrder({
      order_type: 'IN',
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 10, unit_price: 100 }],
    });
    assert.equal(repos.items.findById(item.id)!.current_qty, 10);

    const statsBeforeSale = repos.orders.getDashboardStats();
    const outOrder = stockService.createOrder({
      order_type: 'OUT',
      partner_id: customer.id,
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 4, unit_price: 150 }],
    });
    assert.equal(repos.items.findById(item.id)!.current_qty, 6);
    assert.equal(repos.partners.findAll().find((p) => p.id === customer.id)!.receivable_amount, 600);

    // 采购单在库存不足（当前 6 < 入库 10）时尝试作废应被拦截
    assert.throws(
      () => stockService.voidOrder(inOrder.id, '误录入库'),
      (err: unknown) => err instanceof AppError && err.code === 'INSUFFICIENT_STOCK_FOR_VOID'
    );

    // 作废销售单：库存从 6 恢复到 10，客户欠款清零，看板销售/毛利回到出库前
    const voidRes = stockService.voidOrder(outOrder.id, '客户取消订单');
    assert.equal(voidRes.original.is_voided, 1);
    assert.equal(voidRes.original.void_reason, '客户取消订单');
    assert.equal(voidRes.reversal.order_tag, 'VOID_REVERSAL');
    assert.equal(voidRes.reversal.ref_order_id, outOrder.id);
    assert.equal(repos.items.findById(item.id)!.current_qty, 10);
    assert.equal(repos.partners.findAll().find((p) => p.id === customer.id)!.receivable_amount, 0);

    const statsAfterVoid = repos.orders.getDashboardStats();
    assert.equal(
      Number((statsAfterVoid.today_sales - statsBeforeSale.today_sales).toFixed(2)),
      0
    );
    assert.equal(
      Number((statsAfterVoid.monthly_profit - statsBeforeSale.monthly_profit).toFixed(2)),
      0
    );

    // 已作废单据不允许重复作废或继续核销
    assert.throws(
      () => stockService.voidOrder(outOrder.id),
      (err: unknown) => err instanceof AppError && err.code === 'ALREADY_VOIDED'
    );
    assert.throws(
      () => stockService.recordPayment(outOrder.id, 100),
      (err: unknown) => err instanceof AppError && err.code === 'ORDER_VOIDED'
    );

    // 此时库存回到 10，采购单可以顺利作废回滚至 0
    const voidIn = stockService.voidOrder(inOrder.id, '供应商撤单');
    assert.equal(voidIn.original.is_voided, 1);
    assert.equal(repos.items.findById(item.id)!.current_qty, 0);
  });

  it('销售退货单：部分退货回补库存、防超退、自动冲抵未结欠款并扣减净销售与毛利', () => {
    const customer = stockService.createPartner({ name: '退货测试客户', type: 'CUSTOMER' });
    const item = stockService.createItem({
      name: '退货测试腰果',
      unit: '箱',
      cost_price: 80,
      sale_price: 120,
      initial_qty: 10,
    });

    const statsBefore = repos.orders.getDashboardStats();

    // 挂账卖 5 箱 @120 = 600（成本 400，毛利 200）
    const outOrder = stockService.createOrder({
      order_type: 'OUT',
      partner_id: customer.id,
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 5, unit_price: 120 }],
    });
    assert.equal(repos.items.findById(item.id)!.current_qty, 5);

    // 退货 2 箱 @120 = 240，优先冲抵原单未结欠款 -> 原单 paid_amount = 240，尚欠 360
    const ret1 = stockService.returnOrder(outOrder.id, {
      lines: [{ item_id: item.id, qty: 2, unit_price: 120 }],
      offset_unpaid: true,
      note: '外箱破损退2箱',
    });
    assert.equal(ret1.returnOrder.order_tag, 'SALES_RETURN');
    assert.equal(ret1.returnOrder.ref_order_id, outOrder.id);
    assert.equal(ret1.returnOrder.total_amount, 240);
    assert.equal(ret1.originalOrder.paid_amount, 240);
    assert.equal(ret1.originalOrder.payment_status, 'PARTIAL');
    assert.equal(ret1.originalOrder.returned_qty_by_item?.[item.id], 2);
    assert.equal(repos.items.findById(item.id)!.current_qty, 7);
    assert.equal(repos.partners.findAll().find((p) => p.id === customer.id)!.receivable_amount, 360);

    // 看板净销售 = 600 - 240 = 360，净成本 = 400 - 160 = 240，净毛利 = 120
    const statsAfterRet = repos.orders.getDashboardStats();
    assert.equal(Number((statsAfterRet.today_sales - statsBefore.today_sales).toFixed(2)), 360);
    assert.equal(Number((statsAfterRet.today_profit - statsBefore.today_profit).toFixed(2)), 120);
    assert.equal(
      Number((statsAfterRet.monthly_profit - statsBefore.monthly_profit).toFixed(2)),
      120
    );

    // 剩余可退 3 箱，尝试退 4 箱应被拒绝
    assert.throws(
      () =>
        stockService.returnOrder(outOrder.id, {
          lines: [{ item_id: item.id, qty: 4, unit_price: 120 }],
        }),
      (err: unknown) => err instanceof AppError && err.code === 'EXCEEDS_RETURNABLE_QTY'
    );

    // 已有退货单后不允许整单作废
    assert.throws(
      () => stockService.voidOrder(outOrder.id),
      (err: unknown) => err instanceof AppError && err.code === 'HAS_LINKED_RETURNS'
    );
  });

  it('老客户历史成交价记忆、货品停用与恢复、按客户 FIFO 批量核销及对账汇总单', () => {
    const customer = stockService.createPartner({ name: '老客户联华超市', type: 'CUSTOMER' });
    const item = stockService.createItem({
      name: '客户记忆价香菇',
      unit: '袋',
      cost_price: 40,
      sale_price: 68,
      initial_qty: 30,
    });

    // 连开两笔挂账出库单：第 1 单 2 袋 @62 = 124，第 2 单 3 袋 @60 = 180（合计欠款 304）
    const ord1 = stockService.createOrder({
      order_type: 'OUT',
      partner_id: customer.id,
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 2, unit_price: 62 }],
    });
    const ord2 = stockService.createOrder({
      order_type: 'OUT',
      partner_id: customer.id,
      payment_mode: 'UNPAID',
      lines: [{ item_id: item.id, qty: 3, unit_price: 60 }],
    });

    // 客户历史成交价应返回最新一次成交价 60
    const lastPrices = repos.orders.getPartnerLastPrices(customer.id, 'OUT');
    const matched = lastPrices.find((p) => p.item_id === item.id);
    assert.ok(matched);
    assert.equal(matched.unit_price, 60);

    // FIFO 批量核销 200 元：先结清 ord1 (124 -> PAID)，再部分冲销 ord2 (76 -> PARTIAL)
    const settleRes = stockService.batchSettlePartner(
      customer.id,
      'RECEIVABLE',
      200,
      '月底集中打款'
    );
    assert.equal(settleRes.settled_amount, 200);
    assert.equal(settleRes.settled_orders.length, 2);
    assert.equal(settleRes.settled_orders[0].order_id, ord1.id);
    assert.equal(settleRes.settled_orders[0].next_status, 'PAID');
    assert.equal(settleRes.settled_orders[1].order_id, ord2.id);
    assert.equal(settleRes.settled_orders[1].applied_amount, 76);
    assert.equal(settleRes.settled_orders[1].next_status, 'PARTIAL');
    assert.equal(repos.partners.findAll().find((p) => p.id === customer.id)!.receivable_amount, 104);

    // 对账汇总单应准确汇总两笔单据及尚欠 104
    const statement = repos.orders.getPartnerStatement(customer.id);
    assert.ok(statement);
    assert.equal(statement.summary.order_count, 2);
    assert.equal(statement.summary.sales_total, 304);
    assert.equal(statement.summary.paid_total, 200);
    assert.equal(statement.summary.unpaid_total, 104);

    // 货品停用后出现在已停用列表，恢复后回到正常列表
    repos.items.archive(item.id);
    assert.ok(repos.items.findAll({ status: 'archived' }).some((i) => i.id === item.id));
    assert.ok(!repos.items.findAll().some((i) => i.id === item.id));
    const restored = repos.items.restore(item.id);
    assert.ok(restored);
    assert.equal(restored.is_archived, 0);
    assert.ok(repos.items.findAll().some((i) => i.id === item.id));
  });

  it('单据/流水分页、经营报表汇总、单据 Excel 导出与服务器本地备份快照管理', async () => {
    const api = createApiApp(dbManager);
    const loginRes = await api.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-pass-1234' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'X-Requested-With': 'fetch',
    };

    // 1. 分页查询单据与流水
    const ordersPage = await api.request('/orders?limit=2&offset=0', { headers: authHeaders });
    assert.equal(ordersPage.status, 200);
    const ordersJson = (await ordersPage.json()) as {
      data: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(ordersJson.data.length, 2);
    assert.ok(ordersJson.total > 2);
    assert.equal(ordersJson.hasMore, true);

    const movesPage = await api.request('/movements?limit=3&offset=0', { headers: authHeaders });
    assert.equal(movesPage.status, 200);
    const movesJson = (await movesPage.json()) as {
      data: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(movesJson.data.length, 3);
    assert.ok(movesJson.total > 3);
    assert.equal(movesJson.hasMore, true);

    // 2. 经营分析报表接口
    const reportRes = await api.request('/reports/summary', { headers: authHeaders });
    assert.equal(reportRes.status, 200);
    const reportJson = (await reportRes.json()) as {
      data: {
        summary: { net_sales: number; out_orders: number };
        daily_trend: unknown[];
        top_items: unknown[];
      };
    };
    assert.ok(reportJson.data.summary.out_orders > 0);
    assert.ok(reportJson.data.daily_trend.length > 0);
    assert.ok(reportJson.data.top_items.length > 0);

    // 3. 单据 Excel 导出返回有效 xlsx ZIP 头 (PK)
    const xlsxRes = await api.request('/orders/export.xlsx', { headers: authHeaders });
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK');

    // 4. 手动创建本地快照、查询备份状态并安全下载，拒绝路径穿越文件名
    const snapCreate = await api.request('/backup/snapshot', {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(snapCreate.status, 201);
    const snapJson = (await snapCreate.json()) as { data: { filename: string } };
    assert.ok(snapJson.data.filename.startsWith('manual-'));

    const statusRes = await api.request('/backup/status', { headers: authHeaders });
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      data: { snapshots: Array<{ filename: string }>; days_since_backup: number | null };
    };
    assert.ok(statusJson.data.snapshots.some((s) => s.filename === snapJson.data.filename));
    assert.equal(statusJson.data.days_since_backup, 0);

    const dlSnap = await api.request(
      `/backup/snapshots/${encodeURIComponent(snapJson.data.filename)}`,
      { headers: authHeaders }
    );
    assert.equal(dlSnap.status, 200);
    const dlBuf = Buffer.from(await dlSnap.arrayBuffer());
    assert.equal(dlBuf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');

    const badSnap = await api.request('/backup/snapshots/..%2Fsimple-inventory.db', {
      headers: authHeaders,
    });
    assert.equal(badSnap.status, 404);
  });
});
