import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  db,
  getFriendlyFirestoreError,
  makeDeterministicImeiId,
  makeSafeId,
  OperationType,
} from './firebase';
import type { LotCurrency, ProductCategory } from '../types';

export const PRODUCT_STUDIO_IMAGES = [
  {
    label: 'iPhone 16 Pro (Natural Titanium)',
    url: '/src/assets/images/phone_iphone16_pro_1797583326466.jpg',
  },
  {
    label: 'Galaxy S25 Ultra (Titanium Black)',
    url: '/src/assets/images/phone_galaxy_s25_ultra_1797583330354.jpg',
  },
  {
    label: 'Xiaomi 15 Ultra (Black Leather)',
    url: '/src/assets/images/phone_xiaomi_15_ultra_1797583329902.jpg',
  },
  {
    label: 'OPPO Find X8 (Silver Blue)',
    url: '/src/assets/images/phone_oppo_find_x8_1797583330526.jpg',
  },
  {
    label: 'iPhone 15 (Ice Blue)',
    url: '/src/assets/images/phone_iphone15_blue_1797583330834.jpg',
  },
  {
    label: 'Wireless Earbuds & Fast Charger',
    url: '/src/assets/images/phone_accessories_buds_1797583329773.jpg',
  },
];

interface SeedTemplate {
  name: string;
  brand: string;
  category: ProductCategory;
  storage: string;
  color: string;
  costPrice: number;
  sellPrice: number;
  lowStockThreshold: number;
  imageUrl: string;
  sku: string;
  lotCode: string;
  costCurrency: LotCurrency;
  originalUnitCost: number;
  exchangeRate: number;
  warrantyMonths: number;
  imeis: string[];
}

const DEMO_CATALOG: SeedTemplate[] = [
  {
    name: 'iPhone 16 Pro Max',
    brand: 'Apple',
    category: 'smartphone',
    storage: '256GB',
    color: 'Natural Titanium',
    costPrice: 27500000,
    sellPrice: 30900000,
    lowStockThreshold: 2,
    imageUrl: '/src/assets/images/phone_iphone16_pro_1797583326466.jpg',
    sku: 'APL-16PM-256-NT',
    lotCode: 'LOT-202612-US01',
    costCurrency: 'USD',
    originalUnitCost: 1250,
    exchangeRate: 22000,
    warrantyMonths: 12,
    imeis: ['358912041122334', '358912041122335', '358912041122336'],
  },
  {
    name: 'Galaxy S25 Ultra',
    brand: 'Samsung',
    category: 'smartphone',
    storage: '512GB',
    color: 'Titanium Black',
    costPrice: 25800000,
    sellPrice: 28900000,
    lowStockThreshold: 2,
    imageUrl: '/src/assets/images/phone_galaxy_s25_ultra_1797583330354.jpg',
    sku: 'SAM-S25U-512-BK',
    lotCode: 'LOT-202612-TH02',
    costCurrency: 'THB',
    originalUnitCost: 40312,
    exchangeRate: 640,
    warrantyMonths: 12,
    imeis: ['354198077412891', '354198077412892'],
  },
  {
    name: 'Xiaomi 15 Ultra',
    brand: 'Xiaomi',
    category: 'smartphone',
    storage: '512GB',
    color: 'Obsidian Leather',
    costPrice: 19200000,
    sellPrice: 22400000,
    lowStockThreshold: 2,
    imageUrl: '/src/assets/images/phone_xiaomi_15_ultra_1797583329902.jpg',
    sku: 'XIA-15U-512-BK',
    lotCode: 'LOT-202612-TH03',
    costCurrency: 'THB',
    originalUnitCost: 30000,
    exchangeRate: 640,
    warrantyMonths: 12,
    imeis: ['867210055918201'],
  },
  {
    name: 'OPPO Find X8 Pro',
    brand: 'OPPO',
    category: 'smartphone',
    storage: '256GB',
    color: 'Frost Silver',
    costPrice: 16400000,
    sellPrice: 18900000,
    lowStockThreshold: 2,
    imageUrl: '/src/assets/images/phone_oppo_find_x8_1797583330526.jpg',
    sku: 'OPP-FX8P-256-SL',
    lotCode: 'LOT-202612-TH04',
    costCurrency: 'THB',
    originalUnitCost: 25625,
    exchangeRate: 640,
    warrantyMonths: 12,
    imeis: ['864419022104511', '864419022104512', '864419022104513', '864419022104514'],
  },
  {
    name: 'iPhone 15',
    brand: 'Apple',
    category: 'smartphone',
    storage: '128GB',
    color: 'Ice Blue',
    costPrice: 14800000,
    sellPrice: 16900000,
    lowStockThreshold: 2,
    imageUrl: '/src/assets/images/phone_iphone15_blue_1797583330834.jpg',
    sku: 'APL-IP15-128-BL',
    lotCode: 'LOT-202612-US05',
    costCurrency: 'USD',
    originalUnitCost: 673,
    exchangeRate: 22000,
    warrantyMonths: 12,
    imeis: ['359044088310442'],
  },
  {
    name: 'ຊຸດຫູຟັງ Wireless + ຫົວສາກ 65W',
    brand: 'Accessories',
    category: 'accessory',
    storage: 'USB-C Set',
    color: 'Matte White',
    costPrice: 480000,
    sellPrice: 750000,
    lowStockThreshold: 3,
    imageUrl: '/src/assets/images/phone_accessories_buds_1797583329773.jpg',
    sku: 'ACC-BUDS-65W-WH',
    lotCode: 'LOT-202612-LA06',
    costCurrency: 'LAK',
    originalUnitCost: 480000,
    exchangeRate: 1,
    warrantyMonths: 6,
    imeis: ['ACC8801001', 'ACC8801002', 'ACC8801003', 'ACC8801004', 'ACC8801005'],
  },
];

