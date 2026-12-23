import { useState } from 'react';
import { Delete, ShieldCheck, X } from 'lucide-react';
import { triggerScanFeedback } from '../lib/feedback';

interface OwnerPinModalProps {
  isOpen: boolean;
  correctPin: string;
  hapticEnabled: boolean;
  soundEnabled: boolean;
  title?: string;
  subtitle?: string;
  onSuccess: () => void;
  onClose: () => void;
}

export function OwnerPinModal({
  isOpen,
  correctPin,
  hapticEnabled,
  soundEnabled,
  title = 'ປົດລັອກສິດເຈົ້າຂອງຮ້ານ',
  subtitle = 'ປ້ອນລະຫັດ PIN ເຈົ້າຂອງຮ້ານເພື່ອເບິ່ງຕົ້ນທຶນ-ກຳໄລ ແລະ ຈັດການບິນ Void',
  onSuccess,
  onClose,
}: OwnerPinModalProps) {
  const [entered, setEntered] = useState('');
  const [error, setError] = useState(false);

  if (!isOpen) return null;

  const targetLength = correctPin.length || 4;

  const verifyPin = (candidate: string) => {
    if (candidate === correctPin) {
      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' });
      setEntered('');
      setError(false);
      onSuccess();
    } else {
      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'error' });
      setError(true);
      setTimeout(() => {
        setEntered('');
        setError(false);
      }, 420);
    }
  };

  const handleDigit = (digit: string) => {
    if (entered.length >= targetLength) return;
    const next = entered + digit;
    setEntered(next);
    setError(false);
    if (next.length === targetLength) {
      setTimeout(() => verifyPin(next), 80);
    }
  };

  const handleBackspace = () => {
    setEntered((prev) => prev.slice(0, -1));
    setError(false);
  };

  const handleCancel = () => {
    setEntered('');
    setError(false);
    onClose();
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/12 text-[#3B82F6] shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* PIN Dots */}
        <div className={`flex items-center justify-center gap-3.5 py-2 ${error ? 'animate-shake' : ''}`}>
          {Array.from({ length: targetLength }).map((_, idx) => {
            const filled = idx < entered.length;
            return (
              <div
                key={idx}
                className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                  error
                    ? 'bg-red-500 scale-110'
                    : filled
                    ? 'bg-[#3B82F6] scale-110'
                    : 'bg-slate-200 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>

        {error ? (
          <p className="text-center text-xs font-semibold text-red-500 -mt-2">
            ລະຫັດ PIN ເຈົ້າຂອງຮ້ານບໍ່ຖືກຕ້ອງ
          </p>
        ) : correctPin === '1234' ? (
          <p className="text-center text-[11px] text-slate-400 -mt-2">
            PIN ເລີ່ມຕົ້ນ: 1234 (ປ່ຽນໄດ້ໃນຕັ້ງຄ່າ)
          </p>
        ) : null}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {keys.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => handleDigit(k)}
              className="min-h-[52px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-lg font-bold font-mono-num text-slate-900 dark:text-white transition-all cursor-pointer"
            >
              {k}
            </button>
          ))}
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[52px] rounded-2xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            ຍົກເລີກ
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="min-h-[52px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-lg font-bold font-mono-num text-slate-900 dark:text-white transition-all cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="min-h-[52px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
            aria-label="ລຶບ"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
