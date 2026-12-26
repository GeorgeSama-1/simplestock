import * as XLSX from 'xlsx';
import type { Repositories } from '../repositories/index.ts';
import type { Item, StockMovement, StockOrder } from '../repositories/types.ts';
import type { StockService } from './stock.service.ts';

export interface ImportItemRow {
  sku_code?: string;
  name: string;
  category?: string;
  spec?: string;
  unit?: string;
  sub_unit?: string;
  unit_ratio?: number;
  price_by_sub_unit?: number | boolean | string;
  cost_price?: number;
  sale_price?: number;
  wholesale_price?: number;
  initial_qty?: number;
  min_stock?: number;
  location_name?: string;
  note?: string;
}

export interface ImportResult {
  total: number;
  imported: number;
  skipped: number;
  errors: Array<{ row: number; name: string; reason: string }>;
}

const MOVE_TYPE_LABELS: Record<string, string> = {
  IN: '入库采购',
  OUT: '出库销售',
  ADJUST: '盘点调整',
  TRANSFER: '库内移库',
};

export class ExcelService {
  constructor(
    private readonly repos: Repositories,
    private readonly stockService: StockService
  ) {}

  buildImportTemplateBuffer(): Buffer {
    const sampleRows = [
      {
        '商品编码(留空自动生成)': '',
        '品名(必填)': '东北黄米',
        分类: '杂粮干货',
        规格: '25kg/袋',
        '主单位(必填)': '袋',
        辅助单位: '斤',
        换算比例: 50,
        '按辅助单位计价(是/否)': '否',
        参考进价: 120,
        默认售价: 145,
        批发价: 138,
        期初库存: 20,
        低库存预警: 5,
        存放库区: '默认库区',
        备注: '示例数据：如需按斤计价，可将「按辅助单位计价」填“是”，价格按元/斤填写',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 22 },
      { wch: 18 },
      { wch: 12 },
      { wch: 14 },
      { wch: 12 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 12 },
      { wch: 14 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '商品导入模板');
    return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  }

  buildItemsExportBuffer(items: Item[], hideCost = false): Buffer {
    const rows = items.map((item) => {
      const hasSub = Boolean(item.sub_unit) && item.unit_ratio > 0;
      const saleUnit = item.price_by_sub_unit === 1 && hasSub ? item.sub_unit : item.unit;
      const wholesaleUnit =
        item.wholesale_price_by_sub_unit === 1 && hasSub ? item.sub_unit : item.unit;
      const costBySub = item.cost_price_by_sub_unit === 1 && hasSub;
      const costUnit = costBySub ? item.sub_unit : item.unit;
      const costRatio = costBySub ? item.unit_ratio : 1;
      const base: Record<string, unknown> = {
        商品编码: item.sku_code,
        品名: item.name,
        分类: item.category,
        规格: item.spec,
        存放库区: item.location_name || '未分配',
        当前库存: item.current_qty,
        主单位: item.unit,
        辅助折算:
          item.sub_unit && item.unit_ratio > 0
            ? `${Number((item.current_qty * item.unit_ratio).toFixed(2))} ${item.sub_unit}`
            : '',
        默认售价: `${item.sale_price} 元/${saleUnit}`,
        批发价: item.wholesale_price > 0 ? `${item.wholesale_price} 元/${wholesaleUnit}` : 0,
        低库存预警: item.min_stock,
      };
      if (!hideCost) {
        base['移动加权成本'] = `${item.cost_price} 元/${costUnit}`;
        base['库存货值'] = Number((item.current_qty * costRatio * item.cost_price).toFixed(2));
      }
      base['备注'] = item.note;
      base['更新时间'] = item.updated_at;
      return base;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '库存台账');
    return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  }

  buildMovementsExportBuffer(movements: StockMovement[], hideCost = false): Buffer {
    const rows = movements.map((m) => {
      const priceUnit = m.price_unit || m.unit || '';
      const row: Record<string, unknown> = {
        时间: m.created_at,
        单号: m.order_no || '',
        类型: MOVE_TYPE_LABELS[m.move_type] || m.move_type,
        商品编码: m.sku_code || '',
        品名: m.item_name || '',
        规格: m.spec || '',
        变动数量: m.qty_change,
        单位: m.unit || '',
        变动后结余: m.balance_after,
        计价单位: priceUnit,
        成交单价: hideCost && m.move_type === 'IN' ? '••••' : m.unit_price,
        行金额: hideCost && m.move_type === 'IN' ? '••••' : m.line_amount,
        库区: m.location_name || '',
        批次: m.batch_no || '',
        往来单位: m.partner_name || '',
        备注: m.note || '',
      };
      if (!hideCost) {
        row['单位成本快照'] = m.cost_snapshot;
      }
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '库存流水记录');
    return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  }

  buildOrdersExportBuffer(orders: StockOrder[], hideCost = false): Buffer {
    const paymentLabels: Record<string, string> = {
      PAID: '已结清',
      PARTIAL: '部分结',
      UNPAID: '未结清',
      NONE: '无需结算',
    };

    const getOrderTypeLabel = (o: StockOrder) => {
      if (o.order_tag === 'SALES_RETURN') return '销售退货';
      if (o.order_tag === 'PURCHASE_RETURN') return '采购退货';
      if (o.order_tag === 'VOID_REVERSAL') return '红冲冲销';
      return MOVE_TYPE_LABELS[o.order_type] || o.order_type;
    };

    const rows = orders.map((o) => {
      const maskPurchase = hideCost && (o.order_type === 'IN' || o.order_tag === 'PURCHASE_RETURN');
      const unpaid = Math.max(0, Number((o.total_amount - o.paid_amount).toFixed(2)));
      return {
        开单时间: o.created_at,
        单号: o.order_no,
        单据类型: getOrderTypeLabel(o),
        单据状态: o.is_voided === 1 ? '已作废' : '正常',
        往来单位: o.partner_name || '散客/内部',
        商品行数: o.item_count ?? 0,
        总数量: o.total_qty ?? 0,
        单据金额: maskPurchase ? '••••' : o.total_amount,
        已结金额: maskPurchase ? '••••' : o.paid_amount,
        未结余额: maskPurchase ? '••••' : o.is_voided === 1 ? 0 : unpaid,
        结算状态: o.is_voided === 1 ? '已作废' : paymentLabels[o.payment_status] || o.payment_status,
        备注: o.is_voided === 1 && o.void_reason ? `${o.note ? `${o.note} / ` : ''}作废原因：${o.void_reason}` : o.note || '',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 20 },
      { wch: 20 },
      { wch: 10 },
      { wch: 8 },
      { wch: 18 },
      { wch: 8 },
      { wch: 10 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '单据台账');
    return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  }

  importItemsBatch(rows: ImportItemRow[]): ImportResult {
    const result: ImportResult = {
      total: rows.length,
      imported: 0,
      skipped: 0,
      errors: [],
    };

    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const name = (raw.name || '').trim();
      if (!name) {
        result.skipped++;
        result.errors.push({ row: rowNum, name: '(空)', reason: '品名不能为空' });
        return;
      }

      try {
        let locationId: number | null = null;
        if (raw.location_name && raw.location_name.trim()) {
          let loc = this.repos.locations.findByName(raw.location_name.trim());
          if (!loc) {
            loc = this.repos.locations.create({ name: raw.location_name.trim() });
          }
          locationId = loc.id;
        }

        const rawBySub = raw.price_by_sub_unit;
        const priceBySubUnit =
          rawBySub === 1 ||
          rawBySub === true ||
          rawBySub === '1' ||
          rawBySub === '是' ||
          String(rawBySub).toLowerCase() === 'true'
            ? 1
            : 0;

        this.stockService.createItem({
          sku_code: raw.sku_code,
          name,
          category: raw.category,
          spec: raw.spec,
          unit: raw.unit || '箱',
          sub_unit: raw.sub_unit,
          unit_ratio: Number(raw.unit_ratio) > 0 ? Number(raw.unit_ratio) : 1,
          price_by_sub_unit: priceBySubUnit,
          cost_price: Number(raw.cost_price) >= 0 ? Number(raw.cost_price) : 0,
          sale_price: Number(raw.sale_price) >= 0 ? Number(raw.sale_price) : 0,
          wholesale_price: Number(raw.wholesale_price) >= 0 ? Number(raw.wholesale_price) : 0,
          initial_qty: Number(raw.initial_qty) > 0 ? Number(raw.initial_qty) : 0,
          min_stock: Number(raw.min_stock) >= 0 ? Number(raw.min_stock) : 0,
          location_id: locationId,
          note: raw.note,
        });
        result.imported++;
      } catch (err) {
        result.skipped++;
        result.errors.push({
          row: rowNum,
          name,
          reason: err instanceof Error ? err.message : '导入失败',
        });
      }
    });

    return result;
  }
}
