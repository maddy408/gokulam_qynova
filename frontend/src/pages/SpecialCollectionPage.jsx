import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Search, PlusCircle, Trash2, IndianRupee, Calendar, AlertCircle, CheckCircle2, RefreshCw, User, Eye, RotateCcw, ArrowLeft, Pencil, X, Printer } from 'lucide-react';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import DataTablePagination from '../components/DataTablePagination';
import { SortableHeader, sortTableData } from '../utils/tableUtils';
import ReceiptModal from '../components/ReceiptModal';
import CancelEntryModal from '../components/CancelEntryModal';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

export default function SpecialCollectionPage({ onSelectIndividualLoan }) {
  const { lang, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef(null);

  // Nominee filter states
  const [nomineesList, setNomineesList] = useState([]);
  const [selectedNomineeId, setSelectedNomineeId] = useState('');
  const [selectedNomineeSearch, setSelectedNomineeSearch] = useState('');
  const [showNomineeDropdown, setShowNomineeDropdown] = useState(false);
  const [searchedLoansList, setSearchedLoansList] = useState([]);
  const [nomineeSearchLoading, setNomineeSearchLoading] = useState(false);
  const nomineeDropdownRef = useRef(null);

  const nomineeSearchTimerRef = useRef(null);
  const nomineeSearchAbortRef = useRef(null);
  const loanSearchTimerRef = useRef(null);
  const loanSearchAbortRef = useRef(null);

  useEffect(() => {
    return () => {
      if (nomineeSearchTimerRef.current) clearTimeout(nomineeSearchTimerRef.current);
      if (nomineeSearchAbortRef.current) nomineeSearchAbortRef.current.abort();
      if (loanSearchTimerRef.current) clearTimeout(loanSearchTimerRef.current);
      if (loanSearchAbortRef.current) loanSearchAbortRef.current.abort();
    };
  }, []);

  const handleNomineeSearchChange = (val) => {
    setSelectedNomineeSearch(val);
    setSelectedNomineeId('');
    setShowNomineeDropdown(true);

    if (nomineeSearchTimerRef.current) clearTimeout(nomineeSearchTimerRef.current);
    if (nomineeSearchAbortRef.current) nomineeSearchAbortRef.current.abort();

    const trimmed = val.trim();
    if (!trimmed) {
      setSearchedLoansList([]);
      setNomineeSearchLoading(false);
      return;
    }

    setNomineeSearchLoading(true);
    nomineeSearchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      nomineeSearchAbortRef.current = controller;
      try {
        const data = await api.searchLoans(trimmed, 'special', { signal: controller.signal });
        setSearchedLoansList(data || []);
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.error('Error searching loans for nominee dropdown:', err);
        }
      } finally {
        if (nomineeSearchAbortRef.current === controller) {
          setNomineeSearchLoading(false);
        }
      }
    }, 250);
  };

  // Added loans for bulk collections
  const [addedLoans, setAddedLoans] = useState([]);
  // Optional document charges per loan in the basket: { [loanId]: amount }
  const [basketDocCharges, setBasketDocCharges] = useState({});

  // Receipt & cancel dialogs
  const [receiptTarget, setReceiptTarget] = useState(null); // { groupCode, notice }
  const [cancelSummary, setCancelSummary] = useState(null); // bulk summary row being cancelled

  // Payment overall details
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [amountCash, setAmountCash] = useState('0');
  const [amountUpi, setAmountUpi] = useState('0');
  const [remarks, setRemarks] = useState('');

  // Page level message states
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);

  // Recent bulk summaries state
  const [recentSummaries, setRecentSummaries] = useState([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [selectedSummaryModal, setSelectedSummaryModal] = useState(null);
  const [loadLastLoading, setLoadLastLoading] = useState(false);

  // Bulk batch edit states
  const [isEditingBatch, setIsEditingBatch] = useState(false);
  const [editBatchDate, setEditBatchDate] = useState('');
  const [editBatchMode, setEditBatchMode] = useState('Cash');
  const [editBatchRemarks, setEditBatchRemarks] = useState('');
  const [editBatchCash, setEditBatchCash] = useState('0');
  const [editBatchUpi, setEditBatchUpi] = useState('0');
  const [editBatchExcess, setEditBatchExcess] = useState('0');
  const [editBatchItems, setEditBatchItems] = useState([]);
  const [editBatchError, setEditBatchError] = useState('');
  const [editBatchLoading, setEditBatchLoading] = useState(false);

  // Pagination & Sorting state for recent summaries
  const [recentPage, setRecentPage] = useState(1);
  const [recentPageSize, setRecentPageSize] = useState(10);
  const [recentSortField, setRecentSortField] = useState('created_at');
  const [recentSortOrder, setRecentSortOrder] = useState('asc');

  const sortedRecentSummaries = sortTableData(recentSummaries, recentSortField, recentSortOrder);
  const recentNumPageSize = recentPageSize === 'all' ? sortedRecentSummaries.length : Number(recentPageSize || 10);
  const recentStartIndex = (recentPage - 1) * recentNumPageSize;
  const recentPageItems = sortedRecentSummaries.slice(recentStartIndex, recentStartIndex + recentNumPageSize);

  const recentSelection = useTableSelection({
    rows: recentPageItems,
    getRowKey: (s) => String(s.collection_group),
    getAmount: (s) => s.total_amount,
    resetTrigger: `${recentPage}|${recentPageSize}|${recentSortField}|${recentSortOrder}|${recentSummaries.length}`,
  });

  // Multi-Installment Selection Modal State
  const [showEmiModal, setShowEmiModal] = useState(false);
  const [selectedLoanForEMIs, setSelectedLoanForEMIs] = useState(null);
  const [modalSchedules, setModalSchedules] = useState([]);
  const [modalLoading, setModalLoading] = useState(false);
  const [emiModalError, setEmiModalError] = useState('');

  const openMultiInstallmentModal = async (item) => {
    setModalLoading(true);
    setEmiModalError('');
    try {
      const loan = await api.getLoanById(item.loanId);
      const unpaidSchedules = (loan.schedules || []).filter(s => s.status !== 'paid');
      
      const currentScheduleMap = {};
      addedLoans.filter(l => l.loanId === item.loanId).forEach(l => {
        currentScheduleMap[l.scheduleId] = l.amountToPay;
      });

      const mappedSchedules = unpaidSchedules.map(sched => {
        const pendingAmt = parseFloat(sched.amount_due) - parseFloat(sched.amount_paid);
        const isChecked = currentScheduleMap[sched.id] !== undefined;
        const initialToPay = isChecked ? currentScheduleMap[sched.id] : pendingAmt;
        return {
          ...sched,
          pendingAmt,
          checked: isChecked,
          amountToPay: initialToPay
        };
      });

      setSelectedLoanForEMIs({ loan, item });
      setModalSchedules(mappedSchedules);
      setShowEmiModal(true);
    } catch (err) {
      console.error('Error fetching loan for EMI selection:', err);
      setEmiModalError(err.message || 'கடன் தவணைகளை ஏற்றுவதில் பிழை.');
    } finally {
      setModalLoading(false);
    }
  };

  const toggleScheduleCheck = (scheduleId) => {
    setModalSchedules(prev => prev.map(s => {
      if (s.id === scheduleId) {
        const newChecked = !s.checked;
        return {
          ...s,
          checked: newChecked,
          amountToPay: newChecked ? (s.amountToPay || s.pendingAmt) : 0
        };
      }
      return s;
    }));
  };

  const handleModalAmountToPayChange = (scheduleId, val) => {
    const numericVal = parseFloat(val) || 0;
    setModalSchedules(prev => prev.map(s => {
      if (s.id === scheduleId) {
        return {
          ...s,
          checked: numericVal > 0 ? true : s.checked,
          amountToPay: numericVal
        };
      }
      return s;
    }));
  };

  const toggleSelectAllSchedules = () => {
    const allChecked = modalSchedules.every(s => s.checked);
    setModalSchedules(prev => prev.map(s => ({
      ...s,
      checked: !allChecked,
      amountToPay: !allChecked ? (s.amountToPay || s.pendingAmt) : 0
    })));
  };

  const handleApplySelectedEMIs = () => {
    if (!selectedLoanForEMIs) return;
    const checkedSchedules = modalSchedules.filter(s => s.checked);
    if (checkedSchedules.length === 0) {
      setEmiModalError(lang === 'ta' ? 'குறைந்தது ஒரு தவணையையேனும் தேர்வு செய்யவும்.' : 'Please select at least one installment.');
      return;
    }

    const { loan, item } = selectedLoanForEMIs;
    const otherLoans = addedLoans.filter(l => l.loanId !== item.loanId);

    const newItemsForLoan = checkedSchedules.map(sched => {
      const pendingAmt = parseFloat(sched.amount_due) - parseFloat(sched.amount_paid);
      const toPay = (sched.amountToPay !== undefined && sched.amountToPay !== null && sched.amountToPay > 0) ? parseFloat(sched.amountToPay) : pendingAmt;
      return {
        loanId: loan.id,
        loanCode: loan.loan_code,
        customerName: loan.customer_name,
        customerCode: loan.customer_code,
        mobile: loan.mobile,
        emiAmount: parseFloat(loan.emi_amount),
        scheduleId: sched.id,
        installmentNumber: sched.installment_number,
        dueDate: sched.due_date,
        amountDue: parseFloat(sched.amount_due),
        amountPaid: parseFloat(sched.amount_paid),
        pendingAmount: pendingAmt,
        amountToPay: toPay
      };
    });

    setAddedLoans([...otherLoans, ...newItemsForLoan]);
    setShowEmiModal(false);
    setSelectedLoanForEMIs(null);
    setSuccessMsg(lang === 'ta' ? `"${loan.customer_name}"-க்கு ${newItemsForLoan.length} தவணைகள் கூடையில் புதுப்பிக்கப்பட்டன.` : `Updated ${newItemsForLoan.length} installments for "${loan.customer_name}" in basket.`);
  };

  const detailsRef = useRef(null);

  useEffect(() => {
    if (selectedSummaryModal && detailsRef.current) {
      detailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedSummaryModal]);

  const handleRecentSort = (field, order) => {
    setRecentSortField(field);
    setRecentSortOrder(order);
  };

  // Fetch recent summaries on mount
  const fetchRecentSummaries = async () => {
    setRecentLoading(true);
    try {
      const data = await api.getBulkSummary();
      setRecentSummaries(data || []);
    } catch (err) {
      console.error('Error fetching bulk summary:', err);
    } finally {
      setRecentLoading(false);
    }
  };

  const handleCancelBatch = (summary) => {
    setCancelSummary(summary);
  };

  // Called from CancelEntryModal with the (optional) reason
  const confirmCancelBatch = async (reason) => {
    await api.deleteBulkCollection(cancelSummary.collection_group, reason);
    setCancelSummary(null);
    if (selectedSummaryModal && selectedSummaryModal.collection_group === cancelSummary.collection_group) {
      setSelectedSummaryModal(null);
      setIsEditingBatch(false);
    }
    setErrorMsg('');
    setSuccessMsg(t.cancelledSuccess);
    fetchRecentSummaries();
  };

  const startEditBatch = (summary) => {
    setIsEditingBatch(true);
    setEditBatchDate(summary.payment_date ? summary.payment_date.split(/[T ]/)[0] : '');
    setEditBatchMode(summary.payment_mode);
    setEditBatchRemarks(summary.remarks || '');
    setEditBatchCash(summary.total_cash.toString());
    setEditBatchUpi(summary.total_upi.toString());
    setEditBatchExcess(summary.total_excess.toString());
    
    const itemsCopy = (summary.items || []).map(item => ({
      id: item.id,
      loan_id: item.loan_id,
      emi_schedule_id: item.emi_schedule_id,
      loan_code: item.loan_code,
      customer_name: item.customer_name,
      customer_code: item.customer_code,
      installment_number: item.installment_number,
      amount_received: item.amount_received,
      document_charges: parseFloat(item.document_charges || 0)
    }));
    setEditBatchItems(itemsCopy);
    setEditBatchError('');
  };

  const handleEditBatchItemAmountChange = (index, value) => {
    const updated = [...editBatchItems];
    updated[index].amount_received = parseFloat(value) || 0;
    setEditBatchItems(updated);
  };

  const handleEditBatchItemDocChange = (index, value) => {
    const updated = [...editBatchItems];
    updated[index].document_charges = parseFloat(value) || 0;
    setEditBatchItems(updated);
  };

  const handleEditBatchSubmit = async (e) => {
    e.preventDefault();
    setEditBatchError('');
    setEditBatchLoading(true);

    const paymentsTotal = editBatchItems.reduce((sum, item) => sum + item.amount_received, 0);
    let cash = parseFloat(editBatchCash || 0);
    let upi = parseFloat(editBatchUpi || 0);
    let excess = parseFloat(editBatchExcess || 0);

    if (paymentsTotal <= 0) {
      setEditBatchError('பட்டுவாடா தொகை 0-ஐ விட அதிகமாக இருக்க வேண்டும்.');
      setEditBatchLoading(false);
      return;
    }

    if (editBatchMode === 'Cash') {
      cash = paymentsTotal;
      upi = 0;
      excess = 0;
    } else if (editBatchMode === 'UPI') {
      cash = 0;
      upi = paymentsTotal;
      excess = 0;
    } else if (editBatchMode === 'Excess Balance') {
      cash = 0;
      upi = 0;
      excess = paymentsTotal;
    } else {
      const sum = cash + upi + excess;
      if (Math.abs(paymentsTotal - sum) > 0.01) {
        setEditBatchError('ரொக்கம், UPI மற்றும் கூடுதல் இருப்பின் கூட்டுத்தொகை மொத்த வசூல் தொகைக்குச் சமமாக இருக்க வேண்டும்.');
        setEditBatchLoading(false);
        return;
      }
    }

    try {
      await api.updateBulkCollection(selectedSummaryModal.collection_group, {
        payment_date: editBatchDate,
        payment_mode: editBatchMode,
        remarks: editBatchRemarks,
        total_amount_received: paymentsTotal,
        amount_cash: cash,
        amount_upi: upi,
        amount_excess: excess,
        payments: editBatchItems.map(item => ({
          id: item.id,
          loan_id: item.loan_id,
          emi_schedule_id: item.emi_schedule_id,
          amount_received: item.amount_received,
          document_charges: item.document_charges || 0
        }))
      });

      await fetchRecentSummaries();
      setIsEditingBatch(false);
      setSelectedSummaryModal(null);
      setSuccessMsg('ஒட்டுமொத்த வசூல் பேட்ச் வெற்றிகரமாக திருத்தப்பட்டது!');
    } catch (err) {
      setEditBatchError(err.message || 'ஒட்டுமொத்த வசூலைத் திருத்துவதில் பிழை.');
    } finally {
      setEditBatchLoading(false);
    }
  };

  useEffect(() => {
    fetchRecentSummaries();

    const fetchNominees = async () => {
      try {
        const [allCusts, nomineeRes] = await Promise.all([
          api.getCustomers({ compact: 1 }),
          api.getNominees().catch(() => ({ data: [] }))
        ]);
        const custsList = Array.isArray(allCusts) ? allCusts : (allCusts.data || []);
        const nomineeMap = {};
        const nomArray = Array.isArray(nomineeRes) ? nomineeRes : (nomineeRes.data || []);
        nomArray.forEach(n => {
          if (Array.isArray(n.nominee_ids)) {
            n.nominee_ids.forEach(id => {
              if (id) nomineeMap[id] = n.linked_customer_count;
            });
          } else if (n.nominee_id) {
            nomineeMap[n.nominee_id] = n.linked_customer_count;
          }
          if (n.nominee_name) nomineeMap[n.nominee_name.toLowerCase().trim()] = n.linked_customer_count;
        });

        const merged = custsList
          .filter(c => c.customer_type === 'special')
          .map(c => {
            const count = nomineeMap[c.id] || (c.name ? nomineeMap[c.name.toLowerCase().trim()] : 0) || 0;
            return {
              ...c,
              linked_customer_count: count
            };
          });

        setNomineesList(merged);
      } catch (err) {
        console.error('Failed to load nominees list:', err);
      }
    };
    fetchNominees();
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
      if (nomineeDropdownRef.current && !nomineeDropdownRef.current.contains(event.target)) {
        setShowNomineeDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Search loans logic (debounced + abortable to avoid spamming API on every keystroke)
  const handleSearchChange = (e) => {
    const val = e.target.value;
    setSearchQuery(val);
    setSearchError('');

    if (loanSearchTimerRef.current) clearTimeout(loanSearchTimerRef.current);
    if (loanSearchAbortRef.current) loanSearchAbortRef.current.abort();

    if (!val.trim()) {
      setSearchResults([]);
      setShowDropdown(false);
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    loanSearchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      loanSearchAbortRef.current = controller;
      try {
        const data = await api.searchLoans(val.trim(), undefined, { signal: controller.signal });
        setSearchResults(data || []);
        setShowDropdown(true);
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.error(err);
          setSearchError('தேடலில் பிழை: ' + err.message);
        }
      } finally {
        if (loanSearchAbortRef.current === controller) {
          setSearchLoading(false);
        }
      }
    }, 250);
  };

  // Add a loan to the batch list
  const addLoanToBatch = (loan) => {
    setSearchQuery('');
    setSearchResults([]);
    setShowDropdown(false);
    setSearchError('');
    setSuccessMsg('');
    setErrorMsg('');

    if (loan.status !== 'active') {
      setSearchError(`கடன் ${loan.loan_code} தற்போது நடப்பில் இல்லை.`);
      return;
    }

    const todayStr = new Date().toISOString().split('T')[0];
    let schedulesToLoad = (loan.schedules || []).filter(s => s.status !== 'paid' && s.due_date.split(/[T ]/)[0] <= todayStr);
    
    if (schedulesToLoad.length === 0) {
      const earliestFuture = (loan.schedules || []).find(s => s.status !== 'paid');
      if (earliestFuture) {
        schedulesToLoad = [earliestFuture];
      }
    }

    if (schedulesToLoad.length === 0) {
      setSearchError(`கடன் ${loan.loan_code} க்கு நிலுவைத் தொகை ஏதும் இல்லை.`);
      return;
    }

    let addedCount = 0;
    const newBatchItems = [...addedLoans];

    for (const sched of schedulesToLoad) {
      const isAlreadyAdded = newBatchItems.some(item => item.scheduleId === sched.id);
      if (!isAlreadyAdded) {
        const pendingAmt = parseFloat(sched.amount_due) - parseFloat(sched.amount_paid);
        newBatchItems.push({
          loanId: loan.id,
          loanCode: loan.loan_code,
          customerName: loan.customer_name,
          customerCode: loan.customer_code,
          mobile: loan.mobile,
          emiAmount: parseFloat(loan.emi_amount),
          scheduleId: sched.id,
          installmentNumber: sched.installment_number,
          dueDate: sched.due_date,
          amountDue: parseFloat(sched.amount_due),
          amountPaid: parseFloat(sched.amount_paid),
          pendingAmount: pendingAmt,
          amountToPay: pendingAmt
        });
        addedCount++;
      }
    }

    if (addedCount === 0) {
      setSearchError(`தேர்ந்தெடுக்கப்பட்ட தவணைகள் ஏற்கனவே வசூல் கூடையில் சேர்க்கப்பட்டுள்ளன.`);
      return;
    }

    setAddedLoans(newBatchItems);
    setSuccessMsg(lang === 'ta' ? `${addedCount} தவணைகள் கூடையில் சேர்க்கப்பட்டன.` : `Added ${addedCount} installments to the basket.`);
  };

  const handleLoadNomineeLoans = async (nom) => {
    setSelectedNomineeSearch(`${nom.name} (${nom.mobile})`);
    setSelectedNomineeId(nom.id);
    setShowNomineeDropdown(false);
    setSearchError('');
    setSuccessMsg('');
    setErrorMsg('');

    setLoadLastLoading(true);
    try {
      const data = await api.getLoansByNominee(nom.id);
      if (!data || data.length === 0) {
        setSearchError(lang === 'ta' ? `வாரிசுதாரர் "${nom.name}"-க்கு உட்பட்ட வாடிக்கையாளர்களின் நடப்புக் கடன் கணக்குகள் ஏதுமில்லை.` : `No active loans found for Nominee "${nom.name}".`);
        setLoadLastLoading(false);
        return;
      }

      let loadedCount = 0;
      const newBatchItems = [...addedLoans];
      const todayStr = new Date().toISOString().split('T')[0];

      for (const loan of data) {
        if (loan.status === 'active') {
          const schedules = loan.schedules || [];
          let schedulesToLoad = schedules.filter(s => s.status !== 'paid' && s.due_date.split(/[T ]/)[0] <= todayStr);
          
          if (schedulesToLoad.length === 0) {
            const earliestFuture = schedules.find(s => s.status !== 'paid');
            if (earliestFuture) {
              schedulesToLoad = [earliestFuture];
            }
          }

          for (const sched of schedulesToLoad) {
            if (!newBatchItems.some(existing => existing.scheduleId === sched.id)) {
              const pendingAmt = parseFloat(sched.amount_due) - parseFloat(sched.amount_paid);
              newBatchItems.push({
                loanId: loan.id,
                loanCode: loan.loan_code,
                customerName: loan.customer_name,
                customerCode: loan.customer_code,
                mobile: loan.mobile,
                emiAmount: parseFloat(loan.emi_amount),
                scheduleId: sched.id,
                installmentNumber: sched.installment_number,
                dueDate: sched.due_date,
                amountDue: parseFloat(sched.amount_due),
                amountPaid: parseFloat(sched.amount_paid),
                pendingAmount: pendingAmt,
                amountToPay: pendingAmt
              });
              loadedCount++;
            }
          }
        }
      }

      setAddedLoans(newBatchItems);
      setSuccessMsg(lang === 'ta' ? `வாரிசுதாரர் "${nom.name}"-க்கு உட்பட்ட ${loadedCount} தவணைகள் சேர்க்கப்பட்டன.` : `Added ${loadedCount} installments for Nominee "${nom.name}".`);
    } catch (err) {
      console.error(err);
      setErrorMsg(lang === 'ta' ? 'வாரிசுதாரர் கணக்குகளைப் பெறுவதில் பிழை: ' + err.message : 'Error fetching nominee loans: ' + err.message);
    } finally {
      setLoadLastLoading(false);
    }
  };

  // Group addedLoans by loanId for display in Basket Summary (1 row per loan)
  const groupedBasketLoans = Object.values(
    addedLoans.reduce((acc, item) => {
      if (!acc[item.loanId]) {
        acc[item.loanId] = {
          loanId: item.loanId,
          loanCode: item.loanCode,
          customerName: item.customerName,
          customerCode: item.customerCode,
          mobile: item.mobile,
          emiAmount: item.emiAmount,
          items: []
        };
      }
      acc[item.loanId].items.push(item);
      return acc;
    }, {})
  ).map(group => {
    group.items.sort((a, b) => a.installmentNumber - b.installmentNumber);
    const totalPending = group.items.reduce((sum, i) => sum + i.pendingAmount, 0);
    const totalPaying = group.items.reduce((sum, i) => sum + i.amountToPay, 0);
    const firstItem = group.items[0];
    const lastItem = group.items[group.items.length - 1];
    const dateRange = group.items.length === 1
      ? formatDate(firstItem.dueDate)
      : `${formatDate(firstItem.dueDate)} - ${formatDate(lastItem.dueDate)}`;
    
    return {
      ...group,
      totalPending,
      totalPaying,
      firstItem,
      dateRange
    };
  });

  // Remove loan from batch list (removes all schedules for that loanId)
  const removeLoanFromBatch = (loanId) => {
    setAddedLoans(addedLoans.filter(item => item.loanId !== loanId));
    setBasketDocCharges(prev => {
      const next = { ...prev };
      delete next[loanId];
      return next;
    });
  };

  // Update amount to pay for a loan
  const handleAmountToPayChange = (scheduleId, val) => {
    const numericVal = parseFloat(val) || 0;
    setAddedLoans(addedLoans.map(item => {
      if (item.scheduleId === scheduleId) {
        return {
          ...item,
          amountToPay: numericVal
        };
      }
      return item;
    }));
  };

  // Load batch items into active basket
  const loadBatchToBasket = async (items) => {
    if (!items || items.length === 0) return;
    setLoadLastLoading(true);
    setSearchError('');
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const uniqueLoanIds = [...new Set(items.map(item => item.loan_id))];
      let loadedCount = 0;
      let skippedCount = 0;

      const newBatchItems = [...addedLoans];

      for (const loanId of uniqueLoanIds) {
        try {
          const loan = await api.getLoanById(loanId);
          if (loan && loan.status === 'active') {
            const schedules = loan.schedules || [];
            const todayStr = new Date().toISOString().split('T')[0];
            let schedulesToLoad = schedules.filter(s => s.status !== 'paid' && s.due_date.split(/[T ]/)[0] <= todayStr);
            if (schedulesToLoad.length === 0) {
              const earliestFuture = schedules.find(s => s.status !== 'paid');
              if (earliestFuture) {
                schedulesToLoad = [earliestFuture];
              }
            }

            for (const sched of schedulesToLoad) {
              if (!newBatchItems.some(existing => existing.scheduleId === sched.id)) {
                const pendingAmt = parseFloat(sched.amount_due) - parseFloat(sched.amount_paid);
                newBatchItems.push({
                  loanId: loan.id,
                  loanCode: loan.loan_code,
                  customerName: loan.customer_name,
                  customerCode: loan.customer_code,
                  mobile: loan.mobile,
                  emiAmount: parseFloat(loan.emi_amount),
                  scheduleId: sched.id,
                  installmentNumber: sched.installment_number,
                  dueDate: sched.due_date,
                  amountDue: parseFloat(sched.amount_due),
                  amountPaid: parseFloat(sched.amount_paid),
                  pendingAmount: pendingAmt,
                  amountToPay: pendingAmt
                });
                loadedCount++;
              }
            }
          }
        } catch (e) {
          console.error(`Failed to fetch loan ${loanId}:`, e);
        }
      }

      setAddedLoans(newBatchItems);
      setSuccessMsg(`${loadedCount} கடன் கணக்குகள் வசூல் கூடையில் சேர்க்கப்பட்டன!`);
    } catch (err) {
      setErrorMsg('தொகுதியை ஏற்ற முடியவில்லை: ' + err.message);
    } finally {
      setLoadLastLoading(false);
    }
  };

  // Load last saved bulk batch
  const handleLoadLastBulkBatch = () => {
    if (recentSummaries.length === 0) {
      setErrorMsg('முந்தைய மொத்த வசூல் கூடை ஏதும் இல்லை.');
      return;
    }
    const lastBatch = recentSummaries[0];
    loadBatchToBasket(lastBatch.items || []);
  };

  // Calculate totals
  const totalPendingDue = addedLoans.reduce((sum, item) => sum + item.pendingAmount, 0);
  const totalEmiToCollect = addedLoans.reduce((sum, item) => sum + item.amountToPay, 0);
  const basketLoanIds = new Set(addedLoans.map(item => String(item.loanId)));
  const totalDocCharges = Object.entries(basketDocCharges)
    .filter(([loanId]) => basketLoanIds.has(String(loanId)))
    .reduce((sum, [, val]) => sum + (parseFloat(val) || 0), 0);
  // Grand total collected from the customer (EMI + document charges)
  const totalAmountToCollect = totalEmiToCollect + totalDocCharges;

  // Sync cash / upi splits automatically when payment mode changes or total collected changes
  useEffect(() => {
    if (paymentMode === 'Cash') {
      setAmountCash(totalAmountToCollect.toString());
      setAmountUpi('0');
    } else if (paymentMode === 'UPI') {
      setAmountCash('0');
      setAmountUpi(totalAmountToCollect.toString());
    } else if (paymentMode === 'Split') {
      const half = totalAmountToCollect / 2;
      setAmountCash(half.toFixed(2));
      setAmountUpi(half.toFixed(2));
    }
  }, [paymentMode, totalAmountToCollect]);

  const cashVal = parseFloat(amountCash) || 0;
  const upiVal = parseFloat(amountUpi) || 0;
  const isSplitValid = paymentMode !== 'Split' || Math.abs(totalAmountToCollect - (cashVal + upiVal)) < 0.01;

  // Submit bulk collection
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLoading) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitLoading(true);

    if (addedLoans.length === 0) {
      setErrorMsg('குறைந்தது ஒரு கடனையேனும் தேடிச் சேர்க்கவும்.');
      setSubmitLoading(false);
      return;
    }

    if (totalAmountToCollect <= 0) {
      setErrorMsg('மொத்த வசூல் தொகை ₹0 ஐ விட அதிகமாக இருக்க வேண்டும்.');
      setSubmitLoading(false);
      return;
    }

    if (paymentMode === 'Split' && !isSplitValid) {
      setErrorMsg('ரொக்கம் மற்றும் இணையவழி பகுக்கப்பட்ட தொகை மொத்தத் தொகைக்குச் சமமாக இருக்க வேண்டும்.');
      setSubmitLoading(false);
      return;
    }

    const hasInvalidPayments = addedLoans.some(item => item.amountToPay <= 0);
    if (hasInvalidPayments) {
      setErrorMsg('பட்டியலில் உள்ள ஒவ்வொரு கடனுக்கும் செலுத்தும் தொகை ₹0 ஐ விட அதிகமாக இருக்க வேண்டும்.');
      setSubmitLoading(false);
      return;
    }

    const selectedNom = nomineesList.find(n => n.id.toString() === selectedNomineeId?.toString());
    const nomineeName = selectedNom ? selectedNom.name : null;

    // Document charges of a loan are recorded on its first (lowest) installment in the basket
    const firstScheduleByLoan = {};
    addedLoans.forEach(item => {
      const current = firstScheduleByLoan[item.loanId];
      if (!current || item.installmentNumber < current.installmentNumber) {
        firstScheduleByLoan[item.loanId] = item;
      }
    });

    const payload = {
      payments: addedLoans.map(item => {
        const isFirst = firstScheduleByLoan[item.loanId] && firstScheduleByLoan[item.loanId].scheduleId === item.scheduleId;
        const doc = isFirst ? Math.max(0, parseFloat(basketDocCharges[item.loanId]) || 0) : 0;
        return {
          loan_id: item.loanId,
          emi_schedule_id: item.scheduleId,
          amount_received: item.amountToPay + doc,
          document_charges: doc
        };
      }),
      total_amount_received: totalAmountToCollect,
      amount_cash: paymentMode === 'Cash' ? totalAmountToCollect : (paymentMode === 'UPI' ? 0.00 : cashVal),
      amount_upi: paymentMode === 'UPI' ? totalAmountToCollect : (paymentMode === 'Cash' ? 0.00 : upiVal),
      payment_mode: paymentMode,
      payment_date: paymentDate,
      remarks: remarks.trim() || null,
      nominee_id: selectedNomineeId || null,
      nominee_name: nomineeName
    };

    try {
      const res = await api.collectBulkPayments(payload);
      if (res?.is_provisional) {
        setSuccessMsg(
          lang === 'ta'
            ? `${addedLoans.length} தவணைகள் ஆஃப்லைனில் சேமிக்கப்பட்டன (ஒத்திசைவு நிலுவையில்)! தற்காலிக ரசீது: ${res.bulk_group}`
            : `${addedLoans.length} installments saved offline (Pending Sync)! Provisional Batch: ${res.bulk_group}`
        );
      } else {
        setSuccessMsg(lang === 'ta'
          ? `${addedLoans.length} தவணைகள் வெற்றிகரமாக வசூலிக்கப்பட்டன! தொகுதி குறியீடு: ${res.bulk_group}`
          : `${addedLoans.length} installments collected successfully! Batch code: ${res.bulk_group}`);
      }
      if (res && res.bulk_group) {
        setReceiptTarget({
          groupCode: res.bulk_group,
          notice: res.is_provisional ? 'PROVISIONAL RECEIPT – PENDING SYNC' : t.collectionSavedGiveReceipt,
        });
      }
      
      setAddedLoans([]);
      setBasketDocCharges({});
      setRemarks('');
      setSearchQuery('');
      fetchRecentSummaries();
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'மொத்த வசூலைப் பதிவிடுவதில் பிழை.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const isDefaultListOnly = groupedBasketLoans.length === 0 && searchedLoansList.length === 0;

  return (
    <div className={isDefaultListOnly ? 'page-fixed-shell' : ''} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: 0 }}>
        <h1 className="page-title">{t.navSpecialCollection} ({t.bulkPay})</h1>
        
        {recentSummaries.length > 0 && (
          <button 
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleLoadLastBulkBatch}
            disabled={loadLastLoading}
            style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}
            title={t.loadPreviousBatch}
          >
            {loadLastLoading ? (
              <RefreshCw size={16} style={{ animation: 'spin 1.5s linear infinite' }} />
            ) : (
              <RotateCcw size={16} />
            )}
            {t.loadPreviousBatch}
          </button>
        )}
      </div>

      {successMsg && <div className="alert alert-success"><CheckCircle2 size={18} /> {successMsg}</div>}
      {errorMsg && <div className="alert alert-danger"><AlertCircle size={18} /> {errorMsg}</div>}
      {searchError && <div className="alert alert-danger"><AlertCircle size={18} /> {searchError}</div>}

      {/* Top Search bar */}
      <div className="card" style={{ zIndex: 10, padding: '0.45rem 0.75rem', marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', flexWrap: 'wrap', gap: '0.35rem' }}>
          <h3 className="card-title" style={{ margin: 0, fontSize: '0.88rem' }}>
            <PlusCircle size={15} className="brand-icon" /> {t.specialCollectionLedger}
          </h3>
          {recentSummaries.length > 0 && (
            <button 
              type="button" 
              className="btn btn-secondary btn-sm"
              onClick={handleLoadLastBulkBatch}
              disabled={loadLastLoading}
              style={{ fontSize: '0.73rem', padding: '0.15rem 0.45rem' }}
            >
              + {t.loadPreviousBatch} ({recentSummaries[0]?.total_loans || 0})
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.5rem', marginTop: 0 }}>
          
          {/* Column 1: Search Individual Loan (Hidden for now) */}
          {/* 
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.25rem', display: 'block' }}>
              {lang === 'ta' ? 'தனிநபர் தேடல் (கடன்/வாடிக்கையாளர்):' : 'Search Individual (Loan/Customer):'}
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <div className="search-input-wrapper" style={{ flex: 1, margin: 0 }}>
                <Search className="search-icon" size={20} />
                <input
                  type="text"
                  className="form-control"
                  style={{ height: '36px' }}
                  placeholder={t.searchCustomerPlaceholder}
                  value={searchQuery}
                  onChange={handleSearchChange}
                  onFocus={() => { if (searchResults.length > 0) setShowDropdown(true); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchResults.length > 0) {
                      e.preventDefault();
                      setShowDropdown(false);
                      if (onSelectIndividualLoan) {
                        onSelectIndividualLoan(searchResults[0]);
                      } else {
                        addLoanToBatch(searchResults[0]);
                      }
                    }
                  }}
                />
              </div>
              {searchLoading && <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite', color: 'var(--primary)' }} />}
            </div>

            {showDropdown && searchResults.length > 0 && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--border-radius-md)',
                boxShadow: 'var(--modal-shadow)',
                zIndex: 200,
                maxHeight: '300px',
                overflowY: 'auto',
                marginTop: '6px'
              }}>
                {searchResults.map(loan => {
                  const pendingCount = (loan.schedules || []).filter(s => s.status !== 'paid').length;
                  return (
                    <div
                      key={loan.id}
                      onClick={() => {
                        setShowDropdown(false);
                        if (onSelectIndividualLoan) {
                          onSelectIndividualLoan(loan);
                        } else {
                          addLoanToBatch(loan);
                        }
                      }}
                      style={{
                        padding: '0.75rem 1rem',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--bg-tertiary)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      <div>
                        <strong style={{ color: 'var(--text-primary)' }}>{loan.customer_name}</strong>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '8px' }}>({loan.customer_code})</span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          {t.loanCode}: <span className="badge badge-info" style={{ fontSize: '0.7rem' }}>{loan.loan_code}</span> | {t.mobileNumber}: {loan.mobile}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="badge badge-warning" style={{ fontSize: '0.7rem' }}>
                          {pendingCount} {t.entries}
                        </span>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, marginTop: '2px', color: 'var(--primary)' }}>
                          {t.emiAmount}: ₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          */}

          {/* Column 2: Load by Nominee / Search */}
          <div ref={nomineeDropdownRef} style={{ position: 'relative' }}>
            <label className="form-label" style={{ fontSize: '0.72rem', fontWeight: 600, marginBottom: '0.15rem', display: 'block' }}>
              {t.loadByNominee}
            </label>
            <div className="search-input-wrapper" style={{ margin: 0 }}>
              <User className="search-icon" size={17} />
              <input
                type="text"
                className="form-control"
                style={{ height: '32px' }}
                placeholder={lang === 'ta' ? 'பெயர், தொலைபேசி எண், சீட்டு எண் (1000W) மூலமாக தேடவும்...' : 'Search by Name, Mobile, or Chit No (1000W)...'}
                value={selectedNomineeSearch}
                onChange={(e) => handleNomineeSearchChange(e.target.value)}
                onFocus={() => setShowNomineeDropdown(true)}
              />
            </div>
            {showNomineeDropdown && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--border-radius-md)',
                boxShadow: 'var(--modal-shadow)',
                zIndex: 200,
                maxHeight: '300px',
                overflowY: 'auto',
                marginTop: '6px'
              }}>
                {nomineeSearchLoading && (
                  <div style={{ padding: '0.75rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    <RefreshCw size={16} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                  </div>
                )}

                {/* Section 1: Matched Persons / Nominees */}
                {nomineesList
                  .filter(c => {
                    if (!selectedNomineeSearch.trim()) return true;
                    const q = selectedNomineeSearch.toLowerCase().trim();
                    return (c.name && c.name.toLowerCase().includes(q)) || (c.mobile && c.mobile.includes(q)) || (c.customer_code && c.customer_code.toLowerCase().includes(q));
                  })
                  .map(nom => (
                    <div
                      key={`nom-${nom.id}`}
                      onClick={() => handleLoadNomineeLoans(nom)}
                      style={{
                        padding: '0.65rem 0.85rem',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--bg-tertiary)'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>{nom.name} <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({nom.customer_code})</span></strong>
                        {nom.linked_customer_count > 0 ? (
                          <span className="badge badge-primary" style={{ fontSize: '0.7rem' }}>
                            {nom.linked_customer_count} {lang === 'ta' ? 'நபர்களுக்கு வாரிசுதாரர்' : 'Linked Customers'}
                          </span>
                        ) : (
                          <span className="badge badge-secondary" style={{ fontSize: '0.65rem' }}>
                            {lang === 'ta' ? 'வாடிக்கையாளர்' : 'Customer'}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {t.mobileNumber}: {nom.mobile || '-'}
                      </div>
                    </div>
                  ))}

                {/* Section 2: Matched Chit Numbers / Loans */}
                {searchedLoansList.length > 0 && (
                  <div>
                    <div style={{ padding: '0.35rem 0.75rem', fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', backgroundColor: 'var(--bg-tertiary)', textTransform: 'uppercase' }}>
                      {lang === 'ta' ? 'சீட்டு எண் / கடன் கணக்குகள்' : 'Chit Numbers / Loans'}
                    </div>
                    {searchedLoansList.map(loan => (
                      <div
                        key={`loan-search-${loan.id}`}
                        onClick={() => {
                          setShowNomineeDropdown(false);
                          addLoanToBatch(loan);
                        }}
                        style={{
                          padding: '0.65rem 0.85rem',
                          cursor: 'pointer',
                          borderBottom: '1px solid var(--bg-tertiary)'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <strong style={{ color: 'var(--text-primary)' }}>{loan.customer_name}</strong>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '6px' }}>({loan.customer_code})</span>
                          </div>
                          <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>{loan.loan_code}</span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', justifyContent: 'space-between' }}>
                          <span>{t.mobileNumber}: {loan.mobile || '-'}</span>
                          <span style={{ color: 'var(--primary)', fontWeight: 600 }}>₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')} / EMI</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Main Split Repayments Grid */}
      {addedLoans.length > 0 ? (
        <form onSubmit={handleSubmit} className="split-layout-basket">
          
          {/* Left Side: Added Loans Table */}
          <div className="card" style={{ margin: 0, minHeight: '260px', display: 'flex', flexDirection: 'column' }}>
            <h3 className="card-title">{t.basketSummary} ({groupedBasketLoans.length})</h3>
            <div className="table-wrapper" style={{ flex: 1, maxHeight: '500px', maxWidth: '100%', overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '40px' }}></th>
                    <th>{t.loanOrCustomerCode}</th>
                    <th>{t.customerName}</th>
                    <th>{t.installmentNoOrDate}</th>
                    <th style={{ textAlign: 'right' }}>{t.outstandingBalance}</th>
                    <th style={{ textAlign: 'right', width: '120px' }}>{t.docChargesShort} (₹)</th>
                    <th style={{ textAlign: 'right', width: '150px' }}>{t.payingAmount}</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedBasketLoans.map(group => (
                    <tr key={`loan-group-${group.loanId}`}>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          style={{ padding: '4px 6px', display: 'flex', alignItems: 'center' }}
                          onClick={() => removeLoanFromBatch(group.loanId)}
                          title={t.delete}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td>
                        <span className="badge badge-info" style={{ marginBottom: '2px' }}>{group.loanCode}</span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{group.customerCode}</div>
                      </td>
                      <td>
                        <strong>{group.customerName}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{group.mobile}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          {group.items.map((item, bIdx) => (
                            <span key={bIdx} className="badge badge-warning" style={{ fontSize: '0.75rem', padding: '0.15rem 0.35rem' }}>
                              #{item.installmentNumber}
                            </span>
                          ))}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '2px 6px', fontSize: '0.7rem', height: '22px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            onClick={() => openMultiInstallmentModal(group.firstItem)}
                            title={lang === 'ta' ? 'தவணைகளைத் தேர்ந்தெடு' : 'Select Installments'}
                          >
                            <Pencil size={11} /> {lang === 'ta' ? 'மாற்று' : 'Select'}
                          </button>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{group.dateRange}</div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--danger)' }}>
                        ₹{group.totalPending.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="form-control"
                          style={{ textAlign: 'right', padding: '0.35rem 0.5rem', width: '100%' }}
                          placeholder="0"
                          value={basketDocCharges[group.loanId] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBasketDocCharges(prev => ({ ...prev, [group.loanId]: val }));
                          }}
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="form-control" style={{
                          textAlign: 'right', padding: '0.35rem 0.5rem', fontWeight: 700, color: 'var(--primary)',
                          backgroundColor: 'var(--bg-tertiary)', cursor: 'not-allowed', display: 'inline-block', width: '100%'
                        }}>
                          ₹{group.totalPaying.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1.5rem', padding: '0.5rem 0 0 0', borderTop: '1px solid var(--border-color)', marginTop: '0.5rem' }}>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.totalOutstandingBalance}</div>
                <strong style={{ fontSize: '1.1rem', color: 'var(--text-secondary)' }}>₹{totalPendingDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              {totalDocCharges > 0 && (
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.docChargesShort}</div>
                  <strong style={{ fontSize: '1.1rem', color: 'var(--text-secondary)' }}>₹{totalDocCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
              )}
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.totalPayingAmount}</div>
                <strong style={{ fontSize: '1.25rem', color: 'var(--primary)' }}>₹{totalAmountToCollect.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </div>
          </div>

          {/* Right Side: Overall Payment Details */}
          <div className="card" style={{ margin: 0, height: 'fit-content' }}>
            <h3 className="card-title"><IndianRupee size={20} className="brand-icon" /> {t.paymentDetails}</h3>
            
            <div className="form-group">
              <label className="form-label"><Calendar size={16} style={{ display: 'inline', marginRight: '4px', verticalAlign: 'text-bottom' }} /> {t.date}</label>
              <FormattedDateInput
                className="form-control"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">{t.paymentMode}</label>
              <select
                className="form-control"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                required
              >
                <option value="Cash">{t.cash}</option>
                <option value="UPI">{t.upi}</option>
                <option value="Split">{t.splitPayment}</option>
              </select>
            </div>

            {paymentMode === 'Split' && (
              <div style={{
                backgroundColor: 'var(--bg-tertiary)',
                padding: '0.75rem',
                borderRadius: 'var(--border-radius-md)',
                marginBottom: '1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                border: '1px dashed var(--border-color)'
              }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>{t.cashPortion}</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-control"
                    style={{ fontWeight: 600 }}
                    value={amountCash}
                    onChange={(e) => setAmountCash(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>{t.upiPortion}</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-control"
                    style={{ fontWeight: 600 }}
                    value={amountUpi}
                    onChange={(e) => setAmountUpi(e.target.value)}
                    required
                  />
                </div>
                
                {!isSplitValid ? (
                  <div style={{ color: 'var(--danger)', fontSize: '0.75rem', fontWeight: 500, display: 'flex', gap: '4px', alignItems: 'center' }}>
                    <AlertCircle size={12} /> {t.splitBalanceNotice}
                  </div>
                ) : (
                  <div style={{ color: 'var(--info)', fontSize: '0.75rem', fontWeight: 500 }}>
                    {t.splitEqualNotice}
                  </div>
                )}
              </div>
            )}

            <div className="form-group">
              <label className="form-label">{t.remarks}</label>
              <textarea
                className="form-control"
                placeholder={t.placeholderAddress}
                rows="3"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', margin: '0.55rem 0', paddingTop: '0.55rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{t.selectedAccounts}</span>
                <strong>{groupedBasketLoans.length}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{t.totalCollectionAmount}</span>
                <strong style={{ color: 'var(--primary)', fontSize: '1.25rem' }}>₹{totalAmountToCollect.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', height: '46px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}
                disabled={submitLoading || addedLoans.length === 0 || (paymentMode === 'Split' && !isSplitValid)}
              >
                {submitLoading ? (
                  <>
                    <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                  </>
                ) : (
                  t.submitBulkCollection
                )}
              </button>
            </div>
          </div>
        </form>
      ) : (
        /* Empty basket view */
        <div className="card" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.65rem', padding: '0.5rem 0.85rem', marginBottom: 0, color: 'var(--text-muted)', border: '1.5px dashed #cbd5e1', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
            <User size={20} style={{ strokeWidth: '1.75px', color: 'var(--text-muted)', flexShrink: 0 }} />
            <div style={{ textAlign: 'left' }}>
              <h4 style={{ fontWeight: 700, color: 'var(--text-secondary)', margin: 0, fontSize: '0.88rem', lineHeight: 1.25 }}>{t.basketEmpty}</h4>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                {t.basketEmptyNotice}
              </p>
            </div>
          </div>

          {recentSummaries.length > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleLoadLastBulkBatch}
              disabled={loadLastLoading}
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', whiteSpace: 'nowrap' }}
            >
              {loadLastLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : <RotateCcw size={14} />}
              {t.loadPreviousBatch} ({recentSummaries[0]?.total_loans || 0})
            </button>
          )}
        </div>
      )}

      {/* Recent Bulk Repayments Summary Card */}
      <div className={isDefaultListOnly ? 'card table-card' : 'card'} style={isDefaultListOnly ? { margin: 0, padding: '0.55rem 0.8rem' } : { padding: '0.55rem 0.8rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <Calendar size={20} className="brand-icon" /> {t.recentBatchSummary}
          </h3>
          <button className="btn btn-secondary btn-sm" onClick={fetchRecentSummaries} disabled={recentLoading}>
            {recentLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : t.refresh}
          </button>
        </div>

        <TableSelectionSummary
          selectedCount={recentSelection.selectedCount}
          totalAmount={recentSelection.selectedTotalAmount}
          amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த வசூல் தொகை:' : 'Selected Total Collection Amount:'}
          onClear={recentSelection.clearSelection}
        />

        <div className="table-wrapper" style={isDefaultListOnly ? undefined : { maxHeight: '450px', maxWidth: '100%', overflow: 'auto' }}>
          <table className="table" style={{ fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                  <SelectAllCheckbox
                    checked={recentSelection.allDisplayedSelected}
                    indeterminate={recentSelection.someDisplayedSelected}
                    disabled={recentPageItems.length === 0}
                    onChange={recentSelection.toggleAll}
                  />
                </th>
                <SortableHeader label={t.batchCode} field="collection_group" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.paymentDate} field="payment_date" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.accounts} field="total_loans" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.totalCollection} field="total_amount" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.cashAndUpi} field="total_cash" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.mode} field="payment_mode" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <SortableHeader label={t.collectedBy} field="created_by_name" currentSortField={recentSortField} currentSortOrder={recentSortOrder} onSort={handleRecentSort} />
                <th style={{ textAlign: 'right' }}>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {recentLoading ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                  </td>
                </tr>
              ) : recentSummaries.length === 0 ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    {t.noCollectionRecords}
                  </td>
                </tr>
              ) : (
                recentPageItems.map((summary, idx) => (
                    <tr key={summary.collection_group}>
                      <td className="no-print" style={{ textAlign: 'center' }}>
                        <RowCheckbox
                          checked={recentSelection.isSelected(summary, idx)}
                          onChange={(checked) => recentSelection.toggleRow(summary, idx, checked)}
                          ariaLabel={`Select ${summary.collection_group || `batch ${idx + 1}`}`}
                        />
                      </td>
                      <td>
                        <span className="badge badge-info">{summary.collection_group}</span>
                        {(recentStartIndex + idx) === 0 && <span className="badge badge-success" style={{ marginLeft: '4px', fontSize: '0.65rem' }}>Latest</span>}
                      </td>
                      <td>{formatDate(summary.payment_date)}</td>
                      <td>
                        <strong>{summary.total_loans} {t.accounts}</strong>
                        {summary.nominee_name && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {t.nominee || 'Nominee'}: <strong>{summary.nominee_name}</strong>
                          </div>
                        )}
                      </td>
                      <td style={{ color: 'var(--primary)', fontWeight: 700 }}>
                        ₹{summary.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td>
                        <div style={{ fontSize: '0.75rem' }}>{t.cash}: ₹{summary.total_cash.toLocaleString('en-IN')}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{t.upi}: ₹{summary.total_upi.toLocaleString('en-IN')}</div>
                      </td>
                      <td><span className="badge badge-warning">{summary.payment_mode}</span></td>
                      <td>{summary.created_by_name && summary.created_by_name !== 'Staff' && summary.created_by_name !== 'Employee' ? summary.created_by_name : t.member}</td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            onClick={() => setReceiptTarget({ groupCode: summary.collection_group })}
                            title={t.printReceipt}
                          >
                            <Printer size={14} /> {t.receipt}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            onClick={() => setSelectedSummaryModal(summary)}
                            title={t.details}
                          >
                            <Eye size={14} /> {t.details}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            onClick={() => loadBatchToBasket(summary.items || [])}
                            title={t.loadPreviousBatch}
                          >
                            <RotateCcw size={14} /> {t.addToBasket}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            onClick={() => handleCancelBatch(summary)}
                            title={lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                          >
                            {lang === 'ta' ? 'ரத்துசெய்' : 'Cancel'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>

        <DataTablePagination
          currentPage={recentPage}
          totalItems={recentSummaries.length}
          pageSize={recentPageSize}
          onPageChange={setRecentPage}
          onPageSizeChange={(newSize) => {
            setRecentPageSize(newSize);
            setRecentPage(1);
          }}
        />
      </div>

      {/* Inline Summary Breakdown Card (Displayed on the same page instead of modal popup) */}
      {selectedSummaryModal && (
        <div ref={detailsRef} className="card" style={{ border: '2px solid var(--primary)', borderRadius: 'var(--border-radius-lg)', scrollMarginTop: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => { setSelectedSummaryModal(null); setIsEditingBatch(false); }}
                style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}
                title={t.cancel}
              >
                <ArrowLeft size={16} /> {lang === 'ta' ? 'திரும்பிச் செல்' : 'Back'}
              </button>
              <h3 className="card-title" style={{ margin: 0, fontSize: '1.05rem', color: 'var(--primary)' }}>
                {t.batchBreakdown}: <span className="badge badge-info" style={{ fontSize: '0.9rem' }}>{selectedSummaryModal.collection_group}</span>
              </h3>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => { setSelectedSummaryModal(null); setIsEditingBatch(false); }}
              style={{ borderRadius: '50%', width: '28px', height: '28px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              title={t.cancel}
            >
              <X size={16} />
            </button>
          </div>

          <div>
            {isEditingBatch ? (
              <form onSubmit={handleEditBatchSubmit}>
                {editBatchError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{editBatchError}</div>}
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">{t.paymentDate}</label>
                    <FormattedDateInput
                      className="form-control"
                      value={editBatchDate}
                      onChange={(e) => setEditBatchDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.paymentMode}</label>
                    <select
                      className="form-control"
                      value={editBatchMode}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setEditBatchMode(mode);
                      }}
                      required
                    >
                      <option value="Cash">{t.cash}</option>
                      <option value="UPI">{t.upi}</option>
                      <option value="Split">பகுதி வசூல் (ரொக்கம் + இணையவழி)</option>
                    </select>
                  </div>
                </div>

                {editBatchMode === 'Split' && (
                  <div className="split-form" style={{ background: 'var(--bg-secondary)', padding: '0.75rem', borderRadius: '4px', marginBottom: '1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.75rem' }}>ரொக்கம் பகுதி (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={editBatchCash}
                          onChange={(e) => setEditBatchCash(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.75rem' }}>இணையவழி (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={editBatchUpi}
                          onChange={(e) => setEditBatchUpi(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.75rem' }}>கூடுதல் இருப்பு (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={editBatchExcess}
                          onChange={(e) => setEditBatchExcess(e.target.value)}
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
                    placeholder="குறிப்புகள்"
                    rows="1"
                    value={editBatchRemarks}
                    onChange={(e) => setEditBatchRemarks(e.target.value)}
                  />
                </div>

                <h4 style={{ fontSize: '0.95rem', fontWeight: 600, marginTop: '1rem', marginBottom: '0.5rem' }}>பட்டுவாடா விவரங்கள் திருத்தம் ({editBatchItems.length})</h4>
                <div className="table-wrapper" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                  <table className="table" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th>{t.loanCode}</th>
                        <th>{t.customerName}</th>
                        <th>{t.installmentNo}</th>
                        <th style={{ textAlign: 'right', width: '100px' }}>{lang === 'ta' ? 'ஆவணக் கட்டணம்' : 'Doc Charges'} (₹)</th>
                        <th style={{ textAlign: 'right', width: '120px' }}>{t.paidAmount} (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editBatchItems.map((item, idx) => (
                        <tr key={item.id}>
                          <td><span className="badge badge-info">{item.loan_code}</span></td>
                          <td>
                            <strong>{item.customer_name}</strong>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.customer_code}</div>
                          </td>
                          <td>#{item.installment_number}</td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              className="form-control form-control-sm"
                              style={{ textAlign: 'right', padding: '2px 5px', height: '28px' }}
                              value={item.document_charges}
                              onChange={(e) => handleEditBatchItemDocChange(idx, e.target.value)}
                            />
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              step="0.01"
                              className="form-control form-control-sm"
                              style={{ textAlign: 'right', padding: '2px 5px', height: '28px' }}
                              value={item.amount_received}
                              onChange={(e) => handleEditBatchItemAmountChange(idx, e.target.value)}
                              required
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setIsEditingBatch(false)}>
                    {t.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={editBatchLoading}>
                    {editBatchLoading ? t.loading : 'சேமிக்கவும் (Save Batch)'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '1rem', backgroundColor: 'var(--bg-tertiary)', padding: '0.85rem', borderRadius: 'var(--border-radius-md)' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.paymentDate}</div>
                    <strong>{formatDate(selectedSummaryModal.payment_date)}</strong>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.totalCollectionAmount}</div>
                    <strong style={{ color: 'var(--primary)', fontSize: '1.1rem' }}>₹{selectedSummaryModal.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.paymentMode}</div>
                    <span className="badge badge-warning">{selectedSummaryModal.payment_mode}</span>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t.collectedBy}</div>
                    <span>{selectedSummaryModal.created_by_name && selectedSummaryModal.created_by_name !== 'Staff' && selectedSummaryModal.created_by_name !== 'Employee' ? selectedSummaryModal.created_by_name : t.member}</span>
                  </div>
                </div>

                <h4 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '0.5rem' }}>{t.receiptPreview} ({selectedSummaryModal.items?.length || 0})</h4>
                <div className="table-wrapper" style={{ maxHeight: '280px', overflowY: 'auto' }}>
                  <table className="table" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th>{t.loanCode}</th>
                        <th>{t.customerName}</th>
                        <th>{t.installmentNo}</th>
                        <th style={{ textAlign: 'right' }}>{t.paidAmount}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedSummaryModal.items || []).map(item => (
                        <tr key={item.id}>
                          <td><span className="badge badge-info">{item.loan_code}</span></td>
                          <td>
                            <strong>{item.customer_name}</strong>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.customer_code}</div>
                            {item.nominee_name && (
                              <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                {t.nominee || 'Nominee'}: <strong>{item.nominee_name}</strong>
                              </div>
                            )}
                          </td>
                          <td>#{item.installment_number}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--primary)' }}>
                            ₹{item.amount_received.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', marginTop: '1.25rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        const items = selectedSummaryModal.items || [];
                        setSelectedSummaryModal(null);
                        loadBatchToBasket(items);
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      <RotateCcw size={16} /> {t.loadPreviousBatch}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => startEditBatch(selectedSummaryModal)}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      <Pencil size={16} /> {lang === 'ta' ? 'தொகுப்பைத் திருத்து (Edit Batch)' : 'Edit Batch'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setReceiptTarget({ groupCode: selectedSummaryModal.collection_group })}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      <Printer size={16} /> {t.printReceipt}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => { setSelectedSummaryModal(null); setIsEditingBatch(false); }}
                  >
                    {t.cancel}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Multi-Installment Selection Modal (Full-Screen Overlay) */}
      {showEmiModal && selectedLoanForEMIs && (
        <div className="modal-backdrop" style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1050, padding: '1rem'
        }}>
          <div className="card" style={{
            width: '95vw', maxWidth: '1200px', height: '90vh', display: 'flex', flexDirection: 'column', padding: '1.5rem', position: 'relative', margin: 0
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Calendar className="brand-icon" size={24} />
                  <strong>{selectedLoanForEMIs.loan.customer_name}</strong>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>({selectedLoanForEMIs.loan.customer_code})</span>
                </h3>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '4px', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                  <span>{lang === 'ta' ? 'கடன் குறியீடு' : 'Loan Code'}: <span className="badge badge-info">{selectedLoanForEMIs.loan.loan_code}</span></span>
                  <span>{t.mobileNumber}: <strong>{selectedLoanForEMIs.loan.mobile || '-'}</strong></span>
                  <span>{lang === 'ta' ? 'மாதத் தவணை' : 'EMI Amount'}: <strong style={{ color: 'var(--primary)' }}>₹{parseFloat(selectedLoanForEMIs.loan.emi_amount).toLocaleString('en-IN')}</strong></span>
                </div>
              </div>
              <button onClick={() => setShowEmiModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                <X size={24} />
              </button>
            </div>

            {emiModalError && <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>{emiModalError}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={modalSchedules.length > 0 && modalSchedules.every(s => s.checked)}
                  onChange={toggleSelectAllSchedules}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
                {lang === 'ta' ? 'அனைத்து தவணைகளையும் தேர்ந்தெடு' : 'Select All Installments'}
              </label>
              <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {lang === 'ta'
                  ? `தேர்ந்தெடுக்கப்பட்டது: ${modalSchedules.filter(s => s.checked).length} / ${modalSchedules.length} தவணைகள்`
                  : `Selected: ${modalSchedules.filter(s => s.checked).length} of ${modalSchedules.length} Installment(s)`}
              </span>
            </div>

            <div className="table-wrapper" style={{ flex: 1, overflowY: 'auto', marginBottom: '1rem', border: '1px solid var(--border-color)', borderRadius: 'var(--border-radius-md)' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                    <th>{lang === 'ta' ? 'தவணை எண்' : 'Installment #'}</th>
                    <th>{lang === 'ta' ? 'செலுத்த வேண்டிய தேதி' : 'Due Date'}</th>
                    <th style={{ textAlign: 'right' }}>{lang === 'ta' ? 'தவணை தொகை' : 'Amount Due'}</th>
                    <th style={{ textAlign: 'right' }}>{lang === 'ta' ? 'செலுத்தப்பட்ட தொகை' : 'Amount Paid'}</th>
                    <th style={{ textAlign: 'right' }}>{lang === 'ta' ? 'நிலுவை தொகை' : 'Pending Amount'}</th>
                    <th style={{ textAlign: 'right', width: '160px' }}>{lang === 'ta' ? 'செலுத்தும் தொகை (₹)' : 'Paying Amount (₹)'}</th>
                    <th style={{ textAlign: 'center' }}>{lang === 'ta' ? 'நிலை' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {modalLoading ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '3rem' }}>
                        <RefreshCw size={24} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                      </td>
                    </tr>
                  ) : modalSchedules.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                        {lang === 'ta' ? 'நிலுவை தவணைகள் எதுவுமில்லை' : 'No unpaid installments found.'}
                      </td>
                    </tr>
                  ) : (
                    modalSchedules.map(sched => {
                      const dueAmt = parseFloat(sched.amount_due || 0);
                      const paidAmt = parseFloat(sched.amount_paid || 0);
                      const pendingAmt = dueAmt - paidAmt;
                      return (
                        <tr
                          key={sched.id}
                          style={{ backgroundColor: sched.checked ? 'var(--bg-tertiary)' : 'transparent' }}
                        >
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={sched.checked}
                              onChange={() => toggleScheduleCheck(sched.id)}
                              style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                            />
                          </td>
                          <td>
                            <span className="badge badge-warning" style={{ fontSize: '0.85rem' }}>#{sched.installment_number}</span>
                          </td>
                          <td>{formatDate(sched.due_date)}</td>
                          <td style={{ textAlign: 'right' }}>₹{dueAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>₹{paidAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--danger)' }}>
                            ₹{pendingAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={pendingAmt + 100000}
                              className="form-control"
                              style={{ textAlign: 'right', padding: '0.35rem 0.5rem', fontWeight: 700, color: 'var(--primary)' }}
                              value={sched.amountToPay}
                              onChange={(e) => handleModalAmountToPayChange(sched.id, e.target.value)}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className={`badge badge-${sched.status === 'partial' ? 'warning' : 'info'}`} style={{ fontSize: '0.75rem' }}>
                              {sched.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த வசூல் தொகை' : 'Total Selected Collection Amount'}
                </div>
                <strong style={{ fontSize: '1.4rem', color: 'var(--primary)' }}>
                  ₹{modalSchedules.filter(s => s.checked).reduce((sum, s) => sum + (parseFloat(s.amountToPay) || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </strong>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEmiModal(false)} style={{ padding: '0.5rem 1.25rem' }}>
                  {t.cancel}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleApplySelectedEMIs}
                  disabled={modalLoading || modalSchedules.filter(s => s.checked).length === 0}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 1.25rem', fontWeight: 600 }}
                >
                  <CheckCircle2 size={18} /> {lang === 'ta' ? 'உறுதிசெய் (Apply Selected EMIs)' : 'Apply Selected EMIs'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

      {receiptTarget && (
        <ReceiptModal
          groupCode={receiptTarget.groupCode}
          notice={receiptTarget.notice}
          onClose={() => setReceiptTarget(null)}
        />
      )}

      {cancelSummary && (
        <CancelEntryModal
          summary={
            <>
              <div><span className="badge badge-info">{cancelSummary.collection_group}</span></div>
              <div style={{ marginTop: '4px' }}>
                {formatDate(cancelSummary.payment_date)} · {cancelSummary.total_loans} {t.accounts} ·{' '}
                <strong>₹{parseFloat(cancelSummary.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          }
          onConfirm={confirmCancelBatch}
          onClose={() => setCancelSummary(null)}
        />
      )}
    </div>
  );
}
