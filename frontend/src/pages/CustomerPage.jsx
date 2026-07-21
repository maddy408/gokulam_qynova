import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { PlusCircle, Users, CheckCircle2, AlertCircle, RefreshCw, Pencil, Trash2 } from 'lucide-react';

export default function CustomerPage() {
  const { t } = useLanguage();
  // Form fields
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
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
      setError('பெயர் மற்றும் கைபேசி எண் கட்டாயமாகும்');
      setLoading(false);
      return;
    }

    try {
      const payload = {
        name,
        mobile,
        address: address.trim() || null,
        customer_type: 'default',
        referer_name: refererName.trim() || null,
        referer_mobile: refererMobile.trim() || null
      };

      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, payload);
        setSuccess(`வாடிக்கையாளர் விவரங்கள் வெற்றிப்படியாக புதுப்பிக்கப்பட்டன!`);
        setEditingCustomer(null);
      } else {
        const result = await api.createCustomer(payload);
        setSuccess(`வாடிக்கையாளர் பதிவு செய்யப்பட்டது! உருவாகிய குறியீடு: ${result.customer.customer_code}`);
      }
      
      // Reset form
      setName('');
      setMobile('');
      setAddress('');
      setCustomerType('default');
      setRefererName('');
      setRefererMobile('');
      setShowFormMobile(false);
      
      // Refresh list
      setCurrentPage(1);
      fetchCustomers();
    } catch (err) {
      setError(err.message || 'வாடிக்கையாளர் பதிவில் பிழை ஏற்பட்டது.');
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (cust) => {
    setEditingCustomer(cust);
    setName(cust.name);
    setMobile(cust.mobile);
    setAddress(cust.address || '');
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
      setSuccess(`வாடிக்கையாளர் "${deletingCustomer.name}" வெற்றிகரமாக நீக்கப்பட்டார்.`);
      setShowDeleteModal(false);
      setDeletingCustomer(null);
      
      if (editingCustomer && editingCustomer.id === deletingCustomer.id) {
        cancelEdit();
      }

      setCurrentPage(1);
      fetchCustomers();
    } catch (err) {
      setError(err.message || 'வாடிக்கையாளரை நீக்குவதில் பிழை ஏற்பட்டது.');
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
        {showFormMobile ? ta.hideForm : (editingCustomer ? ta.openEditForm : ta.registerNewCustomer)}
      </button>

      <div className="split-layout-form">
        {/* Add/Edit Customer Form */}
        <div className={`card ${showFormMobile ? 'mobile-expanded-form' : 'mobile-collapsed-form'}`} style={{ height: 'fit-content' }}>
        <h3 className="card-title">
          <PlusCircle size={20} className="brand-icon" /> 
          {editingCustomer ? ta.editCustomerDetails : ta.registerNewCustomer}
        </h3>
        
        {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="cust-name">{ta.fullName} <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input
              type="text"
              id="cust-name"
              className="form-control"
              placeholder="எ.கா. ரமேஷ் குமார்"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-mobile">{ta.mobileNumber} <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input
              type="tel"
              id="cust-mobile"
              className="form-control"
              placeholder="10 இலக்க எண்"
              pattern="[0-9]{10}"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-address">{ta.address}</label>
            <textarea
              id="cust-address"
              className="form-control"
              placeholder="முகவரி விவரங்கள் (விருப்பமான)"
              rows="3"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-referer-name">{ta.introducerName}</label>
            <input
              type="text"
              id="cust-referer-name"
              className="form-control"
              placeholder="அறிமுகப்படுத்தியவர் பெயர் (விருப்பமான)"
              value={refererName}
              onChange={(e) => setRefererName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="cust-referer-mobile">{ta.introducerMobile}</label>
            <input
              type="tel"
              id="cust-referer-mobile"
              className="form-control"
              placeholder="10 இலக்க எண் (விருப்பமான)"
              pattern="[0-9]{10}"
              value={refererMobile}
              onChange={(e) => setRefererMobile(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            {editingCustomer && (
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={cancelEdit}>
                {ta.cancel}
              </button>
            )}
            <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={loading}>
              {loading ? ta.loading : (editingCustomer ? ta.updateBtn : ta.registerBtn)}
            </button>
          </div>
        </form>
      </div>

      {/* Customers List */}
      <div className="card" style={{ margin: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 className="card-title" style={{ margin: 0 }}><Users size={20} className="brand-icon" /> {ta.customerDirectory}</h3>
          <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchCustomers(); }} disabled={listLoading}>
            {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : 'புதுப்பி'}
          </button>
        </div>

        <div className="table-wrapper" style={{ flex: 1, maxHeight: '550px', maxWidth: '100%', overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{ta.code}</th>
                <th>{ta.fullName}</th>
                <th>{ta.mobileNumber}</th>
                <th style={{ textAlign: 'right' }}>{ta.actions}</th>
              </tr>
            </thead>
            <tbody>
              {paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                    வாடிக்கையாளர் பதிவுகள் ஏதும் இல்லை.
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
                          அறிமுகம்: {cust.referer_name || '-'}{cust.referer_mobile ? ` (${cust.referer_mobile})` : ''}
                        </div>
                      )}
                    </td>
                    <td>{cust.mobile}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '5px 8px', marginRight: '6px' }}
                        onClick={() => startEdit(cust)}
                        title={ta.edit}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        style={{ padding: '5px 8px' }}
                        onClick={() => openDeleteConfirm(cust)}
                        title={ta.delete}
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
              {ta.showing} {startIndex + 1} முதல் {endIndex} வரை (மொத்தம் {totalItems} {ta.entries})
            </div>
            <div className="pagination-buttons">
              <button
                className="pagination-btn"
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                {ta.prev}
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
                {ta.next}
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
              <h3 className="modal-title" style={{ color: 'var(--danger)' }}>{ta.confirmDeleteCustomer}</h3>
              <button className="modal-close" onClick={() => setShowDeleteModal(false)}>×</button>
            </div>
            <div className="modal-body" style={{ padding: '1.25rem' }}>
              <p>
                வாடிக்கையாளர் <strong>{deletingCustomer.name} ({deletingCustomer.customer_code})</strong> அவர்களை நிச்சயமாக நீக்க விரும்புகிறீர்களா?
              </p>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                நீக்குதல் வகையைத் தேர்ந்தெடுக்கவும்.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button 
                  type="button" 
                  className="btn btn-primary"
                  style={{ background: 'var(--danger)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                  onClick={() => handleDeleteSubmit(false)}
                >
                  <div style={{ fontWeight: 600 }}>{ta.deleteOnlyCustomer}</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>தொடர்புடைய கடன்கள் மற்றும் தவணை விவரங்கள் கணினியில் இருக்கும்.</div>
                </button>

                <button 
                  type="button" 
                  className="btn btn-primary"
                  style={{ background: 'linear-gradient(135deg, var(--danger), #be123c)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                  onClick={() => handleDeleteSubmit(true)}
                >
                  <div style={{ fontWeight: 600 }}>{ta.deleteWithLoans}</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>அனைத்து ஒப்பந்தங்கள், தவணைகள் மற்றும் வசூல் வரலாற்றை முழுமையாக நீக்கும்.</div>
                </button>

                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  style={{ marginTop: '0.5rem', height: '40px' }} 
                  onClick={() => setShowDeleteModal(false)}
                >
                  {ta.cancel}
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
