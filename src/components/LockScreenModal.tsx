import { useState } from 'react';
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

  if (!isLocked) return null;

  const pinLength = Math.max(4, correctPin.length);

  const handleDigit = (digit: string) => {
    if (entered.length >= pinLength) return;
    triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });

    const next = entered + digit;
    setEntered(next);

    if (next.length === pinLength) {
      if (next === correctPin) {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' });
        setEntered('');
        onUnlock();
      } else {
        triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'error' });
        setErrorShake(true);
        window.setTimeout(() => {
          setErrorShake(false);
          setEntered('');
        }, 420);
      }
    }
  };

  const handleBackspace = () => {
    if (!entered) return;
    triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'tap' });
    setEntered((prev) => prev.slice(0, -1));
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-6"
      role="dialog"
      aria-modal="true"
      aria-label="ໜ້າຈໍຖືກລັອກເພື່ອຄວາມປອດໄພ"
    >
      <div className="w-full max-w-xs text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-400 border border-blue-500/30">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-white">{shopName}</h2>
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
                    ? 'bg-blue-500 scale-110'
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
              className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-semibold font-mono-num text-white hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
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
            className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-semibold font-mono-num text-white hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800/70 flex items-center justify-center text-slate-300 hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
            aria-label="ລຶບຕົວເລກ"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-green-500" />
          <span>ປ້ອງກັນຂໍ້ມູນຄັງສິນຄ້າ ແລະ ການເງິນອັດຕະໂນມັດ</span>
        </div>
      </div>
    </div>
  );
}
