import type { Timestamp } from 'firebase/firestore';
import type {
  AuditAction,
  ConditionGrade,
  ImeiStatus,
  LotCurrency,
  TransactionType,
} from '../types';

/**
 * Formats a numeric value in Lao Kip (LAK) using crisp tabular grouping.
 */
export function formatLAK(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${safe.toLocaleString('en-US')} ₭`;
}

export function formatMoney(amount: number, currency: LotCurrency = 'LAK'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'USD') {
    return `$${safe.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  if (currency === 'THB') {
    return `฿${safe.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return formatLAK(safe);
}

export function formatCompactLAK(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(2)}B ₭`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1)}M ₭`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}K ₭`;
  }
  return `${sign}${Math.round(abs)} ₭`;
}

export function formatDateTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'ກຳລັງບັນທຶກ...';
  const d = ts.toDate();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

export function formatShortDate(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  const d = ts.toDate();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

export function formatWarrantyExpiry(ts?: Timestamp | null, months = 12): string {
  if (!months || months <= 0) return 'ບໍ່ມີປະກັນ';
  if (!ts || typeof ts.toDate !== 'function') return `${months} ເດືອນ`;
  const d = ts.toDate();
  d.setMonth(d.getMonth() + months);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const isExpired = d.getTime() < Date.now();
  return `${day}/${month}/${year}${isExpired ? ' (ໝົດປະກັນ)' : ''}`;
}

export function getPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'cash':
      return 'ເງິນສົດ';
    case 'qr_bcel':
      return 'BCEL One QR';
    case 'transfer':
      return 'ໂອນທະນາຄານ';
    default:
      return method;
  }
}

export function getTransactionTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'sale':
      return 'ຂາຍອອກ';
    case 'restock':
      return 'ຮັບເຂົ້າຄັງ';
    case 'return':
      return 'ຄືນສິນຄ້າ';
    case 'exchange':
      return 'ປ່ຽນເຄື່ອງ';
    case 'trade_in':
      return 'ຮັບຊື້ມືສອງ / Trade-in';
    default:
      return type;
  }
}

export function getConditionGradeLabel(grade?: ConditionGrade): string {
  switch (grade) {
    case 'A+':
      return 'ເກຣດ A+ (99% ເໝືອນໃໝ່)';
    case 'A':
      return 'ເກຣດ A (95% ງາມຫຼາຍ)';
    case 'B':
      return 'ເກຣດ B (90% ມີຮອຍເລັກນ້ອຍ)';
    case 'C':
      return 'ເກຣດ C (ຕາມສະພາບໃຊ້ງານ)';
    default:
      return 'ເຄື່ອງໃໝ່';
  }
}

export function getImeiStatusMeta(status: ImeiStatus | string): {
  label: string;
  textClass: string;
  bgClass: string;
} {
  switch (status) {
    case 'in_stock':
      return {
        label: 'ພ້ອມຂາຍ',
        textClass: 'text-[#22C55E]',
        bgClass: 'bg-green-500/10',
      };
    case 'reserved':
      return {
        label: 'ຈອງ / ມັດຈຳ',
        textClass: 'text-[var(--brand-text)]',
        bgClass: 'bg-[var(--brand-soft)]',
      };
    case 'warranty_claim':
      return {
        label: 'ສົ່ງເຄລມ',
        textClass: 'text-yellow-600 dark:text-yellow-400',
        bgClass: 'bg-yellow-500/15',
      };
    case 'sold':
      return {
        label: 'ຂາຍແລ້ວ',
        textClass: 'text-slate-500 dark:text-slate-400',
        bgClass: 'bg-slate-200/70 dark:bg-slate-800',
      };
    default:
      return {
        label: status || '-',
        textClass: 'text-slate-500',
        bgClass: 'bg-slate-100 dark:bg-slate-800',
      };
  }
}

export function getAuditActionLabel(action: AuditAction): string {
  switch (action) {
    case 'restock_lot':
      return 'ຮັບເຂົ້າແບບລັອດ';
    case 'stock_adjust':
      return 'ປັບຍອດສະຕັອກ';
    case 'status_change':
      return 'ປ່ຽນສະຖານະ IMEI';
    case 'warranty_claim':
      return 'ຮັບປະກັນ / ສົ່ງເຄລມ';
    case 'reorder_update':
      return 'ຕັ້ງຈຸດເຕືອນໃກ້ໝົດ';
    case 'sale':
      return 'ຂາຍອອກ POS';
    case 'return_exchange':
      return 'ຄືນສິນຄ້າ / ປ່ຽນເຄື່ອງ';
    case 'trade_in':
      return 'ຮັບຊື້ມືສອງ / Trade-in';
    case 'void_sale':
      return 'ຍົກເລີກບິນ (Void)';
    case 'booking':
      return 'ຈອງ / ມັດຈຳເຄື່ອງ';
    case 'stocktake':
      return 'ກວດນັບສະຕັອກ';
    default:
      return action;
  }
}

export function generateSampleImei(): string {
  const tac = ['358912', '354198', '867210', '359044'][Math.floor(Math.random() * 4)];
  let body = tac;
  for (let i = 0; i < 9; i++) {
    body += Math.floor(Math.random() * 10).toString();
  }
  return body;
}

export function generateLotCode(): string {
  const d = new Date();
  const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const rnd = String(Math.floor(10 + Math.random() * 89));
  return `LOT-${ym}-${rnd}`;
}
