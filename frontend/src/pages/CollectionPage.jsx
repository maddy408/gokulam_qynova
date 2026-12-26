import React, { useState, useEffect } from 'react';
import StickyPageHeader from '../components/StickyPageHeader';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Search, IndianRupee, Calendar, User, FileText, CheckCircle2, AlertCircle, RefreshCw, Pencil, Trash2, Printer, RotateCcw, Ban } from 'lucide-react';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import { getPaginationRange } from '../utils/pagination';
import { SortableHeader, sortTableData } from '../utils/tableUtils';
import ReceiptModal from '../components/ReceiptModal';
import CancelEntryModal from '../components/CancelEntryModal';
import CustomerChitHistory from '../components/CustomerChitHistory';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

export default function CollectionPage({ customerType = 'normal', initialLoan = null, onClearInitialLoan = null }) {
  const { lang, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [loans, setLoans] = useState([]);
  const [selectedLoan, setSelectedLoan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Payment modal state
  const [showModal, setShowModal] = useState(false);
  const [activeInstallment, setActiveInstallment] = useState(null);
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [amountReceived, setAmountReceived] = useState('');
  const [emiPaidAmount, setEmiPaidAmount] = useState('');
  const [documentCharges, setDocumentCharges] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [amountCash, setAmountCash] = useState('0');
  const [amountUpi, setAmountUpi] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [collectLoading, setCollectLoading] = useState(false);
  const [collectError, setCollectError] = useState('');

  // Receipt / cancel / restore states
  const [receiptTarget, setReceiptTarget] = useState(null); // { collectionId } | { groupCode }, plus optional notice
  const [cancelTarget, setCancelTarget] = useState(null); // grouped collection row being cancelled
  const [restoringId, setRestoringId] = useState(null);
  const [showRecycleConfirm, setShowRecycleConfirm] = useState(false);
  const [recycleLoading, setRecycleLoading] = useState(false);
  const isAdminUser = api.getCurrentUser()?.role?.toLowerCase() === 'admin';

  // Bulk pay states
  const [selectedInstIds, setSelectedInstIds] = useState([]);
  const [activeInstallments, setActiveInstallments] = useState([]);
  const [isBulkPayment, setIsBulkPayment] = useState(false);

  // Disbursement modal state
  const [showDisburseModal, setShowDisburseModal] = useState(false);
  const [disburseAmount, setDisburseAmount] = useState('');
  const [disburseDate, setDisburseDate] = useState(new Date().toISOString().split('T')[0]);
  const [newEmiAmount, setNewEmiAmount] = useState('');
  const [disburseRemarks, setDisburseRemarks] = useState('');
  const [customBalance, setCustomBalance] = useState('');
  const [editingDisbursementLog, setEditingDisbursementLog] = useState(null);
  const [disburseLoading, setDisburseLoading] = useState(false);
  const [disburseError, setDisburseError] = useState('');
  const [paidDuesCount, setPaidDuesCount] = useState(0);
  const [totalPaidAmount, setTotalPaidAmount] = useState(0);
  const [suggestedDisburseAmount, setSuggestedDisburseAmount] = useState(0);
  const [matchingRuleInfo, setMatchingRuleInfo] = useState('');

  // Edit collection states
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingCollection, setEditingCollection] = useState(null);
  const [editAmountReceived, setEditAmountReceived] = useState('');
  const [editEmiPaidAmount, setEditEmiPaidAmount] = useState('');
  const [editDocumentCharges, setEditDocumentCharges] = useState('');
  const [editPaymentMode, setEditPaymentMode] = useState('Cash');
  const [editAmountCash, setEditAmountCash] = useState('0');
  const [editAmountUpi, setEditAmountUpi] = useState('0');
  const [editAmountExcess, setEditAmountExcess] = useState('0');
  const [editPaymentDate, setEditPaymentDate] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');
  const [editGroupSchedules, setEditGroupSchedules] = useState([]);

  // Recent loans list states
  const [loansList, setLoansList] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 25;

  const [sortField, setSortField] = useState('loan_code');
  const [sortOrder, setSortOrder] = useState('asc');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const handleSort = (field, order) => {
    setSortField(field);
    setSortOrder(order);
    setCurrentPage(1);
    fetchRecentLoans({ page: 1, sortBy: field, sortOrder: order });
  };

  const fetchRecentLoans = async (overrideParams = {}) => {
    setListLoading(true);
    const p = overrideParams.page !== undefined ? overrideParams.page : currentPage;
    if (p === 1) {
      recentLoanSelection.clearSelection();
    }
    const l = overrideParams.limit !== undefined ? overrideParams.limit : pageSize;
    const sb = overrideParams.sortBy !== undefined ? overrideParams.sortBy : sortField;
    const so = overrideParams.sortOrder !== undefined ? overrideParams.sortOrder : sortOrder;
    const st = overrideParams.status !== undefined ? overrideParams.status : statusFilter;
    const lt = overrideParams.loan_type !== undefined ? overrideParams.loan_type : typeFilter;

    try {
      const res = await api.getLoans({ 
        page: p, 
        limit: l, 
        customer_type: customerType,
        sortBy: sb,
        sortOrder: so,
        status: st !== 'all' ? st : undefined,
        loan_type: lt !== 'all' ? lt : undefined
      });
      const fetchedLoans = res.loans || [];
      setLoansList(prev => {
        if (p === 1) return fetchedLoans;
        const existingIds = new Set(prev.map(item => item.id));
        const newLoans = fetchedLoans.filter(item => !existingIds.has(item.id));
        return [...prev, ...newLoans];
      });
      setTotalItems(res.total || 0);
    } catch (err) {
      console.error('Error fetching recent loans:', err);
    } finally {
      setListLoading(false);
    }
  };

  const handleListScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 60) {
      if (!listLoading && loansList.length < totalItems) {
        const nextPage = currentPage + 1;
        setCurrentPage(nextPage);
      }
    }
  };

  const handleTypeFilterChange = (val) => {
    setTypeFilter(val);
    setCurrentPage(1);
    fetchRecentLoans({ page: 1, loan_type: val });
  };

  const handleStatusFilterChange = (val) => {
    setStatusFilter(val);
    setCurrentPage(1);
    fetchRecentLoans({ page: 1, status: val });
  };

  useEffect(() => {
    setSelectedLoan(null);
    setLoans([]);
    setSearchQuery('');
    setCurrentPage(1);
    fetchRecentLoans({ page: 1 });
  }, [customerType]);

  useEffect(() => {
    if (initialLoan) {
      if (typeof initialLoan === 'object' && initialLoan.id) {
        selectLoan(initialLoan);
      } else if (typeof initialLoan === 'string' || typeof initialLoan === 'number') {
        selectLoan({ id: initialLoan });
      }
      if (onClearInitialLoan) {
        onClearInitialLoan();
      }
    }
  }, [initialLoan]);

  useEffect(() => {
    if (currentPage > 1) {
      fetchRecentLoans({ page: currentPage });
    }
  }, [currentPage]);

  // Search loans handler
  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) {
      setLoans([]);
      setError('');
      fetchRecentLoans({ page: 1 });
      return;
    }

    setLoading(true);
    setError('');
    setSuccessMsg('');
    setSelectedLoan(null);
    setLoans([]);
    setSelectedInstIds([]);

    try {
      const data = await api.searchLoans(searchQuery, customerType);
      setLoans(data);
      if (data.length === 1) {
        await selectLoan(data[0]);
      } else if (data.length === 0) {
        setError(t.noLoansFound);
      }
    } catch (err) {
      setError(err.message || t.loanSearchError);
    } finally {
      setLoading(false);
    }
  };

  const handlePrintStatement = () => {
    window.print();
  };

  const handleExportStatementCSV = () => {
    if (!selectedLoan) return;

    const headers = [
      t.installmentNo,
      t.dueDate,
      t.emiAmount,
      t.otherCharges || (lang === 'ta' ? 'இதர கட்டணம்' : 'Other Charges'),
      t.paidAmount,
      lang === 'ta' ? 'மொத்த செலுத்தியது (தவணை + இதர)' : 'Total Paid (EMI + Charges)',
      t.pendingAmount || (lang === 'ta' ? 'நிலுவைத் தொகை' : 'Pending Amount'),
      lang === 'ta' ? 'மீதமுள்ள இருப்பு' : 'Balance Amount',
      t.paidDate,
      t.status
    ];

    let cumulativePaidCSV = 0;
    const totalLoanAmtCSV = parseFloat(selectedLoan.loan_amount || 0);
    const rows = visibleSchedules.map(inst => {
      const doc = getInstallmentDocumentCharges(inst.id) || 0;
      const totalPaidInst = parseFloat(inst.amount_paid || 0) + parseFloat(doc);
      cumulativePaidCSV += parseFloat(inst.amount_paid || 0);
      const balanceInst = Math.max(0, totalLoanAmtCSV - cumulativePaidCSV);

      return [
        `#${inst.installment_number}`,
        formatDate(inst.due_date),
        inst.amount_due,
        doc,
        inst.amount_paid,
        totalPaidInst,
        parseFloat(inst.amount_due || 0) - parseFloat(inst.amount_paid || 0),
        balanceInst,
        formatDate(inst.paid_date),
        inst.status === 'paid'
          ? t.completed
          : (inst.status === 'partially_paid'
            ? t.partiallyPaid
            : (showDangerWarning
              ? (lang === 'ta' ? 'நிலுவை (எச்சரிக்கை)' : 'Pending (Warning)')
              : t.pending))
      ];
    });

    const escapeCSV = (val) => {
      if (val === null || val === undefined) return '';
      let str = String(val);
      str = str.replace(/"/g, '""');
      if (str.includes(',') || str.includes('\n') || str.includes('"')) {
        return `"${str}"`;
      }
      return str;
    };

    const metaRows = [
      [t.statementReceipt],
      [t.statementGeneratedDate, new Date().toLocaleDateString('en-IN')],
      [],
      [t.fullName, selectedLoan.customer_name],
      [t.customerCode, selectedLoan.customer_code],
      [t.mobileNumber, selectedLoan.mobile],
      [t.loanCode, selectedLoan.loan_code],
      [t.loanType, selectedLoan.loan_type === 'weekly' ? t.weekly : t.monthly],
      [t.totalLoanAmount, `₹${selectedLoan.loan_amount}`],
      [t.emiAmount, `₹${selectedLoan.emi_amount}`],
      [],
    ];

    const csvContent = "\uFEFF"
      + metaRows.map(row => row.map(escapeCSV).join(',')).join('\n') + '\n'
      + headers.map(escapeCSV).join(',') + '\n'
      + rows.map(row => row.map(escapeCSV).join(',')).join('\n');

    const filename = `Statement_${selectedLoan.customer_name.replace(/\s+/g, '_')}_${selectedLoan.loan_code}.csv`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Select loan from multiple results
  const selectLoan = async (loan) => {
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      setSelectedInstIds([]);
      const fullLoan = await api.getLoanById(loan.id);
      setSelectedLoan(fullLoan);
    } catch (err) {
      setError(err.message || t.loanDetailsError);
    } finally {
      setLoading(false);
    }
  };

  const updatePaymentAmounts = (emiAmtStr, docChargesStr, mode = paymentMode) => {
    const emi = parseFloat(emiAmtStr) || 0;
    const doc = parseFloat(docChargesStr) || 0;
    const total = emi + doc;

    setAmountReceived(total.toString());

    if (mode === 'Cash') {
      setAmountCash(total.toString());
      setAmountUpi('0');
    } else if (mode === 'UPI') {
      setAmountCash('0');
      setAmountUpi(total.toString());
    } else if (mode === 'Split') {
      setAmountCash((total / 2).toString());
      setAmountUpi((total / 2).toString());
    }
  };

  const updateEditPaymentAmounts = (emiAmtStr, docChargesStr, mode = editPaymentMode) => {
    const emi = parseFloat(emiAmtStr) || 0;
    const doc = parseFloat(docChargesStr) || 0;
    const total = emi + doc;

    setEditAmountReceived(total.toString());

    if (mode === 'Cash') {
      setEditAmountCash(total.toString());
      setEditAmountUpi('0');
      setEditAmountExcess('0');
    } else if (mode === 'UPI') {
      setEditAmountCash('0');
      setEditAmountUpi(total.toString());
      setEditAmountExcess('0');
    } else if (mode === 'Excess Balance') {
      setEditAmountCash('0');
      setEditAmountUpi('0');
      setEditAmountExcess(total.toString());
    } else {
      setEditAmountCash((total / 2).toString());
      setEditAmountUpi((total / 2).toString());
      setEditAmountExcess('0');
    }
  };

  // Open collection modal
  const openCollectionModal = (inst) => {
    const remainingDue = parseFloat(inst.amount_due) - parseFloat(inst.amount_paid);
    setIsBulkPayment(false);
    setActiveInstallment(inst);
    setActiveInstallments([inst]);

    setEmiPaidAmount(remainingDue.toString());
    setDocumentCharges('');

    setAmountReceived(remainingDue.toString());
    setAmountCash(remainingDue.toString());
    setAmountUpi('0');
    setPaymentMode('Cash');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setRemarks('');
    setCollectError('');
    setShowModal(true);
  };

  const openBulkCollectionModal = (insts) => {
    const totalRemainingDue = insts.reduce((sum, inst) => {
      return sum + (parseFloat(inst.amount_due) - parseFloat(inst.amount_paid));
    }, 0);

    setIsBulkPayment(true);
    setActiveInstallment(insts[0]);
    setActiveInstallments(insts);

    setEmiPaidAmount(totalRemainingDue.toString());
    setDocumentCharges('');

    setAmountReceived(totalRemainingDue.toString());
    setAmountCash(totalRemainingDue.toString());
    setAmountUpi('0');
    setPaymentMode('Cash');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setRemarks('');
    setCollectError('');
    setShowModal(true);
  };

  // Handle split payment logic adjustments
  const handlePaymentModeChange = (mode) => {
    setPaymentMode(mode);
    updatePaymentAmounts(emiPaidAmount, documentCharges, mode);
  };

  // Submit collection
  const handleCollectSubmit = async (e) => {
    e.preventDefault();
    if (collectLoading) return;
    setCollectError('');
    setCollectLoading(true);

    const received = parseFloat(amountReceived) || 0;
    const cash = parseFloat(amountCash) || 0;
    const upi = parseFloat(amountUpi) || 0;

    if (received <= 0) {
      setCollectError('பெறப்பட்ட தொகை 0 ஐ விட அதிகமாக இருக்க வேண்டும்');
      setCollectLoading(false);
      return;
    }

    if (paymentMode === 'Split' && Math.abs(received - (cash + upi)) > 0.01) {
      setCollectError('பகுக்கப்பட்ட தொகைகள் (ரொக்கம் + இணையவழி) பெறப்பட்ட மொத்தத் தொகைக்குச் சமமாக இருக்க வேண்டும்');
      setCollectLoading(false);
      return;
    }

    try {
      if (isBulkPayment) {
        let remainingEmiAmount = parseFloat(emiPaidAmount) || 0;
        const paymentsArray = activeInstallments.map((inst, index) => {
          const instDue = parseFloat(inst.amount_due) - parseFloat(inst.amount_paid);
          let allocated = 0;
          if (index === activeInstallments.length - 1) {
            allocated = remainingEmiAmount;
          } else {
            allocated = Math.min(remainingEmiAmount, instDue);
            remainingEmiAmount -= allocated;
          }

          const instDocCharges = (index === 0) ? (parseFloat(documentCharges) || 0) : 0;

          return {
            loan_id: selectedLoan.id,
            emi_schedule_id: inst.id,
            amount_received: allocated + instDocCharges,
            document_charges: instDocCharges
          };
        });

        const payload = {
          payments: paymentsArray,
          total_amount_received: received,
          amount_cash: paymentMode === 'Cash' ? received : (paymentMode === 'UPI' ? 0 : cash),
          amount_upi: paymentMode === 'UPI' ? received : (paymentMode === 'Cash' ? 0 : upi),
          payment_mode: paymentMode,
          payment_date: paymentDate,
          remarks: remarks.trim() || null
        };

        const bulkRes = await api.collectBulkPayments(payload);
        if (bulkRes?.is_provisional) {
          setSuccessMsg(
            lang === 'ta'
              ? `ஆஃப்லைனில் சேமிக்கப்பட்டது (ஒத்திசைவு நிலுவையில்): ₹${received} · தற்காலிக ரசீது: ${bulkRes.receipt_no}`
              : `Saved offline (Pending Sync): ₹${received} · Provisional Receipt: ${bulkRes.receipt_no}`
          );
        } else {
          setSuccessMsg(lang === 'ta' ? `தேர்ந்தெடுக்கப்பட்ட தவணைகள் வசூல் தொகை ₹${received} வெற்றிகரமாகப் பதிவு செய்யப்பட்டது!` : `Bulk payment of ₹${received} collected successfully for selected installments!`);
        }
        if (bulkRes && bulkRes.bulk_group) {
          setReceiptTarget({
            groupCode: bulkRes.bulk_group,
            notice: bulkRes.is_provisional ? 'PROVISIONAL RECEIPT – PENDING SYNC' : t.collectionSavedGiveReceipt,
          });
        }
      } else {
        const payload = {
          loan_id: selectedLoan.id,
          emi_schedule_id: activeInstallment.id,
          amount_received: received,
          amount_cash: paymentMode === 'Cash' ? received : (paymentMode === 'UPI' ? 0 : cash),
          amount_upi: paymentMode === 'UPI' ? received : (paymentMode === 'Cash' ? 0 : upi),
          document_charges: parseFloat(documentCharges) || 0,
          payment_mode: paymentMode,
          payment_date: paymentDate,
          remarks
        };

        const singleRes = await api.collectPayment(payload);
        if (singleRes?.is_provisional) {
          setSuccessMsg(
            lang === 'ta'
              ? `ஆஃப்லைனில் சேமிக்கப்பட்டது (ஒத்திசைவு நிலுவையில்): ₹${received} · தற்காலிக ரசீது: ${singleRes.receipt_no}`
              : `Saved offline (Pending Sync): ₹${received} · Provisional Receipt: ${singleRes.receipt_no}`
          );
        } else {
          setSuccessMsg(lang === 'ta' ? `தவணை வசூல் தொகை ₹${received} வெற்றிகரமாகப் பதிவு செய்யப்பட்டது!` : `Payment of ₹${received} collected successfully!`);
        }
        if (singleRes && singleRes.collection_id) {
          setReceiptTarget({
            collectionId: singleRes.collection_id,
            notice: singleRes.is_provisional ? 'PROVISIONAL RECEIPT – PENDING SYNC' : t.collectionSavedGiveReceipt,
          });
        }
      }

      // Reload full loan details to refresh schedules and collections history immediately
      const fullLoan = await api.getLoanById(selectedLoan.id);
      setSelectedLoan(fullLoan);
      setSelectedInstIds([]);
      setShowModal(false);
    } catch (err) {
      setCollectError(err.message || 'நிதி நடவடிக்கையைப் பதிவிடுவதில் பிழை.');
    } finally {
      setCollectLoading(false);
    }
  };

  const getGroupedCollections = () => {
    if (!selectedLoan || !selectedLoan.collections) return [];

    const groups = {};
    const result = [];

    selectedLoan.collections.forEach(c => {
      if (!c.collection_group) {
        // Individual collection
        result.push({
          ...c,
          isGroup: false,
          displayInstallment: `#${c.installment_number}`,
          installmentNumbers: [c.installment_number],
          rawCollections: [c]
        });
      } else {
        // Grouped collection
        if (!groups[c.collection_group]) {
          groups[c.collection_group] = {
            id: c.id, // Use first collection ID for key
            collection_group: c.collection_group,
            payment_date: c.payment_date,
            payment_mode: c.payment_mode,
            collector_name: c.collector_name,
            remarks: c.remarks,
            amount_received: 0,
            document_charges: 0,
            amount_cash: 0,
            amount_upi: 0,
            amount_excess: 0,
            installmentNumbers: [],
            isGroup: true,
            rawCollections: []
          };
          result.push(groups[c.collection_group]);
        }

        const g = groups[c.collection_group];
        g.amount_received += parseFloat(c.amount_received || 0);
        g.document_charges += parseFloat(c.document_charges || 0);
        g.amount_cash += parseFloat(c.amount_cash || 0);
        g.amount_upi += parseFloat(c.amount_upi || 0);
        g.amount_excess += parseFloat(c.amount_excess || 0);
        g.installmentNumbers.push(c.installment_number);
        g.rawCollections.push(c);
      }
    });

    // Format display installment numbers for groups
    result.forEach(r => {
      if (r.isGroup) {
        r.installmentNumbers.sort((a, b) => a - b);
        r.displayInstallment = r.installmentNumbers.map(n => `#${n}`).join(', ');
      }
    });

    return result;
  };

  const openEditCollectionModal = (collection) => {
    setEditingCollection(collection);

    const docCharges = parseFloat(collection.document_charges || 0);
    const received = parseFloat(collection.amount_received || 0);
    const emi = Math.max(0, received - docCharges);

    setEditEmiPaidAmount(emi.toString());
    setEditDocumentCharges(docCharges.toString());

    setEditAmountReceived(collection.amount_received.toString());
    setEditPaymentMode(collection.payment_mode);
    setEditAmountCash(collection.amount_cash.toString());
    setEditAmountUpi(collection.amount_upi.toString());
    setEditAmountExcess(collection.amount_excess.toString());
    setEditPaymentDate(collection.payment_date ? collection.payment_date.split(/[T ]/)[0] : '');
    setEditRemarks(collection.remarks || '');
    setEditError('');

    // Construct editGroupSchedules
    const rawColls = collection.isGroup ? collection.rawCollections : [collection];
    const eligible = (selectedLoan.schedules || []).filter(s => {
      const inGroup = rawColls.some(rc => rc.emi_schedule_id === s.id);
      return s.status !== 'paid' || inGroup;
    }).map(s => {
      const inGroup = rawColls.some(rc => rc.emi_schedule_id === s.id);
      const existingColl = rawColls.find(rc => rc.emi_schedule_id === s.id);
      return {
        id: s.id,
        installment_number: s.installment_number,
        amount_due: parseFloat(s.amount_due),
        amount_paid: parseFloat(s.amount_paid),
        checked: inGroup,
        collection_id: existingColl ? existingColl.id : null,
        amount_received: existingColl ? parseFloat(existingColl.amount_received) : parseFloat(s.amount_due) - parseFloat(s.amount_paid)
      };
    });
    setEditGroupSchedules(eligible);

    setShowEditModal(true);
  };

  const recalculateEditTotal = (schedulesList, mode = editPaymentMode) => {
    let total = 0;
    schedulesList.forEach(s => {
      if (s.checked) {
        total += parseFloat(s.amount_received || 0);
      }
    });
    setEditAmountReceived(total.toString());

    if (mode === 'Cash') {
      setEditAmountCash(total.toString());
      setEditAmountUpi('0');
      setEditAmountExcess('0');
    } else if (mode === 'UPI') {
      setEditAmountCash('0');
      setEditAmountUpi(total.toString());
      setEditAmountExcess('0');
    } else if (mode === 'Excess Balance') {
      setEditAmountCash('0');
      setEditAmountUpi('0');
      setEditAmountExcess(total.toString());
    } else {
      setEditAmountCash((total / 2).toString());
      setEditAmountUpi((total / 2).toString());
      setEditAmountExcess('0');
    }
  };

  const handleToggleEditSchedule = (scheduleId) => {
    const updated = editGroupSchedules.map(s => {
      if (s.id === scheduleId) {
        return { ...s, checked: !s.checked };
      }
      return s;
    });
    setEditGroupSchedules(updated);
    recalculateEditTotal(updated);
  };

  const handleEditScheduleAmountChange = (scheduleId, val) => {
    const updated = editGroupSchedules.map(s => {
      if (s.id === scheduleId) {
        return { ...s, amount_received: val };
      }
      return s;
    });
    setEditGroupSchedules(updated);
    recalculateEditTotal(updated);
  };

  const handleEditCollectionSubmit = async (e) => {
    e.preventDefault();
    setEditError('');
    setEditLoading(true);

    const received = parseFloat(editAmountReceived);
    let cash = parseFloat(editAmountCash || 0);
    let upi = parseFloat(editAmountUpi || 0);
    let excess = parseFloat(editAmountExcess || 0);
    const doc = parseFloat(editDocumentCharges || 0);

    if (isNaN(received) || received <= 0) {
      setEditError('குறைந்தது ஒரு தவணையையாவது தேர்ந்தெடுத்து தொகை உள்ளிடவும்');
      setEditLoading(false);
      return;
    }

    if (editPaymentMode === 'Cash') {
      cash = received;
      upi = 0;
      excess = 0;
    } else if (editPaymentMode === 'UPI') {
      cash = 0;
      upi = received;
      excess = 0;
    } else if (editPaymentMode === 'Excess Balance') {
      cash = 0;
      upi = 0;
      excess = received;
    } else {
      const sum = cash + upi + excess;
      if (Math.abs(received - sum) > 0.01) {
        setEditError('ரொக்கம், UPI மற்றும் கூடுதல் இருப்புத் தொகையின் கூட்டுத்தொகை மொத்த வசூல் தொகைக்குச் சமமாக இருக்க வேண்டும்.');
        setEditLoading(false);
        return;
      }
    }

    try {
      const activeSchedules = editGroupSchedules.filter(s => s.checked);
      if (activeSchedules.length === 0) {
        setEditError('குறைந்தது ஒரு தவணையையாவது தேர்ந்தெடுக்க வேண்டும்');
        setEditLoading(false);
        return;
      }

      const groupCode = editingCollection.collection_group || `COLL-${Date.now()}`;

      await api.updateBulkCollection(groupCode, {
        payment_date: editPaymentDate,
        payment_mode: editPaymentMode,
        remarks: editRemarks,
        total_amount_received: received,
        amount_cash: cash,
        amount_upi: upi,
        amount_excess: excess,
        payments: activeSchedules.map(s => ({
          id: s.collection_id,
          loan_id: selectedLoan.id,
          emi_schedule_id: s.id,
          amount_received: parseFloat(s.amount_received),
          document_charges: doc
        }))
      });

      // Reload full loan details to refresh schedules and collections
      const fullLoan = await api.getLoanById(selectedLoan.id);
      setSelectedLoan(fullLoan);

      setShowEditModal(false);
      setSuccessMsg('வசூல் தொகை வெற்றிகரமாக திருத்தப்பட்டது!');
    } catch (err) {
      setEditError(err.message || 'திருத்துவதில் பிழை ஏற்பட்டது.');
    } finally {
      setEditLoading(false);
    }
  };

  const handleCancelCollection = (collection) => {
    setCancelTarget(collection);
  };

  const reloadSelectedLoan = async () => {
    if (!selectedLoan) return;
    const fullLoan = await api.getLoanById(selectedLoan.id);
    setSelectedLoan(fullLoan);
  };

  // Called from CancelEntryModal with the (optional) reason
  const confirmCancelCollection = async (reason) => {
    const collection = cancelTarget;
    if (collection.rawCollections && collection.rawCollections.length > 0) {
      for (const rc of collection.rawCollections) {
        await api.deleteCollection(rc.id, reason);
      }
    } else if (collection.id) {
      await api.deleteCollection(collection.id, reason);
    }
    setCancelTarget(null);
    setError('');
    setSuccessMsg(t.cancelledSuccess);
    await reloadSelectedLoan();
  };

  const handleRestoreCancelled = async (entry) => {
    const confirmMsg = entry.isGroup ? t.restoreBulkConfirm : t.restoreConfirm;
    if (!window.confirm(confirmMsg)) return;
    setRestoringId(entry.collection_group || entry.id);
    setError('');
    setSuccessMsg('');
    try {
      if (entry.rawCollections && entry.rawCollections.length > 0) {
        for (const rc of entry.rawCollections) {
          await api.restoreCollection(rc.id);
        }
      } else {
        await api.restoreCollection(entry.id);
      }
      setSuccessMsg(t.restoredSuccess);
      await reloadSelectedLoan();
    } catch (err) {
      setError(err.message || 'Error');
    } finally {
      setRestoringId(null);
    }
  };

  // Cancelled payments of this loan, grouped like the collection history (one row per bulk entry)
  const getGroupedCancelledCollections = () => {
    const rows = (selectedLoan && selectedLoan.cancelled_collections) || [];
    const groups = {};
    const result = [];
    rows.forEach(c => {
      if (!c.collection_group) {
        result.push({ ...c, isGroup: false, installmentNumbers: [c.installment_number] });
        return;
      }
      if (!groups[c.collection_group]) {
        groups[c.collection_group] = {
          ...c,
          isGroup: true,
          amount_received: 0,
          document_charges: 0,
          installmentNumbers: []
        };
        result.push(groups[c.collection_group]);
      }
      const g = groups[c.collection_group];
      g.amount_received += parseFloat(c.amount_received || 0);
      g.document_charges += parseFloat(c.document_charges || 0);
      g.installmentNumbers.push(c.installment_number);
    });
    result.forEach(r => r.installmentNumbers.sort((a, b) => a - b));
    return result;
  };

  const filteredRecentLoans = loansList.filter(loan => {
    if (typeFilter !== 'all' && loan.loan_type !== typeFilter) return false;
    if (statusFilter === 'disbursed' && (!loan.disbursed_amount || parseFloat(loan.disbursed_amount) <= 0)) return false;
    if (statusFilter === 'completed' && loan.status !== 'completed') return false;
    return true;
  });
  const sortedRecentLoans = sortTableData(filteredRecentLoans, sortField, sortOrder);

  const recentLoanSelection = useTableSelection({
    rows: sortedRecentLoans,
    getRowKey: (loan) => String(loan.id),
    getAmount: (loan) => loan.loan_amount,
    resetTrigger: `${typeFilter}|${statusFilter}|${sortField}|${sortOrder}|${customerType}`,
  });

  const disbursementRows = selectedLoan?.disbursements || [];
  const disbursementSelection = useTableSelection({
    rows: disbursementRows,
    getRowKey: (log, idx) => String(log.id || idx),
    getAmount: (log) => log.disbursed_amount,
    resetTrigger: `${selectedLoan?.id || ''}|${disbursementRows.length}`,
  });

  const groupedCollectionRows = selectedLoan ? getGroupedCollections() : [];
  const collectionHistorySelection = useTableSelection({
    rows: groupedCollectionRows,
    getRowKey: (c) => String(c.collection_group || c.id),
    getAmount: (c) => c.amount_received,
    resetTrigger: `${selectedLoan?.id || ''}|${groupedCollectionRows.length}`,
  });

  const groupedCancelledRows = selectedLoan ? getGroupedCancelledCollections() : [];
  const cancelledHistorySelection = useTableSelection({
    rows: groupedCancelledRows,
    getRowKey: (c) => String(c.collection_group || c.id),
    getAmount: (c) => c.amount_received,
    resetTrigger: `${selectedLoan?.id || ''}|${groupedCancelledRows.length}`,
  });

  const handlePrintReceipt = (collection) => {
    if (collection.collection_group) {
      setReceiptTarget({ groupCode: collection.collection_group });
    } else {
      setReceiptTarget({ collectionId: collection.id });
    }
  };

  const openDisburseModal = async () => {
    if (!selectedLoan || !selectedLoan.schedules) return;

    setDisburseError('');
    setDisburseDate(new Date().toISOString().split('T')[0]);
    setDisburseRemarks('');
    setCustomBalance('');
    setEditingDisbursementLog(null);

    try {
      const fullLoan = await api.getLoanById(selectedLoan.id);
      setSelectedLoan(fullLoan);

      const totalLoanAmt = parseFloat(fullLoan.loan_amount || 0);
      const prevDisbursed = parseFloat(fullLoan.disbursed_amount || 0);
      const rem = Math.max(0, totalLoanAmt - prevDisbursed);

      setDisburseAmount(rem > 0 ? rem.toString() : '');
      setNewEmiAmount((fullLoan.emi_amount || '').toString());

      const paidSchedules = (fullLoan.schedules || []).filter(s => s.status === 'paid');
      setPaidDuesCount(paidSchedules.length);
      setTotalPaidAmount((fullLoan.schedules || []).reduce((sum, s) => sum + parseFloat(s.amount_paid || 0), 0));
    } catch (e) {
      setDisburseAmount('');
    }

    setShowDisburseModal(true);
  };

  const handleEditDisbursementLog = (log) => {
    setEditingDisbursementLog(log);
    setDisburseDate(log.disbursed_date ? log.disbursed_date.split(/[T ]/)[0] : new Date().toISOString().split('T')[0]);
    setDisburseAmount(log.disbursed_amount ? log.disbursed_amount.toString() : '');
    setCustomBalance(log.remaining_balance !== null && log.remaining_balance !== undefined ? log.remaining_balance.toString() : '');
    setDisburseRemarks(log.remarks || '');
    setNewEmiAmount((selectedLoan?.emi_amount || '').toString());
    setDisburseError('');
    setShowDisburseModal(true);
  };

  const handleDeleteDisbursementLog = async (disbursementId) => {
    const confirmMsg = lang === 'ta'
      ? 'இந்த தொகையளிப்புப் பதிவை நீக்க விரும்புகிறீர்களா? இது தொகையளிக்கப்பட்ட மொத்த தொகையை மறுகணக்கீடு செய்யும்.'
      : 'Are you sure you want to delete this disbursement record? This will recalculate total disbursed amount.';

    if (!window.confirm(confirmMsg)) return;

    setLoading(true);
    try {
      await api.deleteLoanDisbursement(disbursementId);
      setSuccessMsg(lang === 'ta' ? 'தொகையளிப்புப் பதிவு நீக்கப்பட்டது!' : 'Disbursement record deleted successfully!');

      if (selectedLoan) {
        const fullLoan = await api.getLoanById(selectedLoan.id);
        setSelectedLoan(fullLoan);
      }
    } catch (err) {
      setError(err.message || 'நீக்குவதில் பிழை ஏற்பட்டது.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisburseSubmit = async (e) => {
    e.preventDefault();
    setDisburseError('');
    setDisburseLoading(true);

    const amt = parseFloat(disburseAmount);
    const newEmi = parseFloat(newEmiAmount);

    if (isNaN(amt) || amt <= 0) {
      setDisburseError('வழங்கப்பட்ட தொகை செல்லுபடியாகும் நேர்மறை எண்ணாக இருக்க வேண்டும்');
      setDisburseLoading(false);
      return;
    }

    if (isNaN(newEmi) || newEmi <= 0) {
      setDisburseError('புதிய தவணைத் தொகை நேர்மறை எண்ணாக இருக்க வேண்டும்');
      setDisburseLoading(false);
      return;
    }

    try {
      const payload = {
        disbursed_amount: amt,
        disbursed_date: disburseDate,
        new_emi_amount: newEmi,
        remarks: disburseRemarks.trim() || null,
        remaining_balance: customBalance !== '' ? parseFloat(customBalance) : null
      };

      if (editingDisbursementLog) {
        await api.updateLoanDisbursement(editingDisbursementLog.id, payload);
      } else {
        await api.disburseLoan(selectedLoan.id, payload);
      }

      const fullLoan = await api.getLoanById(selectedLoan.id);
      setSelectedLoan(fullLoan);

      setShowDisburseModal(false);
      setEditingDisbursementLog(null);
      setDisburseAmount('');
      setDisburseRemarks('');
      setCustomBalance('');
      setSuccessMsg(lang === 'ta'
        ? (editingDisbursementLog ? 'தொகையளிப்புப் பதிவு வெற்றிகரமாக திருத்தப்பட்டது!' : `தொகையளிப்பு வெற்றிகரமாகப் பதிவு செய்யப்பட்டது! வழங்கப்பட்டது: ₹${amt}.`)
        : (editingDisbursementLog ? 'Disbursement record updated successfully!' : `Disbursement payment recorded successfully! Disbursed: ₹${amt}.`)
      );
    } catch (err) {
      setDisburseError(err.message || t.disbursementError);
    } finally {
      setDisburseLoading(false);
    }
  };

  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  const todayStr = new Date().toISOString().split('T')[0];
  const visibleSchedules = selectedLoan?.schedules || [];

  const unpaidSchedules = (selectedLoan?.schedules || []).filter(inst => {
    const instDate = inst.due_date ? inst.due_date.split(/[T ]/)[0] : '';
    return instDate <= todayStr && inst.status !== 'paid';
  });
  const unpaidCount = unpaidSchedules.length;
  const unpaidTotalAmount = unpaidSchedules.reduce((sum, inst) => {
    return sum + Math.max(0, parseFloat(inst.amount_due || 0) - parseFloat(inst.amount_paid || 0));
  }, 0);
  const showDangerWarning = unpaidCount >= 2;

  const getInstallmentDocumentCharges = (instId) => {
    if (!selectedLoan || !selectedLoan.collections) return 0;
    return selectedLoan.collections
      .filter(c => Number(c.emi_schedule_id) === Number(instId))
      .reduce((sum, c) => sum + parseFloat(c.document_charges || 0), 0);
  };

  return (
    <div className={!selectedLoan ? 'page-fixed-shell' : ''}>
      {selectedLoan && (
        <div className="print-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div className="print-title">{t.brandName}</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>
              {t.statementGeneratedDate}: {new Date().toLocaleDateString('en-IN')}
            </div>
          </div>
          <p style={{ margin: '0.25rem 0 0.75rem 0', fontWeight: 700, fontSize: '1.1rem', borderBottom: '1px solid #000', paddingBottom: '4px', textTransform: 'uppercase' }}>
            {t.collectStatement}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px 20px', fontSize: '0.85rem', marginBottom: '1rem', marginTop: '0.5rem' }}>
            <div><strong>{t.fullName}:</strong> {selectedLoan.customer_name}</div>
            <div><strong>{t.customerCode}:</strong> {selectedLoan.customer_code}</div>
            <div><strong>{t.mobileNumber}:</strong> {selectedLoan.mobile}</div>

            <div><strong>{t.loanCode}:</strong> {selectedLoan.loan_code}</div>
            <div><strong>{t.loanType}:</strong> {selectedLoan.loan_type === 'weekly' ? t.weekly : t.monthly}</div>
            <div><strong>{t.startDate}:</strong> {formatDate(selectedLoan.start_date)}</div>

            <div><strong>{t.totalLoanAmount}:</strong> ₹{parseFloat(selectedLoan.loan_amount).toLocaleString('en-IN')}</div>
            <div><strong>{t.emiAmount}:</strong> ₹{parseFloat(selectedLoan.emi_amount).toLocaleString('en-IN')}</div>
            <div><strong>{t.tenureCount}:</strong> {selectedLoan.no_of_count}</div>
          </div>
        </div>
      )}

      {selectedLoan ? (
        <StickyPageHeader
          title={t.navCollection}
          backLabel={t.backToList}
          onBack={() => {
            setSelectedLoan(null);
            setLoans([]);
            setSearchQuery('');
            setCurrentPage(1);
            fetchRecentLoans({ page: 1 });
          }}
        />
      ) : (
        <div className="page-header no-print">
          <h1 className="page-title">{t.navCollection}</h1>
        </div>
      )}

      {successMsg && <div className="alert alert-success no-print"><CheckCircle2 size={18} /> {successMsg}</div>}
      {error && <div className="alert alert-danger no-print"><AlertCircle size={18} /> {error}</div>}

      {!selectedLoan ? (
        <>
          {/* Customer Complete Chit History */}
          <CustomerChitHistory customerType={customerType} onOpenLoan={selectLoan} />

          {/* Search Bar */}
          <form onSubmit={handleSearch} className="search-container card no-print">
            <div className="search-input-wrapper">
              <Search className="search-icon" size={20} />
              <input
                type="text"
                className="form-control"
                placeholder={t.searchCustomerPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary search-btn" disabled={loading}>
              {loading ? t.loading : t.search}
            </button>
          </form>

          {/* Multiple Loans Picker */}
          {loans.length > 1 && (
            <div className="card" style={{ marginBottom: '0.6rem' }}>
              <h3 className="card-title">{t.search}</h3>
              <div className="table-wrapper">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t.fullName}</th>
                      <th>{t.customerCode}</th>
                      <th>{t.code}</th>
                      <th>{t.amount}</th>
                      <th>{t.emiAmount}</th>
                      <th>{t.loanType}</th>
                      <th>{t.startDate}</th>
                      <th>{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loans.map(loan => (
                      <tr key={loan.id}>
                        <td><strong>{loan.customer_name}</strong></td>
                        <td>{loan.customer_code}</td>
                        <td><span className="badge badge-info">{loan.loan_code}</span></td>
                        <td>₹{parseFloat(loan.loan_amount).toLocaleString('en-IN')}</td>
                        <td>₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}</td>
                        <td><span className="badge badge-success">{loan.loan_type === 'weekly' ? t.weekly : t.monthly}</span></td>
                        <td>{formatDate(loan.start_date)}</td>
                        <td>
                          <button className="btn btn-primary btn-sm" onClick={() => selectLoan(loan)}>
                            {t.selectBtn}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Recent Loan Agreements Table */}
          <div className="card table-card" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.45rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>
                <FileText size={20} className="brand-icon" />
                {t.collectionLedger}
              </h3>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  className="form-control"
                  value={typeFilter}
                  onChange={(e) => handleTypeFilterChange(e.target.value)}
                  style={{ fontSize: '0.8rem', height: '32px', padding: '0 0.5rem' }}
                >
                  <option value="all">{t.allTypes || 'All Types'}</option>
                  <option value="weekly">{t.weekly || 'Weekly'}</option>
                  <option value="monthly">{t.monthly || 'Monthly'}</option>
                </select>

                <select
                  className="form-control"
                  value={statusFilter}
                  onChange={(e) => handleStatusFilterChange(e.target.value)}
                  style={{ fontSize: '0.8rem', height: '32px', padding: '0 0.5rem' }}
                >
                  <option value="all">{t.allStatuses || 'All Statuses'}</option>
                  <option value="disbursed">{t.active || 'Active'}</option>
                  <option value="completed">{t.completed || 'Completed'}</option>
                </select>
              </div>
            </div>

            <TableSelectionSummary
              selectedCount={recentLoanSelection.selectedCount}
              totalAmount={recentLoanSelection.selectedTotalAmount}
              amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த கடன் தொகை:' : 'Selected Total Loan Amount:'}
              onClear={recentLoanSelection.clearSelection}
            />

            <div className="table-wrapper" onScroll={handleListScroll}>
              <table className="table" style={{ fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                      <SelectAllCheckbox
                        checked={recentLoanSelection.allDisplayedSelected}
                        indeterminate={recentLoanSelection.someDisplayedSelected}
                        disabled={sortedRecentLoans.length === 0}
                        onChange={recentLoanSelection.toggleAll}
                      />
                    </th>
                    <SortableHeader
                      label={t.code}
                      field="loan_code"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label={t.fullName}
                      field="customer_name"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label={t.customerCode}
                      field="customer_code"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label={t.amount}
                      field="loan_amount"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label={t.emiAmount}
                      field="emi_amount"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label={t.loanType}
                      field="loan_type"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <th>{t.disbursedDetails}</th>
                    <SortableHeader
                      label={t.status}
                      field="status"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <th>{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {listLoading && currentPage === 1 ? (
                    <tr>
                      <td colSpan="10" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                      </td>
                    </tr>
                  ) : sortedRecentLoans.length === 0 ? (
                    <tr>
                      <td colSpan="10" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        {t.noLoansFound}
                      </td>
                    </tr>
                  ) : (
                    sortedRecentLoans.map((loan, idx) => (
                      <tr key={loan.id}>
                        <td className="no-print" style={{ textAlign: 'center' }}>
                          <RowCheckbox
                            checked={recentLoanSelection.isSelected(loan, idx)}
                            onChange={(checked) => recentLoanSelection.toggleRow(loan, idx, checked)}
                            ariaLabel={`Select ${loan.loan_code || loan.customer_name || `loan ${idx + 1}`}`}
                          />
                        </td>
                        <td><span className="badge badge-info">{loan.loan_code}</span></td>
                          <td><strong>{loan.customer_name}</strong></td>
                          <td>{loan.customer_code}</td>
                          <td><strong>₹{parseFloat(loan.loan_amount).toLocaleString('en-IN')}</strong></td>
                          <td>₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}</td>
                          <td style={{ textTransform: 'capitalize' }}>
                            <span className={`badge badge-${loan.loan_type === 'weekly' ? 'success' : 'info'}`}>
                              {loan.loan_type === 'weekly' ? t.weekly : t.monthly}
                            </span>
                          </td>
                          <td>
                            {loan.disbursed_amount ? (
                              <span style={{ color: 'var(--info)', fontWeight: 600 }}>₹{parseFloat(loan.disbursed_amount).toLocaleString('en-IN')}</span>
                            ) : (
                              <span style={{ color: 'var(--warning)', fontWeight: 500 }}>{t.outstandingBalance}</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge badge-${loan.status === 'active' ? 'success' : (loan.status === 'completed' ? 'info' : 'warning')}`}>
                              {loan.status === 'active' ? t.active : (loan.status === 'completed' ? t.completed : t.closed)}
                            </span>
                          </td>
                          <td>
                            <button className="btn btn-primary btn-sm" onClick={() => selectLoan(loan)}>
                              {t.selectBtn}
                            </button>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>

            {/* List Status Info */}
            {totalItems > 0 && (
              <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  {lang === 'ta'
                    ? `${totalItems} பதிவுகளில் 1 முதல் ${loansList.length} வரை காட்டுகிறது`
                    : `Showing 1 to ${loansList.length} of ${totalItems} entries`}
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Selected Loan Details & Schedules */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%' }}>
          {/* Top Panel: 2-Column Grid (Left: Account Info, Right: Installment Schedule) */}
          <div className="split-layout-form" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 350px) 1fr', gap: '1.25rem', width: '100%', alignItems: 'start' }}>
            
            {/* LEFT COLUMN: Account Information Card */}
            <div className="card" style={{ margin: 0, padding: '0.75rem 0.9rem' }}>
              <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', marginBottom: '0.5rem' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.fullName}</div>
                <div style={{ color: 'var(--primary)', fontSize: '1.15rem', fontWeight: 700 }}>
                  {selectedLoan.customer_name} <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500 }}>({selectedLoan.customer_code})</span>
                </div>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.5rem', fontSize: '0.825rem' }}>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.mobileNumber}</div>
                    <div style={{ fontWeight: 600 }}>{selectedLoan.mobile || '-'}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.nominee || (lang === 'ta' ? 'வாரிசுதாரர்' : 'Nominee')}</div>
                    <div style={{ fontWeight: 600 }}>{selectedLoan.nominee_name || '-'}</div>
                  </div>
                  {selectedLoan.aadhaar_number && (
                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.aadhaarNumber || (lang === 'ta' ? 'ஆதார் எண்' : 'Aadhaar Number')}</div>
                      <div style={{ fontWeight: 600 }}>{selectedLoan.aadhaar_number}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* Loan Details Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.825rem', marginBottom: '0.75rem' }}>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.loanCode}</div>
                  <div style={{ fontWeight: 700 }}>
                    {selectedLoan.loan_code} <span style={{ textTransform: 'capitalize', color: 'var(--primary)', fontSize: '0.7rem' }}>({selectedLoan.loan_type === 'weekly' ? t.weekly : t.monthly})</span>
                  </div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.totalLoanAmount}</div>
                  <div style={{ fontWeight: 700 }}>₹{parseFloat(selectedLoan.loan_amount).toLocaleString('en-IN')}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.emiAmount}</div>
                  <div style={{ fontWeight: 700 }}>₹{parseFloat(selectedLoan.emi_amount).toLocaleString('en-IN')}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.tenureCount}</div>
                  <div style={{ fontWeight: 700 }}>{selectedLoan.no_of_count}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.startDate}</div>
                  <div style={{ fontWeight: 700 }}>{formatDate(selectedLoan.start_date)}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.status}</div>
                  <div style={{ fontWeight: 700 }}>
                    <span className={`badge badge-${selectedLoan.status === 'active' ? 'success' : 'info'}`} style={{ textTransform: 'capitalize' }}>
                      {selectedLoan.status === 'active' ? t.active : (selectedLoan.status === 'completed' ? t.completed : t.closed)}
                    </span>
                  </div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.45rem 0.6rem', borderRadius: 'var(--border-radius-md)', gridColumn: 'span 2' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t.disbursementStatus}</div>
                  <div style={{ fontWeight: 700, marginTop: '2px' }}>
                    {(() => {
                      const totalL = parseFloat(selectedLoan.loan_amount || 0);
                      const totalD = parseFloat(selectedLoan.disbursed_amount || 0);
                      const remB = Math.max(0, totalL - totalD);

                      if (totalD > 0 && remB === 0) {
                        return <span className="badge badge-success">{t.fullyDisbursed} (₹{totalD.toLocaleString('en-IN')})</span>;
                      } else if (totalD > 0) {
                        return <span className="badge badge-warning">{t.partiallyDisbursed} (₹{totalD.toLocaleString('en-IN')} / ₹{totalL.toLocaleString('en-IN')})</span>;
                      } else {
                        return <span className="badge badge-danger">{t.notDisbursed}</span>;
                      }
                    })()}
                  </div>
                </div>
              </div>

              {showDangerWarning && (
                <div style={{ backgroundColor: '#fee2e2', color: '#b91c1c', padding: '0.5rem 0.65rem', borderRadius: 'var(--border-radius-md)', marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700 }}>{lang === 'ta' ? 'எச்சரிக்கை' : 'Warning'}</div>
                  <div style={{ fontWeight: 700, fontSize: '0.78rem' }}>
                    {lang === 'ta' 
                      ? `இந்தக் கணக்கில் ${unpaidCount} தவணைகள் செலுத்தப்படவில்லை! (நிலுவை: ₹${unpaidTotalAmount.toLocaleString('en-IN')})` 
                      : `There are ${unpaidCount} unpaid EMIs! (Pending: ₹${unpaidTotalAmount.toLocaleString('en-IN')})`}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                {selectedLoan.status === 'active' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => openDisburseModal()}
                  >
                    {selectedLoan.disbursed_amount ? t.disbursementDetailsEdit : t.disburseChit}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={() => setSelectedLoan(null)}
                >
                  {lang === 'ta' ? 'மாற்று / தேடு' : 'Change / Search Loan'}
                </button>
                {isAdminUser && !selectedLoan.is_recycled && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => setShowRecycleConfirm(true)}
                  >
                    <Trash2 size={14} /> Move to Recycle Bin
                  </button>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Installment Schedule Card */}
            <div className="card" style={{ margin: 0, width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>{t.installmentSchedule}</h3>
              <div className="no-print" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                {selectedInstIds.length > 0 && (
                  <button
                    className="btn btn-primary"
                    style={{
                      background: 'linear-gradient(135deg, var(--primary), #1d4ed8)',
                      fontWeight: 'bold',
                      padding: '0.4rem 0.85rem',
                      fontSize: '0.85rem'
                    }}
                    onClick={() => {
                      const selectedInsts = visibleSchedules.filter(inst => selectedInstIds.includes(inst.id));
                      openBulkCollectionModal(selectedInsts);
                    }}
                  >
                    {lang === 'ta' ? `தேர்ந்தெடுக்கப்பட்டவற்றை செலுத்து (₹${visibleSchedules
                        .filter(inst => selectedInstIds.includes(inst.id))
                        .reduce((sum, inst) => sum + (parseFloat(inst.amount_due) - parseFloat(inst.amount_paid)), 0)
                      })` : `Pay Selected (${selectedInstIds.length}) - ₹${visibleSchedules
                      .filter(inst => selectedInstIds.includes(inst.id))
                      .reduce((sum, inst) => sum + (parseFloat(inst.amount_due) - parseFloat(inst.amount_paid)), 0)
                    }`}
                  </button>
                )}
                <button className="btn btn-secondary btn-sm" onClick={handlePrintStatement}>
                  {t.print}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={handleExportStatementCSV}>
                  {t.exportCSV}
                </button>
              </div>
            </div>

            {showDangerWarning && (
              <div style={{ backgroundColor: '#fee2e2', borderRadius: 'var(--border-radius-md)', padding: '0.75rem 1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <AlertCircle size={18} color="#b91c1c" />
                <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: '0.875rem' }}>
                  {lang === 'ta' 
                    ? `இந்தக் கணக்கில் ${unpaidCount} தவணைகள் செலுத்தப்படவில்லை! (மொத்த நிலுவைத் தொகை: ₹${unpaidTotalAmount.toLocaleString('en-IN')})` 
                    : `There are ${unpaidCount} unpaid EMIs on this account! (Total Pending: ₹${unpaidTotalAmount.toLocaleString('en-IN')})`}
                </span>
              </div>
            )}
            <div className="table-wrapper" style={{ maxWidth: '100%', maxHeight: '420px', overflow: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '40px' }} className="no-print">
                      {visibleSchedules.some(inst => inst.status !== 'paid') && (
                        <input
                          type="checkbox"
                          style={{ transform: 'scale(1.2)', cursor: 'pointer' }}
                          checked={
                            visibleSchedules
                              .filter(inst => inst.status !== 'paid')
                              .every(inst => selectedInstIds.includes(inst.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              const pendingIds = visibleSchedules
                                .filter(inst => inst.status !== 'paid')
                                .map(inst => inst.id);
                              setSelectedInstIds(pendingIds);
                            } else {
                              setSelectedInstIds([]);
                            }
                          }}
                        />
                      )}
                    </th>
                    <th>{t.installmentNo}</th>
                    <th>{t.startDate}</th>
                    <th>{t.emiAmount}</th>
                    <th>{t.otherCharges || (lang === 'ta' ? 'இதர கட்டணம்' : 'Other Charges')}</th>
                    <th>{t.paidAmount}</th>
                    <th style={{ color: 'var(--success)' }}>{lang === 'ta' ? 'மொத்த வசூல்' : 'Total Paid'}</th>
                    <th>{t.pendingAmount || (lang === 'ta' ? 'நிலுவைத் தொகை' : 'Pending Amount')}</th>
                    <th style={{ color: 'var(--primary)' }}>{lang === 'ta' ? 'இருப்புத் தொகை' : 'Balance Amount'}</th>
                    <th>{t.paidDate}</th>
                    <th>{t.status}</th>
                    <th style={{ textAlign: 'right' }}>{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const getInstCollectionGroupKey = (inst) => {
                      if (!selectedLoan || !selectedLoan.collections) return null;
                      const col = selectedLoan.collections.find(c => Number(c.emi_schedule_id) === Number(inst.id));
                      if (!col) return null;
                      return col.collection_group ? col.collection_group : `SINGLE-${col.id}`;
                    };

                    const getInstCollectionRecord = (inst) => {
                      if (!selectedLoan || !selectedLoan.collections) return null;
                      const groupedList = getGroupedCollections();
                      const col = selectedLoan.collections.find(c => Number(c.emi_schedule_id) === Number(inst.id));
                      if (!col) return null;
                      if (col.collection_group) {
                        return groupedList.find(g => g.collection_group === col.collection_group) || col;
                      }
                      return col;
                    };

                    // Pre-compute rowSpan map based on Collection Transaction Key
                    const collectionRowSpans = [];
                    let spanIdx = 0;
                    while (spanIdx < visibleSchedules.length) {
                      const currentInst = visibleSchedules[spanIdx];
                      const groupKey = getInstCollectionGroupKey(currentInst);

                      if (!groupKey) {
                        collectionRowSpans[spanIdx] = { span: 1, skip: false, colRecord: null };
                        spanIdx++;
                        continue;
                      }

                      let spanCount = 1;
                      while (
                        spanIdx + spanCount < visibleSchedules.length &&
                        getInstCollectionGroupKey(visibleSchedules[spanIdx + spanCount]) === groupKey
                      ) {
                        spanCount++;
                      }

                      const colRecord = getInstCollectionRecord(currentInst);
                      collectionRowSpans[spanIdx] = { span: spanCount, skip: false, colRecord };
                      for (let k = 1; k < spanCount; k++) {
                        collectionRowSpans[spanIdx + k] = { span: 0, skip: true, colRecord: null };
                      }
                      spanIdx += spanCount;
                    }

                    const getStandardDateStr = (dateVal) => {
                      if (!dateVal) return '';
                      const str = String(dateVal).split(/[T ]/)[0].trim();
                      if (str.includes('/')) {
                        const parts = str.split('/');
                        if (parts.length === 3) {
                          if (parts[2].length === 4) {
                            return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
                          }
                          if (parts[0].length === 4) {
                            return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
                          }
                        }
                      }
                      return str;
                    };

                    const totalLoanAmount = parseFloat(selectedLoan ? selectedLoan.loan_amount : 0) || 0;
                    let cumulativePaid = 0;

                    return visibleSchedules.map((inst, idx) => {
                      const docCharges = parseFloat(getInstallmentDocumentCharges(inst.id) || 0);
                      const instPaid = parseFloat(inst.amount_paid || 0);
                      const totalPaidIncCharges = instPaid + docCharges;
                      cumulativePaid += instPaid;
                      const runningBalance = Math.max(0, totalLoanAmount - cumulativePaid);

                      const colRec = collectionRowSpans[idx]?.colRecord || getInstCollectionRecord(inst);
                      const effectivePaidDate = inst.paid_date || (colRec ? colRec.payment_date : null);
                      const dueDateStr = getStandardDateStr(inst.due_date);
                      const paidDateStr = getStandardDateStr(effectivePaidDate);
                      const isPaidLate = Boolean(effectivePaidDate && dueDateStr && paidDateStr > dueDateStr);
                      const isExtraPaid = totalPaidIncCharges > parseFloat(inst.amount_due || 0);
                      const isGreenTotalPaid = (isPaidLate || isExtraPaid) && totalPaidIncCharges > 0;

                      const currentGroupKey = getInstCollectionGroupKey(inst);
                      const nextGroupKey = idx < visibleSchedules.length - 1 ? getInstCollectionGroupKey(visibleSchedules[idx + 1]) : null;
                      const isGroupEnd = currentGroupKey !== null && currentGroupKey !== nextGroupKey;
                      const rowBorderStyle = isGroupEnd ? { borderBottom: '2.5px solid #000000' } : {};

                      return (
                        <tr key={inst.id}>
                          <td className="no-print" style={rowBorderStyle}>
                            {inst.status !== 'paid' && selectedLoan.status === 'active' ? (
                              <input
                                type="checkbox"
                                style={{ transform: 'scale(1.2)', cursor: 'pointer' }}
                                checked={selectedInstIds.includes(inst.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedInstIds([...selectedInstIds, inst.id]);
                                  } else {
                                    setSelectedInstIds(selectedInstIds.filter(id => id !== inst.id));
                                  }
                                }}
                              />
                            ) : null}
                          </td>
                          <td style={rowBorderStyle}><strong>#{inst.installment_number}</strong></td>
                          <td style={rowBorderStyle}>{formatDate(inst.due_date)}</td>
                          <td style={rowBorderStyle}>₹{inst.amount_due}</td>
                          <td style={rowBorderStyle}>₹{docCharges.toLocaleString('en-IN')}</td>
                          <td style={rowBorderStyle}>
                            {isPaidLate ? (
                              <span style={{ backgroundColor: '#fef08a', color: '#dc2626', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', border: '1px solid #facc15', display: 'inline-block' }}>
                                ₹{inst.amount_paid}
                              </span>
                            ) : (
                              <span>
                                ₹{inst.amount_paid}
                              </span>
                            )}
                          </td>
                          <td style={rowBorderStyle}>
                            {isPaidLate ? (
                              <span style={{ backgroundColor: '#fef08a', color: '#dc2626', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', border: '1px solid #facc15', display: 'inline-block' }}>
                                ₹{totalPaidIncCharges.toLocaleString('en-IN')}
                              </span>
                            ) : (
                              <strong style={{ color: isGreenTotalPaid ? '#16a34a' : 'inherit' }}>
                                ₹{totalPaidIncCharges.toLocaleString('en-IN')}
                              </strong>
                            )}
                          </td>
                          <td style={rowBorderStyle}>
                            {(() => {
                              const pendingAmt = Math.max(0, parseFloat(inst.amount_due || 0) - parseFloat(inst.amount_paid || 0));
                              const instDate = getStandardDateStr(inst.due_date);
                              const isOverdue = instDate < todayStr && pendingAmt > 0;

                              if (isOverdue) {
                                return (
                                  <span style={{ color: 'var(--danger)', fontWeight: 700 }}>
                                    ₹{pendingAmt.toLocaleString('en-IN')}
                                  </span>
                                );
                              }

                              return (
                                <span>
                                  ₹{pendingAmt.toLocaleString('en-IN')}
                                </span>
                              );
                            })()}
                          </td>
                          <td style={rowBorderStyle}>
                            <strong style={{ color: 'var(--primary)' }}>
                              ₹{runningBalance.toLocaleString('en-IN')}
                            </strong>
                          </td>
                          {!collectionRowSpans[idx].skip && (
                            <td
                              rowSpan={collectionRowSpans[idx].span}
                              style={{
                                verticalAlign: 'middle',
                                backgroundColor: collectionRowSpans[idx].span > 1 ? 'var(--bg-tertiary)' : 'transparent',
                                padding: '0.5rem 0.75rem',
                                borderLeft: '3px solid #000000',
                                ...rowBorderStyle
                              }}
                            >
                              {(inst.paid_date || colRec?.payment_date) ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                  <div style={{ fontWeight: 700 }}>{formatDate(inst.paid_date || colRec?.payment_date)}</div>

                                  {collectionRowSpans[idx].colRecord && (
                                    <div style={{ fontSize: '0.75rem' }}>
                                      {isPaidLate ? (
                                        <span style={{ backgroundColor: '#fef08a', color: '#dc2626', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', border: '1px solid #facc15', display: 'inline-block' }}>
                                          ₹{parseFloat(collectionRowSpans[idx].colRecord.amount_received || 0).toLocaleString('en-IN')}
                                        </span>
                                      ) : (
                                        <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                                          ₹{parseFloat(collectionRowSpans[idx].colRecord.amount_received || 0).toLocaleString('en-IN')}
                                        </span>
                                      )}
                                      {parseFloat(collectionRowSpans[idx].colRecord.document_charges || 0) > 0 && (
                                        <div style={{ fontSize: '0.675rem', color: 'var(--danger)' }}>
                                          +₹{parseFloat(collectionRowSpans[idx].colRecord.document_charges).toLocaleString('en-IN')} {lang === 'ta' ? 'கட்டணம்' : 'charges'}
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {collectionRowSpans[idx].span > 1 && (
                                    <span className="badge badge-info" style={{ fontSize: '0.65rem', padding: '2px 5px' }}>
                                      {lang === 'ta' ? `${collectionRowSpans[idx].span} தவணைகள் வசூல்` : `${collectionRowSpans[idx].span} EMIs Group`}
                                    </span>
                                  )}

                                  {collectionRowSpans[idx].colRecord && (
                                    <div style={{ display: 'flex', gap: '4px', marginTop: '2px', flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        style={{ padding: '2px 6px', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                        onClick={() => openEditCollectionModal(collectionRowSpans[idx].colRecord)}
                                        title={t.edit}
                                      >
                                        <Pencil size={11} /> {t.edit}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-danger btn-sm"
                                        style={{ padding: '2px 6px', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                        onClick={() => handleCancelCollection(collectionRowSpans[idx].colRecord)}
                                        title={lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                                      >
                                        <Trash2 size={11} /> {lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>-</span>
                              )}
                            </td>
                          )}
                          <td style={rowBorderStyle}>
                            {(() => {
                              const instDate = getStandardDateStr(inst.due_date);
                              const isOverdue = instDate < todayStr && inst.status !== 'paid';

                              if (inst.status === 'paid') {
                                return (
                                  <div>
                                    <span className="badge badge-success">
                                      {t.completedStatus}
                                    </span>
                                    {isPaidLate && (
                                      <div style={{ marginTop: '3px' }}>
                                        <span style={{ backgroundColor: '#fef08a', color: '#dc2626', fontSize: '0.7rem', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', border: '1px solid #facc15', display: 'inline-block' }}>
                                          {lang === 'ta' ? 'தாமதக் கட்டணம்' : 'Delay Paid'}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                );
                              } else if (inst.status === 'partially_paid') {
                                return (
                                  <span className="badge badge-info">
                                    {t.partiallyPaid}
                                  </span>
                                );
                              } else if (isOverdue) {
                                return (
                                  <span className="badge badge-danger">
                                    {lang === 'ta' ? 'நிலுவை (எச்சரிக்கை)' : 'PENDING (WARNING)'}
                                  </span>
                                );
                              } else {
                                return (
                                  <span className="badge badge-warning">
                                    {t.pending}
                                  </span>
                                );
                              }
                            })()}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {inst.status !== 'paid' && selectedLoan.status === 'active' ? (
                              <button className="btn btn-primary btn-sm" onClick={() => openCollectionModal(inst)}>
                                {t.collectPayment}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t.completedStatus}</span>
                            )}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Full Width Card: Disbursement History Log (placed right above Collection History) */}
        {selectedLoan.disbursements && selectedLoan.disbursements.length > 0 && (
          <div className="card" style={{ margin: 0, width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>📋 {t.disbursementHistory}</h3>
              <span className="badge badge-info">{selectedLoan.disbursements.length} {lang === 'ta' ? 'பதிவுகள்' : 'entries'}</span>
            </div>
            <TableSelectionSummary
              selectedCount={disbursementSelection.selectedCount}
              totalAmount={disbursementSelection.selectedTotalAmount}
              amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த தொகையளிப்பு:' : 'Selected Total Disbursed:'}
              onClear={disbursementSelection.clearSelection}
            />
            <div className="table-wrapper">
              <table className="table" style={{ fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                      <SelectAllCheckbox
                        checked={disbursementSelection.allDisplayedSelected}
                        indeterminate={disbursementSelection.someDisplayedSelected}
                        disabled={disbursementRows.length === 0}
                        onChange={disbursementSelection.toggleAll}
                      />
                    </th>
                    <th>#</th>
                    <th>{t.disbursedDateText}</th>
                    <th>{t.disbursedAmountText}</th>
                    <th>{t.remainingUndisbursedBalance}</th>
                    <th>{t.disbursementRemarks}</th>
                    <th>{t.collectedBy}</th>
                    <th style={{ textAlign: 'center' }}>{lang === 'ta' ? 'செயல்கள்' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {disbursementRows.map((log, idx) => (
                    <tr key={log.id || idx}>
                      <td className="no-print" style={{ textAlign: 'center' }}>
                        <RowCheckbox
                          checked={disbursementSelection.isSelected(log, idx)}
                          onChange={(checked) => disbursementSelection.toggleRow(log, idx, checked)}
                          ariaLabel={`Select disbursement ${idx + 1}`}
                        />
                      </td>
                      <td>{idx + 1}</td>
                      <td>{formatDate(log.disbursed_date)}</td>
                      <td style={{ fontWeight: 700, color: 'var(--success)' }}>₹{parseFloat(log.disbursed_amount).toLocaleString('en-IN')}</td>
                      <td style={{ fontWeight: 600, color: parseFloat(log.remaining_balance) > 0 ? 'var(--warning)' : 'var(--text-muted)' }}>
                        ₹{parseFloat(log.remaining_balance || 0).toLocaleString('en-IN')}
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{log.remarks || '-'}</td>
                      <td>{log.created_by_name || '-'}</td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            title={lang === 'ta' ? 'திருத்து' : 'Edit'}
                            style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            onClick={() => handleEditDisbursementLog(log)}
                          >
                            <Pencil size={13} color="var(--primary)" /> {lang === 'ta' ? 'திருத்து' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            title={lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                            style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            onClick={() => handleDeleteDisbursementLog(log.id)}
                          >
                            <Trash2 size={13} /> {lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Full width card for Collection History */}
        {selectedLoan.collections && selectedLoan.collections.length > 0 && (
          <div className="card" style={{ marginTop: '0.5rem', width: '100%' }}>
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1rem', fontWeight: 700 }}>
                <FileText size={20} className="brand-icon" /> {lang === 'ta' ? 'வசூல் வரலாறு (Collection History)' : 'Collection History'}
              </h3>
              <TableSelectionSummary
                selectedCount={collectionHistorySelection.selectedCount}
                totalAmount={collectionHistorySelection.selectedTotalAmount}
                amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த வசூல் தொகை:' : 'Selected Total Received:'}
                onClear={collectionHistorySelection.clearSelection}
              />
              <div className="table-wrapper">
                <table className="table" style={{ fontSize: '0.9rem' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                        <SelectAllCheckbox
                          checked={collectionHistorySelection.allDisplayedSelected}
                          indeterminate={collectionHistorySelection.someDisplayedSelected}
                          disabled={groupedCollectionRows.length === 0}
                          onChange={collectionHistorySelection.toggleAll}
                        />
                      </th>
                      <th>{t.date}</th>
                      <th>{t.installmentNo}</th>
                      <th>{lang === 'ta' ? 'பெறப்பட்ட மொத்தத் தொகை' : 'Total Received'}</th>
                      <th>{lang === 'ta' ? 'ஆவணக் கட்டணம்' : 'Doc Charges'}</th>
                      <th>{t.cash}</th>
                      <th>{t.upi}</th>
                      <th>{t.excessBalance}</th>
                      <th>{t.paymentMode}</th>
                      <th>{t.collectedBy}</th>
                      <th>{t.remarks}</th>
                      <th style={{ textAlign: 'right', paddingRight: '1rem' }}>{t.tamilActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedCollectionRows.map((c, idx) => (
                      <tr key={c.collection_group || c.id}>
                        <td className="no-print" style={{ textAlign: 'center' }}>
                          <RowCheckbox
                            checked={collectionHistorySelection.isSelected(c, idx)}
                            onChange={(checked) => collectionHistorySelection.toggleRow(c, idx, checked)}
                            ariaLabel={`Select collection ${c.displayInstallment || idx + 1}`}
                          />
                        </td>
                        <td>{formatDate(c.payment_date)}</td>
                        <td><strong>{c.displayInstallment}</strong></td>
                        <td style={{ color: 'var(--primary)', fontWeight: 700 }}>₹{parseFloat(c.amount_received).toLocaleString('en-IN')}</td>
                        <td style={{ color: 'var(--danger)', fontWeight: 600 }}>₹{parseFloat(c.document_charges || 0).toLocaleString('en-IN')}</td>
                        <td>₹{c.amount_cash.toLocaleString('en-IN')}</td>
                        <td>₹{c.amount_upi.toLocaleString('en-IN')}</td>
                        <td>₹{c.amount_excess.toLocaleString('en-IN')}</td>
                        <td>
                          <span className={`badge badge-${c.payment_mode === 'Cash' ? 'success' : (c.payment_mode === 'UPI' ? 'info' : 'warning')}`}>
                            {c.payment_mode === 'Cash' ? t.cash : (c.payment_mode === 'UPI' ? t.upi : (c.payment_mode === 'Excess Balance' ? t.excessBalance : t.partialCollection))}
                          </span>
                        </td>
                        <td>{c.collector_name || 'Staff'}</td>
                        <td style={{ fontSize: '0.8rem', maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={c.remarks}>{c.remarks || '-'}</td>
                        <td style={{ textAlign: 'right', paddingRight: '1rem' }}>
                          <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'flex-end' }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => handlePrintReceipt(c)} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <Printer size={13} /> {t.receipt}
                            </button>
                            <button className="btn btn-secondary btn-sm" onClick={() => openEditCollectionModal(c)}>
                              {t.edit}
                            </button>
                            <button className="btn btn-danger btn-sm" onClick={() => handleCancelCollection(c)}>
                              {lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        {/* Cancelled payments of this loan (can be restored) */}
        {selectedLoan.cancelled_collections && selectedLoan.cancelled_collections.length > 0 && (
          <div className="card no-print" style={{ marginTop: '0.5rem', width: '100%', borderLeft: '3px solid var(--danger)' }}>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem', fontWeight: 700 }}>
              <Ban size={18} style={{ color: 'var(--danger)' }} /> {t.cancelledPayments} ({groupedCancelledRows.length})
            </h3>
            <TableSelectionSummary
              selectedCount={cancelledHistorySelection.selectedCount}
              totalAmount={cancelledHistorySelection.selectedTotalAmount}
              amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட ரத்து தொகை:' : 'Selected Total Cancelled Amount:'}
              onClear={cancelledHistorySelection.clearSelection}
            />
            <div className="table-wrapper">
              <table className="table" style={{ fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                      <SelectAllCheckbox
                        checked={cancelledHistorySelection.allDisplayedSelected}
                        indeterminate={cancelledHistorySelection.someDisplayedSelected}
                        disabled={groupedCancelledRows.length === 0}
                        onChange={cancelledHistorySelection.toggleAll}
                      />
                    </th>
                    <th>{t.paymentDate}</th>
                    <th>{t.installmentNo}</th>
                    <th>{lang === 'ta' ? 'தொகை' : 'Amount'}</th>
                    <th>{t.cancelledOn}</th>
                    <th>{t.cancelledBy}</th>
                    <th>{t.reasonLabel}</th>
                    <th style={{ textAlign: 'right', paddingRight: '1rem' }}>{t.tamilActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedCancelledRows.map((c, idx) => (
                    <tr key={c.collection_group || c.id}>
                      <td className="no-print" style={{ textAlign: 'center' }}>
                        <RowCheckbox
                          checked={cancelledHistorySelection.isSelected(c, idx)}
                          onChange={(checked) => cancelledHistorySelection.toggleRow(c, idx, checked)}
                          ariaLabel={`Select cancelled entry ${idx + 1}`}
                        />
                      </td>
                      <td>{formatDate(c.payment_date)}</td>
                      <td>
                        <strong>{c.installmentNumbers.map(n => `#${n}`).join(', ')}</strong>
                        {c.isGroup && <span className="badge badge-warning" style={{ marginLeft: '4px', fontSize: '0.6rem' }}>{t.bulkEntry}</span>}
                      </td>
                      <td style={{ fontWeight: 700, textDecoration: 'line-through', color: 'var(--text-muted)' }}>
                        ₹{parseFloat(c.amount_received).toLocaleString('en-IN')}
                      </td>
                      <td>{c.cancelled_at ? `${formatDate(c.cancelled_at)} ${String(c.cancelled_at).split(/[T ]/)[1]?.slice(0, 5) || ''}` : '-'}</td>
                      <td>{c.cancelled_by_name || '-'}</td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--danger)', maxWidth: '200px' }}>{c.cancel_reason || '-'}</td>
                      <td style={{ textAlign: 'right', paddingRight: '1rem' }}>
                        <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'flex-end' }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => handlePrintReceipt(c)} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Printer size={13} /> {t.receipt}
                          </button>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => handleRestoreCancelled(c)}
                            disabled={restoringId !== null}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                          >
                            {restoringId === (c.collection_group || c.id)
                              ? <RefreshCw size={13} style={{ animation: 'spin 1.5s linear infinite' }} />
                              : <RotateCcw size={13} />}
                            {t.restore}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </div>
      )}

      {receiptTarget && (
        <ReceiptModal
          collectionId={receiptTarget.collectionId}
          groupCode={receiptTarget.groupCode}
          notice={receiptTarget.notice}
          onClose={() => setReceiptTarget(null)}
        />
      )}

      {cancelTarget && (
        <CancelEntryModal
          summary={
            <>
              <div><strong>{selectedLoan?.customer_name}</strong> · {selectedLoan?.loan_code}</div>
              <div>
                {formatDate(cancelTarget.payment_date)} · {cancelTarget.displayInstallment || `#${cancelTarget.installment_number}`} ·{' '}
                <strong>₹{parseFloat(cancelTarget.amount_received || 0).toLocaleString('en-IN')}</strong>
              </div>
            </>
          }
          onConfirm={confirmCancelCollection}
          onClose={() => setCancelTarget(null)}
        />
      )}

      {/* Collection Modal Dialog */}
      {showModal && (activeInstallment || activeInstallments.length > 0) && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">
                {isBulkPayment
                  ? (lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட தவணைகள் வசூல் பதிவு' : 'Collect Selected Installments')
                  : (lang === 'ta' ? 'தவணைத் தொகை வசூல் பதிவு' : 'Collect EMI Payment')}
              </h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>×</button>
            </div>

            {collectError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{collectError}</div>}

            <form onSubmit={handleCollectSubmit}>
              {isBulkPayment ? (
                <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="form-label">{lang === 'ta' ? 'தவணைகள்' : 'Selected Installments'}</label>
                    <input type="text" className="form-control" value={activeInstallments.map(i => `#${i.installment_number}`).join(', ')} disabled />
                  </div>
                  <div>
                    <label className="form-label">{lang === 'ta' ? 'மொத்த நிலுவை' : 'Total Pending'}</label>
                    <input type="text" className="form-control" value={`₹${activeInstallments.reduce((sum, inst) => sum + (parseFloat(inst.amount_due) - parseFloat(inst.amount_paid)), 0)}`} disabled />
                  </div>
                </div>
              ) : (
                activeInstallment && (
                  <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div>
                      <label className="form-label">{t.installmentNo}</label>
                      <input type="text" className="form-control" value={`#${activeInstallment.installment_number}`} disabled />
                    </div>
                    <div>
                      <label className="form-label">{lang === 'ta' ? 'நிலுவைத் தொகை' : 'Pending Amount'}</label>
                      <input type="text" className="form-control" value={`₹${activeInstallment.amount_due}`} disabled />
                    </div>
                  </div>
                )
              )}

              <div className="form-group">
                <label className="form-label">{t.date}</label>
                <FormattedDateInput
                  className="form-control"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label className="form-label">{lang === 'ta' ? 'தவணைத் தொகை (₹)' : 'EMI Payment Amount (₹)'}</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-control"
                    value={emiPaidAmount}
                    onChange={(e) => {
                      setEmiPaidAmount(e.target.value);
                      updatePaymentAmounts(e.target.value, documentCharges);
                    }}
                    required
                  />
                </div>
                <div>
                  <label className="form-label">
                    {lang === 'ta' ? 'ஆவணக் கட்டணம் (₹)' : 'Document Charges (₹)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control"
                    value={documentCharges}
                    onChange={(e) => {
                      setDocumentCharges(e.target.value);
                      updatePaymentAmounts(emiPaidAmount, e.target.value);
                    }}
                    placeholder="e.g. 200"
                  />
                  {(() => {
                    const collectedDoc = (selectedLoan?.collections || []).reduce((sum, c) => sum + parseFloat(c.document_charges || 0), 0);
                    return collectedDoc > 0 ? (
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                        {t.previouslyCollectedDocCharges}: ₹{collectedDoc.toLocaleString('en-IN')}
                      </span>
                    ) : null;
                  })()}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{lang === 'ta' ? 'பெறப்பட்ட மொத்தத் தொகை (₹)' : 'Total Amount Received (₹)'}</label>
                <input
                  type="number"
                  step="0.01"
                  className="form-control"
                  value={amountReceived}
                  disabled
                  style={{ backgroundColor: 'var(--bg-secondary)', fontWeight: 'bold' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t.paymentMode}</label>
                <select
                  className="form-control"
                  value={paymentMode}
                  onChange={(e) => handlePaymentModeChange(e.target.value)}
                  required
                >
                  <option value="Cash">{t.cash}</option>
                  <option value="UPI">{t.upi}</option>
                  <option value="Split">{lang === 'ta' ? 'பகுதி வசூல் (ரொக்கம் + இணையவழி)' : 'Split Collection (Cash + UPI)'}</option>
                </select>
              </div>

              {paymentMode === 'Split' && (
                <div className="split-form">
                  <div className="form-group row" style={{ marginBottom: 0 }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>{lang === 'ta' ? 'ரொக்கம் பகுதி (₹)' : 'Cash Portion (₹)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={amountCash}
                        onChange={(e) => setAmountCash(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>{lang === 'ta' ? 'இணையவழி பகுதி (₹)' : 'UPI Portion (₹)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={amountUpi}
                        onChange={(e) => setAmountUpi(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">{t.remarks}</label>
                <textarea
                  className="form-control"
                  placeholder={t.remarksOptional}
                  rows="2"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  {t.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={collectLoading}>
                  {collectLoading ? t.loading : t.confirmCollectionBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Collection Modal Dialog */}
      {showEditModal && editingCollection && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">{t.editCollectionTitle}</h3>
              <button className="modal-close" onClick={() => setShowEditModal(false)}>×</button>
            </div>

            {editError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{editError}</div>}

            <form onSubmit={handleEditCollectionSubmit}>
              <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.75rem' }}>
                <div>
                  <label className="form-label">{t.loanCodeLabel}</label>
                  <input type="text" className="form-control" value={selectedLoan.loan_code} disabled style={{ backgroundColor: 'var(--bg-secondary)' }} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{t.date}</label>
                <FormattedDateInput
                  className="form-control"
                  value={editPaymentDate}
                  onChange={(e) => setEditPaymentDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 700 }}>
                  {lang === 'ta' ? 'தவணை பட்டியல் (Installments)' : 'Installments List'}
                </label>
                <div style={{
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--border-radius-sm)',
                  padding: '0.75rem',
                  maxHeight: '180px',
                  overflowY: 'auto',
                  backgroundColor: 'var(--bg-tertiary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem'
                }}>
                  {editGroupSchedules.map(s => {
                    const due = s.amount_due - (s.collection_id ? (s.amount_paid - s.amount_received) : s.amount_paid);
                    return (
                      <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', fontSize: '0.85rem' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', margin: 0, fontWeight: s.checked ? 'bold' : 'normal' }}>
                          <input
                            type="checkbox"
                            checked={s.checked}
                            onChange={() => handleToggleEditSchedule(s.id)}
                          />
                          <span>#{s.installment_number} ({lang === 'ta' ? 'நிலுவை' : 'Due'}: ₹{Math.max(0, due).toLocaleString('en-IN')})</span>
                        </label>
                        {s.checked && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>₹</span>
                            <input
                              type="number"
                              step="0.01"
                              className="form-control"
                              style={{ width: '90px', height: '28px', padding: '2px 6px', fontSize: '0.8rem', margin: 0 }}
                              value={s.amount_received}
                              onChange={(e) => handleEditScheduleAmountChange(s.id, e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">{lang === 'ta' ? 'பெறப்பட்ட மொத்தத் தொகை (₹)' : 'Total Amount Received (₹)'}</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-control"
                    value={editAmountReceived}
                    disabled
                    style={{ backgroundColor: 'var(--bg-secondary)', fontWeight: 'bold' }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{lang === 'ta' ? 'ஆவணக் கட்டணம் (₹)' : 'Document Charges (₹)'}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control"
                    value={editDocumentCharges}
                    onChange={(e) => setEditDocumentCharges(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{t.paymentMode}</label>
                <select
                  className="form-control"
                  value={editPaymentMode}
                  onChange={(e) => {
                    const mode = e.target.value;
                    setEditPaymentMode(mode);
                    const amt = parseFloat(editAmountReceived) || 0;
                    if (mode === 'Cash') {
                      setEditAmountCash(amt.toString());
                      setEditAmountUpi('0');
                      setEditAmountExcess('0');
                    } else if (mode === 'UPI') {
                      setEditAmountCash('0');
                      setEditAmountUpi(amt.toString());
                      setEditAmountExcess('0');
                    } else if (mode === 'Excess Balance') {
                      setEditAmountCash('0');
                      setEditAmountUpi('0');
                      setEditAmountExcess(amt.toString());
                    }
                  }}
                  required
                >
                  <option value="Cash">{t.cash}</option>
                  <option value="UPI">{t.upi}</option>
                  <option value="Excess Balance">{t.excessBalance}</option>
                  <option value="Split">{lang === 'ta' ? 'பகுதி வசூல் (ரொக்கம் + இணையவழி + கூடுதல் இருப்பு)' : 'Split Collection (Cash + UPI + Excess)'}</option>
                </select>
              </div>

              {editPaymentMode === 'Split' && (
                <div className="split-form" style={{ background: 'var(--bg-secondary)', padding: '0.75rem', borderRadius: '4px', marginBottom: '1rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>{lang === 'ta' ? 'ரொக்கம் (₹)' : 'Cash (₹)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editAmountCash}
                        onChange={(e) => setEditAmountCash(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>{lang === 'ta' ? 'இணையவழி (₹)' : 'UPI (₹)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editAmountUpi}
                        onChange={(e) => setEditAmountUpi(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>{lang === 'ta' ? 'கூடுதல் இருப்பு (₹)' : 'Excess (₹)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editAmountExcess}
                        onChange={(e) => setEditAmountExcess(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">{t.remarks}</label>
                <textarea
                  className="form-control"
                  placeholder={t.remarksOptional}
                  rows="2"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditModal(false)}>
                  {t.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={editLoading}>
                  {editLoading ? t.loading : t.saveChangesBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Disbursement Modal Dialog */}
      {showDisburseModal && selectedLoan && (() => {
        const totalLoanAmt = parseFloat(selectedLoan.loan_amount || 0);
        const totalDisbursed = parseFloat(selectedLoan.disbursed_amount || 0);
        const remainingBal = Math.max(0, totalLoanAmt - totalDisbursed);
        const inputAmt = parseFloat(disburseAmount || 0);
        const calcRemainingAfterInput = Math.max(0, remainingBal - inputAmt);
        const disbursementsLog = selectedLoan.disbursements || [];

        return (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '850px', width: '90vw', maxHeight: '90vh', overflowY: 'auto' }}>
              <div className="modal-header">
                <h3 className="modal-title">{t.disburseChit} - {selectedLoan.loan_code}</h3>
                <button className="modal-close" onClick={() => setShowDisburseModal(false)}>×</button>
              </div>

              {disburseError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{disburseError}</div>}

              {/* Disbursement Summary Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginBottom: '1rem', fontSize: '0.85rem' }}>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--border-radius-sm)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.totalLoanAmount}</div>
                  <div style={{ fontWeight: 800, color: 'var(--primary)' }}>₹{totalLoanAmt.toLocaleString('en-IN')}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--border-radius-sm)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.totalDisbursedSoFar}</div>
                  <div style={{ fontWeight: 800, color: 'var(--success)' }}>₹{totalDisbursed.toLocaleString('en-IN')}</div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--border-radius-sm)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.remainingUndisbursedBalance}</div>
                  <div style={{ fontWeight: 800, color: remainingBal > 0 ? 'var(--warning)' : 'var(--text-muted)' }}>
                    ₹{remainingBal.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Disbursement Log History Table */}
              {disbursementsLog.length > 0 && (
                <div style={{ marginBottom: '1.25rem' }}>
                  <h4 style={{ fontSize: '0.85rem', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span>📋</span> {t.disbursementHistory} ({disbursementsLog.length})
                  </h4>
                  <div className="table-wrapper" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    <table className="table" style={{ fontSize: '0.8rem' }}>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>{t.disbursedDateText}</th>
                          <th>{t.disbursedAmountText}</th>
                          <th>{t.remainingUndisbursedBalance}</th>
                          <th>{t.disbursementRemarks}</th>
                          <th style={{ textAlign: 'center' }}>{lang === 'ta' ? 'செயல்கள்' : 'Actions'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {disbursementsLog.map((log, idx) => (
                          <tr key={log.id || idx}>
                            <td>{idx + 1}</td>
                            <td>{formatDate(log.disbursed_date)}</td>
                            <td style={{ fontWeight: 700, color: 'var(--success)' }}>₹{parseFloat(log.disbursed_amount).toLocaleString('en-IN')}</td>
                            <td>₹{parseFloat(log.remaining_balance || 0).toLocaleString('en-IN')}</td>
                            <td style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{log.remarks || '-'}</td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.3rem' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  title={lang === 'ta' ? 'திருத்து' : 'Edit'}
                                  style={{ padding: '0.15rem 0.4rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                  onClick={() => handleEditDisbursementLog(log)}
                                >
                                  <Pencil size={12} color="var(--primary)" /> {lang === 'ta' ? 'திருத்து' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  title={lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                                  style={{ padding: '0.15rem 0.4rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                  onClick={() => handleDeleteDisbursementLog(log.id)}
                                >
                                  <Trash2 size={12} /> {lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Add New or Edit Disbursement Form */}
              <form onSubmit={handleDisburseSubmit}>
                <h4 style={{ fontSize: '0.85rem', marginBottom: '0.75rem', color: 'var(--primary)' }}>
                  {editingDisbursementLog
                    ? (lang === 'ta' ? '✏️ தொகையளிப்புப் பதிவைத் திருத்து' : '✏️ Edit Disbursement Record')
                    : `➕ ${t.addDisbursement}`}
                </h4>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label">{t.disbursedDateText} <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <FormattedDateInput
                      className="form-control"
                      value={disburseDate}
                      onChange={(e) => setDisburseDate(e.target.value)}
                      min={selectedLoan ? selectedLoan.start_date.split(/[T ]/)[0] : undefined}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t.disbursedAmountText} (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      className="form-control"
                      placeholder="Amount to disburse"
                      value={disburseAmount}
                      onChange={(e) => setDisburseAmount(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label">{t.newEmiAmountText} <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      className="form-control"
                      value={newEmiAmount}
                      onChange={(e) => setNewEmiAmount(e.target.value)}
                      required
                    />
                    <div style={{ fontSize: '0.7rem', color: 'var(--info)', marginTop: '0.2rem' }}>
                      {lang === 'ta' ? '💡 இந்த புதிய தவணைத் தொகை தொகையளிப்பு தேதிக்கு பிறகு வரும் தவணைகளுக்கு மட்டுமே பொருந்தும்' : '💡 Applies to future EMIs after disbursement date'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label">{t.remainingUndisbursedBalance} (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-control"
                      placeholder={`Suggested: ₹${calcRemainingAfterInput}`}
                      value={customBalance !== '' ? customBalance : (calcRemainingAfterInput >= 0 ? calcRemainingAfterInput.toString() : '0')}
                      onChange={(e) => setCustomBalance(e.target.value)}
                    />
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      {lang === 'ta' ? `பரிந்துரைக்கப்பட்ட இருப்பு: ₹${calcRemainingAfterInput.toLocaleString('en-IN')}` : `Auto-suggested default: ₹${calcRemainingAfterInput.toLocaleString('en-IN')}`}
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t.disbursementRemarks}</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="e.g. 1st Tranche / Cheque payment..."
                      value={disburseRemarks}
                      onChange={(e) => setDisburseRemarks(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowDisburseModal(false)}>
                    {t.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" style={{ background: 'linear-gradient(135deg, var(--primary), #0066cc)', border: 'none' }} disabled={disburseLoading}>
                    {disburseLoading ? t.loading : t.confirmDisbursementBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Move to Recycle Bin Confirmation Modal (Admin-only) */}
      {showRecycleConfirm && selectedLoan && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '430px', padding: '1.25rem', margin: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Trash2 size={18} color="#dc2626" /> Move to Recycle Bin
            </h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to move chit <strong>{selectedLoan.loan_code}</strong> ({selectedLoan.customer_name}) to the Recycle Bin?
              <br />
              All customer, installment, and payment history will be preserved and can be restored anytime from the Recycle Bin.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowRecycleConfirm(false)}
                disabled={recycleLoading}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={recycleLoading}
                onClick={async () => {
                  setRecycleLoading(true);
                  setError('');
                  try {
                    await api.moveLoanToRecycleBin(selectedLoan.id);
                    setShowRecycleConfirm(false);
                    setSuccessMsg(`Chit ${selectedLoan.loan_code} moved to Recycle Bin.`);
                    setSelectedLoan(null);
                    setCurrentPage(1);
                    fetchRecentLoans({ page: 1 });
                  } catch (err) {
                    setError(err.message || 'Failed to move chit to Recycle Bin');
                  } finally {
                    setRecycleLoading(false);
                  }
                }}
              >
                {recycleLoading ? t.loading : 'Confirm Move to Recycle Bin'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
