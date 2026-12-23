import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Lock,
  RotateCcw,
  ScanBarcode,
  X,
} from 'lucide-react';
import type {
  ImeiUnit,
  PaymentMethod,
  Product,
  ShopSettings,
  TransactionRecord,
} from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, getFriendlyFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { formatDateTime, formatLAK } from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import { BarcodeScannerModal } from './BarcodeScannerModal';

type ModalMode = 'return' | 'exchange' | 'void';

interface ReturnExchangeModalProps {
  isOpen: boolean;
  uid: string;
  initialMode?: ModalMode;
  initialTransaction?: TransactionRecord | null;
  transactions: TransactionRecord[];
  products: Product[];
  imeiUnits: ImeiUnit[];
  settings: ShopSettings;
  isOwnerMode: boolean;
  onRequestOwnerPin: () => void;
  onClose: () => void;
}

export function ReturnExchangeModal({
  isOpen,
  uid,
  initialMode = 'return',
  initialTransaction = null,
  transactions,
  products,
  imeiUnits,
  settings,
  isOwnerMode,
  onRequestOwnerPin,
  onClose,
}: ReturnExchangeModalProps) {
  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [selectedTxId, setSelectedTxId] = useState<string>(initialTransaction?.id || '');
  const [selectedReturnUnitId, setSelectedReturnUnitId] = useState<string>('');
  const [replacementUnitId, setReplacementUnitId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const completedSales = useMemo(
    () => transactions.filter((t) => t.type === 'sale' && t.status === 'completed'),
    [transactions]
  );

  const activeTx = useMemo(() => {
    if (selectedTxId) {
      return completedSales.find((t) => t.id === selectedTxId) || null;
    }
    return completedSales[0] || null;
  }, [selectedTxId, completedSales]);

  // Sold IMEI units currently tied to activeTx
  const txSoldUnits = useMemo(() => {
    if (!activeTx) return [];
    return imeiUnits.filter((u) => u.saleId === activeTx.id && u.status === 'sold');
  }, [activeTx, imeiUnits]);

  // All sold units fallback (in case user wants to pick a sold unit directly for return/exchange)
  const allSoldUnits = useMemo(
    () => imeiUnits.filter((u) => u.status === 'sold' && Boolean(u.saleId)),
    [imeiUnits]
  );

  const selectableReturnUnits = txSoldUnits.length > 0 ? txSoldUnits : allSoldUnits;

  const returnUnit = useMemo(() => {
    if (selectedReturnUnitId) {
      return selectableReturnUnits.find((u) => u.id === selectedReturnUnitId) || null;
    }
    return selectableReturnUnits[0] || null;
  }, [selectedReturnUnitId, selectableReturnUnits]);

  const inStockUnits = useMemo(
    () => imeiUnits.filter((u) => u.status === 'in_stock'),
    [imeiUnits]
  );

  const replacementUnit = useMemo(
    () => inStockUnits.find((u) => u.id === replacementUnitId) || null,
    [inStockUnits, replacementUnitId]
  );

  if (!isOpen) return null;

  const handleScanReplacement = (code: string) => {
    const clean = code.trim().toLowerCase();
    const matched = inStockUnits.find((u) => u.imei.toLowerCase() === clean);
    if (!matched) {
      return { ok: false, message: `ບໍ່ພົບ IMEI "${code}" ທີ່ພ້ອມຂາຍສຳລັບປ່ຽນເຄື່ອງ` };
    }
    setReplacementUnitId(matched.id);
    setScannerOpen(false);
    return { ok: true, message: `ເລືອກເຄື່ອງໃໝ່ ${matched.productName} (${matched.imei})` };
  };

  const priceDiff =
    returnUnit && replacementUnit ? replacementUnit.sellPrice - returnUnit.sellPrice : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const cleanReason = reason.trim().slice(0, VALIDATION_CONSTRAINTS.REASON_MAX);
    if (!cleanReason) {
      setError('ກະລຸນາລະບຸເຫດຜົນການຄືນ / ປ່ຽນເຄື່ອງ ຫຼື Void ບິນ');
      return;
    }

    if (mode === 'void') {
      if (!isOwnerMode) {
        onRequestOwnerPin();
        return;
      }
      if (!activeTx) {
        setError('ບໍ່ພົບບິນຂາຍທີ່ສາມາດຍົກເລີກໄດ້');
        return;
      }

      setSaving(true);
      const now = serverTimestamp();
      const batch = writeBatch(db);

      // 1. Mark original sale bill as voided (terminal state)
      batch.update(doc(db, 'transactions', activeTx.id), {
        status: 'voided',
        voidReason: cleanReason,
        voidedAt: now,
      });

      // 2. Restore every sold IMEI linked to this sale back to in_stock & increment product stockCount
      const incrementMap = new Map<string, number>();
      for (const unit of txSoldUnits) {
        batch.update(doc(db, 'imei_units', unit.id), {
          status: 'in_stock',
          saleId: '',
          statusNote: `Void ບິນ: ${cleanReason}`.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
          updatedAt: now,
        });
        incrementMap.set(unit.productId, (incrementMap.get(unit.productId) || 0) + 1);

        batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
          ownerId: uid,
          action: 'void_sale',
          productId: unit.productId,
          productName: unit.productName,
          unitId: unit.id,
          imei: unit.imei,
          previousStatus: 'sold',
          newStatus: 'in_stock',
          quantityDelta: 1,
          reason: `ຍົກເລີກບິນ ${activeTx.id}: ${cleanReason}`.slice(
            0,
            VALIDATION_CONSTRAINTS.REASON_MAX
          ),
          lotCode: unit.lotCode || '',
          currency: unit.costCurrency || 'LAK',
          originalCost: unit.originalUnitCost ?? unit.costPrice,
          exchangeRate: unit.exchangeRate ?? 1,
          costLak: unit.costPrice,
          createdAt: now,
        });
      }

      for (const [productId, delta] of incrementMap.entries()) {
        const prod = products.find((p) => p.id === productId);
        if (prod) {
          batch.update(doc(db, 'products', prod.id), {
            stockCount: prod.stockCount + delta,
            updatedAt: now,
          });
        }
      }

      try {
        await batch.commit();
        triggerScanFeedback({
          hapticEnabled: settings.hapticEnabled,
          soundEnabled: settings.soundEnabled,
          type: 'success',
        });
        onClose();
      } catch (err) {
        setError(getFriendlyFirestoreError(err, OperationType.WRITE, `transactions/${activeTx.id}`));
      } finally {
        setSaving(false);
      }
      return;
    }

    // Mode: Return or Exchange
    if (!returnUnit) {
      setError('ບໍ່ພົບເລກ IMEI ທີ່ຂາຍອອກແລ້ວສຳລັບຄືນ ຫຼື ປ່ຽນ');
      return;
    }

    if (mode === 'exchange' && !replacementUnit) {
      setError('ກະລຸນາເລືອກ ຫຼື ສະແກນເຄື່ອງໃໝ່ທີ່ຕ້ອງການປ່ຽນໃຫ້ລູກຄ້າ');
      return;
    }

    setSaving(true);
    const now = serverTimestamp();
    const batch = writeBatch(db);
    const newTxId = makeSafeId(mode === 'return' ? 'ret' : 'exc');
    const returnProduct = products.find((p) => p.id === returnUnit.productId);
    const relatedSaleId = returnUnit.saleId || activeTx?.id || '';
    const customerName =
      activeTx?.customerName ||
      transactions.find((t) => t.id === relatedSaleId)?.customerName ||
      'ລູກຄ້າໜ້າຮ້ານ';

    if (mode === 'return') {
      const refundRevenue = -Math.abs(returnUnit.sellPrice);
      const refundCost = -Math.abs(returnUnit.costPrice);
      const refundProfit = refundRevenue - refundCost;

      // 1. Restore IMEI to in_stock & clear saleId
      batch.update(doc(db, 'imei_units', returnUnit.id), {
        status: 'in_stock',
        saleId: '',
        statusNote: `ຮັບຄືນສິນຄ້າ: ${cleanReason}`.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
        updatedAt: now,
      });

      // 2. Increment product stockCount
      if (returnProduct) {
        batch.update(doc(db, 'products', returnProduct.id), {
          stockCount: returnProduct.stockCount + 1,
          updatedAt: now,
        });
      }

      // 3. Create Return financial adjustment record (negative revenue & profit)
      batch.set(doc(db, 'transactions', newTxId), {
        ownerId: uid,
        type: 'return',
        totalRevenue: refundRevenue,
        totalCost: refundCost,
        netProfit: refundProfit,
        itemCount: 1,
        paymentMethod,
        customerName: customerName.slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX),
        note: `ຄືນສິນຄ້າ: ${cleanReason}`.slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX),
        itemsSummary: [
          `ຄືນ ${returnUnit.productName} (IMEI: ${returnUnit.imei})`.slice(
            0,
            VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
          ),
        ],
        status: 'completed',
        relatedTxId: relatedSaleId,
        createdAt: now,
      });

      // 4. Write audit log
      batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
        ownerId: uid,
        action: 'return_exchange',
        productId: returnUnit.productId,
        productName: returnUnit.productName,
        unitId: returnUnit.id,
        imei: returnUnit.imei,
        previousStatus: 'sold',
        newStatus: 'in_stock',
        quantityDelta: 1,
        reason: `ຮັບຄືນສິນຄ້າ (${formatLAK(returnUnit.sellPrice)}): ${cleanReason}`.slice(
          0,
          VALIDATION_CONSTRAINTS.REASON_MAX
        ),
        lotCode: returnUnit.lotCode || '',
        currency: returnUnit.costCurrency || 'LAK',
        originalCost: returnUnit.originalUnitCost ?? returnUnit.costPrice,
        exchangeRate: returnUnit.exchangeRate ?? 1,
        costLak: returnUnit.costPrice,
        createdAt: now,
      });
    } else if (mode === 'exchange' && replacementUnit) {
      const replacementProduct = products.find((p) => p.id === replacementUnit.productId);
      const deltaRevenue = replacementUnit.sellPrice - returnUnit.sellPrice;
      const deltaCost = replacementUnit.costPrice - returnUnit.costPrice;
      const deltaProfit = deltaRevenue - deltaCost;

      // 1. Create Exchange financial transaction FIRST in batch so existsAfter on replacement unit passes
      batch.set(doc(db, 'transactions', newTxId), {
        ownerId: uid,
        type: 'exchange',
        totalRevenue: deltaRevenue,
        totalCost: deltaCost,
        netProfit: deltaProfit,
        itemCount: 1,
        paymentMethod,
        customerName: customerName.slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX),
        note: `ປ່ຽນເຄື່ອງ: ${cleanReason}`.slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX),
        itemsSummary: [
          `ຄືນ ${returnUnit.productName} (IMEI: ${returnUnit.imei})`.slice(
            0,
            VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
          ),
          `ປ່ຽນໃໝ່ ${replacementUnit.productName} (IMEI: ${replacementUnit.imei})`.slice(
            0,
            VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
          ),
        ],
        status: 'completed',
        relatedTxId: relatedSaleId,
        createdAt: now,
      });

      // 2. Restore old sold unit to in_stock
      batch.update(doc(db, 'imei_units', returnUnit.id), {
        status: 'in_stock',
        saleId: '',
        statusNote: `ປ່ຽນເຄື່ອງຄືນເຂົ້າຄັງ: ${cleanReason}`.slice(
          0,
          VALIDATION_CONSTRAINTS.REASON_MAX
        ),
        updatedAt: now,
      });

      // 3. Mark replacement unit as sold linked to newTxId
      batch.update(doc(db, 'imei_units', replacementUnit.id), {
        status: 'sold',
        saleId: newTxId,
        sellPrice: replacementUnit.sellPrice,
        statusNote: `ປ່ຽນເຄື່ອງແທນ IMEI ${returnUnit.imei}`.slice(
          0,
          VALIDATION_CONSTRAINTS.REASON_MAX
        ),
        updatedAt: now,
      });

      // 4. Adjust stockCount on both products (handle same product vs different product cleanly)
      if (returnProduct && replacementProduct && returnProduct.id === replacementProduct.id) {
        // Net stock change is 0 for same model; no stockCount write needed
      } else {
        if (returnProduct) {
          batch.update(doc(db, 'products', returnProduct.id), {
            stockCount: returnProduct.stockCount + 1,
            updatedAt: now,
          });
        }
        if (replacementProduct) {
          batch.update(doc(db, 'products', replacementProduct.id), {
            stockCount: Math.max(0, replacementProduct.stockCount - 1),
            updatedAt: now,
          });
        }
      }

      // 5. Audit logs for both returned & replacement IMEIs
      batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
        ownerId: uid,
        action: 'return_exchange',
        productId: returnUnit.productId,
        productName: returnUnit.productName,
        unitId: returnUnit.id,
        imei: returnUnit.imei,
        previousStatus: 'sold',
        newStatus: 'in_stock',
        quantityDelta: 1,
        reason: `ປ່ຽນເຄື່ອງ (ຮັບຄືນ) → ປ່ຽນເປັນ ${replacementUnit.imei}: ${cleanReason}`.slice(
          0,
          VALIDATION_CONSTRAINTS.REASON_MAX
        ),
        lotCode: returnUnit.lotCode || '',
        currency: returnUnit.costCurrency || 'LAK',
        originalCost: returnUnit.originalUnitCost ?? returnUnit.costPrice,
        exchangeRate: returnUnit.exchangeRate ?? 1,
        costLak: returnUnit.costPrice,
        createdAt: now,
      });

      batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
        ownerId: uid,
        action: 'return_exchange',
        productId: replacementUnit.productId,
        productName: replacementUnit.productName,
        unitId: replacementUnit.id,
        imei: replacementUnit.imei,
        previousStatus: 'in_stock',
        newStatus: 'sold',
        quantityDelta: -1,
        reason: `ປ່ຽນເຄື່ອງ (ອອກໃໝ່) ແທນ ${returnUnit.imei}: ${cleanReason}`.slice(
          0,
          VALIDATION_CONSTRAINTS.REASON_MAX
        ),
        lotCode: replacementUnit.lotCode || '',
        currency: replacementUnit.costCurrency || 'LAK',
        originalCost: replacementUnit.originalUnitCost ?? replacementUnit.costPrice,
        exchangeRate: replacementUnit.exchangeRate ?? 1,
        costLak: replacementUnit.costPrice,
        createdAt: now,
      });
    }

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      onClose();
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.WRITE, `transactions/${newTxId}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ຄືນສິນຄ້າ ປ່ຽນເຄື່ອງ ແລະ ຍົກເລີກບິນ"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 text-[#F97316]">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                ຄືນສິນຄ້າ · ປ່ຽນເຄື່ອງ · Void ບິນ
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ປັບສະຖານະ IMEI, ສະຕັອກ ແລະ ຍອດການເງິນຄືນອັດຕະໂນມັດ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
          {/* 3-Mode Segmented Control */}
          <div className="grid grid-cols-3 gap-1 sm:gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('return');
                setError('');
              }}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'return'
                  ? 'bg-white dark:bg-slate-900 text-[#F97316] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">ຄືນສິນຄ້າ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('exchange');
                setError('');
              }}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'exchange'
                  ? 'bg-white dark:bg-slate-900 text-[var(--brand-text)] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">ປ່ຽນເຄື່ອງ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('void');
                setError('');
              }}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'void'
                  ? 'bg-white dark:bg-slate-900 text-[#EF4444] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Ban className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Void ບິນ</span>
            </button>
          </div>

          {/* Select Sale Bill */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              ເລືອກບິນຂາຍອ້າງອີງ
            </label>
            {completedSales.length === 0 ? (
              <p className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-3.5 py-3 text-xs text-slate-500">
                ຍັງບໍ່ມີບິນຂາຍທີ່ສຳເລັດແລ້ວໃນລະບົບ
              </p>
            ) : (
              <select
                value={activeTx?.id || ''}
                onChange={(e) => {
                  setSelectedTxId(e.target.value);
                  setSelectedReturnUnitId('');
                }}
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {completedSales.map((tx) => (
                  <option key={tx.id} value={tx.id}>
                    {formatDateTime(tx.createdAt)} · {tx.customerName || 'ລູກຄ້າໜ້າຮ້ານ'} ·{' '}
                    {formatLAK(tx.totalRevenue)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {mode === 'void' ? (
            <div className="space-y-3">
              {!isOwnerMode && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                  <div className="text-xs text-red-600 dark:text-red-400">
                    <p className="font-bold">ການ Void ບິນສະຫງວນໄວ້ສະເພາະເຈົ້າຂອງຮ້ານ</p>
                    <p className="mt-0.5">ກະລຸນາປ້ອນ PIN ເຈົ້າຂອງຮ້ານກ່ອນດຳເນີນການ</p>
                  </div>
                  <button
                    type="button"
                    onClick={onRequestOwnerPin}
                    className="min-h-[38px] px-3.5 rounded-xl bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    ປົດລັອກ PIN
                  </button>
                </div>
              )}

              {activeTx && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">ລະຫັດບິນ</span>
                    <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                      {activeTx.id}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">ຍອດເງິນທີ່ຈະຍົກເລີກ</span>
                    <span className="font-bold tabular-nums text-[#EF4444]">
                      -{formatLAK(activeTx.totalRevenue)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">ເລກ IMEI ທີ່ຈະຄືນເຂົ້າສະຕັອກ</span>
                    <span className="font-bold tabular-nums text-[#22C55E]">
                      {txSoldUnits.length} ເຄື່ອງ
                    </span>
                  </div>
                  {txSoldUnits.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1">
                      {txSoldUnits.map((u) => (
                        <p key={u.id} className="font-mono-num text-slate-700 dark:text-slate-300">
                          • {u.productName} ({u.imei})
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Select Sold IMEI to Return */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ເລກ IMEI ທີ່ລູກຄ້ານຳມາຄືນ / ປ່ຽນ
                </label>
                {selectableReturnUnits.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-3.5 py-3 text-xs text-slate-500">
                    ບໍ່ມີເຄື່ອງ IMEI ທີ່ຢູ່ໃນສະຖານະຂາຍແລ້ວ
                  </p>
                ) : (
                  <select
                    value={returnUnit?.id || ''}
                    onChange={(e) => setSelectedReturnUnitId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                  >
                    {selectableReturnUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.imei} · {u.productName} ({formatLAK(u.sellPrice)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Replacement Unit Picker (Exchange Mode Only) */}
              {mode === 'exchange' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      ເລືອກເຄື່ອງໃໝ່ທີ່ຈະປ່ຽນໃຫ້ລູກຄ້າ (ສະຖານະພ້ອມຂາຍ)
                    </label>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="text-xs font-semibold text-[var(--brand-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ScanBarcode className="h-3.5 w-3.5" />
                      ສະແກນ IMEI ໃໝ່
                    </button>
                  </div>
                  <select
                    value={replacementUnitId}
                    onChange={(e) => setReplacementUnitId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- ເລືອກເຄື່ອງໃໝ່ຈາກສະຕັອກ --</option>
                    {inStockUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.imei} · {u.productName} ({formatLAK(u.sellPrice)})
                      </option>
                    ))}
                  </select>

                  {returnUnit && replacementUnit && (
                    <div className="rounded-xl bg-[var(--brand-soft)] border border-[var(--brand-primary)]/20 px-4 py-3 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">ລາຄາເຄື່ອງເກົ່າ</span>
                        <span className="tabular-nums font-semibold">
                          {formatLAK(returnUnit.sellPrice)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">ລາຄາເຄື່ອງໃໝ່</span>
                        <span className="tabular-nums font-semibold">
                          {formatLAK(replacementUnit.sellPrice)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1.5 border-t border-[var(--brand-primary)]/20 text-sm font-bold">
                        <span>
                          {priceDiff > 0
                            ? 'ລູກຄ້າຈ່າຍເພີ່ມ'
                            : priceDiff < 0
                            ? 'ຮ້ານຄືນເງິນສ່ວນຕ່າງ'
                            : 'ລາຄາເທົ່າກັນ (ບໍ່ມີສ່ວນຕ່າງ)'}
                        </span>
                        <span
                          className={`tabular-nums ${
                            priceDiff > 0
                              ? 'text-[#22C55E]'
                              : priceDiff < 0
                              ? 'text-[#EF4444]'
                              : 'text-[var(--brand-text)]'
                          }`}
                        >
                          {priceDiff > 0 ? `+${formatLAK(priceDiff)}` : formatLAK(priceDiff)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Refund / Diff Payment Channel */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  ຊ່ອງທາງການຄືນເງິນ / ຮັບສ່ວນຕ່າງ
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'cash', label: 'ເງິນສົດ' },
                      { id: 'qr_bcel', label: 'BCEL One QR' },
                      { id: 'transfer', label: 'ໂອນທະນາຄານ' },
                    ] as const
                  ).map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        paymentMethod === pm.id
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Mandatory Reason */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              ເຫດຜົນ *
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={VALIDATION_CONSTRAINTS.REASON_MAX}
              placeholder={
                mode === 'void'
                  ? 'ເຊັ່ນ: ກົດບິນຜິດລຸ້ນ / ລູກຄ້າຍົກເລີກການຊື້...'
                  : mode === 'exchange'
                  ? 'ເຊັ່ນ: ປ່ຽນສີ / ອັບເກຣດຄວາມຈຸ / ເຄື່ອງມີບັນຫາພາຍໃນ 7 ມື້...'
                  : 'ເຊັ່ນ: ລູກຄ້າຄືນເຄື່ອງພາຍໃນເງື່ອນໄຂຮັບປະກັນ...'
              }
              className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3.5 py-2.5 text-xs font-medium">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || (mode === 'void' && !isOwnerMode)}
            className={`w-full min-h-[48px] rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer ${
              mode === 'void'
                ? 'bg-[#EF4444] hover:bg-red-600'
                : mode === 'exchange'
                ? 'bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)]'
                : 'bg-[#F97316] hover:bg-orange-600'
            }`}
          >
            <CheckCircle2 className="h-4.5 w-4.5" />
            {saving
              ? 'ກຳລັງບັນທຶກ...'
              : mode === 'void'
              ? 'ຢືນຢັນ Void ບິນ ແລະ ຄືນສະຕັອກ'
              : mode === 'exchange'
              ? 'ຢືນຢັນການປ່ຽນເຄື່ອງ'
              : 'ຢືນຢັນຮັບຄືນສິນຄ້າ ແລະ ປັບຍອດ'}
          </button>
        </form>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="pos"
        availableUnits={inStockUnits}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        onClose={() => setScannerOpen(false)}
        onScanResult={handleScanReplacement}
      />
    </div>
  );
}
