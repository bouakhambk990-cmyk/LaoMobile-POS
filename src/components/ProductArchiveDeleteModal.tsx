import { useEffect } from 'react';
import {
  AlertTriangle,
  Archive,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { Product } from '../types';
import { formatLAK } from '../lib/format';
import { ProductImage } from './ProductImage';

export interface ProductDependencyStats {
  inStockCount: number;
  reservedCount: number;
  claimCount: number;
  soldCount: number;
  totalImeiCount: number;
  linkedTxCount: number;
  linkedWarrantyOrSaleAuditCount: number;
  canDeletePermanently: boolean;
}

interface ProductArchiveDeleteModalProps {
  product: Product | null;
  stats: ProductDependencyStats | null;
  isProcessing: boolean;
  onClose: () => void;
  onDiscontinue: (product: Product) => Promise<void>;
  onRestore: (product: Product) => Promise<void>;
  onDeletePermanent: (product: Product) => Promise<void>;
}

export function ProductArchiveDeleteModal({
  product,
  stats,
  isProcessing,
  onClose,
  onDiscontinue,
  onRestore,
  onDeletePermanent,
}: ProductArchiveDeleteModalProps) {
  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isProcessing, onClose, product]);

  if (!product || !stats) return null;

  const isDiscontinued = Boolean(product.isDiscontinued);
  const historyReasons =
    stats.totalImeiCount > 0 ||
    stats.linkedTxCount > 0 ||
    stats.linkedWarrantyOrSaleAuditCount > 0 ||
    product.stockCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ລົບລຸ້ນ ຫຼື ຢຸດຈຳໜ່າຍສິນຄ້າ"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isProcessing) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                isDiscontinued
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-text)]'
                  : stats.canDeletePermanently
                  ? 'bg-red-500/12 text-[#EF4444]'
                  : 'bg-[var(--brand-gold-soft)] text-[var(--brand-gold-text)]'
              }`}
            >
              {isDiscontinued ? (
                <RotateCcw className="h-4.5 w-4.5" />
              ) : stats.canDeletePermanently ? (
                <Trash2 className="h-4.5 w-4.5" />
              ) : (
                <Archive className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {isDiscontinued ? 'ຈັດການລຸ້ນທີ່ຢຸດຈຳໜ່າຍ' : 'ລົບລຸ້ນ / ຢຸດຈຳໜ່າຍ'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                ຢືນຢັນດ້ວຍສິດເຈົ້າຂອງຮ້ານແລ້ວ
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            aria-label="ປິດ"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 pb-safe sm:pb-5 overflow-y-auto space-y-4">
          {/* Product Summary */}
          <div className="flex items-center gap-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3">
            <div className="h-14 w-16 shrink-0 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
              <ProductImage
                src={product.imageUrl}
                alt={product.name}
                category={product.category}
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {product.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {product.storage} · {product.color} · {product.sku}
              </p>
              <p className="text-xs font-bold tabular-nums text-[var(--brand-text)] mt-0.5">
                {formatLAK(product.sellPrice)}
              </p>
            </div>
          </div>

          {/* Dependency Breakdown */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              ສະຫຼຸບຂໍ້ມູນທີ່ຜູກກັບລຸ້ນນີ້
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5">
                <p className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {stats.inStockCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">ພ້ອມຂາຍ</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5">
                <p className="text-base font-bold tabular-nums text-[var(--brand-text)]">
                  {stats.reservedCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">ຈອງ/ມັດຈຳ</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5">
                <p className="text-base font-bold tabular-nums text-yellow-600 dark:text-yellow-400">
                  {stats.claimCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">ສົ່ງເຄລມ</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5">
                <p className="text-base font-bold tabular-nums text-[#22C55E]">
                  {stats.soldCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">ຂາຍແລ້ວ</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5 col-span-2">
                <p className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {stats.linkedTxCount + stats.linkedWarrantyOrSaleAuditCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ປະຫວັດບິນ / ໃບຮັບປະກັນ
                </p>
              </div>
            </div>
          </div>

          {/* Contextual Explanation */}
          {historyReasons ? (
            <div className="rounded-xl bg-[var(--brand-gold-soft)] border border-[#D7A265]/40 p-3 text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2.5 leading-relaxed">
              <AlertTriangle className="h-4 w-4 text-[var(--brand-gold-text)] shrink-0 mt-0.5" />
              <p>
                {isDiscontinued
                  ? 'ລຸ້ນນີ້ຖືກເຊື່ອງຈາກໜ້າຂາຍ POS ແລ້ວ ແຕ່ປະຫວັດບິນ, ໃບຮັບປະກັນ ແລະ ເລກ IMEI ທັງໝົດຍັງຖືກຮັກສາໄວ້ຄົບຖ້ວນ. ສາມາດກົດເປີດຂາຍຄືນໄດ້ທຸກເວລາ.'
                  : 'ລຸ້ນນີ້ມີປະຫວັດການຂາຍ, ໃບຮັບປະກັນ ຫຼື IMEI ຜູກຢູ່ ຈຶ່ງບໍ່ສາມາດລົບຖາວອນໄດ້. ກະລຸນາເລືອກ "ເກັບເຂົ້າຄັງເກົ່າ / ຢຸດຈຳໜ່າຍ" ເພື່ອເຊື່ອງຈາກໜ້າ POS ໂດຍຮັກສາຂໍ້ມູນບິນ ແລະ ປະກັນໄວ້ຄົບ.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-green-500/10 border border-green-500/20 p-3 text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2.5 leading-relaxed">
              <ShieldCheck className="h-4 w-4 text-[#22C55E] shrink-0 mt-0.5" />
              <p>
                ລຸ້ນນີ້ບໍ່ມີປະຫວັດການຂາຍ, ໃບຮັບປະກັນ ຫຼື IMEI ຄ້າງຢູ່. ທ່ານສາມາດລົບຖາວອນໄດ້ຢ່າງປອດໄພ ຫຼື ເລືອກເກັບເຂົ້າຄັງເກົ່າໄວ້ໃຊ້ພາຍຫຼັງ.
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            {isDiscontinued ? (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => onRestore(product)}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                {isProcessing ? 'ກຳລັງດຳເນີນການ...' : 'ເປີດຈຳໜ່າຍຄືນ (ສະແດງໃນ POS)'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => onDiscontinue(product)}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#112B49] hover:bg-[#1A4F6D] text-[#E3B85B] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Archive className="h-4 w-4 shrink-0" />
                {isProcessing
                  ? 'ກຳລັງດຳເນີນການ...'
                  : 'ເກັບເຂົ້າຄັງເກົ່າ / ຢຸດຈຳໜ່າຍ'}
              </button>
            )}

            {stats.canDeletePermanently && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => onDeletePermanent(product)}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                {isProcessing ? 'ກຳລັງລົບ...' : 'ລົບລຸ້ນນີ້ຖາວອນ'}
              </button>
            )}

            <button
              type="button"
              disabled={isProcessing}
              onClick={onClose}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              ຍົກເລີກ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
