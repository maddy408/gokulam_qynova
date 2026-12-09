import { initOfflineDb, STORES, getMeta, setMeta, getActiveUserId } from './offlineDb.js';

let hydrationPromise = null;

const UNRESOLVED_PROJECTION_STATUSES = new Set(['persisted', 'pending', 'sending', 'paused']);

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function shortTxId(clientTxId) {
  return String(clientTxId || '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 6)
    .toUpperCase() || '000000';
}

export function provisionalReceiptNumberFor(entityType, clientTxId) {
  const prefix =
    entityType === 'bulk_collection'
      ? 'OFFLINE-BULK-'
      : entityType === 'customer'
        ? 'OFFLINE-CUST-'
        : entityType === 'loan'
          ? 'OFFLINE-LN-'
          : 'OFFLINE-RCT-';
  return `${prefix}${shortTxId(clientTxId)}`;
}

/**
 * Pure, non-destructive financial projection engine:
 * Authoritative Cached Server Data + Unresolved Pending Queue = Local Provisional Projection.
 * Never mutates input arrays/objects or original queue payloads.
 */
export function projectOfflineFinancialState({
  loans = [],
  schedules = [],
  customers = [],
  bulkSummaries = [],
  queueItems = [],
  collectorName = 'Offline Agent',
}) {
  const loanMap = new Map();
  for (const l of loans) {
    loanMap.set(Number(l.id), { ...l, excess_balance: Number(l.excess_balance || 0) });
  }

  const schedMap = new Map();
  const schedsByLoan = new Map();
  for (const s of schedules) {
    const copy = {
      ...s,
      amount_due: Number(s.amount_due || 0),
      amount_paid: Number(s.amount_paid || 0),
    };
    schedMap.set(Number(copy.id), copy);
    const lid = Number(copy.loan_id);
    if (!schedsByLoan.has(lid)) schedsByLoan.set(lid, []);
    schedsByLoan.get(lid).push(copy);
  }

  const customerMap = new Map();
  for (const c of customers) {
    customerMap.set(Number(c.id), c);
    customerMap.set(String(c.id), c);
  }
  for (const item of queueItems) {
    if (item?.entity_type === 'customer' && UNRESOLVED_PROJECTION_STATUSES.has(item.status)) {
      const provId = `provisional:${item.client_tx_id}`;
      customerMap.set(provId, {
        id: provId,
        customer_code: provisionalReceiptNumberFor('customer', item.client_tx_id),
        ...(item.payload || {}),
      });
    }
  }

  const sortedQueue = [...queueItems]
    .filter((item) => UNRESOLVED_PROJECTION_STATUSES.has(item?.status))
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

  const projectedCollectionsByLoan = new Map();
  const projectedBulkSummaries = [...bulkSummaries];
  const appliedTxIds = new Set();

  for (const item of sortedQueue) {
    if (!item?.client_tx_id || appliedTxIds.has(item.client_tx_id)) continue;
    const payload = item.payload || {};

    if (item.entity_type === 'collection' && item.endpoint === '/collections') {
      const loanId = Number(payload.loan_id);
      const schedId = Number(payload.emi_schedule_id);
      const loan = loanMap.get(loanId);
      const sched = schedMap.get(schedId);
      if (!loan || !sched || Number(loan.is_deleted || 0) !== 0 || Number(sched.is_deleted || 0) !== 0) {
        continue;
      }
      if (sched.status === 'paid') continue;

      const amtReceived = Number(payload.amount_received || 0);
      const docCharges = Number(payload.document_charges || 0);
      const amtCash = Number(payload.amount_cash || 0);
      const amtUpi = Number(payload.amount_upi || 0);
      const amtExcess = Number(payload.amount_excess || 0);
      if (amtReceived <= 0 || amtReceived < docCharges) continue;
      if (Math.abs(amtReceived - (amtCash + amtUpi + amtExcess)) > 0.01) continue;

      const currentExcess = Number(loan.excess_balance || 0);
      if (amtExcess > 0 && amtExcess > currentExcess + 0.01) continue;

      const emiPayment = Math.max(0, amtReceived - docCharges);
      const remDue = Math.max(0, Number(sched.amount_due) - Number(sched.amount_paid));
      const paidToSchedule = Math.min(emiPayment, remDue);
      const surplusOverpaid = Math.max(0, emiPayment - remDue);

      const newPaidAmount = round2(Number(sched.amount_paid) + paidToSchedule);
      const newStatus = newPaidAmount >= Number(sched.amount_due) - 0.01 ? 'paid' : 'partially_paid';

      sched.amount_paid = newPaidAmount;
      sched.status = newStatus;
      sched.paid_date = payload.payment_date;
      sched.is_provisional = true;
      sched.provisional_tx_id = item.client_tx_id;

      loan.excess_balance = round2(Math.max(0, currentExcess - amtExcess + surplusOverpaid));
      loan.is_provisional = true;
      loan.provisional_tx_ids = [...(loan.provisional_tx_ids || []), item.client_tx_id];

      const loanScheds = schedsByLoan.get(loanId) || [];
      if (loanScheds.length > 0 && loanScheds.every((s) => Number(s.is_deleted || 0) === 0 && s.status === 'paid')) {
        loan.status = 'completed';
      }

      if (!projectedCollectionsByLoan.has(loanId)) projectedCollectionsByLoan.set(loanId, []);
      projectedCollectionsByLoan.get(loanId).push({
        id: `provisional:${item.client_tx_id}`,
        client_tx_id: item.client_tx_id,
        loan_id: loanId,
        emi_schedule_id: schedId,
        installment_number: sched.installment_number,
        amount_received: amtReceived,
        amount_cash: amtCash,
        amount_upi: amtUpi,
        amount_excess: amtExcess,
        document_charges: docCharges,
        payment_mode: payload.payment_mode,
        payment_date: payload.payment_date,
        remarks: payload.remarks || null,
        collection_group: null,
        collector_name: collectorName,
        created_at: item.created_at,
        is_provisional: true,
        sync_status: item.status,
        receipt_no: provisionalReceiptNumberFor('collection', item.client_tx_id),
      });

      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'bulk_collection' && item.endpoint === '/collections/bulk') {
      const payments = Array.isArray(payload.payments) ? payload.payments : [];
      const totalReceived = Number(payload.total_amount_received || 0);
      const totalCash = Number(payload.amount_cash || 0);
      const totalUpi = Number(payload.amount_upi || 0);
      const totalExcess = Number(payload.amount_excess || 0);
      if (payments.length === 0 || totalReceived <= 0) continue;
      if (Math.abs(totalReceived - (totalCash + totalUpi + totalExcess)) > 0.01) continue;

      let paymentsSum = 0;
      const seenScheds = new Set();
      let validBulk = true;

      // Pre-validate entire bulk batch so we never partially project an invalid bulk tx
      const tempExcessByLoan = new Map();
      for (const p of payments) {
        const lid = Number(p.loan_id);
        const sid = Number(p.emi_schedule_id);
        const amt = Number(p.amount_received || 0);
        const doc = Math.max(0, Number(p.document_charges || 0));
        const pExcess = Number(p.amount_excess || 0);
        const loan = loanMap.get(lid);
        const sched = schedMap.get(sid);

        if (!loan || !sched || seenScheds.has(sid) || sched.status === 'paid' || doc > amt + 0.001 || amt <= 0) {
          validBulk = false;
          break;
        }
        const availExcess = tempExcessByLoan.has(lid) ? tempExcessByLoan.get(lid) : Number(loan.excess_balance || 0);
        if (pExcess > 0 && pExcess > availExcess + 0.01) {
          validBulk = false;
          break;
        }
        tempExcessByLoan.set(lid, availExcess - pExcess);
        seenScheds.add(sid);
        paymentsSum += amt;
      }

      if (!validBulk || Math.abs(totalReceived - paymentsSum) > 0.01) {
        continue;
      }

      const bulkGroupCode = provisionalReceiptNumberFor('bulk_collection', item.client_tx_id);
      let allocatedCash = 0;
      const numPayments = payments.length;
      const groupItems = [];
      const touchedLoanIds = new Set();

      for (let i = 0; i < numPayments; i += 1) {
        const p = payments[i];
        const lid = Number(p.loan_id);
        const sid = Number(p.emi_schedule_id);
        const amt = Number(p.amount_received || 0);
        const doc = Math.max(0, Number(p.document_charges || 0));
        let pExcess = Number(p.amount_excess || 0);
        const loan = loanMap.get(lid);
        const sched = schedMap.get(sid);
        const cust = customerMap.get(Number(loan.customer_id));

        let pCash = 0;
        let pUpi = 0;
        if (payload.payment_mode === 'Cash') {
          pCash = amt;
          pExcess = 0;
        } else if (payload.payment_mode === 'UPI') {
          pUpi = amt;
          pExcess = 0;
        } else if (payload.payment_mode === 'Excess Balance') {
          pExcess = amt;
        } else if (pExcess > 0) {
          const remAmt = Math.max(0, amt - pExcess);
          pCash = round2(totalCash * (remAmt / Math.max(1, totalReceived - totalExcess)));
          pUpi = round2(remAmt - pCash);
        } else {
          if (i === numPayments - 1) {
            pCash = Math.max(0, round2(totalCash - allocatedCash));
          } else {
            pCash = round2(totalCash * (amt / totalReceived));
            allocatedCash += pCash;
          }
          pUpi = Math.max(0, round2(amt - pCash));
        }

        const emiPayment = Math.max(0, amt - doc);
        const remDue = Math.max(0, Number(sched.amount_due) - Number(sched.amount_paid));
        const paidToSchedule = Math.min(emiPayment, remDue);
        const surplusOverpaid = Math.max(0, emiPayment - remDue);

        const newPaidAmount = round2(Number(sched.amount_paid) + paidToSchedule);
        sched.amount_paid = newPaidAmount;
        sched.status = newPaidAmount >= Number(sched.amount_due) - 0.01 ? 'paid' : 'partially_paid';
        sched.paid_date = payload.payment_date;
        sched.is_provisional = true;
        sched.provisional_tx_id = item.client_tx_id;

        loan.excess_balance = round2(Math.max(0, Number(loan.excess_balance || 0) - pExcess + surplusOverpaid));
        loan.is_provisional = true;
        loan.provisional_tx_ids = [...(loan.provisional_tx_ids || []), item.client_tx_id];
        touchedLoanIds.add(lid);

        const collEntry = {
          id: `provisional:${item.client_tx_id}:${i}`,
          client_tx_id: item.client_tx_id,
          collection_group: bulkGroupCode,
          loan_id: lid,
          emi_schedule_id: sid,
          amount_received: amt,
          amount_cash: pCash,
          amount_upi: pUpi,
          amount_excess: pExcess,
          document_charges: doc,
          payment_mode: payload.payment_mode,
          payment_date: payload.payment_date,
          created_at: item.created_at,
          paid_by_nominee_id: p.nominee_id || payload.nominee_id || null,
          paid_by_nominee_name: p.nominee_name || payload.nominee_name || null,
          nominee_name: p.nominee_name || payload.nominee_name || loan.nominee_name || cust?.nominee_name || null,
          loan_code: loan.loan_code,
          customer_name: loan.customer_name || cust?.name || '',
          customer_code: loan.customer_code || cust?.customer_code || '',
          mobile: loan.mobile || cust?.mobile || '',
          installment_number: sched.installment_number,
          collector_name: collectorName,
          is_provisional: true,
          sync_status: item.status,
        };

        groupItems.push(collEntry);
        if (!projectedCollectionsByLoan.has(lid)) projectedCollectionsByLoan.set(lid, []);
        projectedCollectionsByLoan.get(lid).push(collEntry);
      }

      for (const lid of touchedLoanIds) {
        const loan = loanMap.get(lid);
        const loanScheds = schedsByLoan.get(lid) || [];
        if (loanScheds.length > 0 && loanScheds.every((s) => Number(s.is_deleted || 0) === 0 && s.status === 'paid')) {
          loan.status = 'completed';
        }
      }

      projectedBulkSummaries.push({
        collection_group: bulkGroupCode,
        client_tx_id: item.client_tx_id,
        payment_date: payload.payment_date,
        created_at: item.created_at,
        total_loans: touchedLoanIds.size,
        total_amount: totalReceived,
        total_cash: totalCash,
        total_upi: totalUpi,
        total_excess: totalExcess,
        payment_mode: payload.payment_mode,
        remarks: payload.remarks || null,
        created_by_name: collectorName,
        nominee_id: payload.nominee_id || null,
        nominee_name: payload.nominee_name || null,
        is_provisional: true,
        sync_status: item.status,
        items: groupItems,
      });

      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'loan' && item.endpoint === '/loans') {
      const provId = `provisional:${item.client_tx_id}`;
      const custIdNum = Number(payload.customer_id);
      const cust =
        customerMap.get(custIdNum) ||
        customerMap.get(String(payload.customer_id)) ||
        {};
      const loanCode = payload.loan_code || provisionalReceiptNumberFor('loan', item.client_tx_id);
      loanMap.set(provId, {
        id: provId,
        customer_id: payload.customer_id,
        customer_name: cust.name || '',
        customer_code: cust.customer_code || '',
        customer_mobile: cust.mobile || '',
        loan_code: loanCode,
        loan_amount: Number(payload.loan_amount || 0),
        emi_amount: Number(payload.emi_amount || 0),
        agreement_emi: Number(payload.emi_amount || 0),
        loan_type: payload.loan_type || 'weekly',
        no_of_count: Number(payload.no_of_count || 0),
        start_date: payload.start_date || '',
        status: 'active',
        disbursement_status: 'pending',
        excess_balance: 0,
        is_deleted: 0,
        created_at: item.created_at,
        is_provisional: true,
        sync_status: item.status,
        client_tx_id: item.client_tx_id,
      });
      const count = Math.max(0, Number(payload.no_of_count || 0));
      const stepDays = payload.loan_type === 'monthly' ? 30 : 7;
      const baseDate = payload.start_date ? new Date(payload.start_date) : new Date();
      const provScheds = [];
      for (let i = 0; i < count; i += 1) {
        const d = new Date(baseDate.getTime());
        d.setDate(d.getDate() + i * stepDays);
        const schedId = `provisional:${item.client_tx_id}:emi:${i + 1}`;
        const schedObj = {
          id: schedId,
          loan_id: provId,
          installment_number: i + 1,
          due_date: Number.isNaN(d.getTime()) ? payload.start_date : d.toISOString().slice(0, 10),
          amount_due: Number(payload.emi_amount || 0),
          amount_paid: 0,
          status: 'pending',
          is_deleted: 0,
          is_provisional: true,
        };
        schedMap.set(schedId, schedObj);
        provScheds.push(schedObj);
      }
      schedsByLoan.set(provId, provScheds);
      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'update_loan') {
      const m = String(item.endpoint || '').match(/^\/loans\/([^/?]+)/);
      const targetId = m ? (Number.isNaN(Number(m[1])) ? m[1] : Number(m[1])) : null;
      const existingLoan = targetId != null ? loanMap.get(targetId) : null;
      if (existingLoan) {
        loanMap.set(targetId, {
          ...existingLoan,
          ...payload,
          id: existingLoan.id,
          is_provisional: true,
          sync_status: item.status,
        });
      }
      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'delete_loan') {
      const m = String(item.endpoint || '').match(/^\/loans\/([^/?]+)/);
      const targetId = m ? (Number.isNaN(Number(m[1])) ? m[1] : Number(m[1])) : null;
      const existingLoan = targetId != null ? loanMap.get(targetId) : null;
      if (existingLoan) {
        loanMap.set(targetId, { ...existingLoan, is_deleted: 1 });
      }
      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'update_bulk_collection') {
      const m = String(item.endpoint || '').match(/^\/collections\/bulk\/([^/?]+)/);
      const grp = m ? m[1] : null;
      if (grp) {
        const idx = projectedBulkSummaries.findIndex((b) => b.collection_group === grp);
        if (idx >= 0) {
          projectedBulkSummaries[idx] = {
            ...projectedBulkSummaries[idx],
            payment_date: payload.payment_date || projectedBulkSummaries[idx].payment_date,
            payment_mode: payload.payment_mode || projectedBulkSummaries[idx].payment_mode,
            total_amount: payload.total_amount_received != null ? Number(payload.total_amount_received) : projectedBulkSummaries[idx].total_amount,
            total_cash: payload.amount_cash != null ? Number(payload.amount_cash) : projectedBulkSummaries[idx].total_cash,
            total_upi: payload.amount_upi != null ? Number(payload.amount_upi) : projectedBulkSummaries[idx].total_upi,
            total_excess: payload.amount_excess != null ? Number(payload.amount_excess) : projectedBulkSummaries[idx].total_excess,
            remarks: payload.remarks !== undefined ? payload.remarks : projectedBulkSummaries[idx].remarks,
            is_provisional: true,
            sync_status: item.status,
          };
        }
      }
      appliedTxIds.add(item.client_tx_id);
    } else if (item.entity_type === 'delete_bulk_collection') {
      const m = String(item.endpoint || '').match(/^\/collections\/bulk\/([^/?]+)/);
      const grp = m ? m[1] : null;
      if (grp) {
        for (let i = projectedBulkSummaries.length - 1; i >= 0; i -= 1) {
          if (projectedBulkSummaries[i].collection_group === grp) {
            projectedBulkSummaries.splice(i, 1);
          }
        }
      }
      appliedTxIds.add(item.client_tx_id);
    }
  }

  return {
    loans: Array.from(loanMap.values()),
    loanMap,
    schedules: Array.from(schedMap.values()),
    schedsByLoan,
    projectedCollectionsByLoan,
    projectedBulkSummaries,
  };
}

export function buildProvisionalReceipt({ queueItem, projectedState, collectorName = 'Offline Agent' }) {
  if (!queueItem) return null;
  const payload = queueItem.payload || {};
  const isBulk = queueItem.entity_type === 'bulk_collection';
  const receiptNo = provisionalReceiptNumberFor(queueItem.entity_type, queueItem.client_tx_id);
  const { loanMap, schedsByLoan } = projectedState;

  const rawItems = isBulk
    ? (projectedState.projectedBulkSummaries.find((g) => g.client_tx_id === queueItem.client_tx_id)?.items || [])
    : (projectedState.projectedCollectionsByLoan.get(Number(payload.loan_id)) || []).filter(
        (c) => c.client_tx_id === queueItem.client_tx_id
      );

  if (rawItems.length === 0) return null;

  const totals = {
    amount_received: 0,
    document_charges: 0,
    emi_amount: 0,
    amount_cash: 0,
    amount_upi: 0,
    amount_excess: 0,
  };
  const customerKeys = new Set();

  const items = rawItems.map((it) => {
    const loan = loanMap.get(Number(it.loan_id)) || {};
    const loanScheds = (schedsByLoan.get(Number(it.loan_id)) || []).filter(
      (s) => Number(s.is_deleted || 0) === 0
    );
    const totalInstallments = loanScheds.length;
    const paidInstallments = loanScheds.filter((s) => s.status === 'paid').length;
    const outstandingAmount = round2(
      loanScheds.reduce((sum, s) => sum + Math.max(0, Number(s.amount_due) - Number(s.amount_paid)), 0)
    );
    const sched = loanScheds.find((s) => Number(s.id) === Number(it.emi_schedule_id));

    const received = Number(it.amount_received || 0);
    const doc = Number(it.document_charges || 0);
    const emiPaid = Math.max(0, round2(received - doc));

    totals.amount_received += received;
    totals.document_charges += doc;
    totals.emi_amount += emiPaid;
    totals.amount_cash += Number(it.amount_cash || 0);
    totals.amount_upi += Number(it.amount_upi || 0);
    totals.amount_excess += Number(it.amount_excess || 0);
    if (loan.customer_id) customerKeys.add(Number(loan.customer_id));

    return {
      ...it,
      amount_received: received,
      document_charges: doc,
      emi_paid: emiPaid,
      due_date: sched?.due_date || null,
      loan_code: loan.loan_code || it.loan_code || '',
      loan_type: loan.loan_type || '',
      loan_amount: Number(loan.loan_amount || 0),
      emi_amount: Number(loan.emi_amount || 0),
      customer_id: loan.customer_id || null,
      customer_name: loan.customer_name || it.customer_name || '',
      customer_code: loan.customer_code || it.customer_code || '',
      mobile: loan.mobile || it.mobile || '',
      nominee_name: it.nominee_name || loan.nominee_name || null,
      collector_name: collectorName,
      loan_status: {
        total_installments: totalInstallments,
        paid_installments: paidInstallments,
        outstanding_amount: outstandingAmount,
        excess_balance: Number(loan.excess_balance || 0),
      },
    };
  });

  for (const k of Object.keys(totals)) {
    totals[k] = round2(totals[k]);
  }

  const first = items[0];
  return {
    receipt_no: receiptNo,
    is_provisional: true,
    sync_status: queueItem.status,
    provisional_notice: 'PROVISIONAL RECEIPT – PENDING SYNC',
    client_tx_id: queueItem.client_tx_id,
    is_bulk: isBulk,
    collection_group: isBulk ? receiptNo : null,
    is_cancelled: false,
    cancelled_at: null,
    cancel_reason: null,
    payment_date: payload.payment_date || first.payment_date,
    payment_mode: payload.payment_mode || first.payment_mode,
    remarks: payload.remarks || null,
    created_at: queueItem.created_at,
    collector_name: collectorName,
    nominee_name: first.nominee_name || null,
    customer: customerKeys.size === 1 ? {
      id: first.customer_id,
      name: first.customer_name,
      customer_code: first.customer_code,
      mobile: first.mobile,
      nominee_name: first.nominee_name,
    } : null,
    totals,
    items,
  };
}

function normStr(val) {
  return String(val ?? '').trim().toLowerCase();
}

function compareValues(a, b, order = 'asc') {
  const dir = normStr(order) === 'desc' ? -1 : 1;
  if (a == null && b == null) return 0;
  if (a == null) return -1 * dir;
  if (b == null) return 1 * dir;
  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * dir;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

export function filterAndPaginateCustomers(allCustomers, filters = {}) {
  const {
    compact,
    page,
    limit,
    search = '',
    nomineeFilter = '',
    sortBy = 'name',
    sortOrder = 'asc',
  } = filters;

  const active = allCustomers.filter((c) => Number(c.is_deleted || 0) === 0);

  if (String(compact) === '1') {
    return [...active]
      .sort((a, b) => compareValues(a.name, b.name, 'asc'))
      .map((c) => ({
        id: c.id,
        customer_code: c.customer_code,
        name: c.name,
        mobile: c.mobile,
        address: c.address,
        customer_type: c.customer_type,
        nominee_id: c.nominee_id,
        nominee_name: c.nominee_name,
      }));
  }

  const q = normStr(search);
  let filtered = active.filter((c) => {
    if (q) {
      const hit =
        normStr(c.name).includes(q) ||
        normStr(c.mobile).includes(q) ||
        normStr(c.customer_code).includes(q) ||
        normStr(c.aadhaar_number).includes(q) ||
        normStr(c.active_loan_codes).includes(q);
      if (!hit) return false;
    }

    if (nomineeFilter === 'with') {
      if (!c.nominee_id && !String(c.nominee_name || '').trim()) return false;
    } else if (nomineeFilter === 'without') {
      if (c.nominee_id || String(c.nominee_name || '').trim()) return false;
    }
    return true;
  });

  const sortFieldMap = {
    customer_code: 'customer_code',
    name: 'name',
    mobile: 'mobile',
    address: 'address',
    nominee_name: 'nominee_name',
    created_at: 'created_at',
  };
  const field = sortFieldMap[sortBy] || 'name';
  filtered = [...filtered].sort((a, b) => compareValues(a[field], b[field], sortOrder));

  const total = filtered.length;
  if (page && limit && String(limit).toLowerCase() !== 'all') {
    const limitVal = Math.max(1, Number(limit));
    const offsetVal = Math.max(0, (Number(page) - 1) * limitVal);
    return { data: filtered.slice(offsetVal, offsetVal + limitVal), total };
  }

  if (page || limit) {
    return { data: filtered, total };
  }

  return filtered;
}

export function filterAndPaginateLoans(allLoans, filters = {}) {
  const {
    page,
    limit,
    customer_type,
    status,
    search = '',
    loan_type,
    nomineeFilter,
    sortBy = 'id',
    sortOrder = 'desc',
  } = filters;

  const active = allLoans.filter((l) => Number(l.is_deleted || 0) === 0);

  // Stats match PHP loans.php: filtered only by customer_type
  const statsBase = active.filter((l) => {
    if (!customer_type || customer_type === 'all') return true;
    if (customer_type === 'default' || customer_type === 'normal') {
      return l.customer_type === 'normal' || l.customer_type === 'default';
    }
    return l.customer_type === customer_type;
  });

  const stats = {
    totalCount: statsBase.length,
    disbursedCount: statsBase.filter((l) => l.disbursed_amount != null && Number(l.disbursed_amount) > 0).length,
    disbursedAmount: statsBase.reduce(
      (sum, l) => sum + (l.disbursed_amount != null && Number(l.disbursed_amount) > 0 ? Number(l.disbursed_amount) : 0),
      0
    ),
    pendingCount: statsBase.filter((l) => l.disbursed_amount == null || Number(l.disbursed_amount) === 0).length,
    completedCount: statsBase.filter((l) => l.status === 'completed').length,
  };

  const q = normStr(search);
  let filtered = statsBase.filter((l) => {
    if (status === 'disbursed' || status === 'active') {
      if (!(l.disbursed_amount != null && Number(l.disbursed_amount) > 0 && l.status !== 'completed')) return false;
    } else if (status === 'pending' || status === 'outstanding') {
      if (!(l.disbursed_amount == null || Number(l.disbursed_amount) === 0)) return false;
    } else if (status === 'completed') {
      if (l.status !== 'completed') return false;
    }

    if (q) {
      const hit =
        normStr(l.customer_name).includes(q) ||
        normStr(l.customer_code).includes(q) ||
        normStr(l.mobile).includes(q) ||
        normStr(l.loan_code).includes(q) ||
        normStr(l.aadhaar_number).includes(q);
      if (!hit) return false;
    }

    if (loan_type && loan_type !== 'all' && l.loan_type !== loan_type) {
      return false;
    }

    if (nomineeFilter === 'with') {
      if (!String(l.nominee_name || '').trim()) return false;
    } else if (nomineeFilter === 'without') {
      if (String(l.nominee_name || '').trim()) return false;
    }

    return true;
  });

  const sortFieldMap = {
    loan_code: 'loan_code',
    customer_name: 'customer_name',
    loan_amount: 'loan_amount',
    disbursed_amount: 'disbursed_amount',
    loan_type: 'loan_type',
    status: 'status',
    start_date: 'start_date',
    created_at: 'created_at',
    id: 'id',
  };
  const field = sortFieldMap[sortBy] || 'id';
  filtered = [...filtered].sort((a, b) => compareValues(a[field], b[field], sortOrder));

  const total = filtered.length;
  let loans = filtered;
  if (page && limit && String(limit).toLowerCase() !== 'all') {
    const limitVal = Math.max(1, Number(limit));
    const offsetVal = Math.max(0, (Number(page) - 1) * limitVal);
    loans = filtered.slice(offsetVal, offsetVal + limitVal);
  }

  return { loans, total, stats };
}

export function searchLoansInList(allLoans, query, customerType) {
  const q = normStr(query);
  if (!q) return [];

  return allLoans
    .filter((l) => {
      if (Number(l.is_deleted || 0) !== 0) return false;
      const textHit =
        normStr(l.loan_code).includes(q) ||
        normStr(l.customer_code).includes(q) ||
        normStr(l.customer_name).includes(q) ||
        normStr(l.mobile).includes(q);
      if (!textHit) return false;

      if (customerType && customerType !== 'all') {
        const codeHit = normStr(l.loan_code).includes(q);
        if (customerType === 'default' || customerType === 'normal') {
          return l.customer_type === 'normal' || l.customer_type === 'default' || codeHit;
        }
        return l.customer_type === customerType || codeHit;
      }
      return true;
    })
    .slice(0, 50);
}

export function filterAndPaginateNominees(nomineesPayload, filters = {}) {
  const rows = Array.isArray(nomineesPayload?.data) ? nomineesPayload.data : [];
  const q = normStr(filters.search);
  const filtered = q
    ? rows.filter((item) => {
        if (normStr(item.nominee_name).includes(q)) return true;
        if (normStr(item.nominee_mobile).includes(q)) return true;
        const codes = Array.isArray(item.nominee_customer_codes) ? item.nominee_customer_codes : [];
        return codes.some((c) => normStr(c).includes(q));
      })
    : rows;

  const total = filtered.length;
  const page = filters.page ? Number(filters.page) : null;
  const limit = filters.limit;
  let paginated = filtered;

  if (page && limit && String(limit).toLowerCase() !== 'all') {
    const limitVal = Math.max(1, Number(limit));
    const offsetVal = Math.max(0, (page - 1) * limitVal);
    paginated = filtered.slice(offsetVal, offsetVal + limitVal);
  }

  return {
    data: paginated,
    total,
    summary: nomineesPayload?.summary || {
      totalNominees: total,
      totalLinkedCustomers: filtered.reduce((sum, item) => sum + Number(item.linked_customer_count || 0), 0),
    },
  };
}

/**
 * Hydrates user-scoped IndexedDB stores from authoritative backend GET endpoints.
 * Overlapping calls share the same in-flight promise.
 */
export async function hydrateOfflineCache(fetchJson, { onComplete } = {}) {
  if (!getActiveUserId()) return null;
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const db = await initOfflineDb();
    if (!db) return null;

    const [customersRes, loansRes, settingsRes, disbRulesRes, nomineesRes, bulkSummaryRes] =
      await Promise.all([
        fetchJson('/customers?limit=all'),
        fetchJson('/loans?limit=all&include_schedules=1&include_details=1'),
        fetchJson('/app-settings'),
        fetchJson('/app-settings/disbursement'),
        fetchJson('/nominees?limit=all'),
        fetchJson('/collections/bulk-summary'),
      ]);

    const customersList = Array.isArray(customersRes) ? customersRes : customersRes?.data || [];
    const loansRaw = Array.isArray(loansRes?.loans) ? loansRes.loans : [];

    const loansToStore = [];
    const schedulesToStore = [];
    const loanDetailsToStore = [];
    for (const loan of loansRaw) {
      const {
        schedules = [],
        collections,
        cancelled_collections,
        disbursements,
        ...loanWithoutNested
      } = loan;
      loansToStore.push(loanWithoutNested);
      for (const s of schedules) {
        schedulesToStore.push(s);
      }
      if (
        Array.isArray(collections) ||
        Array.isArray(cancelled_collections) ||
        Array.isArray(disbursements)
      ) {
        loanDetailsToStore.push({
          id: `loan_detail:${loan.id}`,
          kind: 'loan_detail',
          loan_id: Number(loan.id),
          collections: Array.isArray(collections) ? collections : [],
          cancelled_collections: Array.isArray(cancelled_collections) ? cancelled_collections : [],
          disbursements: Array.isArray(disbursements) ? disbursements : [],
        });
      }
    }

    const bulkGroups = Array.isArray(bulkSummaryRes) ? bulkSummaryRes : [];
    const syncedAt = new Date().toISOString();

    const tx = db.transaction(
      [STORES.CUSTOMERS, STORES.LOANS, STORES.EMI_SCHEDULES, STORES.COLLECTIONS_CACHE, STORES.META],
      'readwrite'
    );

    const custStore = tx.objectStore(STORES.CUSTOMERS);
    await custStore.clear();
    for (const c of customersList) {
      custStore.put(c);
    }

    const loanStore = tx.objectStore(STORES.LOANS);
    await loanStore.clear();
    for (const l of loansToStore) {
      loanStore.put(l);
    }

    const schedStore = tx.objectStore(STORES.EMI_SCHEDULES);
    await schedStore.clear();
    for (const s of schedulesToStore) {
      schedStore.put(s);
    }

    const collStore = tx.objectStore(STORES.COLLECTIONS_CACHE);
    await collStore.clear();
    for (const group of bulkGroups) {
      collStore.put({
        id: `bulk:${group.collection_group}`,
        kind: 'bulk_summary',
        collection_group: group.collection_group,
        payment_date: group.payment_date,
        data: group,
      });
    }
    for (const detail of loanDetailsToStore) {
      collStore.put(detail);
    }

    const metaStore = tx.objectStore(STORES.META);
    metaStore.put({ key: 'appSettings', value: settingsRes ?? [], updatedAt: syncedAt });
    metaStore.put({ key: 'disbursementRules', value: Array.isArray(disbRulesRes) ? disbRulesRes : [], updatedAt: syncedAt });
    metaStore.put({ key: 'nomineesSummary', value: nomineesRes || { data: [], total: 0, summary: {} }, updatedAt: syncedAt });
    metaStore.put({ key: 'lastSyncAt', value: syncedAt, updatedAt: syncedAt });

    try {
      await tx.done;
    } catch (err) {
      if (err?.name === 'QuotaExceededError') {
        throw new Error('Browser offline storage quota exceeded; previous offline cache and pending queue preserved.');
      }
      throw err;
    }

    if (onComplete) {
      await onComplete(syncedAt);
    }
    return { syncedAt, customersCount: customersList.length, loansCount: loansToStore.length };
  })().finally(() => {
    hydrationPromise = null;
  });

  return hydrationPromise;
}

