import type { Timestamp } from 'firebase/firestore';

export type ProductCategory = 'smartphone' | 'accessory';

export interface Product {
  id: string;
  ownerId: string;
  name: string;
  brand: string;
  category: ProductCategory;
  storage: string;
  color: string;
  costPrice: number;
  sellPrice: number;
  stockCount: number;
  lowStockThreshold: number;
  imageUrl: string;
  sku: string;
  isDiscontinued?: boolean;
  discontinuedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ImeiStatus = 'in_stock' | 'reserved' | 'warranty_claim' | 'sold';
export type LotCurrency = 'LAK' | 'THB' | 'USD';
export type DeviceConditionType = 'new' | 'used_trade_in';
export type ConditionGrade = 'A+' | 'A' | 'B' | 'C';

export interface ImeiUnit {
  id: string;
  ownerId: string;
  productId: string;
  productName: string;
  imei: string;
  status: ImeiStatus;
  costPrice: number;
  sellPrice: number;
  saleId: string;
  lotCode?: string;
  costCurrency?: LotCurrency;
  originalUnitCost?: number;
  exchangeRate?: number;
  warrantyMonths?: number;
  statusNote?: string;
  // Used / Trade-in metadata
  conditionType?: DeviceConditionType;
  batteryHealth?: number;
  conditionGrade?: ConditionGrade;
  conditionNotes?: string;
  tradeInPhotoUrl?: string;
  sellerName?: string;
  sellerPhone?: string;
  sellerIdCard?: string;
  // Reservation & Deposit metadata
  reservedBy?: string;
  reservedPhone?: string;
  depositAmount?: number;
  reservedUntil?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AuditAction =
  | 'restock_lot'
  | 'stock_adjust'
  | 'status_change'
  | 'warranty_claim'
  | 'reorder_update'
  | 'sale'
  | 'return_exchange'
  | 'trade_in'
  | 'void_sale'
  | 'booking'
  | 'stocktake';

export interface StockAuditLog {
  id: string;
  ownerId: string;
  action: AuditAction;
  productId: string;
  productName: string;
  unitId: string;
  imei: string;
  previousStatus: string;
  newStatus: string;
  quantityDelta: number;
  reason: string;
  lotCode: string;
  currency: string;
  originalCost: number;
  exchangeRate: number;
  costLak: number;
  createdAt?: Timestamp;
}

export type TransactionType = 'sale' | 'restock' | 'return' | 'exchange' | 'trade_in';
export type TransactionStatus = 'completed' | 'voided';
export type PaymentMethod = 'cash' | 'qr_bcel' | 'transfer';

export interface TransactionRecord {
  id: string;
  ownerId: string;
  type: TransactionType;
  totalRevenue: number;
  totalCost: number;
  netProfit: number;
  itemCount: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  note: string;
  itemsSummary: string[];
  status: TransactionStatus;
  voidReason?: string;
  voidedAt?: Timestamp;
  relatedTxId?: string;
  createdAt?: Timestamp;
}

export interface StocktakeSession {
  id: string;
  ownerId: string;
  totalExpected: number;
  matchedCount: number;
  missingCount: number;
  surplusCount: number;
  missingImeis: string[];
  surplusImeis: string[];
  note: string;
  createdAt?: Timestamp;
}

export interface ShopSettings {
  ownerId: string;
  shopName: string;
  pinCode: string;
  autoLockMinutes: number;
  hapticEnabled: boolean;
  soundEnabled: boolean;
  hasSeededDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CartItem {
  key: string; // unitId for serialized IMEI or productId for non-serialized
  product: Product;
  unit?: ImeiUnit;
  quantity: number;
  sellPrice: number;
  costPrice: number;
}

export type ActiveTab = 'dashboard' | 'pos' | 'inventory' | 'reports';

export const DEFAULT_EXCHANGE_RATES: Record<LotCurrency, number> = {
  LAK: 1,
  THB: 640,
  USD: 22000,
};

export const VALIDATION_CONSTRAINTS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  SKU_REGEX: /^[A-Za-z0-9_-]+$/,
  IMEI_REGEX: /^[A-Za-z0-9-]+$/,
  PIN_REGEX: /^[0-9]{4,6}$/,
  NAME_MAX: 120,
  BRAND_MAX: 40,
  STORAGE_MAX: 30,
  COLOR_MAX: 40,
  SKU_MAX: 50,
  IMEI_MIN: 6,
  IMEI_MAX: 32,
  IMAGE_URL_MAX: 300,
  TRADE_IN_PHOTO_MAX: 65000,
  CUSTOMER_MAX: 80,
  PHONE_MAX: 30,
  ID_CARD_MAX: 40,
  NOTE_MAX: 200,
  REASON_MAX: 200,
  LOT_CODE_MAX: 50,
  SHOP_NAME_MAX: 80,
  ITEMS_SUMMARY_MAX_COUNT: 25,
  ITEMS_SUMMARY_LINE_MAX: 160,
  STOCKTAKE_LIST_MAX: 50,
} as const;
