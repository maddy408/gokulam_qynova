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

  // Fetch customers on mount
  useEffect(() => {
    const fetchCustomersList = async () => {
      try {
        const data = await api.getCustomers();
        setCustomers(data);
        if (data.length > 0) {
          setCustomerId(data[0].id.toString());
        }
      } catch (err) {
        console.error('Error fetching customers:', err);
      }
    };
    fetchCustomersList();
  }, []);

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
          <div className="form-group">
            <label className="form-label">Select Customer <span style={{ color: 'var(--danger)' }}>*</span></label>
            <select
              className="form-control"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              required
            >
              {customers.length === 0 ? (
                <option value="">No registered customers found</option>
              ) : (
                customers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.customer_code}) - {c.mobile}
                  </option>
                ))
              )}
            </select>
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