export async function cacheLoanDetail(loan) {
  if (!loan || !loan.id) return;
  const db = await initOfflineDb();
  if (!db) return;

  const { schedules = [], collections = [], cancelled_collections = [], disbursements = [], ...loanBase } = loan;
  const tx = db.transaction([STORES.LOANS, STORES.EMI_SCHEDULES, STORES.COLLECTIONS_CACHE], 'readwrite');
  tx.objectStore(STORES.LOANS).put(loanBase);

  const schedStore = tx.objectStore(STORES.EMI_SCHEDULES);
  for (const s of schedules) {
    schedStore.put(s);
  }

  tx.objectStore(STORES.COLLECTIONS_CACHE).put({
    id: `loan_detail:${loan.id}`,
    kind: 'loan_detail',
    loan_id: Number(loan.id),
    collections,
    cancelled_collections,
    disbursements,
  });

  await tx.done;
}

export async function cacheDashboardStats(stats) {
  if (!stats) return;
  await setMeta('dashboardStats', { stats, cachedAt: new Date().toISOString() });
}

export async function getOfflineCustomers(filters = {}) {
  const db = await initOfflineDb();
  if (!db) return filters.compact ? [] : { data: [], total: 0 };
  const tx = db.transaction([STORES.CUSTOMERS, STORES.SYNC_QUEUE], 'readonly');
  const [all, queueItems] = await Promise.all([
    tx.objectStore(STORES.CUSTOMERS).getAll(),
    tx.objectStore(STORES.SYNC_QUEUE).getAll(),
  ]);
  await tx.done;

  const customerById = new Map();
  for (const c of all) {
    customerById.set(String(c.id), { ...c });
  }

  const sortedQueue = [...queueItems].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || ''))
  );

  for (const item of sortedQueue) {
    const payload = item?.payload || {};
    if (item?.entity_type === 'customer') {
      if (UNRESOLVED_PROJECTION_STATUSES.has(item.status)) {
        const provId = `provisional:${item.client_tx_id}`;
        customerById.set(provId, {
          id: provId,
          customer_code: provisionalReceiptNumberFor('customer', item.client_tx_id),
          name: payload.name || '',
          mobile: payload.mobile || '',
          aadhaar_number: payload.aadhaar_number || null,
          address: payload.address || null,
          customer_type: payload.customer_type || 'normal',
          nominee_id: payload.nominee_id || null,
          nominee_name: payload.nominee_name || null,
          is_deleted: 0,
          created_at: item.created_at,
          is_provisional: true,
          sync_status: item.status,
          client_tx_id: item.client_tx_id,
        });
      } else if (item.status === 'synced' && item.server_response?.customer) {
        const serverCust = item.server_response.customer;
        if (serverCust.id != null && !customerById.has(String(serverCust.id))) {
          customerById.set(String(serverCust.id), serverCust);
        }
      }
    } else if (item?.entity_type === 'update_customer' && UNRESOLVED_PROJECTION_STATUSES.has(item.status)) {
      const m = String(item.endpoint || '').match(/^\/customers\/([^/?]+)/);
      const targetId = m ? m[1] : null;
      if (targetId && customerById.has(targetId)) {
        const existing = customerById.get(targetId);
        customerById.set(targetId, {
          ...existing,
          ...payload,
          id: existing.id,
          is_provisional: true,
          sync_status: item.status,
        });
      }
    } else if (item?.entity_type === 'delete_customer' && UNRESOLVED_PROJECTION_STATUSES.has(item.status)) {
      const m = String(item.endpoint || '').match(/^\/customers\/([^/?]+)/);
      const targetId = m ? m[1] : null;
      if (targetId && customerById.has(targetId)) {
        const existing = customerById.get(targetId);
        customerById.set(targetId, { ...existing, is_deleted: 1 });
      }
    }
  }

  return filterAndPaginateCustomers(Array.from(customerById.values()), filters);
}

