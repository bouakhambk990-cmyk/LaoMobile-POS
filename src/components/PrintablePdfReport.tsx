import type { Product, TransactionRecord } from '../types';
import {
  formatDateTime,
  formatLAK,
  formatWarrantyExpiry,
  getConditionGradeLabel,
  getImeiStatusMeta,
  getPaymentMethodLabel,
  getTransactionTypeLabel,
} from '../lib/format';
import type { WarrantyCardData } from './WarrantyCardModal';

interface PrintablePdfReportProps {
  shopName: string;
  products: Product[];
  transactions: TransactionRecord[];
  isOwnerMode: boolean;
  warrantyCard?: WarrantyCardData | null;
}

export function PrintablePdfReport({
  shopName,
  products,
  transactions,
  isOwnerMode,
  warrantyCard,
}: PrintablePdfReportProps) {
  const now = new Date();
  const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(
    now.getMonth() + 1
  ).padStart(2, '0')}/${now.getFullYear()}`;

  // If printing a specific Warranty Certificate / Reservation Deposit Slip
  if (warrantyCard) {
    const { unit, product } = warrantyCard;
    const isReserved = unit.status === 'reserved';
    const deposit = unit.depositAmount || 0;
    const balanceDue = Math.max(0, unit.sellPrice - deposit);
    const warrantyMonths = unit.warrantyMonths ?? 12;
    const expiry = formatWarrantyExpiry(unit.updatedAt || unit.createdAt, warrantyMonths);
    const customer =
      (isReserved ? unit.reservedBy : warrantyCard.customerName) ||
      unit.reservedBy ||
      'ລູກຄ້າໜ້າຮ້ານ';
    const phone =
      (isReserved ? unit.reservedPhone : warrantyCard.customerPhone) ||
      unit.reservedPhone ||
      '-';
    const isUsed = unit.conditionType === 'used_trade_in';

    return (
      <div className="print-only hidden bg-white text-slate-900 p-8 max-w-2xl mx-auto">
        <div className="border-2 border-[#112B49] rounded-2xl overflow-hidden">
          <div className="bg-[#112B49] border-b-4 border-[#E3B85B] text-white px-6 py-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/brand-logo.png"
                alt={shopName}
                className="h-14 w-14 rounded-full object-cover shrink-0 ring-2 ring-[#E3B85B]"
              />
              <div>
                <h1 className="text-2xl font-bold text-[#E3B85B]">{shopName}</h1>
                <p className="text-sm text-slate-300 mt-0.5">
                  {isReserved
                    ? 'ໃບຢັ້ງຢືນການຈອງ / ມັດຈຳເຄື່ອງ'
                    : 'ໃບຮັບປະກັນສິນຄ້າຢ່າງເປັນທາງການ (Warranty Certificate)'}
                </p>
              </div>
            </div>
            <div className="text-right text-xs text-slate-300">
              <p>ວັນທີພິມ: {todayStr}</p>
              <p className="font-bold text-white mt-0.5">
                ສະຖານະ: {getImeiStatusMeta(unit.status).label}
              </p>
            </div>
          </div>

          <div className="px-6 py-5 bg-slate-50 border-b border-slate-300">
            <p className="text-xs text-slate-500">ໝາຍເລກເຄື່ອງ (IMEI / Serial Number)</p>
            <p className="text-2xl font-mono-num font-bold tracking-widest mt-1">{unit.imei}</p>
          </div>

          <div className="px-6 py-5 space-y-3 text-sm">
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-600">ລຸ້ນສິນຄ້າ</span>
              <span className="font-bold">{unit.productName}</span>
            </div>
            {product && (
              <div className="flex justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-600">ຄວາມຈຸ / ສີ</span>
                <span className="font-semibold">
                  {product.storage} · {product.color}
                </span>
              </div>
            )}
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-600">ສະພາບເຄື່ອງ</span>
              <span className="font-semibold">
                {isUsed
                  ? `ມືສອງ · ແບັດ ${unit.batteryHealth ?? '-'}% · ${getConditionGradeLabel(
                      unit.conditionGrade
                    )}`
                  : 'ເຄື່ອງໃໝ່ມືໜຶ່ງ'}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-600">ຊື່ລູກຄ້າ</span>
              <span className="font-semibold">{customer}</span>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-600">ເບີໂທຕິດຕໍ່</span>
              <span className="font-mono-num">{phone}</span>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-600">ລາຄາຂາຍ</span>
              <span className="font-bold tabular-nums">{formatLAK(unit.sellPrice)}</span>
            </div>

            {isReserved ? (
              <>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-600">ຍອດເງິນມັດຈຳແລ້ວ</span>
                  <span className="font-bold tabular-nums text-blue-700">{formatLAK(deposit)}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-600">ຍອດຄ້າງຊຳລະຕອນຮັບເຄື່ອງ</span>
                  <span className="font-bold tabular-nums text-orange-600">
                    {formatLAK(balanceDue)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-600">ກຳນົດມາຮັບເຄື່ອງ</span>
                  <span className="font-mono-num">{unit.reservedUntil || 'ຕາມນັດໝາຍ'}</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-600">ໄລຍະຮັບປະກັນ</span>
                  <span className="font-bold text-green-700">{warrantyMonths} ເດືອນ</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-600">ວັນໝົດອາຍຸຮັບປະກັນ</span>
                  <span className="font-mono-num font-bold text-blue-700">{expiry}</span>
                </div>
              </>
            )}

            <div className="rounded-xl bg-slate-100 p-4 text-xs text-slate-700 space-y-1.5 mt-4">
              <p className="font-bold text-slate-900">ເງື່ອນໄຂການຮັບປະກັນ / ການຈອງ:</p>
              <p>
                •{' '}
                {isReserved
                  ? 'ກະລຸນານຳໃບຢັ້ງຢືນນີ້ມາສະແດງໃນມື້ຮັບເຄື່ອງ ແລະ ຊຳລະສ່ວນທີ່ເຫຼືອໃຫ້ຄົບຖ້ວນ.'
                  : 'ກະລຸນາສະແດງໃບຮັບປະກັນ ຫຼື ແຈ້ງເລກ IMEI ເມື່ອມາໃຊ້ບໍລິການເຄລມ.'}
              </p>
              <p>• ບໍ່ຄຸ້ມຄອງກໍລະນີເຄື່ອງຕົກແຕກ, ຕົກນ້ຳ, ມີຮອຍງັດແງະ ຫຼື ດັດແປງຊອບແວ.</p>
            </div>

            <div className="grid grid-cols-2 gap-8 pt-10 text-center text-xs text-slate-600">
              <div>
                <div className="border-b border-slate-400 h-10 mb-2" />
                <p>ລາຍເຊັນລູກຄ້າ</p>
              </div>
              <div>
                <div className="border-b border-slate-400 h-10 mb-2" />
                <p>ລາຍເຊັນຜູ້ຮັບຜິດຊອບຮ້ານ ({shopName})</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Standard Financial Summary Report PDF
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const activeTx = transactions.filter((t) => t.status !== 'voided');

  let todaySales = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  let netProfit = 0;

  for (const tx of activeTx) {
    if (tx.type === 'sale' || tx.type === 'return' || tx.type === 'exchange') {
      totalRevenue += tx.totalRevenue;
      netProfit += tx.netProfit;
      const ms = tx.createdAt?.toMillis?.() ?? 0;
      if (ms >= startOfToday) {
        todaySales += tx.totalRevenue;
      }
    } else {
      totalCost += tx.totalCost;
    }
  }

  const totalUnits = products.reduce((sum, p) => sum + p.stockCount, 0);

  return (
    <div className="print-only hidden bg-white text-slate-900 p-8">
      <div className="flex items-start justify-between border-b-4 border-[#112B49] pb-4">
        <div className="flex items-center gap-3.5">
          <img
            src="/brand-logo.png"
            alt={shopName}
            className="h-12 w-12 rounded-full object-cover shrink-0 ring-2 ring-[#E3B85B]"
          />
          <div>
            <h1 className="text-2xl font-bold text-[#112B49]">{shopName}</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              ບົດສະຫຼຸບລາຍຮັບ-ລາຍຈ່າຍ ແລະ ສະຖານະຄັງສິນຄ້າ
            </p>
          </div>
        </div>
        <div className="text-right text-xs text-slate-600">
          <p>ວັນທີພິມລາຍງານ: {todayStr}</p>
          <p>
            ສິນຄ້າຄົງເຫຼືອ: {totalUnits} ເຄື່ອງ ({products.length} ລຸ້ນ)
          </p>
        </div>
      </div>

      {/* Summary Metrics (Respects Owner Privacy Mode) */}
      <div className={`grid ${isOwnerMode ? 'grid-cols-4' : 'grid-cols-2'} gap-3 my-6`}>
        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[11px] text-slate-500">ຍອດຂາຍປະຈຳວັນ</p>
          <p className="text-base font-bold tabular-nums text-green-700 mt-1">
            {formatLAK(todaySales)}
          </p>
        </div>
        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[11px] text-slate-500">ຍອດຂາຍສຸດທິທັງໝົດ</p>
          <p className="text-base font-bold tabular-nums text-green-700 mt-1">
            {formatLAK(totalRevenue)}
          </p>
        </div>
        {isOwnerMode && (
          <>
            <div className="border border-slate-300 rounded-lg p-3">
              <p className="text-[11px] text-slate-500">ຕົ້ນທຶນຊື້ / ມືສອງ</p>
              <p className="text-base font-bold tabular-nums text-red-600 mt-1">
                {formatLAK(totalCost)}
              </p>
            </div>
            <div className="border border-slate-300 rounded-lg p-3">
              <p className="text-[11px] text-slate-500">ກຳໄລສຸດທິ</p>
              <p className="text-base font-bold tabular-nums text-blue-700 mt-1">
                {formatLAK(netProfit)}
              </p>
            </div>
          </>
        )}
      </div>

      {/* Transaction Table */}
      <h2 className="text-sm font-bold mb-2">ລາຍການເຄື່ອນໄຫວການເງິນຫຼ້າສຸດ</h2>
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-400 text-slate-600">
            <th className="py-2 pr-2">ວັນທີ / ເວລາ</th>
            <th className="py-2 px-2">ປະເພດ</th>
            <th className="py-2 px-2">ລູກຄ້າ / ຜູ້ສະໜອງ</th>
            <th className="py-2 px-2">ລາຍການ</th>
            <th className="py-2 px-2">ຊ່ອງທາງ</th>
            <th className="py-2 pl-2 text-right">ຈຳນວນເງິນ</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {transactions.slice(0, 40).map((tx) => {
            const isVoided = tx.status === 'voided';
            const isOutflow = tx.type === 'restock' || tx.type === 'trade_in';
            return (
              <tr key={tx.id} className={isVoided ? 'text-slate-400 line-through' : ''}>
                <td className="py-2 pr-2 font-mono-num whitespace-nowrap">
                  {formatDateTime(tx.createdAt)}
                </td>
                <td className="py-2 px-2 whitespace-nowrap">
                  {getTransactionTypeLabel(tx.type)}
                  {isVoided ? ' (VOID)' : ''}
                </td>
                <td className="py-2 px-2">{tx.customerName || '-'}</td>
                <td className="py-2 px-2">{tx.itemsSummary.join(', ')}</td>
                <td className="py-2 px-2 whitespace-nowrap">
                  {getPaymentMethodLabel(tx.paymentMethod)}
                </td>
                <td className="py-2 pl-2 text-right font-semibold tabular-nums whitespace-nowrap">
                  {isOutflow
                    ? isOwnerMode
                      ? `-${formatLAK(tx.totalCost)}`
                      : '•••'
                    : `${tx.totalRevenue >= 0 ? '+' : ''}${formatLAK(tx.totalRevenue)}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
