import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Search, IndianRupee, Calendar, User, FileText, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';

export default function CollectionPage({ customerType = 'default' }) {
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
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [amountCash, setAmountCash] = useState('0');
  const [amountUpi, setAmountUpi] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [collectLoading, setCollectLoading] = useState(false);
  const [collectError, setCollectError] = useState('');

  // Disbursement modal state
  const [showDisburseModal, setShowDisburseModal] = useState(false);
  const [disburseAmount, setDisburseAmount] = useState('');
  const [disburseDate, setDisburseDate] = useState(new Date().toISOString().split('T')[0]);
  const [newEmiAmount, setNewEmiAmount] = useState('');
  const [disburseLoading, setDisburseLoading] = useState(false);
  const [disburseError, setDisburseError] = useState('');
  const [paidDuesCount, setPaidDuesCount] = useState(0);
  const [totalPaidAmount, setTotalPaidAmount] = useState(0);
  const [suggestedDisburseAmount, setSuggestedDisburseAmount] = useState(0);
  const [matchingRuleInfo, setMatchingRuleInfo] = useState('');

  // Recent loans list states
  const [loansList, setLoansList] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 10;

  const fetchRecentLoans = async (page = 1) => {
    setListLoading(true);
    try {
      const res = await api.getLoans({ page, limit: pageSize, customer_type: customerType });
      setLoansList(res.loans || []);
      setTotalItems(res.total || 0);
    } catch (err) {
      console.error('Error fetching recent loans:', err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    setSelectedLoan(null);
    setLoans([]);
    setSearchQuery('');
    setCurrentPage(1);
    fetchRecentLoans(1);
  }, [customerType]);

  useEffect(() => {
    if (currentPage > 1) {
      fetchRecentLoans(currentPage);
    }
  }, [currentPage]);

  // Search loans handler
  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setLoading(true);
    setError('');
    setSuccessMsg('');
    setSelectedLoan(null);
    setLoans([]);

    try {
      const data = await api.searchLoans(searchQuery, customerType);
      setLoans(data);
      if (data.length === 1) {
        setSelectedLoan(data[0]);
      } else if (data.length === 0) {
        setError('No active loans found matching query.');
      }
    } catch (err) {
      setError(err.message || 'Error searching loans.');
    } finally {
      setLoading(false);
    }
  };

  const handlePrintStatement = () => {
    window.print();
  };

  const handleExportStatementCSV = () => {
    if (!selectedLoan || !selectedLoan.schedules) return;

    const headers = ['Inst. No', 'Due Date', 'EMI Due (₹)', 'EMI Paid (₹)', 'Paid Date', 'Status'];
    const rows = selectedLoan.schedules.map(inst => [
      `#${inst.installment_number}`,
      inst.due_date.split(/[T ]/)[0],
      inst.amount_due,
      inst.amount_paid,
      inst.paid_date ? inst.paid_date.split(/[T ]/)[0] : '-',
      inst.status
    ]);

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
      ['GOKUL FINANCE - REPAYMENT STATEMENT'],
      ['Generated Date', new Date().toLocaleDateString('en-IN')],
      [],
      ['Customer Name', selectedLoan.customer_name],
      ['Customer Code', selectedLoan.customer_code],
      ['Mobile Number', selectedLoan.mobile],
      ['Loan Code', selectedLoan.loan_code],
      ['Loan Type', selectedLoan.loan_type],
      ['Total Loan Amount', `₹${selectedLoan.loan_amount}`],
      ['EMI Amount', `₹${selectedLoan.emi_amount}`],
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
      const fullLoan = await api.getLoanById(loan.id);
      setSelectedLoan(fullLoan);
    } catch (err) {
      setError(err.message || 'Error fetching loan details');
    } finally {
      setLoading(false);
    }
  };

  // Open collection modal
  const openCollectionModal = (inst) => {
    const remainingDue = parseFloat(inst.amount_due) - parseFloat(inst.amount_paid);
    setActiveInstallment(inst);
    setAmountReceived(remainingDue.toString());
    setAmountCash(remainingDue.toString());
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
    const amt = parseFloat(amountReceived) || 0;
    if (mode === 'Cash') {
      setAmountCash(amt.toString());
      setAmountUpi('0');
    } else if (mode === 'UPI') {
      setAmountCash('0');
      setAmountUpi(amt.toString());
    } else {
      // Split default: half/half or custom
      setAmountCash((amt / 2).toString());
      setAmountUpi((amt / 2).toString());
    }
  };

  // Submit collection
  const handleCollectSubmit = async (e) => {
    e.preventDefault();
    setCollectError('');
    setCollectLoading(true);

    const received = parseFloat(amountReceived) || 0;
    const cash = parseFloat(amountCash) || 0;
    const upi = parseFloat(amountUpi) || 0;

    if (received <= 0) {
      setCollectError('Amount received must be greater than 0');
      setCollectLoading(false);
      return;
    }

    if (paymentMode === 'Split' && Math.abs(received - (cash + upi)) > 0.01) {
      setCollectError('Split amounts (Cash + UPI) must equal Total Amount Received');
      setCollectLoading(false);
      return;
    }

    try {
      const payload = {
        loan_id: selectedLoan.id,
        emi_schedule_id: activeInstallment.id,
        amount_received: received,
        amount_cash: paymentMode === 'Cash' ? received : (paymentMode === 'UPI' ? 0 : cash),
        amount_upi: paymentMode === 'UPI' ? received : (paymentMode === 'Cash' ? 0 : upi),
        payment_mode: paymentMode,
        payment_date: paymentDate,
        remarks
      };

      await api.collectPayment(payload);
      
      // Update schedule locally
      const updatedSchedules = selectedLoan.schedules.map(inst => {
        if (inst.id === activeInstallment.id) {
          const newPaid = parseFloat(inst.amount_paid) + received;
          return {
            ...inst,
            amount_paid: newPaid,
            status: newPaid >= parseFloat(inst.amount_due) - 0.01 ? 'paid' : 'partially_paid',
            paid_date: paymentDate
          };
        }
        return inst;
      });

      setSelectedLoan({ ...selectedLoan, schedules: updatedSchedules });
      setShowModal(false);
      setSuccessMsg(`EMI Collection of ₹${received} recorded successfully!`);
    } catch (err) {
      setCollectError(err.message || 'Error saving transaction.');
    } finally {
      setCollectLoading(false);
    }
  };

  const openDisburseModal = () => {
    if (!selectedLoan || !selectedLoan.schedules) return;

    setDisburseError('');
    if (selectedLoan.disbursed_amount) {
      setDisburseAmount(selectedLoan.disbursed_amount.toString());
      setDisburseDate(selectedLoan.disbursed_date ? selectedLoan.disbursed_date.split(/[T ]/)[0] : new Date().toISOString().split('T')[0]);
    } else {
      setDisburseAmount('');
      setDisburseDate(new Date().toISOString().split('T')[0]);
    }

    // Calculate paid dues count and total paid amount
    const paidSchedules = selectedLoan.schedules.filter(s => s.status === 'paid');
    const duesCount = paidSchedules.length;
    const paidSum = selectedLoan.schedules.reduce((sum, s) => sum + parseFloat(s.amount_paid || 0), 0);

    setPaidDuesCount(duesCount);
    setTotalPaidAmount(paidSum);

    setNewEmiAmount(selectedLoan.emi_amount.toString());
    setShowDisburseModal(true);
  };

  const handleDisburseSubmit = async (e) => {
    e.preventDefault();
    setDisburseError('');
    setDisburseLoading(true);

    const amt = parseFloat(disburseAmount);
    const newEmi = parseFloat(newEmiAmount);

    if (isNaN(amt) || amt < 0) {
      setDisburseError('Disbursement amount must be a positive number');
      setDisburseLoading(false);
      return;
    }

    if (isNaN(newEmi) || newEmi <= 0) {
      setDisburseError('New EMI/EWI amount must be a positive number');
      setDisburseLoading(false);
      return;
    }

    try {
      await api.disburseLoan(selectedLoan.id, {
        disbursed_amount: amt,
        disbursed_date: disburseDate,
        new_emi_amount: newEmi
      });

      // Update selected loan local state
      const updatedSchedules = selectedLoan.schedules.map(s => {
        if (s.status !== 'paid') {
          const paid = parseFloat(s.amount_paid || 0);
          const newDue = newEmi;
          let status = 'pending';
          if (paid >= newDue - 0.01) {
            status = 'paid';
          } else if (paid > 0) {
            status = 'partially_paid';
          }
          return {
            ...s,
            amount_due: newDue,
            status
          };
        }
        return s;
      });

      const currentUser = api.getCurrentUser();
      const staffName = currentUser ? currentUser.name : 'Staff';

      setSelectedLoan({
        ...selectedLoan,
        disbursed_amount: amt,
        disbursed_date: disburseDate,
        emi_amount: newEmi,
        disburser_name: staffName,
        schedules: updatedSchedules
      });

      setShowDisburseModal(false);
      setSuccessMsg(`Chit disbursed successfully! Disbursed Amount: ₹${amt}. Subsequent installment updated to ₹${newEmi}.`);
    } catch (err) {
      setDisburseError(err.message || 'Error processing disbursal.');
    } finally {
      setDisburseLoading(false);
    }
  };

  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  return (
    <div>
      {selectedLoan && (
        <div className="print-banner">
          <div className="print-title">Gokul Finance</div>
          <p style={{ margin: '0.25rem 0 0 0', fontWeight: 600 }}>Loan Repayment Statement & Schedule</p>
          <div className="print-date" style={{ marginTop: '0.4rem' }}>
            Generated On: {new Date().toLocaleString('en-IN')}
          </div>
        </div>
      )}

      <div className="page-header no-print">
        <h1 className="page-title">{customerType === 'special' ? 'Special Customer Collection' : 'Quick EMI Collection'}</h1>
        {selectedLoan && (
          <button 
            className="btn btn-secondary btn-sm" 
            onClick={() => { 
              setSelectedLoan(null); 
              setLoans([]); 
              setSearchQuery('');
              fetchRecentLoans(currentPage);
            }}
          >
            &larr; Back to List
          </button>
        )}
      </div>

      {successMsg && <div className="alert alert-success no-print"><CheckCircle2 size={18} /> {successMsg}</div>}
      {error && <div className="alert alert-danger no-print"><AlertCircle size={18} /> {error}</div>}

      {!selectedLoan ? (
        <>
          {/* Search Bar */}
          <form onSubmit={handleSearch} className="search-container card no-print">
            <div className="search-input-wrapper">
              <Search className="search-icon" size={20} />
              <input
                type="text"
                className="form-control"
                placeholder={`Search by Loan Code, Customer Code, Name, or Mobile (${customerType === 'special' ? 'Special Customers' : 'Default Customers'})...`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary search-btn" disabled={loading}>
              {loading ? 'Searching...' : 'Search'}
            </button>
          </form>

          {/* Multiple Loans Picker */}
          {loans.length > 1 && (
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <h3 className="card-title">Search Results (Multiple Matches):</h3>
              <div className="table-wrapper">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Customer Name</th>
                      <th>Customer Code</th>
                      <th>Loan Code</th>
                      <th>Loan Amount</th>
                      <th>EMI</th>
                      <th>Type</th>
                      <th>Start Date</th>
                      <th>Action</th>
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
                        <td><span className="badge badge-success">{loan.loan_type}</span></td>
                        <td>{loan.start_date ? loan.start_date.split(/[T ]/)[0] : '-'}</td>
                        <td>
                          <button className="btn btn-primary btn-sm" onClick={() => selectLoan(loan)}>
                            Select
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
          <div className="card">
            <h3 className="card-title">
              <FileText size={20} className="brand-icon" /> 
              {customerType === 'special' ? 'Special Customer Loan Agreements' : 'Default Customer Loan Agreements'}
            </h3>
            
            <div className="table-wrapper" style={{ maxHeight: '550px', maxWidth: '100%', overflowX: 'auto' }}>
              <table className="table" style={{ fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Customer Name</th>
                    <th>Customer Code</th>
                    <th>Loan Amount</th>
                    <th>EMI</th>
                    <th>Type</th>
                    <th>Disbursement</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {listLoading ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite' }} /> Loading agreements...
                      </td>
                    </tr>
                  ) : loansList.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                        No loan agreements found.
                      </td>
                    </tr>
                  ) : (
                    loansList.map(loan => (
                      <tr key={loan.id}>
                        <td><span className="badge badge-info">{loan.loan_code}</span></td>
                        <td><strong>{loan.customer_name}</strong></td>
                        <td>{loan.customer_code}</td>
                        <td><strong>₹{parseFloat(loan.loan_amount).toLocaleString('en-IN')}</strong></td>
                        <td>₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}</td>
                        <td style={{ textTransform: 'capitalize' }}>
                          <span className={`badge badge-${loan.loan_type === 'weekly' ? 'success' : 'info'}`}>
                            {loan.loan_type}
                          </span>
                        </td>
                        <td>
                          {loan.disbursed_amount ? (
                            <span style={{ color: 'var(--info)', fontWeight: 600 }}>₹{parseFloat(loan.disbursed_amount).toLocaleString('en-IN')}</span>
                          ) : (
                            <span style={{ color: 'var(--warning)', fontWeight: 500 }}>Pending</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge-${loan.status === 'active' ? 'success' : (loan.status === 'completed' ? 'info' : 'warning')}`}>
                            {loan.status}
                          </span>
                        </td>
                        <td>
                          <button className="btn btn-primary btn-sm" onClick={() => selectLoan(loan)}>
                            Select
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {totalItems > pageSize && (
              <div className="pagination-container no-print" style={{ marginTop: '1rem' }}>
                <div className="pagination-info">
                  Showing {startIndex + 1} to {endIndex} of {totalItems} entries
                </div>
                <div className="pagination-buttons">
                  <button
                    className="pagination-btn"
                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                  >
                    Prev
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
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Selected Loan Details & Schedules */
        <div className="results-grid">
          {/* Left panel: Info */}
          <div className="customer-card-info">
            <h3 style={{ marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', fontWeight: 700 }}>
              Loan Summary
            </h3>
            <div className="customer-detail-row">
              <div className="detail-label">CUSTOMER NAME</div>
              <div className="detail-value" style={{ color: 'var(--primary)', fontSize: '1.05rem' }}>{selectedLoan.customer_name}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">CUSTOMER CODE</div>
              <div className="detail-value">{selectedLoan.customer_code}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">MOBILE NUMBER</div>
              <div className="detail-value">{selectedLoan.mobile}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">LOAN CODE</div>
              <div className="detail-value"><span className="badge badge-info" style={{ fontSize: '0.85rem' }}>{selectedLoan.loan_code}</span></div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">LOAN TYPE</div>
              <div className="detail-value" style={{ textTransform: 'capitalize' }}>{selectedLoan.loan_type} Chit</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">TOTAL LOAN AMOUNT</div>
              <div className="detail-value" style={{ fontWeight: 700 }}>₹{parseFloat(selectedLoan.loan_amount).toLocaleString('en-IN')}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">EMI AMOUNT</div>
              <div className="detail-value" style={{ fontWeight: 700 }}>₹{parseFloat(selectedLoan.emi_amount).toLocaleString('en-IN')}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">INSTALLMENTS COUNT</div>
              <div className="detail-value">{selectedLoan.no_of_count}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">START DATE</div>
              <div className="detail-value">{selectedLoan.start_date ? selectedLoan.start_date.split(/[T ]/)[0] : '-'}</div>
            </div>
            <div className="customer-detail-row">
              <div className="detail-label">LOAN STATUS</div>
              <div className="detail-value">
                <span className={`badge badge-${selectedLoan.status === 'active' ? 'success' : 'info'}`} style={{ textTransform: 'capitalize' }}>
                  {selectedLoan.status}
                </span>
              </div>
            </div>
            
            <div className="customer-detail-row" style={{ borderTop: '1px solid var(--border-color)', marginTop: '0.75rem', paddingTop: '0.75rem' }}>
              <div className="detail-label">DISBURSEMENT STATUS</div>
              <div className="detail-value">
                {selectedLoan.disbursed_amount ? (
                  <span className="badge badge-success">Disbursed</span>
                ) : (
                  <span className="badge badge-warning">Undisbursed</span>
                )}
              </div>
            </div>

            {selectedLoan.disbursed_amount && (
              <>
                <div className="customer-detail-row">
                  <div className="detail-label">DISBURSED AMOUNT</div>
                  <div className="detail-value" style={{ fontWeight: 700, color: 'var(--success)' }}>
                    ₹{parseFloat(selectedLoan.disbursed_amount).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="customer-detail-row">
                  <div className="detail-label">DISBURSED DATE</div>
                  <div className="detail-value">{selectedLoan.disbursed_date ? selectedLoan.disbursed_date.split(/[T ]/)[0] : '-'}</div>
                </div>
                {selectedLoan.disburser_name && (
                  <div className="customer-detail-row">
                    <div className="detail-label">DISBURSED BY</div>
                    <div className="detail-value">{selectedLoan.disburser_name}</div>
                  </div>
                )}
              </>
            )}

            {selectedLoan.status === 'active' && (
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  width: '100%',
                  marginTop: '1.25rem',
                  background: selectedLoan.disbursed_amount 
                    ? 'var(--bg-tertiary)' 
                    : 'linear-gradient(135deg, var(--primary), #0066cc)',
                  color: selectedLoan.disbursed_amount ? 'var(--text-primary)' : '#ffffff',
                  border: selectedLoan.disbursed_amount ? '1px solid var(--border-color)' : 'none',
                  height: '40px',
                  fontWeight: 600,
                  boxShadow: selectedLoan.disbursed_amount ? 'none' : '0 4px 6px -1px rgba(37, 99, 235, 0.2)'
                }}
                onClick={openDisburseModal}
              >
                {selectedLoan.disbursed_amount ? 'Edit Disbursement Details' : 'Disburse Chit'}
              </button>
            )}
          </div>

          {/* Right panel: Installment Schedule */}
          <div className="card" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>Repayment Installment Schedule</h3>
              <div className="no-print" style={{ display: 'flex', gap: '0.5rem' }}>
                <button className="btn btn-secondary btn-sm" onClick={handlePrintStatement}>
                  Print Statement
                </button>
                <button className="btn btn-secondary btn-sm" onClick={handleExportStatementCSV}>
                  Export CSV
                </button>
              </div>
            </div>
            <div className="table-wrapper" style={{ maxWidth: '100%', overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Inst. No.</th>
                    <th>Due Date</th>
                    <th>EMI Due</th>
                    <th>EMI Paid</th>
                    <th>Paid Date</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedLoan.schedules && selectedLoan.schedules.map(inst => (
                    <tr key={inst.id}>
                      <td><strong>#{inst.installment_number}</strong></td>
                      <td>{inst.due_date.split(/[T ]/)[0]}</td>
                      <td>₹{inst.amount_due}</td>
                      <td>₹{inst.amount_paid}</td>
                      <td>{inst.paid_date ? inst.paid_date.split(/[T ]/)[0] : '-'}</td>
                      <td>
                        <span className={`badge badge-${
                          inst.status === 'paid' ? 'success' : (inst.status === 'partially_paid' ? 'info' : 'warning')
                        }`}>
                          {inst.status === 'partially_paid' ? 'Part Paid' : inst.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {inst.status !== 'paid' && selectedLoan.status === 'active' ? (
                          <button className="btn btn-primary btn-sm" onClick={() => openCollectionModal(inst)}>
                            Collect
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Closed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Collection Modal Dialog */}
      {showModal && activeInstallment && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Record EMI Payment</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>×</button>
            </div>
            
            {collectError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{collectError}</div>}

            <form onSubmit={handleCollectSubmit}>
              <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label className="form-label">Installment No</label>
                  <input type="text" className="form-control" value={`#${activeInstallment.installment_number}`} disabled />
                </div>
                <div>
                  <label className="form-label">Amount Due</label>
                  <input type="text" className="form-control" value={`₹${activeInstallment.amount_due}`} disabled />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Payment Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Total Amount Collected (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  className="form-control"
                  value={amountReceived}
                  onChange={(e) => {
                    setAmountReceived(e.target.value);
                    // auto sync default splits
                    const amt = parseFloat(e.target.value) || 0;
                    if (paymentMode === 'Cash') {
                      setAmountCash(amt.toString());
                      setAmountUpi('0');
                    } else if (paymentMode === 'UPI') {
                      setAmountCash('0');
                      setAmountUpi(amt.toString());
                    }
                  }}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Payment Mode</label>
                <select
                  className="form-control"
                  value={paymentMode}
                  onChange={(e) => handlePaymentModeChange(e.target.value)}
                  required
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Split">Split (Cash + UPI)</option>
                </select>
              </div>

              {paymentMode === 'Split' && (
                <div className="split-form">
                  <div className="form-group row" style={{ marginBottom: 0 }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Cash Split (₹)</label>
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
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>UPI Split (₹)</label>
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
                <label className="form-label">Remarks</label>
                <textarea
                  className="form-control"
                  placeholder="Optional notes"
                  rows="2"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={collectLoading}>
                  {collectLoading ? 'Saving...' : 'Confirm Collection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Disbursement Modal Dialog */}
      {showDisburseModal && selectedLoan && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Disburse Chit Fund</h3>
              <button className="modal-close" onClick={() => setShowDisburseModal(false)}>×</button>
            </div>
            
            {disburseError && <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>{disburseError}</div>}

            <form onSubmit={handleDisburseSubmit}>
              {/* Info panel */}
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.85rem', borderRadius: 'var(--border-radius-sm)', marginBottom: '1.25rem', fontSize: '0.9rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Dues Paid So Far:</span>
                  <strong style={{ color: 'var(--primary)' }}>{paidDuesCount} {selectedLoan.loan_type === 'weekly' ? 'weeks' : 'months'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Total Amount Paid:</span>
                  <strong>₹{totalPaidAmount.toLocaleString('en-IN')}</strong>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Disbursement Date <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  type="date"
                  className="form-control"
                  value={disburseDate}
                  onChange={(e) => setDisburseDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Actual Disbursement Amount (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="form-control"
                  placeholder="e.g. 5000"
                  value={disburseAmount}
                  onChange={(e) => setDisburseAmount(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">New Installment (EMI/EWI) Amount (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  className="form-control"
                  value={newEmiAmount}
                  onChange={(e) => setNewEmiAmount(e.target.value)}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
                  This amount will be applied to all future unpaid installments of this chit.
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.75rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowDisburseModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ background: 'linear-gradient(135deg, var(--primary), #0066cc)', border: 'none' }} disabled={disburseLoading}>
                  {disburseLoading ? 'Disbursing...' : 'Confirm Disbursal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