async function loadProjectedState(db) {
  const tx = db.transaction(
    [STORES.LOANS, STORES.EMI_SCHEDULES, STORES.CUSTOMERS, STORES.COLLECTIONS_CACHE, STORES.SYNC_QUEUE],
    'readonly'
  );
  const [loans, schedules, customers, collCache, queueItems] = await Promise.all([
    tx.objectStore(STORES.LOANS).getAll(),
    tx.objectStore(STORES.EMI_SCHEDULES).getAll(),
    tx.objectStore(STORES.CUSTOMERS).getAll(),
    tx.objectStore(STORES.COLLECTIONS_CACHE).getAll(),
    tx.objectStore(STORES.SYNC_QUEUE).getAll(),
  ]);
  await tx.done;

  const bulkSummaries = collCache
    .filter((entry) => entry.kind === 'bulk_summary')
    .map((entry) => entry.data);

  let collectorName = 'Offline Agent';
  try {
    if (typeof localStorage !== 'undefined') {
      const u = JSON.parse(localStorage.getItem('gokulam_user') || 'null');
      if (u?.name) collectorName = u.name;
    }
  } catch {
    // Ignore parse error
  }

  const projected = projectOfflineFinancialState({
    loans,
    schedules,
    customers,
    bulkSummaries,
    queueItems,
    collectorName,
  });

  return { projected, collCache, queueItems, collectorName };
}

