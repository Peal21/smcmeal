import { format } from 'date-fns';
import { YEAR_LABELS, buildMealExportData, type ExtraMeal, type Meal, type Profile } from './mealExportData';

const BATCH_COLORS = ['#1B5E20', '#0D47A1', '#4A148C', '#E65100', '#B71C1C', '#37474F'];
const BATCH_LIGHT  = ['#E8F5E9', '#E3F2FD', '#F3E5F5', '#FFF3E0', '#FFEBEE', '#ECEFF1'];

// A4 landscape printable area at 5mm page margins: 287mm x 200mm.
const PAGE_H_MM = 200;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function generateMealPdf(
  profiles: Profile[],
  meals: Meal[],
  filterGender: 'male' | 'female',
  filterYears: string[],
  selectedDate: string,
  fileName: string,
  extraMeals?: ExtraMeal[],
  isFeastDay?: boolean,
  userSpecialMap?: Map<string, string[]>,
  specialSummary?: { label: string; value: number }[],
) {
  const { batches, extraSummary, totalLunch, totalDinner, maxRows } = buildMealExportData(
    profiles, meals, filterYears, extraMeals, isFeastDay, userSpecialMap,
  );

  const bc = batches.length;
  const dateLabel   = format(new Date(selectedDate), 'dd/MM/yyyy');
  const genderLabel = filterGender === 'male' ? 'ছাত্র হোস্টেল' : 'ছাত্রী হোস্টেল';
  const totalMembers = batches.reduce((s, b) => s + b.members.length, 0);

  // ── Column widths: fixed table layout, percentages summing to exactly 100% ──
  // Serial 3.2%; each batch gets an equal share split as নাম 46% / L 13% / D 13% / বিবিধ 28%.
  // A <colgroup> + table-layout:fixed makes Chrome honour these exactly, so the
  // table always spans the full page width — never overflowing, never cut off.
  const SL_W = 3.2;
  const batchW = bc > 0 ? (100 - SL_W) / bc : 100 - SL_W;
  const colWidths: number[] = [SL_W];
  for (let i = 0; i < bc; i++) {
    colWidths.push(
      +(batchW * 0.46).toFixed(2),
      +(batchW * 0.13).toFixed(2),
      +(batchW * 0.13).toFixed(2),
      +(batchW * 0.28).toFixed(2),
    );
  }
  // Absorb rounding drift into the last column so the widths total exactly 100.
  if (colWidths.length > 1) {
    const drift = +(100 - colWidths.reduce((a, b) => a + b, 0)).toFixed(2);
    colWidths[colWidths.length - 1] = +(colWidths[colWidths.length - 1] + drift).toFixed(2);
  }
  const colgroup = `<colgroup>${colWidths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>`;

  // ── Summary chips (one compact footer band instead of a tall vertical list) ──
  const sumItems: { label: string; value: number; suffix?: string }[] = [
    { label: 'মোট সদস্য', value: totalMembers, suffix: 'জন' },
    { label: 'মোট লাঞ্চ', value: totalLunch },
    { label: 'মোট ডিনার', value: totalDinner },
    { label: 'মোট মিল', value: totalLunch + totalDinner },
    ...extraSummary.map((s) => ({ label: s.label, value: s.value, suffix: 'জন' })),
    ...(specialSummary || []).map((s) => ({ label: `⭐ ${s.label}`, value: s.value, suffix: 'জন' })),
  ];
  const sumChips = sumItems
    .map(
      (item) =>
        `<span class="chip"><span class="chip-label">${esc(item.label)}</span>` +
        `<span class="chip-val">${item.value}${item.suffix ? ' ' + esc(item.suffix) : ''}</span></span>`,
    )
    .join('');

  // ── Vertical fit: size rows + type from the row count so everything lands ──
  // on ONE A4 landscape page. Chrome (title bar + 2 header rows + summary band
  // + gaps) is reserved first; the remaining height is shared by the data rows.
  const sumRows = Math.max(1, Math.ceil(sumItems.length / 6));
  const chromeMm = 9 + 11 + sumRows * 8.5 + 5;
  const rowsBudgetMm = Math.max(60, PAGE_H_MM - chromeMm - 2);
  const rowHmm = maxRows > 0 ? Math.min(6.4, Math.max(3.6, rowsBudgetMm / maxRows)) : 6.4;
  const fontPt = Math.max(6, Math.min(8.5, rowHmm * 1.32));
  const headPt = Math.min(9.5, fontPt + 1);
  const xtrPt = Math.max(5.5, fontPt - 0.5);
  const chipPt = Math.min(8.5, fontPt + 0.5);
  const chipValPt = Math.min(9.5, fontPt + 1.5);
  const rowHpt = rowHmm * 2.83465;
  const padYpt = Math.max(0.5, (rowHpt - fontPt * 1.22) / 2);

  // ── Header rows ──────────────────────────────────────────────────────────────
  const grpEnd = (isLast: boolean) => (isLast ? '' : ' class="grp-end"');
  let hdr1 = `<th rowspan="2" class="sl-hdr grp-end">ক্র.<br>নং</th>`;
  for (let i = 0; i < bc; i++) {
    hdr1 += `<th colspan="4" class="batch-hdr${i === bc - 1 ? '' : ' grp-end'}" style="background:${BATCH_COLORS[i % BATCH_COLORS.length]}">${
      esc(YEAR_LABELS[batches[i].year] || batches[i].year)
    }</th>`;
  }

  let hdr2 = '';
  for (let i = 0; i < bc; i++) {
    const bg = BATCH_LIGHT[i % BATCH_LIGHT.length];
    const fg = BATCH_COLORS[i % BATCH_COLORS.length];
    const s  = `background:${bg};color:${fg}`;
    hdr2 += `<th style="${s}">নাম</th><th style="${s}">L</th><th style="${s}">D</th><th style="${s}"${grpEnd(i === bc - 1)}>বিবিধ</th>`;
  }

  // ── Data rows (zebra-striped, batch groups split by a stronger divider) ─────
  let body = '';
  for (let r = 0; r < maxRows; r++) {
    body += `<tr${r % 2 === 1 ? ' class="zebra"' : ''}>`;
    body += `<td class="sl grp-end">${r + 1}</td>`;
    for (let i = 0; i < bc; i++) {
      const m = batches[i].members[r];
      const end = i === bc - 1 ? '' : ' grp-end';
      body += `<td class="name">${m ? esc(m.name) : ''}</td>`;
      body += `<td class="ld">${m ? esc(m.lunch) : ''}</td>`;
      body += `<td class="ld">${m ? esc(m.dinner) : ''}</td>`;
      body += `<td class="xtr${end}">${m ? esc(m.extraText) : ''}</td>`;
    }
    body += '</tr>';
  }
  if (maxRows === 0) {
    body = `<tr><td class="sl grp-end">–</td><td colspan="${Math.max(1, bc * 4)}" style="text-align:center;padding:6mm 2mm;">কোনো তথ্য নেই</td></tr>`;
  }

  // ── Full HTML page ────────────────────────────────────────────────────────────
  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8"/>
<title>${esc(fileName)}_${selectedDate}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700&display=swap" rel="stylesheet"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: 'Noto Sans Bengali', Arial, sans-serif;
    background: #fff;
    color: #111;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  /* ── Screen preview ── */
  .sheet {
    width: 297mm;
    margin: 10mm auto;
    padding: 6mm;
    background: #fff;
    box-shadow: 0 0 10px rgba(0,0,0,.15);
  }

  /* ── Print: exact A4 landscape, one page ── */
  @media print {
    @page { size: A4 landscape; margin: 5mm; }
    body  { margin: 0; background: #fff; }
    .sheet {
      width: 100%;
      margin: 0;
      padding: 0;
      box-shadow: none;
    }
    .no-print { display: none !important; }
  }

  /* ── Title bar (single line) ── */
  .title-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6mm;
    background: #1B5E20;
    color: #fff;
    border: 1.5px solid #000;
    padding: 2.2mm 3mm;
    margin-bottom: 2mm;
  }
  .title-bar .t-left  { font-size: 11.5pt; font-weight: 700; letter-spacing: .2px; white-space: nowrap; }
  .title-bar .t-mid   { font-size: 10pt;   font-weight: 700; white-space: nowrap; }
  .title-bar .t-right { font-size: 9pt;    font-weight: 600; white-space: nowrap; }

  /* ── Main table (Excel-style grid) ── */
  .main-tbl {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    border: 1.5px solid #000;
    page-break-inside: avoid;
  }
  .main-tbl th, .main-tbl td {
    border: 0.6px solid #8a8a8a;
    padding: ${padYpt.toFixed(2)}pt 3pt;
    font-size: ${fontPt.toFixed(2)}pt;
    line-height: 1.22;
    vertical-align: middle;
    overflow: hidden;
  }
  .main-tbl thead th {
    font-size: ${headPt.toFixed(2)}pt;
    white-space: nowrap;
  }
  .main-tbl tr { page-break-inside: avoid; }
  .sl-hdr {
    background: #37474F;
    color: #fff;
    text-align: center;
    font-weight: 700;
  }
  .batch-hdr {
    color: #fff;
    text-align: center;
    font-weight: 700;
    letter-spacing: .3px;
  }
  .main-tbl thead tr:nth-child(2) th {
    font-weight: 700;
    text-align: center;
  }
  /* Stronger divider between batch groups */
  .grp-end { border-right: 1.2px solid #555 !important; }
  /* Zebra rows */
  tr.zebra td { background: #F4F6F4; }
  .sl {
    text-align: center;
    font-weight: 600;
  }
  .name {
    font-weight: 500;
    white-space: normal;
    word-break: break-word;
  }
  .ld {
    text-align: center;
    font-weight: 700;
  }
  .xtr {
    font-size: ${xtrPt.toFixed(2)}pt;
    white-space: normal;
    word-break: break-word;
  }

  /* ── Summary band (totals as chips, one compact strip) ── */
  .sum-band {
    display: flex;
    flex-wrap: wrap;
    gap: 2mm;
    align-items: stretch;
    background: #E8F5E9;
    border: 1.5px solid #1B5E20;
    padding: 2mm;
    margin-top: 2.5mm;
  }
  .chip {
    display: inline-flex;
    align-items: baseline;
    gap: 1.5mm;
    background: #fff;
    border: 1px solid #9e9e9e;
    padding: 1.2mm 2.5mm;
    font-size: ${chipPt.toFixed(2)}pt;
    white-space: nowrap;
  }
  .chip-label { color: #424242; font-weight: 600; }
  .chip-val   { color: #1B5E20; font-weight: 700; font-size: ${chipValPt.toFixed(2)}pt; }

  /* ── Footer ── */
  .foot {
    margin-top: 2mm;
    font-size: 6.5pt;
    color: #666;
    display: flex;
    justify-content: space-between;
  }

  /* ── Print button (screen only) ── */
  .print-btn {
    display: block;
    margin: 8mm auto;
    padding: 10px 30px;
    background: #1B5E20;
    color: #fff;
    border: none;
    border-radius: 6px;
    font-size: 14px;
    font-family: inherit;
    cursor: pointer;
    font-weight: 700;
  }
  .print-btn:hover { background: #2E7D32; }
</style>
</head>
<body>
<button class="print-btn no-print" onclick="window.print()">🖨️ PDF হিসেবে সেভ করুন (Print → Save as PDF)</button>
<div class="sheet">
  <div class="title-bar">
    <span class="t-left">সাতক্ষীরা মেডিকেল কলেজ ডাইনিং</span>
    <span class="t-mid">${esc(genderLabel)} • দৈনিক মিল শিট</span>
    <span class="t-right">তারিখ: ${dateLabel}</span>
  </div>

  <table class="main-tbl">
    ${colgroup}
    <thead>
      <tr>${hdr1}</tr>
      <tr>${hdr2}</tr>
    </thead>
    <tbody>${body}</tbody>
  </table>

  <div class="sum-band">${sumChips}</div>

  <div class="foot">
    <span>সাতক্ষীরা মেডিকেল কলেজ ডাইনিং — মিল শিট</span>
    <span>smcmeal.me</span>
  </div>
</div>
<button class="print-btn no-print" onclick="window.print()">🖨️ PDF হিসেবে সেভ করুন (Print → Save as PDF)</button>
<script>
  // Wait for Bengali font to load, then auto-trigger print dialog
  document.fonts.ready.then(() => {
    setTimeout(() => { window.print(); }, 800);
  });
</script>
</body>
</html>`;

  // Open in new tab and trigger print
  const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const win  = window.open(url, '_blank');
  if (!win) {
    // fallback: download html
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}_${selectedDate}.html`;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
