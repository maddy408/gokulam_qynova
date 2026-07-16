import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { PlusCircle, Users, CheckCircle2, AlertCircle, RefreshCw, Pencil, Trash2 } from 'lucide-react';

export default function CustomerPage() {
  // Form fields
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [checkNumbers, setCheckNumbers] = useState('');
  const [customerType, setCustomerType] = useState('default');
  const [refererName, setRefererName] = useState('');
  const [refererMobile, setRefererMobile] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Editing state
  const [editingCustomer, setEditingCustomer] = useState(null);

  // Deletion modal state
  const [deletingCustomer, setDeletingCustomer] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showFormMobile, setShowFormMobile] = useState(false);

  // Customers list
  const [customers, setCustomers] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 10;

  const fetchCustomers = async (page = 1) => {
    setListLoading(true);
    try {
      const res = await api.getCustomers({ page, limit: pageSize });
      setCustomers(res.data || []);
      setTotalItems(res.total || 0);
    } catch (err) {
      console.error(err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers(currentPage);
  }, [currentPage]);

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
        check_numbers: checkNumbers.trim() || null,
        customer_type: 'default',
        referer_name: refererName.trim() || null,
        referer_mobile: refererMobile.trim() || null
      };

      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, payload);
        setSuccess(`Customer details updated successfully!`);
        setEditingCustomer(null);
      } else {
        const result = await api.createCustomer(payload);
        setSuccess(`Customer created successfully! Generated Code: ${result.customer.customer_code}`);
      }
      
      // Reset form
      setName('');
      setMobile('');
      setAddress('');
      setCheckNumbers('');
      setCustomerType('default');
      setRefererName('');
      setRefererMobile('');
      setShowFormMobile(false);
      
      // Refresh list
      setCurrentPage(1);
      fetchCustomers();
    } catch (err) {
      setError(err.message || 'Error creating customer.');
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (cust) => {
    setEditingCustomer(cust);
    setName(cust.name);
    setMobile(cust.mobile);
    setAddress(cust.address || '');
    setCheckNumbers(cust.check_numbers || '');
    setCustomerType(cust.customer_type || 'default');
    setRefererName(cust.referer_name || '');
    setRefererMobile(cust.referer_mobile || '');
    setShowFormMobile(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingCustomer(null);
    setName('');
    setMobile('');
    setAddress('');
    setCheckNumbers('');
    setCustomerType('default');
    setRefererName('');
    setRefererMobile('');
    setShowFormMobile(false);
  };

  const openDeleteConfirm = (cust) => {
    setDeletingCustomer(cust);
    setShowDeleteModal(true);
  };

  const handleDeleteSubmit = async (cascade) => {
    if (!deletingCustomer) return;
    setListLoading(true);
    try {
      await api.deleteCustomer(deletingCustomer.id, cascade);
      setSuccess(`Customer "${deletingCustomer.name}" successfully deleted.`);
      setShowDeleteModal(false);
      setDeletingCustomer(null);
      
      if (editingCustomer && editingCustomer.id === deletingCustomer.id) {
        cancelEdit();
      }

      setCurrentPage(1);
      fetchCustomers();
    } catch (err) {
      setError(err.message || 'Error deleting customer.');
    } finally {
      setListLoading(false);
    }
  };

  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);
  const paginatedCustomers = customers;

  return (
    <div>
      <button 
        className="btn btn-primary mobile-toggle-btn"
        onClick={() => setShowFormMobile(!showFormMobile)}
        style={{ display: 'none', marginBottom: '1rem', width: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', height: '44px' }}
      >
        <PlusCircle size={18} />
        {showFormMobile ? 'Hide Registration Form' : (editingCustomer ? 'Open Edit Form' : 'Register New Customer')}
      </button>

      <div className="split-layout-form">
        {/* Add/Edit Customer Form */}
        <div className={`card ${showFormMobile ? 'mobile-expanded-form' : 'mobile-collapsed-form'}`} style={{ height: 'fit-content' }}>
        <h3 className="card-title">
          <PlusCircle size={20} className="brand-icon" /> 
          {editingCustomer ? 'Edit Customer Details' : 'Register New Customer'}
        </h3>
        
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

          <div className="form-group">
            <label className="form-label" htmlFor="cust-referer-name">Referrer Name</label>
            <input
              type="text"
              id="cust-referer-name"
              className="form-control"
              placeholder="Referrer's full name (Optional)"
              value={refererName}
              onChange={(e) => setRefererName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-referer-mobile">Referrer Mobile Number</label>
            <input
              type="tel"
              id="cust-referer-mobile"
              className="form-control"
              placeholder="10-digit number (Optional)"
              pattern="[0-9]{10}"
              value={refererMobile}
              onChange={(e) => setRefererMobile(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            {editingCustomer && (
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={cancelEdit}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={loading}>
              {loading ? 'Saving...' : (editingCustomer ? 'Update Customer' : 'Register Customer')}
            </button>
          </div>
        </form>
      </div>

      {/* Customers List */}
      <div className="card" style={{ margin: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}><Users size={20} className="brand-icon" /> Registered Customers</h3>
          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchCustomers(); }} disabled={listLoading}>
            {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : 'Refresh'}
          </button>
        </div>

        <div className="table-wrapper" style={{ flex: 1, maxHeight: '550px', maxWidth: '100%', overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Cheques</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                    No customers found. Register a customer on the left.
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map(cust => (
                  <tr key={cust.id}>
                    <td><span className="badge badge-info">{cust.customer_code}</span></td>
                    <td>
                      <strong>{cust.name}</strong>
                      {(cust.referer_name || cust.referer_mobile) && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          Ref: {cust.referer_name || '-'}{cust.referer_mobile ? ` (${cust.referer_mobile})` : ''}
                        </div>
                      )}
                    </td>
                    <td>{cust.mobile}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {cust.check_numbers ? cust.check_numbers : '-'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '5px 8px', marginRight: '6px' }}
                        onClick={() => startEdit(cust)}
                        title="Edit Customer Details"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        style={{ padding: '5px 8px' }}
                        onClick={() => openDeleteConfirm(cust)}
                        title="Delete Customer"
                      >
                        <Trash2 size={14} />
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
          <div className="pagination-container no-print">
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

      {/* Delete Confirmation Modal */}
      {showDeleteModal && deletingCustomer && (
        <div className="modal-overlay" style={{ zIndex: 300 }}>
          <div className="modal-content" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: 'var(--danger)' }}>Confirm Customer Deletion</h3>
              <button className="modal-close" onClick={() => setShowDeleteModal(false)}>×</button>
            </div>
            <div className="modal-body" style={{ padding: '1.25rem' }}>
              <p>
                Are you sure you want to delete customer <strong>{deletingCustomer.name} ({deletingCustomer.customer_code})</strong>?
              </p>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                Please choose the deletion type. All records will be removed from the active workspace.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button 
                  type="button" 
                  className="btn btn-primary"
                  style={{ background: 'var(--danger)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                  onClick={() => handleDeleteSubmit(false)}
                >
                  <div style={{ fontWeight: 600 }}>DELETE CUSTOMER ONLY</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>Associated loans and payment schedules remain in the system.</div>
                </button>

                <button 
                  type="button" 
                  className="btn btn-primary"
                  style={{ background: 'linear-gradient(135deg, var(--danger), #be123c)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                  onClick={() => handleDeleteSubmit(true)}
                >
                  <div style={{ fontWeight: 600 }}>DELETE CUSTOMER + ALL LOANS & COLLECTIONS</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>Recursively deletes all agreements, installments, and payment history.</div>
                </button>

                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  style={{ marginTop: '0.5rem', height: '40px' }} 
                  onClick={() => setShowDeleteModal(false)}
                >
                  Cancel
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
    </div>
  </div>
  );
}
