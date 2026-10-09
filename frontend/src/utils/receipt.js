// Builds a printable customer receipt (single or bulk collection) as a full HTML document.
// Used by ReceiptModal, which previews it and prints it through a hidden iframe.

const LABELS = {
  ta: {
    company: 'கோகுல் ஃபைனான்ஸ்',
    singleTitle: 'தவணை வசூல் ரசீது',
    bulkTitle: 'மொத்த வசூல் ரசீது',
    receiptNo: 'ரசீது எண்',
    date: 'வசூல் தேதி',
    mode: 'செலுத்தும் முறை',
    collectedBy: 'வசூலித்தவர்',
    paidBy: 'செலுத்தியவர்',
    customer: 'வாடிக்கையாளர்',
    code: 'குறியீடு',
    mobile: 'கைபேசி',
    loan: 'கடன் எண்',
    installments: 'தவணை',
    emi: 'தவணைத் தொகை',
    docCharges: 'ஆவணக் கட்டணம்',
    amount: 'தொகை',
    total: 'பெறப்பட்ட மொத்தத் தொகை',
    subtotal: 'மொத்தம்',
    cash: 'ரொக்கம்',
    upi: 'இணையவழி (UPI)',
    excess: 'கூடுதல் இருப்பிலிருந்து',
    paidStatus: 'செலுத்திய தவணைகள்',
    balance: 'நிலுவை',
    asOn: 'தேதி நிலவரப்படி',
    remarks: 'குறிப்புகள்',
    customerSignature: 'வாடிக்கையாளர் கையொப்பம்',
    staffSignature: 'வசூலித்தவர் கையொப்பம்',
    thanks: 'நன்றி!',
    cancelled: 'ரத்து செய்யப்பட்டது',
    cancelReason: 'காரணம்',
    page: 'பக்கம்',
    nominee: 'வாரிசுதாரர்',
    printedOn: 'அச்சிட்ட நேரம்',
    customers: 'வாடிக்கையாளர்கள்',
    modes: { Cash: 'ரொக்கம்', UPI: 'இணையவழி (UPI)', Split: 'ரொக்கம் + UPI', 'Excess Balance': 'கூடுதல் இருப்பு' }
  },
  en: {
    company: 'GOKUL FINANCE',
    singleTitle: 'EMI Collection Receipt',
    bulkTitle: 'Bulk Collection Receipt',
    receiptNo: 'Receipt No',
    date: 'Collection Date',
    mode: 'Payment Mode',
    collectedBy: 'Collected By',
    paidBy: 'Paid By',
    customer: 'Customer',
    code: 'Code',
    mobile: 'Mobile',
    loan: 'Loan No',
    installments: 'Inst.',
    emi: 'EMI Amount',
    docCharges: 'Document Charges',
    amount: 'Amount',
    total: 'Total Amount Received',
    subtotal: 'Subtotal',
    cash: 'Cash',
    upi: 'UPI',
    excess: 'From Excess Balance',
    paidStatus: 'Installments paid',
    balance: 'Balance due',
    asOn: 'as on',
    remarks: 'Remarks',
    customerSignature: 'Customer Signature',
    staffSignature: 'Collected By (Sign)',
    thanks: 'Thank you!',
    cancelled: 'CANCELLED',
    cancelReason: 'Reason',
    page: 'Page',
    nominee: 'Nominee',
    printedOn: 'Printed on',
    customers: 'customers',
    modes: { Cash: 'Cash', UPI: 'UPI', Split: 'Cash + UPI', 'Excess Balance': 'Excess Balance' }
  }
};

