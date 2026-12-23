import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  BatteryCharging,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileBadge2,
  History,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ImeiStatus,
  ImeiUnit,
  Product,
  ShopSettings,
  StockAuditLog,
} from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, getFriendlyFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import {
  formatDateTime,
  formatLAK,
  formatMoney,
  formatWarrantyExpiry,
  getAuditActionLabel,
  getConditionGradeLabel,
  getImeiStatusMeta,
} from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import type { WarrantyCardData } from './WarrantyCardModal';

interface ImeiWarrantyModalProps {
  isOpen: boolean;
  uid: string;
  initialUnit: ImeiUnit | null;
  imeiUnits: ImeiUnit[];
  products: Product[];
  auditLogs: StockAuditLog[];
  settings: ShopSettings;
  isOwnerMode: boolean;
  onRequestOwnerPin: () => void;
  onOpenWarrantyCard: (data: WarrantyCardData) => void;
  onClose: () => void;
}

export function ImeiWarrantyModal({
  isOpen,
  uid,
  initialUnit,
  imeiUnits,
  products,
  auditLogs,
  settings,
  isOwnerMode,
  onRequestOwnerPin,
  onOpenWarrantyCard,
  onClose,
}: ImeiWarrantyModalProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string>(initialUnit?.id || '');
  const [lookupQuery, setLookupQuery] = useState('');
  const [targetStatus, setTargetStatus] = useState<ImeiStatus | ''>('');
  const [reason, setReason] = useState('');
  // Reservation & Deposit fields
  const [reservedBy, setReservedBy] = useState('');
  const [reservedPhone, setReservedPhone] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [reservedUntil, setReservedUntil] = useState('');

  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const activeUnit = useMemo(() => {
    if (selectedUnitId) {
      return imeiUnits.find((u) => u.id === selectedUnitId) || initialUnit;
    }
    return initialUnit;
  }, [selectedUnitId, imeiUnits, initialUnit]);

  const activeProduct = useMemo(() => {
    if (!activeUnit) return null;
    return products.find((p) => p.id === activeUnit.productId) || null;
  }, [activeUnit, products]);

  const unitTimeline = useMemo(() => {
    if (!activeUnit) return [];
    return auditLogs.filter(
      (log) =>
        log.unitId === activeUnit.id ||
        (log.imei && log.imei.toLowerCase() === activeUnit.imei.toLowerCase())
    );
  }, [activeUnit, auditLogs]);

  const searchMatches = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    if (!q) return imeiUnits.slice(0, 12);
    return imeiUnits
      .filter(
        (u) =>
          u.imei.toLowerCase().includes(q) ||
          u.productName.toLowerCase().includes(q) ||
          (u.lotCode && u.lotCode.toLowerCase().includes(q)) ||
          (u.reservedBy && u.reservedBy.toLowerCase().includes(q)) ||
          (u.sellerName && u.sellerName.toLowerCase().includes(q))
      )
      .slice(0, 15);
  }, [imeiUnits, lookupQuery]);

  if (!isOpen) return null;

  const getAvailableTransitions = (unit: ImeiUnit): { status: ImeiStatus; label: string }[] => {
    const isSoldUnit = Boolean(unit.saleId);
    if (unit.status === 'in_stock') {
      return [
        { status: 'reserved', label: 'ຈອງ / ຮັບມັດຈຳເຄື່ອງ' },
        { status: 'warranty_claim', label: 'ສົ່ງເຄລມ / ສ້ອມແປງ' },
      ];
    }
    if (unit.status === 'reserved') {
      return [
        { status: 'in_stock', label: 'ຍົກເລີກຈອງ (ກັບເປັນພ້ອມຂາຍ)' },
        { status: 'warranty_claim', label: 'ສົ່ງເຄລມ / ສ້ອມແປງ' },
      ];
    }
    if (unit.status === 'warranty_claim') {
      if (isSoldUnit) {
        return [{ status: 'sold', label: 'ປິດເຄລມ (ສົ່ງຄືນລູກຄ້າແລ້ວ)' }];
      }
      return [{ status: 'in_stock', label: 'ປິດເຄລມ (ກັບເຂົ້າສະຕັອກພ້ອມຂາຍ)' }];
    }
    // status === 'sold'
    return [{ status: 'warranty_claim', label: 'ຮັບເຄື່ອງເຄລມປະກັນຈາກລູກຄ້າ' }];
  };

  const handleApplyTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUnit || !targetStatus || saving) return;

    const cleanReason = reason.trim().slice(0, VALIDATION_CONSTRAINTS.REASON_MAX);
    const cleanReservedBy = reservedBy.trim().slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX);
    const cleanReservedPhone = reservedPhone.trim().slice(0, VALIDATION_CONSTRAINTS.PHONE_MAX);
    const parsedDeposit = Math.max(0, Math.round(Number(depositAmount) || 0));
    const cleanReservedUntil = reservedUntil.trim().slice(0, 20);

    if (targetStatus === 'reserved' && !cleanReservedBy) {
      setError('ກະລຸນາລະບຸຊື່ລູກຄ້າທີ່ຈອງ / ມັດຈຳເຄື່ອງ');
      return;
    }

    const finalNote =
      cleanReason ||
      (targetStatus === 'reserved'
        ? `ຈອງໂດຍ ${cleanReservedBy} · ມັດຈຳ ${formatLAK(parsedDeposit)}`
        : '');

    if (!finalNote) {
      setError('ກະລຸນາລະບຸເຫດຜົນ ຫຼື ອາການທີ່ແຈ້ງເຄລມ');
      return;
    }

    setError('');
    setSaving(true);

    const now = serverTimestamp();
    const batch = writeBatch(db);
    const isSoldUnit = Boolean(activeUnit.saleId);

    if (isSoldUnit) {
      batch.update(doc(db, 'imei_units', activeUnit.id), {
        status: targetStatus,
        statusNote: finalNote.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
        updatedAt: now,
      });
    } else if (targetStatus === 'reserved') {
      batch.update(doc(db, 'imei_units', activeUnit.id), {
        status: 'reserved',
        statusNote: finalNote.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
        reservedBy: cleanReservedBy,
        reservedPhone: cleanReservedPhone,
        depositAmount: parsedDeposit,
        reservedUntil: cleanReservedUntil,
        updatedAt: now,
      });
    } else {
      batch.update(doc(db, 'imei_units', activeUnit.id), {
        status: targetStatus,
        statusNote: finalNote.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
        reservedBy: '',
        reservedPhone: '',
        depositAmount: 0,
        reservedUntil: '',
        updatedAt: now,
      });
    }

    // Calculate sellable stockCount delta (only in_stock counts toward sellable stock)
    const wasInStock = activeUnit.status === 'in_stock';
    const willBeInStock = targetStatus === 'in_stock';
    const quantityDelta = (willBeInStock ? 1 : 0) - (wasInStock ? 1 : 0);

    if (quantityDelta !== 0 && activeProduct) {
      batch.update(doc(db, 'products', activeProduct.id), {
        stockCount: Math.max(0, activeProduct.stockCount + quantityDelta),
        updatedAt: now,
      });
    }

    const isClaimAction =
      targetStatus === 'warranty_claim' || activeUnit.status === 'warranty_claim';
    const isBookingAction = targetStatus === 'reserved' || activeUnit.status === 'reserved';

    const logId = makeSafeId('audit');
    batch.set(doc(db, 'stock_audit_logs', logId), {
      ownerId: uid,
      action: isClaimAction
        ? 'warranty_claim'
        : isBookingAction
        ? 'booking'
        : 'status_change',
      productId: activeUnit.productId,
      productName: activeUnit.productName,
      unitId: activeUnit.id,
      imei: activeUnit.imei,
      previousStatus: activeUnit.status,
      newStatus: targetStatus,
      quantityDelta,
      reason: finalNote.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
      lotCode: activeUnit.lotCode || '',
      currency: activeUnit.costCurrency || 'LAK',
      originalCost: activeUnit.originalUnitCost ?? activeUnit.costPrice,
      exchangeRate: activeUnit.exchangeRate ?? 1,
      costLak: activeUnit.costPrice,
      createdAt: now,
    });

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      setTargetStatus('');
      setReason('');
      setReservedBy('');
      setReservedPhone('');
      setDepositAmount('');
      setReservedUntil('');
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.WRITE, `imei_units/${activeUnit.id}`));
    } finally {
      setSaving(false);
    }
  };

  const statusMeta = activeUnit ? getImeiStatusMeta(activeUnit.status) : null;
  const transitions = activeUnit ? getAvailableTransitions(activeUnit) : [];
  const isUsed = activeUnit?.conditionType === 'used_trade_in';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ກວດສອບປະຫວັດຮັບປະກັນ ແລະ ເຄລມ IMEI"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                ປະຫວັດຮັບປະກັນ · ຈອງມັດຈຳ · ເຄລມ IMEI
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ກວດສະພາບເຄື່ອງ, ອອກໃບຮັບປະກັນ PNG/PDF ແລະ ບັນທຶກການຈອງ/ເຄລມ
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

        <div className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-5">
          {/* Direct IMEI Lookup Mode (if no unit selected yet) */}
          {!activeUnit ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder="ພິມເລກ IMEI, ຊື່ລູກຄ້າຈອງ, ລະຫັດລັອດ ຫຼື ຊື່ລຸ້ນ..."
                  className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 pl-10 pr-4 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {searchMatches.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  ບໍ່ພົບເລກ IMEI ໃນລະບົບ
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {searchMatches.map((unit) => {
                    const meta = getImeiStatusMeta(unit.status);
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => setSelectedUnitId(unit.id)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-100">
                            {unit.imei}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {unit.productName}
                            {unit.conditionType === 'used_trade_in'
                              ? ` · ມືສອງ (ແບັດ ${unit.batteryHealth ?? '-'}%)`
                              : ''}
                            {unit.status === 'reserved' && unit.reservedBy
                              ? ` · ຈອງໂດຍ ${unit.reservedBy}`
                              : ''}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Selected IMEI Summary Card */}
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeUnit.productName}
                      {activeProduct ? ` · ${activeProduct.storage} · ${activeProduct.color}` : ''}
                    </p>
                    <p className="mt-0.5 text-lg font-mono-num font-bold text-slate-900 dark:text-white break-all">
                      {activeUnit.imei}
                    </p>
                  </div>
                  {statusMeta && (
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 ${statusMeta.bgClass} ${statusMeta.textClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  )}
                </div>

                {/* Generate Warranty / Deposit Card Action */}
                <button
                  type="button"
                  onClick={() =>
                    onOpenWarrantyCard({
                      unit: activeUnit,
                      product: activeProduct,
                      customerName: activeUnit.reservedBy,
                      customerPhone: activeUnit.reservedPhone,
                      invoiceId: activeUnit.saleId,
                    })
                  }
                  className="w-full min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-white hover:opacity-90 text-white dark:text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                >
                  <FileBadge2 className="h-4 w-4" />
                  {activeUnit.status === 'reserved'
                    ? 'ສ້າງໃບຢັ້ງຢືນການຈອງ / ມັດຈຳ (PNG / PDF)'
                    : 'ສ້າງໃບຮັບປະກັນພ້ອມເລກ IMEI (PNG / PDF)'}
                </button>

                {/* Lot Cost & Warranty Grid */}
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      ຕົ້ນທຶນລັອດ ({activeUnit.lotCode || 'ມາດຕະຖານ'})
                    </span>
                    {isOwnerMode ? (
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatLAK(activeUnit.costPrice)}
                        {activeUnit.costCurrency &&
                          activeUnit.costCurrency !== 'LAK' &&
                          activeUnit.originalUnitCost !== undefined && (
                            <span className="text-slate-500 font-normal">
                              {' '}
                              ({formatMoney(activeUnit.originalUnitCost, activeUnit.costCurrency)})
                            </span>
                          )}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={onRequestOwnerPin}
                        className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
                      >
                        <Lock className="h-3 w-3" />
                        ສະເພາະເຈົ້າຂອງ (ໃສ່ PIN)
                      </button>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      ການຮັບປະກັນ ({activeUnit.warrantyMonths ?? 12} ເດືອນ)
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatWarrantyExpiry(
                        activeUnit.createdAt,
                        activeUnit.warrantyMonths ?? 12
                      )}
                    </span>
                  </div>
                </div>

                {/* Reservation / Deposit Details Box */}
                {activeUnit.status === 'reserved' && (
                  <div className="rounded-xl bg-[var(--brand-soft)] border border-[var(--brand-primary)]/20 p-3 space-y-1.5 text-xs">
                    <p className="font-bold text-[var(--brand-text)] flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5" />
                      ຂໍ້ມູນການຈອງ & ມັດຈຳ
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-slate-500">ຜູ້ຈອງ: </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {activeUnit.reservedBy || '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">ເບີໂທ: </span>
                        <span className="font-mono-num text-slate-900 dark:text-slate-100">
                          {activeUnit.reservedPhone || '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">ມັດຈຳແລ້ວ: </span>
                        <span className="font-bold tabular-nums text-[var(--brand-text)]">
                          {formatLAK(activeUnit.depositAmount || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">ຄ້າງຊຳລະ: </span>
                        <span className="font-bold tabular-nums text-[#F97316]">
                          {formatLAK(
                            Math.max(0, activeUnit.sellPrice - (activeUnit.depositAmount || 0))
                          )}
                        </span>
                      </div>
                    </div>
                    {activeUnit.reservedUntil && (
                      <p className="text-[11px] text-slate-500">
                        ກຳນົດມາຮັບເຄື່ອງ: {activeUnit.reservedUntil}
                      </p>
                    )}
                  </div>
                )}

                {/* Used / Trade-in Inspection & Seller Box */}
                {isUsed && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs">
                    <div className="flex items-start gap-3">
                      {activeUnit.tradeInPhotoUrl && (
                        <img
                          src={activeUnit.tradeInPhotoUrl}
                          alt="ຮູບຕົວຈິງເຄື່ອງມືສອງ"
                          className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <BatteryCharging className="h-3.5 w-3.5 text-[#22C55E]" />
                          ເຄື່ອງມືສອງ / Trade-in · ແບັດ {activeUnit.batteryHealth ?? '-'}%
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">
                          {getConditionGradeLabel(activeUnit.conditionGrade)}
                        </p>
                        {activeUnit.conditionNotes && (
                          <p className="text-slate-500">{activeUnit.conditionNotes}</p>
                        )}
                      </div>
                    </div>
                    {activeUnit.sellerName && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold">
                          <UserCheck className="h-3 w-3 text-[var(--brand-text)]" />
                          ຜູ້ຂາຍ: {activeUnit.sellerName}
                        </span>
                        {activeUnit.sellerPhone && <span>ໂທ: {activeUnit.sellerPhone}</span>}
                        {activeUnit.sellerIdCard && <span>ບັດ: {activeUnit.sellerIdCard}</span>}
                      </div>
                    )}
                  </div>
                )}

                {activeUnit.statusNote && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold">ບັນທຶກຫຼ້າສຸດ: </span>
                    {activeUnit.statusNote}
                  </div>
                )}

                {!initialUnit && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUnitId('');
                      setTargetStatus('');
                      setReason('');
                    }}
                    className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
                  >
                    ← ຄົ້ນຫາເລກ IMEI ອື່ນ
                  </button>
                )}
              </div>

              {/* Lifecycle, Booking/Deposit & Warranty Action Form */}
              <form onSubmit={handleApplyTransition} className="space-y-3">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Wrench className="h-3.5 w-3.5 text-blue-500" />
                  ປ່ຽນສະຖານະ · ຈອງມັດຈຳ · ບັນທຶກການສົ່ງເຄລມ
                </p>

                <div className="flex flex-wrap gap-2">
                  {transitions.map((t) => {
                    const active = targetStatus === t.status;
                    return (
                      <button
                        key={t.status}
                        type="button"
                        onClick={() => {
                          setTargetStatus(t.status);
                          setError('');
                        }}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-500 text-white border-blue-500'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {targetStatus && (
                  <div className="space-y-2.5 pt-1">
                    {targetStatus === 'reserved' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-blue-500/5 border border-[var(--brand-primary)]/20 p-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            ຊື່ລູກຄ້າທີ່ຈອງ *
                          </label>
                          <input
                            type="text"
                            value={reservedBy}
                            onChange={(e) => setReservedBy(e.target.value)}
                            maxLength={VALIDATION_CONSTRAINTS.CUSTOMER_MAX}
                            placeholder="ຊື່ຜູ້ຈອງ"
                            className="w-full min-h-[40px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            ເບີໂທຕິດຕໍ່
                          </label>
                          <input
                            type="text"
                            value={reservedPhone}
                            onChange={(e) => setReservedPhone(e.target.value)}
                            maxLength={VALIDATION_CONSTRAINTS.PHONE_MAX}
                            placeholder="020 XXXX XXXX"
                            className="w-full min-h-[40px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            ຍອດເງິນມັດຈຳ (₭)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={depositAmount}
                            onChange={(e) => setDepositAmount(e.target.value)}
                            placeholder="1000000"
                            className="w-full min-h-[40px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            ກຳນົດມາຮັບເຄື່ອງ
                          </label>
                          <input
                            type="date"
                            value={reservedUntil}
                            onChange={(e) => setReservedUntil(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs font-mono-num"
                          />
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={VALIDATION_CONSTRAINTS.REASON_MAX}
                      placeholder={
                        targetStatus === 'warranty_claim'
                          ? 'ລະບຸອາການສົ່ງເຄລມ / ສູນສ້ອມ (ເຊັ່ນ: ໜ້າຈໍເປັນເສັ້ນ, ແບັດເສື່ອມ)...'
                          : targetStatus === 'reserved'
                          ? 'ໝາຍເຫດການຈອງເພີ່ມເຕີມ (ທາງເລືອກ)...'
                          : 'ລະບຸເຫດຜົນການປ່ຽນສະຖານະ...'
                      }
                      className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {error && (
                      <p className="text-xs text-red-500 font-medium">{error}</p>
                    )}
                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full min-h-[44px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {saving ? 'ກຳລັງບັນທຶກ...' : 'ຢືນຢັນການອັບເດດສະຖານະ'}
                    </button>
                  </div>
                )}
              </form>

              {/* Chronological Warranty & Movement Audit Timeline */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-slate-400" />
                    ປະຫວັດຮັບປະກັນ ແລະ ການເຄື່ອນໄຫວ ({unitTimeline.length})
                  </span>
                </div>

                {unitTimeline.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-500">
                    ຍັງບໍ່ມີປະຫວັດເຄລມ ຫຼື ການປ່ຽນສະຖານະສຳລັບເຄື່ອງນີ້ (ຮັບເຂົ້າເມື່ອ{' '}
                    {formatDateTime(activeUnit.createdAt)})
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {unitTimeline.map((log) => (
                      <div key={log.id} className="p-3 bg-white dark:bg-slate-900 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                            {log.action === 'warranty_claim' ? (
                              <ShieldAlert className="h-3.5 w-3.5 text-yellow-500" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 text-blue-500" />
                            )}
                            {getAuditActionLabel(log.action)}
                          </span>
                          <span className="font-mono-num text-[11px] text-slate-400">
                            {formatDateTime(log.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {log.reason}
                        </p>
                        {log.previousStatus && log.newStatus && (
                          <p className="text-[11px] text-slate-400">
                            {getImeiStatusMeta(log.previousStatus).label} →{' '}
                            <span className="font-semibold text-slate-600 dark:text-slate-200">
                              {getImeiStatusMeta(log.newStatus).label}
                            </span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
