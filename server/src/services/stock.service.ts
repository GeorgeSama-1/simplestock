import type { DatabaseManager } from '../db/database.ts';
import type { Repositories } from '../repositories/index.ts';
import type {
  Item,
  OrderType,
  Partner,
  PartnerType,
  PaymentStatus,
  StockOrderDetail,
} from '../repositories/types.ts';
import { buildPinyinIndex } from './pinyin.ts';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function getItemUnitPricing(
  item: Pick<Item, 'unit' | 'sub_unit' | 'unit_ratio'>,
  bySubFlag: number
): { priceUnit: string; priceRatio: number; isBySubUnit: boolean } {
  const cleanSub = (item.sub_unit ?? '').trim();
  const isBySubUnit = bySubFlag === 1 && cleanSub.length > 0 && item.unit_ratio > 0;
  return {
    priceUnit: isBySubUnit ? cleanSub : item.unit,
    priceRatio: isBySubUnit ? item.unit_ratio : 1,
    isBySubUnit,
  };
}

export function getItemPricingMeta(
  item: Pick<Item, 'unit' | 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit'>
): { priceUnit: string; priceRatio: number; isBySubUnit: boolean } {
  return getItemUnitPricing(item, item.price_by_sub_unit);
}

export function getOrderLinePricing(
  item: Pick<Item, 'unit' | 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit' | 'cost_price_by_sub_unit'>,
  orderType: OrderType,
  overrideBySub?: number
): { priceUnit: string; priceRatio: number; isBySubUnit: boolean } {
  const defaultFlag =
    orderType === 'OUT' ? item.price_by_sub_unit : item.cost_price_by_sub_unit;
  const flag = overrideBySub === 0 || overrideBySub === 1 ? overrideBySub : defaultFlag;
  return getItemUnitPricing(item, flag);
}

export interface CreateItemServiceInput {
  sku_code?: string;
  name: string;
  category?: string;
  spec?: string;
  unit?: string;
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
}

export interface UpdateItemServiceInput {
  sku_code?: string;
  name?: string;
  category?: string;
  spec?: string;
  unit?: string;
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
  is_archived?: number;
}

export interface CreateOrderLineInput {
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
}

export interface CreateOrderServiceInput {
  order_type: OrderType;
  partner_id?: number | null;
  partner_name?: string;
  paid_amount?: number;
  total_amount_override?: number;
  payment_mode?: 'PAID' | 'PARTIAL' | 'UNPAID';
  note?: string;
  created_at?: string;
  lines: CreateOrderLineInput[];
}

export class StockService {
  constructor(
    private readonly dbManager: DatabaseManager,
    private readonly repos: Repositories
  ) {}

  createPartner(input: {
    name: string;
    type: PartnerType;
    phone?: string;
    note?: string;
  }): Partner {
    const py = buildPinyinIndex(input.name);
    return this.repos.partners.create({
      name: input.name.trim(),
      type: input.type,
      phone: input.phone ?? '',
      pinyin_full: py.pinyin_full,
      pinyin_initials: py.pinyin_initials,
      note: input.note ?? '',
    });
  }

  updatePartner(
    id: number,
    input: {
      name?: string;
      type?: PartnerType;
      phone?: string;
      note?: string;
    }
  ): Partner {
    const existing = this.repos.partners.findById(id);
    if (!existing) {
      throw new AppError(404, 'PARTNER_NOT_FOUND', '往来单位不存在');
    }
    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const py = buildPinyinIndex(nextName);
    return this.repos.partners.update(id, {
      ...input,
      name: nextName,
      pinyin_full: py.pinyin_full,
      pinyin_initials: py.pinyin_initials,
    })!;
  }

