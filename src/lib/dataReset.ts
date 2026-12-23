import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  ImeiUnit,
  Product,
  StockAuditLog,
  StocktakeSession,
  TransactionRecord,
} from '../types';

export type ResetScope = 'sales_history' | 'demo_only' | 'all_data';

export const DEMO_SKUS = new Set<string>([
  'APL-16PM-256-NT',
  'SAM-S25U-512-BK',
  'XIA-15U-512-BK',
  'OPP-FX8P-256-SL',
  'APL-IP15-128-BL',
  'ACC-BUDS-65W-WH',
]);

export const DEMO_LOT_PREFIX = 'LOT-202612-';
const DEMO_TX_CUSTOMERS = new Set<string>([
  'ຕົວແທນຈຳໜ່າຍຫຼັກ ວຽງຈັນ',
  'ທ້າວ ສົມຊາຍ ວົງສະຫວັດ',
]);

export interface BackupSnapshot {
  products: Product[];
  imeiUnits: ImeiUnit[];
  transactions: TransactionRecord[];
  auditLogs: StockAuditLog[];
  stocktakeSessions: StocktakeSession[];
}

export interface ResetSummary {
  deletedTransactions: number;
  deletedAuditLogs: number;
  deletedStocktakeSessions: number;
  resetImeiUnits: number;
  deletedImeiUnits: number;
  deletedProducts: number;
  updatedProducts: number;
}

export function isDemoProduct(p: Product): boolean {
  return DEMO_SKUS.has(p.sku);
}

