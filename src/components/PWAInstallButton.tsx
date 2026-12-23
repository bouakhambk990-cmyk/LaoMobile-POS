import { useState } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header' | 'settings';
}

export function PWAInstallButton({ variant = 'settings' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  // Already running as an installed standalone PWA
  if (isInstalled) {
    if (variant !== 'settings') return null;
    return (
      <div className="rounded-xl bg-green-500/10 border border-green-500/20 px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-[#22C55E]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>ແອັບ ໃຫຍ່ໂມບາຍ ຖືກຕິດຕັ້ງໃສ່ອຸປະກອນນີ້ແລ້ວ</span>
      </div>
    );
  }

  // On sidebar/header, show when Chromium installable OR on iOS Safari
  if ((variant === 'sidebar' || variant === 'header') && !isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] border border-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className="truncate">ຕິດຕັ້ງແອັບ</span>
        </button>
      )}

      {variant === 'header' && (
        <button
          type="button"
          onClick={handleClick}
          className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          aria-label="ຕິດຕັ້ງແອັບ"
          title="ຕິດຕັ້ງແອັບ ໃຫຍ່ໂມບາຍ"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">ຕິດຕັ້ງແອັບ</span>
        </button>
      )}

      {variant === 'settings' && (
        <div className="rounded-xl bg-[var(--brand-soft)] dark:bg-[var(--brand-soft)] border border-[var(--brand-primary)]/20 p-3.5 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <img
              src="/brand-logo.png"
              alt="ໃຫຍ່ໂມບາຍ"
              className="h-10 w-10 rounded-full object-cover shrink-0 ring-1 ring-[#E3B85B]/75"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                ຕິດຕັ້ງເປັນແອັບ (PWA)
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                {isIOS
                  ? 'ເພີ່ມໄວ້ໜ້າຈໍຫຼັກ iPhone/iPad ເພື່ອເປີດໃຊ້ງານໄວແບບເຕັມຈໍ'
                  : 'ຕິດຕັ້ງໃສ່ໂທລະສັບ Android ຫຼື ຄອມພິວເຕີ (Chrome/Edge) ເພື່ອເປີດໃຊ້ໄວ'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClick}
            className="w-full min-h-[42px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4 shrink-0" />
            {isInstallable
              ? 'ຕິດຕັ້ງແອັບ ໃຫຍ່ໂມບາຍ ທັນທີ'
              : isIOS
              ? 'ເບິ່ງວິທີຕິດຕັ້ງສຳລັບ iPhone / Safari'
              : 'ວິທີຕິດຕັ້ງແອັບໃສ່ອຸປະກອນນີ້'}
          </button>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ວິທີຕິດຕັ້ງແອັບ"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe sm:pb-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand-logo.png"
                  alt="ໃຫຍ່ໂມບາຍ"
                  className="h-10 w-10 rounded-full object-cover shrink-0 ring-1 ring-[#E3B85B]/75"
                />
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {isIOS ? 'ວິທີຕິດຕັ້ງເທິງ iPhone / iPad' : 'ວິທີຕິດຕັ້ງແອັບ ໃຫຍ່ໂມບາຍ'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="ປິດ"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-[var(--brand-soft-hover)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                    <Share className="h-4 w-4" />
                  </div>
                  <p className="leading-relaxed">
                    <strong>1.</strong> ກົດປຸ່ມ <strong>Share (ແບ່ງປັນ)</strong> ຢູ່ແຖບດ້ານລຸ່ມຂອງ Safari
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-green-500/15 text-[#22C55E] flex items-center justify-center shrink-0">
                    <PlusSquare className="h-4 w-4" />
                  </div>
                  <p className="leading-relaxed">
                    <strong>2.</strong> ເລື່ອນລົງແລ້ວກົດ <strong>Add to Home Screen</strong> (ເພີ່ມໃສ່ໜ້າຈໍຫຼັກ)
                  </p>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  ຫຼັງຈາກນັ້ນທ່ານຈະເຫັນໄອຄອນ ໃຫຍ່ໂມບາຍ ຢູ່ໜ້າຈໍຫຼັກ ແລະ ເປີດໃຊ້ງານໄດ້ແບບເຕັມຈໍ.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 space-y-1.5">
                  <p>
                    <strong>• Android (Chrome):</strong> ກົດເມນູ <strong>⋮</strong> ມຸມຂວາເທິງ → ເລືອກ{' '}
                    <strong>Install app</strong> ຫຼື <strong>Add to Home screen</strong>
                  </p>
                  <p>
                    <strong>• ຄອມພິວເຕີ (Chrome / Edge):</strong> ກົດໄອຄອນຕິດຕັ້ງຢູ່ດ້ານຂວາຂອງຊ່ອງ URL ເພື່ອຕິດຕັ້ງແອັບ.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              ເຂົ້າໃຈແລ້ວ
            </button>
          </div>
        </div>
      )}
    </>
  );
}
