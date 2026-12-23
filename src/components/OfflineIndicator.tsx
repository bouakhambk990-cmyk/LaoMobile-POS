import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] lg:top-auto lg:bottom-5 left-3 right-3 sm:left-4 sm:right-auto z-50 flex items-center justify-center sm:justify-start gap-2 rounded-xl bg-amber-500 text-white px-3.5 py-2 text-xs font-bold shadow-lg"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>ໂໝດອອບໄລນ໌ — ບໍ່ມີອິນເຕີເນັດ, ກຳລັງໃຊ້ຂໍ້ມູນທີ່ບັນທຶກໄວ້</span>
    </div>
  );
}
