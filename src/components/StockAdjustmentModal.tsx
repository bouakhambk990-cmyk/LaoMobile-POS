import { useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ClipboardEdit,
  MinusCircle,
  PlusCircle,
  ScanBarcode,
  X,
} from 'lucide-react';
import type { ImeiStatus, ImeiUnit, Product, ShopSettings } from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import {
  db,
  getFriendlyFirestoreError,
  makeDeterministicImeiId,
  makeSafeId,
  OperationType,
} from '../lib/firebase';
import { generateSampleImei, getImeiStatusMeta } from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface StockAdjustmentModalProps {
  isOpen: boolean;
  uid: string;
  products: Product[];
  imeiUnits: ImeiUnit[];
  settings: ShopSettings;
  initialProductId?: string;
  onClose: () => void;
}

const PRESET_REASONS = [
  'ກວດນັບສະຕັອກປະຈຳເດືອນ',
  'ລູກຄ້າຈອງມັດຈຳ',
  'ສົ່ງເຄລມປະກັນສູນ',
  'ເຄື່ອງເສຍຫາຍ / ແຕກຫັກ',
  'ແກ້ໄຂຂໍ້ມູນສະຕັອກຜິດພາດ',
];

export function StockAdjustmentModal({
  isOpen,
  uid,
  products,
  imeiUnits,
  settings,
  initialProductId,
  onClose,
}: StockAdjustmentModalProps) {
  const [productId, setProductId] = useState<string>(
    initialProductId || products[0]?.id || ''
  );
  const [adjustType, setAdjustType] = useState<'add' | 'remove' | 'status'>('status');

  // For 'add'
  const [imeiDraft, setImeiDraft] = useState('');
  const [addedImeis, setAddedImeis] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);

  // For 'remove'
  const [selectedRemoveIds, setSelectedRemoveIds] = useState<string[]>([]);

  // For 'status'
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [nextStatus, setNextStatus] = useState<ImeiStatus>('reserved');

  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || products[0] || null,
    [products, productId]
  );

  const productUnits = useMemo(() => {
    if (!selectedProduct) return [];
    return imeiUnits.filter((u) => u.productId === selectedProduct.id);
  }, [imeiUnits, selectedProduct]);

  const inStockProductUnits = useMemo(
    () => productUnits.filter((u) => u.status === 'in_stock'),
    [productUnits]
  );

  const unsoldProductUnits = useMemo(
    () => productUnits.filter((u) => !u.saleId),
    [productUnits]
  );

  const existingImeiSet = useMemo(
    () => new Set(imeiUnits.map((u) => u.imei.toLowerCase())),
    [imeiUnits]
  );

  if (!isOpen) return null;

  const addDraftImei = (raw: string): { ok: boolean; message: string } => {
    const cleaned = raw.trim().replace(/\s+/g, '');
    if (
      cleaned.length < VALIDATION_CONSTRAINTS.IMEI_MIN ||
      cleaned.length > VALIDATION_CONSTRAINTS.IMEI_MAX ||
      !VALIDATION_CONSTRAINTS.IMEI_REGEX.test(cleaned)
    ) {
      return { ok: false, message: 'ເລກ IMEI ຕ້ອງມີ 6-32 ຕົວອັກສອນ/ຕົວເລກ' };
    }
    if (
      addedImeis.some((i) => i.toLowerCase() === cleaned.toLowerCase()) ||
      existingImeiSet.has(cleaned.toLowerCase())
    ) {
      return { ok: false, message: `IMEI ${cleaned} ຊ້ຳ! ມີໃນລະບົບແລ້ວ` };
    }
    setAddedImeis((prev) => [...prev, cleaned]);
    setImeiDraft('');
    setError('');
    return { ok: true, message: `ເພີ່ມ IMEI ${cleaned} ແລ້ວ` };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || saving) return;

    const cleanReason = reason.trim().slice(0, VALIDATION_CONSTRAINTS.REASON_MAX);
    if (!cleanReason) {
      setError('ກະລຸນາລະບຸເຫດຜົນການປັບຍອດສະຕັອກ');
      return;
    }

    setError('');
    setSaving(true);
    const now = serverTimestamp();

    try {
      if (adjustType === 'add') {
        if (addedImeis.length === 0) {
          setError('ກະລຸນາປ້ອນ ຫຼື ສະແກນເລກ IMEI ຢ່າງໜ້ອຍ 1 ເຄື່ອງ');
          setSaving(false);
          return;
        }

        // Server-side duplicate check against Firestore before committing
        for (const code of addedImeis) {
          const dupSnap = await getDocs(
            query(
              collection(db, 'imei_units'),
              where('ownerId', '==', uid),
              where('imei', '==', code)
            )
          );
          if (!dupSnap.empty) {
            setError(`ພົບເລກ IMEI ຊ້ຳໃນຖານຂໍ້ມູນ: ${code}`);
            setSaving(false);
            return;
          }
        }

        const batch = writeBatch(db);
        for (const imei of addedImeis) {
          const unitId = makeDeterministicImeiId(uid, imei);
          batch.set(doc(db, 'imei_units', unitId), {
            ownerId: uid,
            productId: selectedProduct.id,
            productName: selectedProduct.name,
            imei,
            status: 'in_stock',
            costPrice: selectedProduct.costPrice,
            sellPrice: selectedProduct.sellPrice,
            saleId: '',
            costCurrency: 'LAK',
            originalUnitCost: selectedProduct.costPrice,
            exchangeRate: 1,
            warrantyMonths: 12,
            statusNote: cleanReason,
            createdAt: now,
            updatedAt: now,
          });
        }

        batch.update(doc(db, 'products', selectedProduct.id), {
          stockCount: selectedProduct.stockCount + addedImeis.length,
          updatedAt: now,
        });

        batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
          ownerId: uid,
          action: 'stock_adjust',
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          unitId: '',
          imei: addedImeis.length === 1 ? addedImeis[0] : `${addedImeis.length} IMEIs`,
          previousStatus: 'none',
          newStatus: 'in_stock',
          quantityDelta: addedImeis.length,
          reason: cleanReason,
          lotCode: '',
          currency: 'LAK',
          originalCost: selectedProduct.costPrice * addedImeis.length,
          exchangeRate: 1,
          costLak: selectedProduct.costPrice * addedImeis.length,
          createdAt: now,
        });

        await batch.commit();
      } else if (adjustType === 'remove') {
        if (selectedRemoveIds.length === 0) {
          setError('ກະລຸນາເລືອກເລກ IMEI ທີ່ຕ້ອງການຕັດຍອດອອກ');
          setSaving(false);
          return;
        }

        const batch = writeBatch(db);
        const removedUnits = inStockProductUnits.filter((u) =>
          selectedRemoveIds.includes(u.id)
        );
        for (const unit of removedUnits) {
          batch.delete(doc(db, 'imei_units', unit.id));
        }

        batch.update(doc(db, 'products', selectedProduct.id), {
          stockCount: Math.max(0, selectedProduct.stockCount - removedUnits.length),
          updatedAt: now,
        });

        batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
          ownerId: uid,
          action: 'stock_adjust',
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          unitId: removedUnits.length === 1 ? removedUnits[0].id : '',
          imei:
            removedUnits.length === 1
              ? removedUnits[0].imei
              : `${removedUnits.length} IMEIs`,
          previousStatus: 'in_stock',
          newStatus: 'removed',
          quantityDelta: -removedUnits.length,
          reason: cleanReason,
          lotCode: '',
          currency: 'LAK',
          originalCost: selectedProduct.costPrice * removedUnits.length,
          exchangeRate: 1,
          costLak: selectedProduct.costPrice * removedUnits.length,
          createdAt: now,
        });

        await batch.commit();
      } else {
        // Status change
        const unit = unsoldProductUnits.find((u) => u.id === selectedUnitId);
        if (!unit) {
          setError('ກະລຸນາເລືອກເລກ IMEI ທີ່ຕ້ອງການປ່ຽນສະຖານະ');
          setSaving(false);
          return;
        }
        if (unit.status === nextStatus) {
          setError('ເຄື່ອງນີ້ຢູ່ໃນສະຖານະດັ່ງກ່າວແລ້ວ');
          setSaving(false);
          return;
        }

        const batch = writeBatch(db);
        batch.update(doc(db, 'imei_units', unit.id), {
          status: nextStatus,
          statusNote: cleanReason,
          updatedAt: now,
        });

        const wasInStock = unit.status === 'in_stock';
        const willBeInStock = nextStatus === 'in_stock';
        const delta = (willBeInStock ? 1 : 0) - (wasInStock ? 1 : 0);

        if (delta !== 0) {
          batch.update(doc(db, 'products', selectedProduct.id), {
            stockCount: Math.max(0, selectedProduct.stockCount + delta),
            updatedAt: now,
          });
        }

        batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
          ownerId: uid,
          action:
            nextStatus === 'warranty_claim' || unit.status === 'warranty_claim'
              ? 'warranty_claim'
              : 'status_change',
          productId: selectedProduct.id,
          productName: selectedProduct.name,
          unitId: unit.id,
          imei: unit.imei,
          previousStatus: unit.status,
          newStatus: nextStatus,
          quantityDelta: delta,
          reason: cleanReason,
          lotCode: unit.lotCode || '',
          currency: unit.costCurrency || 'LAK',
          originalCost: unit.originalUnitCost ?? unit.costPrice,
          exchangeRate: unit.exchangeRate ?? 1,
          costLak: unit.costPrice,
          createdAt: now,
        });

        await batch.commit();
      }

      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      onClose();
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.WRITE, 'stock_audit_logs'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ປັບຍອດສະຕັອກ"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-yellow-500/15 text-yellow-600 dark:text-yellow-400">
              <ClipboardEdit className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                ປັບຍອດສະຕັອກ (Stock Adjustment)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ບັນທຶກເຫດຜົນ ແລະ ປະຫວັດ Audit Log ອັດຕະໂນມັດ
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
          {/* Product Selector */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              ເລືອກລຸ້ນສິນຄ້າ
            </label>
            <select
              value={selectedProduct?.id || ''}
              onChange={(e) => {
                setProductId(e.target.value);
                setSelectedRemoveIds([]);
                setSelectedUnitId('');
              }}
              className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-slate-100"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.storage} · {p.color}) — ພ້ອມຂາຍ {p.stockCount}
                </option>
              ))}
            </select>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 sm:gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setAdjustType('status')}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold leading-tight transition-colors cursor-pointer ${
                adjustType === 'status'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              ປ່ຽນສະຖານະ
            </button>
            <button
              type="button"
              onClick={() => setAdjustType('add')}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                adjustType === 'add'
                  ? 'bg-white dark:bg-slate-900 text-[#22C55E] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <PlusCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">ເພີ່ມຍອດ</span>
            </button>
            <button
              type="button"
              onClick={() => setAdjustType('remove')}
              className={`min-h-[40px] min-w-0 px-1.5 sm:px-2 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                adjustType === 'remove'
                  ? 'bg-white dark:bg-slate-900 text-[#EF4444] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <MinusCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">ຕັດຍອດອອກ</span>
            </button>
          </div>

          {/* Mode Body */}
          {adjustType === 'status' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ເລືອກເຄື່ອງ (IMEI)
                </label>
                {unsoldProductUnits.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center">
                    ບໍ່ມີເຄື່ອງທີ່ຍັງບໍ່ຂາຍໃນລຸ້ນນີ້
                  </p>
                ) : (
                  <select
                    value={selectedUnitId}
                    onChange={(e) => setSelectedUnitId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- ເລືອກເລກ IMEI --</option>
                    {unsoldProductUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.imei} ({getImeiStatusMeta(u.status).label})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  ສະຖານະໃໝ່
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'in_stock', label: 'ພ້ອມຂາຍ' },
                      { id: 'reserved', label: 'ຈອງ' },
                      { id: 'warranty_claim', label: 'ສົ່ງເຄລມ' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setNextStatus(st.id)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        nextStatus === st.id
                          ? 'bg-blue-500 text-white border-blue-500'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {adjustType === 'add' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  IMEI ທີ່ເພີ່ມເຂົ້າ ({addedImeis.length})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addDraftImei(generateSampleImei())}
                    className="text-xs text-slate-500 hover:text-blue-500 cursor-pointer"
                  >
                    + IMEI ທົດສອບ
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ScanBarcode className="h-3.5 w-3.5" />
                    ສະແກນ
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={imeiDraft}
                  onChange={(e) => setImeiDraft(e.target.value)}
                  placeholder="ພິມເລກ IMEI ທີ່ພົບເກີນ / ເພີ່ມໃໝ່..."
                  className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:font-sans"
                />
                <button
                  type="button"
                  onClick={() => {
                    const res = addDraftImei(imeiDraft);
                    if (!res.ok) setError(res.message);
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                >
                  ເພີ່ມ
                </button>
              </div>
              {addedImeis.length > 0 && (
                <div className="max-h-32 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  {addedImeis.map((code) => (
                    <div key={code} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-mono-num text-slate-800 dark:text-slate-200">{code}</span>
                      <button
                        type="button"
                        onClick={() => setAddedImeis((p) => p.filter((x) => x !== code))}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {adjustType === 'remove' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                ເລືອກ IMEI ພ້ອມຂາຍທີ່ຈະຕັດຍອດ ({selectedRemoveIds.length} ເຄື່ອງ)
              </label>
              {inStockProductUnits.length === 0 ? (
                <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center">
                  ບໍ່ມີເຄື່ອງສະຖານະພ້ອມຂາຍໃຫ້ຕັດຍອດ
                </p>
              ) : (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  {inStockProductUnits.map((unit) => {
                    const checked = selectedRemoveIds.includes(unit.id);
                    return (
                      <label
                        key={unit.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <span className="font-mono-num text-slate-800 dark:text-slate-200">
                          {unit.imei}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedRemoveIds((prev) =>
                              checked
                                ? prev.filter((id) => id !== unit.id)
                                : [...prev, unit.id]
                            )
                          }
                          className="h-4 w-4 accent-red-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Mandatory Reason Input + Quick Presets */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ເຫດຜົນການປັບຍອດ / ປ່ຽນສະຖານະ *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={VALIDATION_CONSTRAINTS.REASON_MAX}
              placeholder="ພິມເຫດຜົນລະອຽດ..."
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
            disabled={saving}
            className="w-full min-h-[48px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="h-5 w-5" />
            {saving ? 'ກຳລັງບັນທຶກ...' : 'ຢືນຢັນການປັບຍອດ & ບັນທຶກ Audit Log'}
          </button>
        </form>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="restock"
        onClose={() => setScannerOpen(false)}
        onScanResult={addDraftImei}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
      />
    </div>
  );
}
