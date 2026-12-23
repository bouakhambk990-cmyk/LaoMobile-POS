import { useState } from 'react';
import {
  Download,
  FileDown,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ImeiUnit, Product } from '../types';
import {
  formatDateTime,
  formatLAK,
  formatWarrantyExpiry,
  getConditionGradeLabel,
  getImeiStatusMeta,
} from '../lib/format';

export interface WarrantyCardData {
  unit: ImeiUnit;
  product?: Product | null;
  customerName?: string;
  customerPhone?: string;
  invoiceId?: string;
}

interface WarrantyCardModalProps {
  isOpen: boolean;
  shopName: string;
  data: WarrantyCardData | null;
  onClose: () => void;
  onPrintPdf: (data: WarrantyCardData) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function WarrantyCardModal({
  isOpen,
  shopName,
  data,
  onClose,
  onPrintPdf,
}: WarrantyCardModalProps) {
  const [exportingPng, setExportingPng] = useState(false);

  if (!isOpen || !data) return null;

  const { unit, product } = data;
  const isReserved = unit.status === 'reserved';
  const customerDisplay =
    (isReserved ? unit.reservedBy : data.customerName) ||
    unit.reservedBy ||
    'ລູກຄ້າໜ້າຮ້ານ';
  const phoneDisplay =
    (isReserved ? unit.reservedPhone : data.customerPhone) ||
    unit.reservedPhone ||
    '-';
  const deposit = unit.depositAmount || 0;
  const balanceDue = Math.max(0, unit.sellPrice - deposit);
  const warrantyMonths = unit.warrantyMonths ?? 12;
  const expiryText = formatWarrantyExpiry(unit.updatedAt || unit.createdAt, warrantyMonths);
  const issueDate = formatDateTime(unit.updatedAt || unit.createdAt);
  const statusMeta = getImeiStatusMeta(unit.status);
  const isUsed = unit.conditionType === 'used_trade_in';

  // Deterministic visual barcode pattern from IMEI digits
  const barcodeBars = Array.from(unit.imei).flatMap((ch, idx) => {
    const code = ch.charCodeAt(0) + idx * 7;
    return [
      { w: (code % 3) + 1, dark: true },
      { w: ((code >> 1) % 2) + 1, dark: false },
      { w: ((code >> 2) % 3) + 1, dark: true },
      { w: 1, dark: false },
    ];
  });

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const canvas = document.createElement('canvas');
      const W = 1080;
      const H = 1480;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const laoFont = "'Phetsarath OT', 'Noto Sans Lao', 'Roboto', sans-serif";
      const monoFont = "'JetBrains Mono', 'Roboto', monospace";

      // Crisp paper background
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, W, H);

      // Main card surface
      drawRoundedRect(ctx, 48, 48, W - 96, H - 96, 36);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#E2E8F0';
      ctx.stroke();

      // Top Header Banner (Logo Navy / Ocean Teal + Metallic Gold Stripe)
      ctx.save();
      drawRoundedRect(ctx, 48, 48, W - 96, 230, 36);
      ctx.clip();
      ctx.fillStyle = isReserved ? '#1A4F6D' : '#112B49';
      ctx.fillRect(48, 48, W - 96, 230);
      ctx.fillStyle = '#E3B85B';
      ctx.fillRect(48, 270, W - 96, 8);
      ctx.restore();

