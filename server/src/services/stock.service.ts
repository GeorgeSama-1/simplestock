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

export function getItemPricingMeta(
  item: Pick<Item, 'unit' | 'sub_unit' | 'unit_ratio' | 'price_by_sub_unit'>
): { priceUnit: string; priceRatio: number; isBySubUnit: boolean } {
  const cleanSub = (item.sub_unit ?? '').trim();
  const isBySubUnit = item.price_by_sub_unit === 1 && cleanSub.length > 0 && item.unit_ratio > 0;
  return {
    priceUnit: isBySubUnit ? cleanSub : item.unit,
    priceRatio: isBySubUnit ? item.unit_ratio : 1,
    isBySubUnit,
  };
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
      const priceBySubUnit = input.price_by_sub_unit === 1 && cleanSubUnit.length > 0 ? 1 : 0;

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
        const pricing = getItemPricingMeta(created);
        const orderNo = this.repos.orders.getNextOrderNo('ADJUST');
        const lineAmount = round2(initialQty * pricing.priceRatio * created.cost_price);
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
          price_unit: pricing.priceUnit,
          price_ratio: pricing.priceRatio,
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
    const nextSubUnit =
      input.sub_unit !== undefined ? input.sub_unit.trim() : existing.sub_unit;
    const requestedBySub =
      input.price_by_sub_unit !== undefined ? input.price_by_sub_unit : existing.price_by_sub_unit;
    const nextPriceBySub = requestedBySub === 1 && nextSubUnit.length > 0 ? 1 : 0;

    return this.repos.items.update(id, {
      ...input,
      name: nextName,
      sku_code: input.sku_code !== undefined ? input.sku_code.trim() : undefined,
      sub_unit: input.sub_unit !== undefined ? nextSubUnit : undefined,
      price_by_sub_unit: nextPriceBySub,
      pinyin_full: py.pinyin_full,
      pinyin_initials: py.pinyin_initials,
      cost_price:
        input.cost_price !== undefined ? round2(Math.max(0, input.cost_price)) : undefined,
      sale_price:
        input.sale_price !== undefined ? round2(Math.max(0, input.sale_price)) : undefined,
      wholesale_price:
        input.wholesale_price !== undefined
          ? round2(Math.max(0, input.wholesale_price))
          : undefined,
      min_stock: input.min_stock !== undefined ? round4(Math.max(0, input.min_stock)) : undefined,
      unit_ratio:
        input.unit_ratio !== undefined ? Math.max(0.0001, input.unit_ratio) : undefined,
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

        const pricing = getItemPricingMeta(item);

        if (input.order_type === 'IN') {
          const qty = round4(line.qty ?? 0);
          if (qty <= 0) {
            throw new AppError(400, 'INVALID_QTY', `商品「${item.name}」入库数量必须大于 0`);
          }
          const unitPrice = round2(Math.max(0, line.unit_price ?? item.cost_price));
          const oldQty = item.current_qty;
          const oldCost = item.cost_price;
          const newQty = round4(oldQty + qty);

          // 移动加权成本计算规则（按计价单位核算时换算系数在分子分母中自动消去，精度完全一致）
          let newCost = oldCost;
          if (unitPrice > 0) {
            if (oldQty <= 0) {
              newCost = round2(unitPrice);
            } else {
              newCost = round2((oldQty * oldCost + qty * unitPrice) / (oldQty + qty));
            }
          }

          const lineAmount = round2(qty * pricing.priceRatio * unitPrice);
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
            price_unit: pricing.priceUnit,
            price_ratio: pricing.priceRatio,
            cost_snapshot: newCost,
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

          const unitPrice = round2(Math.max(0, line.unit_price ?? item.sale_price));
          const newQty = round4(Math.max(0, item.current_qty - qty));
          const costSnapshot = item.cost_price; // 历史毛利核算快照
          const lineAmount = round2(qty * pricing.priceRatio * unitPrice);
          computedTotal = round2(computedTotal + lineAmount);

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'OUT',
            qty_change: -qty,
            balance_after: newQty,
            unit_price: unitPrice,
            price_unit: pricing.priceUnit,
            price_ratio: pricing.priceRatio,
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
          const nextCost = hasCostOverride
            ? round2(Math.max(0, line.unit_price!))
            : item.cost_price;
          const unitPrice = nextCost;
          const lineAmount = round2(Math.abs(qtyChange) * pricing.priceRatio * unitPrice);
          computedTotal = round2(computedTotal + lineAmount);

          this.repos.movements.create({
            order_id: order.id,
            item_id: item.id,
            move_type: 'ADJUST',
            qty_change: qtyChange,
            balance_after: newQty,
            unit_price: unitPrice,
            price_unit: pricing.priceUnit,
            price_ratio: pricing.priceRatio,
            cost_snapshot: nextCost,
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
            hasCostOverride ? nextCost : undefined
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
            price_unit: pricing.priceUnit,
            price_ratio: pricing.priceRatio,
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
    return {
      ...order,
      movements,
      payments,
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
}
