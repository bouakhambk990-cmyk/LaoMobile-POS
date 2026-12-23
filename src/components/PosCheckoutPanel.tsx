import { useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  QrCode,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { CartItem, LotCurrency, PaymentMethod, Product } from '../types';
import { DEFAULT_EXCHANGE_RATES, VALIDATION_CONSTRAINTS } from '../types';
import { formatLAK, formatMoney } from '../lib/format';

export type DiscountMode = 'lak' | 'percent';

interface PosCheckoutPanelProps {
  cart: CartItem[];
  displayCurrency: LotCurrency;
  onChangeCurrency: (currency: LotCurrency) => void;
  paymentMethod: PaymentMethod;
  onChangePaymentMethod: (method: PaymentMethod) => void;
  discountMode: DiscountMode;
  onChangeDiscountMode: (mode: DiscountMode) => void;
  discountValue: string;
  onChangeDiscountValue: (value: string) => void;
  customerName: string;
  onChangeCustomerName: (value: string) => void;
  note: string;
  onChangeNote: (value: string) => void;
  isOwnerMode: boolean;
  isSubmitting: boolean;
  showCloseButton?: boolean;
  onClose?: () => void;
  onClearCart: () => void;
  onRemoveCartItem: (key: string) => void;
  onIncrementProduct: (product: Product) => void;
  onDecrementProduct: (productId: string) => void;
  canIncrementProduct: (productId: string) => boolean;
  onCheckout: (meta: {
    discountLak: number;
    cashReceivedLak: number;
    changeLak: number;
  }) => void;
}

const CURRENCY_OPTIONS: { id: LotCurrency; symbol: string; label: string }[] = [
  { id: 'LAK', symbol: '₭', label: 'ກີບ' },
  { id: 'THB', symbol: '฿', label: 'ບາດ' },
  { id: 'USD', symbol: '$', label: 'ໂດລາ' },
];

export function formatConverted(amountLak: number, currency: LotCurrency): string {
  const rate = DEFAULT_EXCHANGE_RATES[currency] || 1;
  if (currency === 'LAK') return formatLAK(amountLak);
  const raw = amountLak / rate;
  const rounded = currency === 'THB' ? Math.round(raw) : Math.round(raw * 100) / 100;
  return formatMoney(rounded, currency);
}

function getQuickCashSuggestions(dueInCurrency: number, currency: LotCurrency): number[] {
  if (dueInCurrency <= 0) return [];
  const exact = currency === 'USD' ? Math.ceil(dueInCurrency * 100) / 100 : Math.ceil(dueInCurrency);
  const candidates = new Set<number>([exact]);

  if (currency === 'LAK') {
    const steps = [100_000, 500_000, 1_000_000];
    for (const step of steps) {
      const next = Math.ceil(exact / step) * step;
      if (next > exact) candidates.add(next);
    }
    const bigStep = exact >= 10_000_000 ? 5_000_000 : 1_000_000;
    candidates.add(Math.ceil((exact + 1) / bigStep) * bigStep);
  } else if (currency === 'THB') {
    for (const step of [500, 1000, 5000]) {
      const next = Math.ceil(exact / step) * step;
      if (next > exact) candidates.add(next);
    }
  } else {
    for (const step of [20, 50, 100, 500]) {
      const next = Math.ceil(exact / step) * step;
      if (next > exact) candidates.add(next);
    }
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

export function PosCheckoutPanel({
  cart,
  displayCurrency,
  onChangeCurrency,
  paymentMethod,
  onChangePaymentMethod,
  discountMode,
  onChangeDiscountMode,
  discountValue,
  onChangeDiscountValue,
  customerName,
  onChangeCustomerName,
  note,
  onChangeNote,
  isOwnerMode,
  isSubmitting,
  showCloseButton = false,
  onClose,
  onClearCart,
  onRemoveCartItem,
  onIncrementProduct,
  onDecrementProduct,
  canIncrementProduct,
  onCheckout,
}: PosCheckoutPanelProps) {
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [showCustomerFields, setShowCustomerFields] = useState(false);

  const exchangeRate = DEFAULT_EXCHANGE_RATES[displayCurrency] || 1;

  // Group cart items by productId so users get clean 44x44px +/- quantity steppers
  // while keeping exact per-IMEI units tracked underneath.
  const groupedItems = useMemo(() => {
    const map = new Map<
      string,
      {
        product: Product;
        items: CartItem[];
        totalSell: number;
        totalCost: number;
        reservedDeposit: number;
      }
    >();
    for (const item of cart) {
      const existing = map.get(item.product.id);
      const dep = item.unit?.status === 'reserved' ? item.unit.depositAmount || 0 : 0;
      if (existing) {
        existing.items.push(item);
        existing.totalSell += item.sellPrice * item.quantity;
        existing.totalCost += item.costPrice * item.quantity;
        existing.reservedDeposit += dep;
      } else {
        map.set(item.product.id, {
          product: item.product,
          items: [item],
          totalSell: item.sellPrice * item.quantity,
          totalCost: item.costPrice * item.quantity,
          reservedDeposit: dep,
        });
      }
    }
    return Array.from(map.values());
  }, [cart]);

  const totals = useMemo(() => {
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
    const balanceDueLak = Math.max(0, netRevenue - depositTotal);
    const profit = netRevenue - cost;

    return {
      subtotal,
      cost,
      discountLak,
      depositTotal,
      netRevenue,
      balanceDueLak,
      profit,
      count: cart.reduce((sum, item) => sum + item.quantity, 0),
    };
  }, [cart, discountMode, discountValue]);

  const dueInActiveCurrency = useMemo(() => {
    if (displayCurrency === 'LAK') return totals.balanceDueLak;
    const converted = totals.balanceDueLak / exchangeRate;
    return displayCurrency === 'THB' ? Math.round(converted) : Math.round(converted * 100) / 100;
  }, [totals.balanceDueLak, displayCurrency, exchangeRate]);

  const cashReceivedNumber = useMemo(() => {
    const parsed = parseFloat(cashReceivedInput.replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [cashReceivedInput]);

  const cashReceivedLak = Math.round(cashReceivedNumber * exchangeRate);
  const changeLak =
    paymentMethod === 'cash' && cashReceivedInput.trim() !== ''
      ? cashReceivedLak - totals.balanceDueLak
      : 0;

  const quickCashOptions = useMemo(
    () => getQuickCashSuggestions(dueInActiveCurrency, displayCurrency),
    [dueInActiveCurrency, displayCurrency]
  );

  const handleConfirm = () => {
    onCheckout({
      discountLak: totals.discountLak,
      cashReceivedLak: paymentMethod === 'cash' ? cashReceivedLak : 0,
      changeLak: paymentMethod === 'cash' && changeLak > 0 ? changeLak : 0,
    });
    setCashReceivedInput('');
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-slate-900">
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
            ກະຕ່າ & ຊຳລະເງິນ
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {totals.count} ລາຍການ
            {isOwnerMode && totals.count > 0 && ` · ກຳໄລ ${formatLAK(totals.profit)}`}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearCart();
                setCashReceivedInput('');
              }}
              className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              ລ້າງໝົດ
            </button>
          )}
          {showCloseButton && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="ປິດກະຕ່າ"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Vertical Content Blocks */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
        {cart.length === 0 ? (
          <div className="py-14 text-center">
            <ShoppingBag className="mx-auto h-11 w-11 text-slate-300 dark:text-slate-700 stroke-[1.5]" />
            <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
              ຍັງບໍ່ມີສິນຄ້າໃນກະຕ່າ
            </p>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
              ແຕະເລືອກລຸ້ນສິນຄ້າ ຫຼື ກົດສະແກນ IMEI ເພື່ອເພີ່ມ
            </p>
          </div>
        ) : (
          <>
            {/* Block 1: Cart Items with 44x44px Touch-Friendly +/- Controls */}
            <section className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {groupedItems.map((group) => {
                const qty = group.items.length;
                const canAdd = canIncrementProduct(group.product.id);
                return (
                  <div key={group.product.id} className="py-3.5 first:pt-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                          {group.product.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {group.product.storage} · {group.product.color}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                          {formatConverted(group.totalSell, displayCurrency)}
                        </p>
                        {displayCurrency !== 'LAK' && (
                          <p className="text-[11px] tabular-nums whitespace-nowrap text-slate-400">
                            {formatLAK(group.totalSell)}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* IMEI list (quiet & clean) */}
                    <div className="space-y-1">
                      {group.items.map((item) =>
                        item.unit ? (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"
                          >
                            <span className="font-mono-num truncate">
                              IMEI {item.unit.imei}
                              {item.unit.status === 'reserved' && (
                                <span className="ml-1.5 font-sans text-[var(--brand-text)] font-medium">
                                  · ມັດຈຳ {formatLAK(item.unit.depositAmount || 0)}
                                </span>
                              )}
                            </span>
                            {qty > 1 && (
                              <button
                                type="button"
                                onClick={() => onRemoveCartItem(item.key)}
                                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                                aria-label={`ລຶບ ${item.unit.imei}`}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ) : null
                      )}
                    </div>

                    {/* 44x44px Touch-Friendly Stepper Row */}
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <div className="inline-flex items-center gap-2 rounded-2xl bg-slate-100/90 dark:bg-slate-800/80 p-1">
                        <button
                          type="button"
                          onClick={() => onDecrementProduct(group.product.id)}
                          className="h-11 w-11 rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-xs flex items-center justify-center hover:text-red-500 active:scale-95 transition-all cursor-pointer"
                          aria-label="ຫຼຸດຈຳນວນ"
                        >
                          {qty === 1 ? (
                            <Trash2 className="h-4 w-4 text-red-500" />
                          ) : (
                            <Minus className="h-4 w-4" />
                          )}
                        </button>
                        <span className="min-w-[2rem] text-center text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {qty}
                        </span>
                        <button
                          type="button"
                          disabled={!canAdd}
                          onClick={() => onIncrementProduct(group.product)}
                          className="h-11 w-11 rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-xs flex items-center justify-center hover:text-[var(--brand-text)] disabled:opacity-35 active:scale-95 transition-all cursor-pointer"
                          aria-label="ເພີ່ມຈຳນວນ"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      <span className="text-xs tabular-nums whitespace-nowrap text-slate-400">
                        {formatConverted(group.items[0].sellPrice, displayCurrency)} / ເຄື່ອງ
                      </span>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Block 2: Discount (Vertical Clean Block) */}
            <section className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-slate-400" />
                  ສ່ວນຫຼຸດ
                </span>
                <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeDiscountMode('lak');
                      onChangeDiscountValue('');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      discountMode === 'lak'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    ₭ ກີບ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeDiscountMode('percent');
                      onChangeDiscountValue('');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      discountMode === 'percent'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    %
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={discountMode === 'percent' ? 100 : totals.subtotal}
                  value={discountValue}
                  onChange={(e) => onChangeDiscountValue(e.target.value)}
                  placeholder={discountMode === 'percent' ? 'ເຊັ່ນ: 5' : 'ເຊັ່ນ: 100000'}
                  className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                />
                {totals.discountLak > 0 && (
                  <span className="shrink-0 text-xs font-bold tabular-nums whitespace-nowrap text-orange-600 dark:text-orange-400">
                    -{formatConverted(totals.discountLak, displayCurrency)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2">
                {(discountMode === 'percent'
                  ? [
                      { label: '0%', val: '' },
                      { label: '3%', val: '3' },
                      { label: '5%', val: '5' },
                      { label: '10%', val: '10' },
                    ]
                  : [
                      { label: 'ບໍ່ຫຼຸດ', val: '' },
                      { label: '50K', val: '50000' },
                      { label: '100K', val: '100000' },
                      { label: '200K', val: '200000' },
                    ]
                ).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangeDiscountValue(preset.val)}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      discountValue === preset.val
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Block 3: Payment Method & Currency */}
            <section className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  ວິທີຊຳລະ
                </span>
                <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
                  {CURRENCY_OPTIONS.map((curr) => (
                    <button
                      key={curr.id}
                      type="button"
                      onClick={() => {
                        onChangeCurrency(curr.id);
                        setCashReceivedInput('');
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        displayCurrency === curr.id
                          ? 'bg-white dark:bg-slate-900 text-[var(--brand-text)] shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {curr.symbol} {curr.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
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
                      onClick={() => onChangePaymentMethod(method.id)}
                      className={`min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="whitespace-nowrap">{method.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Block 4: Cash Received & Change Calculator */}
            {paymentMethod === 'cash' && (
              <section className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    ຄິດໄລ່ເງິນທອນ ({displayCurrency})
                  </span>
                  {displayCurrency !== 'LAK' && (
                    <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      1 {displayCurrency} = {exchangeRate.toLocaleString('en-US')} ₭
                    </span>
                  )}
                </div>

                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={cashReceivedInput}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  placeholder={`ຮັບເງິນສົດ (${formatMoney(dueInActiveCurrency, displayCurrency)})`}
                  className="w-full min-h-[48px] rounded-xl bg-white dark:bg-slate-900 px-3.5 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                />

                {quickCashOptions.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {quickCashOptions.map((amt, i) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashReceivedInput(String(amt))}
                        className="min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-[var(--brand-soft)] text-xs font-semibold tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        {i === 0 ? 'ພໍດີ · ' : ''}
                        {formatMoney(amt, displayCurrency)}
                      </button>
                    ))}
                  </div>
                )}

                {cashReceivedInput.trim() !== '' && (
                  <div className="flex items-baseline justify-between pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {changeLak >= 0 ? 'ເງິນທອນ' : 'ຍັງຂາດ'}
                    </span>
                    <div className="text-right">
                      <span
                        className={`text-lg font-bold tabular-nums whitespace-nowrap ${
                          changeLak >= 0
                            ? 'text-[#22C55E]'
                            : 'text-[#EF4444]'
                        }`}
                      >
                        {formatConverted(Math.abs(changeLak), displayCurrency)}
                      </span>
                      {displayCurrency !== 'LAK' && (
                        <p className="text-[11px] tabular-nums whitespace-nowrap text-slate-400">
                          {formatLAK(Math.abs(changeLak))}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Block 5: Collapsible Customer & Note (keeps checkout uncluttered) */}
            <section className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowCustomerFields((prev) => !prev)}
                className="w-full min-h-[46px] px-4 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <span>
                  ຂໍ້ມູນລູກຄ້າ / ໝາຍເຫດ
                  {customerName.trim() ? ` · ${customerName.trim()}` : ' (ບໍ່ບັງຄັບ)'}
                </span>
                {showCustomerFields ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {showCustomerFields && (
                <div className="px-4 pb-4 space-y-2.5">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => onChangeCustomerName(e.target.value)}
                    maxLength={VALIDATION_CONSTRAINTS.CUSTOMER_MAX}
                    placeholder="ຊື່ລູກຄ້າ"
                    className="w-full min-h-[44px] rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                  />
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => onChangeNote(e.target.value)}
                    maxLength={VALIDATION_CONSTRAINTS.NOTE_MAX}
                    placeholder="ໝາຍເຫດ / ປະກັນເພີ່ມເຕີມ"
                    className="w-full min-h-[44px] rounded-xl bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                  />
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Fixed / Sticky Bottom Checkout Footer with safe-area-inset-bottom */}
      <div className="shrink-0 px-4 sm:px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md space-y-3">
        <div className="space-y-1">
          {(totals.discountLak > 0 || totals.depositTotal > 0) && (
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>ລວມກ່ອນຫັກ</span>
              <span className="tabular-nums whitespace-nowrap">
                {formatConverted(totals.subtotal, displayCurrency)}
              </span>
            </div>
          )}
          {totals.discountLak > 0 && (
            <div className="flex items-center justify-between text-xs text-orange-600 dark:text-orange-400">
              <span>ສ່ວນຫຼຸດ</span>
              <span className="font-semibold tabular-nums whitespace-nowrap">
                -{formatConverted(totals.discountLak, displayCurrency)}
              </span>
            </div>
          )}
          {totals.depositTotal > 0 && (
            <div className="flex items-center justify-between text-xs text-[var(--brand-text)]">
              <span>ຫັກມັດຈຳແລ້ວ</span>
              <span className="font-semibold tabular-nums whitespace-nowrap">
                -{formatConverted(totals.depositTotal, displayCurrency)}
              </span>
            </div>
          )}

          <div className="flex items-baseline justify-between gap-3 pt-0.5">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {totals.depositTotal > 0 ? 'ຍອດຄ້າງຊຳລະ' : 'ຍອດຊຳລະສຸດທິ'}
            </span>
            <div className="text-right">
              <span className="text-2xl font-bold tabular-nums whitespace-nowrap text-[#22C55E]">
                {formatConverted(totals.balanceDueLak, displayCurrency)}
              </span>
              {displayCurrency !== 'LAK' && (
                <p className="text-[11px] tabular-nums whitespace-nowrap text-slate-400">
                  {formatLAK(totals.balanceDueLak)}
                </p>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={cart.length === 0 || isSubmitting}
          onClick={handleConfirm}
          className="w-full min-h-[52px] rounded-2xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-45 disabled:hover:bg-[#22C55E] text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{isSubmitting ? 'ກຳລັງບັນທຶກ...' : 'ຢືນຢັນການຂາຍ'}</span>
        </button>
      </div>
    </div>
  );
}