  createItem(input: CreateItemServiceInput): Item {
    return this.dbManager.runInTransaction(() => {
      const name = input.name.trim();
      if (!name) {
        throw new AppError(400, 'INVALID_NAME', '商品名称不能为空');
      }

      let skuCode = (input.sku_code ?? '').trim();
      if (!skuCode) {
        skuCode = this.repos.items.getNextSkuCode();
      } else {
        const dup = this.repos.items.findBySkuCode(skuCode);
        if (dup) {
          throw new AppError(409, 'DUPLICATE_SKU', `商品编码「${skuCode}」已存在`);
        }
      }

      let locationId = input.location_id ?? null;
      if (locationId !== null) {
        const loc = this.repos.locations.findById(locationId);
        if (!loc) {
          throw new AppError(400, 'LOCATION_NOT_FOUND', '所选库区不存在');
        }
      } else {
        const allLocs = this.repos.locations.findAll();
        if (allLocs.length > 0) {
          locationId = allLocs[0].id;
        }
      }

      const cleanSubUnit = (input.sub_unit ?? '').trim();
      const safeRatio = input.unit_ratio && input.unit_ratio > 0 ? input.unit_ratio : 1;
      const hasSubUnit = cleanSubUnit.length > 0;
      const priceBySubUnit = input.price_by_sub_unit === 1 && hasSubUnit ? 1 : 0;
      const costPriceBySubUnit =
        (input.cost_price_by_sub_unit !== undefined
          ? input.cost_price_by_sub_unit
          : priceBySubUnit) === 1 && hasSubUnit
          ? 1
          : 0;
      const wholesalePriceBySubUnit =
        (input.wholesale_price_by_sub_unit !== undefined
          ? input.wholesale_price_by_sub_unit
          : priceBySubUnit) === 1 && hasSubUnit
          ? 1
          : 0;

      const py = buildPinyinIndex(name);
      const created = this.repos.items.create({
        sku_code: skuCode,
        name,
        pinyin_full: py.pinyin_full,
        pinyin_initials: py.pinyin_initials,
        category: (input.category ?? '').trim(),
        spec: (input.spec ?? '').trim(),
        unit: (input.unit ?? '箱').trim() || '箱',
        sub_unit: cleanSubUnit,
        unit_ratio: safeRatio,
        price_by_sub_unit: priceBySubUnit,
        cost_price_by_sub_unit: costPriceBySubUnit,
        wholesale_price_by_sub_unit: wholesalePriceBySubUnit,
        cost_price: round2(Math.max(0, input.cost_price ?? 0)),
        sale_price: round2(Math.max(0, input.sale_price ?? 0)),
        wholesale_price: round2(Math.max(0, input.wholesale_price ?? 0)),
        min_stock: round4(Math.max(0, input.min_stock ?? 0)),
        location_id: locationId,
        note: (input.note ?? '').trim(),
      });

      const initialQty = round4(input.initial_qty ?? 0);
      if (initialQty > 0) {
        // 期初库存必须走盘点调整单据与流水事务，严禁直接覆盖或混入采购入库单
        const costPricing = getItemUnitPricing(created, created.cost_price_by_sub_unit);
        const orderNo = this.repos.orders.getNextOrderNo('ADJUST');
        const lineAmount = round2(initialQty * costPricing.priceRatio * created.cost_price);
        const order = this.repos.orders.create({
          order_no: orderNo,
          order_type: 'ADJUST',
          partner_id: null,
          partner_name: '期初盘点',
          total_amount: lineAmount,
          paid_amount: 0,
          payment_status: 'NONE',
          note: `期初盘点上账：${created.name}`,
        });
        this.repos.movements.create({
          order_id: order.id,
          item_id: created.id,
          move_type: 'ADJUST',
          qty_change: initialQty,
          balance_after: initialQty,
          unit_price: created.cost_price,
          price_unit: costPricing.priceUnit,
          price_ratio: costPricing.priceRatio,
          cost_snapshot: created.cost_price,
          line_amount: lineAmount,
          location_id: created.location_id,
          batch_no: '期初',
          partner_name: '期初盘点',
          note: '商品建档期初盘点',
        });
        this.repos.items.updateStockSnapshot(created.id, initialQty);
        return this.repos.items.findById(created.id)!;
      }

      return created;
    });
  }

