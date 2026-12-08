import 'dotenv/config';
import { getDatabaseManager } from './db/database.ts';
import { createRepositories } from './repositories/index.ts';
import { StockService } from './services/stock.service.ts';

function main() {
  const dbManager = getDatabaseManager();
  const repos = createRepositories(dbManager);
  const stockService = new StockService(dbManager, repos);

  const existingItems = repos.items.findAll({ includeArchived: true });
  if (existingItems.length > 0) {
    console.log(
      `[Seed] 数据库中已存在 ${existingItems.length} 条商品记录，跳过演示数据写入以避免重复。`
    );
    dbManager.close();
    return;
  }

  console.log('[Seed] 开始写入批发干货演示数据...');

  // 1. 更新默认库区并创建 4 个地堆库区
  const initialLocs = repos.locations.findAll();
  const locA = initialLocs[0]
    ? repos.locations.update(initialLocs[0].id, {
        name: 'A区 杂粮地堆',
        description: '大袋米面杂粮主通道右侧',
        sort_order: 0,
      })!
    : repos.locations.create({ name: 'A区 杂粮地堆', description: '大袋米面杂粮主通道右侧' });

  const locB = repos.locations.create({
    name: 'B区 南北干货',
    description: '木耳银耳香菇菌类货区',
  });
  const locC = repos.locations.create({
    name: 'C区 红枣枸杞',
    description: '滋补干果礼盒专区',
  });
  const locD = repos.locations.create({
    name: 'D区 香辛调料',
    description: '花椒八角桂皮密封区',
  });

  // 2. 创建 5 个往来单位（3 客户 + 2 供应商）
  const sup1 = stockService.createPartner({
    name: '东北五常源头米业',
    type: 'SUPPLIER',
    phone: '13945108821',
    note: '东北杂粮直发，月结',
  });
  const sup2 = stockService.createPartner({
    name: '宁夏中宁枸杞合作社',
    type: 'SUPPLIER',
    phone: '13895356610',
    note: '西北干货与香辛料直供',
  });
  const cust1 = stockService.createPartner({
    name: '顺发粮油行',
    type: 'CUSTOMER',
    phone: '13711229901',
    note: '东门菜市场老客户',
  });
  const cust2 = stockService.createPartner({
    name: '宏达副食批发部',
    type: 'CUSTOMER',
    phone: '13688776622',
    note: '每周二、周五拿货',
  });
  const cust3 = stockService.createPartner({
    name: '万家生活超市',
    type: 'CUSTOMER',
    phone: '15822334455',
    note: '支持挂账，月底统一对账',
  });

  // 3. 创建 15 种常见批发干货商品
  const itemSpecs = [
    {
      name: '东北黄米',
      category: '米面杂粮',
      spec: '25kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 50,
      cost_price: 118,
      sale_price: 145,
      wholesale_price: 138,
      min_stock: 10,
      location_id: locA.id,
      inQty: 35,
    },
    {
      name: '五常稻花香米',
      category: '米面杂粮',
      spec: '25kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 50,
      cost_price: 155,
      sale_price: 192,
      wholesale_price: 182,
      min_stock: 12,
      location_id: locA.id,
      inQty: 40,
    },
    {
      name: '陕北红小米',
      category: '米面杂粮',
      spec: '25kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 50,
      cost_price: 132,
      sale_price: 165,
      wholesale_price: 156,
      min_stock: 8,
      location_id: locA.id,
      inQty: 24,
    },
    {
      name: '东北优质绿豆',
      category: '米面杂粮',
      spec: '25kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 50,
      cost_price: 140,
      sale_price: 175,
      wholesale_price: 168,
      min_stock: 10,
      location_id: locA.id,
      inQty: 14,
    },
    {
      name: '山东红皮花生',
      category: '米面杂粮',
      spec: '25kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 50,
      cost_price: 168,
      sale_price: 205,
      wholesale_price: 196,
      min_stock: 8,
      location_id: locA.id,
      inQty: 22,
    },
    {
      name: '黑龙江秋木耳',
      category: '南北干货',
      spec: '5kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 10,
      cost_price: 245,
      sale_price: 310,
      wholesale_price: 295,
      min_stock: 6,
      location_id: locB.id,
      inQty: 18,
    },
    {
      name: '古田白木耳',
      category: '南北干货',
      spec: '5kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 10,
      cost_price: 148,
      sale_price: 190,
      wholesale_price: 180,
      min_stock: 8,
      location_id: locB.id,
      inQty: 15,
    },
    {
      name: '江西赣南香菇',
      category: '南北干货',
      spec: '10kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 20,
      cost_price: 310,
      sale_price: 385,
      wholesale_price: 368,
      min_stock: 5,
      location_id: locB.id,
      inQty: 12,
    },
    {
      name: '建莲白莲子',
      category: '南北干货',
      spec: '10kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 20,
      cost_price: 290,
      sale_price: 360,
      wholesale_price: 345,
      min_stock: 5,
      location_id: locB.id,
      inQty: 6,
    },
    {
      name: '宁夏特级枸杞',
      category: '红枣干果',
      spec: '500g*20包/箱',
      unit: '箱',
      sub_unit: '包',
      unit_ratio: 20,
      cost_price: 360,
      sale_price: 450,
      wholesale_price: 430,
      min_stock: 6,
      location_id: locC.id,
      inQty: 20,
    },
    {
      name: '新疆若羌灰枣',
      category: '红枣干果',
      spec: '10kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 20,
      cost_price: 112,
      sale_price: 148,
      wholesale_price: 138,
      min_stock: 10,
      location_id: locC.id,
      inQty: 30,
    },
    {
      name: '福建特级桂圆干',
      category: '红枣干果',
      spec: '10kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 20,
      cost_price: 165,
      sale_price: 215,
      wholesale_price: 200,
      min_stock: 8,
      location_id: locC.id,
      inQty: 9,
    },
    {
      name: '云南核桃仁',
      category: '红枣干果',
      spec: '5kg/箱',
      unit: '箱',
      sub_unit: '斤',
      unit_ratio: 10,
      cost_price: 190,
      sale_price: 245,
      wholesale_price: 232,
      min_stock: 5,
      location_id: locC.id,
      inQty: 14,
    },
    {
      name: '四川汉源大红袍花椒',
      category: '香辛调料',
      spec: '5kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 10,
      cost_price: 320,
      sale_price: 398,
      wholesale_price: 380,
      min_stock: 4,
      location_id: locD.id,
      inQty: 10,
    },
    {
      name: '广西玉林大红八角',
      category: '香辛调料',
      spec: '10kg/袋',
      unit: '袋',
      sub_unit: '斤',
      unit_ratio: 20,
      cost_price: 270,
      sale_price: 340,
      wholesale_price: 325,
      min_stock: 5,
      location_id: locD.id,
      inQty: 8,
    },
  ];

  const createdItems = itemSpecs.map((spec) =>
    stockService.createItem({
      name: spec.name,
      category: spec.category,
      spec: spec.spec,
      unit: spec.unit,
      sub_unit: spec.sub_unit,
      unit_ratio: spec.unit_ratio,
      cost_price: spec.cost_price,
      sale_price: spec.sale_price,
      wholesale_price: spec.wholesale_price,
      min_stock: spec.min_stock,
      location_id: spec.location_id,
    })
  );

  // 4. 录入采购入库单（含一笔已结清，一笔部分付款挂账）
  stockService.createOrder({
    order_type: 'IN',
    partner_id: sup1.id,
    payment_mode: 'PAID',
    note: '东北杂粮头批到货',
    lines: createdItems.slice(0, 8).map((it, idx) => ({
      item_id: it.id,
      qty: itemSpecs[idx].inQty,
      unit_price: itemSpecs[idx].cost_price,
      batch_no: '2026-12A',
    })),
  });

  stockService.createOrder({
    order_type: 'IN',
    partner_id: sup2.id,
    payment_mode: 'PARTIAL',
    paid_amount: 10000,
    note: '西北干果与调料补货，余款月底付',
    lines: createdItems.slice(8).map((it, idx) => ({
      item_id: it.id,
      qty: itemSpecs[8 + idx].inQty,
      unit_price: itemSpecs[8 + idx].cost_price,
      batch_no: '2026-12B',
    })),
  });

  // 5. 录入销售出库单（已结清 + 部分回款 + 全额挂账，并制造部分商品低库存预警）
  stockService.createOrder({
    order_type: 'OUT',
    partner_id: cust1.id,
    payment_mode: 'PAID',
    note: '自提现结',
    lines: [
      { item_id: createdItems[0].id, qty: 8, unit_price: 145 },
      { item_id: createdItems[1].id, qty: 10, unit_price: 190 },
      { item_id: createdItems[10].id, qty: 6, unit_price: 148 },
    ],
  });

  const partialOut = stockService.createOrder({
    order_type: 'OUT',
    partner_id: cust2.id,
    payment_mode: 'PARTIAL',
    paid_amount: 2000,
    note: '先付定金 2000，余款送货后结',
    lines: [
      { item_id: createdItems[3].id, qty: 8, unit_price: 168 }, // 绿豆剩 6 <= 10 (低库存)
      { item_id: createdItems[5].id, qty: 5, unit_price: 295 },
      { item_id: createdItems[9].id, qty: 6, unit_price: 430 },
    ],
  });
  stockService.recordPayment(partialOut.id, 1500, '微信二次回款');

  stockService.createOrder({
    order_type: 'OUT',
    partner_id: cust3.id,
    payment_mode: 'UNPAID',
    note: '超市月结挂账单',
    lines: [
      { item_id: createdItems[8].id, qty: 4, unit_price: 360 }, // 莲子剩 2 <= 5 (低库存)
      { item_id: createdItems[11].id, qty: 5, unit_price: 215 }, // 桂圆剩 4 <= 8 (低库存)
      { item_id: createdItems[13].id, qty: 7, unit_price: 398 }, // 花椒剩 3 <= 4 (低库存)
      { item_id: createdItems[14].id, qty: 8, unit_price: 340 }, // 八角剩 0 (缺货)
    ],
  });

  console.log('[Seed] 演示数据写入完成：4 个库区、5 个往来单位、15 个商品、5 笔出入库单据。');
  dbManager.close();
}

main();
