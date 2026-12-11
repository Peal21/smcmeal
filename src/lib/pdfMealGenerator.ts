import { format } from 'date-fns';
import { YEAR_LABELS, buildMealExportData, type ExtraMeal, type Meal, type Profile } from './mealExportData';

const BATCH_COLORS = ['#1B5E20', '#0D47A1', '#4A148C', '#E65100', '#B71C1C', '#37474F'];
// Light tints of the same batches (Excel BATCH_LIGHT) — zebra rows + sub-header.
const BATCH_LIGHT = ['#E8F5E9', '#E3F2FD', '#F3E5F5', '#FFF3E0', '#FFEBEE', '#ECEFF1'];

// Phone-screen page: 390 x 844 CSS px (iPhone 14 point size), portrait.
// Margins live inside the sheet (10px top/bottom, 12px sides) so the
// printable area is exactly one phone screen — screenshot-friendly.
const PAGE_W_PX = 390;
const PAGE_H_PX = 844;
const PAD_X_PX = 12;
const PAD_Y_PX = 10;
const CONTENT_W_PX = PAGE_W_PX - PAD_X_PX * 2; // 366
const CONTENT_H_PX = PAGE_H_PX - PAD_Y_PX * 2; // 824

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
  const { batches, extraSummary, totalLunch, totalDinner } = buildMealExportData(
    profiles, meals, filterYears, extraMeals, isFeastDay, userSpecialMap,
  );

  const bc = batches.length;
  const dateLabel   = format(new Date(selectedDate), 'dd/MM/yyyy');
  const genderLabel = filterGender === 'male' ? 'ছাত্র হোস্টেল' : 'ছাত্রী হোস্টেল';
  const totalMembers = batches.reduce((s, b) => s + b.members.length, 0);

  // ── Column widths: Excel's 6 columns, fixed layout, exactly 100% ──
  // ক্র. 7% / নাম 37% / L 7% / D 7% / এক্সট্রা আইটেম 19% / বিবিধ 23%.
  // Batches are STACKED vertically (one band + sub-header + rows per
  // batch) instead of side-by-side, so the sheet fits a 390px-wide page
  // with no overflow, no cut-off columns.
  const colWidths = [7, 37, 7, 7, 19, 23];
  const colgroup = `<colgroup>${colWidths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>`;

  // ── Summary: Excel-style YELLOW total rows (same values as the .xlsx) ──
  // Total Lunch (incl. Extra) / Total Dinner (incl. Extra) / Total Meal
  // Count, then one row per extra item and per special item.
  const sumItems: { label: string; value: number }[] = [
    { label: 'Total Lunch (incl. Extra)', value: totalLunch },
    { label: 'Total Dinner (incl. Extra)', value: totalDinner },
    { label: 'Total Meal Count', value: totalLunch + totalDinner },
    ...extraSummary.map((s) => ({ label: s.label, value: s.value })),
    ...(specialSummary || []).map((s) => ({ label: `⭐ ${s.label}`, value: s.value })),
  ];

  // ── Vertical fit: size rows + type from the member count so everything ──
  // lands on ONE 390x844 phone page. Chrome (title 32 + date row 20 +
  // batch bands + yellow total rows + footer 12 + gaps 17 + 10px safety)
  // is reserved first; the remaining height is shared by the member rows
  // AND one sub-header row per batch. In extreme cases (many members +
  // many summary rows) the bands / total rows squeeze a little so the
  // sheet still fits one page.
  let bandHpx = 20;
  let sumRowHpx = sumItems.length > 8 ? 14 : 16;
  let chromePx = 91 + bc * bandHpx + sumItems.length * sumRowHpx;
  const rowUnits = totalMembers + bc;
  let rowsBudgetPx = Math.max(100, CONTENT_H_PX - chromePx);
  if (totalMembers > 0 && rowsBudgetPx / rowUnits < 9.5) {
    bandHpx = 18;
    sumRowHpx = 13;
    chromePx = 91 + bc * bandHpx + sumItems.length * sumRowHpx;
    rowsBudgetPx = Math.max(100, CONTENT_H_PX - chromePx);
  }
  const rowHpx = totalMembers > 0
    ? Math.min(28, Math.max(9.5, rowsBudgetPx / rowUnits))
    : 28;
  const fontPx = Math.max(7.5, Math.min(12.5, rowHpx * 0.68));
  const headPx = Math.min(9.5, fontPx + 0.5);
  const xtrPx = Math.max(7, fontPx - 0.5);
  const bandPx = Math.min(11, fontPx + 1.5);
  const padYpx = Math.max(0.2, (rowHpx - fontPx * 1.2) / 2);

  // Yellow total rows (label 77% / value 23% — aligned with the main table).
  const sumRowsHtml = sumItems
    .map(
      (s) =>
        `<tr style="height:${sumRowHpx.toFixed(1)}px"><td class="sum-label">${esc(s.label)}</td>` +
        `<td class="sum-val">${s.value}</td></tr>`,
    )
    .join('');

  // ── Table body: one band + sub-header + rows per batch ───────────────
  // (serial restarts per batch — mirrors the Excel sheet's batch sections).
  // এক্সট্রা আইটেম = গরু/খাসি (m.extraItemText), বিবিধ = ডিম/স্পেশাল
  // (m.otherExtraText) — the two Excel columns, split back apart.
  const subHeads = ['ক্র.', 'নাম', 'L', 'D', 'এক্সট্রা আইটেম', 'বিবিধ'];
  let body = '';
  for (let i = 0; i < bc; i++) {
    const batch = batches[i];
    const bg = BATCH_COLORS[i % BATCH_COLORS.length];
    const light = BATCH_LIGHT[i % BATCH_LIGHT.length];
    body += `<tr class="batch-band"><th colspan="6" style="background:${bg}">${esc(
      YEAR_LABELS[batch.year] || batch.year,
    )}</th></tr>`;
    body += `<tr class="sub-head">${subHeads
      .map((h) => `<th style="background:${light};color:${bg}">${h}</th>`)
      .join('')}</tr>`;
    batch.members.forEach((m, r) => {
      body += `<tr${r % 2 === 0 ? ` class="zebra${i % BATCH_LIGHT.length}"` : ''}>`;
      body += `<td class="sl">${r + 1}</td>`;
      body += `<td class="name">${esc(m.name)}</td>`;
      body += `<td class="ld">${esc(m.lunch)}</td>`;
      body += `<td class="ld">${esc(m.dinner)}</td>`;
      body += `<td class="xtr">${esc(m.extraItemText)}</td>`;
      body += `<td class="xtr">${esc(m.otherExtraText)}</td>`;
      body += '</tr>';
    });
  }
  if (totalMembers === 0) {
    body = `<tr><td colspan="6" style="text-align:center;padding:10px 4px;">কোনো তথ্য নেই</td></tr>`;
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
    background: #e5e5e5;
    color: #111;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  /* ── Screen preview: phone-width sheet, centred ── */
  .sheet {
    width: ${PAGE_W_PX}px;
    min-height: ${PAGE_H_PX}px;
    margin: 10px auto;
    padding: ${PAD_Y_PX}px ${PAD_X_PX}px;
    background: #fff;
    box-shadow: 0 0 12px rgba(0,0,0,.25);
  }

  /* ── Print: exact phone-screen page, one page ── */
  @media print {
    @page { size: ${PAGE_W_PX}px ${PAGE_H_PX}px; margin: 0; }
    body  { margin: 0; background: #fff; }
    .sheet {
      width: 100%;
      min-height: auto;
      margin: 0;
      padding: ${PAD_Y_PX}px ${PAD_X_PX}px;
      box-shadow: none;
    }
    .no-print { display: none !important; }
  }

  /* ── Title bar (Excel row 1: dark green, college + hostel) ── */
  .title-bar {
    background: #1B5E20;
    color: #fff;
    border: 1.5px solid #000;
    padding: 6px 8px;
    text-align: center;
  }
  .title-bar .t-name { font-size: 14px; font-weight: 700; letter-spacing: .2px; line-height: 1.35; }

  /* ── Date row (Excel row 2: light green, dark-green bold text) ── */
  .date-row {
    background: #E8F5E9;
    color: #1B5E20;
    border: 1.5px solid #000;
    border-top: none;
    padding: 4px 6px;
    margin-bottom: 6px;
    text-align: center;
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1.3;
  }

  /* ── Main table (Excel-style grid, phone-narrow) ── */
  .main-tbl {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    border: 1.5px solid #000;
    page-break-inside: avoid;
  }
  .main-tbl th, .main-tbl td {
    border: 0.6px solid #8a8a8a;
    padding: ${padYpx.toFixed(2)}px 3px;
    font-size: ${fontPx.toFixed(2)}px;
    line-height: 1.2;
    vertical-align: middle;
    overflow: hidden;
  }
  /* Sub-header row (Excel row 4): batch tint + batch-colour text, set inline */
  .sub-head th {
    font-size: ${headPx.toFixed(2)}px;
    font-weight: 700;
    text-align: center;
    white-space: nowrap;
  }
  .main-tbl tr { page-break-inside: avoid; }
  /* Batch band: full-width coloured strip per batch */
  .batch-band th {
    color: #fff;
    text-align: left;
    font-size: ${bandPx.toFixed(2)}px;
    font-weight: 700;
    letter-spacing: .3px;
    padding: 3px 6px;
  }
  /* Zebra rows: each batch's own light tint (Excel BATCH_LIGHT) */
  tr.zebra0 td { background: #E8F5E9; }
  tr.zebra1 td { background: #E3F2FD; }
  tr.zebra2 td { background: #F3E5F5; }
  tr.zebra3 td { background: #FFF3E0; }
  tr.zebra4 td { background: #FFEBEE; }
  tr.zebra5 td { background: #ECEFF1; }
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
    font-size: ${xtrPx.toFixed(2)}px;
    white-space: normal;
    word-break: break-word;
  }

  /* ── Summary: Excel-style YELLOW total rows ── */
  .sum-tbl {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    border: 1.5px solid #000;
    margin-top: 6px;
    page-break-inside: avoid;
  }
  .sum-tbl td {
    background: #FFF9C4;
    border: 0.6px solid #8a8a8a;
    font-weight: 700;
    padding: 2px 6px;
    line-height: 1.2;
    vertical-align: middle;
    overflow: hidden;
  }
  .sum-label { font-size: 9px; text-align: left; }
  .sum-val   { font-size: 10px; text-align: center; }

  /* ── Footer ── */
  .foot {
    margin-top: 5px;
    font-size: 7px;
    color: #666;
    display: flex;
    justify-content: space-between;
  }

  /* ── Print button (screen only) ── */
  .print-btn {
    display: block;
    margin: 8px auto;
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
    <div class="t-name">সাতক্ষীরা মেডিকেল কলেজ ডাইনিং (${esc(genderLabel)})</div>
  </div>
  <div class="date-row">তারিখ - ${dateLabel}</div>

  <table class="main-tbl">
    ${colgroup}
    <tbody>${body}</tbody>
  </table>

  <table class="sum-tbl">
    <colgroup><col style="width:77%"><col style="width:23%"></colgroup>
    <tbody>${sumRowsHtml}</tbody>
  </table>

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