export async function getOfflineLoans(filters = {}) {
  const db = await initOfflineDb();
  if (!db) return { loans: [], total: 0, stats: { totalCount: 0, disbursedCount: 0, disbursedAmount: 0, pendingCount: 0, completedCount: 0 } };
  const { projected } = await loadProjectedState(db);
  return filterAndPaginateLoans(projected.loans, filters);
}

export async function getOfflineLoanById(id) {
  const db = await initOfflineDb();
  if (!db) throw new Error('Offline cache unavailable');

  const keyId = Number.isNaN(Number(id)) ? String(id) : Number(id);
  const { projected, collCache, queueItems } = await loadProjectedState(db);
  const loan = projected.loanMap.get(keyId);
  if (!loan || Number(loan.is_deleted || 0) !== 0) {
    throw new Error('Loan agreement not found in offline cache');
  }

  const schedules = (projected.schedsByLoan.get(keyId) || [])
    .filter((s) => Number(s.is_deleted || 0) === 0)
    .sort((a, b) => Number(a.installment_number) - Number(b.installment_number));

  const detail = collCache.find((c) => c.id === `loan_detail:${keyId}`);
  const pendingCollections = projected.projectedCollectionsByLoan.get(keyId) || [];

  let activeCollections = [...(detail?.collections || []), ...pendingCollections].map((c) => ({ ...c }));
  let cancelledCollections = [...(detail?.cancelled_collections || [])].map((c) => ({ ...c }));

  for (const item of queueItems) {
    if (!UNRESOLVED_PROJECTION_STATUSES.has(item?.status)) continue;
    if (item.entity_type === 'update_collection') {
      const m = String(item.endpoint || '').match(/^\/collections\/([^/?]+)/);
      const cid = m ? m[1] : null;
      if (cid) {
        activeCollections = activeCollections.map((c) =>
          String(c.id) === cid ? { ...c, ...(item.payload || {}), is_provisional: true, sync_status: item.status } : c
        );
      }
    } else if (item.entity_type === 'delete_collection') {
      const m = String(item.endpoint || '').match(/^\/collections\/([^/?]+)/);
      const cid = m ? m[1] : null;
      const target = cid ? activeCollections.find((c) => String(c.id) === cid) : null;
      if (target) {
        activeCollections = activeCollections.filter((c) => String(c.id) !== cid);
        cancelledCollections.unshift({
          ...target,
          is_deleted: 1,
          cancel_reason: item.payload?.reason || null,
          is_provisional: true,
          sync_status: item.status,
        });
      }
    } else if (item.entity_type === 'restore_collection') {
      const m = String(item.endpoint || '').match(/^\/collections\/([^/?]+)\/restore/);
      const cid = m ? m[1] : null;
      const target = cid ? cancelledCollections.find((c) => String(c.id) === cid) : null;
      if (target) {
        cancelledCollections = cancelledCollections.filter((c) => String(c.id) !== cid);
        activeCollections.unshift({
          ...target,
          is_deleted: 0,
          is_provisional: true,
          sync_status: item.status,
        });
      }
    }
  }

  return {
    ...loan,
    schedules,
    collections: activeCollections,
    cancelled_collections: cancelledCollections,
    disbursements: detail?.disbursements || [],
    details_cached: !!detail,
  };
}

