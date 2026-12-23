import { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ImeiUnit } from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { triggerScanFeedback } from '../lib/feedback';
import { formatLAK, generateSampleImei } from '../lib/format';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  mode: 'pos' | 'restock';
  onClose: () => void;
  onScanResult: (code: string) => { ok: boolean; message: string };
  availableUnits?: ImeiUnit[];
  hapticEnabled: boolean;
  soundEnabled: boolean;
}

export function BarcodeScannerModal({
  isOpen,
  mode,
  onClose,
  onScanResult,
  availableUnits = [],
  hapticEnabled,
  soundEnabled,
}: BarcodeScannerModalProps) {
  const [inputMode, setInputMode] = useState<'camera' | 'manual'>('camera');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [cameraError, setCameraError] = useState<string>('');
  const [manualValue, setManualValue] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ ok: boolean; message: string } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastCodeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const containerId = 'yaimobile-barcode-reader';

  const handleDetectedCode = (rawCode: string) => {
    const cleaned = rawCode.trim().replace(/\s+/g, '');
    if (!cleaned) return;

    const now = Date.now();
    if (lastCodeRef.current.code === cleaned && now - lastCodeRef.current.time < 1800) {
      return;
    }
    lastCodeRef.current = { code: cleaned, time: now };

    if (
      cleaned.length < VALIDATION_CONSTRAINTS.IMEI_MIN ||
      cleaned.length > VALIDATION_CONSTRAINTS.IMEI_MAX ||
      !VALIDATION_CONSTRAINTS.IMEI_REGEX.test(cleaned)
    ) {
      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'error' });
      setFeedbackBanner({
        ok: false,
        message: 'ຮູບແບບ IMEI/Barcode ບໍ່ຖືກຕ້ອງ (6-32 ຕົວອັກສອນ/ຕົວເລກ)',
      });
      return;
    }

    const result = onScanResult(cleaned);
    triggerScanFeedback({
      hapticEnabled,
      soundEnabled,
      type: result.ok ? 'success' : 'error',
    });
    setFeedbackBanner(result);

    if (result.ok) {
      setManualValue('');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setFeedbackBanner(null);
      setManualValue('');
      setCameraError('');
      return;
    }

    if (inputMode !== 'camera') {
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      setCameraStatus('starting');
      setCameraError('');

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('ອຸປະກອນນີ້ບໍ່ຮອງຮັບການເປີດກ້ອງ ກະລຸນາໃຊ້ຊ່ອງປ້ອນດ້ວຍມື');
        }

        const html5QrCode = new Html5Qrcode(containerId);
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 250, height: 110 },
          },
          (decodedText) => {
            if (!cancelled) {
              handleDetectedCode(decodedText);
            }
          },
          () => {
            // Normal per-frame scan miss
          }
        );

        if (!cancelled) {
          setCameraStatus('active');
        }
      } catch (err) {
        if (!cancelled) {
          setCameraStatus('unavailable');
          setCameraError(
            err instanceof Error
              ? 'ບໍ່ສາມາດເຂົ້າເຖິງກ້ອງໄດ້ (ສາມາດພິມ ຫຼື ຄົ້ນຫາເລກ IMEI ດ້ານລຸ່ມໄດ້ທັນທີ)'
              : 'ບໍ່ສາມາດເປີດກ້ອງໄດ້'
          );
        }
      }
    };

    const timer = window.setTimeout(startCamera, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        instance
          .stop()
          .then(() => instance.clear())
          .catch(() => {
            try {
              instance.clear();
            } catch {
              // Ignore cleanup error
            }
          });
      }
      setCameraStatus('idle');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, inputMode]);

  const matchingUnits = useMemo(() => {
    if (mode !== 'pos') return [];
    const q = manualValue.trim().toLowerCase();
    const inStock = availableUnits.filter((u) => u.status === 'in_stock');
    if (!q) return inStock.slice(0, 6);
    return inStock
      .filter(
        (u) =>
          u.imei.toLowerCase().includes(q) ||
          u.productName.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [availableUnits, manualValue, mode]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ສະແກນ Barcode ຫຼື IMEI"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500 text-white">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {mode === 'pos' ? 'ສະແກນ IMEI ເພື່ອຂາຍອອກ' : 'ສະແກນ IMEI ຮັບສິນຄ້າເຂົ້າ'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ຮອງຮັບກ້ອງສະແກນ Barcode ພ້ອມລະບົບສັ່ນເຕືອນ ແລະ ປ້ອນດ້ວຍມື
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="ປິດໜ້າຕ່າງສະແກນ"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setInputMode('camera')}
              className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                inputMode === 'camera'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Camera className="h-4 w-4" />
              ກ້ອງສະແກນ
            </button>
            <button
              type="button"
              onClick={() => setInputMode('manual')}
              className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                inputMode === 'manual'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Keyboard className="h-4 w-4" />
              ປ້ອນດ້ວຍມື (Fallback)
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Feedback Banner */}
          {feedbackBanner && (
            <div
              className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium border ${
                feedbackBanner.ok
                  ? 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20'
                  : 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{feedbackBanner.message}</span>
            </div>
          )}

          {/* Camera Viewfinder */}
          {inputMode === 'camera' && (
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 min-h-[210px] flex items-center justify-center">
              <div id={containerId} className="w-full" />

              {cameraStatus === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-300 text-sm">
                  <Camera className="h-7 w-7 mb-2 text-blue-400" />
                  <span>ກຳລັງເປີດກ້ອງສະແກນ...</span>
                </div>
              )}

              {cameraStatus === 'unavailable' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900 text-slate-300">
                  <CameraOff className="h-8 w-8 mb-2.5 text-orange-400" />
                  <p className="text-sm font-medium text-white">ກ້ອງບໍ່ພ້ອມໃຊ້ງານ</p>
                  <p className="mt-1 text-xs text-slate-400 max-w-xs">{cameraError}</p>
                </div>
              )}

              {cameraStatus === 'active' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-64 h-28 border-2 border-blue-400/90 rounded-xl shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                </div>
              )}
            </div>
          )}

          {/* Always-accessible Manual Input Fallback */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleDetectedCode(manualValue);
            }}
            className="space-y-2.5"
          >
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {mode === 'pos'
                ? 'ປ້ອນ ຫຼື ຄົ້ນຫາເລກ IMEI ດ້ວຍມື (ກໍລະນີກ້ອງສະແກນບໍ່ໄດ້)'
                : 'ປ້ອນເລກ IMEI / Barcode 15 ຫຼັກ ດ້ວຍມື'}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value)}
                  placeholder="ຕົວຢ່າງ: 358912041122334"
                  maxLength={VALIDATION_CONSTRAINTS.IMEI_MAX}
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 pl-10 pr-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-blue-500 hover:bg-[var(--brand-primary-hover)] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ຢືນຢັນ
              </button>
            </div>
          </form>

          {/* Contextual Quick Helper */}
          {mode === 'pos' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>ເລກ IMEI ພ້ອມຂາຍໃນຄັງ (ກົດເພື່ອເພີ່ມເຂົ້າກະຕ່າ)</span>
                <span className="tabular-nums">{matchingUnits.length} ລາຍການ</span>
              </div>
              {matchingUnits.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-500">
                  ບໍ່ພົບເລກ IMEI ທີ່ກົງກັບຄຳຄົ້ນຫາ
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {matchingUnits.map((unit) => (
                    <button
                      key={unit.id}
                      type="button"
                      onClick={() => handleDetectedCode(unit.imei)}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {unit.productName}
                        </div>
                        <div className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                          IMEI: {unit.imei}
                        </div>
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-green-600 dark:text-green-400 whitespace-nowrap shrink-0">
                        {formatLAK(unit.sellPrice)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === 'restock' && (
            <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-3.5 py-3">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                ທົດສອບສະແກນເລກ IMEI 15 ຫຼັກ ແບບດ່ວນ
              </span>
              <button
                type="button"
                onClick={() => handleDetectedCode(generateSampleImei())}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-[var(--brand-text)] hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                ສ້າງ IMEI ທົດສອບ
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