  updateItem(id: number, input: UpdateItemServiceInput): Item {
    const existing = this.repos.items.findById(id);
    if (!existing) {
      throw new AppError(404, 'ITEM_NOT_FOUND', '商品不存在');
    }

    if (input.sku_code !== undefined) {
      const nextSku = input.sku_code.trim();
      if (!nextSku) {
        throw new AppError(400, 'INVALID_SKU', '商品编码不能为空');
      }
      if (nextSku !== existing.sku_code) {
        const dup = this.repos.items.findBySkuCode(nextSku);
        if (dup) {
          throw new AppError(409, 'DUPLICATE_SKU', `商品编码「${nextSku}」已存在`);
        }
      }
    }

    if (input.location_id !== undefined && input.location_id !== null) {
      const loc = this.repos.locations.findById(input.location_id);
      if (!loc) {
        throw new AppError(400, 'LOCATION_NOT_FOUND', '所选库区不存在');
      }
    }

    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const py = buildPinyinIndex(nextName);
    const nextUnit =
      input.unit !== undefined ? input.unit.trim() || existing.unit : existing.unit;
    const nextSubUnit =
      input.sub_unit !== undefined ? input.sub_unit.trim() : existing.sub_unit;
    const nextUnitRatio =
      input.unit_ratio !== undefined ? Math.max(0.0001, input.unit_ratio) : existing.unit_ratio;
    const hasSubUnit = nextSubUnit.length > 0;
    const requestedSaleBySub =
      input.price_by_sub_unit !== undefined ? input.price_by_sub_unit : existing.price_by_sub_unit;
    const nextPriceBySub = requestedSaleBySub === 1 && hasSubUnit ? 1 : 0;
    const requestedCostBySub =
      input.cost_price_by_sub_unit !== undefined
        ? input.cost_price_by_sub_unit
        : existing.cost_price_by_sub_unit;
    const nextCostBySub = requestedCostBySub === 1 && hasSubUnit ? 1 : 0;
    const requestedWholesaleBySub =
      input.wholesale_price_by_sub_unit !== undefined
        ? input.wholesale_price_by_sub_unit
        : existing.wholesale_price_by_sub_unit;
    const nextWholesaleBySub = requestedWholesaleBySub === 1 && hasSubUnit ? 1 : 0;

    // 当调用方未显式传入某项价格（如防窥模式下省略成本字段，或局部更新关闭换算），
    // 若该价格计价单位在主单位与辅单位间发生切换，则自动按原/新换算比例折算，确保成本与货值不变
    const nextPricingBase = {
      unit: nextUnit,
      sub_unit: nextSubUnit,
      unit_ratio: nextUnitRatio,
    };
    const resolvePriceOnUnitSwitch = (
      explicitPrice: number | undefined,
      existingPrice: number,
      oldBySub: number,
      newBySub: number
    ): number | undefined => {
      if (explicitPrice !== undefined) {
        return round2(Math.max(0, explicitPrice));
      }
      const oldMeta = getItemUnitPricing(existing, oldBySub);
      const newMeta = getItemUnitPricing(nextPricingBase, newBySub);
      if (oldMeta.isBySubUnit !== newMeta.isBySubUnit && existingPrice > 0) {
        return round2(existingPrice * (oldMeta.priceRatio / newMeta.priceRatio));
      }
      return undefined;
    };

    const resolvedCostPrice = resolvePriceOnUnitSwitch(
      input.cost_price,
      existing.cost_price,
      existing.cost_price_by_sub_unit,
      nextCostBySub
    );
    const resolvedSalePrice = resolvePriceOnUnitSwitch(
      input.sale_price,
      existing.sale_price,
      existing.price_by_sub_unit,
      nextPriceBySub
    );
    const resolvedWholesalePrice = resolvePriceOnUnitSwitch(
      input.wholesale_price,
      existing.wholesale_price,
      existing.wholesale_price_by_sub_unit,
      nextWholesaleBySub
    );

    return this.repos.items.update(id, {
      ...input,
      name: nextName,
      unit: input.unit !== undefined ? nextUnit : undefined,
      sku_code: input.sku_code !== undefined ? input.sku_code.trim() : undefined,
      sub_unit: input.sub_unit !== undefined ? nextSubUnit : undefined,
      price_by_sub_unit: nextPriceBySub,
      cost_price_by_sub_unit: nextCostBySub,
      wholesale_price_by_sub_unit: nextWholesaleBySub,
      pinyin_full: py.pinyin_full,
      pinyin_initials: py.pinyin_initials,
      cost_price: resolvedCostPrice,
      sale_price: resolvedSalePrice,
      wholesale_price: resolvedWholesalePrice,
      min_stock: input.min_stock !== undefined ? round4(Math.max(0, input.min_stock)) : undefined,
      unit_ratio: input.unit_ratio !== undefined ? nextUnitRatio : undefined,
    })!;
  }