export async function searchOfflineLoans(query, customerType) {
  const db = await initOfflineDb();
  if (!db) return [];
  const { projected } = await loadProjectedState(db);
  return searchLoansInList(projected.loans, query, customerType);
}

export async function getOfflineLoansByNominee(nomineeId) {
  const db = await initOfflineDb();
  if (!db) return [];
  const numNomId = Number(nomineeId);
  if (!numNomId) return [];

  const [customers, { projected }] = await Promise.all([
    db.getAll(STORES.CUSTOMERS),
    loadProjectedState(db),
  ]);

  const matchingCustIds = new Set(
    customers
      .filter((c) => Number(c.is_deleted || 0) === 0 && (Number(c.nominee_id) === numNomId || Number(c.id) === numNomId))
      .map((c) => Number(c.id))
  );

  return projected.loans
    .filter((l) => Number(l.is_deleted || 0) === 0 && l.status === 'active' && matchingCustIds.has(Number(l.customer_id)))
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((l) => ({
      ...l,
      schedules: (projected.schedsByLoan.get(Number(l.id)) || [])
        .filter((s) => Number(s.is_deleted || 0) === 0)
        .sort((a, b) => Number(a.installment_number) - Number(b.installment_number)),
    }));
}

export async function getOfflineNominees(filters = {}) {
  const cached = (await getMeta('nomineesSummary')) || { data: [], total: 0, summary: {} };
  const db = await initOfflineDb();
  if (!db) return filterAndPaginateNominees(cached, filters);

  const queueItems = await db.getAll(STORES.SYNC_QUEUE);
  const sortedQueue = [...queueItems].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || ''))
  );

  let rows = Array.isArray(cached.data) ? cached.data.map((r) => ({ ...r })) : [];

  for (const item of sortedQueue) {
    if (!UNRESOLVED_PROJECTION_STATUSES.has(item?.status)) continue;
    const payload = item.payload || {};
    if (item.entity_type === 'customer' && payload.customer_type === 'special') {
      const provId = `provisional:${item.client_tx_id}`;
      const provCode = provisionalReceiptNumberFor('customer', item.client_tx_id);
      rows.unshift({
        nominee_key: provId,
        nominee_id: provId,
        nominee_ids: [provId],
        nominee_customer_code: provCode,
        nominee_customer_codes: [provCode],
        nominee_name: payload.name || '',
        nominee_mobile: payload.mobile || '',
        nominee_address: payload.address || null,
        customer_type: 'special',
        id_linked_count: 0,
        legacy_linked_count: 0,
        linked_customer_count: 0,
        is_provisional: true,
        sync_status: item.status,
      });
    } else if (item.entity_type === 'update_customer') {
      const m = String(item.endpoint || '').match(/^\/customers\/([^/?]+)/);
      const targetId = m ? m[1] : null;
      if (targetId) {
        rows = rows.map((r) => {
          const rIdStr = String(r.nominee_id ?? r.id ?? '');
          const idsArr = Array.isArray(r.nominee_ids) ? r.nominee_ids.map(String) : [];
          if (rIdStr === targetId || idsArr.includes(targetId)) {
            return {
              ...r,
              nominee_name: payload.name ?? r.nominee_name,
              nominee_mobile: payload.mobile ?? r.nominee_mobile,
              nominee_address: payload.address !== undefined ? payload.address : r.nominee_address,
              is_provisional: true,
              sync_status: item.status,
            };
          }
          return r;
        });
      }
    } else if (item.entity_type === 'delete_customer') {
      const m = String(item.endpoint || '').match(/^\/customers\/([^/?]+)/);
      const targetId = m ? m[1] : null;
      if (targetId) {
        rows = rows.filter((r) => {
          const rIdStr = String(r.nominee_id ?? r.id ?? '');
          const idsArr = Array.isArray(r.nominee_ids) ? r.nominee_ids.map(String) : [];
          return rIdStr !== targetId && !idsArr.includes(targetId);
        });
      }
    }
  }

  return filterAndPaginateNominees({ ...cached, data: rows, total: rows.length }, filters);
}

