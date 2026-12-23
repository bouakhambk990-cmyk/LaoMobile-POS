import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  BarChart3,
  CheckCircle2,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  Package,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Sun,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  ImeiUnit,
  Product,
  ShopSettings,
  StockAuditLog,
  StocktakeSession,
  TransactionRecord,
} from './types';
import {
  auth,
  db,
  getFriendlyFirestoreError,
  googleProvider,
  OperationType,
} from './lib/firebase';
import { seedDemoShopData } from './lib/seed';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DashboardView } from './components/DashboardView';
import { PosView } from './components/PosView';
import { InventoryView } from './components/InventoryView';
import { ReportsView } from './components/ReportsView';
import { LockScreenModal } from './components/LockScreenModal';
import { OwnerPinModal } from './components/OwnerPinModal';
import { SettingsModal } from './components/SettingsModal';
import { DataResetModal } from './components/DataResetModal';
import { PrintablePdfReport } from './components/PrintablePdfReport';
import { WarrantyCardModal, type WarrantyCardData } from './components/WarrantyCardModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import type { ResetScope, ResetSummary } from './lib/dataReset';

const DEFAULT_SETTINGS: ShopSettings = {
  ownerId: '',
  shopName: 'ໃຫຍ່ໂມບາຍ',
  pinCode: '1234',
  autoLockMinutes: 5,
  hapticEnabled: true,
  soundEnabled: true,
  hasSeededDemo: false,
};

const NAV_ITEMS: { id: ActiveTab; label: string; mobileLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'ໜ້າຫຼັກ', mobileLabel: 'ໜ້າຫຼັກ', icon: LayoutDashboard },
  { id: 'pos', label: 'ໜ້າຂາຍ POS', mobileLabel: 'POS', icon: ShoppingCart },
  { id: 'inventory', label: 'ຄັງສິນຄ້າ', mobileLabel: 'ຄັງສິນຄ້າ', icon: Package },
  { id: 'reports', label: 'ລາຍງານ', mobileLabel: 'ລາຍງານ', icon: BarChart3 },
];

function MainApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('laomobile-theme') === 'dark';
  });

  const [products, setProducts] = useState<Product[]>([]);
  const [imeiUnits, setImeiUnits] = useState<ImeiUnit[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<StockAuditLog[]>([]);
  const [stocktakeSessions, setStocktakeSessions] = useState<StocktakeSession[]>([]);
  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SETTINGS);
  const [dataLoading, setDataLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);

  const [isLocked, setIsLocked] = useState(false);
  const [isOwnerMode, setIsOwnerMode] = useState(false);
  const [ownerPinModalOpen, setOwnerPinModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetPinOpen, setResetPinOpen] = useState(false);
  const [dataResetOpen, setDataResetOpen] = useState(false);
  const [resetBanner, setResetBanner] = useState<string | null>(null);
  const [systemError, setSystemError] = useState<string | null>(null);
  const [preselectedRestockId, setPreselectedRestockId] = useState<string | null>(null);
  const [warrantyCardData, setWarrantyCardData] = useState<WarrantyCardData | null>(null);
  const [printWarrantyCard, setPrintWarrantyCard] = useState<WarrantyCardData | null>(null);

  const pendingOwnerCallbackRef = useRef<(() => void) | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('laomobile-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('laomobile-theme', 'light');
    }
  }, [darkMode]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setProducts([]);
        setImeiUnits([]);
        setTransactions([]);
        setAuditLogs([]);
        setStocktakeSessions([]);
        setSettings(DEFAULT_SETTINGS);
        setIsLocked(false);
        setIsOwnerMode(false);
        setDataLoading(false);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time listeners (strictly gated on authReady && uid)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;
    setDataLoading(true);

    // 1. Shop Settings listener + lazy default initialization
    const settingsRef = doc(db, 'shop_settings', uid);
    const unsubSettings = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as ShopSettings;
          setSettings({
            ...data,
            shopName:
              !data.shopName || data.shopName === 'LaoMobile POS'
                ? 'ໃຫຍ່ໂມບາຍ'
                : data.shopName,
          });
        } else {
          const initial: ShopSettings = {
            ...DEFAULT_SETTINGS,
            ownerId: uid,
          };
          setSettings(initial);
          setDoc(settingsRef, {
            ...initial,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) =>
            setSystemError(getFriendlyFirestoreError(err, OperationType.CREATE, `shop_settings/${uid}`))
          );
        }
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.GET, `shop_settings/${uid}`));
      }
    );

    // 2. Products listener (scoped & bounded; sorted client-side to avoid composite index requirements)
    const productsQuery = query(
      collection(db, 'products'),
      where('ownerId', '==', uid),
      limit(120)
    );
    const unsubProducts = onSnapshot(
      productsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Product, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.updatedAt?.toMillis?.() ?? Date.now();
            const tb = b.updatedAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });
        setProducts(list);
        setDataLoading(false);
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.LIST, 'products'));
        setDataLoading(false);
      }
    );

    // 3. IMEI units listener (scoped & bounded)
    const imeiQuery = query(
      collection(db, 'imei_units'),
      where('ownerId', '==', uid),
      limit(300)
    );
    const unsubImeis = onSnapshot(
      imeiQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ImeiUnit, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });
        setImeiUnits(list);
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.LIST, 'imei_units'));
      }
    );

    // 4. Financial Transactions listener (scoped & bounded)
    const txQuery = query(
      collection(db, 'transactions'),
      where('ownerId', '==', uid),
      limit(150)
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TransactionRecord, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });
        setTransactions(list);
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.LIST, 'transactions'));
      }
    );

    // 5. Stock Audit Logs listener (scoped & bounded)
    const auditQuery = query(
      collection(db, 'stock_audit_logs'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const unsubAudit = onSnapshot(
      auditQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StockAuditLog, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });
        setAuditLogs(list);
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.LIST, 'stock_audit_logs'));
      }
    );

    // 6. Stocktake Sessions listener (scoped & bounded)
    const stocktakeQuery = query(
      collection(db, 'stocktake_sessions'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const unsubStocktake = onSnapshot(
      stocktakeQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StocktakeSession, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });
        setStocktakeSessions(list);
      },
      (error) => {
        setSystemError(getFriendlyFirestoreError(error, OperationType.LIST, 'stocktake_sessions'));
      }
    );

    return () => {
      unsubSettings();
      unsubProducts();
      unsubImeis();
      unsubTx();
      unsubAudit();
      unsubStocktake();
    };
  }, [authReady, uid]);

  // Clear warranty print state after browser print dialog completes
  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintWarrantyCard(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Auto-Lock Inactivity Timeout (5-10 min configurable)
  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }
    if (!uid || isLocked) return;
    const ms = Math.max(1, settings.autoLockMinutes || 5) * 60 * 1000;
    idleTimerRef.current = window.setTimeout(() => {
      setIsLocked(true);
      setIsOwnerMode(false);
    }, ms);
  }, [uid, isLocked, settings.autoLockMinutes]);

  useEffect(() => {
    if (!uid || isLocked) return;
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    resetIdleTimer();
    events.forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [uid, isLocked, resetIdleTimer]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'ບໍ່ສາມາດເຂົ້າສູ່ລະບົບໄດ້ ກະລຸນາລອງໃໝ່'
      );
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSeedDemo = async () => {
    if (!uid || isSeeding) return;
    setIsSeeding(true);
    setSystemError(null);
    try {
      await seedDemoShopData(uid);
    } catch (err) {
      setSystemError(
        err instanceof Error ? err.message : 'ບໍ່ສາມາດເພີ່ມຂໍ້ມູນຕົວຢ່າງໄດ້ ກະລຸນາລອງໃໝ່'
      );
    } finally {
      setIsSeeding(false);
    }
  };

  const handleJumpToRestock = (productId: string) => {
    setPreselectedRestockId(productId);
    setActiveTab('inventory');
  };

  const handleExportPdf = () => {
    setPrintWarrantyCard(null);
    window.setTimeout(() => window.print(), 60);
  };

  const handlePrintWarrantyPdf = (data: WarrantyCardData) => {
    setPrintWarrantyCard(data);
    window.setTimeout(() => window.print(), 90);
  };

  const requestOwnerPin = (afterUnlock?: () => void) => {
    if (isOwnerMode) {
      afterUnlock?.();
      return;
    }
    pendingOwnerCallbackRef.current = afterUnlock || null;
    setOwnerPinModalOpen(true);
  };

  const handleOpenSettings = () => {
    requestOwnerPin(() => setSettingsOpen(true));
  };

  // Loading auth gate
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/brand-logo.png"
            alt="ໃຫຍ່ໂມບາຍ"
            className="h-16 w-16 rounded-full object-cover shadow-md ring-2 ring-[#E3B85B]/80"
          />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">ໃຫຍ່ໂມບາຍ</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">ກຳລັງເຊື່ອມຕໍ່ລະບົບ...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Sign-In Screen
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 space-y-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/brand-logo.png"
                alt="ໃຫຍ່ໂມບາຍ"
                className="h-14 w-14 rounded-full object-cover shrink-0 shadow-sm ring-2 ring-[#E3B85B]/80"
              />
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-[#112B49] dark:text-[#E3B85B] truncate">
                  ໃຫຍ່ໂມບາຍ
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  ລະບົບຄັງສິນຄ້າ ແລະ ຂາຍໂທລະສັບ
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="ປ່ຽນໂໝດສີ"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <div className="space-y-2 pt-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              ເຂົ້າສູ່ລະບົບຈັດການຮ້ານ
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              ຈັດການສະຕັອກໂທລະສັບ, ສະແກນ Barcode / IMEI ແບບ Real-time, ຂາຍໜ້າຮ້ານ POS ແລະ ສະຫຼຸບກຳໄລສຸດທິ ພ້ອມລະບົບລັອກ PIN ຄວາມປອດໄພ.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3">
              <p className="font-bold text-[#22C55E]">POS ໄວ</p>
              <p className="mt-0.5 text-slate-500 dark:text-slate-400">Split-screen</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3">
              <p className="font-bold text-[var(--brand-text)]">IMEI Scan</p>
              <p className="mt-0.5 text-slate-500 dark:text-slate-400">ກ້ອງ + ພິມມື</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3">
              <p className="font-bold text-[#F97316]">PIN Lock</p>
              <p className="mt-0.5 text-slate-500 dark:text-slate-400">ລັອກອັດຕະໂນມັດ</p>
            </div>
          </div>

          {authError && (
            <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3.5 py-2.5 text-xs">
              {authError}
            </p>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            className="w-full min-h-[48px] rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
          >
            ເຂົ້າສູ່ລະບົບດ້ວຍບັນຊີ Google
          </button>
        </div>
      </div>
    );
  }

  const pageTitles: Record<ActiveTab, string> = {
    dashboard: 'ໜ້າຫຼັກ · ສະຫຼຸບການເງິນ',
    pos: 'ໜ້າຂາຍສິນຄ້າ (POS)',
    inventory: 'ຄັງສິນຄ້າ & ສະແກນ IMEI',
    reports: 'ລາຍງານການເງິນ & ປະຫວັດ',
  };

  return (
    <>
    <div className="no-print min-h-[100dvh] max-w-full overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-30">
        {/* Brand */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <img
            src="/brand-logo.png"
            alt={settings.shopName}
            className="h-10 w-10 rounded-full object-cover shrink-0 ring-2 ring-[#E3B85B]/75"
          />
          <span className="text-base font-bold tracking-tight text-[#112B49] dark:text-[#E3B85B] truncate">
            {settings.shopName}
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <PWAInstallButton variant="sidebar" />
          {/* Owner / Sales Staff Role Privacy Toggle */}
          <button
            type="button"
            onClick={() =>
              isOwnerMode ? setIsOwnerMode(false) : requestOwnerPin()
            }
            className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
              isOwnerMode
                ? 'bg-green-500/12 text-[#22C55E] border border-green-500/25'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              {isOwnerMode ? (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              ) : (
                <Shield className="h-4 w-4 shrink-0" />
              )}
              {isOwnerMode ? 'ໂໝດເຈົ້າຂອງຮ້ານ' : 'ໂໝດພະນັກງານຂາຍ'}
            </span>
            <span className="text-[10px] font-semibold opacity-80 shrink-0">
              {isOwnerMode ? 'ລັອກ' : 'PIN'}
            </span>
          </button>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              title="ປ່ຽນໂໝດແສງ/ມືດ"
              aria-label="ປ່ຽນໂໝດແສງ/ມືດ"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsLocked(true);
                setIsOwnerMode(false);
              }}
              className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              title="ລັອກໜ້າຈໍ (PIN)"
              aria-label="ລັອກໜ້າຈໍ"
            >
              <Lock className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleOpenSettings}
              className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              title="ຕັ້ງຄ່າລະບົບ (ເຈົ້າຂອງຮ້ານ)"
              aria-label="ຕັ້ງຄ່າລະບົບ"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 px-2 pt-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.displayName || 'ຜູ້ດູແລຮ້ານ'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
              title="ອອກຈາກລະບົບ"
              aria-label="ອອກຈາກລະບົບ"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-[100dvh] min-w-0 max-w-full overflow-x-clip">
        {/* Compact Top Header (with iOS notch safe-area top inset) */}
        <header className="sticky top-0 z-20 pt-safe bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="h-14 lg:h-16 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <img
                src="/brand-logo.png"
                alt={settings.shopName}
                className="lg:hidden h-9 w-9 rounded-full object-cover shrink-0 ring-2 ring-[#E3B85B]/75"
              />
              <div className="min-w-0">
                <p className="lg:hidden text-[10px] font-bold leading-none text-[var(--brand-gold-text)] truncate mb-0.5">
                  {settings.shopName}
                </p>
                <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 dark:text-white leading-tight truncate">
                  {pageTitles[activeTab]}
                </h1>
              </div>
            </div>

            {/* Install App + Owner Mode Role Toggle + Mobile compact controls + Lock */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton variant="header" />
              <button
                type="button"
                onClick={() =>
                  isOwnerMode ? setIsOwnerMode(false) : requestOwnerPin()
                }
                className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isOwnerMode
                    ? 'bg-green-500/12 text-[#22C55E] border border-green-500/25'
                    : 'bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-soft-hover)]'
                }`}
                title={
                  isOwnerMode
                    ? 'ກົດເພື່ອກັບສູ່ໂໝດພະນັກງານ (ເຊື່ອງຕົ້ນທຶນ-ກຳໄລ)'
                    : 'ປ້ອນ PIN ເຈົ້າຂອງຮ້ານເພື່ອເບິ່ງຕົ້ນທຶນ-ກຳໄລ'
                }
              >
                {isOwnerMode ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {isOwnerMode ? 'ເຈົ້າຂອງຮ້ານ' : 'ພະນັກງານ · PIN'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="lg:hidden min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                aria-label="ປ່ຽນໂໝດສີ"
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLocked(true);
                  setIsOwnerMode(false);
                }}
                className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="ລັອກໜ້າຈໍ"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">ລັອກໜ້າຈໍ</span>
              </button>
              <button
                type="button"
                onClick={handleOpenSettings}
                className="lg:hidden min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                aria-label="ຕັ້ງຄ່າ"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Viewport Content */}
        <main className="flex-1 px-3 sm:px-4 lg:px-8 pt-4 lg:pt-8 pb-mobile-nav lg:pb-10 max-w-[1440px] w-full mx-auto min-w-0">
          {systemError && (
            <div
              role="alert"
              className="mb-4 rounded-2xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/50 px-4 py-3 flex items-start justify-between gap-3 text-red-900 dark:text-red-100 shadow-sm"
            >
              <p className="text-sm font-medium leading-relaxed break-words">{systemError}</p>
              <button
                type="button"
                onClick={() => setSystemError(null)}
                className="min-h-[36px] min-w-[36px] -my-1 -mr-1 rounded-xl flex items-center justify-center text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/60 shrink-0 cursor-pointer"
                aria-label="ປິດຂໍ້ຄວາມຜິດພາດ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {resetBanner && (
            <div
              role="status"
              className="mb-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 flex items-start justify-between gap-3 text-emerald-900 dark:text-emerald-100 shadow-sm"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-sm font-medium leading-relaxed break-words">{resetBanner}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetBanner(null)}
                className="min-h-[36px] min-w-[36px] -my-1 -mr-1 rounded-xl flex items-center justify-center text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shrink-0 cursor-pointer"
                aria-label="ປິດຂໍ້ຄວາມແຈ້ງເຕືອນ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {dataLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-32 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  products={products}
                  transactions={transactions}
                  isOwnerMode={isOwnerMode}
                  onRequestOwnerPin={() => requestOwnerPin()}
                  onGoToPos={() => setActiveTab('pos')}
                  onGoToInventory={() => setActiveTab('inventory')}
                  onRestockProduct={handleJumpToRestock}
                  onGoToReports={() => setActiveTab('reports')}
                  onSeedDemo={handleSeedDemo}
                  onExportPdf={handleExportPdf}
                  isSeeding={isSeeding}
                />
              )}

              {activeTab === 'pos' && (
                <PosView
                  uid={user.uid}
                  products={products}
                  imeiUnits={imeiUnits}
                  transactions={transactions}
                  settings={settings}
                  isOwnerMode={isOwnerMode}
                  onRequestOwnerPin={() => requestOwnerPin()}
                  onOpenWarrantyCard={(data) => setWarrantyCardData(data)}
                  onGoToInventory={() => setActiveTab('inventory')}
                />
              )}

              {activeTab === 'inventory' && (
                <InventoryView
                  uid={user.uid}
                  products={products}
                  imeiUnits={imeiUnits}
                  transactions={transactions}
                  auditLogs={auditLogs}
                  stocktakeSessions={stocktakeSessions}
                  settings={settings}
                  isOwnerMode={isOwnerMode}
                  onRequestOwnerPin={(cb) => requestOwnerPin(cb)}
                  onOpenWarrantyCard={(data) => setWarrantyCardData(data)}
                  onSeedDemo={handleSeedDemo}
                  isSeeding={isSeeding}
                  preselectedRestockProductId={preselectedRestockId}
                  onClearPreselectedRestock={() => setPreselectedRestockId(null)}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  uid={user.uid}
                  transactions={transactions}
                  products={products}
                  imeiUnits={imeiUnits}
                  settings={settings}
                  isOwnerMode={isOwnerMode}
                  onRequestOwnerPin={() => requestOwnerPin()}
                  onOpenWarrantyCard={(data) => setWarrantyCardData(data)}
                  onExportPdf={handleExportPdf}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed 4-Tab Bottom Navigation Bar (One-Handed Thumb Zone) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
        aria-label="ແຖບນຳທາງຫຼັກ"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--brand-text)]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Auto-Lock PIN Security Modal */}
      <LockScreenModal
        isLocked={isLocked}
        shopName={settings.shopName}
        correctPin={settings.pinCode}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        onUnlock={() => setIsLocked(false)}
        onSignOut={handleSignOut}
      />

      {/* Owner PIN Unlock Modal (Separates Cost/Profit & Void access from Sales Staff) */}
      <OwnerPinModal
        key={ownerPinModalOpen ? 'owner-pin-open' : 'owner-pin-closed'}
        isOpen={ownerPinModalOpen}
        correctPin={settings.pinCode}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        onSuccess={() => {
          setIsOwnerMode(true);
          setOwnerPinModalOpen(false);
          const cb = pendingOwnerCallbackRef.current;
          pendingOwnerCallbackRef.current = null;
          cb?.();
        }}
        onClose={() => {
          pendingOwnerCallbackRef.current = null;
          setOwnerPinModalOpen(false);
        }}
      />

      {/* Warranty Certificate / Reservation Deposit Slip Modal (PNG / PDF) */}
      <WarrantyCardModal
        isOpen={Boolean(warrantyCardData)}
        shopName={settings.shopName}
        data={warrantyCardData}
        onClose={() => setWarrantyCardData(null)}
        onPrintPdf={handlePrintWarrantyPdf}
      />

      {/* Settings Modal */}
      <SettingsModal
        key={settingsOpen ? 'open' : 'closed'}
        isOpen={settingsOpen}
        uid={user.uid}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onOpenDataReset={() => {
          setSettingsOpen(false);
          setResetPinOpen(true);
        }}
        onLockNow={() => {
          setIsLocked(true);
          setIsOwnerMode(false);
        }}
      />

      {/* Dedicated Owner PIN Verification for Destructive Data Reset */}
      <OwnerPinModal
        key={resetPinOpen ? 'reset-pin-open' : 'reset-pin-closed'}
        isOpen={resetPinOpen}
        correctPin={settings.pinCode}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        title="ຢືນຢັນ PIN ເຈົ້າຂອງກ່ອນລ້າງຂໍ້ມູນ"
        subtitle="ປ້ອນລະຫັດ PIN ເຈົ້າຂອງຮ້ານເພື່ອເປີດໜ້າລ້າງຍອດຂາຍ ແລະ ປະຫວັດການເຄື່ອນໄຫວ"
        onSuccess={() => {
          setIsOwnerMode(true);
          setResetPinOpen(false);
          setDataResetOpen(true);
        }}
        onClose={() => setResetPinOpen(false)}
      />

      {/* Sales & Movement History Data Reset Modal */}
      <DataResetModal
        key={dataResetOpen ? 'data-reset-open' : 'data-reset-closed'}
        isOpen={dataResetOpen}
        uid={user.uid}
        shopName={settings.shopName}
        products={products}
        imeiUnits={imeiUnits}
        transactions={transactions}
        auditLogs={auditLogs}
        stocktakeSessions={stocktakeSessions}
        onClose={() => setDataResetOpen(false)}
        onResetComplete={(scope: ResetScope, summary: ResetSummary) => {
          setDataResetOpen(false);
          setActiveTab('dashboard');
          const parts: string[] = [];
          if (summary.deletedTransactions > 0) parts.push(`ບິນ ${summary.deletedTransactions}`);
          if (summary.deletedAuditLogs > 0) parts.push(`ປະຫວັດ ${summary.deletedAuditLogs}`);
          if (summary.deletedStocktakeSessions > 0) parts.push(`ກວດນັບ ${summary.deletedStocktakeSessions}`);
          if (summary.resetImeiUnits > 0) parts.push(`ຣີເຊັດ IMEI ${summary.resetImeiUnits}`);
          if (summary.deletedImeiUnits > 0) parts.push(`ລຶບ IMEI ${summary.deletedImeiUnits}`);
          if (summary.deletedProducts > 0) parts.push(`ລຶບລຸ້ນ ${summary.deletedProducts}`);
          const detail = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
          if (scope === 'demo_only') {
            setResetBanner(`ລ້າງຂໍ້ມູນທົດສອບສຳເລັດ${detail} — ກັບມາໜ້າຫຼັກເພື່ອກວດສອບຍອດຄົງເຫຼືອແລ້ວ.`);
          } else if (scope === 'all_data') {
            setResetBanner(`ລ້າງຂໍ້ມູນຮ້ານທັງໝົດສຳເລັດ${detail} — ຍອດຂາຍ, ຕົ້ນທຶນ ແລະ ກຳໄລກັບເປັນ 0 ₭ ແລ້ວ.`);
          } else {
            setResetBanner(`ລ້າງຍອດຂາຍ ແລະ ປະຫວັດການເຄື່ອນໄຫວສຳເລັດ${detail} — ຍອດຂາຍ, ຕົ້ນທຶນ ແລະ ກຳໄລກັບເປັນ 0 ₭ ແລ້ວ.`);
          }
        }}
      />

      <OfflineIndicator />
    </div>
    <PrintablePdfReport
      shopName={settings.shopName}
      products={products}
      transactions={transactions}
      isOwnerMode={isOwnerMode}
      warrantyCard={printWarrantyCard}
    />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