      // Load circular brand logo (fallback to accent rule if unavailable)
      let logoLoaded = false;
      try {
        const logoImg = new Image();
        logoImg.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          logoImg.onload = () => resolve();
          logoImg.onerror = () => reject(new Error('logo load failed'));
          logoImg.src = '/brand-logo.png';
        });
        ctx.save();
        ctx.beginPath();
        ctx.arc(150, 163, 56, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(logoImg, 94, 107, 112, 112);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(150, 163, 58, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#E3B85B';
        ctx.stroke();
        logoLoaded = true;
      } catch {
        ctx.fillStyle = isReserved ? '#54ADC6' : '#E3B85B';
        ctx.fillRect(96, 110, 8, 96);
      }

      const textX = logoLoaded ? 228 : 128;

      ctx.fillStyle = '#E3B85B';
      ctx.font = `700 44px ${laoFont}`;
      ctx.fillText(shopName, textX, 152);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 28px ${laoFont}`;
      ctx.fillText(
        isReserved
          ? 'ໃບຢັ້ງຢືນການຈອງ / ມັດຈຳເຄື່ອງ'
          : 'ໃບຮັບປະກັນສິນຄ້າຢ່າງເປັນທາງການ',
        textX,
        200
      );

      // Issue date & Ref top-right
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94A3B8';
      ctx.font = `500 22px ${laoFont}`;
      ctx.fillText(`ວັນທີອອກໃບ: ${issueDate}`, W - 96, 150);
      ctx.fillText(
        `ສະຖານະ: ${statusMeta.label}`,
        W - 96,
        196
      );
      ctx.textAlign = 'left';

      // IMEI Spotlight Block
      drawRoundedRect(ctx, 96, 320, W - 192, 230, 24);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#E2E8F0';
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = `600 22px ${laoFont}`;
      ctx.fillText('ໝາຍເລກເຄື່ອງ (IMEI / Serial Number)', 136, 368);

      ctx.fillStyle = '#112B49';
      ctx.font = `700 48px ${monoFont}`;
      ctx.fillText(unit.imei, 136, 430);

      // Draw crisp barcode strip
      let bx = 136;
      const maxBx = W - 136;
      for (const bar of barcodeBars) {
        const bw = bar.w * 4.2;
        if (bx + bw > maxBx) break;
        if (bar.dark) {
          ctx.fillStyle = '#112B49';
          ctx.fillRect(bx, 456, bw, 62);
        }
        bx += bw;
      }

      // Details Grid
      let y = 610;
      const drawRow = (label: string, value: string, valueColor = '#112B49') => {
        ctx.fillStyle = '#64748B';
        ctx.font = `500 26px ${laoFont}`;
        ctx.fillText(label, 96, y);

        ctx.textAlign = 'right';
        ctx.fillStyle = valueColor;
        ctx.font = `700 28px ${laoFont}`;
        ctx.fillText(value, W - 96, y);
        ctx.textAlign = 'left';

        ctx.strokeStyle = '#F1F5F9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(96, y + 22);
        ctx.lineTo(W - 96, y + 22);
        ctx.stroke();

        y += 66;
      };

      drawRow('ລຸ້ນສິນຄ້າ', unit.productName);
      drawRow(
        'ຄວາມຈຸ / ສີ',
        product ? `${product.storage} · ${product.color}` : '-'
      );
      drawRow(
        'ສະພາບເຄື່ອງ',
        isUsed
          ? `ມືສອງ · ແບັດ ${unit.batteryHealth ?? '-'}% · ${getConditionGradeLabel(unit.conditionGrade)}`
          : 'ເຄື່ອງໃໝ່ມືໜຶ່ງ'
      );
      drawRow('ຊື່ລູກຄ້າ', customerDisplay);
      drawRow('ເບີໂທຕິດຕໍ່', phoneDisplay);
      drawRow('ລາຄາຂາຍ', formatLAK(unit.sellPrice), '#112B49');

      if (isReserved) {
        drawRow('ຍອດເງິນມັດຈຳແລ້ວ', formatLAK(deposit), '#1A4F6D');
        drawRow('ຍອດຄ້າງຊຳລະຕອນຮັບເຄື່ອງ', formatLAK(balanceDue), '#C26A18');
        drawRow('ກຳນົດມາຮັບເຄື່ອງ', unit.reservedUntil || 'ຕາມນັດໝາຍ');
      } else {
        drawRow('ໄລຍະຮັບປະກັນ', `${warrantyMonths} ເດືອນ`, '#16A34A');
        drawRow('ວັນໝົດອາຍຸຮັບປະກັນ', expiryText, '#1A4F6D');
      }

      // Warranty / Booking Terms Box
      const boxY = Math.min(y + 18, H - 250);
      drawRoundedRect(ctx, 96, boxY, W - 192, 150, 20);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();

      ctx.fillStyle = '#334155';
      ctx.font = `700 24px ${laoFont}`;
      ctx.fillText('ເງື່ອນໄຂການຮັບປະກັນ / ການຈອງ:', 126, boxY + 44);

      ctx.fillStyle = '#475569';
      ctx.font = `400 22px ${laoFont}`;
      ctx.fillText(
        isReserved
          ? '• ກະລຸນານຳໃບຢັ້ງຢືນນີ້ມາສະແດງໃນມື້ຮັບເຄື່ອງ ແລະ ຊຳລະສ່ວນທີ່ເຫຼືອໃຫ້ຄົບຖ້ວນ.'
          : '• ກະລຸນາເກັບໃບຮັບປະກັນນີ້ໄວ້ເພື່ອກວດສອບເລກ IMEI ເມື່ອມາໃຊ້ບໍລິການເຄລມ.',
        126,
        boxY + 86
      );
      ctx.fillText(
        '• ບໍ່ຄຸ້ມຄອງກໍລະນີເຄື່ອງຕົກແຕກ, ຕົກນ້ຳ, ມີຮອຍງັດແງະ ຫຼື ດັດແປງຊອບແວ.',
        126,
        boxY + 122
      );

      // Export PNG
      const link = document.createElement('a');
      link.download = `${isReserved ? 'booking' : 'warranty'}-${unit.imei}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ໃບຮັບປະກັນ ແລະ ໃບຈອງເຄື່ອງ"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-5 w-5 text-[#22C55E] shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {isReserved ? 'ໃບຢັ້ງຢືນການຈອງ / ມັດຈຳ' : 'ໃບຮັບປະກັນສິນຄ້າ (Warranty Card)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Certificate Live Preview */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white text-slate-900 shadow-sm">
            {/* Brand Navy Banner with Gold Accent Stripe */}
            <div
              className={`px-5 py-4 text-white border-b-4 border-[#E3B85B] flex items-center justify-between gap-3 ${
                isReserved ? 'bg-[#1A4F6D]' : 'bg-[#112B49]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand-logo.png"
                  alt={shopName}
                  className="h-10 w-10 rounded-full object-cover shrink-0 ring-2 ring-[#E3B85B]/80"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#E3B85B] truncate">{shopName}</p>
                  <p className="text-[11px] text-slate-200">
                    {isReserved ? 'ໃບຢັ້ງຢືນການຈອງ / ມັດຈຳເຄື່ອງ' : 'ໃບຮັບປະກັນສິນຄ້າຢ່າງເປັນທາງການ'}
                  </p>
                </div>
              </div>
              <div className="text-right text-[11px] text-slate-300 shrink-0">
                <p>{issueDate}</p>
                <p className="font-semibold text-white">{statusMeta.label}</p>
              </div>
            </div>

            {/* IMEI & Visual Barcode Strip */}
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 space-y-2">
              <p className="text-[11px] font-semibold text-slate-500">
                ໝາຍເລກເຄື່ອງ (IMEI / Serial)
              </p>
              <p className="text-xl font-mono-num font-bold tracking-wider text-slate-900 break-all">
                {unit.imei}
              </p>
              <div className="flex items-stretch h-9 w-full overflow-hidden pt-1" aria-hidden="true">
                {barcodeBars.slice(0, 68).map((bar, i) => (
                  <div
                    key={i}
                    style={{ flexGrow: bar.w }}
                    className={bar.dark ? 'bg-slate-900' : 'bg-transparent'}
                  />
                ))}
              </div>
            </div>

            {/* Spec & Customer / Deposit / Warranty Rows */}
            <div className="px-5 py-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">ລຸ້ນສິນຄ້າ</span>
                <span className="font-bold text-slate-900 text-right">{unit.productName}</span>
              </div>
              {product && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">ຄວາມຈຸ / ສີ</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {product.storage} · {product.color}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">ສະພາບເຄື່ອງ</span>
                <span className="font-semibold text-slate-800 text-right">
                  {isUsed
                    ? `ມືສອງ · ແບັດ ${unit.batteryHealth ?? '-'}% · ${getConditionGradeLabel(unit.conditionGrade)}`
                    : 'ເຄື່ອງໃໝ່ມືໜຶ່ງ'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">ຊື່ລູກຄ້າ</span>
                <span className="font-semibold text-slate-900 text-right">{customerDisplay}</span>
              </div>
              {phoneDisplay !== '-' && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">ເບີໂທຕິດຕໍ່</span>
                  <span className="font-mono-num text-slate-800">{phoneDisplay}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 pt-2 border-t border-slate-100">
                <span className="text-slate-500">ລາຄາຂາຍ</span>
                <span className="font-bold tabular-nums text-slate-900">
                  {formatLAK(unit.sellPrice)}
                </span>
              </div>

              {isReserved ? (
                <>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">ຍອດເງິນມັດຈຳແລ້ວ</span>
                    <span className="font-bold tabular-nums text-[var(--brand-text)]">
                      {formatLAK(deposit)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">ຍອດຄ້າງຊຳລະຕອນຮັບເຄື່ອງ</span>
                    <span className="font-bold tabular-nums text-[#F97316]">
                      {formatLAK(balanceDue)}
                    </span>
                  </div>
                  {unit.reservedUntil && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">ກຳນົດມາຮັບເຄື່ອງ</span>
                      <span className="font-mono-num font-semibold text-slate-800">
                        {unit.reservedUntil}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">ໄລຍະຮັບປະກັນ</span>
                    <span className="font-bold text-[#22C55E]">{warrantyMonths} ເດືອນ</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">ໝົດອາຍຸຮັບປະກັນ</span>
                    <span className="font-mono-num font-bold text-[var(--brand-text)]">{expiryText}</span>
                  </div>
                </>
              )}

              <div className="mt-3 rounded-xl bg-slate-100 p-3 text-[11px] text-slate-600 space-y-1">
                <p className="font-bold text-slate-800">ເງື່ອນໄຂການຮັບປະກັນ / ການຈອງ:</p>
                <p>
                  {isReserved
                    ? '• ກະລຸນານຳໃບຢັ້ງຢືນນີ້ມາສະແດງໃນມື້ຮັບເຄື່ອງ ແລະ ຊຳລະສ່ວນທີ່ເຫຼືອໃຫ້ຄົບຖ້ວນ.'
                    : '• ກະລຸນາສະແດງໃບຮັບປະກັນ ຫຼື ແຈ້ງເລກ IMEI ເມື່ອມາໃຊ້ບໍລິການເຄລມ.'}
                </p>
                <p>• ບໍ່ຄຸ້ມຄອງກໍລະນີເຄື່ອງຕົກແຕກ, ຕົກນ້ຳ, ມີຮອຍງັດແງະ ຫຼື ດັດແປງຊອບແວ.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Export Actions Footer */}
        <div className="px-4 sm:px-5 py-4 pb-safe sm:pb-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 sm:gap-2.5">
          <button
            type="button"
            disabled={exportingPng}
            onClick={handleDownloadPng}
            className="min-h-[46px] min-w-0 px-2.5 sm:px-4 rounded-xl bg-[#22C55E] hover:bg-green-600 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="truncate">{exportingPng ? 'ກຳລັງສ້າງ...' : 'ດາວໂຫຼດ PNG'}</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintPdf(data)}
            className="min-h-[46px] min-w-0 px-2.5 sm:px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer"
          >
            <FileDown className="h-4 w-4 shrink-0" />
            <span className="truncate">ພິມ / ບັນທຶກ PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
}