export async function getOfflineNomineeCustomers(params = {}) {
  const db = await initOfflineDb();
  if (!db) return { data: [], total: 0 };

  const [customers, loans] = await Promise.all([
    db.getAll(STORES.CUSTOMERS),
    db.getAll(STORES.LOANS),
  ]);

  const parsedIds = String(params.nominee_ids || '')
    .split(',')
    .map((v) => Number(v.trim()))
    .filter((v) => v > 0);
  const singleId = params.nominee_id && Number(params.nominee_id) > 0 ? Number(params.nominee_id) : null;
  const nomName = normStr(params.nominee_name);

  if (parsedIds.length === 0 && !singleId && !nomName) {
    return { data: [], total: 0 };
  }

  const loansByCust = new Map();
  for (const l of loans) {
    if (Number(l.is_deleted || 0) !== 0) continue;
    const cid = Number(l.customer_id);
    if (!loansByCust.has(cid)) loansByCust.set(cid, []);
    loansByCust.get(cid).push(l);
  }

  const matching = customers
    .filter((c) => {
      if (Number(c.is_deleted || 0) !== 0) return false;
      const cidNom = Number(c.nominee_id || 0);
      const cNomName = normStr(c.nominee_name);
      if (parsedIds.length > 0) {
        return parsedIds.includes(cidNom) || (!cidNom && nomName && cNomName === nomName);
      }
      if (singleId) {
        return cidNom === singleId || (!cidNom && nomName && cNomName === nomName);
      }
      return !cidNom && cNomName === nomName;
    })
    .sort((a, b) => compareValues(a.name, b.name, 'asc'))
    .map((c) => {
      const custLoans = loansByCust.get(Number(c.id)) || [];
      return {
        id: c.id,
        customer_code: c.customer_code,
        customer_name: c.name,
        mobile: c.mobile,
        aadhaar_number: c.aadhaar_number,
        address: c.address,
        customer_type: c.customer_type,
        nominee_id: c.nominee_id,
        nominee_name: c.nominee_name,
        active_loan_codes: custLoans.map((l) => l.loan_code).join(', '),
        total_loan_amount: custLoans.reduce((sum, l) => sum + Number(l.loan_amount || 0), 0),
        active_loans_count: custLoans.length,
      };
    });

  return { data: matching, total: matching.length };
}

