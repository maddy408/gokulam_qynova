import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Landmark, CheckCircle2, AlertCircle, RefreshCw, FileText, Trash2, Edit, Pencil, Filter } from 'lucide-react';
import { formatDate } from '../utils/dateFormatter';
import FormattedDateInput from '../components/FormattedDateInput';

export default function LoanPage() {
  const { t } = useLanguage();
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
  const [stats, setStats] = useState({ disbursedCount: 0, disbursedAmount: 0, pendingCount: 0 });
  const pageSize = 10;

  // Deletion modal state
  const [deletingLoan, setDeletingLoan] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showFormMobile, setShowFormMobile] = useState(false);

  // Disburse edit modal state
  const [editingDisburseLoan, setEditingDisburseLoan] = useState(null);
  const [showDisburseModal, setShowDisburseModal] = useState(false);
  const [disburseAmount, setDisburseAmount] = useState('');
  const [disburseDate, setDisburseDate] = useState(new Date().toISOString().split('T')[0]);
  const [newEmiAmount, setNewEmiAmount] = useState('');
  const [documentCharges, setDocumentCharges] = useState('');
  const [disburseLoading, setDisburseLoading] = useState(false);
  const [disburseError, setDisburseError] = useState('');

  // Fetch customers on mount
  useEffect(() => {
    const fetchCustomersList = async () => {
      try {
        const data = await api.getCustomers();
        setCustomers(data);
      } catch (err) {
        console.error('Error fetching customers:', err);
      }
    };
    fetchCustomersList();
  }, []);

  // Fetch loans list and stats
  const fetchLoans = async (page = 1) => {
    setListLoading(true);
    try {
      const res = await api.getLoans({ page, limit: pageSize });
      setLoansList(res.loans || []);
      setTotalItems(res.total || 0);
      if (res.stats) {
        setStats(res.stats);
      }
    } catch (err) {
      console.error('Error fetching loans:', err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    fetchLoans(currentPage);
  }, [currentPage]);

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
  const filteredCustomers = customers.filter(c => {
    const q = customerSearch.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.customer_code.toLowerCase().includes(q) ||
      c.mobile.toLowerCase().includes(q)
    );
  });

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
        customer_id: parseInt(customerId),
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

  const openDisburseModal = (loan) => {
    setEditingDisburseLoan(loan);
    setDisburseError('');
    if (loan.disbursed_amount) {
      setDisburseAmount(loan.disbursed_amount.toString());
      setDisburseDate(loan.disbursed_date ? loan.disbursed_date.split(/[T ]/)[0] : new Date().toISOString().split('T')[0]);
      setDocumentCharges((loan.document_charges || 0).toString());
    } else {
      setDisburseAmount('');
      setDisburseDate(new Date().toISOString().split('T')[0]);
      setDocumentCharges('');
    }
    setNewEmiAmount((loan.emi_amount || '').toString());
    setShowDisburseModal(true);
  };

  const handleDisburseSubmit = async (e) => {
    e.preventDefault();
    if (!editingDisburseLoan) return;
    setDisburseError('');
    setDisburseLoading(true);

    const amt = parseFloat(disburseAmount);
    const newEmi = parseFloat(newEmiAmount);

    if (isNaN(amt) || amt < 0) {
      setDisburseError('வழங்கப்பட்ட தொகை செல்லுபடியாகும் எண்ணாக இருக்க வேண்டும்');
      setDisburseLoading(false);
      return;
    }

    if (isNaN(newEmi) || newEmi <= 0) {
      setDisburseError('தவணைத் தொகை நேர்மறை எண்ணாக இருக்க வேண்டும்');
      setDisburseLoading(false);
      return;
    }

    try {
      await api.disburseLoan(editingDisburseLoan.id, {
        disbursed_amount: amt,
        disbursed_date: disburseDate,
        new_emi_amount: newEmi,
        document_charges: parseFloat(documentCharges) || 0
      });
      setSuccess(`கடன் "${editingDisburseLoan.loan_code}" தொகையளிப்பு விவரங்கள் புதுப்பிக்கப்பட்டன.`);
      setShowDisburseModal(false);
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
    <div>
      <button 
        className="btn btn-primary mobile-toggle-btn"
        onClick={() => setShowFormMobile(!showFormMobile)}
        style={{ display: 'none', marginBottom: '1rem', width: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', height: '44px' }}
      >
        <Landmark size={18} />
        {showFormMobile ? t.hideForm : t.startNewLoan}
      </button>

      <div className="split-layout-form">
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
                    {t.noLoansFound}
                  </div>
                ) : (
                  filteredCustomers.map(c => (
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
      <div className="card" style={{ margin: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <FileText size={18} className="brand-icon" /> {t.loanMasterLedger}
          </h3>
          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchLoans(1); }} disabled={listLoading}>
            {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : t.refresh}
          </button>
        </div>

        {/* Clickable Micro Stats Panel */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <div 
            onClick={() => setStatusFilter(statusFilter === 'disbursed' ? 'all' : 'disbursed')}
            style={{ 
              backgroundColor: statusFilter === 'disbursed' ? 'var(--info-light)' : 'var(--bg-tertiary)', 
              padding: '0.5rem 0.65rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'disbursed' ? '1.5px solid var(--info)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.dueAccounts}</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--info)', marginTop: '0.15rem' }}>{stats.disbursedCount}</div>
          </div>

          <div 
            onClick={() => setStatusFilter(statusFilter === 'disbursed' ? 'all' : 'disbursed')}
            style={{ 
              backgroundColor: statusFilter === 'disbursed' ? 'var(--primary-light)' : 'var(--bg-tertiary)', 
              padding: '0.5rem 0.65rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'disbursed' ? '1.5px solid var(--primary)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.disbursedAmount}</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--primary)', marginTop: '0.15rem' }}>₹{stats.disbursedAmount.toLocaleString('en-IN')}</div>
          </div>

          <div 
            onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
            style={{ 
              backgroundColor: statusFilter === 'pending' ? 'var(--warning-light)' : 'var(--bg-tertiary)', 
              padding: '0.5rem 0.65rem', 
              borderRadius: 'var(--border-radius-sm)', 
              border: statusFilter === 'pending' ? '1.5px solid var(--warning)' : '1px solid var(--border-color)', 
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>{t.totalOutstandingBalance}</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--warning)', marginTop: '0.15rem' }}>{stats.pendingCount}</div>
          </div>
        </div>

        {/* Status Filter Tab Buttons */}
        <div style={{ display: 'flex', gap: '0.35rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
          <button 
            type="button"
            className={`btn btn-sm ${statusFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusFilter('all')}
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
          >
            {t.all} ({loansList.length})
          </button>
          <button 
            type="button"
            className={`btn btn-sm ${statusFilter === 'disbursed' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusFilter('disbursed')}
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
          >
            {t.active} ({stats.disbursedCount})
          </button>
          <button 
            type="button"
            className={`btn btn-sm ${statusFilter === 'pending' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusFilter('pending')}
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
          >
            {t.outstandingBalance} ({stats.pendingCount})
          </button>
          <button 
            type="button"
            className={`btn btn-sm ${statusFilter === 'completed' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusFilter('completed')}
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
          >
            {t.completed} ({loansList.filter(l => l.status === 'completed').length})
          </button>
        </div>

        {/* Agreements Table */}
        <div className="table-wrapper" style={{ flex: 1, maxHeight: '550px', maxWidth: '100%', overflowX: 'auto' }}>
          <table className="table" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr>
                <th>{t.code}</th>
                <th>{t.fullName}</th>
                <th>{t.amount}</th>
                <th>{t.loanType}</th>
                <th>{t.emiAmount}</th>
                <th>{t.disbursedDetails}</th>
                <th>{t.status}</th>
                <th style={{ textAlign: 'right' }}>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {loansList
                .filter(loan => {
                  if (statusFilter === 'disbursed') return loan.disbursed_amount && loan.disbursed_amount > 0;
                  if (statusFilter === 'pending') return !loan.disbursed_amount || loan.disbursed_amount === 0;
                  if (statusFilter === 'completed') return loan.status === 'completed';
                  return true;
                })
                .length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem' }}>
                    {t.noLoansFound}
                  </td>
                </tr>
              ) : (
                loansList
                  .filter(loan => {
                    if (statusFilter === 'disbursed') return loan.disbursed_amount && loan.disbursed_amount > 0;
                    if (statusFilter === 'pending') return !loan.disbursed_amount || loan.disbursed_amount === 0;
                    if (statusFilter === 'completed') return loan.status === 'completed';
                    return true;
                  })
                  .map(loan => {
                    const paidCount = (loan.schedules || []).filter(s => s.status === 'paid' || parseFloat(s.amount_paid || 0) > 0).length;
                    const isEditableBeforeFirstEMI = paidCount === 0;

                    return (
                      <tr key={loan.id}>
                        <td><span className="badge badge-info">{loan.loan_code}</span></td>
                        <td>
                          <div><strong>{loan.customer_name}</strong></div>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>{loan.customer_code}</div>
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
                              {parseFloat(loan.document_charges) > 0 && (
                                <div style={{ fontSize: '0.725rem', color: 'var(--danger)', fontWeight: 600 }}>
                                  {t.documentCharges}: ₹{parseFloat(loan.document_charges).toLocaleString('en-IN')}
                                </div>
                              )}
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
                            {isEditableBeforeFirstEMI && (
                              <button
                                className="btn btn-secondary btn-sm"
                                style={{ padding: '3px 7px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '3px' }}
                                onClick={() => startEditAgreement(loan)}
                                title={t.edit}
                              >
                                <Pencil size={12} /> {t.edit}
                              </button>
                            )}

                            <button
                              className="btn btn-primary btn-sm"
                              style={{ 
                                padding: '3px 7px', 
                                fontSize: '0.75rem', 
                                display: 'flex', 
                                alignItems: 'center', 
                                gap: '3px',
                                opacity: (loan.disbursed_amount && !isEditableBeforeFirstEMI) ? 0.5 : 1,
                                cursor: (loan.disbursed_amount && !isEditableBeforeFirstEMI) ? 'not-allowed' : 'pointer'
                              }}
                              onClick={() => {
                                if (loan.disbursed_amount && !isEditableBeforeFirstEMI) return;
                                openDisburseModal(loan);
                              }}
                              title={loan.disbursed_amount ? (isEditableBeforeFirstEMI ? t.editDisburseDetails : 'தவணைகள் துவங்கப்பட்டதால் தொகையளிப்பு விவரங்களைத் திருத்த முடியாது') : t.disburseChit}
                              disabled={loan.disbursed_amount && !isEditableBeforeFirstEMI}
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
                    );
                  })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {totalItems > pageSize && (
          <div className="pagination-container no-print" style={{ marginTop: '1rem' }}>
            <div className="pagination-info">
              {t.showing} {startIndex + 1} - {endIndex} ({totalItems} {t.entries})
            </div>
            <div className="pagination-buttons">
              <button
                className="pagination-btn"
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                {t.prev}
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                <button
                  key={page}
                  className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                  onClick={() => setCurrentPage(page)}
                >
                  {page}
                </button>
              ))}
              <button
                className="pagination-btn"
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages}
              >
                {t.next}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Delete Loan Confirmation Modal */}
      {showDeleteModal && deletingLoan && (
        <div className="modal-overlay" style={{ zIndex: 300 }}>
          <div className="modal-content" style={{ maxWidth: '450px' }}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: 'var(--danger)' }}>{t.deleteCustomerNotice}</h3>
              <button className="modal-close" onClick={() => setShowDeleteModal(false)}>×</button>
            </div>
            <div className="modal-body" style={{ padding: '1.25rem' }}>
              <p>
                {deletingLoan.loan_code} ({deletingLoan.customer_name})
              </p>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowDeleteModal(false)}>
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
      {showDisburseModal && editingDisburseLoan && (
        <div className="modal-overlay" style={{ zIndex: 300 }}>
          <div className="modal-content" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3 className="modal-title">
                {editingDisburseLoan.disbursed_amount ? t.editDisburseDetails : t.disburseChit}
              </h3>
              <button className="modal-close" onClick={() => setShowDisburseModal(false)}>×</button>
            </div>
            
            {disburseError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{disburseError}</div>}

            <form onSubmit={handleDisburseSubmit} style={{ padding: '1rem 0 0 0' }}>
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem 1rem', borderRadius: 'var(--border-radius-sm)', marginBottom: '1rem', fontSize: '0.85rem' }}>
                <div><strong>{t.loanCode}:</strong> {editingDisburseLoan.loan_code}</div>
                <div><strong>{t.selectCustomer}:</strong> {editingDisburseLoan.customer_name} ({editingDisburseLoan.customer_code})</div>
                <div><strong>{t.totalLoanAmount}:</strong> ₹{parseFloat(editingDisburseLoan.loan_amount).toLocaleString('en-IN')}</div>
              </div>

              <div className="form-group">
                <label className="form-label">{t.disbursedDate} <span style={{ color: 'var(--danger)' }}>*</span></label>
                <FormattedDateInput
                  className="form-control"
                  value={disburseDate}
                  onChange={(e) => setDisburseDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t.disbursedAmount} (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="form-control"
                  placeholder="e.g. 50000"
                  value={disburseAmount}
                  onChange={(e) => setDisburseAmount(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t.documentCharges}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="form-control"
                  placeholder="e.g. 1000"
                  value={documentCharges}
                  onChange={(e) => setDocumentCharges(e.target.value)}
                />
              </div>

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
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowDisburseModal(false)}>
                  {t.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={disburseLoading}>
                  {disburseLoading ? t.loading : (editingDisburseLoan.disbursed_amount ? t.updateBtn : t.save)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  </div>
  );
}
