import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  EyeOff,
  FileDown,
  Lock,
  PackagePlus,
  ScanBarcode,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Product, TransactionRecord } from '../types';
import {
  formatCompactLAK,
  formatDateTime,
  formatLAK,
  formatShortDate,
  getTransactionTypeLabel,
} from '../lib/format';
import { ProductImage } from './ProductImage';

interface DashboardViewProps {
  products: Product[];
  transactions: TransactionRecord[];
  isOwnerMode: boolean;
  onRequestOwnerPin: () => void;
  onGoToPos: () => void;
  onGoToInventory: () => void;
  onRestockProduct: (productId: string) => void;
  onGoToReports: () => void;
  onSeedDemo: () => Promise<void>;
  onExportPdf: () => void;
  isSeeding: boolean;
}

export function DashboardView({
  products,
  transactions,
  isOwnerMode,
  onRequestOwnerPin,
  onGoToPos,
  onGoToInventory,
  onRestockProduct,
  onGoToReports,
  onSeedDemo,
  onExportPdf,
  isSeeding,
}: DashboardViewProps) {
  const [range, setRange] = useState<'7d' | '30d' | 'all'>('30d');

  const filteredTx = useMemo(() => {
    if (range === 'all') return transactions;
    const days = range === '7d' ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return transactions.filter((tx) => {
      if (!tx.createdAt || typeof tx.createdAt.toMillis !== 'function') return true;
      return tx.createdAt.toMillis() >= cutoff;
    });
  }, [transactions, range]);

  const metrics = useMemo(() => {
    let totalRevenue = 0;
    let totalCostExpense = 0;
    let netProfit = 0;
    let soldCount = 0;
    let todayRevenue = 0;
    let voidCount = 0;

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    for (const tx of filteredTx) {
      if (tx.status === 'voided') {
        voidCount += 1;
        continue;
      }

      if (tx.type === 'sale' || tx.type === 'return' || tx.type === 'exchange') {
        totalRevenue += tx.totalRevenue;
        netProfit += tx.netProfit;
        if (tx.type === 'sale') soldCount += tx.itemCount;
        if (tx.type === 'return') soldCount = Math.max(0, soldCount - tx.itemCount);
        const ms = tx.createdAt?.toMillis?.() ?? Date.now();
        if (ms >= startOfToday) {
          todayRevenue += tx.totalRevenue;
        }
      } else if (tx.type === 'restock' || tx.type === 'trade_in') {
        totalCostExpense += tx.totalCost;
      }
    }

    const salesCogs = filteredTx
      .filter((t) => t.status !== 'voided' && (t.type === 'sale' || t.type === 'return' || t.type === 'exchange'))
      .reduce((acc, t) => acc + t.totalCost, 0);

    const displayCost = totalCostExpense > 0 ? totalCostExpense : Math.max(0, salesCogs);

    return {
      todayRevenue,
      totalRevenue,
      displayCost,
      netProfit,
      soldCount,
      voidCount,
    };
  }, [filteredTx]);

  const lineData = useMemo(() => {
    const map = new Map<string, { label: string; revenue: number; cost: number; profit: number }>();

    const chronological = [...filteredTx].reverse();
    for (const tx of chronological) {
      if (tx.status === 'voided') continue;
      const label = formatShortDate(tx.createdAt) || 'ມື້ນີ້';
      const current = map.get(label) || { label, revenue: 0, cost: 0, profit: 0 };
      if (tx.type === 'sale' || tx.type === 'return' || tx.type === 'exchange') {
        current.revenue += tx.totalRevenue;
        current.profit += tx.netProfit;
      } else {
        current.cost += tx.totalCost;
      }
      map.set(label, current);
    }

    const arr = Array.from(map.values());
    if (arr.length === 1) {
      return [
        { label: 'ກ່ອນໜ້າ', revenue: 0, cost: 0, profit: 0 },
        arr[0],
      ];
    }
    return arr;
  }, [filteredTx]);

  const donutData = useMemo(() => {
    const items = [
      { name: 'ຍອດຂາຍ', value: Math.max(0, metrics.totalRevenue), color: '#22C55E' },
      { name: 'ຕົ້ນທຶນ', value: Math.max(0, metrics.displayCost), color: '#EF4444' },
      { name: 'ກຳໄລສຸດທິ', value: Math.max(0, metrics.netProfit), color: '#3698B5' },
    ].filter((i) => i.value > 0);
    return items;
  }, [metrics]);

  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => !p.isDiscontinued && p.stockCount <= p.lowStockThreshold)
        .sort((a, b) => a.stockCount - b.stockCount),
    [products]
  );

  const totalUnitsInStock = useMemo(
    () =>
      products
        .filter((p) => !p.isDiscontinued)
        .reduce((sum, p) => sum + p.stockCount, 0),
    [products]
  );

  const inventoryValue = useMemo(
    () => products.reduce((sum, p) => sum + p.stockCount * p.costPrice, 0),
    [products]
  );

  return (
    <div className="space-y-6">
      {/* First-Time Empty Welcome Action Banner */}
      {products.length === 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ຍິນດີຕ້ອນຮັບສູ່ລະບົບຄັງສິນຄ້າ ແລະ POS ຮ້ານຂາຍໂທລະສັບ
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              ໂຫຼດຂໍ້ມູນຕົວຢ່າງ 6 ລຸ້ນ (ພ້ອມເລກ IMEI ແລະ ລາຍການຂາຍ) ຫຼື ເພີ່ມສິນຄ້າຂອງຮ້ານທ່ານເອງໄດ້ເລີຍ.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isSeeding}
              onClick={onSeedDemo}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              {isSeeding ? 'ກຳລັງໂຫຼດ...' : 'ໂຫຼດຂໍ້ມູນຕົວຢ່າງ'}
            </button>
            <button
              type="button"
              onClick={onGoToInventory}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              ເພີ່ມເອງ
            </button>
          </div>
        </div>
      )}

      {/* Quick Actions + PDF Export + Period Filter Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap min-w-0">
          <button
            type="button"
            onClick={onGoToPos}
            className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ShoppingCart className="h-4 w-4 sm:h-4.5 sm:w-4.5 shrink-0" />
            ເປີດໜ້າຂາຍ POS
          </button>
          <button
            type="button"
            onClick={onGoToInventory}
            className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ScanBarcode className="h-4 w-4 sm:h-4.5 sm:w-4.5 shrink-0" />
            ຄັງສິນຄ້າ / ສະແກນ
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileDown className="h-4 w-4 text-blue-500 shrink-0" />
            PDF
          </button>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start md:self-auto">
          {(
            [
              { id: '7d', label: '7 ມື້' },
              { id: '30d', label: '30 ມື້' },
              { id: 'all', label: 'ທັງໝົດ' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRange(item.id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                range === item.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Core Financial Summary Cards (Owner-Mode Privacy Protected for Cost & Profit) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Sales Revenue + Daily Sales (Visible to all staff) */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              ຍອດຂາຍສຸດທິ (ລາຍຮັບ)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#22C55E]/12 text-[#22C55E]">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="text-2xl xl:text-3xl font-bold tabular-nums text-[#22C55E]">
            {formatLAK(metrics.totalRevenue)}
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>ຍອດຂາຍມື້ນີ້: {formatLAK(metrics.todayRevenue)}</span>
            <span>{metrics.soldCount} ເຄື່ອງ</span>
          </div>
        </div>

        {/* Card 2: Purchase Cost / Expense (Owner PIN Gated) */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              ຕົ້ນທຶນຊື້ສິນຄ້າ (ລາຍຈ່າຍ)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EF4444]/12 text-[#EF4444]">
              <TrendingDown className="h-5 w-5" />
            </div>
          </div>
          {isOwnerMode ? (
            <>
              <div className="text-2xl xl:text-3xl font-bold tabular-nums text-[#EF4444]">
                {formatLAK(metrics.displayCost)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ຄົງເຫຼືອໃນຄັງ {totalUnitsInStock} ເຄື່ອງ ({formatCompactLAK(inventoryValue)})
              </div>
            </>
          ) : (
            <div className="space-y-2 pt-1">
              <div className="text-xl font-bold tracking-widest text-slate-400 dark:text-slate-600 select-none">
                •••••••• ₭
              </div>
              <button
                type="button"
                onClick={onRequestOwnerPin}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                ປ້ອນ PIN ເຈົ້າຂອງເພື່ອເບິ່ງຕົ້ນທຶນ
              </button>
            </div>
          )}
        </div>

        {/* Card 3: Net Profit (Owner PIN Gated) */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              ກຳໄລສຸດທິ (Net Profit)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)]">
              <Wallet className="h-5 w-5" />
            </div>
          </div>
          {isOwnerMode ? (
            <>
              <div className="text-2xl xl:text-3xl font-bold tabular-nums text-[var(--brand-text)]">
                {formatLAK(metrics.netProfit)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ອັດຕາກຳໄລ{' '}
                {metrics.totalRevenue > 0
                  ? `${((metrics.netProfit / metrics.totalRevenue) * 100).toFixed(1)}%`
                  : '0.0%'}
              </div>
            </>
          ) : (
            <div className="space-y-2 pt-1">
              <div className="text-xl font-bold tracking-widest text-slate-400 dark:text-slate-600 select-none">
                •••••••• ₭
              </div>
              <button
                type="button"
                onClick={onRequestOwnerPin}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                ປ້ອນ PIN ເຈົ້າຂອງເພື່ອເບິ່ງກຳໄລ
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Charts Split: Clean Line Chart + Donut Ratio Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch min-w-0">
        {/* Clean Line Chart */}
        <div className="lg:col-span-8 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between space-y-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ກຣາບເສັ້ນສະຖິຕິການເງິນ
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isOwnerMode
                  ? 'ແນວໂນ້ມຍອດຂາຍ, ຕົ້ນທຶນ ແລະ ກຳໄລສຸດທິ'
                  : 'ແນວໂນ້ມຍອດຂາຍລາຍວັນ (ເຊື່ອງຕົ້ນທຶນ-ກຳໄລໃນໂໝດພະນັກງານ)'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                ຍອດຂາຍ
              </span>
              {isOwnerMode && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--brand-primary)]" />
                    ກຳໄລສຸດທິ
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                    ຕົ້ນທຶນ
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="h-56 sm:h-64 w-full min-w-0 overflow-x-auto scroll-x-touch">
            {lineData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                ຍັງບໍ່ມີຂໍ້ມູນການເຄື່ອນໄຫວການເງິນໃນຊ່ວງເວລານີ້
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lineData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                      const labelMap: Record<string, string> = {
                        revenue: 'ຍອດຂາຍ',
                        profit: 'ກຳໄລສຸດທິ',
                        cost: 'ຕົ້ນທຶນຊື້',
                      };
                      return [
                        formatLAK(Number(value) || 0),
                        labelMap[String(name)] || String(name),
                      ];
                    }}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #297291',
                      backgroundColor: '#112B49',
                      color: '#F4F7FA',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    stroke="#22C55E"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#22C55E' }}
                    activeDot={{ r: 5 }}
                  />
                  {isOwnerMode && (
                    <>
                      <Line
                        type="monotone"
                        dataKey="profit"
                        stroke="#3698B5"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#3698B5' }}
                        activeDot={{ r: 5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="cost"
                        stroke="#EF4444"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={{ r: 3, fill: '#EF4444' }}
                      />
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Clean Donut / Pie Chart (Owner PIN Protected) */}
        <div className="lg:col-span-4 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between space-y-4 overflow-hidden">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ກຣາບວົງມົນສັດສ່ວນການເງິນ
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ສັດສ່ວນລາຍຮັບ, ຕົ້ນທຶນ ແລະ ກຳໄລສຸດທິ
            </p>
          </div>

          {!isOwnerMode ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                <EyeOff className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  ເຊື່ອງສັດສ່ວນຕົ້ນທຶນ-ກຳໄລ
                </p>
                <p className="text-xs text-slate-500 max-w-[220px]">
                  ສະຫງວນໄວ້ສະເພາະເຈົ້າຂອງຮ້ານເພື່ອປ້ອງກັນຄວາມລັບທາງການເງິນ
                </p>
              </div>
              <button
                type="button"
                onClick={onRequestOwnerPin}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                ປົດລັອກດ້ວຍ PIN ເຈົ້າຂອງ
              </button>
            </div>
          ) : (
            <>
              <div className="h-52 w-full">
                {donutData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    ຍັງບໍ່ມີຂໍ້ມູນສະຫຼຸບ
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={80}
                        paddingAngle={3}
                        stroke="none"
                      >
                        {donutData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: unknown) => formatLAK(Number(value) || 0)}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #297291',
                          backgroundColor: '#112B49',
                          color: '#F4F7FA',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-center">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">ຍອດຂາຍ</p>
                  <p className="text-xs font-bold tabular-nums text-[#22C55E]">
                    {formatCompactLAK(metrics.totalRevenue)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">ຕົ້ນທຶນ</p>
                  <p className="text-xs font-bold tabular-nums text-[#EF4444]">
                    {formatCompactLAK(metrics.displayCost)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">ກຳໄລ</p>
                  <p className="text-xs font-bold tabular-nums text-[var(--brand-text)]">
                    {formatCompactLAK(metrics.netProfit)}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Split: Low Stock Alert + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start min-w-0">
        {/* Low Stock Alert Panel */}
        <div className="lg:col-span-5 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ແຈ້ງເຕືອນສິນຄ້າໃກ້ໝົດ
            </h3>
            <span className="text-xs font-bold tabular-nums text-yellow-600 dark:text-yellow-400">
              {lowStockProducts.length} ລຸ້ນ
            </span>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              ສິນຄ້າທຸກລຸ້ນມີສະຕັອກພຽງພໍພ້ອມຂາຍ
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {lowStockProducts.slice(0, 5).map((p) => {
                const isOut = p.stockCount === 0;
                return (
                  <div key={p.id} className="py-3 flex items-center gap-3">
                    <div className="h-11 w-11 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                      <ProductImage src={p.imageUrl} alt={p.name} category={p.category} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </p>
                      <p
                        className={`text-xs font-semibold inline-flex items-center gap-1 ${
                          isOut ? 'text-[#EF4444]' : 'text-yellow-600 dark:text-yellow-400'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {isOut ? 'ໝົດສະຕັອກ (0)' : `ເຫຼືອ ${p.stockCount} ເຄື່ອງ`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestockProduct(p.id)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[var(--brand-soft)] hover:bg-[var(--brand-soft-hover)] text-[var(--brand-text)] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      ເຕີມ
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Transactions Preview */}
        <div className="lg:col-span-7 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ລາຍການເຄື່ອນໄຫວຫຼ້າສຸດ
            </h3>
            <button
              type="button"
              onClick={onGoToReports}
              className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
            >
              ເບິ່ງລາຍງານທັງໝົດ
            </button>
          </div>

          {transactions.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              ຍັງບໍ່ມີປະຫວັດການຂາຍ ຫຼື ຮັບສິນຄ້າເຂົ້າ
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.slice(0, 5).map((tx) => {
                const isVoided = tx.status === 'voided';
                const isSaleLike = tx.type === 'sale';
                const isReturnExchange = tx.type === 'return' || tx.type === 'exchange';
                const isOutflow = tx.type === 'restock' || tx.type === 'trade_in';
                return (
                  <div
                    key={tx.id}
                    className={`py-3 flex items-center justify-between gap-4 ${
                      isVoided ? 'opacity-55' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isVoided
                            ? 'bg-red-500/12 text-red-500'
                            : isSaleLike
                            ? 'bg-[#22C55E]/12 text-[#22C55E]'
                            : isReturnExchange
                            ? 'bg-orange-500/12 text-[#F97316]'
                            : 'bg-[#EF4444]/12 text-[#EF4444]'
                        }`}
                      >
                        {isVoided ? (
                          <Ban className="h-4 w-4" />
                        ) : isSaleLike ? (
                          <ArrowUpRight className="h-4 w-4" />
                        ) : isReturnExchange ? (
                          <ArrowLeftRight className="h-4 w-4" />
                        ) : (
                          <ArrowDownLeft className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold text-slate-900 dark:text-slate-100 truncate ${
                            isVoided ? 'line-through' : ''
                          }`}
                        >
                          {getTransactionTypeLabel(tx.type)}
                          {isVoided ? ' (VOID)' : ''} · {tx.customerName || 'ທົ່ວໄປ'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {formatDateTime(tx.createdAt)} · {tx.itemCount} ເຄື່ອງ · {tx.itemsSummary[0]}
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
                      {!isVoided && (isSaleLike || isReturnExchange) && isOwnerMode && (
                        <p className="text-xs tabular-nums text-[var(--brand-text)]">
                          ກຳໄລ {tx.netProfit >= 0 ? '+' : ''}
                          {formatLAK(tx.netProfit)}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
