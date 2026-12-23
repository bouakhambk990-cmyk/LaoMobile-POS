import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeftRight,
  ChevronRight,
  FileBadge2,
  LayoutGrid,
  List,
  PackageOpen,
  Plus,
  Receipt,
  ScanBarcode,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type {
  CartItem,
  ImeiUnit,
  LotCurrency,
  PaymentMethod,
  Product,
  ShopSettings,
  TransactionRecord,
} from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, getFriendlyFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { formatLAK, getPaymentMethodLabel } from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import { ProductImage } from './ProductImage';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ReturnExchangeModal } from './ReturnExchangeModal';
import type { WarrantyCardData } from './WarrantyCardModal';
import {
  formatConverted,
  PosCheckoutPanel,
  type DiscountMode,
} from './PosCheckoutPanel';

interface PosViewProps {
  uid: string;
  products: Product[];
  imeiUnits: ImeiUnit[];
  transactions: TransactionRecord[];
  settings: ShopSettings;
  isOwnerMode: boolean;
  onRequestOwnerPin: () => void;
  onOpenWarrantyCard: (data: WarrantyCardData) => void;
  onGoToInventory: () => void;
}

const CURRENCY_PILLS: { id: LotCurrency; label: string }[] = [
  { id: 'LAK', label: '₭' },
  { id: 'THB', label: '฿' },
  { id: 'USD', label: '$' },
];

