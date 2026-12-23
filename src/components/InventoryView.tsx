import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Archive,
  Barcode,
  BellRing,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardEdit,
  FileBadge2,
  Headphones,
  History,
  Lock,
  Package,
  PackagePlus,
  Plus,
  Repeat,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuditAction,
  ImeiStatus,
  ImeiUnit,
  LotCurrency,
  Product,
  ProductCategory,
  ShopSettings,
  StockAuditLog,
  StocktakeSession,
  TransactionRecord,
} from '../types';
import { DEFAULT_EXCHANGE_RATES, VALIDATION_CONSTRAINTS } from '../types';
import {
  db,
  getFriendlyFirestoreError,
  makeDeterministicImeiId,
  makeSafeId,
  OperationType,
} from '../lib/firebase';
import {
  formatDateTime,
  formatLAK,
  formatMoney,
  generateLotCode,
  generateSampleImei,
  getAuditActionLabel,
  getConditionGradeLabel,
  getImeiStatusMeta,
} from '../lib/format';
import { PRODUCT_STUDIO_IMAGES } from '../lib/seed';
import { triggerScanFeedback } from '../lib/feedback';
import { ProductImage } from './ProductImage';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ImeiWarrantyModal } from './ImeiWarrantyModal';
import { StockAdjustmentModal } from './StockAdjustmentModal';
import { TradeInModal } from './TradeInModal';
import { StocktakeView } from './StocktakeView';
import type { WarrantyCardData } from './WarrantyCardModal';
import {
  ProductArchiveDeleteModal,
  type ProductDependencyStats,
} from './ProductArchiveDeleteModal';

interface InventoryViewProps {
  uid: string;
  products: Product[];
  imeiUnits: ImeiUnit[];
  transactions: TransactionRecord[];
  auditLogs: StockAuditLog[];
  stocktakeSessions: StocktakeSession[];
  settings: ShopSettings;
  isOwnerMode: boolean;
  onRequestOwnerPin: (afterUnlock?: () => void) => void;
  onOpenWarrantyCard: (data: WarrantyCardData) => void;
  onSeedDemo: () => Promise<void>;
  isSeeding: boolean;
  preselectedRestockProductId?: string | null;
  onClearPreselectedRestock?: () => void;
}