const escapeHtml = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const money = (value) =>
  '₹' + (parseFloat(value) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDateDMY = (dateStr) => {
  if (!dateStr) return '-';
  const clean = String(dateStr).split(/[T ]/)[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const todayDMY = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

// Groups receipt items: customer -> loans -> installments
const groupByCustomer = (items) => {
  const customers = [];
  const byCustomer = {};
  items.forEach(item => {
    const cKey = item.customer_id || item.customer_code;
    if (!byCustomer[cKey]) {
      byCustomer[cKey] = {
        customer_name: item.customer_name,
        customer_code: item.customer_code,
        mobile: item.mobile,
        nominee_name: item.nominee_name,
        items: [],
        loans: [],
        loanMap: {}
      };
      customers.push(byCustomer[cKey]);
    }
    const cust = byCustomer[cKey];
    cust.items.push(item);
    if (!cust.loanMap[item.loan_id]) {
      cust.loanMap[item.loan_id] = {
        loan_code: item.loan_code,
        loan_status: item.loan_status,
        installments: [],
        emi_paid: 0,
        document_charges: 0,
        amount_received: 0
      };
      cust.loans.push(cust.loanMap[item.loan_id]);
    }
    const loan = cust.loanMap[item.loan_id];
    if (item.installment_number !== null && item.installment_number !== undefined) {
      loan.installments.push(item.installment_number);
    }
    loan.emi_paid += parseFloat(item.emi_paid ?? (item.amount_received - (item.document_charges || 0))) || 0;
    loan.document_charges += parseFloat(item.document_charges || 0);
    loan.amount_received += parseFloat(item.amount_received || 0);
  });
  customers.forEach(c => {
    c.loans.forEach(l => l.installments.sort((a, b) => a - b));
    c.emi_paid = c.loans.reduce((s, l) => s + l.emi_paid, 0);
    c.document_charges = c.loans.reduce((s, l) => s + l.document_charges, 0);
    c.amount_received = c.loans.reduce((s, l) => s + l.amount_received, 0);
  });
  return customers;
};

const sumItems = (items, field) => items.reduce((s, i) => s + (parseFloat(i[field]) || 0), 0);

const renderCustomerBlock = (cust, L, { showNominee }) => {
  const loanRows = cust.loans.map(loan => {
    const status = loan.loan_status;
    const statusLine = status
      ? `<div class="sub">${L.paidStatus}: ${status.paid_installments}/${status.total_installments} · ${L.balance}: ${money(status.outstanding_amount)} (${L.asOn} ${todayDMY()})</div>`
      : '';
    return `
      <tr>
        <td>
          <strong>${escapeHtml(loan.loan_code)}</strong>
          <div class="sub">${L.installments}: ${loan.installments.map(n => '#' + n).join(', ') || '-'}</div>
          ${statusLine}
        </td>
        <td class="num">${money(loan.emi_paid)}</td>
        <td class="num">${loan.document_charges > 0 ? money(loan.document_charges) : '-'}</td>
        <td class="num"><strong>${money(loan.amount_received)}</strong></td>
      </tr>`;
  }).join('');

  return `
    <div class="customer-info">
      <div class="customer-name">${escapeHtml(cust.customer_name)}</div>
      <div class="customer-details">
        ${L.code}: ${escapeHtml(cust.customer_code)}${cust.mobile ? ` | ${L.mobile}: ${escapeHtml(cust.mobile)}` : ''}
        ${showNominee && cust.nominee_name ? `<br/>${L.nominee}: ${escapeHtml(cust.nominee_name)}` : ''}
      </div>
    </div>
    <table class="details-table">
      <thead>
        <tr>
          <th>${L.loan}</th>
          <th class="num">${L.emi}</th>
          <th class="num">${L.docCharges}</th>
          <th class="num">${L.amount}</th>
        </tr>
      </thead>
      <tbody>${loanRows}</tbody>
    </table>`;
};

const renderPage = ({ receipt, L, lang, customers, pageItems, pageLabel, isBulkLayout }) => {
  const totalReceived = sumItems(pageItems, 'amount_received');
  const totalDoc = sumItems(pageItems, 'document_charges');
  const totalEmi = Math.max(0, totalReceived - totalDoc);
  const totalCash = sumItems(pageItems, 'amount_cash');
  const totalUpi = sumItems(pageItems, 'amount_upi');
  const totalExcess = sumItems(pageItems, 'amount_excess');
  const modeLabel = (L.modes && L.modes[receipt.payment_mode]) || receipt.payment_mode || '-';
  const title = receipt.is_bulk && isBulkLayout ? L.bulkTitle : L.singleTitle;

  const splitParts = [];
  if (totalCash > 0) splitParts.push(`${L.cash}: ${money(totalCash)}`);
  if (totalUpi > 0) splitParts.push(`${L.upi}: ${money(totalUpi)}`);
  if (totalExcess > 0) splitParts.push(`${L.excess}: ${money(totalExcess)}`);

  return `
  <div class="receipt-card">
    ${receipt.is_cancelled ? `<div class="cancelled-banner">${L.cancelled}${receipt.cancel_reason ? ` — ${L.cancelReason}: ${escapeHtml(receipt.cancel_reason)}` : ''}</div>` : ''}
    <div class="header">
      <h2>${L.company}</h2>
      <p>${title}${pageLabel ? ` · ${pageLabel}` : ''}</p>
    </div>

    <div class="meta-grid">
      <div class="meta-item"><span>${L.receiptNo}</span><strong>${escapeHtml(receipt.receipt_no)}</strong></div>
      <div class="meta-item"><span>${L.date}</span><strong>${formatDateDMY(receipt.payment_date)}</strong></div>
      <div class="meta-item"><span>${L.mode}</span><strong>${escapeHtml(modeLabel)}</strong></div>
      <div class="meta-item"><span>${L.collectedBy}</span><strong>${escapeHtml(receipt.collector_name || '-')}</strong></div>
      ${receipt.paid_by_nominee_name ? `<div class="meta-item full"><span>${L.paidBy}</span><strong>${escapeHtml(receipt.paid_by_nominee_name)}</strong></div>` : ''}
    </div>

    ${customers.map(c => renderCustomerBlock(c, L, { showNominee: !receipt.paid_by_nominee_name })).join('<div class="spacer"></div>')}

    <table class="totals-table">
      ${totalDoc > 0 ? `
      <tr><td>${L.emi}</td><td class="num">${money(totalEmi)}</td></tr>
      <tr><td>${L.docCharges}</td><td class="num">${money(totalDoc)}</td></tr>` : ''}
      <tr class="grand"><td>${L.total}</td><td class="num">${money(totalReceived)}</td></tr>
      ${splitParts.length > 1 || totalExcess > 0 ? `<tr><td colspan="2" class="split">${splitParts.join(' · ')}</td></tr>` : ''}
    </table>

    ${receipt.remarks ? `<div class="remarks"><strong>${L.remarks}:</strong> ${escapeHtml(receipt.remarks)}</div>` : ''}

    <div class="signature-section">
      <div class="sig-box"><div class="sig-line">${L.customerSignature}</div></div>
      <div class="sig-box"><div class="sig-line">${L.staffSignature}</div></div>
    </div>

    <div class="footer">
      ${L.thanks}<br/>
      <span>${L.printedOn}: ${todayDMY()} ${new Date().toLocaleTimeString(lang === 'ta' ? 'ta-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
    </div>
  </div>`;
};

/**
 * @param {object} receipt  Receipt data from GET /collections/receipt
 * @param {object} options  { lang: 'ta'|'en', perCustomer: boolean }
 * @returns {string} complete HTML document
 */
export function buildReceiptHtml(receipt, { lang = 'ta', perCustomer = false } = {}) {
  const L = LABELS[lang] || LABELS.en;
  const items = receipt.items || [];
  const customers = groupByCustomer(items);

  let pages;
  if (perCustomer && customers.length > 1) {
    pages = customers.map((cust, idx) => {
      return renderPage({
        receipt,
        L,
        lang,
        customers: [cust],
        pageItems: cust.items,
        pageLabel: `${L.page} ${idx + 1}/${customers.length}`,
        isBulkLayout: false
      });
    });
  } else {
    pages = [renderPage({ receipt, L, lang, customers, pageItems: items, pageLabel: '', isBulkLayout: true })];
  }

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(L.receiptNo)} ${escapeHtml(receipt.receipt_no)}</title>
  <style>
    @page { margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', 'Noto Sans Tamil', Tahoma, Geneva, Verdana, sans-serif;
      margin: 0;
      padding: 16px;
      color: #1e293b;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt-card {
      max-width: 460px;
      margin: 0 auto 24px auto;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 18px;
      position: relative;
      page-break-after: always;
      break-after: page;
    }
    .receipt-card:last-child { page-break-after: auto; break-after: auto; margin-bottom: 0; }
    .cancelled-banner {
      background: #fee2e2;
      color: #b91c1c;
      border: 1px solid #fca5a5;
      text-align: center;
      font-weight: 700;
      font-size: 13px;
      padding: 6px;
      border-radius: 4px;
      margin-bottom: 10px;
      letter-spacing: 0.5px;
    }
    .header { text-align: center; margin-bottom: 14px; border-bottom: 2px dashed #cbd5e1; padding-bottom: 10px; }
    .header h2 { margin: 0; color: #1d4ed8; font-size: 20px; font-weight: 700; letter-spacing: 0.5px; }
    .header p { margin: 4px 0 0 0; font-size: 12px; color: #64748b; font-weight: 600; }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px 12px;
      font-size: 12px;
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid #e2e8f0;
    }
    .meta-item.full { grid-column: 1 / -1; }
    .meta-item span { display: block; color: #64748b; font-size: 10px; text-transform: uppercase; font-weight: 600; margin-bottom: 2px; }
    .meta-item strong { color: #0f172a; font-size: 13px; word-break: break-all; }
    .customer-info { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; margin-bottom: 6px; }
    .customer-name { font-weight: 700; color: #0f172a; font-size: 14px; }
    .customer-details { margin-top: 2px; font-size: 11.5px; color: #475569; }
    .details-table, .totals-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .details-table th {
      text-align: left; color: #64748b; font-weight: 600; padding: 5px 0;
      border-bottom: 1px solid #cbd5e1; font-size: 10.5px; text-transform: uppercase;
    }
    .details-table td { padding: 6px 0; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; padding-left: 6px !important; }
    .sub { font-size: 10.5px; color: #64748b; margin-top: 2px; }
    .spacer { height: 10px; }
    .totals-table { margin-top: 10px; }
    .totals-table td { padding: 4px 0; }
    .totals-table .grand td { font-weight: 700; color: #0f172a; font-size: 15px; border-top: 2px solid #0f172a; padding-top: 8px; }
    .totals-table .split { font-size: 11px; color: #475569; text-align: right; }
    .remarks { font-size: 12px; color: #475569; margin-top: 10px; background: #f8fafc; padding: 6px 8px; border-radius: 4px; border: 1px solid #e2e8f0; }
    .signature-section { margin-top: 34px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; font-size: 11.5px; }
    .sig-box { text-align: center; }
    .sig-line { border-top: 1px dashed #94a3b8; padding-top: 5px; color: #64748b; font-weight: 500; }
    .footer { margin-top: 18px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #f1f5f9; padding-top: 8px; }
    @media print {
      body { padding: 0; }
      .receipt-card { border: none; padding: 4px; max-width: 100%; margin: 0; }
    }
  </style>
</head>
<body>
  ${pages.join('\n')}
</body>
</html>`;
}
