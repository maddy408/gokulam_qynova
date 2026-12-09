import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Printer, Filter, Calendar, RefreshCw, User, FileText, FileSpreadsheet, WifiOff } from 'lucide-react';
import { subscribeNetworkStatus } from '../services/networkStatus';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import { getPaginationRange } from '../utils/pagination';
import DataTablePagination from '../components/DataTablePagination';
import { SortableHeader, sortTableData } from '../utils/tableUtils';
import { printReport, downloadReportPdf, exportReportExcel } from '../utils/reportExport';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

export default function ReportsPage() {
  const { t, lang } = useLanguage();
  const getTodayDateString = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const [activeTab, setActiveTab] = useState('customer_collected'); // 'customer_collected', 'collected', 'pending', 'pending_summary', or 'logs'
  
  // Filter states
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState(getTodayDateString());
  const [loanType, setLoanType] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'created', 'updated', 'deleted'

  // Customer filter states
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustDropdown, setShowCustDropdown] = useState(false);
  const [selectedCustomerText, setSelectedCustomerText] = useState('');

  // Member filter states
  const [employees, setEmployees] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');

  // Data states
  const [collectedData, setCollectedData] = useState([]);
  const [customerCollectedData, setCustomerCollectedData] = useState([]);
  const [nomineeCollectedData, setNomineeCollectedData] = useState([]);
  const [pendingData, setPendingData] = useState([]);
  const [pendingSummaryData, setPendingSummaryData] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scrollLoading, setScrollLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [isPrinting] = useState(false);

  useEffect(() => {
    return subscribeNetworkStatus((s) => setIsOnline(s.isOnline));
  }, []);
  const [fullPrintData] = useState([]);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(20);

  const getDefaultSortForTab = (tab) => {
    if (tab === 'logs') return { field: 'action_date', order: 'desc' };
    if (tab === 'collected' || tab === 'customer_collected' || tab === 'nominee_collected') {
      return { field: 'created_at', order: 'asc' };
    }
    return { field: 'loan_code', order: 'asc' };
  };

  // Sort state
  const [sortField, setSortField] = useState('created_at');
  const [sortOrder, setSortOrder] = useState('asc');

  const reportResetTrigger = `${activeTab}|${startDate}|${endDate}|${loanType}|${statusFilter}|${selectedCustomerId}|${selectedStaffId}|${sortField}|${sortOrder}`;

  const collectedSelection = useTableSelection({
    rows: collectedData,
    getRowKey: (c, idx) => (c.id !== undefined && c.id !== null ? String(c.id) : `col-${idx}`),
    getAmount: (c) => c.amount_received,
    resetTrigger: reportResetTrigger,
  });

  const customerSelection = useTableSelection({
    rows: customerCollectedData,
    getRowKey: (c, idx) => (c.customer_id !== undefined && c.customer_id !== null ? String(c.customer_id) : `row-${idx}`),
    getAmount: (c) => c.total_amount_paid,
    resetTrigger: reportResetTrigger,
  });

  const pendingSelection = useTableSelection({
    rows: pendingData,
    getRowKey: (p, idx) => (p.id !== undefined && p.id !== null ? String(p.id) : `pend-${idx}`),
    getAmount: (p) => (parseFloat(p.amount_due) || 0) - (parseFloat(p.amount_paid) || 0),
    resetTrigger: reportResetTrigger,
  });

  const pendingSummarySelection = useTableSelection({
    rows: pendingSummaryData,
    getRowKey: (row, idx) => (row.loan_id !== undefined && row.loan_id !== null ? String(row.loan_id) : `ps-${idx}`),
    getAmount: (row) => row.pending_amount,
    resetTrigger: reportResetTrigger,
  });

  const clearAllSelections = () => {
    collectedSelection.clearSelection();
    customerSelection.clearSelection();
    pendingSelection.clearSelection();
    pendingSummarySelection.clearSelection();
  };

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    clearAllSelections();
    const def = getDefaultSortForTab(newTab);
    setSortField(def.field);
    setSortOrder(def.order);
  };

  const handleSort = (field, order) => {
    setSortField(field);
    setSortOrder(order);
    setCurrentPage(1);
    fetchReportData(1, { sortBy: field, sortOrder: order });
  };

  const handlePageSizeChange = (newSize) => {
    setPageSize(newSize);
    setCurrentPage(1);
  };

  // Load customer directory and employees list on mount
  useEffect(() => {
    const fetchCustomersList = async () => {
      try {
        const data = await api.getCustomers({ compact: 1 });
        setCustomers(data);
      } catch (err) {
        console.error('Error fetching customers in reports:', err);
      }
    };
    const fetchEmployeesList = async () => {
      try {
        const data = await api.getUsers();
        setEmployees(data);
      } catch (err) {
        console.error('Error fetching employees in reports:', err);
      }
    };
    fetchCustomersList();
    fetchEmployeesList();
  }, []);

  // Filter customers matching text search query
  const filteredCustomers = React.useMemo(() => customers.filter(c => {
    const q = customerSearch.toLowerCase().trim();
    if (!q) return true;
    const name = (c.name || '').toLowerCase();
    const code = (c.customer_code || '').toLowerCase();
    const mobile = (c.mobile || '').toLowerCase();
    const idStr = (c.id || '').toString();
    return (
      name.includes(q) ||
      code.includes(q) ||
      mobile.includes(q) ||
      idStr.includes(q)
    );
  }), [customers, customerSearch]);

  // Fetch report data based on active tab and filters
  const fetchReportData = async (pageNumber = currentPage, overrideParams = {}) => {
    const page = typeof pageNumber === 'number' ? pageNumber : 1;
    if (page === 1) {
      setLoading(true);
      clearAllSelections();
    } else {
      setScrollLoading(true);
    }
    setError('');
    const sb = overrideParams.sortBy !== undefined ? overrideParams.sortBy : sortField;
    const so = overrideParams.sortOrder !== undefined ? overrideParams.sortOrder : sortOrder;

    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(activeTab === 'logs' && statusFilter ? { status: statusFilter } : {}),
      loanType,
      page: page,
      limit: pageSize,
      ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
      ...(selectedStaffId ? { staffId: selectedStaffId } : {}),
      ...(sb ? { sortBy: sb, sortOrder: so } : { sortBy: getDefaultSortForTab(activeTab).field, sortOrder: getDefaultSortForTab(activeTab).order })
    };

    try {
      if (activeTab === 'collected') {
        const res = await api.getCollectedReport(filters);
        const fetchedData = res.data || [];
        setCollectedData(prev => {
          if (page === 1) return fetchedData;
          const existingIds = new Set(prev.map(c => c.id));
          const newItems = fetchedData.filter(c => !existingIds.has(c.id));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else if (activeTab === 'customer_collected') {
        const res = await api.getCustomerCollectedReport(filters);
        const fetchedData = res.data || [];
        setCustomerCollectedData(prev => {
          if (page === 1) return fetchedData;
          const existingIds = new Set(prev.map(c => c.customer_id));
          const newItems = fetchedData.filter(c => !existingIds.has(c.customer_id));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else if (activeTab === 'nominee_collected') {
        const res = await api.getNomineeCollectedReport(filters);
        const fetchedData = res.data || [];
        setNomineeCollectedData(prev => {
          if (page === 1) return fetchedData;
          const existingIds = new Set(prev.map(c => c.nominee_key || c.nominee_name));
          const newItems = fetchedData.filter(c => !existingIds.has(c.nominee_key || c.nominee_name));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else if (activeTab === 'pending') {
        const res = await api.getPendingReport(filters);
        const fetchedData = res.data || [];
        setPendingData(prev => {
          if (page === 1) return fetchedData;
          const existingIds = new Set(prev.map(c => c.id));
          const newItems = fetchedData.filter(c => !existingIds.has(c.id));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else if (activeTab === 'pending_summary') {
        const res = await api.getPendingSummaryReport(filters);
        const fetchedData = res.data || [];
        setPendingSummaryData(prev => {
          if (page === 1) return fetchedData;
          const existingIds = new Set(prev.map(c => `${c.customer_id}-${c.loan_id}`));
          const newItems = fetchedData.filter(c => !existingIds.has(`${c.customer_id}-${c.loan_id}`));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(res.summary || null);
      } else {
        const res = await api.getAuditLogs(filters);
        const fetchedData = res.data || [];
        setAuditLogs(prev => {
          if (page === 1) return fetchedData;
          const existingKeys = new Set(prev.map(c => `${c.action_type}-${c.action_date}-${c.details}`));
          const newItems = fetchedData.filter(c => !existingKeys.has(`${c.action_type}-${c.action_date}-${c.details}`));
          return [...prev, ...newItems];
        });
        setTotalItems(res.total || 0);
        setReportSummary(null);
      }
    } catch (err) {
      setError(err.message || 'Error fetching report.');
    } finally {
      setLoading(false);
      setScrollLoading(false);
    }
  };

  const handleTableScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 100) {
      if (loading || scrollLoading) return;

      let currentList = [];
      if (activeTab === 'customer_collected') currentList = customerCollectedData;
      else if (activeTab === 'collected') currentList = collectedData;
      else if (activeTab === 'nominee_collected') currentList = nomineeCollectedData;
      else if (activeTab === 'pending') currentList = pendingData;
      else if (activeTab === 'pending_summary') currentList = pendingSummaryData;
      else if (activeTab === 'logs') currentList = auditLogs;

      if (currentList.length > 0 && currentList.length < totalItems) {
        const nextPage = Math.floor(currentList.length / pageSize) + 1;
        setCurrentPage(nextPage);
      }
    }
  };

  // Reset currentPage to 1 when tab or filters change
  useEffect(() => {
    setCurrentPage(1);
    fetchReportData(1);
  }, [activeTab, startDate, endDate, statusFilter, loanType, selectedCustomerId, selectedStaffId, sortField, sortOrder]);

  // Fetch when page changes (> 1)
  useEffect(() => {
    if (currentPage > 1) {
      fetchReportData(currentPage);
    }
  }, [currentPage]);

  const [exportBusy, setExportBusy] = useState(''); // '', 'print', 'pdf', 'excel'

  // Builds the report (ALL records across all pages, with the current filters and sort order)
  // used by Print, Download PDF and Export Excel.
  const buildReport = async () => {
    const filters = {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      loanType,
      ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
      ...(activeTab !== 'customer_collected' && selectedStaffId ? { staffId: selectedStaffId } : {}),
      ...(activeTab === 'logs' && statusFilter ? { status: statusFilter } : {}),
      ...(sortField ? { sortBy: sortField, sortOrder } : { sortBy: getDefaultSortForTab(activeTab).field, sortOrder: getDefaultSortForTab(activeTab).order })
    };
    const today = getTodayDateString();
    const sNoLabel = lang === 'ta' ? 'வ.எண்' : 'S.No';
    const memberName = (name) => (name && name !== 'Staff' && name !== 'Employee') ? name : t.member;
    const listOf = (res) => (Array.isArray(res) ? res : (res.data || []));

    let title = '';
    let fileName = '';
    let columns = [];
    let rows = [];
    let summary = [];

    if (activeTab === 'collected') {
      const res = await api.getCollectedReport(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'வசூல் அறிக்கை' : 'Collection Report';
      fileName = 'Collected_List';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: t.date, type: 'date', width: 13 },
        { header: t.fullName, type: 'text', width: 22 },
        { header: t.customerCode, type: 'text', width: 15, nowrap: true },
        { header: t.mobileNumber, type: 'text', width: 13, nowrap: true },
        { header: t.loanCode, type: 'text', width: 10, nowrap: true },
        { header: t.loanType, type: 'text', width: 10 },
        { header: t.collectionAmount, type: 'money', width: 14, sum: true },
        { header: t.cashPortion, type: 'money', width: 12, sum: true },
        { header: t.upiPortion, type: 'money', width: 12, sum: true },
        { header: t.mode, type: 'text', width: 10 },
        { header: t.batchCode, type: 'text', width: 22 },
        { header: t.collectedBy, type: 'text', width: 14 },
        { header: t.remarks, type: 'text', width: 24 }
      ];
      rows = data.map((c, i) => [
        i + 1, c.payment_date, c.customer_name, c.customer_code, c.mobile, c.loan_code, c.loan_type,
        c.amount_received, c.amount_cash, c.amount_upi, c.payment_mode, c.collection_group || '',
        memberName(c.collector_name), c.remarks || ''
      ]);
    } else if (activeTab === 'customer_collected') {
      const res = await api.getCustomerCollectedReport(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'வாடிக்கையாளர் வசூல் சுருக்கம்' : 'Customer Collection Summary';
      fileName = 'Customer_Collection_Summary';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: t.customerCode, type: 'text', width: 15, nowrap: true },
        { header: t.loanCode, type: 'text', width: 14 },
        { header: t.fullName, type: 'text', width: 22 },
        { header: t.mobileNumber, type: 'text', width: 13, nowrap: true },
        { header: t.nominee, type: 'text', width: 20 },
        { header: t.totalCollectionAmount, type: 'money', width: 15, sum: true },
        { header: t.cashPortion, type: 'money', width: 12, sum: true },
        { header: t.upiPortion, type: 'money', width: 12, sum: true },
        { header: t.paidDate, type: 'date', width: 12 }
      ];
      rows = data.map((c, i) => [
        i + 1, c.customer_code, c.loan_code || '', c.customer_name, c.mobile, c.nominee_name || '',
        c.total_amount_paid, c.total_cash, c.total_upi, c.last_payment_date
      ]);
    } else if (activeTab === 'nominee_collected') {
      const res = await api.getNomineeCollectedReport(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'வாரிசுதாரர் வசூல் சுருக்கம்' : 'Nominee Collection Summary';
      fileName = 'Nominee_Collection_Summary';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: lang === 'ta' ? 'வாரிசுதாரர் பெயர்' : 'Nominee Name', type: 'text', width: 22 },
        { header: t.mobileNumber, type: 'text', width: 13, nowrap: true },
        { header: lang === 'ta' ? 'செலுத்திய வாடிக்கையாளர்கள்' : 'Customers Paid', type: 'number', width: 12, sum: true },
        { header: t.totalCollectionAmount, type: 'money', width: 15, sum: true },
        { header: t.cashPortion, type: 'money', width: 12, sum: true },
        { header: t.upiPortion, type: 'money', width: 12, sum: true },
        { header: t.paidDate, type: 'date', width: 12 }
      ];
      rows = data.map((n, i) => [
        i + 1, n.nominee_name, n.nominee_mobile || '', n.total_customers_paid,
        n.total_amount_paid, n.total_cash, n.total_upi, n.last_payment_date
      ]);
    } else if (activeTab === 'pending') {
      const res = await api.getPendingReport(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'நிலுவை அறிக்கை' : 'Pending Schedule Report';
      fileName = 'Pending_Due_List';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: t.dueDate, type: 'date', width: 12 },
        { header: t.fullName, type: 'text', width: 22 },
        { header: t.mobileNumber, type: 'text', width: 13, nowrap: true },
        { header: t.nominee, type: 'text', width: 18 },
        { header: t.customerCode, type: 'text', width: 15, nowrap: true },
        { header: t.loanCode, type: 'text', width: 10, nowrap: true },
        { header: t.loanType, type: 'text', width: 10 },
        { header: t.emiAmount, type: 'money', width: 12, sum: true },
        { header: t.paidAmount, type: 'money', width: 12, sum: true },
        { header: t.outstandingAmount, type: 'money', width: 13, sum: true },
        { header: t.installmentNo, type: 'text', width: 9 },
        { header: t.disbursedBy, type: 'text', width: 14 }
      ];
      rows = data.map((p, i) => [
        i + 1, p.due_date, p.customer_name, p.mobile || '', p.nominee_name || '', p.customer_code,
        p.loan_code, p.loan_type, p.amount_due, p.amount_paid,
        parseFloat(p.amount_due || 0) - parseFloat(p.amount_paid || 0),
        `#${p.installment_number}`, memberName(p.disbursed_by_name)
      ]);
    } else if (activeTab === 'pending_summary') {
      const res = await api.getPendingSummaryReport(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'வசூல் செய்ய வேண்டிய நிலுவைகள் (வாடிக்கையாளர்)' : 'Pending Collections by Customer';
      fileName = 'Pending_Collections_By_Customer';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: t.fullName, type: 'text', width: 22 },
        { header: t.customerCode, type: 'text', width: 15, nowrap: true },
        { header: t.mobileNumber, type: 'text', width: 13, nowrap: true },
        { header: t.nominee, type: 'text', width: 18 },
        { header: t.loanCode, type: 'text', width: 10, nowrap: true },
        { header: t.loanType, type: 'text', width: 10 },
        { header: t.totalLoanAmount, type: 'money', width: 14, sum: true },
        { header: t.disbursedAmountText, type: 'money', width: 14, sum: true },
        { header: t.paidAmount, type: 'money', width: 13, sum: true },
        { header: t.remainingUndisbursedBalance, type: 'money', width: 14, sum: true },
        { header: lang === 'ta' ? 'நிலுவை தவணைகள்' : 'Pending EMIs', type: 'number', width: 10, sum: true }
      ];
      rows = data.map((p, i) => [
        i + 1, p.customer_name, p.customer_code, p.mobile, p.nominee_name || '', p.loan_code, p.loan_type,
        p.loan_amount, p.disbursed_amount, p.total_paid, p.pending_amount, p.pending_emi_count
      ]);
    } else {
      const res = await api.getAuditLogs(filters);
      const data = listOf(res);
      title = lang === 'ta' ? 'தணிக்கை பதிவு' : 'Audit Logs Report';
      fileName = 'Audit_Logs';
      columns = [
        { header: sNoLabel, type: 'number', width: 6 },
        { header: t.auditAction, type: 'text', width: 22 },
        { header: t.auditDateTime, type: 'text', width: 20 },
        { header: t.auditUser, type: 'text', width: 16 },
        { header: t.auditDetails, type: 'text', width: 70 }
      ];
      rows = data.map((l, i) => [
        i + 1, l.action_type, l.action_date ? new Date(l.action_date).toLocaleString('en-IN') : '', l.staff_name, l.details
      ]);
    }

    // Filter description shown at the top of the printout / PDF / Excel
    const meta = [];
    if (activeTab !== 'pending_summary') {
      const from = startDate ? formatDate(startDate) : (lang === 'ta' ? 'தொடக்கம்' : 'Start');
      const to = endDate ? formatDate(endDate) : (lang === 'ta' ? 'இன்று வரை' : 'Till date');
      meta.push([lang === 'ta' ? 'காலம்' : 'Period', startDate && startDate === endDate ? from : `${from} - ${to}`]);
    }
    if (activeTab !== 'logs') {
      const loanTypeLabel = loanType === 'all' ? t.allChits
        : loanType === 'weekly' ? t.weekly
        : loanType === 'monthly' ? t.monthly
        : (lang === 'ta' ? '80 வார சீட்டு' : '80 Week Chit');
      meta.push([t.loanType, loanTypeLabel]);
    }
    if (selectedCustomerId && selectedCustomerText) meta.push([t.navCustomers, selectedCustomerText]);
    if (selectedStaffId && activeTab !== 'customer_collected') {
      const emp = employees.find(e => String(e.id) === String(selectedStaffId));
      if (emp) meta.push([t.collectedBy, emp.name]);
    }
    if (activeTab === 'logs' && statusFilter && statusFilter !== 'all') meta.push([lang === 'ta' ? 'நிலை' : 'Status', statusFilter]);

    const datePart = startDate && endDate && activeTab !== 'pending_summary'
      ? (startDate === endDate ? startDate : `${startDate}_to_${endDate}`)
      : today;

    return {
      title,
      sheetName: fileName.replace(/_/g, ' '),
      fileBase: `${fileName}_${datePart}`,
      meta,
      summary,
      columns,
      rows,
      totalLabel: lang === 'ta' ? 'மொத்தம்' : 'Total',
      recordsLabel: lang === 'ta' ? 'பதிவுகள்' : 'Records',
      pageLabel: lang === 'ta' ? 'பக்கம்' : 'Page',
      generatedLabel: lang === 'ta' ? 'உருவாக்கிய நேரம்' : 'Generated on',
      emptyLabel: lang === 'ta' ? 'பதிவுகள் இல்லை' : 'No records found'
    };
  };

  const runExport = async (kind) => {
    setExportBusy(kind);
    setError('');
    try {
      const report = await buildReport();
      if (kind === 'excel') {
        await exportReportExcel(report);
      } else if (kind === 'pdf') {
        await downloadReportPdf(report);
      } else {
        await printReport(report);
      }
    } catch (err) {
      console.error('Report export error:', err);
      setError((lang === 'ta' ? 'ஏற்றுமதி பிழை: ' : 'Export error: ') + (err.message || err));
    } finally {
      setExportBusy('');
    }
  };

  return (
    <div className="page-fixed-shell">
      {/* Print Only Banner Header - Official Banking Statement Style */}
      <div className="print-banner">
        <div className="print-header-top">
          <div>
            <div className="print-company-name">GOKULAM FINANCE</div>
            <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px', fontWeight: 600 }}>OFFICIAL FINANCIAL LEDGER & STATEMENT REPORT</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="print-doc-title">
              {activeTab === 'collected'
                ? (lang === 'ta' ? 'வசூல் அறிக்கை' : 'COLLECTION REPORT STATEMENT')
                : activeTab === 'customer_collected'
                ? (lang === 'ta' ? 'வாடிக்கையாளர் வசூல் சுருக்கம் (கடன் வாரியாக)' : 'CUSTOMER COLLECTION SUMMARY (LOAN-WISE)')
                : activeTab === 'pending'
                ? (lang === 'ta' ? 'நிலுவை அறிக்கை' : 'PENDING SCHEDULE REPORT')
                : activeTab === 'pending_summary'
                ? (lang === 'ta' ? 'வசூல் செய்ய வேண்டிய நிலுவைகள் (வாடிக்கையாளர்)' : 'PENDING COLLECTIONS BY CUSTOMER')
                : (lang === 'ta' ? 'தணிக்கை பதிவு' : 'AUDIT LOGS REPORT')}
            </div>
            <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px' }}>
              <strong>Date:</strong> {new Date().toLocaleDateString('en-IN')} {new Date().toLocaleTimeString('en-IN')}
            </div>
          </div>
        </div>

        <div className="print-meta-grid">
          <div className="print-meta-item">
            <strong>{t.loanType}:</strong> {loanType === 'weekly_80' ? (lang === 'ta' ? '80 வார சீட்டு' : '80 WEEK CHIT') : loanType.toUpperCase()}
          </div>
          {activeTab !== 'pending_summary' && (
            <div className="print-meta-item">
              <strong>Period:</strong> {startDate || 'All'} to {endDate || 'All'}
            </div>
          )}
          {selectedCustomerText && (
            <div className="print-meta-item">
              <strong>{t.navCustomers}:</strong> {selectedCustomerText}
            </div>
          )}
          <div className="print-meta-item">
            <strong>Total Records:</strong> {totalItems} {t.entries}
          </div>
        </div>
      </div>

      <div className="page-header no-print">
        <h1 className="page-title">{t.navReports}</h1>
        <div className="action-buttons">
          <button className="btn btn-secondary" onClick={() => runExport('print')} disabled={loading || !!exportBusy}>
            {exportBusy === 'print' ? <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> : <Printer size={18} />} {t.printReport}
          </button>
          <button className="btn btn-secondary" onClick={() => runExport('pdf')} disabled={loading || !!exportBusy}>
            {exportBusy === 'pdf' ? <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> : <FileText size={18} />} {t.downloadPdf}
          </button>
          <button className="btn btn-primary" onClick={() => runExport('excel')} disabled={loading || !!exportBusy}>
            {exportBusy === 'excel' ? <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> : <FileSpreadsheet size={18} />} {t.exportExcel}
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="alert alert-warning no-print" style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <WifiOff size={18} />
          <span>Offline Mode — Showing locally computed reports from synced cache and pending offline entries. Audit logs require an internet connection.</span>
        </div>
      )}

      {/* Tabs */}
      <div className="tabs no-print">
        <button
          className={`tab ${activeTab === 'customer_collected' ? 'active' : ''}`}
          onClick={() => handleTabChange('customer_collected')}
        >
          👤 {t.customerCollectedReport}
        </button>
        {/* <button
          className={`tab ${activeTab === 'nominee_collected' ? 'active' : ''}`}
          onClick={() => handleTabChange('nominee_collected')}
        >
          🤝 {t.nomineeCollectedReport}
        </button> */}
        <button
          className={`tab ${activeTab === 'collected' ? 'active' : ''}`}
          onClick={() => handleTabChange('collected')}
        >
          {t.collectedReport}
        </button>
        <button
          className={`tab ${activeTab === 'pending' ? 'active' : ''}`}
          onClick={() => handleTabChange('pending')}
        >
          {t.pendingReport}
        </button>
        <button
          className={`tab ${activeTab === 'pending_summary' ? 'active' : ''}`}
          onClick={() => handleTabChange('pending_summary')}
        >
          📋 {lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை (வாடிக்கையாளர்)' : 'Pending Collections (By Customer)'}
        </button>
        <button
          className={`tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => handleTabChange('logs')}
        >
          📋 {t.auditLogs}
        </button>
      </div>

      {/* Filters Card */}
      <div className="card no-print" style={{ padding: '0.5rem 0.75rem', marginBottom: '0.5rem', display: 'flex', gap: '0.5rem 0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.5rem 0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {activeTab === 'customer_collected' || activeTab === 'nominee_collected' ? (
            <div className="filter-group">
              <span className="filter-label"><Calendar size={16} /> {t.date || (lang === 'ta' ? 'தேதி' : 'Date')}:</span>
              <FormattedDateInput
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setEndDate(e.target.value);
                }}
              />
            </div>
          ) : activeTab !== 'pending_summary' && (
            <>
              <div className="filter-group">
                <span className="filter-label"><Calendar size={16} /> {t.fromDate}:</span>
                <FormattedDateInput
                  className="form-control"
                  style={{ padding: '0.4rem 0.65rem' }}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="filter-group">
                <span className="filter-label"><Calendar size={16} /> {t.endDate}:</span>
                <FormattedDateInput
                  className="form-control"
                  style={{ padding: '0.4rem 0.65rem' }}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </>
          )}

          {activeTab === 'logs' && (
            <div className="filter-group">
              <span className="filter-label"><Filter size={16} /> {lang === 'ta' ? 'செயல் நிலை / வகை' : 'Action Status'}:</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">{t.allStatuses || (lang === 'ta' ? 'அனைத்தும்' : 'All')}</option>
                <option value="created">{lang === 'ta' ? 'உருவாக்கப்பட்டது (Created)' : 'Created'}</option>
                <option value="updated">{lang === 'ta' ? 'புதுப்பிக்கப்பட்டது (Updated)' : 'Updated'}</option>
                <option value="deleted">{lang === 'ta' ? 'நீக்கப்பட்டது (Deleted)' : 'Deleted'}</option>
              </select>
            </div>
          )}

          {activeTab !== 'logs' && (
            <>
              <div className="filter-group">
                <span className="filter-label"><Filter size={16} /> {t.loanType}:</span>
                <select
                  className="form-control"
                  style={{ padding: '0.4rem 0.65rem' }}
                  value={loanType}
                  onChange={(e) => setLoanType(e.target.value)}
                >
                  <option value="all">{t.allChits}</option>
                  <option value="weekly">{t.weekly}</option>
                  <option value="weekly_80">{lang === 'ta' ? '80 வார சீட்டு' : '80 Week Chit'}</option>
                  <option value="monthly">{t.monthly}</option>
                </select>
              </div>

              {/* Customer Search Filter */}
              <div className="filter-group" style={{ position: 'relative', minWidth: '220px' }}>
                <span className="filter-label"><User size={16} /> {t.navCustomers}:</span>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
                  <input
                    type="text"
                    className="form-control"
                    style={{ padding: '0.4rem 2rem 0.4rem 0.65rem', fontSize: '0.85rem' }}
                    placeholder={t.allCustomers}
                    value={showCustDropdown ? customerSearch : (selectedCustomerText || t.allCustomers)}
                    onFocus={() => {
                      setCustomerSearch('');
                      setShowCustDropdown(true);
                    }}
                    onChange={(e) => {
                      if (!showCustDropdown) setShowCustDropdown(true);
                      setCustomerSearch(e.target.value);
                    }}
                    onBlur={() => {
                      setTimeout(() => setShowCustDropdown(false), 200);
                    }}
                  />
                  {selectedCustomerId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId('');
                        setSelectedCustomerText('');
                        setCustomerSearch('');
                      }}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '1rem',
                        color: 'var(--text-muted)'
                      }}
                    >
                      &times;
                    </button>
                  ) : (
                    <span style={{ position: 'absolute', right: '10px', pointerEvents: 'none', fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                      &#9662;
                    </span>
                  )}
                </div>

                {showCustDropdown && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--border-radius-sm)',
                      boxShadow: 'var(--card-shadow)',
                      zIndex: 200,
                      maxHeight: '180px',
                      overflowY: 'auto',
                      marginTop: '4px'
                    }}
                  >
                    <div
                      onClick={() => {
                        setSelectedCustomerId('');
                        setSelectedCustomerText('');
                        setShowCustDropdown(false);
                      }}
                      style={{
                        padding: '0.5rem 0.75rem',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--bg-tertiary)',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        color: 'var(--primary)'
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                    >
                      [{t.allCustomers}]
                    </div>
                    {filteredCustomers.length === 0 ? (
                      <div style={{ padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                        {t.noCustomersFound}
                      </div>
                    ) : (
                      filteredCustomers.slice(0, 50).map(c => (
                        <div
                          key={c.id}
                          onClick={() => {
                            setSelectedCustomerId(c.id.toString());
                            setSelectedCustomerText(`${c.name} (${c.customer_code})`);
                            setShowCustDropdown(false);
                          }}
                          style={{
                            padding: '0.5rem 0.75rem',
                            cursor: 'pointer',
                            borderBottom: '1px solid var(--bg-tertiary)',
                            fontSize: '0.85rem'
                          }}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={(e) => e.target.style.backgroundColor = 'var(--bg-tertiary)'}
                          onMouseLeave={(e) => e.target.style.backgroundColor = 'transparent'}
                        >
                          <strong>{c.name}</strong> <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({c.customer_code})</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Member Filter */}
          {activeTab !== 'customer_collected' && activeTab !== 'nominee_collected' && (
            <div className="filter-group">
              <span className="filter-label"><User size={16} /> {t.userLabel}</span>
              <select
                className="form-control"
                style={{ padding: '0.4rem 0.65rem', minWidth: '150px' }}
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
              >
                <option value="">{t.allUsers}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({(emp.role?.toLowerCase() === 'employee' || emp.role?.toLowerCase() === 'staff') ? t.member : emp.role})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchReportData(1); }} disabled={loading}>
          {loading ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : t.applyFilters}
        </button>
      </div>

      {error && <div className="alert alert-danger no-print">{error}</div>}

      {/* Financial Summary Dashboard Cards */}
      {reportSummary && activeTab !== 'logs' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '0.5rem',
          marginBottom: '0.5rem'
        }}>
          {activeTab === 'collected' ? (
            <>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalCollection}</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalCollected || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.cashCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalCash || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.upiCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalUpi || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : activeTab === 'customer_collected' ? (
            <>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalPayingCustomers}</span>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                  <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>{reportSummary.totalPaidLoans || reportSummary.totalPaidCustomers || 0}</strong>
                  {reportSummary.totalPaidCustomers && reportSummary.totalPaidCustomers !== reportSummary.totalPaidLoans && (
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      ({reportSummary.totalPaidCustomers} {lang === 'ta' ? 'வாடிக்கையாளர்கள்' : 'Customers'})
                    </span>
                  )}
                </div>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalCollectionAmount}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalCollectedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.cashCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalCash || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--warning)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.upiCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--warning)' }}>₹{parseFloat(reportSummary.totalUpi || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : activeTab === 'nominee_collected' ? (
            <>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalPayingNominees}</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>{reportSummary.totalPayingNominees || 0}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalCollectionAmount}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalCollectedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.cashCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalCash || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--warning)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.upiCollection}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--warning)' }}>₹{parseFloat(reportSummary.totalUpi || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : activeTab === 'pending' ? (
            <>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--danger)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalOutstandingDue}</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--danger)' }}>₹{parseFloat(reportSummary.totalOutstanding).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.totalExpectedDue}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--primary)' }}>₹{parseFloat(reportSummary.totalDue).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{t.paidPartialAmount}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalPaid).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்தக் கடன்கள்' : 'Total Active Loans'}</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>{reportSummary.totalLoans || 0}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--info)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்தக் கடன் தொகை' : 'Total Loan Amount'}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--info)' }}>₹{parseFloat(reportSummary.totalLoanAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'மொத்த வசூலான தொகை' : 'Total Collected So Far'}</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--success)' }}>₹{parseFloat(reportSummary.totalPaid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--danger)', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{lang === 'ta' ? 'வசூல் செய்ய வேண்டிய நிலுவை' : 'Pending Amount To Collect'}</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--danger)' }}>₹{parseFloat(reportSummary.totalPending || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </>
          )}
        </div>
      )}

      {/* Report Table */}
      {(() => {
        const getActiveData = () => {
          if (activeTab === 'collected') return collectedData;
          if (activeTab === 'customer_collected') return customerCollectedData;
          if (activeTab === 'nominee_collected') return nomineeCollectedData;
          if (activeTab === 'pending') return pendingData;
          if (activeTab === 'pending_summary') return pendingSummaryData;
          return auditLogs;
        };

        const activeData = getActiveData();
        const paginatedData = isPrinting ? fullPrintData : activeData;
        const numPageSize = pageSize === 'all' ? paginatedData.length : Number(pageSize || 20);
        const getSNo = (idx) => idx + 1;

        return (
          <>
            {loading ? (
              <div className="empty-state">
                <RefreshCw className="empty-icon" size={24} style={{ animation: 'spin 1.5s linear infinite' }} />
                <p>{t.loading}</p>
              </div>
            ) : activeTab === 'collected' ? (
              <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
                <h3 className="card-title print-only">{t.collectedPaymentsLedger}</h3>
                <TableSelectionSummary
                  selectedCount={collectedSelection.selectedCount}
                  totalAmount={collectedSelection.selectedTotalAmount}
                  amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த வசூல் தொகை:' : 'Selected Total Collection Amount:'}
                  onClear={collectedSelection.clearSelection}
                />
                <div
                  className="table-wrapper"
                  onScroll={handleTableScroll}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                          <SelectAllCheckbox
                            checked={collectedSelection.allDisplayedSelected}
                            indeterminate={collectedSelection.someDisplayedSelected}
                            disabled={collectedData.length === 0}
                            onChange={collectedSelection.toggleAll}
                          />
                        </th>
                        <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                        <SortableHeader label={t.date} field="payment_date" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.fullName} field="customer_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.mobileNumber} field="mobile" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.nominee} field="nominee_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.customerCode} field="customer_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.loanCode} field="loan_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.loanType} field="loan_type" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.collectionAmount} field="amount_received" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <th>{t.cashPortion}</th>
                        <th>{t.upiPortion}</th>
                        <SortableHeader label={t.mode} field="payment_mode" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.collectedBy} field="collector_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} className="no-print" />
                        <th className="no-print">{t.remarks}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {collectedData.length === 0 && !loading && !scrollLoading ? (
                        <tr>
                          <td colSpan="15" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {t.noCollectionRecords}
                          </td>
                        </tr>
                      ) : (
                        collectedData.map((c, idx) => (
                          <tr key={`col-${c.id}-${idx}`}>
                            <td className="no-print" style={{ textAlign: 'center' }}>
                              <RowCheckbox
                                checked={collectedSelection.isSelected(c, idx)}
                                onChange={(checked) => collectedSelection.toggleRow(c, idx, checked)}
                                ariaLabel={`Select ${c.customer_name || c.loan_code || `row ${idx + 1}`}`}
                              />
                            </td>
                            <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{getSNo(idx)}</td>
                            <td>{formatDate(c.payment_date)}</td>
                            <td><strong>{c.customer_name}</strong></td>
                            <td>{c.mobile || '-'}</td>
                            <td>{c.nominee_name || '-'}</td>
                            <td><span className="badge badge-info">{c.customer_code}</span></td>
                            <td><span className="badge badge-info">{c.loan_code}</span></td>
                            <td style={{ textTransform: 'capitalize' }}>{c.loan_type === 'weekly' ? t.weekly : t.monthly}</td>
                            <td><strong>₹{c.amount_received}</strong></td>
                            <td>₹{c.amount_cash}</td>
                            <td>₹{c.amount_upi}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'center' }}>
                                <span className={`badge badge-${
                                  c.payment_mode === 'Cash' ? 'success' : (c.payment_mode === 'UPI' ? 'info' : 'warning')
                                }`}>
                                  {c.payment_mode === 'Cash' ? t.cash : (c.payment_mode === 'UPI' ? t.upi : t.split)}
                                </span>
                                {c.collection_group && (
                                  <span className="badge badge-secondary" style={{ fontSize: '0.65rem', padding: '0.1rem 0.25rem' }} title={`Group ID: ${c.collection_group}`}>
                                    {t.bulkCollection}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="no-print">{(c.collector_name && c.collector_name !== 'Staff' && c.collector_name !== 'Employee') ? c.collector_name : t.member}</td>
                            <td className="no-print" style={{ fontSize: '0.8rem', maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {c.remarks || '-'}
                            </td>
                          </tr>
                        ))
                      )}
                      {(loading || scrollLoading) && (
                        <tr>
                          <td colSpan="15" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                            <RefreshCw size={18} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                  {lang === 'ta'
                    ? `காண்பிக்கப்படுவது ${collectedData.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
                    : `Showing ${collectedData.length} of ${totalItems} entries (Scroll down to load more)`}
                </div>
              </div>
            ) : activeTab === 'customer_collected' ? (
                <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <h3 className="card-title" style={{ margin: 0 }}>
                      {t.customerCollectedReport}
                      {loanType !== 'all' && (
                        <span className="badge badge-primary" style={{ marginLeft: '10px', fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>
                          {loanType === 'weekly' 
                            ? (lang === 'ta' ? 'வாராந்திரம் மட்டும்' : 'Weekly Only') 
                            : (loanType === 'weekly_80' 
                              ? (lang === 'ta' ? '80 வார சீட்டு மட்டும்' : '80 Week Chit Only') 
                              : (lang === 'ta' ? 'மாதாந்திரம் மட்டும்' : 'Monthly Only'))}
                        </span>
                      )}
                    </h3>
                  </div>

                  {/* Selected Rows Summary */}
                  <TableSelectionSummary
                    selectedCount={customerSelection.selectedCount}
                    totalAmount={customerSelection.selectedTotalAmount}
                    amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த வசூல் தொகை:' : 'Selected Total Collection Amount:'}
                    onClear={customerSelection.clearSelection}
                    showWhenEmpty={true}
                    containerTestId="customer-selection-summary"
                  />

                  <div
                    className="table-wrapper"
                    onScroll={handleTableScroll}
                  >
                    <table className="table">
                      <thead>
                        <tr>
                          <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                            <SelectAllCheckbox
                              checked={customerSelection.allDisplayedSelected}
                              indeterminate={customerSelection.someDisplayedSelected}
                              disabled={customerCollectedData.length === 0}
                              onChange={customerSelection.toggleAll}
                            />
                          </th>
                          <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                          <SortableHeader label={t.customerCode} field="customer_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.loanCode} field="loan_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.fullName} field="customer_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.mobileNumber} field="mobile" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.nominee} field="nominee_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.totalCollectionAmount} field="total_amount_paid" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <th>{t.cashPortion}</th>
                          <th>{t.upiPortion}</th>
                          <SortableHeader label={t.paidDate} field="last_payment_date" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        </tr>
                      </thead>
                      <tbody>
                        {customerCollectedData.length === 0 && !loading && !scrollLoading ? (
                          <tr>
                            <td colSpan="11" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                              {t.noCollectionRecords}
                            </td>
                          </tr>
                        ) : (
                          customerCollectedData.map((c, idx) => {
                            return (
                              <tr key={`cust-${c.customer_id}-${idx}`}>
                                <td className="no-print" style={{ textAlign: 'center' }}>
                                  <RowCheckbox
                                    checked={customerSelection.isSelected(c, idx)}
                                    onChange={(checked) => customerSelection.toggleRow(c, idx, checked)}
                                    ariaLabel={`Select ${c.customer_name || c.customer_code || `row ${idx + 1}`}`}
                                  />
                                </td>
                                <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{idx + 1}</td>
                                <td><span className="badge badge-info">{c.customer_code}</span></td>
                                <td>
                                  {c.loan_code ? (
                                    String(c.loan_code).split(',').map((code, bIdx) => (
                                      <span key={bIdx} className="badge badge-warning" style={{ marginRight: '4px', marginBottom: '2px', display: 'inline-block' }}>
                                        {code.trim()}
                                      </span>
                                    ))
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td><strong>{c.customer_name}</strong></td>
                                <td>{c.mobile || '-'}</td>
                                <td>{c.nominee_name || '-'}</td>
                                <td style={{ color: 'var(--primary)', fontWeight: 700 }}>₹{(c.total_amount_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                                <td>₹{(c.total_cash || 0).toLocaleString('en-IN')}</td>
                                <td>₹{(c.total_upi || 0).toLocaleString('en-IN')}</td>
                                <td>{formatDate(c.last_payment_date)}</td>
                              </tr>
                            );
                          })
                        )}
                        {(loading || scrollLoading) && (
                          <tr>
                            <td colSpan="12" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                              <RefreshCw size={18} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                    {lang === 'ta'
                      ? `காண்பிக்கப்படுவது ${customerCollectedData.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
                      : `Showing ${customerCollectedData.length} of ${totalItems} entries (Scroll down to load more)`}
                  </div>
                </div>
            ) : activeTab === 'pending' ? (
              <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
                <h3 className="card-title print-only">{t.pendingDuesLedger}</h3>
                <TableSelectionSummary
                  selectedCount={pendingSelection.selectedCount}
                  totalAmount={pendingSelection.selectedTotalAmount}
                  amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த நிலுவைத் தொகை:' : 'Selected Total Pending Amount:'}
                  onClear={pendingSelection.clearSelection}
                />
                <div
                  className="table-wrapper"
                  onScroll={handleTableScroll}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                          <SelectAllCheckbox
                            checked={pendingSelection.allDisplayedSelected}
                            indeterminate={pendingSelection.someDisplayedSelected}
                            disabled={pendingData.length === 0}
                            onChange={pendingSelection.toggleAll}
                          />
                        </th>
                        <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                        <SortableHeader label={t.dueDate} field="due_date" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.fullName} field="customer_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.mobileNumber} field="mobile" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.nominee} field="nominee_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.customerCode} field="customer_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.loanCode} field="loan_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.loanType} field="loan_type" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.emiAmount} field="amount_due" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.paidAmount} field="amount_paid" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.outstandingAmount} field="amount_due" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.installmentNo} field="installment_number" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.disbursedBy} field="disbursed_by_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} className="no-print" />
                      </tr>
                    </thead>
                    <tbody>
                      {pendingData.length === 0 && !loading && !scrollLoading ? (
                        <tr>
                          <td colSpan="14" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {t.noPendingRecords}
                          </td>
                        </tr>
                      ) : (
                        pendingData.map((p, idx) => {
                          const outstanding = parseFloat(p.amount_due) - parseFloat(p.amount_paid);
                          return (
                            <tr key={`pend-${p.id}-${idx}`}>
                              <td className="no-print" style={{ textAlign: 'center' }}>
                                <RowCheckbox
                                  checked={pendingSelection.isSelected(p, idx)}
                                  onChange={(checked) => pendingSelection.toggleRow(p, idx, checked)}
                                  ariaLabel={`Select ${p.customer_name || p.loan_code || `row ${idx + 1}`}`}
                                />
                              </td>
                              <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{getSNo(idx)}</td>
                              <td>{formatDate(p.due_date)}</td>
                              <td><strong>{p.customer_name}</strong></td>
                              <td>{p.mobile || '-'}</td>
                              <td>{p.nominee_name || '-'}</td>
                              <td><span className="badge badge-info">{p.customer_code}</span></td>
                              <td><span className="badge badge-info">{p.loan_code}</span></td>
                              <td style={{ textTransform: 'capitalize' }}>{p.loan_type === 'weekly' ? t.weekly : t.monthly}</td>
                              <td>₹{p.amount_due}</td>
                              <td>₹{p.amount_paid}</td>
                              <td style={{ color: 'var(--danger)', fontWeight: 700 }}>₹{outstanding}</td>
                              <td><span className="badge badge-warning">#{p.installment_number}</span></td>
                              <td className="no-print">{(p.disbursed_by_name && p.disbursed_by_name !== 'Staff' && p.disbursed_by_name !== 'Employee') ? p.disbursed_by_name : t.member}</td>
                            </tr>
                          );
                        })
                      )}
                      {(loading || scrollLoading) && (
                        <tr>
                          <td colSpan="14" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                            <RefreshCw size={18} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                  {lang === 'ta'
                    ? `காண்பிக்கப்படுவது ${pendingData.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
                    : `Showing ${pendingData.length} of ${totalItems} entries (Scroll down to load more)`}
                </div>
              </div>
            ) : activeTab === 'pending_summary' ? (() => {
              // Pre-compute rowSpan map for customer grouping
              const customerRowSpans = [];
              const custSNoMap = {};
              let spanIdx = 0;
              let custCounter = 0;
              while (spanIdx < pendingSummaryData.length) {
                const currentCustId = pendingSummaryData[spanIdx].customer_id;
                let spanCount = 1;
                while (
                  spanIdx + spanCount < pendingSummaryData.length &&
                  pendingSummaryData[spanIdx + spanCount].customer_id === currentCustId
                ) {
                  spanCount++;
                }
                customerRowSpans[spanIdx] = { span: spanCount, skip: false };
                custCounter++;
                custSNoMap[spanIdx] = custCounter;
                for (let k = 1; k < spanCount; k++) {
                  customerRowSpans[spanIdx + k] = { span: 0, skip: true };
                }
                spanIdx += spanCount;
              }

              return (
                <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
                  <h3 className="card-title print-only">{lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை (வாடிக்கையாளர் வாரியாக)' : 'Pending Collections List (By Customer)'}</h3>
                  <TableSelectionSummary
                    selectedCount={pendingSummarySelection.selectedCount}
                    totalAmount={pendingSummarySelection.selectedTotalAmount}
                    amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த நிலுவைத் தொகை:' : 'Selected Total Pending Amount:'}
                    onClear={pendingSummarySelection.clearSelection}
                  />
                  <div
                    className="table-wrapper"
                    onScroll={handleTableScroll}
                  >
                    <table className="table">
                      <thead>
                        <tr>
                          <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                            <SelectAllCheckbox
                              checked={pendingSummarySelection.allDisplayedSelected}
                              indeterminate={pendingSummarySelection.someDisplayedSelected}
                              disabled={pendingSummaryData.length === 0}
                              onChange={pendingSummarySelection.toggleAll}
                            />
                          </th>
                          <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                          <SortableHeader label={t.fullName} field="customer_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.customerCode} field="customer_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.mobileNumber} field="mobile" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.nominee} field="nominee_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={`${t.loanCode} & ${t.loanType}`} field="loan_code" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.totalLoanAmount} field="loan_amount" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.disbursedAmountText} field="disbursed_amount" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={t.paidAmount} field="total_paid" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={lang === 'ta' ? 'வசூல் செய்ய வேண்டியவை' : 'Pending to Collect'} field="pending_amount" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                          <SortableHeader label={lang === 'ta' ? 'நிலுவை தவணைகள்' : 'Pending EMIs'} field="pending_emi_count" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        </tr>
                      </thead>
                      <tbody>
                        {pendingSummaryData.length === 0 && !loading && !scrollLoading ? (
                          <tr>
                            <td colSpan="12" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                              {t.noPendingRecords}
                            </td>
                          </tr>
                        ) : (
                          pendingSummaryData.map((row, index) => (
                            <tr key={`ps-${row.loan_id}-${index}`}>
                              <td className="no-print" style={{ textAlign: 'center' }}>
                                <RowCheckbox
                                  checked={pendingSummarySelection.isSelected(row, index)}
                                  onChange={(checked) => pendingSummarySelection.toggleRow(row, index, checked)}
                                  ariaLabel={`Select ${row.customer_name || row.loan_code || `row ${index + 1}`}`}
                                />
                              </td>
                              {!customerRowSpans[index].skip && (
                                <>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      textAlign: 'center',
                                      fontWeight: 600,
                                      color: 'var(--text-muted)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {custSNoMap[index]}
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      fontWeight: 700,
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.customer_name}
                                    {customerRowSpans[index].span > 1 && (
                                      <div style={{ fontSize: '0.7rem', color: 'var(--primary)', fontWeight: 600, marginTop: '2px' }}>
                                        ({customerRowSpans[index].span} {lang === 'ta' ? 'கடன்கள்' : 'Loans'})
                                      </div>
                                    )}
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    <span className="badge badge-info">{row.customer_code}</span>
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.mobile}
                                  </td>
                                  <td
                                    rowSpan={customerRowSpans[index].span}
                                    style={{
                                      verticalAlign: 'middle',
                                      borderRight: '1.5px solid var(--border-color)',
                                      backgroundColor: customerRowSpans[index].span > 1 ? 'var(--bg-tertiary)' : 'transparent'
                                    }}
                                  >
                                    {row.nominee_name || '-'}
                                  </td>
                                </>
                              )}
                              <td>
                                <span className="badge badge-primary">{row.loan_code}</span>{' '}
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                  ({row.loan_type === 'weekly' ? (lang === 'ta' ? 'வாராந்திரம்' : 'Weekly') : (lang === 'ta' ? 'மாதாந்திரம்' : 'Monthly')})
                                </span>
                              </td>
                              <td>₹{row.loan_amount.toLocaleString('en-IN')}</td>
                              <td>₹{row.disbursed_amount.toLocaleString('en-IN')}</td>
                              <td style={{ color: 'var(--success)', fontWeight: 700 }}>₹{row.total_paid.toLocaleString('en-IN')}</td>
                              <td style={{ color: 'var(--danger)', fontWeight: 700 }}>₹{row.pending_amount.toLocaleString('en-IN')}</td>
                              <td>
                                <span className="badge badge-warning">
                                  {row.pending_emi_count} {lang === 'ta' ? 'தவணைகள்' : 'EMIs'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                        {(loading || scrollLoading) && (
                          <tr>
                            <td colSpan="12" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                              <RefreshCw size={18} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                    {lang === 'ta'
                      ? `காண்பிக்கப்படுவது ${pendingSummaryData.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
                      : `Showing ${pendingSummaryData.length} of ${totalItems} entries (Scroll down to load more)`}
                  </div>
                </div>
              );
            })() : (
              <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
                <h3 className="card-title print-only">{t.auditLogsLedger}</h3>
                <div
                  className="table-wrapper"
                  onScroll={handleTableScroll}
                >
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                        <SortableHeader label={t.auditAction} field="action_type" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.auditDateTime} field="action_date" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.auditUser} field="staff_name" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                        <SortableHeader label={t.auditDetails} field="details" currentSortField={sortField} currentSortOrder={sortOrder} onSort={handleSort} />
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.length === 0 && !loading && !scrollLoading ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                            {lang === 'ta' ? 'நடவடிக்கைப் பதிவுகள் ஏதும் இல்லை.' : 'No audit log records found matching filter.'}
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((log, idx) => {
                          const actionLower = (log.action_type || '').toLowerCase();
                          let badgeClass = 'badge-info';
                          if (actionLower.includes('delete') || actionLower.includes('cancel')) {
                            badgeClass = 'badge-danger';
                          } else if (actionLower.includes('update') || actionLower.includes('edit')) {
                            badgeClass = 'badge-warning';
                          } else if (actionLower.includes('create') || actionLower.includes('add') || actionLower.includes('register') || actionLower.includes('collect') || actionLower.includes('disburse')) {
                            badgeClass = 'badge-success';
                          }
                          return (
                            <tr key={`log-${idx}`}>
                              <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{getSNo(idx)}</td>
                              <td>
                                <span className={`badge ${badgeClass}`}>
                                  {log.action_type}
                                </span>
                              </td>
                              <td>{log.action_date ? new Date(log.action_date).toLocaleString('en-IN') : '-'}</td>
                              <td><strong>{log.staff_name || 'System'}</strong></td>
                              <td style={{ fontSize: '0.85rem' }}>{log.details}</td>
                            </tr>
                          );
                        })
                      )}
                      {(loading || scrollLoading) && (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                            <RefreshCw size={18} className="spin-icon" style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                  {lang === 'ta'
                    ? `காண்பிக்கப்படுவது ${auditLogs.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
                    : `Showing ${auditLogs.length} of ${totalItems} entries (Scroll down to load more)`}
                </div>
              </div>
            )}

            {/* Print Only Official Verification Signatures & Legal Disclaimer */}
            <div className="print-only">
              <div className="print-footer-signatures">
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'தயாரித்தவர் கையொப்பம்' : 'PREPARED BY'}</div>
                </div>
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'சரிபார்த்தவர் கையொப்பம்' : 'VERIFIED BY'}</div>
                </div>
                <div className="print-sig-col">
                  <div className="print-sig-line">{lang === 'ta' ? 'அதிகாரப்பூர்வ கையொப்பம் & முத்திரை' : 'AUTHORIZED SIGNATORY & SEAL'}</div>
                </div>
              </div>
              <div className="print-disclaimer">
                This is an official computer-generated financial statement report from Gokulam Finance System. Generated on {new Date().toLocaleString('en-IN')}. Page 1 of 1.
              </div>
            </div>
          </>
        );
      })()}
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