export async function seedDemoShopData(uid: string): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  let totalRestockCost = 0;
  let totalUnitCount = 0;
  const restockSummary: string[] = [];

  for (const item of DEMO_CATALOG) {
    const productId = makeSafeId('prod');
    const productRef = doc(db, 'products', productId);

    batch.set(productRef, {
      ownerId: uid,
      name: item.name,
      brand: item.brand,
      category: item.category,
      storage: item.storage,
      color: item.color,
      costPrice: item.costPrice,
      sellPrice: item.sellPrice,
      stockCount: item.imeis.length,
      lowStockThreshold: item.lowStockThreshold,
      imageUrl: item.imageUrl,
      sku: item.sku,
      createdAt: now,
      updatedAt: now,
    });

    for (const imei of item.imeis) {
      const unitId = makeDeterministicImeiId(uid, imei);
      const unitRef = doc(db, 'imei_units', unitId);
      batch.set(unitRef, {
        ownerId: uid,
        productId,
        productName: item.name,
        imei,
        status: 'in_stock',
        costPrice: item.costPrice,
        sellPrice: item.sellPrice,
        saleId: '',
        lotCode: item.lotCode,
        costCurrency: item.costCurrency,
        originalUnitCost: item.originalUnitCost,
        exchangeRate: item.exchangeRate,
        warrantyMonths: item.warrantyMonths,
        statusNote: 'ຮັບເຂົ້າລັອດເລີ່ມຕົ້ນ',
        createdAt: now,
        updatedAt: now,
      });
    }

    const logId = makeSafeId('audit');
    batch.set(doc(db, 'stock_audit_logs', logId), {
      ownerId: uid,
      action: 'restock_lot',
      productId,
      productName: item.name,
      unitId: '',
      imei: item.imeis[0] ?? '',
      previousStatus: '',
      newStatus: 'in_stock',
      quantityDelta: item.imeis.length,
      reason: `ຮັບສິນຄ້າເຂົ້າລັອດເລີ່ມຕົ້ນ ${item.lotCode} (${item.imeis.length} ເຄື່ອງ)`,
      lotCode: item.lotCode,
      currency: item.costCurrency,
      originalCost: item.originalUnitCost * item.imeis.length,
      exchangeRate: item.exchangeRate,
      costLak: item.costPrice * item.imeis.length,
      createdAt: now,
    });

    totalRestockCost += item.costPrice * item.imeis.length;
    totalUnitCount += item.imeis.length;
    restockSummary.push(`${item.name} (${item.imeis.length} ເຄື່ອງ)`);
  }

  // Record initial restock ledger entry
  const restockTxId = makeSafeId('tx');
  batch.set(doc(db, 'transactions', restockTxId), {
    ownerId: uid,
    type: 'restock',
    totalRevenue: 0,
    totalCost: totalRestockCost,
    netProfit: 0,
    itemCount: totalUnitCount,
    paymentMethod: 'transfer',
    customerName: 'ຕົວແທນຈຳໜ່າຍຫຼັກ ວຽງຈັນ',
    note: 'ຮັບສິນຄ້າເຂົ້າຄັງເລີ່ມຕົ້ນ',
    itemsSummary: restockSummary.slice(0, 25),
    status: 'completed',
    createdAt: now,
  });

  // Record a sample completed sale so the Financial Summary Dashboard immediately shows live Revenue, Cost & Profit
  const sampleSaleTxId = makeSafeId('tx');
  const sampleRev = 30900000 + 750000;
  const sampleCost = 27500000 + 480000;
  batch.set(doc(db, 'transactions', sampleSaleTxId), {
    ownerId: uid,
    type: 'sale',
    totalRevenue: sampleRev,
    totalCost: sampleCost,
    netProfit: sampleRev - sampleCost,
    itemCount: 2,
    paymentMethod: 'qr_bcel',
    customerName: 'ທ້າວ ສົມຊາຍ ວົງສະຫວັດ',
    note: 'ຂາຍໜ້າຮ້ານ ພ້ອມຊຸດຫູຟັງ',
    itemsSummary: [
      'iPhone 16 Pro Max (IMEI: 358912041122301)',
      'ຊຸດຫູຟັງ Wireless + ຫົວສາກ 65W (ACC8800999)',
    ],
    status: 'completed',
    createdAt: now,
  });

  // Update seeded sentinel flag
  batch.update(doc(db, 'shop_settings', uid), {
    hasSeededDemo: true,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    throw new Error(
      getFriendlyFirestoreError(
        error,
        OperationType.WRITE,
        'products/imei_units/transactions/stock_audit_logs'
      )
    );
  }
}