  /**
   * 核心事务：开单出入库 / 盘点 / 移库
   * 原子完成：单据头写入 -> 流水追加 -> 库存及移动加权成本更新 -> 初始收付款记录
   */
  createOrder(input: CreateOrderServiceInput): StockOrderDetail {
    if (!input.lines || input.lines.length === 0) {
      throw new AppError(400, 'EMPTY_LINES', '单据明细不能为空');
    }

    return this.dbManager.runInTransaction(() => {
      let partnerId: number | null = input.partner_id ?? null;
      let partnerName = (input.partner_name ?? '').trim();

      if (partnerId !== null) {
        const partner = this.repos.partners.findById(partnerId);
        if (!partner) {
          throw new AppError(400, 'PARTNER_NOT_FOUND', '所选往来单位不存在');
        }
        if (!partnerName) {
          partnerName = partner.name;
        }
      }

      const orderNo = this.repos.orders.getNextOrderNo(input.order_type, input.created_at);

      // 先插入占位单据头以获取 order_id（同一事务内后续更新真实总额与结算状态）
      const order = this.repos.orders.create({
        order_no: orderNo,
        order_type: input.order_type,
        partner_id: partnerId,
        partner_name: partnerName,
        total_amount: 0,
        paid_amount: 0,
        payment_status: 'NONE',
        note: (input.note ?? '').trim(),
        created_at: input.created_at,
      });

      let computedTotal = 0;

      for (const line of input.lines) {
        const item = this.repos.items.findById(line.item_id);
        if (!item || item.is_archived === 1) {
          throw new AppError(404, 'ITEM_NOT_FOUND', `商品 ID ${line.item_id} 不存在或已停用`);
        }

        const linePricing = getOrderLinePricing(item, input.order_type, line.price_by_sub_unit);
        const costPricing = getItemUnitPricing(item, item.cost_price_by_sub_unit);

        if (input.order_type === 'IN') {
          const qty = round4(line.qty ?? 0);
          if (qty <= 0) {
            throw new AppError(400, 'INVALID_QTY', `商品「${item.name}」入库数量必须大于 0`);
          }
          const defaultInPrice = round2(
            item.cost_price * (costPricing.priceRatio / linePricing.priceRatio)
          );
          const unitPrice = round2(Math.max(0, line.unit_price ?? defaultInPrice));
          const oldQty = item.current_qty;
          const oldCost = item.cost_price;
          const newQty = round4(oldQty + qty);

          // 移动加权成本统一折算至商品进价单位后加权平均，跨单位进货（如平时按箱、本次按斤）依然完全精确
          const unitPriceInCostUnit = unitPrice * (linePricing.priceRatio / costPricing.priceRatio);
          let newCost = oldCost;
          if (unitPrice > 0) {
            if (oldQty <= 0) {
              newCost = round2(unitPriceInCostUnit);
            } else {
              newCost = round2((oldQty * oldCost + qty * unitPriceInCostUnit) / (oldQty + qty));
            }
          }

          const lineAmount = round2(qty * linePricing.priceRatio * unitPrice);
          const costSnapshotInLineUnit = round4(
            newCost * (costPricing.priceRatio / linePricing.priceRatio)
          );
          computedTotal = round2(computedTotal + lineAmount);

          const movementLocationId =
            line.location_id !== undefined ? line.location_id : item.location_id;

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'IN',
            qty_change: qty,
            balance_after: newQty,
            unit_price: unitPrice,
            price_unit: linePricing.priceUnit,
            price_ratio: linePricing.priceRatio,
            cost_snapshot: costSnapshotInLineUnit,
            line_amount: lineAmount,
            location_id: movementLocationId,
            batch_no: (line.batch_no ?? '').trim(),
            partner_name: partnerName,
            note: (line.note ?? '').trim(),
            created_at: input.created_at,
          });

          this.repos.items.updateStockSnapshot(item.id, newQty, newCost);
        } else if (input.order_type === 'OUT') {
          const qty = round4(line.qty ?? 0);
          if (qty <= 0) {
            throw new AppError(400, 'INVALID_QTY', `商品「${item.name}」出库数量必须大于 0`);
          }
          if (qty > item.current_qty + 1e-9) {
            throw new AppError(
              400,
              'INSUFFICIENT_STOCK',
              `商品「${item.name}」库存不足：当前可用 ${item.current_qty} ${item.unit}，请求出库 ${qty} ${item.unit}`,
              {
                item_id: item.id,
                item_name: item.name,
                available_qty: item.current_qty,
                requested_qty: qty,
              }
            );
          }

          const salePricing = getItemUnitPricing(item, item.price_by_sub_unit);
          const defaultOutPrice = round2(
            item.sale_price * (salePricing.priceRatio / linePricing.priceRatio)
          );
          const unitPrice = round2(Math.max(0, line.unit_price ?? defaultOutPrice));
          const newQty = round4(Math.max(0, item.current_qty - qty));
          // 将当前加权成本折算至本次出库单的计价单位，确保毛利核算 (unit_price - cost_snapshot) * qty * price_ratio 绝对精确
          const costSnapshot = round4(
            item.cost_price * (costPricing.priceRatio / linePricing.priceRatio)
          );
          const lineAmount = round2(qty * linePricing.priceRatio * unitPrice);
          computedTotal = round2(computedTotal + lineAmount);

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'OUT',
            qty_change: -qty,
            balance_after: newQty,
            unit_price: unitPrice,
            price_unit: linePricing.priceUnit,
            price_ratio: linePricing.priceRatio,
            cost_snapshot: costSnapshot,
            line_amount: lineAmount,
            location_id: line.location_id !== undefined ? line.location_id : item.location_id,
            batch_no: (line.batch_no ?? '').trim(),
            partner_name: partnerName,
            note: (line.note ?? '').trim(),
            created_at: input.created_at,
          });

          this.repos.items.updateStockSnapshot(item.id, newQty);
        } else if (input.order_type === 'ADJUST') {
          let qtyChange: number;
          if (line.actual_qty !== undefined) {
            if (line.actual_qty < 0) {
              throw new AppError(400, 'NEGATIVE_STOCK', `商品「${item.name}」实际盘点数不能为负`);
            }
            qtyChange = round4(line.actual_qty - item.current_qty);
          } else if (line.qty_change !== undefined) {
            qtyChange = round4(line.qty_change);
          } else {
            throw new AppError(400, 'INVALID_ADJUST', `商品「${item.name}」缺少盘点数量`);
          }

          const newQty = round4(item.current_qty + qtyChange);
          if (newQty < 0) {
            throw new AppError(
              400,
              'NEGATIVE_STOCK',
              `商品「${item.name}」盘点后库存不能为负（当前 ${item.current_qty}，调整 ${qtyChange}）`
            );
          }

          const hasCostOverride = line.unit_price !== undefined;
          const nextCostInItemUnit = hasCostOverride
            ? round2(
                Math.max(0, line.unit_price!) * (linePricing.priceRatio / costPricing.priceRatio)
              )
            : item.cost_price;
          const unitPrice = hasCostOverride
            ? round2(Math.max(0, line.unit_price!))
            : round4(item.cost_price * (costPricing.priceRatio / linePricing.priceRatio));
          const lineAmount = round2(Math.abs(qtyChange) * linePricing.priceRatio * unitPrice);
          computedTotal = round2(computedTotal + lineAmount);

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'ADJUST',
            qty_change: qtyChange,
            balance_after: newQty,
            unit_price: unitPrice,
            price_unit: linePricing.priceUnit,
            price_ratio: linePricing.priceRatio,
            cost_snapshot: unitPrice,
            line_amount: lineAmount,
            location_id: item.location_id,
            batch_no: (line.batch_no ?? '').trim(),
            partner_name: partnerName || '期初/库存盘点',
            note:
              (line.note ?? '').trim() ||
              `盘点调整：${item.current_qty} -> ${newQty} ${item.unit}`,
            created_at: input.created_at,
          });

          this.repos.items.updateStockSnapshot(
            item.id,
            newQty,
            hasCostOverride ? nextCostInItemUnit : undefined
          );
        } else if (input.order_type === 'TRANSFER') {
          const targetLocId = line.target_location_id ?? line.location_id;
          if (!targetLocId) {
            throw new AppError(400, 'MISSING_TARGET_LOCATION', `商品「${item.name}」请选择目标库区`);
          }
          const targetLoc = this.repos.locations.findById(targetLocId);
          if (!targetLoc) {
            throw new AppError(404, 'LOCATION_NOT_FOUND', '目标库区不存在');
          }
          const fromName = item.location_name || '未分配';

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'TRANSFER',
            qty_change: 0,
            balance_after: item.current_qty,
            unit_price: 0,
            price_unit: costPricing.priceUnit,
            price_ratio: costPricing.priceRatio,
            cost_snapshot: item.cost_price,
            line_amount: 0,
            location_id: targetLoc.id,
            batch_no: (line.batch_no ?? '').trim(),
            partner_name: partnerName || '库内移库',
            note: (line.note ?? '').trim() || `移库：${fromName} → ${targetLoc.name}`,
            created_at: input.created_at,
          });

          this.repos.items.updateStockSnapshot(item.id, item.current_qty, undefined, targetLoc.id);
        }
      }

      // 计算最终应收/应付总额与结算状态
      const finalTotal =
        input.order_type === 'IN' || input.order_type === 'OUT'
          ? input.total_amount_override !== undefined
            ? round2(Math.max(0, input.total_amount_override))
            : computedTotal
          : computedTotal;

      let paidAmount = 0;
      let paymentStatus: PaymentStatus = 'NONE';

      if (input.order_type === 'IN' || input.order_type === 'OUT') {
        if (input.payment_mode === 'PAID') {
          paidAmount = finalTotal;
        } else if (input.payment_mode === 'UNPAID') {
          paidAmount = 0;
        } else if (input.paid_amount !== undefined) {
          paidAmount = round2(Math.max(0, input.paid_amount));
        } else {
          paidAmount = finalTotal;
        }

        if (paidAmount > finalTotal + 0.001) {
          throw new AppError(400, 'OVERPAYMENT', '实收/实付金额不能大于整单应收/应付总额');
        }
        paidAmount = Math.min(finalTotal, paidAmount);

        if (finalTotal === 0 || paidAmount >= finalTotal) {
          paymentStatus = 'PAID';
        } else if (paidAmount > 0) {
          paymentStatus = 'PARTIAL';
        } else {
          paymentStatus = 'UNPAID';
        }
      }

      const db = this.dbManager.getConnection();
      db.prepare(
        'UPDATE stock_orders SET total_amount = ?, paid_amount = ?, payment_status = ? WHERE id = ?'
      ).run(finalTotal, paidAmount, paymentStatus, order.id);

      if ((input.order_type === 'IN' || input.order_type === 'OUT') && paidAmount > 0) {
        this.repos.payments.create(
          order.id,
          paidAmount,
          input.order_type === 'OUT' ? '开单实收' : '开单实付'
        );
      }

      return this.getOrderDetail(order.id)!;
    });
  }

  getOrderDetail(orderId: number): StockOrderDetail | null {
    const order = this.repos.orders.findById(orderId);
    if (!order) return null;
    const movements = this.repos.movements.findByOrderId(orderId);
    const payments = this.repos.payments.findByOrderId(orderId);
    const returnedQtyByItem =
      order.order_type === 'OUT' || order.order_type === 'IN'
        ? this.repos.orders.getReturnedQtyByItem(orderId)
        : {};
    return {
      ...order,
      movements,
      payments,
      returned_qty_by_item: returnedQtyByItem,
    };
  }

  /**
   * 往来收付款核销（支持分批回款/付款，UNPAID -> PARTIAL -> PAID）
   */
  recordPayment(orderId: number, amount: number, note = ''): StockOrderDetail {
    const cleanAmount = round2(amount);
    if (cleanAmount <= 0) {
      throw new AppError(400, 'INVALID_AMOUNT', '核销金额必须大于 0');
    }

    return this.dbManager.runInTransaction(() => {
      const order = this.repos.orders.findById(orderId);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', '单据不存在');
      }
      if (order.is_voided === 1) {
        throw new AppError(400, 'ORDER_VOIDED', '已作废单据不能进行收付款核销');
      }
      if (order.order_type !== 'IN' && order.order_type !== 'OUT') {
        throw new AppError(400, 'NON_SETTLEABLE_ORDER', '盘点与移库单无需收付款核销');
      }
      if (order.payment_status === 'PAID') {
        throw new AppError(400, 'ALREADY_PAID', '该单据已全额结清');
      }

      const remaining = round2(order.total_amount - order.paid_amount);
      if (cleanAmount > remaining + 0.001) {
        throw new AppError(
          400,
          'EXCEEDS_REMAINING',
          `核销金额 ¥${cleanAmount.toFixed(2)} 超过剩余未结余额 ¥${remaining.toFixed(2)}`
        );
      }

      const nextPaid = Math.min(order.total_amount, round2(order.paid_amount + cleanAmount));
      const nextStatus: PaymentStatus = nextPaid >= order.total_amount ? 'PAID' : 'PARTIAL';

      this.repos.payments.create(
        orderId,
        cleanAmount,
        note.trim() || (order.order_type === 'OUT' ? '客户回款核销' : '供应商付款核销')
      );
      this.repos.orders.updatePayment(orderId, nextPaid, nextStatus);

      return this.getOrderDetail(orderId)!;
    });
  }

  /**
   * 单据作废 / 红冲（保留原单与红冲流水，严禁物理删单）
   */
  voidOrder(
    orderId: number,
    reason = ''
  ): { original: StockOrderDetail; reversal: StockOrderDetail } {
    return this.dbManager.runInTransaction(() => {
      const order = this.repos.orders.findById(orderId);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', '单据不存在');
      }
      if (order.is_voided === 1) {
        throw new AppError(400, 'ALREADY_VOIDED', '该单据已作废，请勿重复操作');
      }
      if (order.order_type !== 'IN' && order.order_type !== 'OUT') {
        throw new AppError(400, 'CANNOT_VOID_ORDER_TYPE', '仅销售出库单与采购入库单支持作废红冲');
      }
      if (this.repos.orders.hasLinkedReturns(orderId)) {
        throw new AppError(400, 'HAS_LINKED_RETURNS', '该单据已关联退货记录，不支持整单作废');
      }

      const origMovements = this.repos.movements.findByOrderId(orderId);
      if (origMovements.length === 0) {
        throw new AppError(400, 'EMPTY_ORDER', '原单据无明细记录，无法红冲');
      }

      // 若是采购入库单作废，先按商品汇总校验当前库存是否足够扣减
      if (order.order_type === 'IN') {
        const deductByItem = new Map<number, number>();
        for (const m of origMovements) {
          const qty = round4(Math.abs(m.qty_change));
          deductByItem.set(m.item_id, round4((deductByItem.get(m.item_id) || 0) + qty));
        }
        for (const [itemId, needQty] of deductByItem.entries()) {
          const item = this.repos.items.findById(itemId);
          if (!item) {
            throw new AppError(404, 'ITEM_NOT_FOUND', `商品 ID ${itemId} 不存在`);
          }
          if (needQty > item.current_qty + 1e-9) {
            throw new AppError(
              400,
              'INSUFFICIENT_STOCK_FOR_VOID',
              `商品「${item.name}」当前库存 ${item.current_qty} ${item.unit}，不足以冲销原入库数量 ${needQty} ${item.unit}`
            );
          }
        }
      }

      const cleanReason = reason.trim();
      const reversalNo = this.repos.orders.getNextOrderNo('ADJUST', undefined, 'VOID');
      const reversalNote = cleanReason
        ? `红冲作废原单 ${order.order_no}：${cleanReason}`
        : `红冲作废原单 ${order.order_no}`;

      const reversalOrder = this.repos.orders.create({
        order_no: reversalNo,
        order_type: 'ADJUST',
        order_tag: 'VOID_REVERSAL',
        ref_order_id: order.id,
        partner_id: order.partner_id,
        partner_name: order.partner_name,
        total_amount: order.total_amount,
        paid_amount: 0,
        payment_status: 'NONE',
        note: reversalNote,
      });

      for (const m of origMovements) {
        const item = this.repos.items.findById(m.item_id);
        if (!item) {
          throw new AppError(404, 'ITEM_NOT_FOUND', `商品 ID ${m.item_id} 不存在`);
        }
        const reverseDelta = round4(-m.qty_change);
        const nextQty = round4(Math.max(0, item.current_qty + reverseDelta));
        const priceRatio = m.price_ratio && m.price_ratio > 0 ? m.price_ratio : 1;

        this.repos.movements.create({
          order_id: reversalOrder.id,
          item_id: item.id,
          move_type: 'ADJUST',
          qty_change: reverseDelta,
          balance_after: nextQty,
          unit_price: m.unit_price,
          price_unit: m.price_unit || item.unit,
          price_ratio: priceRatio,
          cost_snapshot: m.cost_snapshot,
          line_amount: m.line_amount,
          location_id: m.location_id ?? item.location_id,
          batch_no: m.batch_no || '',
          partner_name: order.partner_name,
          note: reversalNote,
        });

        this.repos.items.updateStockSnapshot(item.id, nextQty);
      }

      this.repos.orders.markVoided(order.id, cleanReason || '单据作废红冲');

      return {
        original: this.getOrderDetail(order.id)!,
        reversal: this.getOrderDetail(reversalOrder.id)!,
      };
    });
  }

  /**
   * 关联原单办理部分或整单退货（销售退货 / 采购退货）
   */
  returnOrder(
    orderId: number,
    input: {
      lines: Array<{
        item_id: number;
        qty: number;
        unit_price?: number;
      }>;
      offset_unpaid?: boolean;
      note?: string;
    }
  ): { returnOrder: StockOrderDetail; originalOrder: StockOrderDetail } {
    if (!input.lines || input.lines.length === 0) {
      throw new AppError(400, 'EMPTY_RETURN_LINES', '请至少选择一行退货商品');
    }

    return this.dbManager.runInTransaction(() => {
      const origOrder = this.repos.orders.findById(orderId);
      if (!origOrder) {
        throw new AppError(404, 'ORDER_NOT_FOUND', '原单据不存在');
      }
      if (origOrder.is_voided === 1) {
        throw new AppError(400, 'ORDER_VOIDED', '已作废单据不能办理退货');
      }
      if (origOrder.order_type !== 'OUT' && origOrder.order_type !== 'IN') {
        throw new AppError(400, 'NON_RETURNABLE_ORDER', '仅销售出库单与采购入库单支持办理退货');
      }

      const origMovements = this.repos.movements.findByOrderId(orderId);
      const alreadyReturned = this.repos.orders.getReturnedQtyByItem(orderId);

      // 按商品聚合原单可退数量及参考单价/成本快照
      const origByItem = new Map<
        number,
        {
          totalQty: number;
          unitPrice: number;
          costSnapshot: number;
          priceUnit: string;
          priceRatio: number;
          locationId: number | null;
        }
      >();
      for (const m of origMovements) {
        const qty = round4(Math.abs(m.qty_change));
        const existing = origByItem.get(m.item_id);
        if (existing) {
          existing.totalQty = round4(existing.totalQty + qty);
        } else {
          origByItem.set(m.item_id, {
            totalQty: qty,
            unitPrice: m.unit_price,
            costSnapshot: m.cost_snapshot,
            priceUnit: m.price_unit || m.unit || '',
            priceRatio: m.price_ratio && m.price_ratio > 0 ? m.price_ratio : 1,
            locationId: m.location_id,
          });
        }
      }

      // 合并本次请求中重复的 item_id
      const mergedLines = new Map<number, { qty: number; unit_price?: number }>();
      for (const l of input.lines) {
        const q = round4(l.qty);
        if (q <= 0) {
          throw new AppError(400, 'INVALID_RETURN_QTY', '退货数量必须大于 0');
        }
        const prev = mergedLines.get(l.item_id);
        if (prev) {
          prev.qty = round4(prev.qty + q);
          if (l.unit_price !== undefined) prev.unit_price = l.unit_price;
        } else {
          mergedLines.set(l.item_id, { qty: q, unit_price: l.unit_price });
        }
      }

      const isSalesReturn = origOrder.order_type === 'OUT';
      const orderTag = isSalesReturn ? 'SALES_RETURN' : 'PURCHASE_RETURN';
      const returnNo = this.repos.orders.getNextOrderNo(
        'ADJUST',
        undefined,
        isSalesReturn ? 'RET-S' : 'RET-P'
      );
      const cleanNote = (input.note ?? '').trim();
      const fullNote = cleanNote
        ? `${isSalesReturn ? '销售退货' : '采购退货'}（原单 ${origOrder.order_no}）：${cleanNote}`
        : `${isSalesReturn ? '销售退货' : '采购退货'}（原单 ${origOrder.order_no}）`;

      const retOrder = this.repos.orders.create({
        order_no: returnNo,
        order_type: 'ADJUST',
        order_tag: orderTag,
        ref_order_id: origOrder.id,
        partner_id: origOrder.partner_id,
        partner_name: origOrder.partner_name,
        total_amount: 0,
        paid_amount: 0,
        payment_status: 'NONE',
        note: fullNote,
      });

      let returnTotal = 0;

      for (const [itemId, reqLine] of mergedLines.entries()) {
        const origMeta = origByItem.get(itemId);
        if (!origMeta) {
          throw new AppError(400, 'ITEM_NOT_IN_ORDER', `商品 ID ${itemId} 不在原单明细中`);
        }
        const item = this.repos.items.findById(itemId);
        if (!item) {
          throw new AppError(404, 'ITEM_NOT_FOUND', `商品 ID ${itemId} 不存在`);
        }

        const returnedSoFar = round4(alreadyReturned[itemId] || 0);
        const maxReturnable = round4(origMeta.totalQty - returnedSoFar);
        if (reqLine.qty > maxReturnable + 1e-9) {
          throw new AppError(
            400,
            'EXCEEDS_RETURNABLE_QTY',
            `商品「${item.name}」最多可退 ${maxReturnable} ${item.unit}（原单 ${origMeta.totalQty}，已退 ${returnedSoFar}）`
          );
        }

        if (!isSalesReturn && reqLine.qty > item.current_qty + 1e-9) {
          throw new AppError(
            400,
            'INSUFFICIENT_STOCK',
            `商品「${item.name}」当前库存 ${item.current_qty} ${item.unit}，不足以退回供应商 ${reqLine.qty} ${item.unit}`
          );
        }

        const unitPrice = round2(Math.max(0, reqLine.unit_price ?? origMeta.unitPrice));
        const lineAmount = round2(reqLine.qty * origMeta.priceRatio * unitPrice);
        returnTotal = round2(returnTotal + lineAmount);

        const qtyChange = isSalesReturn ? reqLine.qty : -reqLine.qty;
        const nextQty = round4(Math.max(0, item.current_qty + qtyChange));

        this.repos.movements.create({
          order_id: retOrder.id,
          item_id: item.id,
          move_type: 'ADJUST',
          qty_change: qtyChange,
          balance_after: nextQty,
          unit_price: unitPrice,
          price_unit: origMeta.priceUnit || item.unit,
          price_ratio: origMeta.priceRatio,
          cost_snapshot: origMeta.costSnapshot,
          line_amount: lineAmount,
          location_id: origMeta.locationId ?? item.location_id,
          batch_no: '',
          partner_name: origOrder.partner_name,
          note: fullNote,
        });

        this.repos.items.updateStockSnapshot(item.id, nextQty);
      }

      const db = this.dbManager.getConnection();
      db.prepare('UPDATE stock_orders SET total_amount = ? WHERE id = ?').run(
        returnTotal,
        retOrder.id
      );

      // 若开启「优先冲抵原单未结欠款」，自动在原单记一笔退货冲抵核销
      const shouldOffset = input.offset_unpaid !== false;
      if (shouldOffset && returnTotal > 0) {
        const remaining = round2(origOrder.total_amount - origOrder.paid_amount);
        if (remaining > 0) {
          const offsetAmount = round2(Math.min(returnTotal, remaining));
          const nextPaid = Math.min(origOrder.total_amount, round2(origOrder.paid_amount + offsetAmount));
          const nextStatus: PaymentStatus = nextPaid >= origOrder.total_amount ? 'PAID' : 'PARTIAL';
          this.repos.payments.create(
            origOrder.id,
            offsetAmount,
            `退货冲抵（${returnNo}）`
          );
          this.repos.orders.updatePayment(origOrder.id, nextPaid, nextStatus);
        }
      }

      return {
        returnOrder: this.getOrderDetail(retOrder.id)!,
        originalOrder: this.getOrderDetail(origOrder.id)!,
      };
    });
  }

  /**
   * 按客户 / 供应商一键批量核销（FIFO 按最早未结单据依次冲抵）
   */
  batchSettlePartner(
    partnerId: number,
    direction: 'RECEIVABLE' | 'PAYABLE',
    amount: number,
    note = ''
  ): {
    partner_id: number;
    direction: 'RECEIVABLE' | 'PAYABLE';
    settled_amount: number;
    settled_orders: Array<{
      order_id: number;
      order_no: string;
      applied_amount: number;
      next_status: PaymentStatus;
    }>;
  } {
    const cleanAmount = round2(amount);
    if (cleanAmount <= 0) {
      throw new AppError(400, 'INVALID_AMOUNT', '批量核销金额必须大于 0');
    }

    return this.dbManager.runInTransaction(() => {
      const partner = this.repos.partners.findById(partnerId);
      if (!partner) {
        throw new AppError(404, 'PARTNER_NOT_FOUND', '往来单位不存在');
      }

      const orderType = direction === 'RECEIVABLE' ? 'OUT' : 'IN';
      const unpaidOrders = this.repos.orders.findUnpaidByPartner(partnerId, orderType);
      if (unpaidOrders.length === 0) {
        throw new AppError(
          400,
          'NO_UNPAID_ORDERS',
          direction === 'RECEIVABLE' ? '该客户当前没有待收欠款单据' : '该供应商当前没有待付欠款单据'
        );
      }

      const totalUnpaid = round2(
        unpaidOrders.reduce((sum, o) => sum + Math.max(0, o.total_amount - o.paid_amount), 0)
      );
      if (cleanAmount > totalUnpaid + 0.001) {
        throw new AppError(
          400,
          'EXCEEDS_TOTAL_UNPAID',
          `核销金额 ¥${cleanAmount.toFixed(2)} 超过当前未结总额 ¥${totalUnpaid.toFixed(2)}`
        );
      }

      let left = cleanAmount;
      const settledOrders: Array<{
        order_id: number;
        order_no: string;
        applied_amount: number;
        next_status: PaymentStatus;
      }> = [];

      const payNote =
        note.trim() ||
        (direction === 'RECEIVABLE' ? '批量回款核销（按时间先后）' : '批量付款核销（按时间先后）');

      for (const order of unpaidOrders) {
        if (left <= 0.001) break;
        const remaining = round2(order.total_amount - order.paid_amount);
        if (remaining <= 0) continue;

        const applied = round2(Math.min(left, remaining));
        const nextPaid = Math.min(order.total_amount, round2(order.paid_amount + applied));
        const nextStatus: PaymentStatus = nextPaid >= order.total_amount ? 'PAID' : 'PARTIAL';

        this.repos.payments.create(order.id, applied, payNote);
        this.repos.orders.updatePayment(order.id, nextPaid, nextStatus);

        settledOrders.push({
          order_id: order.id,
          order_no: order.order_no,
          applied_amount: applied,
          next_status: nextStatus,
        });
        left = round2(left - applied);
      }

      return {
        partner_id: partnerId,
        direction,
        settled_amount: round2(cleanAmount - Math.max(0, left)),
        settled_orders: settledOrders,
      };
    });
  }
}