export async function getOfflineBulkSummary() {
  const db = await initOfflineDb();
  if (!db) return [];
  const { projected } = await loadProjectedState(db);
  return projected.projectedBulkSummaries;
}

export async function getOfflineReceipt({ id, group } = {}) {
  const db = await initOfflineDb();
  if (!db) throw new Error('Offline cache unavailable');
  const { projected, queueItems, collectorName } = await loadProjectedState(db);

  const targetTxId =
    typeof id === 'string' && id.startsWith('provisional:')
      ? id.slice('provisional:'.length).split(':')[0]
      : null;

  const matchingItem = queueItems.find((item) => {
    if (targetTxId && item.client_tx_id === targetTxId) return true;
    if (group && provisionalReceiptNumberFor(item.entity_type, item.client_tx_id) === group) return true;
    return false;
  });

  if (!matchingItem) {
    throw new Error('Receipt not found in offline cache');
  }

  const receipt = buildProvisionalReceipt({
    queueItem: matchingItem,
    projectedState: projected,
    collectorName,
  });

  if (!receipt) {
    throw new Error('Unable to build provisional receipt from cached data');
  }
  return receipt;
}

export async function getOfflineSettings() {
  const val = await getMeta('appSettings');
  return val ?? [];
}

export async function getOfflineDisbursementRules() {
  const val = await getMeta('disbursementRules');
  return Array.isArray(val) ? val : [];
}

export async function getOfflineDashboardStats() {
  const val = await getMeta('dashboardStats');
  return val || null;
}
