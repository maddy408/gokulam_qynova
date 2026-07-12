import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Landmark, CheckCircle2, AlertCircle } from 'lucide-react';

export default function LoanPage() {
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

  // Search combobox state
  const [customerSearch, setCustomerSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedCustomerText, setSelectedCustomerText] = useState('');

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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    if (!customerId) {
      setError('Please register and select a customer first');
      setLoading(false);
      return;
    }

    const amt = parseFloat(loanAmount);
    const emi = parseFloat(emiAmount);
    const count = parseInt(noOfCount);

    if (isNaN(amt) || amt <= 0) {
      setError('Loan amount must be a positive number');
      setLoading(false);
      return;
    }
    if (isNaN(emi) || emi <= 0) {
      setError('EMI amount must be a positive number');
      setLoading(false);
      return;
    }
    if (isNaN(count) || count <= 0) {
      setError('Installments count must be greater than 0');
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

      const result = await api.createLoan(payload);
      setSuccess(`Loan successfully created! Loan Code: ${result.loan_code}. Schedules generated.`);
      
      // Reset some fields
      setLoanCode('');
      setLoanAmount('');
      setEmiAmount('');
      setNoOfCount('');
      setStartDate(new Date().toISOString().split('T')[0]);
    } catch (err) {
      setError(err.message || 'Error creating loan.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <div className="card">
        <h3 className="card-title" style={{ fontSize: '1.25rem' }}>
          <Landmark size={20} className="brand-icon" /> Create New Loan Agreement
        </h3>
        
        {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group" style={{ position: 'relative' }}>
            <label className="form-label">Select Customer <span style={{ color: 'var(--danger)' }}>*</span></label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type="text"
                className="form-control"
                placeholder="Type name, code, or mobile to search..."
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
                  // Delay closing slightly so option clicks register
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
                    No matching customers found. Register them first.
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
                        // Prevent input blur before click registers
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
            <label className="form-label">Loan Code (Optional - auto-generated if left blank)</label>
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
              <label className="form-label">Total Loan Amount (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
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
              <label className="form-label">EMI Amount (₹) <span style={{ color: 'var(--danger)' }}>*</span></label>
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
              <label className="form-label">Loan Schedule Type <span style={{ color: 'var(--danger)' }}>*</span></label>
              <select
                className="form-control"
                value={loanType}
                onChange={(e) => setLoanType(e.target.value)}
                required
              >
                <option value="weekly">Weekly Chit</option>
                <option value="monthly">Monthly Chit</option>
              </select>
            </div>
            <div>
              <label className="form-label">No. of Count (Installments) <span style={{ color: 'var(--danger)' }}>*</span></label>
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
            <label className="form-label">Start Date <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input
              type="date"
              className="form-control"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1rem', height: '46px' }} disabled={loading}>
            {loading ? 'Creating Loan & Schedules...' : 'Create Loan Schedule'}
          </button>
        </form>
      </div>
    </div>
  );
}
