import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { Search, PlusCircle, Trash2, IndianRupee, Calendar, AlertCircle, CheckCircle2, RefreshCw, User, HelpCircle } from 'lucide-react';

export default function SpecialCollectionPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef(null);

  // Added loans for bulk collections
  const [addedLoans, setAddedLoans] = useState([]);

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

  // Close search dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Search loans logic
  const handleSearchChange = async (e) => {
    const val = e.target.value;
    setSearchQuery(val);
    setSearchError('');

    if (!val.trim()) {
      setSearchResults([]);
      setShowDropdown(false);
      return;
    }

    setSearchLoading(true);
    try {
      // Search all loans (without customer type constraint)
      const data = await api.searchLoans(val);
      setSearchResults(data || []);
      setShowDropdown(true);
    } catch (err) {
      console.error(err);
      setSearchError('Search failed: ' + err.message);
    } finally {
      setSearchLoading(false);
    }
  };

  // Add a loan to the batch list
  const addLoanToBatch = (loan) => {
    setSearchQuery('');
    setSearchResults([]);
    setShowDropdown(false);
    setSearchError('');
    setSuccessMsg('');
    setErrorMsg('');

    // Check if already added
    if (addedLoans.some(item => item.loanId === loan.id)) {
      setSearchError(`Loan ${loan.loan_code} is already added in the batch list.`);
      return;
    }

    if (loan.status !== 'active') {
      setSearchError(`Loan ${loan.loan_code} is currently ${loan.status} and cannot receive repayments.`);
      return;
    }

    // Find earliest pending installment
    const schedules = loan.schedules || [];
    const earliestPending = schedules.find(s => s.status !== 'paid');

    if (!earliestPending) {
      setSearchError(`Loan ${loan.loan_code} has no outstanding dues (all installments are paid).`);
      return;
    }

    const pendingAmt = parseFloat(earliestPending.amount_due) - parseFloat(earliestPending.amount_paid);

    const newItem = {
      loanId: loan.id,
      loanCode: loan.loan_code,
      customerName: loan.customer_name,
      customerCode: loan.customer_code,
      mobile: loan.mobile,
      emiAmount: parseFloat(loan.emi_amount),
      scheduleId: earliestPending.id,
      installmentNumber: earliestPending.installment_number,
      dueDate: earliestPending.due_date,
      amountDue: parseFloat(earliestPending.amount_due),
      amountPaid: parseFloat(earliestPending.amount_paid),
      pendingAmount: pendingAmt,
      amountToPay: pendingAmt // default to pay full due
    };

    setAddedLoans([...addedLoans, newItem]);
  };

  // Remove loan from batch list
  const removeLoanFromBatch = (loanId) => {
    setAddedLoans(addedLoans.filter(item => item.loanId !== loanId));
  };

  // Update amount to pay for a loan
  const handleAmountToPayChange = (loanId, val) => {
    const numericVal = parseFloat(val) || 0;
    setAddedLoans(addedLoans.map(item => {
      if (item.loanId === loanId) {
        return {
          ...item,
          amountToPay: numericVal
        };
      }
      return item;
    }));
  };

  // Calculate totals
  const totalPendingDue = addedLoans.reduce((sum, item) => sum + item.pendingAmount, 0);
  const totalAmountToCollect = addedLoans.reduce((sum, item) => sum + item.amountToPay, 0);

  // Sync cash / upi splits automatically when payment mode changes or total collected changes
  useEffect(() => {
    if (paymentMode === 'Cash') {
      setAmountCash(totalAmountToCollect.toString());
      setAmountUpi('0');
    } else if (paymentMode === 'UPI') {
      setAmountCash('0');
      setAmountUpi(totalAmountToCollect.toString());
    } else if (paymentMode === 'Split') {
      // Set default split split half-half
      const half = totalAmountToCollect / 2;
      setAmountCash(half.toFixed(2));
      setAmountUpi(half.toFixed(2));
    }
  }, [paymentMode, totalAmountToCollect]);

  // Form validations for split amounts
  const cashVal = parseFloat(amountCash) || 0;
  const upiVal = parseFloat(amountUpi) || 0;
  const isSplitValid = paymentMode !== 'Split' || Math.abs(totalAmountToCollect - (cashVal + upiVal)) < 0.01;

  // Submit bulk collection
  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitLoading(true);

    if (addedLoans.length === 0) {
      setErrorMsg('Please search and add at least one loan.');
      setSubmitLoading(false);
      return;
    }

    if (totalAmountToCollect <= 0) {
      setErrorMsg('Total collected amount must be greater than ₹0.');
      setSubmitLoading(false);
      return;
    }

    // Ensure split sums match total if in Split mode
    if (paymentMode === 'Split' && !isSplitValid) {
      setErrorMsg('The sum of Cash split and UPI split must equal the Total Amount to Collect.');
      setSubmitLoading(false);
      return;
    }

    // Ensure no loan has amountToPay <= 0
    const hasInvalidPayments = addedLoans.some(item => item.amountToPay <= 0);
    if (hasInvalidPayments) {
      setErrorMsg('Every loan in the list must have a payment amount greater than ₹0.');
      setSubmitLoading(false);
      return;
    }

    // Prepare payload
    const payload = {
      payments: addedLoans.map(item => ({
        loan_id: item.loanId,
        emi_schedule_id: item.scheduleId,
        amount_received: item.amountToPay
      })),
      total_amount_received: totalAmountToCollect,
      amount_cash: paymentMode === 'Cash' ? totalAmountToCollect : (paymentMode === 'UPI' ? 0.00 : cashVal),
      amount_upi: paymentMode === 'UPI' ? totalAmountToCollect : (paymentMode === 'Cash' ? 0.00 : upiVal),
      payment_mode: paymentMode,
      payment_date: paymentDate,
      remarks: remarks.trim() || null
    };

    try {
      const res = await api.collectBulkPayments(payload);
      setSuccessMsg(`Successfully processed ${addedLoans.length} repayments! Transaction Code: ${res.bulk_group}`);
      
      // Clear batch state
      setAddedLoans([]);
      setRemarks('');
      setSearchQuery('');
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'Failed to submit bulk repayments.');
    } finally {
      setSubmitLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="page-header">
        <h1 className="page-title">Special Collection (Bulk Repayments)</h1>
      </div>

      {successMsg && <div className="alert alert-success"><CheckCircle2 size={18} /> {successMsg}</div>}
      {errorMsg && <div className="alert alert-danger"><AlertCircle size={18} /> {errorMsg}</div>}
      {searchError && <div className="alert alert-danger"><AlertCircle size={18} /> {searchError}</div>}

      {/* Top Search bar */}
      <div className="card" style={{ zIndex: 10 }}>
        <h3 className="card-title"><PlusCircle size={20} className="brand-icon" /> Search & Add Outstanding Loans</h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
          Enter details to fetch outstanding loans. Added loans will show their earliest pending/outstanding installment.
        </p>

        <div ref={dropdownRef} style={{ position: 'relative' }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <div className="search-input-wrapper" style={{ flex: 1, margin: 0 }}>
              <Search className="search-icon" size={20} />
              <input
                type="text"
                className="form-control"
                style={{ height: '44px' }}
                placeholder="Search by Customer Name, Customer Code, Mobile, or Loan Code..."
                value={searchQuery}
                onChange={handleSearchChange}
                onFocus={() => { if (searchResults.length > 0) setShowDropdown(true); }}
              />
            </div>
            {searchLoading && <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite', color: 'var(--primary)' }} />}
          </div>

          {/* Autocomplete Suggestion Dropdown */}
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
                    onClick={() => addLoanToBatch(loan)}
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
                        Loan: <span className="badge badge-info" style={{ fontSize: '0.7rem' }}>{loan.loan_code}</span> | Mobile: {loan.mobile}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span className="badge badge-warning" style={{ fontSize: '0.7rem' }}>
                        {pendingCount} Dues Pending
                      </span>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, marginTop: '2px', color: 'var(--primary)' }}>
                        EMI: ₹{parseFloat(loan.emi_amount).toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Split Repayments Grid */}
      {addedLoans.length > 0 ? (
        <form onSubmit={handleSubmit} className="split-layout" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1.5rem', alignItems: 'start' }}>
          
          {/* Left Side: Added Loans Table */}
          <div className="card" style={{ margin: 0, minHeight: '350px', display: 'flex', flexDirection: 'column' }}>
            <h3 className="card-title">Pending Repayment Basket ({addedLoans.length} Loans)</h3>
            <div className="table-wrapper" style={{ flex: 1, maxHeight: '500px' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '40px' }}></th>
                    <th>Loan / Cust Code</th>
                    <th>Customer Name</th>
                    <th>Inst / Due Date</th>
                    <th style={{ textAlign: 'right' }}>Due Bal</th>
                    <th style={{ textAlign: 'right', width: '130px' }}>Amount to Pay (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {addedLoans.map(item => (
                    <tr key={item.loanId}>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          style={{ padding: '4px 6px', display: 'flex', alignItems: 'center' }}
                          onClick={() => removeLoanFromBatch(item.loanId)}
                          title="Remove from batch"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td>
                        <span className="badge badge-info" style={{ marginBottom: '2px' }}>{item.loanCode}</span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{item.customerCode}</div>
                      </td>
                      <td>
                        <strong>{item.customerName}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{item.mobile}</div>
                      </td>
                      <td>
                        <span className="badge badge-warning" style={{ fontSize: '0.75rem', padding: '0.15rem 0.35rem' }}>#{item.installmentNumber}</span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{item.dueDate.split(/[T ]/)[0]}</div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--danger)' }}>
                        ₹{item.pendingAmount.toFixed(2)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={item.pendingAmount + 100000} // allow higher for prepayments if desired, but limit is high
                          className="form-control"
                          style={{ textAlign: 'right', padding: '0.35rem 0.5rem', fontWeight: '700', color: 'var(--primary)' }}
                          value={item.amountToPay}
                          onChange={(e) => handleAmountToPayChange(item.loanId, e.target.value)}
                          required
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '2rem', padding: '1rem 0 0 0', borderTop: '1px solid var(--border-color)', marginTop: '1rem' }}>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total Pending Due</div>
                <strong style={{ fontSize: '1.1rem', color: 'var(--text-secondary)' }}>₹{totalPendingDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total Amount to Pay</div>
                <strong style={{ fontSize: '1.25rem', color: 'var(--primary)' }}>₹{totalAmountToCollect.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>
            </div>
          </div>

          {/* Right Side: Overall Payment Details */}
          <div className="card" style={{ margin: 0, height: 'fit-content' }}>
            <h3 className="card-title"><IndianRupee size={20} className="brand-icon" /> Payment Checkout</h3>
            
            <div className="form-group">
              <label className="form-label"><Calendar size={16} style={{ display: 'inline', marginRight: '4px', verticalAlign: 'text-bottom' }} /> Payment Date</label>
              <input
                type="date"
                className="form-control"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Payment Mode</label>
              <select
                className="form-control"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                required
              >
                <option value="Cash">Cash Only</option>
                <option value="UPI">UPI Only</option>
                <option value="Split">Split (Cash + UPI)</option>
              </select>
            </div>

            {paymentMode === 'Split' && (
              <div style={{
                background: 'var(--bg-tertiary)',
                padding: '0.85rem',
                borderRadius: 'var(--border-radius-md)',
                marginBottom: '1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                border: '1px dashed var(--border-color)'
              }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>Cash Split Portion (₹)</label>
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
                  <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>UPI Split Portion (₹)</label>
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
                
                {/* Match Warning */}
                {!isSplitValid ? (
                  <div style={{ color: 'var(--danger)', fontSize: '0.75rem', fontWeight: 500, display: 'flex', gap: '4px', alignItems: 'center' }}>
                    <AlertCircle size={12} /> Cash + UPI (₹{(cashVal + upiVal).toFixed(2)}) must equal Total ₹{totalAmountToCollect.toFixed(2)}
                  </div>
                ) : (
                  <div style={{ color: 'var(--info)', fontSize: '0.75rem', fontWeight: 500 }}>
                    ✓ Split portions match total payment sum.
                  </div>
                )}
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Transaction Remarks</label>
              <textarea
                className="form-control"
                placeholder="Optional payment remarks..."
                rows="3"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', margin: '1rem 0', paddingTop: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Selected Loans:</span>
                <strong>{addedLoans.length}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Grand Total Payment:</span>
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
                    <RefreshCw size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> Processing...
                  </>
                ) : (
                  'Record Batch Payment'
                )}
              </button>
            </div>
          </div>
        </form>
      ) : (
        /* Empty basket view */
        <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '3.5rem', color: 'var(--text-muted)', textAlign: 'center', border: '2px dashed var(--border-color)', background: 'transparent' }}>
          <User size={48} style={{ strokeWidth: '1.5px', marginBottom: '1rem', color: 'var(--text-muted)' }} />
          <h4 style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>Repayment Basket is Empty</h4>
          <p style={{ maxWidth: '400px', fontSize: '0.85rem' }}>
            Please search for outstanding loans by typing a customer's name, code, or loan code in the search bar above to build your batch repayment list.
          </p>
        </div>
      )}

      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
