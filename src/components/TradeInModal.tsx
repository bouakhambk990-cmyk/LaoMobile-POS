import { useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BatteryCharging,
  Camera,
  CheckCircle2,
  Repeat,
  ScanBarcode,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ConditionGrade,
  ImeiUnit,
  PaymentMethod,
  Product,
  ShopSettings,
} from '../types';
import { VALIDATION_CONSTRAINTS } from '../types';
import {
  db,
  getFriendlyFirestoreError,
  makeDeterministicImeiId,
  makeSafeId,
  OperationType,
} from '../lib/firebase';
import { generateLotCode, getConditionGradeLabel } from '../lib/format';
import { PRODUCT_STUDIO_IMAGES } from '../lib/seed';
import { triggerScanFeedback } from '../lib/feedback';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface TradeInModalProps {
  isOpen: boolean;
  uid: string;
  products: Product[];
  imeiUnits: ImeiUnit[];
  settings: ShopSettings;
  onClose: () => void;
}

const CONDITION_GRADES: { id: ConditionGrade; label: string; short: string }[] = [
  { id: 'A+', label: 'ເກຣດ A+ (99% ເໝືອນໃໝ່)', short: 'A+ (99%)' },
  { id: 'A', label: 'ເກຣດ A (95% ງາມຫຼາຍ)', short: 'A (95%)' },
  { id: 'B', label: 'ເກຣດ B (90% ມີຮອຍເລັກນ້ອຍ)', short: 'B (90%)' },
  { id: 'C', label: 'ເກຣດ C (ຕາມສະພາບ)', short: 'C (ໃຊ້ງານ)' },
];