export function isDemoTransaction(t: TransactionRecord): boolean {
  return (
    DEMO_TX_CUSTOMERS.has(t.customerName) ||
    t.note.includes('ຮັບສິນຄ້າເຂົ້າຄັງເລີ່ມຕົ້ນ') ||
    t.itemsSummary.some((s) => s.includes('358912041122301') || s.includes('ACC8800999'))
  );
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportBackupJson(shopName: string, data: BackupSnapshot): void {
  const dateTag = new Date().toISOString().slice(0, 10);
  const payload = {
    app: 'ໃຫຍ່ໂມບາຍ',
    shopName,
    exportedAt: new Date().toISOString(),
    counts: {
      products: data.products.length,
      imeiUnits: data.imeiUnits.length,
      transactions: data.transactions.length,
      auditLogs: data.auditLogs.length,
      stocktakeSessions: data.stocktakeSessions.length,
    },
    ...data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerDownload(blob, `yaimobile-backup-${dateTag}.json`);
}

export function exportBackupCsv(data: BackupSnapshot): void {
  const dateTag = new Date().toISOString().slice(0, 10);
  const lines: string[] = [];

  lines.push(
    ['SECTION', 'ID', 'DATE', 'TYPE_OR_STATUS', 'NAME_OR_MODEL', 'IMEI_OR_SKU', 'REVENUE', 'COST', 'PROFIT', 'NOTE'].join(',')
  );

  for (const t of data.transactions) {
    lines.push(
      [
        'TRANSACTION',
        t.id,
        t.createdAt?.toDate ? t.createdAt.toDate().toISOString() : '',
        `${t.type}:${t.status}`,
        t.customerName,
        t.itemsSummary.join(' | '),
        t.totalRevenue,
        t.totalCost,
        t.netProfit,
        t.voidReason || t.note,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  for (const log of data.auditLogs) {
    lines.push(
      [
        'AUDIT_LOG',
        log.id,
        log.createdAt?.toDate ? log.createdAt.toDate().toISOString() : '',
        `${log.action}:${log.previousStatus}->${log.newStatus}`,
        log.productName,
        log.imei,
        '',
        log.costLak,
        '',
        log.reason,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  for (const u of data.imeiUnits) {
    lines.push(
      [
        'IMEI',
        u.id,
        u.createdAt?.toDate ? u.createdAt.toDate().toISOString() : '',
        u.status,
        u.productName,
        u.imei,
        u.sellPrice,
        u.costPrice,
        '',
        u.statusNote || '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  for (const p of data.products) {
    lines.push(
      [
        'PRODUCT',
        p.id,
        p.createdAt?.toDate ? p.createdAt.toDate().toISOString() : '',
        p.isDiscontinued ? 'discontinued' : 'active',
        p.name,
        p.sku,
        p.sellPrice,
        p.costPrice,
        p.stockCount,
        `${p.brand} ${p.storage} ${p.color}`,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  const csv = '\uFEFF' + lines.join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `yaimobile-backup-${dateTag}.csv`);
}

type BatchOp =
  | { kind: 'delete'; ref: DocumentReference }
  | { kind: 'update'; ref: DocumentReference; data: Record<string, unknown> };

async function commitInChunks(ops: BatchOp[], chunkSize = 400): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + chunkSize);
    for (const op of slice) {
      if (op.kind === 'delete') {
        batch.delete(op.ref);
      } else {
        batch.update(op.ref, op.data);
      }
    }
    await batch.commit();
  }
}

function clearNonThemeLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const preserveKeys = new Set<string>(['laomobile-theme']);
  const keysToRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (!k || preserveKeys.has(k)) continue;
    // Only remove app-specific keys (never break unrelated browser extensions or firebase auth sessions)
    if (
      k.startsWith('laomobile') ||
      k.startsWith('yaimobile') ||
      k.startsWith('pos-') ||
      k.startsWith('stocktake-')
    ) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach((k) => window.localStorage.removeItem(k));
}

export async function executeShopDataReset(
  uid: string,
  scope: ResetScope
): Promise<ResetSummary> {
  const summary: ResetSummary = {
    deletedTransactions: 0,
    deletedAuditLogs: 0,
    deletedStocktakeSessions: 0,
    resetImeiUnits: 0,
    deletedImeiUnits: 0,
    deletedProducts: 0,
    updatedProducts: 0,
  };

  const [txSnap, logSnap, stSnap, imeiSnap, prodSnap] = await Promise.all([
    getDocs(query(collection(db, 'transactions'), where('ownerId', '==', uid))),
    getDocs(query(collection(db, 'stock_audit_logs'), where('ownerId', '==', uid))),
    getDocs(query(collection(db, 'stocktake_sessions'), where('ownerId', '==', uid))),
    getDocs(query(collection(db, 'imei_units'), where('ownerId', '==', uid))),
    getDocs(query(collection(db, 'products'), where('ownerId', '==', uid))),
  ]);

  const ops: BatchOp[] = [];
  const now = serverTimestamp();

  if (scope === 'sales_history') {
    for (const d of txSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedTransactions++;
    }
    for (const d of logSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedAuditLogs++;
    }
    for (const d of stSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedStocktakeSessions++;
    }

    const inStockCountByProduct = new Map<string, number>();
    for (const d of imeiSnap.docs) {
      const unit = d.data() as Omit<ImeiUnit, 'id'>;
      if ((unit.status === 'sold' || unit.status === 'warranty_claim') && unit.saleId) {
        ops.push({
          kind: 'update',
          ref: d.ref,
          data: {
            status: 'in_stock',
            saleId: '',
            statusNote: 'ຣີເຊັດຈາກການລ້າງປະຫວັດຍອດຂາຍ',
            updatedAt: now,
          },
        });
        summary.resetImeiUnits++;
        inStockCountByProduct.set(
          unit.productId,
          (inStockCountByProduct.get(unit.productId) || 0) + 1
        );
      } else if (unit.status === 'in_stock') {
        inStockCountByProduct.set(
          unit.productId,
          (inStockCountByProduct.get(unit.productId) || 0) + 1
        );
      }
    }

    for (const d of prodSnap.docs) {
      const prod = d.data() as Omit<Product, 'id'>;
      const recalculated = inStockCountByProduct.get(d.id) || 0;
      if (prod.stockCount !== recalculated) {
        ops.push({
          kind: 'update',
          ref: d.ref,
          data: {
            stockCount: recalculated,
            updatedAt: now,
          },
        });
        summary.updatedProducts++;
      }
    }
  } else if (scope === 'demo_only') {
    const demoProductIds = new Set<string>();
    for (const d of prodSnap.docs) {
      const prod = { id: d.id, ...(d.data() as Omit<Product, 'id'>) };
      if (isDemoProduct(prod)) {
        demoProductIds.add(d.id);
      }
    }

    for (const d of txSnap.docs) {
      const tx = { id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) };
      if (isDemoTransaction(tx)) {
        ops.push({ kind: 'delete', ref: d.ref });
        summary.deletedTransactions++;
      }
    }

    for (const d of logSnap.docs) {
      const log = d.data() as Omit<StockAuditLog, 'id'>;
      if (
        demoProductIds.has(log.productId) ||
        (log.lotCode && log.lotCode.startsWith(DEMO_LOT_PREFIX))
      ) {
        ops.push({ kind: 'delete', ref: d.ref });
        summary.deletedAuditLogs++;
      }
    }

    const remainingInStockByProduct = new Map<string, number>();
    for (const d of imeiSnap.docs) {
      const unit = d.data() as Omit<ImeiUnit, 'id'>;
      const isDemoUnit =
        demoProductIds.has(unit.productId) ||
        (unit.lotCode && unit.lotCode.startsWith(DEMO_LOT_PREFIX));
      if (isDemoUnit) {
        ops.push({ kind: 'delete', ref: d.ref });
        summary.deletedImeiUnits++;
      } else if (unit.status === 'in_stock') {
        remainingInStockByProduct.set(
          unit.productId,
          (remainingInStockByProduct.get(unit.productId) || 0) + 1
        );
      }
    }

    for (const d of prodSnap.docs) {
      if (demoProductIds.has(d.id)) {
        ops.push({ kind: 'delete', ref: d.ref });
        summary.deletedProducts++;
      } else {
        const prod = d.data() as Omit<Product, 'id'>;
        const recalculated = remainingInStockByProduct.get(d.id) || 0;
        if (prod.stockCount !== recalculated) {
          ops.push({
            kind: 'update',
            ref: d.ref,
            data: { stockCount: recalculated, updatedAt: now },
          });
          summary.updatedProducts++;
        }
      }
    }

    ops.push({
      kind: 'update',
      ref: doc(db, 'shop_settings', uid),
      data: {
        hasSeededDemo: false,
        updatedAt: now,
      },
    });
  } else {
    // Full factory reset (keep shop_settings & theme preference)
    for (const d of txSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedTransactions++;
    }
    for (const d of logSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedAuditLogs++;
    }
    for (const d of stSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedStocktakeSessions++;
    }
    for (const d of imeiSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedImeiUnits++;
    }
    for (const d of prodSnap.docs) {
      ops.push({ kind: 'delete', ref: d.ref });
      summary.deletedProducts++;
    }
    ops.push({
      kind: 'update',
      ref: doc(db, 'shop_settings', uid),
      data: {
        hasSeededDemo: false,
        updatedAt: now,
      },
    });
  }

  await commitInChunks(ops);
  clearNonThemeLocalStorage();
  return summary;
}
