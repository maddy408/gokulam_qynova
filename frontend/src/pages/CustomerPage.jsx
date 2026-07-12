import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { PlusCircle, Users, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';

export default function CustomerPage() {
  // Form fields
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [checkNumbers, setCheckNumbers] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Customers list
  const [customers, setCustomers] = useState([]);
  const [listLoading, setListLoading] = useState(false);

  const fetchCustomers = async () => {
    setListLoading(true);
    try {
      const data = await api.getCustomers();
      setCustomers(data);
    } catch (err) {
      console.error(err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    if (!name.trim() || !mobile.trim()) {
      setError('Name and mobile number are mandatory');
      setLoading(false);
      return;
    }

    try {
      const payload = {
        name,
        mobile,
        address: address.trim() || null,
        check_numbers: checkNumbers.trim() || null
      };

      const result = await api.createCustomer(payload);
      setSuccess(`Customer created successfully! Generated Code: ${result.customer.customer_code}`);
      
      // Reset form
      setName('');
      setMobile('');
      setAddress('');
      setCheckNumbers('');
      
      // Refresh list
      fetchCustomers();
    } catch (err) {
      setError(err.message || 'Error creating customer.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '1.5rem' }}>
      {/* Add Customer Form */}
      <div className="card" style={{ height: 'fit-content' }}>
        <h3 className="card-title"><PlusCircle size={20} className="brand-icon" /> Register New Customer</h3>
        
        {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="cust-name">Full Name <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input
              type="text"
              id="cust-name"
              className="form-control"
              placeholder="e.g. Ramesh Kumar"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-mobile">Mobile Number <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input
              type="tel"
              id="cust-mobile"
              className="form-control"
              placeholder="10-digit number"
              pattern="[0-9]{10}"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-address">Address Details</label>
            <textarea
              id="cust-address"
              className="form-control"
              placeholder="Optional address details"
              rows="3"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-checks">Check Numbers (comma-separated)</label>
            <input
              type="text"
              id="cust-checks"
              className="form-control"
              placeholder="e.g. CHQ1021, CHQ1022 (Optional)"
              value={checkNumbers}
              onChange={(e) => setCheckNumbers(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={loading}>
            {loading ? 'Registering...' : 'Register Customer'}
          </button>
        </form>
      </div>

      {/* Customers List */}
      <div className="card" style={{ margin: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}><Users size={20} className="brand-icon" /> Registered Customers</h3>
          <button className="btn btn-secondary btn-sm" onClick={fetchCustomers} disabled={listLoading}>
            {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : 'Refresh'}
          </button>
        </div>

        <div className="table-wrapper" style={{ maxHeight: '550px' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Cheques</th>
              </tr>
            </thead>
            <tbody>
              {customers.length === 0 ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                    No customers found. Register a customer on the left.
                  </td>
                </tr>
              ) : (
                customers.map(cust => (
                  <tr key={cust.id}>
                    <td><span className="badge badge-info">{cust.customer_code}</span></td>
                    <td><strong>{cust.name}</strong></td>
                    <td>{cust.mobile}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {cust.check_numbers ? cust.check_numbers : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
