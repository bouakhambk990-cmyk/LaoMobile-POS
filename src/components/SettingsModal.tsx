import { useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Lock, Shield, Smartphone, Trash2, Volume2, X } from 'lucide-react';
import type { ShopSettings } from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, getFriendlyFirestoreError, OperationType } from '../lib/firebase';
import { triggerScanFeedback } from '../lib/feedback';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  isOpen: boolean;
  uid: string;
  settings: ShopSettings;
  onClose: () => void;
  onLockNow: () => void;
  onOpenDataReset: () => void;
}

export function SettingsModal({
  isOpen,
  uid,
  settings,
  onClose,
  onLockNow,
  onOpenDataReset,
}: SettingsModalProps) {
  const [shopName, setShopName] = useState(settings.shopName);
  const [pinCode, setPinCode] = useState(settings.pinCode);
  const [autoLockMinutes, setAutoLockMinutes] = useState(settings.autoLockMinutes);
  const [hapticEnabled, setHapticEnabled] = useState(settings.hapticEnabled);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanName = shopName.trim().slice(0, VALIDATION_CONSTRAINTS.SHOP_NAME_MAX);
    const cleanPin = pinCode.trim();
    if (!cleanName) {
      setError('ກະລຸນາປ້ອນຊື່ຮ້ານ');
      return;
    }
    if (!VALIDATION_CONSTRAINTS.PIN_REGEX.test(cleanPin)) {
      setError('ລະຫັດ PIN ຕ້ອງເປັນຕົວເລກ 4 ຫາ 6 ຫຼັກ');
      return;
    }

    setSaving(true);
    try {
      await updateDoc(doc(db, 'shop_settings', uid), {
        shopName: cleanName,
        pinCode: cleanPin,
        autoLockMinutes: Math.max(1, Math.min(60, Math.round(autoLockMinutes))),
        hapticEnabled,
        soundEnabled,
        updatedAt: serverTimestamp(),
      });
      triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' });
      onClose();
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.UPDATE, `shop_settings/${uid}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shield className="h-5 w-5 text-blue-500 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              ຕັ້ງຄ່າຄວາມປອດໄພ & ການສະແກນ
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
          <PWAInstallButton variant="settings" />

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              ຊື່ຮ້ານຂາຍໂທລະສັບ
            </label>
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              maxLength={VALIDATION_CONSTRAINTS.SHOP_NAME_MAX}
              className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                ລະຫັດ PIN ລັອກໜ້າຈໍ (4-6 ຫຼັກ)
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                ລັອກອັດຕະໂນມັດ (Session Timeout)
              </label>
              <select
                value={autoLockMinutes}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value={1}>1 ນາທີ (ທົດສອບ)</option>
                <option value={5}>5 ນາທີ (ແນະນຳ)</option>
                <option value={10}>10 ນາທີ</option>
                <option value={15}>15 ນາທີ</option>
                <option value={30}>30 ນາທີ</option>
              </select>
            </div>
          </div>

          {/* Haptic & Audio Feedback Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
              <span className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                <Smartphone className="h-4 w-4 text-blue-500" />
                ສັ່ນເຕືອນເມື່ອສະແກນສຳເລັດ (Haptic)
              </span>
              <input
                type="checkbox"
                checked={hapticEnabled}
                onChange={(e) => setHapticEnabled(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
              <span className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                <Volume2 className="h-4 w-4 text-blue-500" />
                ສຽງສັນຍານສັ້ນເມື່ອສະແກນສຳເລັດ
              </span>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
            </label>

            <button
              type="button"
              onClick={() =>
                triggerScanFeedback({ hapticEnabled, soundEnabled, type: 'success' })
              }
              className="text-xs font-medium text-[var(--brand-text)] hover:underline cursor-pointer"
            >
              ທົດສອບສຽງສັນຍານ & ການສັ່ນເຕືອນ
            </button>
          </div>

          {error && (
            <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2 text-xs">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onLockNow();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              ລັອກທັນທີ
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? 'ກຳລັງບັນທຶກ...' : 'ບັນທຶກການຕັ້ງຄ່າ'}
            </button>
          </div>

          {/* Dedicated Data Reset Section (Separate from App Cache) */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-bold text-[#EF4444]">
              ຈັດການຂໍ້ມູນການຂາຍ ແລະ ປະຫວັດ (ແຍກຈາກການເຄຍ Cache)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              ລຶບບິນຂາຍ, Audit Log, ປະຫວັດຄືນ/Void, ຂໍ້ມູນທົດສອບ ແລະ ຣີເຊັດສະຖານະ IMEI (ຕ້ອງໃສ່ PIN ເຈົ້າຂອງ + Export ສຳຮອງກ່ອນໄດ້).
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDataReset();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 text-[#EF4444] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              ລ້າງຂໍ້ມູນຍອດຂາຍ ແລະ ປະຫວັດການເຄື່ອນໄຫວ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
