import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Landmark, CheckCircle2, AlertCircle, RefreshCw, FileText, Trash2, Edit, Pencil, Filter } from 'lucide-react';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';
import { getPaginationRange } from '../utils/pagination';
import DataTablePagination from '../components/DataTablePagination';
import { SortableHeader } from '../utils/tableUtils';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

export default function LoanPage() {
  const { t, lang } = useLanguage();
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [loanCode, setLoanCode] = useState('');
  const [loanAmount, setLoanAmount] = useState('');
  const [emiAmount, setEmiAmount] = useState('');
  const [loanType, setLoanType] = useState('weekly');
  const [noOfCount, setNoOfCount] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Editing loan agreement state
  const [editingAgreement, setEditingAgreement] = useState(null);

  // Status Filter state
  const [statusFilter, setStatusFilter] = useState('all');

  // Search combobox state
  const [customerSearch, setCustomerSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedCustomerText, setSelectedCustomerText] = useState('');

  // Loans list and stats states
  const [loansList, setLoansList] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [stats, setStats] = useState({ disbursedCount: 0, disbursedAmount: 0, pendingCount: 0 });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('loan_code');
  const [sortOrder, setSortOrder] = useState('asc');
  const [typeFilter, setTypeFilter] = useState('all');
  const [showFormMobile, setShowFormMobile] = useState(false);
  const [deletingLoan, setDeletingLoan] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Disburse Modal states
  const [showDisburseModal, setShowDisburseModal] = useState(false);
  const [editingDisburseLoan, setEditingDisburseLoan] = useState(null);
  const [disburseAmount, setDisburseAmount] = useState('');
  const [disburseDate, setDisburseDate] = useState(new Date().toISOString().split('T')[0]);
  const [disburseRemarks, setDisburseRemarks] = useState('');
  const [newEmiAmount, setNewEmiAmount] = useState('');
  const [customBalance, setCustomBalance] = useState('');
  const [disburseLoading, setDisburseLoading] = useState(false);
  const [disburseError, setDisburseError] = useState('');
  const [editingDisbursementLog, setEditingDisbursementLog] = useState(null);

  const loanSelection = useTableSelection({
    rows: loansList,
    getRowKey: (loan) => String(loan.id),
    getAmount: (loan) => loan.loan_amount,
    resetTrigger: `${statusFilter}|${typeFilter}|${searchQuery}|${sortField}|${sortOrder}|${pageSize}`,
  });

  const fetchLoans = async (overrideParams = {}) => {
    setListLoading(true);
    const p = overrideParams.page !== undefined ? overrideParams.page : currentPage;
    if (p === 1) {
      loanSelection.clearSelection();
    }
    const l = overrideParams.limit !== undefined ? overrideParams.limit : pageSize;
    const st = overrideParams.status !== undefined ? overrideParams.status : statusFilter;
    const lt = overrideParams.loan_type !== undefined ? overrideParams.loan_type : typeFilter;
    const s = overrideParams.search !== undefined ? overrideParams.search : searchQuery;
    const sb = overrideParams.sortBy !== undefined ? overrideParams.sortBy : sortField;
    const so = overrideParams.sortOrder !== undefined ? overrideParams.sortOrder : sortOrder;

    try {
      const res = await api.getLoans({ 
        page: p, 
        limit: l,
        status: st !== 'all' ? st : undefined,
        loan_type: lt !== 'all' ? lt : undefined,
        search: s,
        sortBy: sb,
        sortOrder: so
      });
      const fetchedLoans = res.loans || [];
      setLoansList(prev => {
        if (p === 1) return fetchedLoans;
        const existingIds = new Set(prev.map(item => item.id));
        const newLoans = fetchedLoans.filter(item => !existingIds.has(item.id));
        return [...prev, ...newLoans];
      });
      setTotalItems(res.total || 0);
      if (res.stats) {
        setStats({
          totalCount: res.stats.totalCount ?? 0,
          disbursedCount: res.stats.disbursedCount ?? 0,
          disbursedAmount: res.stats.disbursedAmount ?? 0,
          pendingCount: res.stats.pendingCount ?? 0,
          completedCount: res.stats.completedCount ?? 0,
          ...res.stats
        });
      }
    } catch (err) {
      console.error('Error fetching loans:', err);
    } finally {
      setListLoading(false);
    }
  };

  const handleTableScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 60) {
      if (!listLoading && loansList.length < totalItems) {
        const nextPage = currentPage + 1;
        setCurrentPage(nextPage);
      }
    }
  };

  useEffect(() => {
    if (currentPage > 1) {
      fetchLoans({ page: currentPage });
    }
  }, [currentPage]);

  const handleSort = (field, order) => {
    setSortField(field);
    setSortOrder(order);
    setCurrentPage(1);
    fetchLoans({ page: 1, sortBy: field, sortOrder: order });
  };

  const handleStatusFilterChange = (status) => {
    setStatusFilter(status);
    setCurrentPage(1);
    fetchLoans({ page: 1, status });
  };

  const handleTypeFilterChange = (typeVal) => {
    setTypeFilter(typeVal);
    setCurrentPage(1);
    fetchLoans({ page: 1, loan_type: typeVal });
  };

  const fetchCustomers = async () => {
    try {
      const data = await api.getCustomers({ compact: 1 });
      setCustomers(Array.isArray(data) ? data : (data.data || []));
    } catch (err) {
      console.error('Error fetching customers:', err);
    }
  };

  useEffect(() => {
    fetchLoans({ page: 1 });
    fetchCustomers();
  }, []);

  // Sync selected customer text on selection change or load
  useEffect(() => {
    if (customers.length > 0 && customerId) {
      const selected = customers.find(c => c.id.toString() === customerId);
      if (selected) {
        setSelectedCustomerText(`${selected.name} (${selected.customer_code}) - ${selected.mobile}`);
      }
    }
  }, [customers, customerId]);

  // Filter list based on search term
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

  const handleSelectCustomer = (c) => {
    setCustomerId(c.id.toString());
    setSelectedCustomerText(`${c.name} (${c.customer_code}) - ${c.mobile}`);
    setCustomerSearch('');
    setShowDropdown(false);
  };

  const startEditAgreement = (loan) => {
    setEditingAgreement(loan);
    setError('');
    setSuccess('');
    setCustomerId(loan.customer_id.toString());
    setLoanCode(loan.loan_code || '');
    setLoanAmount(loan.loan_amount.toString());
    setEmiAmount(loan.emi_amount.toString());
    setLoanType(loan.loan_type);
    setNoOfCount(loan.no_of_count.toString());
    setStartDate(loan.start_date ? loan.start_date.split(/[T ]/)[0] : new Date().toISOString().split('T')[0]);

    setSelectedCustomerText(`${loan.customer_name} (${loan.customer_code}) - ${loan.mobile}`);
    setShowFormMobile(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEditAgreement = () => {
    setEditingAgreement(null);
    setError('');
    setSuccess('');
    setLoanCode('');
    setLoanAmount('');
    setEmiAmount('');
    setNoOfCount('');
    setStartDate(new Date().toISOString().split('T')[0]);
    setCustomerId('');
    setSelectedCustomerText('');
    setCustomerSearch('');
    setShowFormMobile(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    if (!customerId) {
      setError('முதலில் வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும்');
      setLoading(false);
      return;
    }

    const amt = parseFloat(loanAmount);
    const emi = parseFloat(emiAmount);
    const count = parseInt(noOfCount);

    if (isNaN(amt) || amt <= 0) {
      setError('கடன் தொகை நேர்மறை எண்ணாக இருக்க வேண்டும்');
      setLoading(false);
      return;
    }
    if (isNaN(emi) || emi <= 0) {
      setError('தவணைத் தொகை நேர்மறை எண்ணாக இருக்க வேண்டும்');
      setLoading(false);
      return;
    }
    if (isNaN(count) || count <= 0) {
      setError('தவணைகளின் எண்ணிக்கை 0 ஐ விட அதிகமாக இருக்க வேண்டும்');
      setLoading(false);
      return;
    }

    try {
      const payload = {
        customer_id:
          typeof customerId === 'string' && customerId.startsWith('provisional:')
            ? customerId
            : parseInt(customerId),
        loan_code: loanCode.trim() || null,
        loan_amount: amt,
        emi_amount: emi,
        loan_type: loanType,
        no_of_count: count,
        start_date: startDate
      };

      if (editingAgreement) {
        await api.updateLoan(editingAgreement.id, payload);
        setSuccess(`கடன் ஒப்பந்தம் "${editingAgreement.loan_code}" வெற்றிகரமாக புதுப்பிக்கப்பட்டது!`);
        cancelEditAgreement();
      } else {
        const result = await api.createLoan(payload);
        setSuccess(`கடன் வெற்றிகரமாக உருவாக்கப்பட்டது! கடன் குறியீடு: ${result.loan_code}.`);
        cancelEditAgreement();
      }

      // Refresh list
      setCurrentPage(1);
      fetchLoans(1);
    } catch (err) {
      setError(err.message || 'கடன் ஒப்பந்தத்தை செயல்படுத்துவதில் பிழை 발생ியது.');
    } finally {
      setLoading(false);
    }
  };

  const openDeleteConfirm = (loan) => {
    setDeletingLoan(loan);
    setShowDeleteModal(true);
  };

  const handleDeleteSubmit = async () => {
    if (!deletingLoan) return;
    setListLoading(true);
    try {
      await api.deleteLoan(deletingLoan.id);
      setSuccess(`கடன் ஒப்பந்தம் "${deletingLoan.loan_code}" வெற்றிகரமாக நீக்கப்பட்டது.`);
      setShowDeleteModal(false);
      setDeletingLoan(null);
      setCurrentPage(1);
      fetchLoans(1);
    } catch (err) {
      setError(err.message || 'கடன் ஒப்பந்தத்தை நீக்குவதில் பிழை ஏற்பட்டது.');
    } finally {
      setListLoading(false);
    }
  };

  const openDisburseModal = async (loan) => {
    setDisburseError('');
    setDisburseDate(new Date().toISOString().split('T')[0]);
    setDisburseRemarks('');
    setCustomBalance('');
    setEditingDisbursementLog(null);

    try {
      const fullLoan = await api.getLoanById(loan.id);
      setEditingDisburseLoan(fullLoan);

      const totalL = parseFloat(fullLoan.loan_amount || 0);
      const prevD = parseFloat(fullLoan.disbursed_amount || 0);
      const rem = Math.max(0, totalL - prevD);

      setDisburseAmount(rem > 0 ? rem.toString() : '');
      setNewEmiAmount((fullLoan.emi_amount || '').toString());
    } catch (e) {
      setEditingDisburseLoan(loan);
      setDisburseAmount('');
      setNewEmiAmount((loan.emi_amount || '').toString());
    }

    setShowDisburseModal(true);
  };

  const handleEditDisbursementLog = (log) => {
    setEditingDisbursementLog(log);
    setDisburseDate(log.disbursed_date ? log.disbursed_date.split(/[T ]/)[0] : new Date().toISOString().split('T')[0]);
    setDisburseAmount(log.disbursed_amount ? log.disbursed_amount.toString() : '');
    setCustomBalance(log.remaining_balance !== null && log.remaining_balance !== undefined ? log.remaining_balance.toString() : '');
    setDisburseRemarks(log.remarks || '');
    setNewEmiAmount((editingDisburseLoan?.emi_amount || '').toString());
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
      setSuccess(lang === 'ta' ? 'தொகையளிப்புப் பதிவு நீக்கப்பட்டது!' : 'Disbursement record deleted successfully!');

      if (editingDisburseLoan) {
        const fullLoan = await api.getLoanById(editingDisburseLoan.id);
        setEditingDisburseLoan(fullLoan);
      }
      fetchLoans(currentPage);
    } catch (err) {
      setError(err.message || 'நீக்குவதில் பிழை ஏற்பட்டது.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisburseSubmit = async (e) => {
    e.preventDefault();
    if (!editingDisburseLoan) return;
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
      setDisburseError('தவணைத் தொகை நேர்மறை எண்ணாக இருக்க வேண்டும்');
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
        await api.disburseLoan(editingDisburseLoan.id, payload);
      }

      setSuccess(`கடன் "${editingDisburseLoan.loan_code}" தொகையளிப்பு விவரங்கள் புதுப்பிக்கப்பட்டன.`);
      setShowDisburseModal(false);
      setEditingDisbursementLog(null);
      setEditingDisburseLoan(null);
      fetchLoans(currentPage);
    } catch (err) {
      setDisburseError(err.message || 'தொகையளிப்பு விவரங்களைப் புதுப்பிப்பதில் பிழை.');
    } finally {
      setDisburseLoading(false);
    }
  };

  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  return (
    <div className="page-fixed-shell">
      <button 
        className="btn btn-primary mobile-toggle-btn"
        onClick={() => setShowFormMobile(!showFormMobile)}
        style={{ display: 'none', marginBottom: '1rem', width: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', height: '44px' }}
      >
        <Landmark size={18} />
        {showFormMobile ? t.hideForm : t.startNewLoan}
      </button>

      <div className="split-layout-form split-layout-fixed">
        {/* Create / Edit Loan Agreement Form */}
        <div className={`card ${showFormMobile ? 'mobile-expanded-form' : 'mobile-collapsed-form'}`} style={{ height: 'fit-content' }}>
        <h3 className="card-title" style={{ fontSize: '1.05rem', justifyContent: 'space-between' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Landmark size={18} className="brand-icon" /> {editingAgreement ? `${t.edit} (${editingAgreement.loan_code})` : t.startNewLoan}
          </span>
          {editingAgreement && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={cancelEditAgreement} style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>
              {t.cancel}
            </button>
          )}
        </h3>
        
        {success && <div className="alert alert-success"><CheckCircle2 size={16} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={16} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group" style={{ position: 'relative' }}>
            <label className="form-label">{t.selectCustomer} <span style={{ color: 'var(--danger)' }}>*</span></label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type="text"
                className="form-control"
                placeholder={t.searchCustomerPlaceholder}
                value={showDropdown ? customerSearch : selectedCustomerText}
                onFocus={() => {
                  setCustomerSearch('');
                  setShowDropdown(true);
                  fetchCustomers();
                }}
                onChange={(e) => {
                  if (!showDropdown) setShowDropdown(true);
                  setCustomerSearch(e.target.value);
                }}
                onBlur={() => {
                  setTimeout(() => setShowDropdown(false), 200);
                }}
                style={{ paddingRight: '2.5rem' }}
                required={!customerId}
              />
              {customerId ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId('');
                    setSelectedCustomerText('');
                    setCustomerSearch('');
                  }}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '1.25rem',
                    color: 'var(--text-muted)',
                    lineHeight: 1
                  }}
                  title="Clear selection"
                >
                  &times;
                </button>
              ) : (
                <span
                  style={{
                    position: 'absolute',
                    right: '15px',
                    pointerEvents: 'none',
                    fontSize: '0.75rem',
                    color: 'var(--text-muted)'
                  }}
                >
                  &#9662;
                </span>
              )}
            </div>

            {showDropdown && (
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
                  maxHeight: '220px',
                  overflowY: 'auto',
                  marginTop: '4px'
                }}
              >
                {filteredCustomers.length === 0 ? (
                  <div style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    {t.noCustomersFound}
                  </div>
                ) : (
                  filteredCustomers.slice(0, 50).map(c => (
                    <div
                      key={c.id}
                      onClick={() => handleSelectCustomer(c)}
                      style={{
                        padding: '0.65rem 1rem',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--bg-tertiary)',
                        fontSize: '0.9rem',
                        transition: 'background-color 0.15s ease'
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                      }}
                      onMouseEnter={(e) => e.target.style.backgroundColor = 'var(--bg-tertiary)'}
                      onMouseLeave={(e) => e.target.style.backgroundColor = 'transparent'}
                    >
                      <strong>{c.name}</strong> <span style={{ color: 'var(--primary)', fontSize: '0.8rem' }}>({c.customer_code})</span> - {c.mobile}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label">{t.loanCode}</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. GF-LN-9912"
              value={loanCode}
              onChange={(e) => setLoanCode(e.target.value)}
            />
          </div>

          <div className="form-group row">
            <div>
              <label className="form-label">{t.principalAmount} <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                type="number"
                step="0.01"
                className="form-control"
                placeholder="e.g. 50000"
                value={loanAmount}
                onChange={(e) => setLoanAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="form-label">{t.emiAmount} <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                type="number"
                step="0.01"
                className="form-control"
                placeholder="e.g. 5000"
                value={emiAmount}
                onChange={(e) => setEmiAmount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group row">
            <div>
              <label className="form-label">{t.loanType} <span style={{ color: 'var(--danger)' }}>*</span></label>
              <select
                className="form-control"
                value={loanType}
                onChange={(e) => setLoanType(e.target.value)}
                required
              >
                <option value="weekly">{t.weekly}</option>
                <option value="monthly">{t.monthly}</option>
              </select>
            </div>
            <div>
              <label className="form-label">{t.tenureDuration} <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                type="number"
                className="form-control"
                placeholder="e.g. 10"
                value={noOfCount}
                onChange={(e) => setNoOfCount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">{t.startDate} <span style={{ color: 'var(--danger)' }}>*</span></label>
            <FormattedDateInput
              className="form-control"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.85rem' }}>
            {editingAgreement && (
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={cancelEditAgreement}>
                {t.cancel}
              </button>
            )}
            <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={loading}>
              {loading ? t.loading : (editingAgreement ? t.updateBtn : t.save)}
            </button>
          </div>
        </form>
      </div>

      {/* Loan Agreements List & Stats */}
      <div className="card table-card" style={{ margin: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <FileText size={18} className="brand-icon" /> {t.loanMasterLedger}
          </h3>
          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchLoans({ page: 1 }); }} disabled={listLoading}>
            {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : t.refresh}
          </button>
        </div>

        {/* Clickable Micro Stats Panel */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.45rem', marginBottom: '0.45rem' }}>
          <div 
            onClick={() => handleStatusFilterChange(statusFilter === 'disbursed' ? 'all' : 'disbursed')}
            style={{ 
              backgroundColor: statusFilter === 'disbursed' ? 'var(--info-light)' : 'var(--bg-tertiary)', 
              padding: '0.35rem 0.55rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'disbursed' ? '1.5px solid var(--info)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.dueAccounts}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--info)', marginTop: '0.05rem' }}>{stats.disbursedCount}</div>
          </div>

          <div 
            onClick={() => handleStatusFilterChange(statusFilter === 'disbursed' ? 'all' : 'disbursed')}
            style={{ 
              backgroundColor: statusFilter === 'disbursed' ? 'var(--primary-light)' : 'var(--bg-tertiary)', 
              padding: '0.35rem 0.55rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'disbursed' ? '1.5px solid var(--primary)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.disbursedAmount}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--primary)', marginTop: '0.05rem' }}>₹{stats.disbursedAmount.toLocaleString('en-IN')}</div>
          </div>

          <div 
            onClick={() => handleStatusFilterChange(statusFilter === 'pending' ? 'all' : 'pending')}
            style={{ 
              backgroundColor: statusFilter === 'pending' ? 'var(--warning-light)' : 'var(--bg-tertiary)', 
              padding: '0.35rem 0.55rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'pending' ? '1.5px solid var(--warning)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.totalOutstandingBalance}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--warning)', marginTop: '0.05rem' }}>{stats.pendingCount}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.45rem' }}>
          <input
            type="text"
            className="form-control"
            placeholder={lang === 'ta' ? 'வாடிக்கையாளர் பெயர் அல்லது ஒப்பந்தக் குறியீடு மூலம் தேடுக...' : 'Search by customer name or loan code...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setCurrentPage(1);
                fetchLoans({ page: 1, search: searchQuery });
              }
            }}
            style={{ fontSize: '0.85rem', height: '32px' }}
          />
          <button 
            type="button" 
            className="btn btn-primary btn-sm" 
            onClick={() => {
              setCurrentPage(1);
              fetchLoans({ page: 1, search: searchQuery });
            }}
            style={{ height: '32px', padding: '0 0.85rem' }}
          >
            {lang === 'ta' ? 'தேடு' : 'Search'}
          </button>
          <button 
            type="button" 
            className="btn btn-secondary btn-sm" 
            onClick={() => {
              setSearchQuery('');
              setCurrentPage(1);
              fetchLoans({ page: 1, search: '' });
            }}
            style={{ height: '32px', padding: '0 0.7rem' }}
          >
            {t.refresh}
          </button>
        </div>

        {/* Status & Type Filter Toolbar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.45rem' }}>
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button 
              type="button"
              className={`btn btn-sm ${statusFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleStatusFilterChange('all')}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
            >
              {t.all} ({stats.totalCount})
            </button>
            <button 
              type="button"
              className={`btn btn-sm ${statusFilter === 'disbursed' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleStatusFilterChange('disbursed')}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
            >
              {t.active} ({stats.disbursedCount})
            </button>
            <button 
              type="button"
              className={`btn btn-sm ${statusFilter === 'pending' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleStatusFilterChange('pending')}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
            >
              {t.outstandingBalance} ({stats.pendingCount})
            </button>
            <button 
              type="button"
              className={`btn btn-sm ${statusFilter === 'completed' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleStatusFilterChange('completed')}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
            >
              {t.completed} ({stats.completedCount})
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <select
              className="form-control"
              value={typeFilter}
              onChange={(e) => handleTypeFilterChange(e.target.value)}
              style={{ fontSize: '0.75rem', height: '30px', padding: '0 0.5rem' }}
            >
              <option value="all">{t.allTypes || 'All Types'}</option>
              <option value="weekly">{t.weekly || 'Weekly'}</option>
              <option value="monthly">{t.monthly || 'Monthly'}</option>
            </select>
          </div>
        </div>

        {/* Agreements Table */}
        <TableSelectionSummary
          selectedCount={loanSelection.selectedCount}
          totalAmount={loanSelection.selectedTotalAmount}
          amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த கடன் தொகை:' : 'Selected Total Loan Amount:'}
          onClear={loanSelection.clearSelection}
        />
        <div className="table-wrapper" onScroll={handleTableScroll}>
          <table className="table" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr>
                <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                  <SelectAllCheckbox
                    checked={loanSelection.allDisplayedSelected}
                    indeterminate={loanSelection.someDisplayedSelected}
                    disabled={loansList.length === 0}
                    onChange={loanSelection.toggleAll}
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
                  label={t.amount}
                  field="loan_amount"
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
                <SortableHeader
                  label={t.emiAmount}
                  field="emi_amount"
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
                <th style={{ textAlign: 'right' }}>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {loansList.length === 0 ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem' }}>
                    {t.noLoansFound}
                  </td>
                </tr>
              ) : (
                loansList.map((loan, idx) => (
                  <tr key={loan.id}>
                    <td className="no-print" style={{ textAlign: 'center' }}>
                      <RowCheckbox
                        checked={loanSelection.isSelected(loan, idx)}
                        onChange={(checked) => loanSelection.toggleRow(loan, idx, checked)}
                        ariaLabel={`Select ${loan.loan_code || loan.customer_name || `loan ${idx + 1}`}`}
                      />
                    </td>
                    <td><span className="badge badge-info">{loan.loan_code}</span></td>
                    <td>
                      <div><strong>{loan.customer_name}</strong></div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>{loan.customer_code}</div>
                      {loan.nominee_name && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          {t.nominee || 'Nominee'}: <strong>{loan.nominee_name}</strong>
                        </div>
                      )}
                    </td>
                    <td><strong>₹{parseFloat(loan.loan_amount).toLocaleString('en-IN')}</strong></td>
                    <td style={{ textTransform: 'capitalize' }}>
                      <span className={`badge badge-${loan.loan_type === 'weekly' ? 'success' : 'info'}`}>
                        {loan.loan_type === 'weekly' ? t.weekly : t.monthly}
                      </span>
                    </td>
                    <td>₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}</td>
                    <td>
                      {loan.disbursed_amount ? (
                        <div>
                          <strong style={{ color: 'var(--info)' }}>₹{parseFloat(loan.disbursed_amount).toLocaleString('en-IN')}</strong>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>{formatDate(loan.disbursed_date)}</div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{t.outstandingBalance}</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge badge-${loan.status === 'active' ? 'success' : (loan.status === 'completed' ? 'info' : 'warning')}`}>
                        {loan.status === 'active' ? t.active : (loan.status === 'completed' ? t.completed : t.closed)}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '0.3rem', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '3px 7px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '3px' }}
                          onClick={() => startEditAgreement(loan)}
                          title={t.edit}
                        >
                          <Pencil size={12} /> {t.edit}
                        </button>

                        <button
                          className="btn btn-primary btn-sm"
                          style={{ 
                            padding: '3px 7px', 
                            fontSize: '0.75rem', 
                            display: 'flex', 
                            alignItems: 'center', 
                            gap: '3px',
                            opacity: 1,
                            cursor: 'pointer'
                          }}
                          onClick={() => {
                            openDisburseModal(loan);
                          }}
                          title={loan.disbursed_amount ? t.editDisburseDetails : t.disburseChit}
                        >
                          <Edit size={12} /> {loan.disbursed_amount ? t.edit : t.disburseChit}
                        </button>

                        <button
                          className="btn btn-danger btn-sm"
                          style={{ padding: '3px 6px' }}
                          onClick={() => openDeleteConfirm(loan)}
                          title={t.delete}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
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
    </div>

      {/* Delete Loan Confirmation Modal */}
      {showDeleteModal && deletingLoan && (
        <div className="modal-overlay" style={{ zIndex: 300 }}>
          <div className="modal-content" style={{ maxWidth: '450px' }}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: 'var(--danger)' }}>{lang === 'ta' ? 'கடன் ஒப்பந்தத்தை நீக்கு' : 'Delete Loan Agreement'}</h3>
              <button className="modal-close" onClick={() => { setShowDeleteModal(false); setDeletingLoan(null); }}>×</button>
            </div>
            <div className="modal-body" style={{ padding: '1.25rem' }}>
              <p style={{ marginBottom: '1rem' }}>
                {lang === 'ta'
                  ? `கடன் ஒப்பந்தம் "${deletingLoan.loan_code}" (${deletingLoan.customer_name}) நீக்க விரும்புகிறீர்களா?`
                  : `Are you sure you want to delete loan agreement "${deletingLoan.loan_code}" (${deletingLoan.customer_name})?`}
              </p>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setShowDeleteModal(false); setDeletingLoan(null); }}>
                  {t.cancel}
                </button>
                <button 
                  type="button" 
                  className="btn btn-primary"
                  style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
                  onClick={handleDeleteSubmit}
                >
                  {t.delete}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Disburse / Edit Disbursement Modal */}
      {showDisburseModal && editingDisburseLoan && (() => {
        const totalLoanAmt = parseFloat(editingDisburseLoan.loan_amount || 0);
        const totalDisbursed = parseFloat(editingDisburseLoan.disbursed_amount || 0);
        const remainingBal = Math.max(0, totalLoanAmt - totalDisbursed);
        const inputAmt = parseFloat(disburseAmount || 0);
        const calcRemainingAfterInput = Math.max(0, remainingBal - inputAmt);
        const disbursementsLog = editingDisburseLoan.disbursements || [];

        return (
          <div className="modal-overlay" style={{ zIndex: 300 }}>
            <div className="modal-content" style={{ maxWidth: '850px', width: '90vw', maxHeight: '90vh', overflowY: 'auto' }}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {t.disburseChit} - {editingDisburseLoan.loan_code}
                </h3>
                <button className="modal-close" onClick={() => setShowDisburseModal(false)}>×</button>
              </div>
              
              {disburseError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{disburseError}</div>}

              {/* Summary Header */}
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem 1rem', borderRadius: 'var(--border-radius-sm)', marginBottom: '1rem', fontSize: '0.85rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.totalLoanAmount}</div>
                    <div style={{ fontWeight: 800, color: 'var(--primary)' }}>₹{totalLoanAmt.toLocaleString('en-IN')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.totalDisbursedSoFar}</div>
                    <div style={{ fontWeight: 800, color: 'var(--success)' }}>₹{totalDisbursed.toLocaleString('en-IN')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t.remainingUndisbursedBalance}</div>
                    <div style={{ fontWeight: 800, color: remainingBal > 0 ? 'var(--warning)' : 'var(--text-muted)' }}>₹{remainingBal.toLocaleString('en-IN')}</div>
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
                    <label className="form-label">{t.disbursedDate} <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <FormattedDateInput
                      className="form-control"
                      value={disburseDate}
                      onChange={(e) => setDisburseDate(e.target.value)}
                      min={editingDisburseLoan ? editingDisburseLoan.start_date.split(/[T ]/)[0] : undefined}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t.disbursedAmount} (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      className="form-control"
                      placeholder="e.g. 50000"
                      value={disburseAmount}
                      onChange={(e) => setDisburseAmount(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label">{t.emiAmount} (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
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

                {inputAmt > 0 && (
                  <div style={{ backgroundColor: 'var(--bg-secondary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--border-radius-sm)', fontSize: '0.8rem', marginBottom: '1rem' }}>
                    {t.remainingUndisbursedBalance} after this disbursement: <strong style={{ color: calcRemainingAfterInput === 0 ? 'var(--success)' : 'var(--warning)' }}>₹{calcRemainingAfterInput.toLocaleString('en-IN')}</strong>
                    {calcRemainingAfterInput === 0 && <span className="badge badge-success" style={{ marginLeft: '0.5rem' }}>{t.fullyDisbursed}</span>}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowDisburseModal(false)}>
                    {t.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={disburseLoading}>
                    {disburseLoading ? t.loading : t.confirmDisbursementBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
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
