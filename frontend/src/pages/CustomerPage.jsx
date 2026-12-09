import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { PlusCircle, Users, CheckCircle2, AlertCircle, RefreshCw, Pencil, Trash2, Filter } from 'lucide-react';
import { getPaginationRange } from '../utils/pagination';
import DataTablePagination from '../components/DataTablePagination';
import { SortableHeader } from '../utils/tableUtils';

export default function CustomerPage() {
  const { lang, t } = useLanguage();
  // Form fields
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [address, setAddress] = useState('');
  const [customerType, setCustomerType] = useState('normal');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [nomineeId, setNomineeId] = useState('');
  const [nomineeSearch, setNomineeSearch] = useState('');
  const [showNomineeDropdown, setShowNomineeDropdown] = useState(false);
  const [nomineeList, setNomineeList] = useState([]);
  const [showNameDropdown, setShowNameDropdown] = useState(false);
  const nameDropdownRef = React.useRef(null);
  const nomineeDropdownRef = React.useRef(null);
  const nomineeIdRef = React.useRef('');
  nomineeIdRef.current = nomineeId;
  const nomineeSearchRef = React.useRef('');
  nomineeSearchRef.current = nomineeSearch;

  const fetchNomineeList = async () => {
    try {
      const data = await api.getCustomers({ compact: 1 });
      setNomineeList(Array.isArray(data) ? data : (data.data || []));
    } catch (err) {
      console.error('Failed to load nominees list:', err);
    }
  };

  useEffect(() => {
    fetchNomineeList();
  }, []);

  useEffect(() => {
    function handleClickOutside(event) {
      if (nameDropdownRef.current && !nameDropdownRef.current.contains(event.target)) {
        setShowNameDropdown(false);
      }
      if (nomineeDropdownRef.current && !nomineeDropdownRef.current.contains(event.target)) {
        setShowNomineeDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const uniqueCustomerNames = React.useMemo(() => {
    const seen = new Set();
    const names = [];
    for (const c of nomineeList) {
      const trimmed = (c.name || '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        names.push(trimmed);
      }
    }
    return names;
  }, [nomineeList]);

  const filteredCustomerNames = React.useMemo(() => {
    const q = name.trim().toLowerCase();
    if (!q) return uniqueCustomerNames;
    return uniqueCustomerNames.filter((n) => n.toLowerCase().includes(q));
  }, [uniqueCustomerNames, name]);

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
  const [pageSize, setPageSize] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('customer_code');
  const [sortOrder, setSortOrder] = useState('asc');
  const [nomineeFilter, setNomineeFilter] = useState('all');

  const fetchCustomers = async (overrideParams = {}) => {
    setListLoading(true);
    const p = overrideParams.page !== undefined ? overrideParams.page : currentPage;
    const l = overrideParams.limit !== undefined ? overrideParams.limit : pageSize;
    const s = overrideParams.search !== undefined ? overrideParams.search : searchQuery;
    const nf = overrideParams.nomineeFilter !== undefined ? overrideParams.nomineeFilter : nomineeFilter;
    const sb = overrideParams.sortBy !== undefined ? overrideParams.sortBy : sortField;
    const so = overrideParams.sortOrder !== undefined ? overrideParams.sortOrder : sortOrder;

    try {
      const res = await api.getCustomers({
        page: p,
        limit: l,
        search: s,
        nomineeFilter: nf,
        sortBy: sb,
        sortOrder: so
      });
      const fetchedData = res.data || (Array.isArray(res) ? res : []);
      setCustomers(prev => {
        if (p === 1) return fetchedData;
        const existingIds = new Set(prev.map(c => c.id));
        const newItems = fetchedData.filter(c => !existingIds.has(c.id));
        return [...prev, ...newItems];
      });
      setTotalItems(res.total || (Array.isArray(res) ? res.length : 0));
    } catch (err) {
      console.error(err);
    } finally {
      setListLoading(false);
    }
  };

  const handleTableScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 60) {
      if (!listLoading && customers.length < totalItems) {
        const nextPage = currentPage + 1;
        setCurrentPage(nextPage);
      }
    }
  };

  useEffect(() => {
    fetchCustomers({ page: 1 });
  }, []);

  useEffect(() => {
    if (currentPage > 1) {
      fetchCustomers({ page: currentPage });
    }
  }, [currentPage]);

  const handleNomineeBlur = () => {
    // Custom nominee names (text or numbers) are accepted as-is without requiring dropdown selection
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    if (!name.trim()) {
      setError(t.customerRequiredFields);
      setLoading(false);
      return;
    }

    const trimmedName = name.trim().toLowerCase();
    const trimmedMobile = mobile.trim();
    const trimmedAadhaar = aadhaarNumber.trim();

    if (trimmedMobile && !/^\d{10}$/.test(trimmedMobile)) {
      setError(lang === 'ta' ? 'கைபேசி எண் சரியாக 10 இலக்கங்களாக இருக்க வேண்டும்.' : 'Mobile number must be exactly 10 digits.');
      setLoading(false);
      return;
    }

    if (trimmedAadhaar && !/^\d{12}$/.test(trimmedAadhaar)) {
      setError(lang === 'ta' ? 'ஆதார் எண் சரியாக 12 இலக்கங்களாக இருக்க வேண்டும்.' : 'Aadhaar number must be exactly 12 digits.');
      setLoading(false);
      return;
    }

    const excludeId = editingCustomer ? String(editingCustomer.id) : null;
    const knownCustomers = allCustomersList.length > 0 ? allCustomersList : customers;

    const dupMobile = trimmedMobile
      ? knownCustomers.find(c => String(c.id) !== excludeId && String(c.mobile || '').trim() === trimmedMobile)
      : null;
    if (dupMobile) {
      setError(`Duplicate customer: mobile number ${trimmedMobile} is already registered to ${dupMobile.name} (${dupMobile.customer_code})`);
      setLoading(false);
      return;
    }

    const dupAadhaar = trimmedAadhaar
      ? customers.find(c => String(c.id) !== excludeId && String(c.aadhaar_number || '').trim() === trimmedAadhaar)
      : null;
    if (dupAadhaar) {
      setError(`Duplicate customer: Aadhaar number ${trimmedAadhaar} is already registered to ${dupAadhaar.name} (${dupAadhaar.customer_code})`);
      setLoading(false);
      return;
    }

    if (!trimmedMobile && !trimmedAadhaar) {
      const dupName = knownCustomers.find(
        c => String(c.id) !== excludeId && String(c.name || '').trim().toLowerCase() === trimmedName && !String(c.mobile || '').trim()
      );
      if (dupName) {
        setError(`Duplicate customer: ${dupName.name} (${dupName.customer_code}) already exists`);
        setLoading(false);
        return;
      }
    }

    try {
      const payload = {
        name: name.trim(),
        mobile: mobile.trim(),
        aadhaar_number: aadhaarNumber.trim() || null,
        address: address.trim() || null,
        customer_type: customerType || 'normal',
        nominee_id: nomineeId || null,
        nominee_name: nomineeSearch.trim() || null
      };

      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, payload);
        setSuccess(t.customerUpdateSuccess);
        setEditingCustomer(null);
      } else {
        const result = await api.createCustomer(payload);
        setSuccess(`${t.customerRegisterSuccess}${result.customer.customer_code}`);
      }

      // Reset form
      setName('');
      setMobile('');
      setAadhaarNumber('');
      setAddress('');
      setCustomerType('normal');
      setNomineeId('');
      setNomineeSearch('');
      setShowFormMobile(false);

      // Refresh list
      fetchNomineeList();
      setCurrentPage(1);
      fetchCustomers(1, false);
    } catch (err) {
      setError(err.message || t.customerRegisterError);
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (cust) => {
    setEditingCustomer(cust);
    setName(cust.name);
    setMobile(cust.mobile);
    setAadhaarNumber(cust.aadhaar_number || '');
    setAddress(cust.address || '');
    setCustomerType(cust.customer_type === 'special' ? 'special' : 'normal');
    setNomineeId(cust.nominee_id || '');
    setNomineeSearch(cust.nominee_name || '');
    setShowFormMobile(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingCustomer(null);
    setName('');
    setMobile('');
    setAadhaarNumber('');
    setAddress('');
    setCustomerType('normal');
    setNomineeId('');
    setNomineeSearch('');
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
      setSuccess(t.customerDeletedSuccess);
      setShowDeleteModal(false);
      setDeletingCustomer(null);

      if (editingCustomer && editingCustomer.id === deletingCustomer.id) {
        cancelEdit();
      }

      fetchNomineeList();
      setCurrentPage(1);
      fetchCustomers(1, false);
    } catch (err) {
      setError(err.message || t.customerDeleteError);
    } finally {
      setListLoading(false);
    }
  };

  const handleSort = (field, order) => {
    setSortField(field);
    setSortOrder(order);
    setCurrentPage(1);
    fetchCustomers({ page: 1, sortBy: field, sortOrder: order });
  };

  const handleNomineeFilterChange = (val) => {
    setNomineeFilter(val);
    setCurrentPage(1);
    fetchCustomers({ page: 1, nomineeFilter: val });
  };

  const paginatedCustomers = customers;

  return (
    <div className="page-fixed-shell">
      <button
        className="btn btn-primary mobile-toggle-btn"
        onClick={() => setShowFormMobile(!showFormMobile)}
        style={{ display: 'none', marginBottom: '1rem', width: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', height: '44px' }}
      >
        <PlusCircle size={18} />
        {showFormMobile ? t.hideForm : (editingCustomer ? t.openEditForm : t.registerNewCustomer)}
      </button>

      <div className="split-layout-form split-layout-fixed">
        {/* Add/Edit Customer Form */}
        <div className={`card ${showFormMobile ? 'mobile-expanded-form' : 'mobile-collapsed-form'}`} style={{ height: 'fit-content' }}>
          <h3 className="card-title">
            <PlusCircle size={20} className="brand-icon" />
            {editingCustomer ? t.editCustomerDetails : t.registerNewCustomer}
          </h3>

          {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
          {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="form-group" ref={nameDropdownRef} style={{ position: 'relative' }}>
              <label className="form-label" htmlFor="cust-name">{t.fullName} <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                type="text"
                id="cust-name"
                className="form-control"
                placeholder={t.placeholderName}
                value={name}
                autoComplete="off"
                onChange={(e) => {
                  setName(e.target.value);
                  setShowNameDropdown(true);
                }}
                onFocus={() => setShowNameDropdown(true)}
                onBlur={() => setShowNameDropdown(false)}
                required
              />
              {showNameDropdown && filteredCustomerNames.length > 0 && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--border-radius-md)',
                  boxShadow: 'var(--modal-shadow)',
                  zIndex: 100,
                  maxHeight: '180px',
                  overflowY: 'auto',
                  marginTop: '4px'
                }}>
                  {filteredCustomerNames.slice(0, 50).map((custName) => (
                    <div
                      key={custName}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setName(custName);
                        setShowNameDropdown(false);
                      }}
                      style={{
                        padding: '0.5rem 0.75rem',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--bg-tertiary)'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      {custName}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cust-mobile">{t.mobileNumber}</label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                id="cust-mobile"
                className="form-control"
                placeholder={t.placeholderMobile}
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cust-aadhaar">{t.aadhaarNumber || 'ஆதார் எண்'}</label>
              <input
                type="text"
                inputMode="numeric"
                id="cust-aadhaar"
                className="form-control"
                placeholder={t.placeholderAadhaar || '12-digit Aadhaar number'}
                maxLength={12}
                value={aadhaarNumber}
                onChange={(e) => setAadhaarNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cust-address">{t.address}</label>
              <textarea
                id="cust-address"
                className="form-control"
                placeholder={t.placeholderAddress}
                rows="3"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div className="form-group" ref={nomineeDropdownRef} style={{ position: 'relative' }}>
              <label className="form-label" htmlFor="cust-nominee">{t.nominee}</label>
              <input
                type="text"
                id="cust-nominee"
                className="form-control"
                placeholder={lang === 'ta' ? 'வாரிசுதாரரின் பெயர் அல்லது தேடவும்...' : 'Enter nominee name or search...'}
                value={nomineeSearch}
                onChange={(e) => {
                  setNomineeSearch(e.target.value);
                  setNomineeId('');
                  setShowNomineeDropdown(true);
                }}
                onFocus={() => setShowNomineeDropdown(true)}
                onBlur={handleNomineeBlur}
              />
              {showNomineeDropdown && nomineeSearch.trim() && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--border-radius-md)',
                  boxShadow: 'var(--modal-shadow)',
                  zIndex: 100,
                  maxHeight: '150px',
                  overflowY: 'auto',
                  marginTop: '4px'
                }}>
                  {nomineeList
                    .filter(c => {
                      if (editingCustomer && c.id === editingCustomer.id) return false;
                      const q = nomineeSearch.toLowerCase();
                      return c.name.toLowerCase().includes(q) || c.mobile.includes(q);
                    })
                    .map(c => (
                      <div
                        key={c.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setNomineeId(c.id);
                          setNomineeSearch(`${c.name}`);
                          setShowNomineeDropdown(false);
                        }}
                        style={{
                          padding: '0.5rem 0.75rem',
                          cursor: 'pointer',
                          borderBottom: '1px solid var(--bg-tertiary)'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        <strong>{c.name}</strong> ({c.mobile})
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
              {editingCustomer && (
                <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={cancelEdit}>
                  {t.cancel}
                </button>
              )}
              <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={loading}>
                {loading ? t.loading : (editingCustomer ? t.updateBtn : t.registerBtn)}
              </button>
            </div>
          </form>
        </div>

        {/* Customers List */}
        <div className="card table-card" style={{ margin: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="card-title" style={{ margin: 0 }}><Users size={20} className="brand-icon" /> {t.customerDirectory}</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => { setSearchQuery(''); setCurrentPage(1); fetchCustomers(1, false, ''); }} disabled={listLoading}>
                {listLoading ? <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} /> : t.refresh}
              </button>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="form-control"
                placeholder={lang === 'ta' ? 'பெயர், மொபைல், கடன் எண், ஆதார் அல்லது குறியீடு...' : 'Search by name, mobile, loan no, aadhaar or code...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setCurrentPage(1);
                    fetchCustomers({ page: 1, search: searchQuery });
                  }
                }}
                style={{ fontSize: '0.85rem', height: '32px', flex: 1, minWidth: '180px' }}
              />
              <select
                className="form-control"
                value={nomineeFilter}
                onChange={(e) => handleNomineeFilterChange(e.target.value)}
                style={{ fontSize: '0.85rem', height: '32px', width: 'auto', minWidth: '140px' }}
              >
                <option value="all">{t.all || 'All'} (Nominee)</option>
                <option value="with">{lang === 'ta' ? 'வாரிசுதாரருடன்' : 'With Nominee'}</option>
                <option value="without">{lang === 'ta' ? 'வாரிசுதாரர் இன்றி' : 'Without Nominee'}</option>
              </select>
              <button 
                type="button" 
                className="btn btn-primary btn-sm" 
                onClick={() => {
                  setCurrentPage(1);
                  fetchCustomers({ page: 1, search: searchQuery });
                }}
                style={{ height: '36px', padding: '0 1rem' }}
              >
                {lang === 'ta' ? 'தேடு' : 'Search'}
              </button>
            </div>
          </div>

          <div className="table-wrapper" onScroll={handleTableScroll}>
            <table className="table">
              <thead>
                <tr>
                  <SortableHeader
                    label={t.code}
                    field="customer_code"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label={t.fullName}
                    field="name"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label={t.mobileNumber}
                    field="mobile"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label={t.aadhaarNumber || 'ஆதார் எண்'}
                    field="aadhaar_number"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <th style={{ textAlign: 'right' }}>{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                      {t.noCustomerRecords}
                    </td>
                  </tr>
                ) : (
                  paginatedCustomers.map((cust) => (
                    <tr key={cust.id}>
                      <td>
                        <span className="badge badge-info">{cust.customer_code}</span>
                        {cust.active_loan_codes && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--primary)', marginTop: '3px', fontWeight: 600 }}>
                            💳 {cust.active_loan_codes}
                          </div>
                        )}
                      </td>
                      <td>
                        <strong>{cust.name}</strong>

                        {cust.nominee_name && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {t.nominee}: {cust.nominee_name}{cust.nominee_mobile ? ` (${cust.nominee_mobile})` : ''}
                          </div>
                        )}
                      </td>
                      <td>{cust.mobile}</td>
                      <td>{cust.aadhaar_number || '-'}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '5px 8px', marginRight: '6px' }}
                          onClick={() => startEdit(cust)}
                          title={t.edit}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          style={{ padding: '5px 8px' }}
                          onClick={() => openDeleteConfirm(cust)}
                          title={t.delete}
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

          {/* List Status Info */}
          {totalItems > 0 && (
            <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                {lang === 'ta'
                  ? `${totalItems} பதிவுகளில் 1 முதல் ${customers.length} வரை காட்டுகிறது`
                  : `Showing 1 to ${customers.length} of ${totalItems} entries`}
              </div>
            </div>
          )}
        </div>

        {/* Delete Confirmation Modal */}
        {showDeleteModal && deletingCustomer && (
          <div className="modal-overlay" style={{ zIndex: 300 }}>
            <div className="modal-content" style={{ maxWidth: '500px' }}>
              <div className="modal-header">
                <h3 className="modal-title" style={{ color: 'var(--danger)' }}>{t.confirmDeleteCustomer}</h3>
                <button className="modal-close" onClick={() => setShowDeleteModal(false)}>×</button>
              </div>
              <div className="modal-body" style={{ padding: '1.25rem' }}>
                <p>
                  {lang === 'ta' ? (
                    <>வாடிக்கையாளர் <strong>{deletingCustomer.name} ({deletingCustomer.customer_code})</strong> {t.confirmDeleteText}</>
                  ) : (
                    <>{t.confirmDeleteText} <strong>{deletingCustomer.name} ({deletingCustomer.customer_code})</strong>?</>
                  )}
                </p>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                  {t.confirmDeleteType}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ background: 'var(--danger)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                    onClick={() => handleDeleteSubmit(false)}
                  >
                    <div style={{ fontWeight: 600 }}>{t.deleteOnlyCustomer}</div>
                    <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>{t.deleteOnlyCustomerText}</div>
                  </button>

                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ background: 'linear-gradient(135deg, var(--danger), #be123c)', borderColor: 'var(--danger)', textAlign: 'left', padding: '0.75rem 1rem' }}
                    onClick={() => handleDeleteSubmit(true)}
                  >
                    <div style={{ fontWeight: 600 }}>{t.deleteWithLoans}</div>
                    <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>{t.deleteWithLoansText}</div>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ marginTop: '0.5rem', height: '40px' }}
                    onClick={() => setShowDeleteModal(false)}
                  >
                    {t.cancel}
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
