import { useCallback, useEffect, useRef, useState } from 'react';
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

function getDigitFromKeyboardEvent(e: KeyboardEvent): string | null {
  if (/^[0-9]$/.test(e.key)) return e.key;
  const codeMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  return codeMatch ? codeMatch[1] : null;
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
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const enteredRef = useRef('');
  const errorRef = useRef(false);
  const keyFlashTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const verifyTimerRef = useRef<number | null>(null);

  const targetLength = correctPin.length || 4;

  const clearTimers = useCallback(() => {
    if (keyFlashTimerRef.current !== null) {
      window.clearTimeout(keyFlashTimerRef.current);
      keyFlashTimerRef.current = null;
    }
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    if (verifyTimerRef.current !== null) {
      window.clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
  }, []);

  const flashKey = useCallback((keyId: string) => {
    if (keyFlashTimerRef.current !== null) {
      window.clearTimeout(keyFlashTimerRef.current);
    }
    setActiveKey(keyId);
    keyFlashTimerRef.current = window.setTimeout(() => {
      setActiveKey(null);
      keyFlashTimerRef.current = null;
    }, 140);
  }, []);

  const resetPin = useCallback(() => {
    if (verifyTimerRef.current !== null) {
      window.clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
    enteredRef.current = '';
    setEntered('');
    errorRef.current = false;
    setError(false);
  }, []);

  const verifyPin = useCallback(
    (candidate: string) => {
      if (candidate === correctPin) {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' });
        resetPin();
        onSuccess();
      } else {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'error' });
        errorRef.current = true;
        setError(true);
        if (errorTimerRef.current !== null) {
          window.clearTimeout(errorTimerRef.current);
        }
        errorTimerRef.current = window.setTimeout(() => {
          enteredRef.current = '';
          setEntered('');
          errorRef.current = false;
          setError(false);
          errorTimerRef.current = null;
        }, 420);
      }
    },
    [correctPin, hapticEnabled, onSuccess, resetPin, soundEnabled]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (errorRef.current) return;
      if (enteredRef.current.length >= targetLength) return;

      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });
      flashKey(digit);

      const next = enteredRef.current + digit;
      enteredRef.current = next;
      setEntered(next);
      errorRef.current = false;
      setError(false);

      if (next.length === targetLength) {
        if (verifyTimerRef.current !== null) {
          window.clearTimeout(verifyTimerRef.current);
        }
        verifyTimerRef.current = window.setTimeout(() => {
          verifyTimerRef.current = null;
          verifyPin(next);
        }, 90);
      }
    },
    [flashKey, hapticEnabled, soundEnabled, targetLength, verifyPin]
  );

  const handleBackspace = useCallback(() => {
    if (errorRef.current) return;
    if (!enteredRef.current) return;
    if (verifyTimerRef.current !== null) {
      window.clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
    triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });
    flashKey('backspace');
    const next = enteredRef.current.slice(0, -1);
    enteredRef.current = next;
    setEntered(next);
    errorRef.current = false;
    setError(false);
  }, [flashKey, hapticEnabled, soundEnabled]);

  const handleCancel = useCallback(() => {
    clearTimers();
    resetPin();
    onClose();
  }, [clearTimers, onClose, resetPin]);

  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      enteredRef.current = '';
      errorRef.current = false;
      setEntered('');
      setError(false);
      setActiveKey(null);
      return;
    }

    // Move focus into the PIN modal so keystrokes never leak into background inputs
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // If the full-screen LockScreen is active above this modal, let it handle keys exclusively
      if (document.querySelector('[data-pin-lock="true"]')) return;

      const digit = getDigitFromKeyboardEvent(e);
      if (digit !== null) {
        if (e.repeat) return;
        e.preventDefault();
        handleDigit(digit);
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        if (e.repeat) return;
        e.preventDefault();
        if (enteredRef.current.length === targetLength && !errorRef.current) {
          if (verifyTimerRef.current !== null) {
            window.clearTimeout(verifyTimerRef.current);
            verifyTimerRef.current = null;
          }
          verifyPin(enteredRef.current);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (e.repeat) return;
        e.preventDefault();
        handleCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearTimers();
    };
  }, [clearTimers, handleBackspace, handleCancel, handleDigit, isOpen, targetLength, verifyPin]);

  if (!isOpen) return null;

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  const digitBtnClass = (digit: string) =>
    `min-h-[52px] rounded-2xl text-lg font-bold font-mono-num transition-all duration-100 cursor-pointer ${
      activeKey === digit
        ? 'scale-95 bg-[var(--brand-primary)] text-white shadow-sm'
        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-900 dark:text-white'
    }`;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
    >
      <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)] shrink-0">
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
            aria-label="ປິດ"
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
                    ? 'bg-[var(--brand-primary)] scale-110'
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
              className={digitBtnClass(k)}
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
            className={digitBtnClass('0')}
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className={`min-h-[52px] rounded-2xl flex items-center justify-center transition-all duration-100 cursor-pointer ${
              activeKey === 'backspace'
                ? 'scale-95 bg-[var(--brand-primary)] text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-600 dark:text-slate-300'
            }`}
            aria-label="ລຶບ"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <p className="hidden sm:block text-center text-[11px] text-slate-400">
          ຄີບອດ: 0-9 · Backspace ລຶບ · Enter ຢືນຢັນ · Esc ປິດ
        </p>
      </div>
    </div>
  );
}