export function InventoryView({
  uid,
  products,
  imeiUnits,
  transactions,
  auditLogs,
  stocktakeSessions,
  settings,
  isOwnerMode,
  onRequestOwnerPin,
  onOpenWarrantyCard,
  onSeedDemo,
  isSeeding,
  preselectedRestockProductId,
  onClearPreselectedRestock,
}: InventoryViewProps) {
  const [subView, setSubView] = useState<'catalog' | 'stocktake' | 'audit'>('catalog');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'in_stock' | 'low' | 'out' | 'discontinued'
  >('all');
  const [archiveTargetProduct, setArchiveTargetProduct] = useState<Product | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Audit Log filters
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AuditAction>('all');

  // Modals
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);
  const [inspectStatusFilter, setInspectStatusFilter] = useState<'all' | ImeiStatus>('all');
  const [warrantyModalState, setWarrantyModalState] = useState<{
    open: boolean;
    unit: ImeiUnit | null;
  }>({ open: false, unit: null });
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [adjustmentProductId, setAdjustmentProductId] = useState<string | undefined>(undefined);
  const [tradeInModalOpen, setTradeInModalOpen] = useState(false);

  // Per-model Reorder Level Modal
  const [reorderProduct, setReorderProduct] = useState<Product | null>(null);
  const [reorderValue, setReorderValue] = useState('2');
  const [savingReorder, setSavingReorder] = useState(false);

  // Restock / New Product Modal State
  const [restockModalOpen, setRestockModalOpen] = useState(Boolean(preselectedRestockProductId));
  const [restockMode, setRestockMode] = useState<'existing' | 'new'>('existing');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    preselectedRestockProductId || ''
  );

  // New Product Fields
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('Apple');
  const [newCategory, setNewCategory] = useState<ProductCategory>('smartphone');
  const [newStorage, setNewStorage] = useState('256GB');
  const [newColor, setNewColor] = useState('Titanium');
  const [newSku, setNewSku] = useState('');
  const [newImageUrl, setNewImageUrl] = useState(PRODUCT_STUDIO_IMAGES[0].url);
  const [lowThreshold, setLowThreshold] = useState('2');

  // Multi-currency Lot Cost & IMEI Capture State
  const [lotCode, setLotCode] = useState(generateLotCode);
  const [costCurrency, setCostCurrency] = useState<LotCurrency>('LAK');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [costPriceInput, setCostPriceInput] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState('12');
  const [supplierName, setSupplierName] = useState('');
  const [imeiDraft, setImeiDraft] = useState('');
  const [capturedImeis, setCapturedImeis] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quickRestockScannerOpen, setQuickRestockScannerOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Open modal if preselected from Dashboard Low-Stock alert
  useEffect(() => {
    if (!preselectedRestockProductId) return;
    const found = products.find((p) => p.id === preselectedRestockProductId);
    if (found) {
      setSelectedProductId(found.id);
      setRestockMode('existing');
      setCostCurrency('LAK');
      setExchangeRate('1');
      setCostPriceInput(String(found.costPrice));
      setSellPrice(String(found.sellPrice));
      setLotCode(generateLotCode());
      setRestockModalOpen(true);
      onClearPreselectedRestock?.();
    }
  }, [preselectedRestockProductId, products, onClearPreselectedRestock]);

  const existingImeiSet = useMemo(
    () => new Set(imeiUnits.map((u) => u.imei.toLowerCase())),
    [imeiUnits]
  );

  const unitsByProduct = useMemo(() => {
    const map = new Map<string, ImeiUnit[]>();
    for (const u of imeiUnits) {
      const list = map.get(u.productId) || [];
      list.push(u);
      map.set(u.productId, list);
    }
    return map;
  }, [imeiUnits]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const discontinued = Boolean(p.isDiscontinued);
      if (statusFilter === 'discontinued') {
        if (!discontinued) return false;
      } else {
        if (discontinued) return false;
        const isOut = p.stockCount === 0;
        const isLow = p.stockCount > 0 && p.stockCount <= p.lowStockThreshold;
        if (statusFilter === 'in_stock' && (isOut || isLow)) return false;
        if (statusFilter === 'low' && !isLow) return false;
        if (statusFilter === 'out' && !isOut) return false;
      }

      if (!q) return true;
      const matchesMeta =
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.color.toLowerCase().includes(q);
      const units = unitsByProduct.get(p.id) || [];
      const matchesImei = units.some(
        (u) =>
          u.imei.toLowerCase().includes(q) ||
          (u.lotCode && u.lotCode.toLowerCase().includes(q))
      );
      return matchesMeta || matchesImei;
    });
  }, [products, statusFilter, search, unitsByProduct]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditActionFilter !== 'all' && log.action !== auditActionFilter) return false;
      if (!q) return true;
      return (
        log.productName.toLowerCase().includes(q) ||
        log.imei.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.lotCode.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditActionFilter, auditSearch]);

  const computedUnitCostLak = useMemo(() => {
    const raw = Number(costPriceInput);
    const rate = costCurrency === 'LAK' ? 1 : Number(exchangeRate);
    if (!Number.isFinite(raw) || raw < 0 || !Number.isFinite(rate) || rate <= 0) return 0;
    return Math.round(raw * rate);
  }, [costPriceInput, costCurrency, exchangeRate]);

  const handleCurrencyChange = (nextCurr: LotCurrency) => {
    setCostCurrency(nextCurr);
    setExchangeRate(String(DEFAULT_EXCHANGE_RATES[nextCurr]));
    if (nextCurr === 'LAK' && selectedProductId && restockMode === 'existing') {
      const p = products.find((item) => item.id === selectedProductId);
      if (p) setCostPriceInput(String(p.costPrice));
    } else if (nextCurr !== 'LAK') {
      const currentLak = computedUnitCostLak;
      if (currentLak > 0) {
        const converted = currentLak / DEFAULT_EXCHANGE_RATES[nextCurr];
        setCostPriceInput(String(Math.round(converted * 100) / 100));
      }
    }
  };

  const openRestockForProduct = (product?: Product) => {
    setFormError('');
    setCapturedImeis([]);
    setImeiDraft('');
    setSupplierName('');
    setLotCode(generateLotCode());
    setCostCurrency('LAK');
    setExchangeRate('1');
    setWarrantyMonths('12');

    if (product) {
      setRestockMode('existing');
      setSelectedProductId(product.id);
      setCostPriceInput(String(product.costPrice));
      setSellPrice(String(product.sellPrice));
    } else if (products.length > 0) {
      setRestockMode('existing');
      setSelectedProductId(products[0].id);
      setCostPriceInput(String(products[0].costPrice));
      setSellPrice(String(products[0].sellPrice));
    } else {
      setRestockMode('new');
      setSelectedProductId('');
      setCostPriceInput('');
      setSellPrice('');
    }
    setRestockModalOpen(true);
  };

  const openNewProductModal = () => {
    setFormError('');
    setCapturedImeis([]);
    setImeiDraft('');
    setSupplierName('');
    setLotCode(generateLotCode());
    setCostCurrency('LAK');
    setExchangeRate('1');
    setWarrantyMonths('12');
    setRestockMode('new');
    setNewName('');
    setNewBrand('Apple');
    setNewCategory('smartphone');
    setNewStorage('256GB');
    setNewColor('Natural Titanium');
    setNewSku(`SKU-${Math.floor(10000 + Math.random() * 89999)}`);
    setCostPriceInput('');
    setSellPrice('');
    setLowThreshold('2');
    setRestockModalOpen(true);
  };

  const handleQuickBoxScanRestock = (rawCode: string): { ok: boolean; message: string } => {
    const cleaned = rawCode.trim().replace(/\s+/g, '');
    const lower = cleaned.toLowerCase();

    const matchedBySku = products.find(
      (p) => p.sku.toLowerCase() === lower || p.name.toLowerCase() === lower
    );

    if (matchedBySku) {
      setQuickRestockScannerOpen(false);
      openRestockForProduct(matchedBySku);
      return {
        ok: true,
        message: `ດຶງຂໍ້ມູນ ${matchedBySku.name} (${matchedBySku.storage} · ${matchedBySku.color}) ສຳເລັດ`,
      };
    }

    if (existingImeiSet.has(lower)) {
      return { ok: false, message: `IMEI ${cleaned} ຊ້ຳ! ມີຢູ່ໃນຄັງສິນຄ້າແລ້ວ` };
    }

    const prefix = cleaned.slice(0, 6);
    const sampleUnit =
      prefix.length >= 6 ? imeiUnits.find((u) => u.imei.startsWith(prefix)) : undefined;
    const matchedByTac = sampleUnit
      ? products.find((p) => p.id === sampleUnit.productId)
      : products[0];

    setQuickRestockScannerOpen(false);
    if (matchedByTac) {
      openRestockForProduct(matchedByTac);
      setCapturedImeis([cleaned]);
      return {
        ok: true,
        message: `ດຶງຂໍ້ມູນ ${matchedByTac.name} ພ້ອມ IMEI ${cleaned}`,
      };
    }

    openNewProductModal();
    setCapturedImeis([cleaned]);
    return { ok: true, message: `ເພີ່ມ IMEI ${cleaned} ສຳລັບລຸ້ນໃໝ່` };
  };

  const addCapturedImei = (raw: string): { ok: boolean; message: string } => {
    const cleaned = raw.trim().replace(/\s+/g, '');
    if (
      cleaned.length < VALIDATION_CONSTRAINTS.IMEI_MIN ||
      cleaned.length > VALIDATION_CONSTRAINTS.IMEI_MAX ||
      !VALIDATION_CONSTRAINTS.IMEI_REGEX.test(cleaned)
    ) {
      return { ok: false, message: 'ເລກ IMEI ຕ້ອງມີ 6-32 ຕົວອັກສອນ/ຕົວເລກ' };
    }
    if (
      capturedImeis.some((i) => i.toLowerCase() === cleaned.toLowerCase()) ||
      existingImeiSet.has(cleaned.toLowerCase())
    ) {
      return { ok: false, message: `IMEI ${cleaned} ຊ້ຳ! ມີຢູ່ໃນລະບົບແລ້ວ` };
    }
    if (capturedImeis.length >= 25) {
      return { ok: false, message: 'ຮັບເຂົ້າໄດ້ສູງສຸດ 25 ເຄື່ອງຕໍ່ລັອດ' };
    }
    setCapturedImeis((prev) => [...prev, cleaned]);
    setImeiDraft('');
    setFormError('');
    return { ok: true, message: `ເພີ່ມ IMEI ${cleaned} ສຳເລັດ` };
  };

  const handleSaveRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError('');

    const rawOriginalCost = Number(costPriceInput);
    const parsedRate = costCurrency === 'LAK' ? 1 : Number(exchangeRate);
    const parsedCostLak = Math.round(rawOriginalCost * parsedRate);
    const parsedSell = Number(sellPrice);
    const parsedWarranty = Math.max(0, Math.min(60, Math.round(Number(warrantyMonths) || 0)));

    if (
      !Number.isFinite(rawOriginalCost) ||
      rawOriginalCost < 0 ||
      !Number.isFinite(parsedRate) ||
      parsedRate <= 0 ||
      !Number.isFinite(parsedSell) ||
      parsedSell <= 0
    ) {
      setFormError('ກະລຸນາປ້ອນຕົ້ນທຶນ, ອັດຕາແລກປ່ຽນ ແລະ ລາຄາຂາຍໃຫ້ຖືກຕ້ອງ');
      return;
    }

    if (capturedImeis.length === 0) {
      setFormError('ກະລຸນາສະແກນ ຫຼື ປ້ອນເລກ IMEI ຢ່າງໜ້ອຍ 1 ເຄື່ອງ');
      return;
    }

    setIsSaving(true);

    // Server-side duplicate IMEI verification before batch write
    try {
      for (const code of capturedImeis) {
        const dupSnap = await getDocs(
          query(
            collection(db, 'imei_units'),
            where('ownerId', '==', uid),
            where('imei', '==', code)
          )
        );
        if (!dupSnap.empty) {
          setFormError(`ບໍ່ສາມາດບັນທຶກໄດ້: ພົບເລກ IMEI ຊ້ຳ (${code}) ໃນຖານຂໍ້ມູນ`);
          setIsSaving(false);
          return;
        }
      }
    } catch (error) {
      setFormError(getFriendlyFirestoreError(error, OperationType.LIST, 'imei_units'));
      setIsSaving(false);
      return;
    }

    let targetProductId = selectedProductId;
    let targetProductName = '';
    const cleanLotCode = (lotCode.trim() || generateLotCode()).slice(
      0,
      VALIDATION_CONSTRAINTS.LOT_CODE_MAX
    );
    const now = serverTimestamp();
    const batch = writeBatch(db);

    if (restockMode === 'new') {
      const cleanName = newName.trim().slice(0, VALIDATION_CONSTRAINTS.NAME_MAX);
      const cleanBrand = newBrand.trim().slice(0, VALIDATION_CONSTRAINTS.BRAND_MAX);
      const cleanStorage = newStorage.trim().slice(0, VALIDATION_CONSTRAINTS.STORAGE_MAX);
      const cleanColor = newColor.trim().slice(0, VALIDATION_CONSTRAINTS.COLOR_MAX);
      const cleanSku = (newSku.trim() || `SKU-${Date.now().toString(36).toUpperCase()}`)
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, VALIDATION_CONSTRAINTS.SKU_MAX);

      if (!cleanName || !cleanBrand || !cleanSku) {
        setFormError('ກະລຸນາປ້ອນຊື່ລຸ້ນ, ຍີ່ຫໍ້ ແລະ ລະຫັດ SKU ໃຫ້ຄົບຖ້ວນ');
        setIsSaving(false);
        return;
      }

      targetProductId = makeSafeId('prod');
      targetProductName = cleanName;
      const thresholdInt = Math.max(0, Math.min(1000, Math.round(Number(lowThreshold) || 2)));

      batch.set(doc(db, 'products', targetProductId), {
        ownerId: uid,
        name: cleanName,
        brand: cleanBrand,
        category: newCategory,
        storage: cleanStorage || 'Standard',
        color: cleanColor || 'Default',
        costPrice: parsedCostLak,
        sellPrice: Math.round(parsedSell),
        stockCount: capturedImeis.length,
        lowStockThreshold: thresholdInt,
        imageUrl: newImageUrl.slice(0, VALIDATION_CONSTRAINTS.IMAGE_URL_MAX),
        sku: cleanSku,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const existingProd = products.find((p) => p.id === selectedProductId);
      if (!existingProd) {
        setFormError('ກະລຸນາເລືອກລຸ້ນໂທລະສັບທີ່ຕ້ອງການຮັບເຂົ້າ');
        setIsSaving(false);
        return;
      }
      targetProductId = existingProd.id;
      targetProductName = existingProd.name;

      batch.update(doc(db, 'products', existingProd.id), {
        stockCount: existingProd.stockCount + capturedImeis.length,
        costPrice: parsedCostLak,
        sellPrice: Math.round(parsedSell),
        updatedAt: now,
      });
    }

    // Create deterministic-ID IMEI units with lot currency & warranty metadata
    for (const imei of capturedImeis) {
      const unitId = makeDeterministicImeiId(uid, imei);
      batch.set(doc(db, 'imei_units', unitId), {
        ownerId: uid,
        productId: targetProductId,
        productName: targetProductName,
        imei,
        status: 'in_stock',
        costPrice: parsedCostLak,
        sellPrice: Math.round(parsedSell),
        saleId: '',
        lotCode: cleanLotCode,
        costCurrency,
        originalUnitCost: rawOriginalCost,
        exchangeRate: parsedRate,
        warrantyMonths: parsedWarranty,
        statusNote: `ຮັບເຂົ້າລັອດ ${cleanLotCode}`,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Record Restock financial expense transaction
    const txId = makeSafeId('restock');
    const totalCostLak = parsedCostLak * capturedImeis.length;
    const totalOriginalCost = rawOriginalCost * capturedImeis.length;
    const currencyNote =
      costCurrency === 'LAK'
        ? `ລັອດ ${cleanLotCode}`
        : `ລັອດ ${cleanLotCode} · ${formatMoney(totalOriginalCost, costCurrency)} (ອັດຕາ ${parsedRate})`;

    const summaryLines = capturedImeis
      .map((imei) =>
        `${targetProductName} (IMEI: ${imei})`.slice(
          0,
          VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_LINE_MAX
        )
      )
      .slice(0, VALIDATION_CONSTRAINTS.ITEMS_SUMMARY_MAX_COUNT);

    batch.set(doc(db, 'transactions', txId), {
      ownerId: uid,
      type: 'restock',
      totalRevenue: 0,
      totalCost: totalCostLak,
      netProfit: 0,
      itemCount: capturedImeis.length,
      paymentMethod: 'transfer',
      customerName:
        supplierName.trim().slice(0, VALIDATION_CONSTRAINTS.CUSTOMER_MAX) ||
        'ຮັບສິນຄ້າເຂົ້າຄັງ',
      note: `${currencyNote} (${capturedImeis.length} ເຄື່ອງ)`.slice(
        0,
        VALIDATION_CONSTRAINTS.NOTE_MAX
      ),
      itemsSummary: summaryLines,
      status: 'completed',
      createdAt: now,
    });

    // Record Lot Restock in Stock Audit Log
    batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
      ownerId: uid,
      action: 'restock_lot',
      productId: targetProductId,
      productName: targetProductName,
      unitId: '',
      imei:
        capturedImeis.length === 1
          ? capturedImeis[0]
          : `${capturedImeis.length} ເຄື່ອງ`,
      previousStatus: 'lot_in',
      newStatus: 'in_stock',
      quantityDelta: capturedImeis.length,
      reason: `ຮັບເຂົ້າລັອດ ${cleanLotCode} · ${
        supplierName.trim() || 'ຜູ້ສະໜອງທົ່ວໄປ'
      } (${formatMoney(rawOriginalCost, costCurrency)}/ເຄື່ອງ)`.slice(
        0,
        VALIDATION_CONSTRAINTS.REASON_MAX
      ),
      lotCode: cleanLotCode,
      currency: costCurrency,
      originalCost: totalOriginalCost,
      exchangeRate: parsedRate,
      costLak: totalCostLak,
      createdAt: now,
    });

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      setRestockModalOpen(false);
      setCapturedImeis([]);
    } catch (error) {
      setFormError(getFriendlyFirestoreError(error, OperationType.WRITE, `products/${targetProductId}`));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveReorderLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reorderProduct || savingReorder) return;
    const nextThreshold = Math.max(0, Math.min(1000, Math.round(Number(reorderValue) || 0)));

    setSavingReorder(true);
    const now = serverTimestamp();
    const batch = writeBatch(db);

    batch.update(doc(db, 'products', reorderProduct.id), {
      lowStockThreshold: nextThreshold,
      updatedAt: now,
    });

    batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
      ownerId: uid,
      action: 'reorder_update',
      productId: reorderProduct.id,
      productName: reorderProduct.name,
      unitId: '',
      imei: '',
      previousStatus: String(reorderProduct.lowStockThreshold),
      newStatus: String(nextThreshold),
      quantityDelta: 0,
      reason: `ປັບຈຸດເຕືອນສິນຄ້າໃກ້ໝົດຈາກ ${reorderProduct.lowStockThreshold} ເປັນ ${nextThreshold} ເຄື່ອງ`,
      lotCode: '',
      currency: '',
      originalCost: 0,
      exchangeRate: 0,
      costLak: 0,
      createdAt: now,
    });

    try {
      await batch.commit();
      triggerScanFeedback({
        hapticEnabled: settings.hapticEnabled,
        soundEnabled: settings.soundEnabled,
        type: 'success',
      });
      setReorderProduct(null);
    } catch (error) {
      showActionNotice('err', getFriendlyFirestoreError(error, OperationType.UPDATE, `products/${reorderProduct.id}`));
    } finally {
      setSavingReorder(false);
    }
  };

  const handleDeleteInStockUnit = async (unit: ImeiUnit) => {
    if (unit.status !== 'in_stock' || unit.saleId) return;
    const prod = products.find((p) => p.id === unit.productId);
    const now = serverTimestamp();
    const batch = writeBatch(db);
    batch.delete(doc(db, 'imei_units', unit.id));
    if (prod) {
      batch.update(doc(db, 'products', prod.id), {
        stockCount: Math.max(0, prod.stockCount - 1),
        updatedAt: now,
      });
    }
    batch.set(doc(db, 'stock_audit_logs', makeSafeId('audit')), {
      ownerId: uid,
      action: 'stock_adjust',
      productId: unit.productId,
      productName: unit.productName,
      unitId: unit.id,
      imei: unit.imei,
      previousStatus: 'in_stock',
      newStatus: 'deleted',
      quantityDelta: -1,
      reason: 'ລຶບເລກ IMEI ອອກຈາກລາຍການພ້ອມຂາຍ',
      lotCode: unit.lotCode || '',
      currency: unit.costCurrency || 'LAK',
      originalCost: unit.originalUnitCost ?? unit.costPrice,
      exchangeRate: unit.exchangeRate ?? 1,
      costLak: unit.costPrice,
      createdAt: now,
    });
    try {
      await batch.commit();
    } catch (error) {
      showActionNotice('err', getFriendlyFirestoreError(error, OperationType.DELETE, `imei_units/${unit.id}`));
    }
  };

  const showActionNotice = (type: 'ok' | 'err', text: string) => {
    setActionNotice({ type, text });
    window.setTimeout(() => {
      setActionNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const getProductDependencyStats = (product: Product): ProductDependencyStats => {
    const units = unitsByProduct.get(product.id) || [];
    const inStockCount = units.filter((u) => u.status === 'in_stock').length;
    const reservedCount = units.filter((u) => u.status === 'reserved').length;
    const claimCount = units.filter((u) => u.status === 'warranty_claim').length;
    const soldCount = units.filter((u) => u.status === 'sold').length;
    const saleIds = new Set(units.map((u) => u.saleId).filter(Boolean));
    const lowerName = product.name.trim().toLowerCase();

    const linkedTxCount = transactions.filter(
      (t) =>
        saleIds.has(t.id) ||
        t.itemsSummary.some((line) => line.toLowerCase().includes(lowerName))
    ).length;

    const linkedWarrantyOrSaleAuditCount = auditLogs.filter(
      (l) =>
        l.productId === product.id &&
        (l.action === 'sale' ||
          l.action === 'warranty_claim' ||
          l.action === 'return_exchange' ||
          l.action === 'void_sale' ||
          l.action === 'booking')
    ).length;

    const canDeletePermanently =
      units.length === 0 &&
      linkedTxCount === 0 &&
      linkedWarrantyOrSaleAuditCount === 0 &&
      product.stockCount === 0;

    return {
      inStockCount,
      reservedCount,
      claimCount,
      soldCount,
      totalImeiCount: units.length,
      linkedTxCount,
      linkedWarrantyOrSaleAuditCount,
      canDeletePermanently,
    };
  };

  const requestManageProduct = (product: Product) => {
    onRequestOwnerPin(() => setArchiveTargetProduct(product));
  };

  const handleDiscontinueProduct = async (product: Product) => {
    setIsArchiving(true);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isDiscontinued: true,
        discontinuedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setArchiveTargetProduct(null);
      if (inspectProduct?.id === product.id) setInspectProduct(null);
      showActionNotice(
        'ok',
        `ເກັບລຸ້ນ ${product.name} ເຂົ້າຄັງເກົ່າ / ຢຸດຈຳໜ່າຍແລ້ວ (ເຊື່ອງຈາກ POS)`
      );
    } catch (error) {
      showActionNotice('err', getFriendlyFirestoreError(error, OperationType.UPDATE, `products/${product.id}`));
    } finally {
      setIsArchiving(false);
    }
  };

  const handleRestoreProduct = async (product: Product) => {
    setIsArchiving(true);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isDiscontinued: false,
        updatedAt: serverTimestamp(),
      });
      setArchiveTargetProduct(null);
      showActionNotice('ok', `ເປີດຈຳໜ່າຍລຸ້ນ ${product.name} ຄືນໃນໜ້າ POS ແລ້ວ`);
    } catch (error) {
      showActionNotice('err', getFriendlyFirestoreError(error, OperationType.UPDATE, `products/${product.id}`));
    } finally {
      setIsArchiving(false);
    }
  };

  const handlePermanentDeleteProduct = async (product: Product) => {
    const stats = getProductDependencyStats(product);
    if (!stats.canDeletePermanently) {
      showActionNotice(
        'err',
        'ລຸ້ນນີ້ມີປະຫວັດຫຼື IMEI ຜູກຢູ່ — ກະລຸນາເລືອກ "ຢຸດຈຳໜ່າຍ" ແທນ'
      );
      return;
    }
    setIsArchiving(true);
    try {
      await deleteDoc(doc(db, 'products', product.id));
      setArchiveTargetProduct(null);
      if (inspectProduct?.id === product.id) setInspectProduct(null);
      showActionNotice('ok', `ລົບລຸ້ນ ${product.name} ຖາວອນແລ້ວ`);
    } catch (error) {
      showActionNotice('err', getFriendlyFirestoreError(error, OperationType.DELETE, `products/${product.id}`));
    } finally {
      setIsArchiving(false);
    }
  };

  const activeProducts = products.filter((p) => !p.isDiscontinued);
  const discontinuedCount = products.filter((p) => p.isDiscontinued).length;
  const lowStockCount = activeProducts.filter(
    (p) => p.stockCount > 0 && p.stockCount <= p.lowStockThreshold
  ).length;
  const outStockCount = activeProducts.filter((p) => p.stockCount === 0).length;
  const reservedTotal = imeiUnits.filter((u) => u.status === 'reserved').length;
  const claimTotal = imeiUnits.filter((u) => u.status === 'warranty_claim').length;

  const inspectedUnits = useMemo(() => {
    if (!inspectProduct) return [];
    const list = unitsByProduct.get(inspectProduct.id) || [];
    if (inspectStatusFilter === 'all') return list;
    return list.filter((u) => u.status === inspectStatusFilter);
  }, [inspectProduct, unitsByProduct, inspectStatusFilter]);

  return (
    <div className="space-y-6">
      {/* Top Sub-View Switcher: Inventory Catalog vs Stocktake vs Real-Time Audit Log */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start overflow-x-auto scroll-x-touch max-w-full">
          <button
            type="button"
            onClick={() => setSubView('catalog')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subView === 'catalog'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Package className="h-4 w-4" />
            ຄັງສິນຄ້າ ({activeProducts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('stocktake')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subView === 'stocktake'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" />
            ກວດນັບສະຕັອກ
          </button>
          <button
            type="button"
            onClick={() => setSubView('audit')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subView === 'audit'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <History className="h-4 w-4" />
            Audit Log ({auditLogs.length})
          </button>
        </div>

        {/* Live Lifecycle Counters & Quick Actions */}
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
          <button
            type="button"
            onClick={() => setTradeInModalOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/15 border border-orange-500/20 text-orange-600 dark:text-orange-400 font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Repeat className="h-4 w-4" />
            ຮັບຊື້ມືສອງ / Trade-in
          </button>
          <button
            type="button"
            onClick={() => setWarrantyModalState({ open: true, unit: null })}
            className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-slate-800 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4 text-[var(--brand-text)]" />
            ກວດ IMEI · ຈອງ {reservedTotal} · ເຄລມ {claimTotal}
          </button>
          {products.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAdjustmentProductId(products[0]?.id);
                setAdjustmentModalOpen(true);
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-yellow-500 text-slate-800 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ClipboardEdit className="h-4 w-4 text-yellow-500" />
              ປັບຍອດ
            </button>
          )}
        </div>
      </div>

      {subView === 'stocktake' ? (
        <StocktakeView
          uid={uid}
          imeiUnits={imeiUnits}
          sessions={stocktakeSessions}
          settings={settings}
        />
      ) : subView === 'catalog' ? (
        <>
          {/* Toolbar Header */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ຄົ້ນຫາລຸ້ນ, ລະຫັດລັອດ, SKU ຫຼື ເລກ IMEI..."
                  className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 pl-10 pr-4 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setQuickRestockScannerOpen(true)}
                  className="min-h-[46px] px-5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="h-4.5 w-4.5" />
                  ສະແກນບາໂຄດຮັບເຂົ້າ
                </button>
                <button
                  type="button"
                  onClick={openNewProductModal}
                  className="min-h-[46px] px-4 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="h-4.5 w-4.5" />
                  ເພີ່ມລຸ້ນໃໝ່
                </button>
              </div>
            </div>

            {/* Status Filter Tabs (Green = Sufficient, Yellow = Low, Red = Out, Slate = Discontinued) */}
            <div className="flex items-center gap-2 overflow-x-auto scroll-x-touch pb-1 sm:pb-0">
              {(
                [
                  { id: 'all', label: `ທັງໝົດ (${activeProducts.length})`, dot: 'bg-slate-400' },
                  { id: 'in_stock', label: 'ພຽງພໍ', dot: 'bg-[#22C55E]' },
                  { id: 'low', label: `ໃກ້ໝົດ (${lowStockCount})`, dot: 'bg-yellow-500' },
                  { id: 'out', label: `ໝົດສະຕັອກ (${outStockCount})`, dot: 'bg-[#EF4444]' },
                  {
                    id: 'discontinued',
                    label: `ຢຸດຈຳໜ່າຍ (${discontinuedCount})`,
                    dot: 'bg-slate-500',
                  },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${tab.dot}`} aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {actionNotice && (
              <div
                role="status"
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                  actionNotice.type === 'ok'
                    ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                    : 'bg-red-500/10 text-red-700 dark:text-red-400'
                }`}
              >
                {actionNotice.text}
              </div>
            )}
          </div>

          {/* Empty State or Minimalist Big-Number Card Grid */}
          {products.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center max-w-xl mx-auto">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-blue-500">
                <Smartphone className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                ຄັງສິນຄ້າຍັງວ່າງຢູ່
              </h3>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                ເລີ່ມຕົ້ນໂດຍການເພີ່ມລຸ້ນໂທລະສັບພ້ອມສະແກນ IMEI ຫຼື ໂຫຼດຊຸດຂໍ້ມູນຕົວຢ່າງຮ້ານໂທລະສັບເພື່ອທົດລອງລະບົບທັນທີ.
              </p>
              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={openNewProductModal}
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  ເພີ່ມໂທລະສັບລຸ້ນທຳອິດ
                </button>
                <button
                  type="button"
                  disabled={isSeeding}
                  onClick={onSeedDemo}
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Sparkles className="h-4 w-4 text-blue-500" />
                  {isSeeding ? 'ກຳລັງສ້າງຂໍ້ມູນຕົວຢ່າງ...' : 'ໂຫຼດຂໍ້ມູນຕົວຢ່າງ (6 ລຸ້ນ)'}
                </button>
              </div>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              ບໍ່ພົບສິນຄ້າທີ່ກົງກັບເງື່ອນໄຂການກອງ
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {filteredProducts.map((product) => {
                const isOut = product.stockCount === 0;
                const isLow =
                  product.stockCount > 0 &&
                  product.stockCount <= product.lowStockThreshold;
                const CategoryIcon = product.category === 'accessory' ? Headphones : Smartphone;
                const prodUnits = unitsByProduct.get(product.id) || [];
                const reservedCount = prodUnits.filter((u) => u.status === 'reserved').length;
                const claimCount = prodUnits.filter((u) => u.status === 'warranty_claim').length;

                const statusColorClass = isOut
                  ? 'text-[#EF4444]'
                  : isLow
                  ? 'text-yellow-600 dark:text-yellow-400'
                  : 'text-[#22C55E]';

                const statusSurfaceClass = isOut
                  ? 'bg-red-500/10'
                  : isLow
                  ? 'bg-yellow-500/12'
                  : 'bg-green-500/10';

                const StatusIcon = isOut
                  ? XCircle
                  : isLow
                  ? AlertTriangle
                  : CheckCircle2;

                const isDiscontinued = Boolean(product.isDiscontinued);
                const prodStats = getProductDependencyStats(product);

                return (
                  <div
                    key={product.id}
                    className={`min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col ${
                      isDiscontinued ? 'opacity-90' : ''
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                      />

                      {isDiscontinued && (
                        <div className="absolute top-2 left-2 rounded-lg bg-[#112B49]/85 backdrop-blur-xs px-2.5 py-1 text-[11px] font-bold text-[#E3B85B]">
                          ຢຸດຈຳໜ່າຍ
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => requestManageProduct(product)}
                        className="absolute top-2 right-2 min-h-[38px] min-w-[38px] rounded-xl bg-[#112B49]/75 hover:bg-[#112B49]/95 text-[#E3B85B] backdrop-blur-xs shadow-sm flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                        aria-label={
                          isDiscontinued ? 'ເປີດຈຳໜ່າຍຄືນ ຫຼື ລົບລຸ້ນ' : 'ລົບລຸ້ນ / ຢຸດຈຳໜ່າຍ'
                        }
                        title={
                          isDiscontinued
                            ? 'ເປີດຈຳໜ່າຍຄືນ / ຈັດການລຸ້ນ'
                            : prodStats.canDeletePermanently
                            ? 'ລົບລຸ້ນຖາວອນ / ຢຸດຈຳໜ່າຍ (ຕ້ອງໃສ່ PIN)'
                            : 'ຢຸດຈຳໜ່າຍ / ເກັບເຂົ້າຄັງເກົ່າ (ຕ້ອງໃສ່ PIN)'
                        }
                      >
                        {isDiscontinued ? (
                          <RotateCcw className="h-4 w-4" />
                        ) : prodStats.canDeletePermanently ? (
                          <Trash2 className="h-4 w-4" />
                        ) : (
                          <Archive className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      {/* Top: Model Name + Big Prominent Stock Number & Status Icon */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                            <CategoryIcon className="h-4 w-4 text-slate-400 shrink-0" />
                            <h3 className="text-base font-bold line-clamp-1">
                              {product.name}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                            {product.storage} · {product.color}
                          </p>
                          <p className="mt-1.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatLAK(product.sellPrice)}
                          </p>
                        </div>

                        {/* Large Numeric Stock Display + Traffic Light Icon */}
                        <div
                          className={`shrink-0 rounded-xl px-3 py-2 text-center min-w-[68px] ${
                            isDiscontinued
                              ? 'bg-slate-100 dark:bg-slate-800'
                              : statusSurfaceClass
                          }`}
                        >
                          <div
                            className={`flex items-center justify-center gap-1 ${
                              isDiscontinued
                                ? 'text-slate-500 dark:text-slate-400'
                                : statusColorClass
                            }`}
                          >
                            {isDiscontinued ? (
                              <Archive className="h-3.5 w-3.5" />
                            ) : (
                              <StatusIcon className="h-3.5 w-3.5" />
                            )}
                            <span className="text-[11px] font-semibold">
                              {isDiscontinued
                                ? 'ຄັງເກົ່າ'
                                : isOut
                                ? 'ໝົດ'
                                : isLow
                                ? 'ໃກ້ໝົດ'
                                : 'ພຽງພໍ'}
                            </span>
                          </div>
                          <div
                            className={`text-2xl font-bold tabular-nums leading-tight mt-0.5 ${
                              isDiscontinued
                                ? 'text-slate-600 dark:text-slate-300'
                                : statusColorClass
                            }`}
                          >
                            {product.stockCount}
                          </div>
                        </div>
                      </div>

                      {/* Secondary Metadata: Reorder Level + Reserved/Claim counts */}
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          onClick={() => {
                            setReorderProduct(product);
                            setReorderValue(String(product.lowStockThreshold));
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--brand-text)] dark:hover:text-blue-400 transition-colors cursor-pointer"
                          title="ຕັ້ງຄ່າຈຸດເຕືອນໃກ້ໝົດສະເພາະລຸ້ນນີ້"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                          <span>ເຕືອນ ≤ {product.lowStockThreshold}</span>
                        </button>
                        <div className="flex items-center gap-2 tabular-nums">
                          {reservedCount > 0 && (
                            <span className="text-[var(--brand-text)] font-semibold">
                              ຈອງ {reservedCount}
                            </span>
                          )}
                          {claimCount > 0 && (
                            <span className="text-yellow-600 dark:text-yellow-400 font-semibold">
                              ເຄລມ {claimCount}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Concise Actions (Unchanged 3-col on active, 2-col on discontinued -> zero crowding) */}
                      {isDiscontinued ? (
                        <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectStatusFilter('all');
                              setInspectProduct(product);
                            }}
                            className="min-h-[40px] min-w-0 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Barcode className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">IMEI ({prodUnits.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => requestManageProduct(product)}
                            className="min-h-[40px] min-w-0 px-2 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">ເປີດຂາຍຄືນ</span>
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => openRestockForProduct(product)}
                            className="min-h-[40px] min-w-0 px-1.5 rounded-xl bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] text-[var(--brand-text)] text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">ຮັບເຂົ້າ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInspectStatusFilter('all');
                              setInspectProduct(product);
                            }}
                            className="min-h-[40px] min-w-0 px-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Barcode className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">IMEI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustmentProductId(product.id);
                              setAdjustmentModalOpen(true);
                            }}
                            className="min-h-[40px] min-w-0 px-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <ClipboardEdit className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">ປັບຍອດ</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* REAL-TIME FIRESTORE AUDIT LOG VIEW */
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="ຄົ້ນຫາ IMEI, ລຸ້ນສິນຄ້າ, ລະຫັດລັອດ ຫຼື ເຫດຜົນ..."
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 pl-10 pr-4 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scroll-x-touch pb-1 sm:pb-0">
                {(
                  [
                    { id: 'all', label: 'ທັງໝົດ' },
                    { id: 'restock_lot', label: 'ຮັບເຂົ້າລັອດ' },
                    { id: 'trade_in', label: 'ມືສອງ' },
                    { id: 'booking', label: 'ຈອງ/ມັດຈຳ' },
                    { id: 'return_exchange', label: 'ຄືນ/ປ່ຽນ' },
                    { id: 'void_sale', label: 'Void ບິນ' },
                    { id: 'stock_adjust', label: 'ປັບຍອດ' },
                    { id: 'warranty_claim', label: 'ເຄລມ' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAuditActionFilter(tab.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      auditActionFilter === tab.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredAuditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              ຍັງບໍ່ມີປະຫວັດການເຄື່ອນໄຫວໃນໝວດນີ້
            </div>
          ) : (
            <>
              {/* Mobile Card List (< 768px) */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAuditLogs.map((log) => {
                  const matchedUnit = log.unitId
                    ? imeiUnits.find((u) => u.id === log.unitId)
                    : log.imei
                    ? imeiUnits.find((u) => u.imei === log.imei)
                    : undefined;

                  return (
                    <div key={log.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 dark:text-slate-100">
                            {getAuditActionLabel(log.action)}
                          </p>
                          <p className="text-[11px] font-mono-num text-slate-500 mt-0.5">
                            {formatDateTime(log.createdAt)}
                            {log.lotCode ? ` · ${log.lotCode}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-sm">
                          {log.quantityDelta > 0 ? (
                            <span className="text-[#22C55E]">+{log.quantityDelta}</span>
                          ) : log.quantityDelta < 0 ? (
                            <span className="text-[#EF4444]">{log.quantityDelta}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                          {log.productName}
                        </p>
                        {log.imei && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-2">
                            <span className="font-mono-num text-slate-500 break-all">
                              {log.imei}
                            </span>
                            {matchedUnit && (
                              <button
                                type="button"
                                onClick={() =>
                                  setWarrantyModalState({ open: true, unit: matchedUnit })
                                }
                                className="text-[var(--brand-text)] hover:underline font-semibold cursor-pointer"
                              >
                                ເບິ່ງປະກັນ
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <p className="text-slate-600 dark:text-slate-300 break-words">{log.reason}</p>
                      {log.costLak > 0 && log.currency && isOwnerMode && (
                        <p className="text-[11px] tabular-nums text-slate-500">
                          ຕົ້ນທຶນ: {formatLAK(log.costLak)}
                          {log.currency !== 'LAK' &&
                            ` (${formatMoney(
                              log.originalCost,
                              log.currency as LotCurrency
                            )} · ອັດຕາ ${log.exchangeRate})`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Tablet/Desktop Table (>= 768px) */}
              <div className="hidden md:block overflow-x-auto scroll-x-touch">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">ວັນທີ / ເວລາ</th>
                      <th className="py-3 px-4">ລາຍການ</th>
                      <th className="py-3 px-4">ສິນຄ້າ & IMEI</th>
                      <th className="py-3 px-4">ເຫດຜົນ & ຕົ້ນທຶນລັອດ</th>
                      <th className="py-3 px-4 text-right">ຍອດປ່ຽນແປງ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredAuditLogs.map((log) => {
                      const matchedUnit = log.unitId
                        ? imeiUnits.find((u) => u.id === log.unitId)
                        : log.imei
                        ? imeiUnits.find((u) => u.imei === log.imei)
                        : undefined;

                      return (
                        <tr
                          key={log.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                            {formatDateTime(log.createdAt)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                            {getAuditActionLabel(log.action)}
                            {log.lotCode && (
                              <span className="block font-mono-num text-[11px] font-normal text-blue-500">
                                {log.lotCode}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {log.productName}
                            </p>
                            {log.imei && (
                              <div className="mt-0.5 flex items-center gap-2">
                                <span className="font-mono-num text-slate-500">{log.imei}</span>
                                {matchedUnit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setWarrantyModalState({ open: true, unit: matchedUnit })
                                    }
                                    className="text-[var(--brand-text)] hover:underline font-semibold cursor-pointer"
                                  >
                                    ເບິ່ງປະກັນ
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <p className="text-slate-700 dark:text-slate-300">{log.reason}</p>
                            {log.costLak > 0 && log.currency && isOwnerMode && (
                              <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                                ຕົ້ນທຶນ: {formatLAK(log.costLak)}
                                {log.currency !== 'LAK' &&
                                  ` (${formatMoney(
                                    log.originalCost,
                                    log.currency as LotCurrency
                                  )} · ອັດຕາ ${log.exchangeRate})`}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-bold tabular-nums whitespace-nowrap">
                            {log.quantityDelta > 0 ? (
                              <span className="text-[#22C55E]">+{log.quantityDelta}</span>
                            ) : log.quantityDelta < 0 ? (
                              <span className="text-[#EF4444]">{log.quantityDelta}</span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Per-Model Reorder Level Modal */}
      {reorderProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveReorderLevel}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="h-5 w-5 text-yellow-500 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  ຕັ້ງຈຸດເຕືອນໃກ້ໝົດ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReorderProduct(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              ລຸ້ນ:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {reorderProduct.name} ({reorderProduct.storage})
              </span>
            </p>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                ແຈ້ງເຕືອນສີເຫຼືອງເມື່ອສະຕັອກເຫຼືອນ້ອຍກວ່າ ຫຼື ເທົ່າກັບ (ເຄື່ອງ)
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                required
                value={reorderValue}
                onChange={(e) => setReorderValue(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingReorder}
              className="w-full min-h-[44px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {savingReorder ? 'ກຳລັງບັນທຶກ...' : 'ບັນທຶກຈຸດເຕືອນ'}
            </button>
          </form>
        </div>
      )}

      {/* IMEI Inspector Modal (with 4-state filters + direct Warranty/Claim History button) */}
      {inspectProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  ລາຍການ IMEI — {inspectProduct.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {inspectProduct.brand} · {inspectProduct.storage} · {inspectProduct.color}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 4-State Lifecycle Filter Bar */}
            <div className="px-4 sm:px-5 pt-3 flex items-center gap-1.5 overflow-x-auto scroll-x-touch">
              {(
                [
                  { id: 'all', label: 'ທັງໝົດ' },
                  { id: 'in_stock', label: 'ພ້ອມຂາຍ' },
                  { id: 'reserved', label: 'ຈອງ' },
                  { id: 'warranty_claim', label: 'ສົ່ງເຄລມ' },
                  { id: 'sold', label: 'ຂາຍແລ້ວ' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setInspectStatusFilter(st.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    inspectStatusFilter === st.id
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-3">
              {inspectedUnits.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  ບໍ່ມີເລກ IMEI ໃນສະຖານະນີ້
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {inspectedUnits.map((unit) => {
                    const meta = getImeiStatusMeta(unit.status);
                    return (
                      <div
                        key={unit.id}
                        className="px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-white dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-100 break-all">
                              {unit.imei}
                            </p>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${meta.bgClass} ${meta.textClass}`}
                            >
                              {meta.label}
                            </span>
                            {unit.conditionType === 'used_trade_in' && (
                              <span className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                                ມືສອງ · {getConditionGradeLabel(unit.conditionGrade)}
                                {unit.batteryHealth !== undefined ? ` · ແບັດ ${unit.batteryHealth}%` : ''}
                              </span>
                            )}
                          </div>
                          {unit.status === 'reserved' && unit.reservedBy && (
                            <p className="mt-0.5 text-xs text-[var(--brand-text)] font-medium">
                              ຈອງໂດຍ {unit.reservedBy}
                              {unit.depositAmount ? ` · ມັດຈຳ ${formatLAK(unit.depositAmount)}` : ''}
                            </p>
                          )}
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {unit.lotCode ? `${unit.lotCode} · ` : ''}
                            {isOwnerMode ? (
                              <>
                                ຕົ້ນທຶນ {formatLAK(unit.costPrice)}
                                {unit.costCurrency &&
                                  unit.costCurrency !== 'LAK' &&
                                  unit.originalUnitCost !== undefined &&
                                  ` (${formatMoney(unit.originalUnitCost, unit.costCurrency)})`}
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onRequestOwnerPin()}
                                className="inline-flex items-center gap-1 text-slate-400 hover:text-blue-500 cursor-pointer"
                              >
                                <Lock className="h-3 w-3" />
                                ຕົ້ນທຶນ ••••• (PIN)
                              </button>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenWarrantyCard({
                                unit,
                                product: inspectProduct,
                                customerName: unit.reservedBy || undefined,
                                customerPhone: unit.reservedPhone || undefined,
                                invoiceId: unit.saleId || undefined,
                              })
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-green-500/10 hover:bg-green-500/15 text-[#22C55E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="ສ້າງໃບຮັບປະກັນ ຫຼື ໃບຈອງ (PNG / PDF)"
                          >
                            <FileBadge2 className="h-3.5 w-3.5" />
                            ໃບປະກັນ
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setWarrantyModalState({ open: true, unit })
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] text-[var(--brand-text)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="ເບິ່ງປະຫວັດປະກັນ / ຈອງມັດຈຳ / ສົ່ງເຄລມ"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            ຈັດການ
                          </button>
                          {unit.status === 'in_stock' && !unit.saleId && (
                            <button
                              type="button"
                              onClick={() => handleDeleteInStockUnit(unit)}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                              title="ລຶບ IMEI ນີ້"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() => requestManageProduct(inspectProduct)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {inspectProduct.isDiscontinued ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    ເປີດຈຳໜ່າຍຄືນ / ຈັດການລຸ້ນນີ້ (PIN)
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5" />
                    ລົບລຸ້ນ / ຢຸດຈຳໜ່າຍລຸ້ນນີ້ (PIN)
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restock / Multi-Currency Lot / Add New Model Modal */}
      {restockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 pr-2">
                {restockMode === 'new'
                  ? 'ເພີ່ມລຸ້ນໂທລະສັບໃໝ່ & ຮັບເຂົ້າແບບລັອດ'
                  : 'ຮັບສິນຄ້າເຂົ້າຄັງແບບລັອດ (LAK / THB / USD)'}
              </h2>
              <button
                type="button"
                onClick={() => setRestockModalOpen(false)}
                className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRestock} className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
              {products.length > 0 && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setRestockMode('existing')}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      restockMode === 'existing'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    ເຕີມສະຕັອກລຸ້ນທີ່ມີແລ້ວ
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestockMode('new')}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      restockMode === 'new'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    ເພີ່ມລຸ້ນໂທລະສັບໃໝ່
                  </button>
                </div>
              )}

              {restockMode === 'existing' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    ເລືອກລຸ້ນສິນຄ້າ
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => {
                      setSelectedProductId(e.target.value);
                      const p = products.find((item) => item.id === e.target.value);
                      if (p) {
                        if (costCurrency === 'LAK') setCostPriceInput(String(p.costPrice));
                        setSellPrice(String(p.sellPrice));
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.storage} · {p.color}) — ຄົງເຫຼືອ {p.stockCount}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ຊື່ລຸ້ນໂທລະສັບ *
                      </label>
                      <input
                        type="text"
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.NAME_MAX}
                        placeholder="ເຊັ່ນ: iPhone 16 Pro 256GB"
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ຍີ່ຫໍ້ *
                      </label>
                      <input
                        type="text"
                        required
                        value={newBrand}
                        onChange={(e) => setNewBrand(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.BRAND_MAX}
                        placeholder="Apple / Samsung / Xiaomi"
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ປະເພດ
                      </label>
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value as ProductCategory)}
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 text-sm text-slate-900 dark:text-slate-100"
                      >
                        <option value="smartphone">ໂທລະສັບ</option>
                        <option value="accessory">ອຸປະກອນເສີມ</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ຄວາມຈຸ
                      </label>
                      <input
                        type="text"
                        value={newStorage}
                        onChange={(e) => setNewStorage(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.STORAGE_MAX}
                        placeholder="256GB"
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ສີ
                      </label>
                      <input
                        type="text"
                        value={newColor}
                        onChange={(e) => setNewColor(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.COLOR_MAX}
                        placeholder="Black"
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ລະຫັດ SKU
                      </label>
                      <input
                        type="text"
                        value={newSku}
                        onChange={(e) => setNewSku(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.SKU_MAX}
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ຈຸດເຕືອນໃກ້ໝົດ (ເຄື່ອງ)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={lowThreshold}
                        onChange={(e) => setLowThreshold(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      ເລືອກຮູບພາບຕົວຢ່າງ
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {PRODUCT_STUDIO_IMAGES.map((img) => (
                        <button
                          key={img.url}
                          type="button"
                          onClick={() => setNewImageUrl(img.url)}
                          className={`aspect-square rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                            newImageUrl === img.url
                              ? 'border-blue-500 ring-2 ring-blue-500/25'
                              : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                          }`}
                          title={img.label}
                        >
                          <img
                            src={img.url}
                            alt={img.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Batch Lot Currency & Cost Section (LAK / THB / USD) */}
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    ຕົ້ນທຶນລັອດນຳເຂົ້າ & ສະກຸນເງິນ
                  </span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900">
                    {(['LAK', 'THB', 'USD'] as const).map((curr) => (
                      <button
                        key={curr}
                        type="button"
                        onClick={() => handleCurrencyChange(curr)}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                          costCurrency === curr
                            ? 'bg-blue-500 text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {curr}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ຕົ້ນທຶນ / ເຄື່ອງ ({costCurrency}) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      min={0}
                      value={costPriceInput}
                      onChange={(e) => setCostPriceInput(e.target.value)}
                      placeholder={costCurrency === 'USD' ? '1150' : costCurrency === 'THB' ? '39900' : '25000000'}
                      className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  {costCurrency !== 'LAK' ? (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ອັດຕາແລກປ່ຽນ (1 {costCurrency} = ₭)
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        min={1}
                        value={exchangeRate}
                        onChange={(e) => setExchangeRate(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ລະຫັດລັອດ (Lot Code)
                      </label>
                      <input
                        type="text"
                        value={lotCode}
                        onChange={(e) => setLotCode(e.target.value)}
                        maxLength={VALIDATION_CONSTRAINTS.LOT_CODE_MAX}
                        className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}
                </div>

                {costCurrency !== 'LAK' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                    <span className="text-slate-500 dark:text-slate-400">
                      ຄິດໄລ່ເປັນເງິນກີບ:{' '}
                      <strong className="tabular-nums text-slate-900 dark:text-white">
                        {formatLAK(computedUnitCostLak)} / ເຄື່ອງ
                      </strong>
                    </span>
                    <input
                      type="text"
                      value={lotCode}
                      onChange={(e) => setLotCode(e.target.value)}
                      maxLength={VALIDATION_CONSTRAINTS.LOT_CODE_MAX}
                      placeholder="ລະຫັດລັອດ"
                      className="w-36 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Retail Sell Price & Warranty Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ລາຄາຂາຍ / ເຄື່ອງ (ກີບ) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    placeholder="28500000"
                    className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ປະກັນ (ເດືອນ)
                  </label>
                  <select
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="12">12 ເດືອນ</option>
                    <option value="6">6 ເດືອນ</option>
                    <option value="3">3 ເດືອນ</option>
                    <option value="1">1 ເດືອນ</option>
                    <option value="0">ບໍ່ມີປະກັນ</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ຜູ້ສະໜອງ / ຕົວແທນຈຳໜ່າຍ (ບໍ່ບັງຄັບ)
                </label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  maxLength={VALIDATION_CONSTRAINTS.CUSTOMER_MAX}
                  placeholder="ເຊັ່ນ: ຕົວແທນຈຳໜ່າຍ ວຽງຈັນ"
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* IMEI Scanner & Manual Entry Section */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    ລາຍການເລກ IMEI ໃນລັອດນີ້ ({capturedImeis.length} ເຄື່ອງ)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = addCapturedImei(generateSampleImei());
                        triggerScanFeedback({
                          hapticEnabled: settings.hapticEnabled,
                          soundEnabled: settings.soundEnabled,
                          type: res.ok ? 'success' : 'error',
                        });
                      }}
                      className="text-xs font-medium text-slate-500 hover:text-blue-500 transition-colors cursor-pointer"
                    >
                      + ສ້າງ IMEI ດ່ວນ
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ScanBarcode className="h-3.5 w-3.5" />
                      ເປີດກ້ອງສະແກນ
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={imeiDraft}
                    onChange={(e) => setImeiDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const res = addCapturedImei(imeiDraft);
                        if (!res.ok) setFormError(res.message);
                        triggerScanFeedback({
                          hapticEnabled: settings.hapticEnabled,
                          soundEnabled: settings.soundEnabled,
                          type: res.ok ? 'success' : 'error',
                        });
                      }
                    }}
                    placeholder="ພິມເລກ IMEI 15 ຫຼັກ ແລ້ວກົດເພີ່ມ (ກວດຊ້ຳອັດຕະໂນມັດ)..."
                    maxLength={VALIDATION_CONSTRAINTS.IMEI_MAX}
                    className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:font-sans"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const res = addCapturedImei(imeiDraft);
                      if (!res.ok) setFormError(res.message);
                      triggerScanFeedback({
                        hapticEnabled: settings.hapticEnabled,
                        soundEnabled: settings.soundEnabled,
                        type: res.ok ? 'success' : 'error',
                      });
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    ເພີ່ມ
                  </button>
                </div>

                {capturedImeis.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                    {capturedImeis.map((imei, idx) => (
                      <div
                        key={imei}
                        className="px-3.5 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono-num text-slate-800 dark:text-slate-200">
                          {idx + 1}. {imei}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCapturedImeis((prev) => prev.filter((item) => item !== imei))
                          }
                          className="text-slate-400 hover:text-red-500 cursor-pointer"
                          aria-label="ລຶບ IMEI"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {formError && (
                <p className="rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 px-3.5 py-2.5 text-xs font-medium">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={isSaving}
                className="w-full min-h-[48px] rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="h-5 w-5" />
                {isSaving
                  ? 'ກຳລັງກວດສອບ & ບັນທຶກ...'
                  : `ຢືນຢັນຮັບເຂົ້າລັອດ (${capturedImeis.length} ເຄື່ອງ · ${formatLAK(
                      computedUnitCostLak * capturedImeis.length
                    )})`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* IMEI Warranty, Deposit & Claim History Modal */}
      <ImeiWarrantyModal
        key={warrantyModalState.unit?.id || (warrantyModalState.open ? 'lookup' : 'closed')}
        isOpen={warrantyModalState.open}
        uid={uid}
        initialUnit={warrantyModalState.unit}
        imeiUnits={imeiUnits}
        products={products}
        auditLogs={auditLogs}
        settings={settings}
        isOwnerMode={isOwnerMode}
        onRequestOwnerPin={onRequestOwnerPin}
        onOpenWarrantyCard={onOpenWarrantyCard}
        onClose={() => setWarrantyModalState({ open: false, unit: null })}
      />

      {/* Used Phone / Trade-In Intake Modal */}
      <TradeInModal
        key={tradeInModalOpen ? 'tradein-open' : 'tradein-closed'}
        isOpen={tradeInModalOpen}
        uid={uid}
        products={products}
        imeiUnits={imeiUnits}
        settings={settings}
        onClose={() => setTradeInModalOpen(false)}
      />

      {/* Stock Adjustment Modal */}
      <StockAdjustmentModal
        key={adjustmentModalOpen ? `adj-${adjustmentProductId || 'all'}` : 'adj-closed'}
        isOpen={adjustmentModalOpen}
        uid={uid}
        products={products}
        imeiUnits={imeiUnits}
        settings={settings}
        initialProductId={adjustmentProductId}
        onClose={() => setAdjustmentModalOpen(false)}
      />

      {/* Restock Camera Scanner Modal (inside Restock form) */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode="restock"
        onClose={() => setScannerOpen(false)}
        onScanResult={addCapturedImei}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
      />

      {/* Instant Box-Barcode Auto-Pull Scanner Modal */}
      <BarcodeScannerModal
        isOpen={quickRestockScannerOpen}
        mode="restock"
        onClose={() => setQuickRestockScannerOpen(false)}
        onScanResult={handleQuickBoxScanRestock}
        hapticEnabled={settings.hapticEnabled}
        soundEnabled={settings.soundEnabled}
      />

      {/* PIN-Gated Archive / Discontinue / Restore / Delete Product Confirmation Modal */}
      <ProductArchiveDeleteModal
        product={archiveTargetProduct}
        stats={archiveTargetProduct ? getProductDependencyStats(archiveTargetProduct) : null}
        isProcessing={isArchiving}
        onClose={() => {
          if (!isArchiving) setArchiveTargetProduct(null);
        }}
        onDiscontinue={handleDiscontinueProduct}
        onRestore={handleRestoreProduct}
        onDeletePermanent={handlePermanentDeleteProduct}
      />
    </div>
  );
}
