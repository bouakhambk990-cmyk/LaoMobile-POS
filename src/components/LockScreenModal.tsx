import { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { triggerScanFeedback } from '../lib/feedback';

interface LockScreenModalProps {
  isLocked: boolean;
  shopName: string;
  correctPin: string;
  hapticEnabled: boolean;
  soundEnabled: boolean;
  onUnlock: () => void;
  onSignOut: () => void;
}

function getDigitFromKeyboardEvent(e: KeyboardEvent): string | null {
  if (/^[0-9]$/.test(e.key)) return e.key;
  const codeMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  return codeMatch ? codeMatch[1] : null;
}

export function LockScreenModal({
  isLocked,
  shopName,
  correctPin,
  hapticEnabled,
  soundEnabled,
  onUnlock,
  onSignOut,
}: LockScreenModalProps) {
  const [entered, setEntered] = useState('');
  const [errorShake, setErrorShake] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const enteredRef = useRef('');
  const errorShakeRef = useRef(false);
  const keyFlashTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const verifyTimerRef = useRef<number | null>(null);

  const pinLength = Math.max(4, correctPin.length);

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
    errorShakeRef.current = false;
    setErrorShake(false);
  }, []);

  const verifyPin = useCallback(
    (candidate: string) => {
      if (candidate === correctPin) {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' });
        resetPin();
        onUnlock();
      } else {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'error' });
        errorShakeRef.current = true;
        setErrorShake(true);
        if (errorTimerRef.current !== null) {
          window.clearTimeout(errorTimerRef.current);
        }
        errorTimerRef.current = window.setTimeout(() => {
          errorShakeRef.current = false;
          setErrorShake(false);
          enteredRef.current = '';
          setEntered('');
          errorTimerRef.current = null;
        }, 420);
      }
    },
    [correctPin, hapticEnabled, onUnlock, resetPin, soundEnabled]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (errorShakeRef.current) return;
      if (enteredRef.current.length >= pinLength) return;

      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });
      flashKey(digit);

      const next = enteredRef.current + digit;
      enteredRef.current = next;
      setEntered(next);

      if (next.length === pinLength) {
        if (verifyTimerRef.current !== null) {
          window.clearTimeout(verifyTimerRef.current);
        }
        verifyTimerRef.current = window.setTimeout(() => {
          verifyTimerRef.current = null;
          verifyPin(next);
        }, 90);
      }
    },
    [flashKey, hapticEnabled, pinLength, soundEnabled, verifyPin]
  );

  const handleBackspace = useCallback(() => {
    if (errorShakeRef.current) return;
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
  }, [flashKey, hapticEnabled, soundEnabled]);

  useEffect(() => {
    if (!isLocked) {
      clearTimers();
      enteredRef.current = '';
      errorShakeRef.current = false;
      setEntered('');
      setErrorShake(false);
      setActiveKey(null);
      return;
    }

    // Move keyboard focus into the lock screen so keystrokes never leak into background inputs
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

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
        if (enteredRef.current.length === pinLength && !errorShakeRef.current) {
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
        if (enteredRef.current.length > 0 || errorShakeRef.current) {
          triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });
          resetPin();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearTimers();
    };
  }, [clearTimers, handleBackspace, handleDigit, hapticEnabled, isLocked, pinLength, resetPin, soundEnabled, verifyPin]);

  if (!isLocked) return null;

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  const digitBtnClass = (digit: string) =>
    `h-14 rounded-2xl border text-xl font-semibold font-mono-num transition-all duration-100 cursor-pointer ${
      activeKey === digit
        ? 'scale-95 bg-[var(--brand-primary)] border-[#54ADC6] text-white shadow-[0_0_12px_rgba(84,173,198,0.45)]'
        : 'bg-slate-900 border-slate-800 text-white hover:bg-slate-800 active:scale-95'
    }`;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      data-pin-lock="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-6 focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-label="ໜ້າຈໍຖືກລັອກເພື່ອຄວາມປອດໄພ"
    >
      <div className="w-full max-w-xs text-center">
        <div className="relative mx-auto mb-4 h-20 w-20">
          <img
            src="/brand-logo.png"
            alt={shopName}
            className="h-20 w-20 rounded-full object-cover shadow-lg shadow-black/40 ring-2 ring-[#E3B85B]"
          />
          <div className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-[#112B49] border-2 border-[#E3B85B]/70 flex items-center justify-center text-[#54ADC6]">
            <Lock className="h-3.5 w-3.5" />
          </div>
        </div>
        <h2 className="text-lg font-bold text-[#E3B85B]">{shopName}</h2>
        <p className="mt-1 text-xs text-slate-400">
          ກະລຸນາໃສ່ລະຫັດ PIN ເພື່ອປົດລັອກລະບົບ (ຄ່າເລີ່ມຕົ້ນ: 1234)
        </p>

        {/* PIN Indicators */}
        <div
          className={`mt-7 flex items-center justify-center gap-3.5 ${
            errorShake ? 'animate-shake' : ''
          }`}
        >
          {Array.from({ length: pinLength }).map((_, idx) => {
            const filled = idx < entered.length;
            return (
              <div
                key={idx}
                className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                  errorShake
                    ? 'bg-red-500 scale-110'
                    : filled
                    ? 'bg-[#54ADC6] scale-110 shadow-[0_0_8px_rgba(84,173,198,0.6)]'
                    : 'bg-slate-700'
                }`}
              />
            );
          })}
        </div>

        {/* Keypad */}
        <div className="mt-8 grid grid-cols-3 gap-3">
          {keys.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className={digitBtnClass(digit)}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={onSignOut}
            className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800/70 flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors cursor-pointer"
            title="ອອກຈາກລະບົບ"
            aria-label="ອອກຈາກລະບົບ"
          >
            <LogOut className="h-5 w-5" />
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
            className={`h-14 rounded-2xl border flex items-center justify-center transition-all duration-100 cursor-pointer ${
              activeKey === 'backspace'
                ? 'scale-95 bg-[var(--brand-primary)] border-[#54ADC6] text-white'
                : 'bg-slate-900/50 border-slate-800/70 text-slate-300 hover:bg-slate-800 active:scale-95'
            }`}
            aria-label="ລຶບຕົວເລກ"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <p className="hidden sm:block mt-4 text-[11px] text-slate-400">
          ຄີບອດ: 0-9 · Backspace ລຶບ · Enter ຢືນຢັນ · Esc ລ້າງ
        </p>

        <div className="mt-3 sm:mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-green-500" />
          <span>ປ້ອງກັນຂໍ້ມູນຄັງສິນຄ້າ ແລະ ການເງິນອັດຕະໂນມັດ</span>
        </div>
      </div>
    </div>
  );
}