async function compressDeviceImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ອ່ານໄຟລ໌ຮູບບໍ່ສຳເລັດ'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ໄຟລ໌ຮູບບໍ່ຖືກຕ້ອງ'));
      img.onload = () => {
        const maxSide = 320;
        let { width, height } = img;
        if (width > height && width > maxSide) {
          height = Math.round((height * maxSide) / width);
          width = maxSide;
        } else if (height >= width && height > maxSide) {
          width = Math.round((width * maxSide) / height);
          height = maxSide;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ບໍ່ສາມາດບີບອັດຮູບໄດ້'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.65);
        resolve(compressed.slice(0, VALIDATION_CONSTRAINTS.TRADE_IN_PHOTO_MAX));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function TradeInModal({
  isOpen,
  uid,
  products,
  imeiUnits,
  settings,
  onClose,
}: TradeInModalProps) {
  const [productMode, setProductMode] = useState<'existing' | 'new'>(
    products.length > 0 ? 'existing' : 'new'
  );
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');

  // New model fields
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('Apple');
  const [storage, setStorage] = useState('256GB');
  const [color, setColor] = useState('Titanium');
  const [sku, setSku] = useState('');
  const [imageUrl, setImageUrl] = useState(PRODUCT_STUDIO_IMAGES[0].url);

  // Used / Trade-in device fields
  const [imei, setImei] = useState('');
  const [batteryHealth, setBatteryHealth] = useState('92');
  const [conditionGrade, setConditionGrade] = useState<ConditionGrade>('A');
  const [conditionNotes, setConditionNotes] = useState('');
  const [tradeInPhotoUrl, setTradeInPhotoUrl] = useState('');
  const [buyCost, setBuyCost] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState('3');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');

  // Seller details
  const [sellerName, setSellerName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [sellerIdCard, setSellerIdCard] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await compressDeviceImage(file);
      setTradeInPhotoUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ອັບໂຫຼດຮູບບໍ່ສຳເລັດ');
    }
  };

  const handleScanImei = (code: string) => {
    const clean = code.trim();
    if (
      clean.length < VALIDATION_CONSTRAINTS.IMEI_MIN ||
      clean.length > VALIDATION_CONSTRAINTS.IMEI_MAX ||
      !VALIDATION_CONSTRAINTS.IMEI_REGEX.test(clean)
    ) {
      return { ok: false, message: 'ຮູບແບບເລກ IMEI ບໍ່ຖືກຕ້ອງ' };
    }
    setImei(clean);
    setScannerOpen(false);
    return { ok: true, message: `ອ່ານ IMEI ${clean} ສຳເລັດ` };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const cleanImei = imei.trim();
    if (
      cleanImei.length < VALIDATION_CONSTRAINTS.IMEI_MIN ||
      cleanImei.length > VALIDATION_CONSTRAINTS.IMEI_MAX ||
      !VALIDATION_CONSTRAINTS.IMEI_REGEX.test(cleanImei)
    ) {
      setError('ກະລຸນາປ້ອນ ຫຼື ສະແກນເລກ IMEI ໃຫ້ຖືກຕ້ອງ (6-32 ຕົວອັກສອນ)');
      return;
    }

    // Client duplicate IMEI guard
    if (imeiUnits.some((u) => u.imei.toLowerCase() === cleanImei.toLowerCase())) {
      setError(`ເລກ IMEI ${cleanImei} ມີຢູ່ໃນລະບົບແລ້ວ ບໍ່ສາມາດຮັບຊ້ຳໄດ້`);
      return;
    }

    const parsedCost = Math.round(Number(buyCost));
    const parsedSell = Math.round(Number(sellPrice));
    const parsedBattery = Math.max(0, Math.min(100, Math.round(Number(batteryHealth) || 0)));
    const parsedWarranty = Math.max(0, Math.min(60, Math.round(Number(warrantyMonths) || 0)));

    if (!Number.isFinite(parsedCost) || parsedCost < 0 || !Number.isFinite(parsedSell) || parsedSell <= 0) {
      setError('ກະລຸນາປ້ອນລາຄາຮັບຊື້ ແລະ ລາຄາຕັ້ງຂາຍໃຫ້ຖືກຕ້ອງ');
      return;
    }

    const cleanSeller = sellerName.trim().slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX);
    if (!cleanSeller) {
      setError('ກະລຸນາປ້ອນຊື່ຜູ້ຂາຍ / ລູກຄ້າທີ່ນຳເຄື່ອງມາ Trade-in');
      return;
    }

    setSaving(true);

    // Server-side duplicate IMEI check
    try {
      const dupSnap = await getDocs(
        query(
          collection(db, 'imei_units'),
          where('ownerId', '==', uid),
          where('imei', '==', cleanImei)
        )
      );
      if (!dupSnap.empty) {
        setError(`ພົບເລກ IMEI ຊ້ຳໃນຖານຂໍ້ມູນ: ${cleanImei}`);
        setSaving(false);
        return;
      }
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.LIST, 'imei_units'));
      setSaving(false);
      return;
    }

    const now = serverTimestamp();
    const batch = writeBatch(db);
    let targetProductId = '';
    let targetProductName = '';

    if (productMode === 'new') {
      const cleanName = name.trim().slice(0, VALIDATION_CONSTRAINTS.NAME_MAX);
      if (!cleanName) {
        setError('ກະລຸນາປ້ອນຊື່ລຸ້ນໂທລະສັບມືສອງ');
        setSaving(false);
        return;
      }
      const cleanSku =
        sku
          .trim()
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, VALIDATION_CONSTRAINTS.SKU_MAX) ||
        `USED-${Date.now().toString().slice(-6)}`;

      targetProductId = makeSafeId('prod');
      targetProductName = cleanName;

      batch.set(doc(db, 'products', targetProductId), {
        ownerId: uid,
        name: cleanName,
        brand: brand.trim().slice(0, VALIDATION_CONSTRAINTS.BRAND_MAX) || 'Other',
        category: 'smartphone',
        storage: storage.trim().slice(0, VALIDATION_CONSTRAINTS.STORAGE_MAX) || '128GB',
        color: color.trim().slice(0, VALIDATION_CONSTRAINTS.COLOR_MAX) || 'Standard',
        costPrice: parsedCost,
        sellPrice: parsedSell,
        stockCount: 1,
        lowStockThreshold: 1,
        imageUrl: imageUrl.slice(0, VALIDATION_CONSTRAINTS.IMAGE_URL_MAX),
        sku: cleanSku,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const existing = products.find((p) => p.id === selectedProductId);
      if (!existing) {
        setError('ກະລຸນາເລືອກລຸ້ນໂທລະສັບ');
        setSaving(false);
        return;
      }
      targetProductId = existing.id;
      targetProductName = existing.name;

      batch.update(doc(db, 'products', existing.id), {
        stockCount: existing.stockCount + 1,
        updatedAt: now,
      });
    }

    const lotCode = `TRD-${generateLotCode().replace('LOT-', '')}`;
    const cleanNotes = conditionNotes.trim().slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX);
    const cleanPhone = sellerPhone.trim().slice(0, VALIDATION_CONSTRAINTS.PHONE_MAX);
    const cleanIdCard = sellerIdCard.trim().slice(0, VALIDATION_CONSTRAINTS.ID_CARD_MAX);
    const unitId = makeDeterministicImeiId(uid, cleanImei);

    batch.set(doc(db, 'imei_units', unitId), {
      ownerId: uid,
      productId: targetProductId,
      productName: targetProductName,
      imei: cleanImei,
      status: 'in_stock',
      costPrice: parsedCost,
      sellPrice: parsedSell,
      saleId: '',
      lotCode,
      costCurrency: 'LAK',
      originalUnitCost: parsedCost,
      exchangeRate: 1,
      warrantyMonths: parsedWarranty,
      statusNote: `ຮັບຊື້ມືສອງ · ແບັດ ${parsedBattery}% · ${getConditionGradeLabel(conditionGrade)}`.slice(
        0,
        VALIDATION_CONSTRAINTS.REASON_MAX
      ),
      conditionType: 'used_trade_in',
      batteryHealth: parsedBattery,
      conditionGrade,
      conditionNotes: cleanNotes,
      tradeInPhotoUrl: tradeInPhotoUrl.slice(0, VALIDATION_CONSTRAINTS.TRADE_IN_PHOTO_MAX),
      sellerName: cleanSeller,
      sellerPhone: cleanPhone,
      sellerIdCard: cleanIdCard,
      createdAt: now,
      updatedAt: now,
    });

    // Financial Trade-in purchase expense record
    batch.set(doc(db, 'transactions', makeSafeId('trd')), {
      ownerId: uid,
      type: 'trade_in',
      totalRevenue: 0,
      totalCost: parsedCost,
      netProfit: 0,
      itemCount: 1,
      paymentMethod,
      customerName: cleanSeller,
      note: `ມືສອງ ແບັດ ${parsedBattery}% · ເກຣດ ${conditionGrade}${
        cleanPhone ? ` · ໂທ ${cleanPhone}` : ''
      }`.slice(0, VALIDATION_CONSTRAINTS.NOTE_MAX),
      itemsSummary: [
        `${targetProductName} [ມືສອງ] (IMEI: ${cleanImei})`.slice(
          0,
          VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
        ),
      ],
      status: 'completed',
      createdAt: now,
    });

    // Audit Log
    batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
      ownerId: uid,
      action: 'trade_in',
      productId: targetProductId,
      productName: targetProductName,
      unitId,
      imei: cleanImei,
      previousStatus: 'trade_in',
      newStatus: 'in_stock',
      quantityDelta: 1,
      reason: `ຮັບຊື້ມືສອງຈາກ ${cleanSeller} · ແບັດ ${parsedBattery}% · ເກຣດ ${conditionGrade}`.slice(
        0,
        VALIDATION_CONSTRAINTS.REASON_MAX
      ),
      lotCode,
      currency: 'LAK',
      originalCost: parsedCost,
      exchangeRate: 1,
      costLak: parsedCost,
      createdAt: now,
    });

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      onClose();
    } catch (err) {
      setError(getFriendlyFirestoreError(err, OperationType.WRITE, `imei_units/${unitId}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ຮັບຊື້ເຄື່ອງມືສອງ ແລະ Trade-in"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)]">
              <Repeat className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                ຮັບຊື້ເຄື່ອງມືສອງ / Trade-in
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ບັນທຶກ Battery Health, ສະພາບເຄື່ອງ, ຮູບຖ່າຍ ແລະ ຂໍ້ມູນຜູ້ຂາຍ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
          {/* Existing vs New Model Switch */}
          {products.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setProductMode('existing')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  productMode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                ເພີ່ມເຂົ້າລຸ້ນທີ່ມີຢູ່
              </button>
              <button
                type="button"
                onClick={() => setProductMode('new')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  productMode === 'new'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                ສ້າງລຸ້ນມືສອງໃໝ່
              </button>
            </div>
          )}

          {productMode === 'existing' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ເລືອກລຸ້ນໂທລະສັບ
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  const found = products.find((p) => p.id === e.target.value);
                  if (found && !sellPrice) setSellPrice(String(Math.round(found.sellPrice * 0.8)));
                }}
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.storage} · {p.color})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ຊື່ລຸ້ນໂທລະສັບ *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="ເຊັ່ນ: iPhone 15 Pro (ມືສອງ)"
                    className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ຍີ່ຫໍ້
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ຄວາມຈຸ
                  </label>
                  <input
                    type="text"
                    value={storage}
                    onChange={(e) => setStorage(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ສີ
                  </label>
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    SKU
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="USED-15P"
                    className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ຮູບໜ້າປົກລຸ້ນ
                </label>
                <select
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs"
                >
                  {PRODUCT_STUDIO_IMAGES.map((img) => (
                    <option key={img.url} value={img.url}>
                      {img.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* IMEI Input + Scan Button */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              ເລກ IMEI ເຄື່ອງມືສອງ *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={imei}
                onChange={(e) => setImei(e.target.value)}
                placeholder="ປ້ອນ ຫຼື ສະແກນເລກ IMEI 15 ຫຼັກ..."
                className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-mono-num text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[44px] px-3.5 sm:px-4 shrink-0 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ScanBarcode className="h-4 w-4 shrink-0" />
                ສະແກນ
              </button>
            </div>
          </div>

          {/* Device Inspection: Battery Health + Grade + Photo */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <BatteryCharging className="h-4 w-4 text-[#22C55E]" />
              ກວດສະພາບເຄື່ອງ & ຖ່າຍຮູບຕົວຈິງ
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ສຸຂະພາບແບັດ (Battery Health %)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={batteryHealth}
                  onChange={(e) => setBatteryHealth(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ໄລຍະປະກັນຮ້ານ (ເດືອນ)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={warrantyMonths}
                  onChange={(e) => setWarrantyMonths(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                ເກຣດສະພາບພາຍນອກ
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CONDITION_GRADES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setConditionGrade(g.id)}
                    className={`min-h-[38px] px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      conditionGrade === g.id
                        ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {g.short}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                ລາຍລະອຽດຕຳໜິ / ອຸປະກອນທີ່ຕິດມາ
              </label>
              <input
                type="text"
                value={conditionNotes}
                onChange={(e) => setConditionNotes(e.target.value)}
                maxLength={VALIDATION_CONSTRAINTS.NOTE_MAX}
                placeholder="ເຊັ່ນ: ໜ້າຈໍແທ້ True Tone ປົກກະຕິ, ມີກ່ອງ + ສາຍສາກ, ຂອບລຸ່ມມີຮອຍເລັກນ້ອຍ"
                className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-xs"
              />
            </div>

            {/* Real Device Photo Capture / Upload */}
            <div className="flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              {tradeInPhotoUrl ? (
                <div className="flex items-center gap-3 w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5">
                  <img
                    src={tradeInPhotoUrl}
                    alt="ຮູບເຄື່ອງມືສອງ"
                    className="h-14 w-14 rounded-lg object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      ແນບຮູບຕົວຈິງແລ້ວ
                    </p>
                    <p className="text-[11px] text-slate-500">
                      ບີບອັດຂະໜາດອັດຕະໂນມັດພ້ອມບັນທຶກ
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTradeInPhotoUrl('')}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                    aria-label="ລຶບຮູບ"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[44px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Camera className="h-4 w-4 text-[var(--brand-text)]" />
                  ຖ່າຍຮູບ / ເລືອກຮູບເຄື່ອງຕົວຈິງ (ທາງເລືອກ)
                </button>
              )}
            </div>
          </div>

          {/* Pricing & Payment */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ລາຄາຮັບຊື້ເຂົ້າ (₭) *
              </label>
              <input
                type="number"
                value={buyCost}
                onChange={(e) => setBuyCost(e.target.value)}
                placeholder="15000000"
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ລາຄາຕັ້ງຂາຍໜ້າຮ້ານ (₭) *
              </label>
              <input
                type="number"
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                placeholder="17900000"
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm font-mono-num"
              />
            </div>
          </div>

          {/* Seller Information */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-[var(--brand-text)]" />
              ຂໍ້ມູນຜູ້ຂາຍ / ລູກຄ້າ Trade-in
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ຊື່ ແລະ ນາມສະກຸນຜູ້ຂາຍ *
                </label>
                <input
                  type="text"
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  maxLength={VALIDATION_CONSTRAINTS.CUSTOMER_MAX}
                  placeholder="ເຊັ່ນ: ທ້າວ ບຸນມີ ໄຊຍະວົງ"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ເບີໂທຕິດຕໍ່
                </label>
                <input
                  type="text"
                  value={sellerPhone}
                  onChange={(e) => setSellerPhone(e.target.value)}
                  maxLength={VALIDATION_CONSTRAINTS.PHONE_MAX}
                  placeholder="020 XXXX XXXX"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ເລກບັດປະຈຳຕົວ / ພາດສະປອດ
                </label>
                <input
                  type="text"
                  value={sellerIdCard}
                  onChange={(e) => setSellerIdCard(e.target.value)}
                  maxLength={VALIDATION_CONSTRAINTS.ID_CARD_MAX}
                  placeholder="ສຳລັບອ້າງອີງຄວາມປອດໄພ"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ຊ່ອງທາງຈ່າຍເງິນໃຫ້ຜູ້ຂາຍ
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm"
                >
                  <option value="cash">ເງິນສົດ</option>
                  <option value="qr_bcel">BCEL One QR</option>
                  <option value="transfer">ໂອນທະນາຄານ</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3.5 py-2.5 text-xs font-medium">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="h-4.5 w-4.5" />
            {saving ? 'ກຳລັງບັນທຶກເຂົ້າຄັງ...' : 'ບັນທຶກຮັບເຂົ້າເຄື່ອງມືສອງ / Trade-in'}
          </button>
        </form>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="restock"
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
        onClose={() => setScannerOpen(false)}
        onScanResult={handleScanImei}
      />
    </div>
  );
}
