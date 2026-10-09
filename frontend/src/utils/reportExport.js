// Report export helpers: Print, Download PDF and Export Excel (.xlsx).
//
// A "report" object describes what to export:
// {
//   title:     'Collection Report',
//   fileBase:  'Collection_Report_2026-10-09',          // file name without extension
//   meta:      [['Period', '01/10/2026 - 09/10/2026'], ['Loan Type', 'All'], ...],
//   columns:   [{ header: 'Name', type: 'text' | 'number' | 'money' | 'date', width: 20, sum: true }],
//   rows:      [[value, value, ...], ...],                 // raw values (numbers stay numbers)
//   summary:   [['Total Collected', 12345.5, 'money'], ...] // optional summary boxes
// }
// The heavy libraries (jsPDF, html2canvas, write-excel-file) are loaded only when an export runs.

const COMPANY_NAME = 'GOKUL FINANCE';

const escapeHtml = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const toNumber = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

export const formatMoney = (v) =>
  toNumber(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 'YYYY-MM-DD...' -> 'DD/MM/YYYY'
export const formatDateDMY = (value) => {
  if (!value) return '';
  const clean = String(value).split(/[T ]/)[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return String(value);
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const formatCell = (value, type) => {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'money') return formatMoney(value);
  if (type === 'number') return toNumber(value).toLocaleString('en-IN');
  if (type === 'date') return formatDateDMY(value);
  return String(value);
};

const computeTotals = (report) => {
  const hasSum = report.columns.some(c => c.sum);
  if (!hasSum || report.rows.length === 0) return null;
  return report.columns.map((col, idx) =>
    col.sum ? report.rows.reduce((s, r) => s + toNumber(r[idx]), 0) : null
  );
};

const generatedOn = () => {
  const d = new Date();
  return `${formatDateDMY(d.toISOString().slice(0, 10))} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
};

const REPORT_CSS = `
  * { box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', 'Noto Sans Tamil', Arial, sans-serif;
    color: #0f172a; margin: 0; padding: 0; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .rpt-page { padding: 18px 22px; background: #fff; }
  .rpt-header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #1d4ed8; padding-bottom: 8px; margin-bottom: 10px; }
  .rpt-company { font-size: 18px; font-weight: 800; color: #1d4ed8; letter-spacing: 0.5px; }
  .rpt-title { font-size: 14px; font-weight: 700; margin-top: 2px; }
  .rpt-generated { font-size: 10px; color: #475569; text-align: right; }
  .rpt-meta { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 10.5px; color: #334155; margin-bottom: 10px; }
  .rpt-meta strong { color: #0f172a; }
  .rpt-summary { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .rpt-summary div { border: 1px solid #cbd5e1; border-radius: 4px; padding: 5px 10px; font-size: 10px; color: #475569; }
  .rpt-summary strong { display: block; font-size: 13px; color: #0f172a; }
  table.rpt-table { width: 100%; border-collapse: collapse; font-size: 10px; table-layout: fixed; }
  .rpt-table th { background: #1e3a8a; color: #fff; text-align: left; padding: 5px 6px; font-weight: 600; border: 1px solid #1e3a8a; }
  .rpt-table td { padding: 4px 6px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
  .rpt-table tbody tr:nth-child(even) td { background: #f8fafc; }
  .rpt-table .num { text-align: right; font-variant-numeric: tabular-nums; }
  .rpt-table td.num { white-space: nowrap; }
  .rpt-table .nowrap { white-space: nowrap; overflow: hidden; }
  .rpt-table tr.rpt-total td { font-weight: 700; background: #e0e7ff !important; border-top: 2px solid #1e3a8a; }
  .rpt-footer { margin-top: 8px; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; }
  .rpt-empty { padding: 20px; text-align: center; color: #64748b; font-size: 12px; }
  @page { size: A4 landscape; margin: 10mm; }
  @media print {
    .rpt-page { padding: 0; }
    .rpt-table thead { display: table-header-group; }
    .rpt-table tr { page-break-inside: avoid; }
  }
`;

const renderHeader = (report) => `
  <div class="rpt-header">
    <div>
      <div class="rpt-company">${COMPANY_NAME}</div>
      <div class="rpt-title">${escapeHtml(report.title)}</div>
    </div>
    <div class="rpt-generated">${escapeHtml(report.generatedLabel || 'Generated on')}: ${generatedOn()}</div>
  </div>
  ${report.meta && report.meta.length ? `<div class="rpt-meta">${report.meta.map(([k, v]) => `<span><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</span>`).join('')}</div>` : ''}
  ${report.summary && report.summary.length ? `<div class="rpt-summary">${report.summary.map(([label, value, type]) => `<div>${escapeHtml(label)}<strong>${type === 'money' ? '₹' + formatMoney(value) : escapeHtml(value)}</strong></div>`).join('')}</div>` : ''}
`;

const cellClass = (c) => {
  if (c.type === 'money' || c.type === 'number') return 'num';
  if (c.type === 'date' || c.nowrap) return 'nowrap';
  return '';
};

// Fixed column widths (proportional to each column's `width`) keep the layout identical on every PDF page
const renderColGroup = (report) => {
  const total = report.columns.reduce((s, c) => s + (c.width || 14), 0);
  return `<colgroup>${report.columns.map(c => `<col style="width:${(((c.width || 14) / total) * 100).toFixed(2)}%">`).join('')}</colgroup>`;
};

const renderTableHead = (report) =>
  `${renderColGroup(report)}<thead><tr>${report.columns.map(c => `<th class="${c.type === 'money' || c.type === 'number' ? 'num' : ''}">${escapeHtml(c.header)}</th>`).join('')}</tr></thead>`;

const renderRow = (report, row) =>
  `<tr>${report.columns.map((c, i) => `<td class="${cellClass(c)}">${escapeHtml(formatCell(row[i], c.type))}</td>`).join('')}</tr>`;

const renderTotalRow = (report, totals, label) => {
  if (!totals) return '';
  // The "Total" label spans all columns before the first summed column
  const firstSum = Math.max(1, totals.findIndex(v => v !== null));
  const cells = [`<td colspan="${firstSum}">${escapeHtml(label)}</td>`];
  for (let i = firstSum; i < report.columns.length; i++) {
    const c = report.columns[i];
    cells.push(totals[i] === null ? '<td></td>' : `<td class="num">${escapeHtml(formatCell(totals[i], c.type))}</td>`);
  }
  return `<tr class="rpt-total">${cells.join('')}</tr>`;
};

/** Full HTML document for printing (the browser repeats the table header on each page). */
export function buildReportHtml(report) {
  const totals = computeTotals(report);
  const body = report.rows.length === 0
    ? `<div class="rpt-empty">${escapeHtml(report.emptyLabel || 'No records found')}</div>`
    : `<table class="rpt-table">${renderTableHead(report)}<tbody>${report.rows.map(r => renderRow(report, r)).join('')}${renderTotalRow(report, totals, report.totalLabel || 'Total')}</tbody></table>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(report.fileBase || report.title)}</title>
  <style>${REPORT_CSS}</style>
</head>
<body>
  <div class="rpt-page">
    ${renderHeader(report)}
    ${body}
    <div class="rpt-footer"><span>${escapeHtml(report.recordsLabel || 'Records')}: ${report.rows.length}</span><span>${COMPANY_NAME}</span></div>
  </div>
</body>
</html>`;
}

/** Prints the report through a hidden iframe (the user can also choose "Save as PDF" there). */
export function printReport(report) {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        resolve();
      }, 1000);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } finally {
        cleanup();
      }
    };
    iframe.srcdoc = buildReportHtml(report);
  });
}

/**
 * Creates an A4 landscape PDF and downloads it.
 * The report is rendered by the browser (so Tamil text displays correctly) and split into pages
 * by measuring row heights, so no row is cut between pages. The table header repeats on every page.
 */
export async function downloadReportPdf(report) {
  const [{ jsPDF }, html2canvasModule] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const html2canvas = html2canvasModule.default || html2canvasModule;

  // A4 landscape at 96 dpi (CSS pixels)
  const PAGE_W = 1123;
  const PAGE_H = 794;
  const PADDING = 30;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-20000px';
  host.style.top = '0';
  host.style.width = `${PAGE_W}px`;
  host.style.background = '#fff';
  host.innerHTML = `<style>${REPORT_CSS} .rpt-page{padding:${PADDING}px; width:${PAGE_W}px;}</style>`;
  document.body.appendChild(host);

  const totals = computeTotals(report);
  const totalRowHtml = renderTotalRow(report, totals, report.totalLabel || 'Total');
  const rowHtml = report.rows.map(r => renderRow(report, r));
  if (totalRowHtml) rowHtml.push(totalRowHtml);

  try {
    // 1. Measure header, table header and each row height
    const measure = document.createElement('div');
    measure.className = 'rpt-page';
    measure.innerHTML = `${renderHeader(report)}<table class="rpt-table">${renderTableHead(report)}<tbody>${rowHtml.join('')}</tbody></table><div class="rpt-footer"><span>x</span></div>`;
    host.appendChild(measure);

    const headerBlockHeight = measure.querySelector('.rpt-table').offsetTop - measure.offsetTop;
    const theadHeight = measure.querySelector('.rpt-table thead').offsetHeight;
    const footerHeight = measure.querySelector('.rpt-footer').offsetHeight + 12;
    const rowHeights = Array.from(measure.querySelectorAll('.rpt-table tbody tr')).map(tr => tr.offsetHeight);
    host.removeChild(measure);

    // 2. Split rows into pages (first page has the report header, others only the table header)
    const pages = [];
    let current = [];
    let used = headerBlockHeight + theadHeight;
    const limit = PAGE_H - PADDING - footerHeight;
    rowHeights.forEach((h, idx) => {
      if (current.length > 0 && used + h > limit) {
        pages.push(current);
        current = [];
        used = PADDING + theadHeight;
      }
      current.push(idx);
      used += h;
    });
    if (current.length > 0 || pages.length === 0) pages.push(current);

    // 3. Render every page to an image and add it to the PDF
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let p = 0; p < pages.length; p++) {
      const pageEl = document.createElement('div');
      pageEl.className = 'rpt-page';
      pageEl.style.height = `${PAGE_H}px`;
      pageEl.style.position = 'relative';
      const bodyRows = pages[p].map(i => rowHtml[i]).join('');
      const tableHtml = report.rows.length === 0
        ? `<div class="rpt-empty">${escapeHtml(report.emptyLabel || 'No records found')}</div>`
        : `<table class="rpt-table">${renderTableHead(report)}<tbody>${bodyRows}</tbody></table>`;
      pageEl.innerHTML = `${p === 0 ? renderHeader(report) : `<div class="rpt-title" style="margin-bottom:6px;">${escapeHtml(report.title)}</div>`}
        ${tableHtml}
        <div class="rpt-footer" style="position:absolute; left:${PADDING}px; right:${PADDING}px; bottom:${PADDING - 10}px;">
          <span>${escapeHtml(report.recordsLabel || 'Records')}: ${report.rows.length} · ${COMPANY_NAME}</span>
          <span>${escapeHtml(report.pageLabel || 'Page')} ${p + 1} / ${pages.length}</span>
        </div>`;
      host.appendChild(pageEl);

      const canvas = await html2canvas(pageEl, { scale: 1.6, backgroundColor: '#ffffff', logging: false, width: PAGE_W, height: PAGE_H });
      const img = canvas.toDataURL('image/jpeg', 0.8);
      if (p > 0) pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, 0, pdfW, pdfH);
      host.removeChild(pageEl);
    }

    pdf.save(`${report.fileBase || 'report'}.pdf`);
  } finally {
    if (host.parentNode) host.parentNode.removeChild(host);
  }
}

/** Exports the report as a real Excel (.xlsx) file with a title block, bold headers and a totals row. */
export async function exportReportExcel(report) {
  const mod = await import('write-excel-file/browser');
  const writeXlsxFile = mod.default || mod;

  const colCount = report.columns.length;
  const titleRow = (value, extra = {}) => [{ value: String(value), columnSpan: colCount, ...extra }, ...Array(colCount - 1).fill(null)];

  const data = [];
  data.push(titleRow(COMPANY_NAME, { fontWeight: 'bold', fontSize: 14 }));
  data.push(titleRow(report.title, { fontWeight: 'bold', fontSize: 12 }));
  (report.meta || []).forEach(([k, v]) => data.push(titleRow(`${k}: ${v}`)));
  data.push(titleRow(`${report.generatedLabel || 'Generated on'}: ${generatedOn()}`));
  (report.summary || []).forEach(([label, value, type]) =>
    data.push(titleRow(`${label}: ${type === 'money' ? '₹' + formatMoney(value) : value}`, { fontWeight: 'bold' }))
  );
  data.push(Array(colCount).fill(null).map(() => ({ value: '' })));

  // Header row
  data.push(report.columns.map(c => ({
    value: String(c.header),
    fontWeight: 'bold',
    backgroundColor: '#1E3A8A',
    textColor: '#FFFFFF',
    align: c.type === 'money' || c.type === 'number' ? 'right' : 'left'
  })));

  // Data rows
  report.rows.forEach(row => {
    data.push(report.columns.map((c, i) => {
      const v = row[i];
      if (v === null || v === undefined || v === '') return null;
      if (c.type === 'money') return { value: toNumber(v), type: Number, format: '#,##0.00' };
      if (c.type === 'number') return { value: toNumber(v), type: Number, format: '0' };
      if (c.type === 'date') return { value: formatDateDMY(v), type: String };
      return { value: String(v), type: String };
    }));
  });

  // Totals row
  const totals = computeTotals(report);
  if (totals) {
    data.push(report.columns.map((c, i) => {
      if (i === 0) return { value: report.totalLabel || 'Total', fontWeight: 'bold' };
      if (totals[i] === null) return null;
      return { value: totals[i], type: Number, format: c.type === 'money' ? '#,##0.00' : '0', fontWeight: 'bold' };
    }));
  }

  const headerRowIndex = data.findIndex(r => r[0] && r[0].backgroundColor === '#1E3A8A');

  await writeXlsxFile(data, {
    sheet: (report.sheetName || 'Report').slice(0, 31),
    columns: report.columns.map(c => ({ width: c.width || 14 })),
    orientation: 'landscape',
    stickyRowsCount: headerRowIndex + 1
  }, { fontFamily: 'Calibri', fontSize: 11 }).toFile(`${report.fileBase || 'report'}.xlsx`);
}