export function PosView({
  uid,
  products,
  imeiUnits,
  transactions,
  settings,
  isOwnerMode,
  onRequestOwnerPin,
  onOpenWarrantyCard,
  onGoToInventory,
}: PosViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'smartphone' | 'accessory'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [displayCurrency, setDisplayCurrency] = useState<LotCurrency>('LAK');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [discountMode, setDiscountMode] = useState<DiscountMode>('lak');
  const [discountValue, setDiscountValue] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [unitPickerProduct, setUnitPickerProduct] = useState<Product | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [completedReceipt, setCompletedReceipt] = useState<{
    txId: string;
    subtotal: number;
    discountLak: number;
    depositDeducted: number;
    balancePaid: number;
    changeLak: number;
    paymentMethod: PaymentMethod;
    customerName: string;
    items: string[];
    soldUnits: { unit: ImeiUnit; product: Product }[];
    dateStr: string;
  } | null>(null);

  const sellableUnits = useMemo(
    () => imeiUnits.filter((u) => u.status === 'in_stock' || u.status === 'reserved'),
    [imeiUnits]
  );

  const inStockUnits = useMemo(
    () => imeiUnits.filter((u) => u.status === 'in_stock'),
    [imeiUnits]
  );

  const cartUnitIds = useMemo(
    () => new Set(cart.map((c) => c.unit?.id).filter(Boolean) as string[]),
    [cart]
  );

  const brands = useMemo(() => {
    const set = new Set<string>();
    products.filter((p) => !p.isDiscontinued).forEach((p) => set.add(p.brand));
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (p.isDiscontinued) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (!q) return true;
      const matchesProduct =
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.color.toLowerCase().includes(q);
      const matchesImei = sellableUnits.some(
        (u) => u.productId === p.id && u.imei.toLowerCase().includes(q)
      );
      return matchesProduct || matchesImei;
    });
  }, [products, categoryFilter, brandFilter, search, sellableUnits]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setStatusNotice({ type, text });
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 2800);
  };

  const addUnitToCart = (unit: ImeiUnit): { ok: boolean; message: string } => {
    if (unit.status !== 'in_stock' && unit.status !== 'reserved') {
      return { ok: false, message: `IMEI ${unit.imei} ບໍ່ສາມາດຂາຍໄດ້` };
    }
    if (cartUnitIds.has(unit.id)) {
      return { ok: false, message: `IMEI ${unit.imei} ຢູ່ໃນກະຕ່າແລ້ວ` };
    }
    const product = products.find((p) => p.id === unit.productId);
    if (!product) {
      return { ok: false, message: 'ບໍ່ພົບຂໍ້ມູນສິນຄ້າຫຼັກຂອງ IMEI ນີ້' };
    }
    if (product.isDiscontinued) {
      return {
        ok: false,
        message: `ລຸ້ນ ${product.name} ຢຸດຈຳໜ່າຍແລ້ວ — ກະລຸນາເປີດຂາຍຄືນໃນໜ້າຄັງສິນຄ້າກ່ອນ`,
      };
    }

    if (unit.status === 'reserved' && unit.reservedBy && !customerName.trim()) {
      setCustomerName(unit.reservedBy);
    }

    setCart((prev) => [
      ...prev,
      {
        key: unit.id,
        product,
        unit,
        quantity: 1,
        sellPrice: unit.sellPrice,
        costPrice: unit.costPrice,
      },
    ]);
    const extra =
      unit.status === 'reserved' && unit.depositAmount
        ? ` (ມັດຈຳ ${formatLAK(unit.depositAmount)})`
        : '';
    showNotice('ok', `ເພີ່ມ ${product.name}${extra}`);
    return { ok: true, message: `ເພີ່ມ ${product.name} (${unit.imei})${extra} ສຳເລັດ` };
  };

  const handleScanCode = (code: string): { ok: boolean; message: string } => {
    const normalized = code.trim().toLowerCase();
    const matchedUnit = imeiUnits.find((u) => u.imei.toLowerCase() === normalized);
    if (matchedUnit) {
      if (matchedUnit.status === 'in_stock' || matchedUnit.status === 'reserved') {
        return addUnitToCart(matchedUnit);
      }
      const statusText =
        matchedUnit.status === 'warranty_claim' ? 'ກຳລັງສົ່ງເຄລມ' : 'ຂາຍແລ້ວ';
      return {
        ok: false,
        message: `IMEI ${matchedUnit.imei} ຢູ່ໃນສະຖານະ "${statusText}" ບໍ່ສາມາດຂາຍໄດ້`,
      };
    }

    const bySku = products.find((p) => p.sku.toLowerCase() === normalized);
    if (bySku) {
      const nextUnit = inStockUnits.find(
        (u) => u.productId === bySku.id && !cartUnitIds.has(u.id)
      );
      if (nextUnit) {
        return addUnitToCart(nextUnit);
      }
      return { ok: false, message: `${bySku.name} ບໍ່ມີເຄື່ອງເຫຼືອໃນສະຕັອກ` };
    }

    return { ok: false, message: `ບໍ່ພົບເລກ IMEI / SKU "${code}" ທີ່ພ້ອມຂາຍ` };
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    // Try direct IMEI or SKU add first; otherwise leave query filtering the catalog
    const normalized = q.toLowerCase();
    const exactUnit = imeiUnits.find((u) => u.imei.toLowerCase() === normalized);
    const exactSku = products.find((p) => p.sku.toLowerCase() === normalized);
    if (exactUnit || exactSku) {
      const res = handleScanCode(q);
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: res.ok ? 'success' : 'error',
      });
      showNotice(res.ok ? 'ok' : 'err', res.message);
      if (res.ok) setSearch('');
    }
  };

  const handleProductCardClick = (product: Product) => {
    const productUnits = sellableUnits.filter(
      (u) => u.productId === product.id && !cartUnitIds.has(u.id)
    );
    if (productUnits.length === 0) {
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'error',
      });
      showNotice('err', `${product.name} ໝົດສະຕັອກແລ້ວ`);
      return;
    }

    if (productUnits.length === 1 && productUnits[0].status === 'in_stock') {
      const res = addUnitToCart(productUnits[0]);
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: res.ok ? 'success' : 'error',
      });
    } else {
      setUnitPickerProduct(product);
    }
  };

  const canIncrementProduct = (productId: string) =>
    sellableUnits.some((u) => u.productId === productId && !cartUnitIds.has(u.id));

  const handleIncrementProduct = (product: Product) => {
    const nextUnit =
      inStockUnits.find((u) => u.productId === product.id && !cartUnitIds.has(u.id)) ||
      sellableUnits.find((u) => u.productId === product.id && !cartUnitIds.has(u.id));
    if (!nextUnit) {
      showNotice('err', `${product.name} ບໍ່ມີເຄື່ອງເຫຼືອໃນສະຕັອກ`);
      return;
    }
    const res = addUnitToCart(nextUnit);
    triggerScanFeedback({
      hapticEnabled: settings.hapticEnabled,
      soundEnabled: settings.soundEnabled,
      type: res.ok ? 'success' : 'error',
    });
  };

  const handleDecrementProduct = (productId: string) => {
    setCart((prev) => {
      const idx = [...prev].reverse().findIndex((item) => item.product.id === productId);
      if (idx === -1) return prev;
      const realIndex = prev.length - 1 - idx;
      return prev.filter((_, i) => i !== realIndex);
    });
  };

  const removeCartItem = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  const summary = useMemo(() => {
    const subtotal = cart.reduce((sum, item) => sum + item.sellPrice * item.quantity, 0);
    const cost = cart.reduce((sum, item) => sum + item.costPrice * item.quantity, 0);
    const depositTotal = cart.reduce(
      (sum, item) =>
        sum + (item.unit?.status === 'reserved' ? item.unit.depositAmount || 0 : 0),
      0
    );
    const rawDisc = parseFloat(discountValue);
    const safeDisc = Number.isFinite(rawDisc) && rawDisc > 0 ? rawDisc : 0;
    const discountLak =
      discountMode === 'percent'
        ? Math.min(subtotal, Math.round((subtotal * Math.min(100, safeDisc)) / 100))
        : Math.min(subtotal, Math.round(safeDisc));
    const netRevenue = Math.max(0, subtotal - discountLak);
    const balanceDue = Math.max(0, netRevenue - depositTotal);
    return {
      subtotal,
      cost,
      discountLak,
      depositTotal,
      netRevenue,
      balanceDue,
      profit: netRevenue - cost,
      count: cart.reduce((sum, item) => sum + item.quantity, 0),
    };
  }, [cart, discountMode, discountValue]);

  const handleCheckout = async (meta: {
    discountLak: number;
    cashReceivedLak: number;
    changeLak: number;
  }) => {
    if (cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);

    const txId = makeSafeId('sale');
    const now = serverTimestamp();
    const batch = writeBatch(db);

    const decrementByProduct = new Map<string, number>();
    const summaryLines: string[] = [];
    const soldUnitsSnapshot: { unit: ImeiUnit; product: Product }[] = [];

    for (const item of cart) {
      const wasInStock = !item.unit || item.unit.status === 'in_stock';
      if (wasInStock) {
        decrementByProduct.set(
          item.product.id,
          (decrementByProduct.get(item.product.id) || 0) + item.quantity
        );
      }

      if (item.unit) {
        const unitRef = doc(db, 'imei_units', item.unit.id);
        batch.update(unitRef, {
          status: 'sold',
          saleId: txId,
          sellPrice: item.sellPrice,
          reservedBy: '',
          reservedPhone: '',
          depositAmount: 0,
          reservedUntil: '',
          statusNote: `ຂາຍໃຫ້ ${customerName.trim() || 'ລູກຄ້າໜ້າຮ້ານ'}`.slice(
            0,
            VALIDATION_CONSTRAINTS.REASON_MAX
          ),
          updatedAt: now,
        });
        batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
          ownerId: uid,
          action: 'sale',
          productId: item.product.id,
          productName: item.product.name,
          unitId: item.unit.id,
          imei: item.unit.imei,
          previousStatus: item.unit.status,
          newStatus: 'sold',
          quantityDelta: wasInStock ? -1 : 0,
          reason: `ຂາຍອອກ POS (${getPaymentMethodLabel(paymentMethod)}) · ${
            customerName.trim() || 'ລູກຄ້າໜ້າຮ້ານ'
          }${
            item.unit.status === 'reserved' && item.unit.depositAmount
              ? ` · ຫັກມັດຈຳ ${formatLAK(item.unit.depositAmount)}`
              : ''
          }`.slice(0, VALIDATION_CONSTRAINTS.REASON_MAX),
          lotCode: item.unit.lotCode || '',
          currency: 'LAK',
          originalCost: item.costPrice,
          exchangeRate: 1,
          costLak: item.costPrice,
          createdAt: now,
        });
        summaryLines.push(
          `${item.product.name} (IMEI: ${item.unit.imei})`.slice(
            0,
            VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
          )
        );
        soldUnitsSnapshot.push({
          unit: {
            ...item.unit,
            status: 'sold',
            saleId: txId,
            sellPrice: item.sellPrice,
            reservedBy: '',
            reservedPhone: '',
            depositAmount: 0,
            reservedUntil: '',
          },
          product: item.product,
        });
      } else {
        summaryLines.push(
          `${item.product.name} x${item.quantity}`.slice(
            0,
            VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
          )
        );
      }
    }

    for (const [productId, qty] of decrementByProduct.entries()) {
      const prod = products.find((p) => p.id === productId);
      if (!prod) continue;
      const nextStock = Math.max(0, prod.stockCount - qty);
      batch.update(doc(db, 'products', productId), {
        stockCount: nextStock,
        updatedAt: now,
      });
    }

    const safeCustomer = customerName.trim().slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX);
    const depositNote =
      summary.depositTotal > 0 ? `ຫັກມັດຈຳ ${formatLAK(summary.depositTotal)}` : '';
    const discountNote =
      meta.discountLak > 0 ? `ສ່ວນຫຼຸດ ${formatLAK(meta.discountLak)}` : '';
    const changeNote =
      paymentMethod === 'cash' && meta.cashReceivedLak > 0
        ? `ຮັບ ${formatLAK(meta.cashReceivedLak)} · ທອນ ${formatLAK(meta.changeLak)}`
        : '';
    const currencyNote = displayCurrency !== 'LAK' ? `ສະກຸນ ${displayCurrency}` : '';
    const combinedNote = [note.trim(), discountNote, depositNote, changeNote, currencyNote]
      .filter(Boolean)
      .join(' · ')
      .slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX);

    const netRevenue = Math.max(0, summary.subtotal - meta.discountLak);
    const netProfit = netRevenue - summary.cost;
    const balancePaid = Math.max(0, netRevenue - summary.depositTotal);

    batch.set(doc(db, 'transactions', txId), {
      ownerId: uid,
      type: 'sale',
      totalRevenue: netRevenue,
      totalCost: summary.cost,
      netProfit,
      itemCount: summary.count,
      paymentMethod,
      customerName: safeCustomer || 'ລູກຄ້າໜ້າຮ້ານ',
      note: combinedNote,
      itemsSummary: summaryLines.slice(0, VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_MAX_COUNT),
      status: 'completed',
      createdAt: now,
    });

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      setCompletedReceipt({
        txId,
        subtotal: summary.subtotal,
        discountLak: meta.discountLak,
        depositDeducted: summary.depositTotal,
        balancePaid,
        changeLak: meta.changeLak,
        paymentMethod,
        customerName: safeCustomer || 'ລູກຄ້າໜ້າຮ້ານ',
        items: summaryLines,
        soldUnits: soldUnitsSnapshot,
        dateStr: new Date().toLocaleString('lo-LA'),
      });
      setCart([]);
      setDiscountValue('');
      setCustomerName('');
      setNote('');
      setMobileCartOpen(false);
    } catch (error) {
      setStatusNotice({
        type: 'err',
        text: getFriendlyFirestoreError(error, OperationType.WRITE, `transactions/${txId}`),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={cart.length > 0 ? 'space-y-4 pb-28 lg:pb-0' : 'space-y-4'}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* LEFT PANE: Compact Top Bar + Clean Product Grid / List */}
        <div className="min-w-0 lg:col-span-7 xl:col-span-8 space-y-4">
          {/* TOP ZONE: Search + Scan + Horizontal Scroll Pills */}
          <div className="rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800/80 shadow-xs p-3 sm:p-4 space-y-3">
            {/* Row 1: Search Input + Touch-Friendly Scan & Return Buttons */}
            <div className="flex items-center gap-2">
              <form onSubmit={handleSearchSubmit} className="flex-1 min-w-0 relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ຄົ້ນຫາລຸ້ນ, ຍີ່ຫໍ້ ຫຼື ຍິງ IMEI..."
                  className="w-full min-h-[46px] rounded-xl bg-slate-100/80 dark:bg-slate-800/70 pl-10 pr-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="ລ້າງຄຳຄົ້ນຫາ"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </form>

              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[46px] min-w-[46px] px-3.5 sm:px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 active:scale-[0.97] transition-all cursor-pointer"
                aria-label="ເປີດກ້ອງສະແກນ IMEI"
              >
                <ScanBarcode className="h-5 w-5 shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">ສະແກນ</span>
              </button>

              <button
                type="button"
                onClick={() => setReturnModalOpen(true)}
                className="min-h-[46px] min-w-[46px] px-2.5 sm:px-3.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                title="ຄືນສິນຄ້າ / ປ່ຽນເຄື່ອງ / Void ບິນ"
                aria-label="ຄືນສິນຄ້າ ຫຼື ປ່ຽນເຄື່ອງ"
              >
                <ArrowLeftRight className="h-4.5 w-4.5 shrink-0" />
                <span className="hidden md:inline whitespace-nowrap">ຄືນ/ປ່ຽນ</span>
              </button>
            </div>

            {/* Subtle Transient Toast Notice */}
            {statusNotice && (
              <div
                className={`rounded-xl px-3.5 py-2 text-xs font-medium ${
                  statusNotice.type === 'ok'
                    ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                    : 'bg-red-500/10 text-red-700 dark:text-red-400'
                }`}
              >
                {statusNotice.text}
              </div>
            )}

            {/* Row 2: Single Horizontal Scrollable Pills Strip (Categories + Brands + View + Currency) */}
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scroll-x-touch py-0.5">
                {(
                  [
                    { id: 'all', label: 'ທັງໝົດ' },
                    { id: 'smartphone', label: 'ໂທລະສັບ' },
                    { id: 'accessory', label: 'ອຸປະກອນ' },
                  ] as const
                ).map((cat) => {
                  const active = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'bg-slate-100/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}

                {brands.length > 2 && (
                  <span
                    className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0 mx-0.5"
                    aria-hidden="true"
                  />
                )}

                {brands
                  .filter((b) => b !== 'all')
                  .map((brand) => {
                    const active = brandFilter === brand;
                    return (
                      <button
                        key={brand}
                        type="button"
                        onClick={() => setBrandFilter(active ? 'all' : brand)}
                        className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--brand-primary)] text-white'
                            : 'bg-slate-100/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {brand}
                      </button>
                    );
                  })}
              </div>

              {/* Right Utility Controls: Currency Switch + Grid/List Toggle */}
              <div className="flex items-center gap-1 shrink-0">
                <div className="inline-flex items-center rounded-xl bg-slate-100/90 dark:bg-slate-800/80 p-0.5">
                  {CURRENCY_PILLS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setDisplayCurrency(c.id)}
                      className={`h-8 min-w-[28px] px-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        displayCurrency === c.id
                          ? 'bg-white dark:bg-slate-900 text-[var(--brand-text)] shadow-xs'
                          : 'text-slate-500'
                      }`}
                      title={`ສະແດງລາຄາເປັນ ${c.id}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                  className="h-9 w-9 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  title={viewMode === 'grid' ? 'ສະແດງແບບລາຍການ 1 ຖັນ' : 'ສະແດງແບບກຣິດ 2 ຖັນ'}
                  aria-label="ປ່ຽນຮູບແບບການສະແດງສິນຄ້າ"
                >
                  {viewMode === 'grid' ? (
                    <List className="h-4 w-4" />
                  ) : (
                    <LayoutGrid className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* CENTER ZONE: Minimalist Product Grid (2-col mobile) or List (1-col mobile) */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800/80 p-10 text-center">
              <PackageOpen className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700 stroke-[1.5]" />
              <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                ບໍ່ພົບສິນຄ້າທີ່ຄົ້ນຫາ
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ລອງປ່ຽນຄຳຄົ້ນຫາ ຫຼື ເພີ່ມສິນຄ້າໃນໜ້າຄັງ
              </p>
              <button
                type="button"
                onClick={onGoToInventory}
                className="mt-4 min-h-[44px] px-5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-semibold hover:bg-[var(--brand-primary-hover)] transition-colors cursor-pointer"
              >
                ໄປທີ່ຄັງສິນຄ້າ
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
              {filteredProducts.map((product) => {
                const availableInStock = inStockUnits.filter(
                  (u) => u.productId === product.id && !cartUnitIds.has(u.id)
                ).length;
                const availableReserved = sellableUnits.filter(
                  (u) =>
                    u.productId === product.id &&
                    u.status === 'reserved' &&
                    !cartUnitIds.has(u.id)
                ).length;
                const totalAvailable = availableInStock + availableReserved;
                const isOut = totalAvailable === 0;
                const isLow = availableInStock > 0 && availableInStock <= product.lowStockThreshold;
                const inCartCount = cart.filter((c) => c.product.id === product.id).length;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleProductCardClick(product)}
                    disabled={isOut}
                    className={`group relative min-w-0 text-left rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-800/70 shadow-xs overflow-hidden flex flex-col transition-all ${
                      isOut
                        ? 'opacity-50 cursor-not-allowed'
                        : 'hover:shadow-md hover:border-blue-400/50 active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full bg-slate-100/80 dark:bg-slate-800/60 overflow-hidden">
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                      {inCartCount > 0 && (
                        <span className="absolute top-2 right-2 h-6 min-w-[24px] px-1.5 rounded-full bg-[#22C55E] text-white text-xs font-bold tabular-nums flex items-center justify-center shadow-sm">
                          {inCartCount}
                        </span>
                      )}
                    </div>

                    {/* ONLY essential info: Name, Price, Stock status */}
                    <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between gap-2 min-w-0 w-full">
                      <h3 className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                        {product.name}
                      </h3>

                      <div className="space-y-1">
                        <p className="text-sm sm:text-[15px] font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-white truncate">
                          {formatConverted(product.sellPrice, displayCurrency)}
                        </p>
                        <div className="flex items-center gap-1.5 text-[11px] font-medium tabular-nums">
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                              isOut
                                ? 'bg-[#EF4444]'
                                : availableInStock === 0 && availableReserved > 0
                                ? 'bg-[var(--brand-primary)]'
                                : isLow
                                ? 'bg-amber-500'
                                : 'bg-[#22C55E]'
                            }`}
                            aria-hidden="true"
                          />
                          <span
                            className={`truncate ${
                              isOut
                                ? 'text-[#EF4444]'
                                : availableInStock === 0 && availableReserved > 0
                                ? 'text-[var(--brand-text)]'
                                : isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isOut
                              ? 'ໝົດສະຕັອກ'
                              : availableReserved > 0
                              ? `ພ້ອມ ${availableInStock} · ຈອງ ${availableReserved}`
                              : `ຄົງເຫຼືອ ${availableInStock}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            /* 1-Column List View (for long names on mobile) */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              {filteredProducts.map((product) => {
                const availableInStock = inStockUnits.filter(
                  (u) => u.productId === product.id && !cartUnitIds.has(u.id)
                ).length;
                const availableReserved = sellableUnits.filter(
                  (u) =>
                    u.productId === product.id &&
                    u.status === 'reserved' &&
                    !cartUnitIds.has(u.id)
                ).length;
                const totalAvailable = availableInStock + availableReserved;
                const isOut = totalAvailable === 0;
                const isLow = availableInStock > 0 && availableInStock <= product.lowStockThreshold;
                const inCartCount = cart.filter((c) => c.product.id === product.id).length;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleProductCardClick(product)}
                    disabled={isOut}
                    className={`min-w-0 w-full text-left rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-800/70 shadow-xs p-2.5 flex items-center gap-3 transition-all ${
                      isOut
                        ? 'opacity-50 cursor-not-allowed'
                        : 'hover:border-blue-400/50 active:scale-[0.99] cursor-pointer'
                    }`}
                  >
                    <div className="relative h-16 w-16 shrink-0 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 overflow-hidden">
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                        className="w-full h-full object-cover"
                      />
                      {inCartCount > 0 && (
                        <span className="absolute top-1 right-1 h-5 min-w-[20px] px-1 rounded-full bg-[#22C55E] text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                          {inCartCount}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                        {product.name}
                      </h3>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                          {formatConverted(product.sellPrice, displayCurrency)}
                        </span>
                        <span
                          className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${
                            isOut
                              ? 'text-[#EF4444]'
                              : isLow
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[#22C55E]'
                          }`}
                        >
                          {isOut ? 'ໝົດ' : `ເຫຼືອ ${totalAvailable}`}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`h-11 w-11 shrink-0 rounded-xl flex items-center justify-center ${
                        isOut
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                          : 'bg-[var(--brand-soft)] text-[var(--brand-text)]'
                      }`}
                      aria-hidden="true"
                    >
                      <Plus className="h-5 w-5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANE (Desktop Sticky Checkout Panel) */}
        <aside className="hidden lg:flex lg:flex-col lg:col-span-5 xl:col-span-4 sticky top-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800/80 shadow-xs overflow-hidden max-h-[calc(100dvh-5rem)]">
          <PosCheckoutPanel
            cart={cart}
            displayCurrency={displayCurrency}
            onChangeCurrency={setDisplayCurrency}
            paymentMethod={paymentMethod}
            onChangePaymentMethod={setPaymentMethod}
            discountMode={discountMode}
            onChangeDiscountMode={setDiscountMode}
            discountValue={discountValue}
            onChangeDiscountValue={setDiscountValue}
            customerName={customerName}
            onChangeCustomerName={setCustomerName}
            note={note}
            onChangeNote={setNote}
            isOwnerMode={isOwnerMode}
            isSubmitting={isSubmitting}
            onClearCart={() => {
              setCart([]);
              setDiscountValue('');
            }}
            onRemoveCartItem={removeCartItem}
            onIncrementProduct={handleIncrementProduct}
            onDecrementProduct={handleDecrementProduct}
            canIncrementProduct={canIncrementProduct}
            onCheckout={handleCheckout}
          />
        </aside>
      </div>

      {/* BOTTOM ZONE (Mobile Sticky Cart Summary Bar) */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[calc(4.5rem+max(0.5rem,env(safe-area-inset-bottom,0px)))] left-3 right-3 z-30">
          <div className="rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 backdrop-blur-md text-white shadow-xl shadow-slate-950/25 px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3">
            <div className="min-w-0 flex items-center gap-2 sm:gap-2.5">
              <div className="relative h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-xl bg-white/12 flex items-center justify-center">
                <ShoppingBag className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                <span className="absolute -top-1 -right-1 h-5 min-w-[20px] px-1 rounded-full bg-[#22C55E] text-[11px] font-bold tabular-nums flex items-center justify-center">
                  {summary.count}
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-slate-300 leading-tight truncate">
                  {summary.count} ລາຍການ
                </p>
                <p className="text-sm sm:text-base font-bold tabular-nums whitespace-nowrap leading-tight truncate">
                  {formatConverted(summary.balanceDue, displayCurrency)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="min-h-[44px] px-3 sm:px-4 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-[0.97] transition-all cursor-pointer"
            >
              <span>
                <span className="hidden min-[420px]:inline">ເບິ່ງກະຕ່າ / </span>ຊຳລະ
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* Full-Height Mobile Bottom Sheet Checkout Drawer */}
      {mobileCartOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="ກະຕ່າ ແລະ ຊຳລະເງິນ"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileCartOpen(false);
          }}
        >
          <div className="w-full h-[94dvh] rounded-t-3xl bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-2xl">
            <div className="shrink-0 flex items-center justify-center pt-2.5 pb-1">
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 cursor-pointer"
                aria-label="ປິດກະຕ່າ"
              />
            </div>
            <div className="flex-1 min-h-0">
              <PosCheckoutPanel
                cart={cart}
                displayCurrency={displayCurrency}
                onChangeCurrency={setDisplayCurrency}
                paymentMethod={paymentMethod}
                onChangePaymentMethod={setPaymentMethod}
                discountMode={discountMode}
                onChangeDiscountMode={setDiscountMode}
                discountValue={discountValue}
                onChangeDiscountValue={setDiscountValue}
                customerName={customerName}
                onChangeCustomerName={setCustomerName}
                note={note}
                onChangeNote={setNote}
                isOwnerMode={isOwnerMode}
                isSubmitting={isSubmitting}
                showCloseButton
                onClose={() => setMobileCartOpen(false)}
                onClearCart={() => {
                  setCart([]);
                  setDiscountValue('');
                }}
                onRemoveCartItem={removeCartItem}
                onIncrementProduct={handleIncrementProduct}
                onDecrementProduct={handleDecrementProduct}
                canIncrementProduct={canIncrementProduct}
                onCheckout={handleCheckout}
              />
            </div>
          </div>
        </div>
      )}

      {/* IMEI Unit Picker Sheet (when a model has multiple available IMEIs) */}
      {unitPickerProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUnitPickerProduct(null);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 overflow-hidden max-h-[85dvh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/70 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  ເລືອກເລກ IMEI
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {unitPickerProduct.name} · {unitPickerProduct.storage} · {unitPickerProduct.color}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnitPickerProduct(null)}
                className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="ປິດ"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {sellableUnits
                .filter((u) => u.productId === unitPickerProduct.id && !cartUnitIds.has(u.id))
                .map((unit) => (
                  <button
                    key={unit.id}
                    type="button"
                    onClick={() => {
                      const res = addUnitToCart(unit);
                      triggerScanFeedback({
                        hapticEnabled: settings.hapticEnabled,
                        soundEnabled: settings.soundEnabled,
                        type: res.ok ? 'success' : 'error',
                      });
                      setUnitPickerProduct(null);
                    }}
                    className="w-full min-h-[56px] py-3 px-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="text-left min-w-0">
                      <span className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100 block break-all">
                        {unit.imei}
                      </span>
                      {unit.status === 'reserved' && (
                        <span className="text-xs font-medium text-[var(--brand-text)]">
                          ຈອງໂດຍ {unit.reservedBy || 'ລູກຄ້າ'} · ມັດຈຳ{' '}
                          {formatLAK(unit.depositAmount || 0)}
                        </span>
                      )}
                      {unit.conditionType === 'used_trade_in' && (
                        <span className="text-xs font-medium text-orange-600 dark:text-orange-400 block">
                          ມືສອງ · ແບັດ {unit.batteryHealth ?? '--'}%
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-bold tabular-nums whitespace-nowrap text-[#22C55E] shrink-0">
                      {formatConverted(unit.sellPrice, displayCurrency)}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Completed Sale Receipt Modal */}
      {completedReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 space-y-5 max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-green-500/12 text-[#22C55E]">
                <Receipt className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                ບັນທຶກການຂາຍສຳເລັດ
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {settings.shopName} · {completedReceipt.dateStr}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2.5 text-sm">
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>ລູກຄ້າ</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {completedReceipt.customerName}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>ຊ່ອງທາງຊຳລະ</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {getPaymentMethodLabel(completedReceipt.paymentMethod)}
                </span>
              </div>

              <div className="border-t border-slate-200/70 dark:border-slate-700/70 pt-2.5 space-y-2">
                {completedReceipt.soldUnits.length > 0 ? (
                  completedReceipt.soldUnits.map(({ unit, product }, i) => (
                    <div
                      key={unit.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-mono-num text-slate-700 dark:text-slate-300 truncate">
                        {i + 1}. {product.name} ({unit.imei})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWarrantyCard({
                            unit,
                            product,
                            customerName: completedReceipt.customerName,
                            invoiceId: completedReceipt.txId,
                          })
                        }
                        className="shrink-0 min-h-[36px] px-2.5 rounded-xl bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] text-[var(--brand-text)] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileBadge2 className="h-3.5 w-3.5" />
                        ໃບປະກັນ
                      </button>
                    </div>
                  ))
                ) : (
                  completedReceipt.items.map((line, i) => (
                    <p key={i} className="text-xs font-mono-num text-slate-700 dark:text-slate-300">
                      {i + 1}. {line}
                    </p>
                  ))
                )}
              </div>

              {completedReceipt.discountLak > 0 && (
                <div className="border-t border-slate-200/70 dark:border-slate-700/70 pt-2 flex justify-between text-xs text-orange-600 dark:text-orange-400">
                  <span>ສ່ວນຫຼຸດ</span>
                  <span className="font-semibold tabular-nums whitespace-nowrap">
                    -{formatLAK(completedReceipt.discountLak)}
                  </span>
                </div>
              )}

              {completedReceipt.depositDeducted > 0 && (
                <div className="flex justify-between text-xs text-[var(--brand-text)]">
                  <span>ຫັກເງິນມັດຈຳ</span>
                  <span className="font-semibold tabular-nums whitespace-nowrap">
                    -{formatLAK(completedReceipt.depositDeducted)}
                  </span>
                </div>
              )}

              <div className="border-t border-slate-200/70 dark:border-slate-700/70 pt-2.5 flex justify-between items-baseline">
                <span className="text-xs font-semibold text-slate-500">
                  {completedReceipt.depositDeducted > 0 ? 'ຍອດຊຳລະຕົວຈິງ' : 'ຍອດລວມ'}
                </span>
                <span className="text-xl font-bold tabular-nums whitespace-nowrap text-[#22C55E]">
                  {formatLAK(completedReceipt.balancePaid)}
                </span>
              </div>

              {completedReceipt.changeLak > 0 && (
                <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>ເງິນທອນ</span>
                  <span className="font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                    {formatLAK(completedReceipt.changeLak)}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCompletedReceipt(null)}
              className="w-full min-h-[48px] rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer"
            >
              ສຳເລັດ · ຂາຍລາຍການຕໍ່ໄປ
            </button>
          </div>
        </div>
      )}

      {/* Return / Exchange / Void Modal */}
      <ReturnExchangeModal
        key={returnModalOpen ? 'pos-ret-open' : 'pos-ret-closed'}
        isOpen={returnModalOpen}
        uid={uid}
        initialMode="return"
        transactions={transactions}
        products={products}
        imeiUnits={imeiUnits}
        settings={settings}
        isOwnerMode={isOwnerMode}
        onRequestOwnerPin={onRequestOwnerPin}
        onClose={() => setReturnModalOpen(false)}
      />

      {/* Barcode / IMEI Camera + Manual Fallback Scanner */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="pos"
        onClose={() => setScannerOpen(false)}
        onScanResult={handleScanCode}
        availableUnits={sellableUnits.filter((u) => !cartUnitIds.has(u.id))}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
      />
    </div>
  );
}
