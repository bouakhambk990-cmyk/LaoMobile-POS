import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  DatabaseBackup,
  FileJson,
  FileSpreadsheet,
  RefreshCcw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ImeiUnit,
  Product,
  StockAuditLog,
  StocktakeSession,
  TransactionRecord,
} from '../types';
import {
  executeShopDataReset,
  exportBackupCsv,
  exportBackupJson,
  isDemoProduct,
  isDemoTransaction,
  type ResetScope,
  type ResetSummary,
} from '../lib/dataReset';
import { getFriendlyFirestoreError, OperationType } from '../lib/firebase';

interface DataResetModalProps {
  isOpen: boolean;
  uid: string;
  shopName: string;
  products: Product[];
  imeiUnits: ImeiUnit[];
  transactions: TransactionRecord[];
  auditLogs: StockAuditLog[];
  stocktakeSessions: StocktakeSession[];
  onClose: () => void;
  onResetComplete: (scope: ResetScope, summary: ResetSummary) => void;
}

const CONFIRM_KEYWORDS = ['RESET', 'ລ້າງຂໍ້ມູນ'];

export function DataResetModal({
  isOpen,
  uid,
  shopName,
  products,
  imeiUnits,
  transactions,
  auditLogs,
  stocktakeSessions,
  onClose,
  onResetComplete,
}: DataResetModalProps) {
  const [scope, setScope] = useState<ResetScope>('sales_history');
  const [step, setStep] = useState<'configure' | 'confirm'>('configure');
  const [confirmInput, setConfirmInput] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRunning) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isRunning, onClose]);

  const counts = useMemo(() => {
    const soldOrClaimWithSale = imeiUnits.filter(
      (u) => (u.status === 'sold' || u.status === 'warranty_claim') && u.saleId
    ).length;
    const demoProducts = products.filter(isDemoProduct).length;
    const demoTx = transactions.filter(isDemoTransaction).length;
    return {
      soldOrClaimWithSale,
      demoProducts,
      demoTx,
      hasDemo: demoProducts > 0 || demoTx > 0,
    };
  }, [imeiUnits, products, transactions]);

  if (!isOpen) return null;

  const snapshot = {
    products,
    imeiUnits,
    transactions,
    auditLogs,
    stocktakeSessions,
  };

  const handleBackupJson = () => {
    exportBackupJson(shopName, snapshot);
    setBackedUp(true);
  };

  const handleBackupCsv = () => {
    exportBackupCsv(snapshot);
    setBackedUp(true);
  };

  const isConfirmMatched = CONFIRM_KEYWORDS.some(
    (k) => confirmInput.trim().toUpperCase() === k.toUpperCase()
  );

  const handleExecute = async () => {
    if (!isConfirmMatched || isRunning) return;
    setErrorMsg('');
    setIsRunning(true);
    try {
      const summary = await executeShopDataReset(uid, scope);
      onResetComplete(scope, summary);
    } catch (err) {
      setErrorMsg(
        getFriendlyFirestoreError(err, OperationType.DELETE, 'transactions/audit_logs/imei_units')
      );
    } finally {
      setIsRunning(false);
    }
  };

  const scopeLabels: Record<ResetScope, string> = {
    sales_history: 'ລ້າງສະເພາະຍອດຂາຍ, ປະຫວັດ & ຣີເຊັດ IMEI ທີ່ຂາຍແລ້ວ',
    demo_only: 'ລ້າງສະເພາະຂໍ້ມູນທົດສອບ (Demo)',
    all_data: 'ລ້າງຂໍ້ມູນທັງໝົດ (ເປັນຄັງເປົ່າ)',
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ລ້າງຂໍ້ມູນຍອດຂາຍ ແລະ ປະຫວັດການເຄື່ອນໄຫວ"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-[#EF4444]">
              <ShieldAlert className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                ລ້າງຂໍ້ມູນຍອດຂາຍ ແລະ ປະຫວັດ
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {step === 'configure'
                  ? 'ຂັ້ນຕອນ 1/2 · ສຳຮອງຂໍ້ມູນ ແລະ ເລືອກຂອບເຂດ'
                  : 'ຂັ້ນຕອນ 2/2 · ຢືນຢັນຂັ້ນສຸດທ້າຍ'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            aria-label="ປິດ"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
          {/* Backup Export Block (always accessible before deleting) */}
          <div className="rounded-2xl bg-[var(--brand-soft)] border border-[var(--brand-primary)]/20 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--brand-text)] inline-flex items-center gap-1.5">
                <DatabaseBackup className="h-4 w-4 shrink-0" />
                ສຳຮອງຂໍ້ມູນກ່ອນລຶບ (ແນະນຳ)
              </span>
              {backedUp && (
                <span className="text-[11px] font-bold text-[#22C55E]">ດາວໂຫຼດແລ້ວ</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isRunning}
                onClick={handleBackupJson}
                className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[var(--brand-primary)] text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <FileJson className="h-4 w-4 text-[var(--brand-text)] shrink-0" />
                Export JSON
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={handleBackupCsv}
                className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[var(--brand-primary)] text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4 text-[#22C55E] shrink-0" />
                Export CSV
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              ບິນ {transactions.length} · Audit Log {auditLogs.length} · ກວດນັບ {stocktakeSessions.length} · IMEI {imeiUnits.length} · ລຸ້ນ {products.length}
            </p>
          </div>

          {step === 'configure' ? (
            <>
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  ເລືອກຂໍ້ມູນທີ່ຕ້ອງການລ້າງ (ແຍກຈາກການເຄຍ Cache ຂອງແອັບ)
                </p>

                {/* Option 1: Sales & History Reset + Reset sold IMEIs */}
                <button
                  type="button"
                  onClick={() => setScope('sales_history')}
                  className={`w-full text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
                    scope === 'sales_history'
                      ? 'border-[#EF4444] bg-red-500/8'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    ລ້າງຍອດຂາຍ, ປະຫວັດ & ຣີເຊັດ IMEI ທີ່ຂາຍແລ້ວ
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    ລຶບບິນຂາຍ/ຄືນ/Void ({transactions.length}), Audit Log ({auditLogs.length}), ປະຫວັດກວດນັບ ({stocktakeSessions.length}) ແລະ ຣີເຊັດ IMEI ທີ່ຂາຍແລ້ວ ({counts.soldOrClaimWithSale}) ກັບເປັນ “ພ້ອມຂາຍ” ພ້ອມຄຳນວນສະຕັອກຄືນ. ຍັງຮັກສາລາຍຊື່ລຸ້ນສິນຄ້າໄວ້.
                  </p>
                </button>

                {/* Option 2: Demo/Test Data Only */}
                <button
                  type="button"
                  disabled={!counts.hasDemo}
                  onClick={() => setScope('demo_only')}
                  className={`w-full text-left rounded-2xl border p-3.5 transition-colors ${
                    !counts.hasDemo
                      ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20'
                      : scope === 'demo_only'
                      ? 'border-[#D7A265] bg-[var(--brand-gold-soft)] cursor-pointer'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    ລ້າງສະເພາະຂໍ້ມູນທົດສອບ (Demo)
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {counts.hasDemo
                      ? `ພົບລຸ້ນທົດສອບ ${counts.demoProducts} ລຸ້ນ ແລະ ບິນຕົວຢ່າງ ${counts.demoTx} ບິນ. ຈະລຶບສະເພາະຊຸດທົດສອບ ໂດຍບໍ່ກະທົບສິນຄ້າທີ່ເຈົ້າຂອງຮ້ານເພີ່ມເອງ.`
                      : 'ບໍ່ພົບຂໍ້ມູນທົດສອບ (Demo) ໃນລະບົບແລ້ວ.'}
                  </p>
                </button>

                {/* Option 3: Full Wipe */}
                <button
                  type="button"
                  onClick={() => setScope('all_data')}
                  className={`w-full text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
                    scope === 'all_data'
                      ? 'border-[#EF4444] bg-red-500/8'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-bold text-[#EF4444]">
                    ລ້າງຂໍ້ມູນທັງໝົດ (ເລີ່ມຄັງໃໝ່ເປັນ 0)
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    ລຶບທັງບິນຂາຍ, ປະຫວັດເຄື່ອນໄຫວ, ກວດນັບ, IMEI ທັງໝົດ ({imeiUnits.length}) ແລະ ລຸ້ນສິນຄ້າທັງໝົດ ({products.length}) ໃນ Firestore ແລະ localStorage (ຮັກສາການຕັ້ງຄ່າຮ້ານ ແລະ ລະຫັດ PIN ໄວ້).
                  </p>
                </button>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  ຍົກເລີກ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmInput('');
                    setErrorMsg('');
                    setStep('confirm');
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-600 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  ຕໍ່ໄປ · ຢືນຢັນຂັ້ນຕອນທີ 2
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3.5 text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2.5 leading-relaxed">
                <AlertTriangle className="h-4 w-4 text-[#EF4444] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#EF4444]">
                    ການກະທຳນີ້ບໍ່ສາມາດຍ້ອນກັບໄດ້!
                  </p>
                  <p className="mt-0.5">
                    ຂອບເຂດທີ່ເລືອກ: <strong>{scopeLabels[scope]}</strong>
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  ພິມຄຳວ່າ{' '}
                  <span className="font-mono-num font-bold text-[#EF4444]">RESET</span>{' '}
                  ຫຼື{' '}
                  <span className="font-bold text-[#EF4444]">ລ້າງຂໍ້ມູນ</span>{' '}
                  ເພື່ອຢືນຢັນ:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isConfirmMatched && !isRunning) {
                      e.preventDefault();
                      handleExecute();
                    }
                  }}
                  placeholder="ພິມ RESET ຫຼື ລ້າງຂໍ້ມູນ"
                  className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3.5 text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                />
              </div>

              {errorMsg && (
                <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-semibold">
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setStep('configure')}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  ກັບຄືນ
                </button>
                <button
                  type="button"
                  disabled={!isConfirmMatched || isRunning}
                  onClick={handleExecute}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-600 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {isRunning ? (
                    <>
                      <RefreshCcw className="h-4 w-4 animate-spin shrink-0" />
                      ກຳລັງລ້າງຂໍ້ມູນ...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 shrink-0" />
                      ຢືນຢັນລ້າງຂໍ້ມູນທັນທີ
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
