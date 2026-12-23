import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  Download,
  FileBadge2,
  FileDown,
  FileSpreadsheet,
  Lock,
  Receipt,
  X,
} from 'lucide-react';
import type { ImeiUnit, Product, ShopSettings, TransactionRecord } from '../types';
import {
  formatCompactLAK,
  formatDateTime,
  formatLAK,
  formatShortDate,
  getPaymentMethodLabel,
  getTransactionTypeLabel,
} from '../lib/format';
import { ReturnExchangeModal } from './ReturnExchangeModal';
import type { WarrantyCardData } from './WarrantyCardModal';

interface ReportsViewProps {
  uid: string;
  transactions: TransactionRecord[];
  products: Product[];
  imeiUnits: ImeiUnit[];
  settings: ShopSettings;
  isOwnerMode: boolean;
  onRequestOwnerPin: () => void;
  onOpenWarrantyCard: (data: WarrantyCardData) => void;
  onExportPdf: () => void;
}

type ReportFilter = 'all' | 'sale' | 'restock' | 'return_exchange' | 'voided';

export function ReportsView({
  uid,
  transactions,
  products,
  imeiUnits,
  settings,
  isOwnerMode,
  onRequestOwnerPin,
  onOpenWarrantyCard,
  onExportPdf,
}: ReportsViewProps) {
  const [typeFilter, setTypeFilter] = useState<ReportFilter>('all');
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [returnModalState, setReturnModalState] = useState<{
    open: boolean;
    mode: 'return' | 'exchange' | 'void';
    tx: TransactionRecord | null;
  }>({ open: false, mode: 'return', tx: null });

  const voidedCount = useMemo(
    () => transactions.filter((t) => t.status === 'voided').length,
    [transactions]
  );

  const filtered = useMemo(() => {
    if (typeFilter === 'all') return transactions;
    if (typeFilter === 'voided') return transactions.filter((t) => t.status === 'voided');
    if (typeFilter === 'sale')
      return transactions.filter((t) => t.type === 'sale' && t.status !== 'voided');
    if (typeFilter === 'restock')
      return transactions.filter((t) => t.type === 'restock' || t.type === 'trade_in');
    return transactions.filter((t) => t.type === 'return' || t.type === 'exchange');
  }, [transactions, typeFilter]);

  const summary = useMemo(() => {
    let salesRevenue = 0;
    let restockCost = 0;
    let netProfit = 0;
    let saleOrders = 0;
    let restockOrders = 0;

    for (const tx of transactions) {
      if (tx.status === 'voided') continue;
      if (tx.type === 'sale' || tx.type === 'return' || tx.type === 'exchange') {
        salesRevenue += tx.totalRevenue;
        netProfit += tx.netProfit;
        if (tx.type === 'sale') saleOrders += 1;
      } else {
        restockCost += tx.totalCost;
        restockOrders += 1;
      }
    }

    return { salesRevenue, restockCost, netProfit, saleOrders, restockOrders };
  }, [transactions]);

  const barData = useMemo(() => {
    const map = new Map<string, { label: string; revenue: number; cost: number; profit: number }>();
    const ordered = [...transactions].reverse();
    for (const tx of ordered) {
      if (tx.status === 'voided') continue;
      const label = formatShortDate(tx.createdAt) || 'ມື້ນີ້';
      const entry = map.get(label) || { label, revenue: 0, cost: 0, profit: 0 };
      if (tx.type === 'sale' || tx.type === 'return' || tx.type === 'exchange') {
        entry.revenue += tx.totalRevenue;
        entry.profit += tx.netProfit;
      } else {
        entry.cost += tx.totalCost;
      }
      map.set(label, entry);
    }
    return Array.from(map.values()).slice(-10);
  }, [transactions]);

  const selectedTxUnits = useMemo(() => {
    if (!selectedTx) return [];
    return imeiUnits.filter((u) => u.saleId === selectedTx.id);
  }, [selectedTx, imeiUnits]);

  const handleExportCsv = () => {
    const header = isOwnerMode
      ? [
          'ID',
          'Date',
          'Type',
          'Status',
          'CustomerOrSupplier',
          'PaymentMethod',
          'ItemsCount',
          'Revenue_LAK',
          'Cost_LAK',
          'NetProfit_LAK',
          'VoidReason',
          'Items',
        ]
      : [
          'ID',
          'Date',
          'Type',
          'Status',
          'CustomerOrSupplier',
          'PaymentMethod',
          'ItemsCount',
          'Revenue_LAK',
          'VoidReason',
          'Items',
        ];

    const rows = filtered.map((tx) =>
      isOwnerMode
        ? [
            tx.id,
            formatDateTime(tx.createdAt),
            tx.type,
            tx.status,
            `"${(tx.customerName || '').replace(/"/g, '""')}"`,
            tx.paymentMethod,
            String(tx.itemCount),
            String(tx.totalRevenue),
            String(tx.totalCost),
            String(tx.netProfit),
            `"${(tx.voidReason || '').replace(/"/g, '""')}"`,
            `"${tx.itemsSummary.join(' | ').replace(/"/g, '""')}"`,
          ]
        : [
            tx.id,
            formatDateTime(tx.createdAt),
            tx.type,
            tx.status,
            `"${(tx.customerName || '').replace(/"/g, '""')}"`,
            tx.paymentMethod,
            String(tx.itemCount),
            String(tx.totalRevenue),
            `"${(tx.voidReason || '').replace(/"/g, '""')}"`,
            `"${tx.itemsSummary.join(' | ').replace(/"/g, '""')}"`,
          ]
    );

    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `yaimobile-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top 3 Financial Blocks */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ລາຍຮັບສຸດທິ (ຫັກຄືນ/Void ແລ້ວ)
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#22C55E]">
            {formatLAK(summary.salesRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.saleOrders} ບິນຂາຍສຳເລັດ · {voidedCount} ບິນ Void
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ລາຍຈ່າຍຮັບເຂົ້າຄັງ / Trade-in
          </p>
          {isOwnerMode ? (
            <>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#EF4444]">
                {formatLAK(summary.restockCost)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.restockOrders} ຮອບນຳເຂົ້າ / ຮັບຊື້
              </p>
            </>
          ) : (
            <div className="mt-2 space-y-1.5">
              <p className="text-xl font-bold tracking-widest text-slate-400 select-none">
                •••••••• ₭
              </p>
              <button
                type="button"
                onClick={onRequestOwnerPin}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Lock className="h-3 w-3" />
                ສະເພາະເຈົ້າຂອງ (ໃສ່ PIN)
              </button>
            </div>
          )}
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ກຳໄລສຸດທິສະສົມ
          </p>
          {isOwnerMode ? (
            <>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--brand-text)]">
                {formatLAK(summary.netProfit)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ຄິດໄລ່ຈາກລາຄາຂາຍຫັກຕົ້ນທຶນ ແລະ ການຄືນ/ປ່ຽນຕົວຈິງ
              </p>
            </>
          ) : (
            <div className="mt-2 space-y-1.5">
              <p className="text-xl font-bold tracking-widest text-slate-400 select-none">
                •••••••• ₭
              </p>
              <button
                type="button"
                onClick={onRequestOwnerPin}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Lock className="h-3 w-3" />
                ສະເພາະເຈົ້າຂອງ (ໃສ່ PIN)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bar Chart Comparison + Return/Exchange/Export Actions */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isOwnerMode
                ? 'ກຣາບສະຫຼຸບລາຍຮັບ · ຕົ້ນທຶນ · ກຳໄລ'
                : 'ກຣາບສະຫຼຸບຍອດຂາຍລາຍວັນ'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ສະແດງສະຖິຕິລາຍວັນຫຼ້າສຸດແບບສະອາດ ຊັດເຈນ
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setReturnModalState({ open: true, mode: 'return', tx: null })}
              className="min-h-[40px] px-4 rounded-xl bg-orange-500/12 hover:bg-orange-500/20 text-[#F97316] text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="h-4 w-4" />
              ຄືນ / ປ່ຽນເຄື່ອງ · Void ບິນ
            </button>
            <button
              type="button"
              onClick={onExportPdf}
              className="min-h-[40px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileDown className="h-4 w-4" />
              ດາວໂຫຼດ PDF
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              ດາວໂຫຼດ CSV
            </button>
          </div>
        </div>

        <div className="h-56 sm:h-60 w-full min-w-0 overflow-hidden">
          {barData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              ຍັງບໍ່ມີຂໍ້ມູນສຳລັບສະແດງກຣາບ
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => formatCompactLAK(v)}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => {
                    const labels: Record<string, string> = {
                      revenue: 'ຍອດຂາຍ',
                      cost: 'ຕົ້ນທຶນນຳເຂົ້າ',
                      profit: 'ກຳໄລສຸດທິ',
                    };
                    return [formatLAK(Number(value) || 0), labels[String(name)] || String(name)];
                  }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #297291',
                    backgroundColor: '#112B49',
                    color: '#F4F7FA',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="revenue" fill="#22C55E" radius={[6, 6, 0, 0]} maxBarSize={32} />
                {isOwnerMode && (
                  <>
                    <Bar dataKey="profit" fill="#3698B5" radius={[6, 6, 0, 0]} maxBarSize={32} />
                    <Bar dataKey="cost" fill="#F97316" radius={[6, 6, 0, 0]} maxBarSize={32} />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Transaction & Void Bill History Ledger */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            ປະຫວັດລາຍການ & ປະຫວັດ Void ບິນ ({filtered.length})
          </h3>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: 'ທັງໝົດ' },
                { id: 'sale', label: 'ຂາຍອອກ' },
                { id: 'restock', label: 'ຮັບເຂົ້າ / ມືສອງ' },
                { id: 'return_exchange', label: 'ຄືນ / ປ່ຽນ' },
                { id: 'voided', label: `ປະຫວັດ Void (${voidedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  typeFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <FileSpreadsheet className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-700" />
            <p className="mt-2 text-sm text-slate-500">ຍັງບໍ່ມີປະຫວັດລາຍການໃນໝວດນີ້</p>
          </div>
        ) : (
          <>
            {/* Mobile Card Layout (< 768px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tx) => {
                const isVoided = tx.status === 'voided';
                const isSale = tx.type === 'sale';
                const isReturnExchange = tx.type === 'return' || tx.type === 'exchange';
                const isOutflow = tx.type === 'restock' || tx.type === 'trade_in';
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => setSelectedTx(tx)}
                    className={`w-full text-left p-4 space-y-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                      isVoided ? 'bg-red-500/[0.03]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                            isVoided
                              ? 'bg-red-500/15 text-red-500'
                              : isSale
                              ? 'bg-[#22C55E]/15 text-[#22C55E]'
                              : isReturnExchange
                              ? 'bg-orange-500/15 text-[#F97316]'
                              : 'bg-[#F97316]/15 text-[#F97316]'
                          }`}
                        >
                          {isVoided ? (
                            <Ban className="h-4 w-4" />
                          ) : isSale ? (
                            <ArrowUpRight className="h-4 w-4" />
                          ) : isReturnExchange ? (
                            <ArrowLeftRight className="h-4 w-4" />
                          ) : (
                            <ArrowDownLeft className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`font-bold text-xs truncate ${
                              isVoided
                                ? 'text-red-500 line-through'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {getTransactionTypeLabel(tx.type)}
                            {isVoided ? ' · VOID' : ''} · {tx.customerName || 'ທົ່ວໄປ'}
                          </p>
                          <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                            {formatDateTime(tx.createdAt)} · {getPaymentMethodLabel(tx.paymentMethod)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm font-bold tabular-nums ${
                            isVoided
                              ? 'text-slate-400 line-through'
                              : isOutflow
                              ? 'text-[#EF4444]'
                              : tx.totalRevenue >= 0
                              ? 'text-[#22C55E]'
                              : 'text-[#F97316]'
                          }`}
                        >
                          {isOutflow
                            ? isOwnerMode
                              ? `-${formatLAK(tx.totalCost)}`
                              : '•••'
                            : `${tx.totalRevenue >= 0 ? '+' : ''}${formatLAK(tx.totalRevenue)}`}
                        </p>
                        {!isVoided && (isSale || isReturnExchange) && isOwnerMode && (
                          <p className="text-[11px] tabular-nums text-[var(--brand-text)]">
                            ກຳໄລ {tx.netProfit >= 0 ? '+' : ''}
                            {formatLAK(tx.netProfit)}
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate pl-10">
                      {tx.itemsSummary[0]}
                      {tx.itemsSummary.length > 1 ? ` (+${tx.itemsSummary.length - 1})` : ''}
                    </p>
                    {isVoided && tx.voidReason && (
                      <p className="text-[11px] text-red-500 truncate pl-10">
                        ເຫດຜົນ Void: {tx.voidReason}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Desktop Table Layout (>= 768px) */}
            <div className="hidden md:block overflow-x-auto scroll-x-touch">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">ວັນທີ / ເວລາ</th>
                  <th className="py-3 px-4">ປະເພດ & ລູກຄ້າ</th>
                  <th className="py-3 px-4">ລາຍລະອຽດສິນຄ້າ</th>
                  <th className="py-3 px-4">ຊ່ອງທາງ</th>
                  <th className="py-3 px-5 text-right">ຈຳນວນເງິນ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filtered.map((tx) => {
                  const isVoided = tx.status === 'voided';
                  const isSale = tx.type === 'sale';
                  const isReturnExchange = tx.type === 'return' || tx.type === 'exchange';
                  const isOutflow = tx.type === 'restock' || tx.type === 'trade_in';
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                        isVoided ? 'bg-red-500/[0.03]' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5 text-xs font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-lg ${
                              isVoided
                                ? 'bg-red-500/15 text-red-500'
                                : isSale
                                ? 'bg-[#22C55E]/15 text-[#22C55E]'
                                : isReturnExchange
                                ? 'bg-orange-500/15 text-[#F97316]'
                                : 'bg-[#F97316]/15 text-[#F97316]'
                            }`}
                          >
                            {isVoided ? (
                              <Ban className="h-3.5 w-3.5" />
                            ) : isSale ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : isReturnExchange ? (
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <p
                              className={`font-semibold text-xs ${
                                isVoided
                                  ? 'text-red-500 line-through'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {getTransactionTypeLabel(tx.type)}
                              {isVoided ? ' · VOID ແລ້ວ' : ''}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {tx.customerName || 'ທົ່ວໄປ'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="text-xs text-slate-700 dark:text-slate-300 truncate">
                          {tx.itemsSummary[0]}
                        </p>
                        {isVoided && tx.voidReason ? (
                          <p className="text-[11px] text-red-500 truncate">
                            ເຫດຜົນ Void: {tx.voidReason}
                          </p>
                        ) : tx.itemsSummary.length > 1 ? (
                          <p className="text-[11px] text-slate-400">
                            +{tx.itemsSummary.length - 1} ລາຍການເພີ່ມເຕີມ
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {getPaymentMethodLabel(tx.paymentMethod)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <p
                          className={`font-bold tabular-nums ${
                            isVoided
                              ? 'text-slate-400 line-through'
                              : isOutflow
                              ? 'text-[#EF4444]'
                              : tx.totalRevenue >= 0
                              ? 'text-[#22C55E]'
                              : 'text-[#F97316]'
                          }`}
                        >
                          {isOutflow
                            ? isOwnerMode
                              ? `-${formatLAK(tx.totalCost)}`
                              : '•••'
                            : `${tx.totalRevenue >= 0 ? '+' : ''}${formatLAK(tx.totalRevenue)}`}
                        </p>
                        {!isVoided && (isSale || isReturnExchange) && isOwnerMode && (
                          <p className="text-[11px] tabular-nums text-[var(--brand-text)]">
                            ກຳໄລ {tx.netProfit >= 0 ? '+' : ''}
                            {formatLAK(tx.netProfit)}
                          </p>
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

      {/* Transaction Detail Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 pb-safe sm:pb-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Receipt className="h-5 w-5 text-blue-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  ລາຍລະອຽດບິນ ({getTransactionTypeLabel(selectedTx.type)})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedTx.status === 'voided' && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-600 dark:text-red-400 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Ban className="h-4 w-4" />
                  ບິນນີ້ຖືກຍົກເລີກ (VOID) ແລ້ວ
                </p>
                {selectedTx.voidReason && <p>ເຫດຜົນ: {selectedTx.voidReason}</p>}
                {selectedTx.voidedAt && <p>ເວລາ Void: {formatDateTime(selectedTx.voidedAt)}</p>}
              </div>
            )}

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex justify-between">
                <span>ລະຫັດລາຍການ</span>
                <span className="font-mono-num text-slate-900 dark:text-slate-100">
                  {selectedTx.id}
                </span>
              </div>
              <div className="flex justify-between">
                <span>ວັນທີ / ເວລາ</span>
                <span className="font-mono-num text-slate-900 dark:text-slate-100">
                  {formatDateTime(selectedTx.createdAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>
                  {selectedTx.type === 'restock' || selectedTx.type === 'trade_in'
                    ? 'ຜູ້ສະໜອງ / ຜູ້ຂາຍ'
                    : 'ລູກຄ້າ'}
                </span>
                <span className="text-slate-900 dark:text-slate-100">
                  {selectedTx.customerName || '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>ຊ່ອງທາງຊຳລະ</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {getPaymentMethodLabel(selectedTx.paymentMethod)}
                </span>
              </div>
              {selectedTx.note && (
                <div className="flex justify-between gap-4">
                  <span className="shrink-0">ໝາຍເຫດ</span>
                  <span className="text-slate-900 dark:text-slate-100 text-right">
                    {selectedTx.note}
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5 max-h-48 overflow-y-auto">
              {selectedTx.itemsSummary.map((line, i) => (
                <p key={i} className="text-xs font-mono-num text-slate-800 dark:text-slate-200">
                  {i + 1}. {line}
                </p>
              ))}
            </div>

            {/* Direct Warranty Certificate Buttons for IMEIs in this Sale */}
            {selectedTxUnits.length > 0 && selectedTx.status === 'completed' && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500">
                  ອອກໃບຮັບປະກັນສິນຄ້າ (PNG / PDF):
                </p>
                {selectedTxUnits.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      const prod = products.find((p) => p.id === u.productId) || null;
                      setSelectedTx(null);
                      onOpenWarrantyCard({
                        unit: u,
                        product: prod,
                        customerName: selectedTx.customerName,
                        invoiceId: selectedTx.id,
                      });
                    }}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] text-[var(--brand-text)] text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="font-mono-num truncate">
                      {u.productName} · {u.imei}
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0 font-bold">
                      <FileBadge2 className="h-3.5 w-3.5" />
                      ໃບປະກັນ
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1 text-sm">
              {selectedTx.type === 'sale' ||
              selectedTx.type === 'return' ||
              selectedTx.type === 'exchange' ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">ຍອດເງິນ</span>
                    <span className="font-bold tabular-nums text-[#22C55E]">
                      {formatLAK(selectedTx.totalRevenue)}
                    </span>
                  </div>
                  {isOwnerMode && (
                    <>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">ຕົ້ນທຶນສິນຄ້າ</span>
                        <span className="tabular-nums text-slate-600 dark:text-slate-400">
                          {formatLAK(selectedTx.totalCost)}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">ກຳໄລສຸດທິ</span>
                        <span className="font-semibold tabular-nums text-[var(--brand-text)]">
                          {selectedTx.netProfit >= 0 ? '+' : ''}
                          {formatLAK(selectedTx.netProfit)}
                        </span>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-slate-500">ຕົ້ນທຶນຮັບເຂົ້າທັງໝົດ</span>
                  <span className="font-bold tabular-nums text-[#EF4444]">
                    {isOwnerMode ? formatLAK(selectedTx.totalCost) : '••• (ສະເພາະເຈົ້າຂອງ)'}
                  </span>
                </div>
              )}
            </div>

            {/* Action Buttons for Completed Sale Bills */}
            {selectedTx.type === 'sale' && selectedTx.status === 'completed' && (
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const tx = selectedTx;
                    setSelectedTx(null);
                    setReturnModalState({ open: true, mode: 'return', tx });
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-orange-500/12 hover:bg-orange-500/20 text-[#F97316] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                  ຄືນ / ປ່ຽນເຄື່ອງ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tx = selectedTx;
                    setSelectedTx(null);
                    setReturnModalState({ open: true, mode: 'void', tx });
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-red-500/12 hover:bg-red-500/20 text-[#EF4444] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Ban className="h-4 w-4" />
                  Void ບິນ
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Return / Exchange / Void Modal */}
      <ReturnExchangeModal
        key={
          returnModalState.open
            ? `${returnModalState.mode}-${returnModalState.tx?.id || 'any'}`
            : 'closed'
        }
        isOpen={returnModalState.open}
        uid={uid}
        initialMode={returnModalState.mode}
        initialTransaction={returnModalState.tx}
        transactions={transactions}
        products={products}
        imeiUnits={imeiUnits}
        settings={settings}
        isOwnerMode={isOwnerMode}
        onRequestOwnerPin={onRequestOwnerPin}
        onClose={() => setReturnModalState({ open: false, mode: 'return', tx: null })}
      />
    </div>
  );
}
