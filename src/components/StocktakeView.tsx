import { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  History,
  Plus,
  RotateCcw,
  Save,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import type { ImeiUnit, ShopSettings, StocktakeSession } from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, getFriendlyFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { formatDateTime, getImeiStatusMeta } from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface StocktakeViewProps {
  uid: string;
  imeiUnits: ImeiUnit[];
  sessions: StocktakeSession[];
  settings: ShopSettings;
}

export function StocktakeView({
  uid,
  imeiUnits,
  sessions,
  settings,
}: StocktakeViewProps) {
  const [scannedList, setScannedList] = useState<string[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [includeReserved, setIncludeReserved] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'missing' | 'matched' | 'surplus'>('missing');
  const [note, setNote] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const expectedUnits = useMemo(() => {
    return imeiUnits.filter((u) =>
      includeReserved ? u.status === 'in_stock' || u.status === 'reserved' : u.status === 'in_stock'
    );
  }, [imeiUnits, includeReserved]);

  const expectedMap = useMemo(() => {
    const map = new Map<string, ImeiUnit>();
    for (const u of expectedUnits) {
      map.set(u.imei.toLowerCase(), u);
    }
    return map;
  }, [expectedUnits]);

  const allUnitsMap = useMemo(() => {
    const map = new Map<string, ImeiUnit>();
    for (const u of imeiUnits) {
      map.set(u.imei.toLowerCase(), u);
    }
    return map;
  }, [imeiUnits]);

  const scannedSet = useMemo(
    () => new Set(scannedList.map((s) => s.toLowerCase())),
    [scannedList]
  );

  const matchedUnits = useMemo(
    () => expectedUnits.filter((u) => scannedSet.has(u.imei.toLowerCase())),
    [expectedUnits, scannedSet]
  );

  const missingUnits = useMemo(
    () => expectedUnits.filter((u) => !scannedSet.has(u.imei.toLowerCase())),
    [expectedUnits, scannedSet]
  );

  const surplusItems = useMemo(() => {
    return scannedList
      .filter((code) => !expectedMap.has(code.toLowerCase()))
      .map((code) => ({
        imei: code,
        existingUnit: allUnitsMap.get(code.toLowerCase()) || null,
      }));
  }, [scannedList, expectedMap, allUnitsMap]);

  const recordScannedCode = (rawCode: string): { ok: boolean; message: string } => {
    const clean = rawCode.trim();
    if (!clean) return { ok: false, message: 'ກະລຸນາປ້ອນເລກ IMEI' };

    if (scannedSet.has(clean.toLowerCase())) {
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'error',
      });
      const msg = `ສະແກນຊ້ຳ: IMEI ${clean} ຖືກນັບໄປແລ້ວ`;
      setBanner({ type: 'warn', text: msg });
      return { ok: false, message: msg };
    }

    setScannedList((prev) => [clean, ...prev]);

    const expected = expectedMap.get(clean.toLowerCase());
    if (expected) {
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      const msg = `ກົງກັນ: ${expected.productName} (${expected.imei})`;
      setBanner({ type: 'ok', text: msg });
      return { ok: true, message: msg };
    }

    const otherUnit = allUnitsMap.get(clean.toLowerCase());
    triggerScanFeedback({
      hapticEnabled: settings.hapticEnabled,
      soundEnabled: settings.soundEnabled,
      type: 'error',
    });
    const msg = otherUnit
      ? `ເກີນ / ສະຖານະຜິດປົກກະຕິ: ${clean} ຢູ່ໃນສະຖານະ "${getImeiStatusMeta(otherUnit.status).label}"`
      : `ເກີນ / ບໍ່ພົບໃນລະບົບ: ${clean}`;
    setBanner({ type: 'err', text: msg });
    return { ok: false, message: msg };
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    recordScannedCode(manualInput);
    setManualInput('');
  };

  const removeSurplus = (imeiCode: string) => {
    setScannedList((prev) => prev.filter((c) => c.toLowerCase() !== imeiCode.toLowerCase()));
  };

  const handleSaveSession = async () => {
    if (saving) return;
    setSaving(true);
    const sessionId = makeSafeId('stktk');
    const cleanNote =
      note.trim().slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX) ||
      `ກວດນັບສະຕັອກ ${matchedUnits.length}/${expectedUnits.length} ເຄື່ອງ`;

    try {
      await setDoc(doc(db, 'stocktake_sessions', sessionId), {
        ownerId: uid,
        totalExpected: expectedUnits.length,
        matchedCount: matchedUnits.length,
        missingCount: missingUnits.length,
        surplusCount: surplusItems.length,
        missingImeis: missingUnits
          .slice(0, VALIDATION_CONSTRAINTS.STOCKTAKE_LIST_MAX)
          .map((u) => `${u.imei} · ${u.productName}`.slice(0, 120)),
        surplusImeis: surplusItems
          .slice(0, VALIDATION_CONSTRAINTS.STOCKTAKE_LIST_MAX)
          .map((s) =>
            s.existingUnit
              ? `${s.imei} (${getImeiStatusMeta(s.existingUnit.status).label})`.slice(0, 120)
              : `${s.imei} (ບໍ່ພົບໃນລະບົບ)`.slice(0, 120)
          ),
        note: cleanNote,
        createdAt: serverTimestamp(),
      });
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      setBanner({ type: 'ok', text: 'ບັນທຶກຜົນການກວດນັບສະຕັອກລົງ Firestore ສຳເລັດແລ້ວ' });
      setNote('');
    } catch (err) {
      setBanner({
        type: 'err',
        text: getFriendlyFirestoreError(err, OperationType.CREATE, `stocktake_sessions/${sessionId}`),
      });
    } finally {
      setSaving(false);
    }
  };

  const progressPct =
    expectedUnits.length > 0 ? Math.round((matchedUnits.length / expectedUnits.length) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Scanner & Control Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[var(--brand-text)]" />
              ໂໝດກວດນັບສະຕັອກຕົວຈິງ (Stocktake)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ສະແກນ IMEI ເຄື່ອງໜ້າຮ້ານທັງໝົດ ເພື່ອທຽບກັບຍອດໃນລະບົບແບບ Real-time
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer mr-1">
              <input
                type="checkbox"
                checked={includeReserved}
                onChange={(e) => setIncludeReserved(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
              ລວມເຄື່ອງຈອງ
            </label>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <ScanBarcode className="h-4 w-4" />
              ເປີດກ້ອງສະແກນຕໍ່ເນື່ອງ
            </button>
            <button
              type="button"
              onClick={() => {
                setScannedList([]);
                setBanner(null);
              }}
              disabled={scannedList.length === 0}
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ເລີ່ມນັບໃໝ່
            </button>
          </div>
        </div>

        {/* Manual / USB Barcode Input */}
        <form onSubmit={handleManualAdd} className="flex gap-2">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="ຍິງບາໂຄດ ຫຼື ພິມເລກ IMEI ແລ້ວກົດ Enter ເພື່ອກວດນັບ..."
            className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 sm:px-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            ກວດນັບ
          </button>
        </form>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              ຄວາມຄືບໜ້າການກວດນັບ ({matchedUnits.length} / {expectedUnits.length} ເຄື່ອງ)
            </span>
            <span className="font-bold tabular-nums text-[#22C55E]">{progressPct}%</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#22C55E] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {banner && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 ${
              banner.type === 'ok'
                ? 'bg-green-500/12 text-[#22C55E]'
                : banner.type === 'warn'
                ? 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400'
                : 'bg-red-500/12 text-[#EF4444]'
            }`}
          >
            {banner.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        )}
      </div>

      {/* 3 Reconciliation Metric Cards */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setActiveFilter('matched')}
          className={`min-w-0 rounded-2xl p-2.5 sm:p-4 border text-left transition-colors cursor-pointer ${
            activeFilter === 'matched'
              ? 'bg-green-500/10 border-[#22C55E]'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">ກົງກັນ (Matched)</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold tabular-nums text-[#22C55E]">
            {matchedUnits.length}
          </p>
          <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 leading-tight">ພົບຕົວຈິງກົງກັບລະບົບ</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveFilter('missing')}
          className={`min-w-0 rounded-2xl p-2.5 sm:p-4 border text-left transition-colors cursor-pointer ${
            activeFilter === 'missing'
              ? 'bg-red-500/10 border-[#EF4444]'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">ຂາດ (Missing)</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold tabular-nums text-[#EF4444]">
            {missingUnits.length}
          </p>
          <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 leading-tight">ຍັງບໍ່ທັນໄດ້ສະແກນ</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveFilter('surplus')}
          className={`min-w-0 rounded-2xl p-2.5 sm:p-4 border text-left transition-colors cursor-pointer ${
            activeFilter === 'surplus'
              ? 'bg-orange-500/10 border-[#F97316]'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">ເກີນ (Surplus)</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold tabular-nums text-[#F97316]">
            {surplusItems.length}
          </p>
          <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 leading-tight">ບໍ່ຢູ່ໃນຍອດພ້ອມຂາຍ</p>
        </button>
      </div>

      {/* Live Comparison Detail List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {activeFilter === 'matched'
              ? `ລາຍການທີ່ກົງກັນ (${matchedUnits.length})`
              : activeFilter === 'missing'
              ? `ລາຍການທີ່ຍັງຂາດ (${missingUnits.length})`
              : `ລາຍການທີ່ເກີນ / ຜິດປົກກະຕິ (${surplusItems.length})`}
          </h4>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
          {activeFilter === 'matched' &&
            (matchedUnits.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                ຍັງບໍ່ມີເຄື່ອງທີ່ສະແກນກົງກັນ
              </p>
            ) : (
              matchedUnits.map((u) => (
                <div key={u.id} className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-100 break-all">
                      {u.imei}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{u.productName}</p>
                  </div>
                  <span className="text-xs font-bold text-[#22C55E] shrink-0 whitespace-nowrap">ກົງກັນ ✓</span>
                </div>
              ))
            ))}

          {activeFilter === 'missing' &&
            (missingUnits.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#22C55E] font-semibold">
                ຄົບທຸກເຄື່ອງແລ້ວ! ບໍ່ມີສິນຄ້າຂາດ
              </p>
            ) : (
              missingUnits.map((u) => (
                <div key={u.id} className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-100 break-all">
                      {u.imei}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {u.productName} · {getImeiStatusMeta(u.status).label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => recordScannedCode(u.imei)}
                    className="min-h-[34px] px-2.5 sm:px-3 shrink-0 whitespace-nowrap rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-green-500/15 hover:text-[#22C55E] text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer"
                  >
                    ຢືນຢັນພົບແລ້ວ
                  </button>
                </div>
              ))
            ))}

          {activeFilter === 'surplus' &&
            (surplusItems.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                ບໍ່ພົບເຄື່ອງເກີນ ຫຼື ຜິດປົກກະຕິ
              </p>
            ) : (
              surplusItems.map((item) => (
                <div key={item.imei} className="px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-mono-num font-bold text-[#F97316] break-all">{item.imei}</p>
                    <p className="text-xs text-slate-500 break-words">
                      {item.existingUnit
                        ? `${item.existingUnit.productName} · ສະຖານະໃນລະບົບ: ${
                            getImeiStatusMeta(item.existingUnit.status).label
                          }`
                        : 'ບໍ່ພົບເລກ IMEI ນີ້ໃນຖານຂໍ້ມູນ'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSurplus(item.imei)}
                    className="min-h-[34px] min-w-[34px] shrink-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                    aria-label="ລຶບອອກ"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            ))}
        </div>

        {/* Save Report Footer */}
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={VALIDATION_CONSTRAINTS.NOTE_MAX}
            placeholder="ໝາຍເຫດຮອບກວດນັບ (ເຊັ່ນ: ກວດນັບປະຈຳອາທິດ ຕູ້ໂຊໜ້າຮ້ານ)..."
            className="flex-1 min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 text-xs"
          />
          <button
            type="button"
            disabled={saving || expectedUnits.length === 0}
            onClick={handleSaveSession}
            className="min-h-[42px] px-4 rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {saving ? 'ກຳລັງບັນທຶກ...' : 'ບັນທຶກຜົນກວດນັບ'}
          </button>
        </div>
      </div>

      {/* Past Stocktake History */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <History className="h-4 w-4 text-slate-400" />
            ປະຫວັດຮອບກວດນັບສະຕັອກ ({sessions.length})
          </h4>
        </div>

        {sessions.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            ຍັງບໍ່ມີປະຫວັດການບັນທຶກຮອບກວດນັບສະຕັອກ
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {sessions.slice(0, 10).map((s) => (
              <div
                key={s.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{s.note}</p>
                  <p className="text-slate-500 font-mono-num">{formatDateTime(s.createdAt)}</p>
                </div>
                <div className="flex items-center gap-4 tabular-nums font-bold">
                  <span className="text-[#22C55E]">ກົງ {s.matchedCount}</span>
                  <span className="text-[#EF4444]">ຂາດ {s.missingCount}</span>
                  <span className="text-[#F97316]">ເກີນ {s.surplusCount}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="pos"
        availableUnits={missingUnits}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        onClose={() => setScannerOpen(false)}
        onScanResult={recordScannedCode}
      />
    </div>
  );
}
