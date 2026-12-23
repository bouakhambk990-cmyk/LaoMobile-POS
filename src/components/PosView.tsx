import { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  Camera,
  CheckCircle2,
  FileBadge2,
  Headphones,
  LayoutGrid,
  PackageOpen,
  QrCode,
  Receipt,
  ScanBarcode,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  ImeiUnit,
  PaymentMethod,
  Product,
  ShopSettings,
  TransactionRecord,
} from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import { db, handleFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { formatLAK, getPaymentMethodLabel } from '../lib/format';
import { triggerScanFeedback } from '../lib/feedback';
import { ProductImage } from './ProductImage';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ReturnExchangeModal } from './ReturnExchangeModal';
import type { WarrantyCardData } from './WarrantyCardModal';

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
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [customerName, setCustomerName] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [unitPickerProduct, setUnitPickerProduct] = useState<Product | null>(null);
  const [quickImeiInput, setQuickImeiInput] = useState('');
  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [completedReceipt, setCompletedReceipt] = useState<{
    txId: string;
    total: number;
    depositDeducted: number;
    balancePaid: number;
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
    products.forEach((p) => set.add(p.brand));
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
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
    }, 3200);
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
        ? ` (ມັດຈຳແລ້ວ ${formatLAK(unit.depositAmount)})`
        : '';
    showNotice('ok', `ເພີ່ມ ${product.name} (${unit.imei})${extra} ແລ້ວ`);
    return { ok: true, message: `ເພີ່ມ ${product.name} (${unit.imei})${extra} ສຳເລັດ` };
  };

  const handleScanCode = (code: string): { ok: boolean; message: string } => {
    const normalized = code.trim().toLowerCase();
    // 1. Check all units first so we give clear status feedback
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

    // 2. Match by product SKU -> pick first available non-cart in_stock unit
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
      showNotice('err', `${product.name} ບໍ່ມີເຄື່ອງເຫຼືອໃຫ້ເພີ່ມ`);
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

  const removeCartItem = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  const totals = useMemo(() => {
    const revenue = cart.reduce((sum, item) => sum + item.sellPrice * item.quantity, 0);
    const cost = cart.reduce((sum, item) => sum + item.costPrice * item.quantity, 0);
    const depositTotal = cart.reduce(
      (sum, item) =>
        sum + (item.unit?.status === 'reserved' ? item.unit.depositAmount || 0 : 0),
      0
    );
    return {
      revenue,
      cost,
      profit: revenue - cost,
      depositTotal,
      balanceDue: Math.max(0, revenue - depositTotal),
      count: cart.reduce((sum, item) => sum + item.quantity, 0),
    };
  }, [cart]);

  const handleCheckout = async () => {
    if (cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);

    const txId = makeSafeId('sale');
    const now = serverTimestamp();
    const batch = writeBatch(db);

    // Group stock decrements per product (ONLY for in_stock units; reserved units were already decremented)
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
      totals.depositTotal > 0 ? `ຫັກມັດຈຳ ${formatLAK(totals.depositTotal)}` : '';
    const combinedNote = [note.trim(), depositNote]
      .filter(Boolean)
      .join(' · ')
      .slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX);

    batch.set(doc(db, 'transactions', txId), {
      ownerId: uid,
      type: 'sale',
      totalRevenue: totals.revenue,
      totalCost: totals.cost,
      netProfit: totals.profit,
      itemCount: totals.count,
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
        total: totals.revenue,
        depositDeducted: totals.depositTotal,
        balancePaid: totals.balanceDue,
        paymentMethod,
        customerName: safeCustomer || 'ລູກຄ້າໜ້າຮ້ານ',
        items: summaryLines,
        soldUnits: soldUnitsSnapshot,
        dateStr: new Date().toLocaleString('lo-LA'),
      });
      setCart([]);
      setCustomerName('');
      setNote('');
      setMobileCartOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderCartContent = () => (
    <div className="flex flex-col h-full">
      {/* Cart Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            ລາຍການຂາຍປັດຈຸບັນ
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {totals.count} ລາຍການ
            {isOwnerMode && ` · ກຳໄລຄາດຄະເນ ${formatLAK(totals.profit)}`}
          </p>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={() => setCart([])}
            className="text-xs font-medium text-red-500 hover:text-red-600 transition-colors cursor-pointer"
          >
            ລ້າງກະຕ່າ
          </button>
        )}
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-slate-100 dark:divide-slate-800">
        {cart.length === 0 ? (
          <div className="py-12 text-center">
            <ShoppingBag className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700 stroke-[1.5]" />
            <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-400">
              ຍັງບໍ່ມີສິນຄ້າໃນກະຕ່າ
            </p>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
              ກົດປຸ່ມສະແກນ IMEI ຫຼື ແຕະເລືອກລຸ້ນໂທລະສັບດ້ານຊ້າຍ
            </p>
          </div>
        ) : (
          cart.map((item) => (
            <div key={item.key} className="py-3 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {item.product.name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{item.product.storage}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.product.color}</span>
                </div>
                {item.unit && (
                  <p className="mt-1 text-xs font-mono-num text-blue-600 dark:text-blue-400">
                    IMEI: {item.unit.imei}
                  </p>
                )}
                {item.unit?.status === 'reserved' && (
                  <p className="mt-0.5 text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                    ເຄື່ອງຈອງ · ມັດຈຳແລ້ວ {formatLAK(item.unit.depositAmount || 0)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatLAK(item.sellPrice)}
                </span>
                <button
                  type="button"
                  onClick={() => removeCartItem(item.key)}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
                  aria-label="ລຶບລາຍການອອກ"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Payment & Checkout Footer */}
      <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            maxLength={VALIDATION_CONSTRAINTS.CUSTOMER_MAX}
            placeholder="ຊື່ລູກຄ້າ (ບໍ່ບັງຄັບ)"
            className="min-h-[40px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={VALIDATION_CONSTRAINTS.NOTE_MAX}
            placeholder="ໝາຍເຫດ / ປະກັນ"
            className="min-h-[40px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Payment Method Segmented Selector */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
          {(
            [
              { id: 'cash', label: 'ເງິນສົດ', icon: Banknote },
              { id: 'qr_bcel', label: 'BCEL QR', icon: QrCode },
              { id: 'transfer', label: 'ໂອນເງິນ', icon: Building2 },
            ] as const
          ).map((method) => {
            const Icon = method.icon;
            const active = paymentMethod === method.id;
            return (
              <button
                key={method.id}
                type="button"
                onClick={() => setPaymentMethod(method.id)}
                className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {method.label}
              </button>
            );
          })}
        </div>

        {/* Total Summary (with deposit deduction if reserved units are in cart) */}
        <div className="space-y-1.5 pt-1">
          {totals.depositTotal > 0 && (
            <>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>ມູນຄ່າສິນຄ້າລວມ</span>
                <span className="tabular-nums font-semibold">{formatLAK(totals.revenue)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-blue-600 dark:text-blue-400">
                <span>ຫັກເງິນມັດຈຳແລ້ວ</span>
                <span className="tabular-nums font-bold">-{formatLAK(totals.depositTotal)}</span>
              </div>
            </>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              {totals.depositTotal > 0 ? 'ຍອດຊຳລະສ່ວນທີ່ເຫຼືອ' : 'ຍອດຊຳລະທັງໝົດ'}
            </span>
            <span className="text-2xl font-bold tabular-nums text-green-600 dark:text-green-400">
              {formatLAK(totals.balanceDue)}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={cart.length === 0 || isSubmitting}
          onClick={handleCheckout}
          className="w-full min-h-[48px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-45 disabled:hover:bg-[#22C55E] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99] cursor-pointer"
        >
          <CheckCircle2 className="h-5 w-5" />
          {isSubmitting ? 'ກຳລັງບັນທຶກການຂາຍ...' : 'ຢືນຢັນການຂາຍ (Confirm Sale)'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Split-Screen POS Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANE: Top-Most Instant Scanner Bar + Category Icons + Catalog Grid */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          {/* Top-Most Instant Camera Barcode Scanner Bar (Zero extra steps) */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[54px] px-6 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white font-bold text-base flex items-center justify-center gap-2.5 transition-colors active:scale-[0.99] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Camera className="h-5 w-5" />
                <ScanBarcode className="h-5 w-5" />
                ເປີດກ້ອງສະແກນບາໂຄດ / IMEI
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickImeiInput.trim()) return;
                  const res = handleScanCode(quickImeiInput);
                  triggerScanFeedback({
                    hapticEnabled: settings.hapticEnabled,
                    soundEnabled: settings.soundEnabled,
                    type: res.ok ? 'success' : 'error',
                  });
                  showNotice(res.ok ? 'ok' : 'err', res.message);
                  if (res.ok) setQuickImeiInput('');
                }}
                className="flex-1 flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={quickImeiInput}
                    onChange={(e) => setQuickImeiInput(e.target.value)}
                    placeholder="ພິມເລກ IMEI / ບາໂຄດດ້ວຍມື..."
                    className="w-full min-h-[54px] rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 pl-10 pr-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[54px] px-5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  ເພີ່ມ
                </button>
              </form>

              <button
                type="button"
                onClick={() => setReturnModalOpen(true)}
                className="min-h-[54px] px-4 rounded-xl bg-orange-500/10 hover:bg-orange-500/15 border border-orange-500/20 text-orange-600 dark:text-orange-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title="ຄືນສິນຄ້າ, ປ່ຽນເຄື່ອງ ຫຼື Void ບິນ"
              >
                <ArrowLeftRight className="h-4 w-4" />
                ຄືນ/ປ່ຽນເຄື່ອງ
              </button>
            </div>

            {statusNotice && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                  statusNotice.type === 'ok'
                    ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                    : 'bg-red-500/10 text-red-700 dark:text-red-400'
                }`}
              >
                {statusNotice.text}
              </div>
            )}

            {/* Large Tactile Category Buttons with Clear Phone & Accessory Icons */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'all', label: 'ທັງໝົດ', icon: LayoutGrid },
                  { id: 'smartphone', label: 'ໂທລະສັບ', icon: Smartphone },
                  { id: 'accessory', label: 'ອຸປະກອນເສີມ', icon: Headphones },
                ] as const
              ).map((cat) => {
                const Icon = cat.icon;
                const active = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[48px] px-3 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    <span className="truncate">{cat.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Brand Filter + Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {brands.map((brand) => {
                  const active = brandFilter === brand;
                  return (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => setBrandFilter(brand)}
                      className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-blue-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {brand === 'all' ? 'ທຸກຍີ່ຫໍ້' : brand}
                    </button>
                  );
                })}
              </div>

              <div className="relative sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ຄົ້ນຫາລຸ້ນໂທລະສັບ..."
                  className="w-full min-h-[38px] rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Product Grid */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center">
              <PackageOpen className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700 stroke-[1.5]" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                ບໍ່ພົບສິນຄ້າທີ່ຄົ້ນຫາ
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ລອງປ່ຽນຄຳຄົ້ນຫາ ຫຼື ໄປທີ່ໜ້າຄັງສິນຄ້າເພື່ອຮັບສິນຄ້າເຂົ້າໃໝ່
              </p>
              <button
                type="button"
                onClick={onGoToInventory}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-500 px-4 py-2 text-xs font-medium text-white hover:bg-blue-600 transition-colors cursor-pointer"
              >
                ໄປທີ່ຄັງສິນຄ້າ
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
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
                const totalClickable = availableInStock + availableReserved;
                const isOut = totalClickable === 0;
                const isLow = availableInStock > 0 && availableInStock <= product.lowStockThreshold;
                const CategoryIcon = product.category === 'accessory' ? Headphones : Smartphone;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleProductCardClick(product)}
                    disabled={isOut}
                    className={`group text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden transition-all flex flex-col cursor-pointer ${
                      isOut
                        ? 'opacity-55 cursor-not-allowed'
                        : 'hover:border-blue-400 dark:hover:border-blue-500 active:scale-[0.98]'
                    }`}
                  >
                    <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    </div>
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                          <CategoryIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <h3 className="text-sm font-bold line-clamp-1">
                            {product.name}
                          </h3>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {product.storage} · {product.color}
                        </p>
                      </div>

                      <div className="pt-1 flex items-end justify-between gap-2">
                        <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatLAK(product.sellPrice)}
                        </span>
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            isOut
                              ? 'text-[#EF4444]'
                              : availableInStock === 0 && availableReserved > 0
                              ? 'text-[#3B82F6]'
                              : isLow
                              ? 'text-yellow-600 dark:text-yellow-400'
                              : 'text-[#22C55E]'
                          }`}
                        >
                          {isOut
                            ? 'ໝົດ (0)'
                            : availableReserved > 0
                            ? `${availableInStock} · ຈອງ ${availableReserved}`
                            : `${availableInStock} ເຄື່ອງ`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANE (Desktop Sticky Split-Screen Cart) */}
        <aside className="hidden lg:block lg:col-span-5 xl:col-span-4 sticky top-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[calc(100vh-5rem)]">
          {renderCartContent()}
        </aside>
      </div>

      {/* Mobile Floating Cart Trigger Bar */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[70px] left-4 right-4 z-30">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="w-full min-h-[52px] px-4 rounded-2xl bg-[#22C55E] text-white shadow-lg shadow-green-500/20 flex items-center justify-between font-semibold text-sm active:scale-[0.99] transition-transform cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              ກະຕ່າຂາຍ ({totals.count} ເຄື່ອງ)
            </span>
            <span className="tabular-nums font-bold">{formatLAK(totals.revenue)}</span>
          </button>
        </div>
      )}

      {/* Mobile Cart Sheet Drawer */}
      {mobileCartOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-h-[86vh] rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="flex items-center justify-center pt-3 pb-1">
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 cursor-pointer"
                aria-label="ປິດກະຕ່າ"
              />
            </div>
            <div className="flex-1 overflow-hidden">{renderCartContent()}</div>
          </div>
        </div>
      )}

      {/* IMEI Unit Picker Modal (when clicking a phone with multiple in-stock IMEIs) */}
      {unitPickerProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  ເລືອກເລກ IMEI ທີ່ຈະຂາຍ
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {unitPickerProduct.name} · {unitPickerProduct.storage} · {unitPickerProduct.color}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnitPickerProduct(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {sellableUnits
                .filter(
                  (u) =>
                    u.productId === unitPickerProduct.id && !cartUnitIds.has(u.id)
                )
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
                    className="w-full py-3 px-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="text-left min-w-0">
                      <span className="font-mono-num text-sm font-medium text-slate-900 dark:text-slate-100 block">
                        {unit.imei}
                      </span>
                      {unit.status === 'reserved' && (
                        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          ຈອງໂດຍ {unit.reservedBy || 'ລູກຄ້າ'} · ມັດຈຳ{' '}
                          {formatLAK(unit.depositAmount || 0)}
                        </span>
                      )}
                      {unit.conditionType === 'used_trade_in' && (
                        <span className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 block">
                          ມືສອງ · ແບັດ {unit.batteryHealth ?? '--'}%
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-green-600 dark:text-green-400 shrink-0">
                      {formatLAK(unit.sellPrice)}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Completed Sale Receipt Modal with Instant Warranty Certificate (PNG/PDF) Buttons */}
      {completedReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-green-500/15 text-[#22C55E]">
                <Receipt className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                ບັນທຶກການຂາຍສຳເລັດ!
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {settings.shopName} · {completedReceipt.dateStr}
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-sm">
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>ລູກຄ້າ</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {completedReceipt.customerName}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>ຊ່ອງທາງຊຳລະ</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {getPaymentMethodLabel(completedReceipt.paymentMethod)}
                </span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 space-y-2">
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
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/15 text-[#3B82F6] font-bold inline-flex items-center gap-1 cursor-pointer"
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

              {completedReceipt.depositDeducted > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-700 pt-2 flex justify-between text-xs text-blue-600 dark:text-blue-400">
                  <span>ຫັກເງິນມັດຈຳແລ້ວ</span>
                  <span className="font-bold tabular-nums">
                    -{formatLAK(completedReceipt.depositDeducted)}
                  </span>
                </div>
              )}

              <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 flex justify-between items-baseline">
                <span className="text-xs font-medium text-slate-500">
                  {completedReceipt.depositDeducted > 0 ? 'ຍອດຊຳລະຕົວຈິງ' : 'ຍອດລວມ'}
                </span>
                <span className="text-lg font-bold tabular-nums text-[#22C55E]">
                  {formatLAK(completedReceipt.balancePaid)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCompletedReceipt(null)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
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
