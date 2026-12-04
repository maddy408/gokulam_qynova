import React, { useState, useEffect, useRef, useMemo } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { UserCheck, Users, Search, RefreshCw, ChevronDown, ChevronRight, ShieldCheck, UserPlus, Pencil, Trash2, X, CheckCircle2, Receipt } from 'lucide-react';
import { SortableHeader, sortTableData } from '../utils/tableUtils';
import { useTableSelection } from '../hooks/useTableSelection';
import { TableSelectionSummary, SelectAllCheckbox, RowCheckbox } from '../components/TableSelectionSummary';

export default function NomineePage({ onCollectLoan }) {
  const { lang, t } = useLanguage();

  const [nominees, setNominees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [summary, setSummary] = useState({ totalNominees: 0, totalLinkedCustomers: 0 });

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('linked_customer_count');
  const [sortOrder, setSortOrder] = useState('desc');

  // Pagination & Infinite Scroll State
  const [currentPage, setCurrentPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize] = useState(20);

  // Expanded Nominee & Customer Accordion state
  const [selectedNominee, setSelectedNominee] = useState(null);
  const [expandedCustomerKey, setExpandedCustomerKey] = useState(null);
  const [linkedCustomers, setLinkedCustomers] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  // Modal 1: Add Linked Customer State
  const [showAddLinkedModal, setShowAddLinkedModal] = useState(false);
  const [linkedForm, setLinkedForm] = useState({ name: '', mobile: '', aadhaar_number: '', address: '' });
  const [linkedFormLoading, setLinkedFormLoading] = useState(false);
  const [linkedFormError, setLinkedFormError] = useState('');

  // Modal 2: Edit Linked Customer State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editingRecordGroup, setEditingRecordGroup] = useState([]);
  const [editForm, setEditForm] = useState({ name: '', mobile: '', aadhaar_number: '', address: '' });
  const [editFormLoading, setEditFormLoading] = useState(false);
  const [editFormError, setEditFormError] = useState('');

  // Modal 3: Delete Linked Customer State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState(null);
  const [deletingRecordGroup, setDeletingRecordGroup] = useState([]);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const sortedNominees = sortTableData(nominees, sortField, sortOrder);

  const groupedLinkedCustomers = useMemo(() => {
    const norm = (val) => String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const map = new Map();

    for (const cust of linkedCustomers) {
      const key = `${norm(cust.customer_name || cust.name)}|${norm(cust.mobile)}|${norm(cust.address)}`;
      const loanCodes = cust.active_loan_codes
        ? String(cust.active_loan_codes).split(',').map(s => s.trim()).filter(Boolean)
        : [];
      const loanAmt = parseFloat(cust.total_loan_amount || 0);
      const taggedLoans = (Array.isArray(cust.loans) ? cust.loans : []).map(loan => ({
        ...loan,
        owner_customer_code: cust.customer_code
      }));

      if (!map.has(key)) {
        map.set(key, {
          ...cust,
          group_key: `${key}|${cust.id}`,
          customer_codes: cust.customer_code ? [cust.customer_code] : [],
          active_loan_codes_list: [...loanCodes],
          active_loan_codes: loanCodes.join(', '),
          total_loan_amount: loanAmt,
          loans: taggedLoans,
          original_records: [cust]
        });
      } else {
        const existing = map.get(key);
        existing.original_records.push(cust);
        if (cust.customer_code && !existing.customer_codes.includes(cust.customer_code)) {
          existing.customer_codes.push(cust.customer_code);
        }
        for (const lc of loanCodes) {
          if (!existing.active_loan_codes_list.includes(lc)) {
            existing.active_loan_codes_list.push(lc);
          }
        }
        existing.active_loan_codes = existing.active_loan_codes_list.join(', ');
        existing.total_loan_amount += loanAmt;
        existing.loans.push(...taggedLoans);
        if (!existing.aadhaar_number && cust.aadhaar_number) {
          existing.aadhaar_number = cust.aadhaar_number;
        }
      }
    }

    return Array.from(map.values());
  }, [linkedCustomers]);

  const nomineeSelection = useTableSelection({
    rows: sortedNominees,
    getRowKey: (nom) => String(nom.nominee_key),
    resetTrigger: `${searchQuery}|${sortField}|${sortOrder}`,
  });

  const linkedCustomerSelection = useTableSelection({
    rows: groupedLinkedCustomers,
    getRowKey: (cust) => String(cust.group_key || cust.id),
    getAmount: (cust) => cust.total_loan_amount || 0,
    resetTrigger: selectedNominee ? String(selectedNominee.nominee_key) : '',
  });

  const fetchNominees = async (overrideParams = {}) => {
    setLoading(true);
    setError('');
    const p = overrideParams.page !== undefined ? overrideParams.page : currentPage;
    if (p === 1) {
      nomineeSelection.clearSelection();
    }
    const s = overrideParams.search !== undefined ? overrideParams.search : searchQuery;

    try {
      const res = await api.getNominees({
        page: p,
        limit: pageSize,
        search: s
      });
      const fetchedData = res.data || (Array.isArray(res) ? res : []);
      
      setNominees(prev => {
        if (p === 1) return fetchedData;
        const existingKeys = new Set(prev.map(c => c.nominee_key));
        const newItems = fetchedData.filter(c => !existingKeys.has(c.nominee_key));
        return [...prev, ...newItems];
      });

      const totalCount = res.total !== undefined ? res.total : (Array.isArray(res) ? res.length : fetchedData.length);
      setTotalItems(totalCount);

      if (res.summary) {
        setSummary(res.summary);
      } else if (p === 1) {
        setSummary({
          totalNominees: totalCount,
          totalLinkedCustomers: fetchedData.reduce((acc, curr) => acc + (parseInt(curr.linked_customer_count) || 0), 0)
        });
      }
    } catch (err) {
      console.error('Fetch nominees error:', err);
      setError(err.message || (lang === 'ta' ? 'வாடிக்கையாளர்களைப் பெறுவதில் பிழை ஏற்பட்டது.' : 'Error loading customers directory.'));
    } finally {
      setLoading(false);
    }
  };

  const handleTableScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 60) {
      if (!loading && nominees.length < totalItems) {
        const nextPage = currentPage + 1;
        setCurrentPage(nextPage);
      }
    }
  };

  useEffect(() => {
    fetchNominees({ page: 1 });
  }, []);

  useEffect(() => {
    if (currentPage > 1) {
      fetchNominees({ page: currentPage });
    }
  }, [currentPage]);

  const handleSearchSubmit = (e) => {
    if (e) e.preventDefault();
    setCurrentPage(1);
    fetchNominees({ page: 1 });
  };

  const fetchNomineeCustomers = async (nominee) => {
    if (!nominee) return;
    setDetailsLoading(true);
    setDetailsError('');
    setLinkedCustomers([]);

    try {
      const params = Array.isArray(nominee.nominee_ids) && nominee.nominee_ids.length > 0
        ? { nominee_ids: nominee.nominee_ids.join(','), ...(nominee.nominee_name ? { nominee_name: nominee.nominee_name } : {}) }
        : nominee.nominee_id
          ? { nominee_id: nominee.nominee_id, ...(nominee.nominee_name ? { nominee_name: nominee.nominee_name } : {}) }
          : { nominee_name: nominee.nominee_name };

      const res = await api.getNomineeCustomers(params);
      setLinkedCustomers(res.data || []);
    } catch (err) {
      console.error('Fetch nominee customers error:', err);
      setDetailsError(err.message || (lang === 'ta' ? 'இணைக்கப்பட்ட வாடிக்கையாளர்களைப் பெறுவதில் பிழை.' : 'Error loading linked customers.'));
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleSelectNominee = async (nominee) => {
    if (selectedNominee && selectedNominee.nominee_key === nominee.nominee_key) {
      setSelectedNominee(null);
      setExpandedCustomerKey(null);
      setLinkedCustomers([]);
      setDetailsError('');
      return;
    }

    setSelectedNominee(nominee);
    setExpandedCustomerKey(null);
    await fetchNomineeCustomers(nominee);
  };

  const handleToggleCustomer = (custKey) => {
    setExpandedCustomerKey(prev => (prev === custKey ? null : custKey));
  };

  const formatLoanStatus = (status) => {
    const s = String(status || 'active').toLowerCase();
    if (s === 'completed') {
      return { label: lang === 'ta' ? 'முடிந்தது' : 'Completed', badgeClass: 'badge-success' };
    }
    if (s === 'foreclosed') {
      return { label: lang === 'ta' ? 'முன்கூட்டியே முடித்தது' : 'Foreclosed', badgeClass: 'badge-warning' };
    }
    return { label: lang === 'ta' ? 'செயலில்' : 'Active', badgeClass: 'badge-primary' };
  };

  // Create Normal Customer Under Selected Person
  const handleCreateLinkedCustomer = async (e) => {
    e.preventDefault();
    setLinkedFormError('');
    if (!linkedForm.name.trim()) {
      setLinkedFormError(lang === 'ta' ? 'பெயர் கட்டாயமானது' : 'Name is required');
      return;
    }

    if (!selectedNominee) return;

    setLinkedFormLoading(true);
    try {
      await api.createCustomer({
        name: linkedForm.name.trim(),
        mobile: linkedForm.mobile.trim(),
        aadhaar_number: linkedForm.aadhaar_number.trim() || null,
        address: linkedForm.address.trim() || null,
        customer_type: 'normal',
        nominee_id: selectedNominee.nominee_id || null,
        nominee_name: selectedNominee.nominee_name || null
      });

      setSuccessMsg(lang === 'ta' ? `வாடிக்கையாளர் "${linkedForm.name}" ${selectedNominee.nominee_name}-க்கு கீழ் சேர்க்கப்பட்டார்.` : `Customer "${linkedForm.name}" added under ${selectedNominee.nominee_name}.`);
      setShowAddLinkedModal(false);
      setLinkedForm({ name: '', mobile: '', aadhaar_number: '', address: '' });
      
      // Refresh list & summary while keeping nominee expanded
      await fetchNomineeCustomers(selectedNominee);
      setCurrentPage(1);
      fetchNominees({ page: 1 });
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      setLinkedFormError(err.message || (lang === 'ta' ? 'சேர்ப்பதில் பிழை ஏற்பட்டது' : 'Failed to create customer'));
    } finally {
      setLinkedFormLoading(false);
    }
  };

  // Open Edit Linked Customer Modal
  const openEditLinkedCustomer = (cust) => {
    const records = Array.isArray(cust.original_records) && cust.original_records.length > 0
      ? cust.original_records
      : [cust];
    const target = records[0];
    setEditingRecordGroup(records);
    setEditingCustomer(target);
    setEditForm({
      name: target.customer_name || target.name || '',
      mobile: target.mobile || '',
      aadhaar_number: target.aadhaar_number || '',
      address: target.address || ''
    });
    setEditFormError('');
    setShowEditModal(true);
  };

  // Submit Update for Linked Customer
  const handleUpdateLinkedCustomer = async (e) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setEditFormError('');

    if (!editForm.name.trim()) {
      setEditFormError(lang === 'ta' ? 'பெயர் கட்டாயமானது' : 'Name is required');
      return;
    }

    setEditFormLoading(true);
    try {
      await api.updateCustomer(editingCustomer.id, {
        name: editForm.name.trim(),
        mobile: editForm.mobile.trim(),
        aadhaar_number: editForm.aadhaar_number.trim() || null,
        address: editForm.address.trim() || null,
        customer_type: editingCustomer.customer_type || 'normal',
        nominee_id: editingCustomer.nominee_id || (selectedNominee ? (selectedNominee.nominee_id || null) : null),
        nominee_name: editingCustomer.nominee_name || (selectedNominee ? (selectedNominee.nominee_name || null) : null)
      });

      setSuccessMsg(lang === 'ta' ? `வாடிக்கையாளர் "${editForm.name}" விவரங்கள் புதுப்பிக்கப்பட்டன.` : `Customer "${editForm.name}" updated successfully.`);
      setShowEditModal(false);
      setEditingCustomer(null);

      // Refresh list while keeping nominee expanded
      if (selectedNominee) {
        await fetchNomineeCustomers(selectedNominee);
      }
      setCurrentPage(1);
      fetchNominees({ page: 1 });
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      setEditFormError(err.message || (lang === 'ta' ? 'புதுப்பிப்பதில் பிழை ஏற்பட்டது' : 'Failed to update customer'));
    } finally {
      setEditFormLoading(false);
    }
  };

  // Open Delete Linked Customer Confirm Modal
  const openDeleteLinkedCustomer = (cust) => {
    const records = Array.isArray(cust.original_records) && cust.original_records.length > 0
      ? cust.original_records
      : [cust];
    setDeletingRecordGroup(records);
    setDeletingCustomer(records[0]);
    setShowDeleteModal(true);
  };

  // Submit Delete Linked Customer
  const handleDeleteLinkedCustomer = async (cascade = false) => {
    if (!deletingCustomer) return;
    setDeleteLoading(true);
    try {
      await api.deleteCustomer(deletingCustomer.id, cascade);
      setSuccessMsg(lang === 'ta' ? `வாடிக்கையாளர் நீக்கப்பட்டார்.` : `Customer deleted successfully.`);
      setShowDeleteModal(false);
      setDeletingCustomer(null);

      // Refresh list while keeping nominee expanded
      if (selectedNominee) {
        await fetchNomineeCustomers(selectedNominee);
      }
      setCurrentPage(1);
      fetchNominees({ page: 1 });
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      setError(err.message || (lang === 'ta' ? 'நீக்குவதில் பிழை ஏற்பட்டது' : 'Failed to delete customer'));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // removed duplicate sortedNominees declaration

  return (
    <div className="page-fixed-shell">
      {/* Page Header */}
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
          <UserCheck className="brand-icon" size={28} />
          {lang === 'ta' ? 'வாடிக்கையாளர்கள் & வாரிசுதாரர்கள் அடைவு' : 'Customers & Nominees Directory'}
        </h1>
        <button className="btn btn-secondary btn-sm" onClick={() => { setCurrentPage(1); fetchNominees({ page: 1 }); }} disabled={loading} style={{ gap: '0.4rem' }}>
          <RefreshCw size={16} className={loading ? 'spin-icon' : ''} /> {t.refresh}
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {successMsg && <div className="alert alert-success" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><CheckCircle2 size={18} /> {successMsg}</div>}

      {/* Dashboard Summary Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '0.5rem',
        marginBottom: '0.5rem'
      }}>
        <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            {lang === 'ta' ? 'மொத்த வாடிக்கையாளர்கள்' : 'Total Customers'}
          </span>
          <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>{summary.totalNominees || 0}</strong>
        </div>
        <div className="card" style={{ padding: '0.45rem 0.75rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            {lang === 'ta' ? 'இணைக்கப்பட்ட வாடிக்கையாளர்கள்' : 'Total Linked Customers'}
          </span>
          <strong style={{ fontSize: '1.15rem', color: 'var(--success)' }}>{summary.totalLinkedCustomers || 0}</strong>
        </div>
      </div>

      {/* Full Width Main Directory List with Nested Accordion */}
      <div className="card table-card" style={{ margin: 0, padding: '0.65rem 0.8rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              <Users size={18} className="brand-icon" /> {lang === 'ta' ? 'வாடிக்கையாளர்கள் பட்டியல்' : 'Customers List'}
            </h3>
            <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: '0.5rem', flex: 1, maxWidth: '400px' }}>
              <input
                type="text"
                className="form-control"
                placeholder={lang === 'ta' ? 'பெயர், மொபைல் அல்லது குறியீடு மூலம் தேடுக...' : 'Search by name, mobile, or code...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ fontSize: '0.85rem' }}
              />
              <button type="submit" className="btn btn-primary btn-sm" style={{ padding: '0 1rem' }}>
                <Search size={16} />
              </button>
            </form>
          </div>

          <TableSelectionSummary
            selectedCount={nomineeSelection.selectedCount}
            showAmount={false}
            onClear={nomineeSelection.clearSelection}
          />
          <div
            className="table-wrapper"
            onScroll={handleTableScroll}
          >
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                    <SelectAllCheckbox
                      checked={nomineeSelection.allDisplayedSelected}
                      indeterminate={nomineeSelection.someDisplayedSelected}
                      disabled={sortedNominees.length === 0}
                      onChange={nomineeSelection.toggleAll}
                    />
                  </th>
                  <th style={{ width: '60px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                  <SortableHeader
                    label={lang === 'ta' ? 'வாடிக்கையாளர் பெயர்' : 'Customer Name'}
                    field="nominee_name"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label={t.mobileNumber}
                    field="nominee_mobile"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label={lang === 'ta' ? 'இணைக்கப்பட்ட வாடிக்கையாளர்கள்' : 'Linked Customers Count'}
                    field="linked_customer_count"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={handleSort}
                  />
                  <th style={{ textAlign: 'right' }}>{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {sortedNominees.length === 0 && loading ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                      <RefreshCw size={20} className="spin-icon" /> {t.loading}
                    </td>
                  </tr>
                ) : sortedNominees.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                      {lang === 'ta' ? 'வாடிக்கையாளர் பதிவுகள் எதுவுமில்லை' : 'No customer records found'}
                    </td>
                  </tr>
                ) : (
                  sortedNominees.map((nom, idx) => {
                    const isExpanded = selectedNominee && selectedNominee.nominee_key === nom.nominee_key;

                    return (
                      <React.Fragment key={nom.nominee_key}>
                        <tr
                          onClick={() => handleSelectNominee(nom)}
                          style={{
                            cursor: 'pointer',
                            backgroundColor: isExpanded ? 'var(--bg-tertiary)' : 'transparent'
                          }}
                        >
                          <td className="no-print" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                            <RowCheckbox
                              checked={nomineeSelection.isSelected(nom, idx)}
                              onChange={(checked) => nomineeSelection.toggleRow(nom, idx, checked)}
                              ariaLabel={`Select ${nom.nominee_name || `row ${idx + 1}`}`}
                            />
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{idx + 1}</td>
                          <td>
                            <strong>{nom.nominee_name}</strong>
                            {nom.nominee_customer_code && (
                              <span className="badge badge-info" style={{ marginLeft: '8px', fontSize: '0.7rem' }}>
                                {nom.nominee_customer_code}
                              </span>
                            )}
                          </td>
                          <td>{nom.nominee_mobile || '-'}</td>
                          <td>
                            {nom.linked_customer_count > 0 ? (
                              <span className="badge badge-primary" style={{ fontSize: '0.8rem', padding: '0.25rem 0.6rem' }}>
                                {nom.linked_customer_count} {lang === 'ta' ? 'வாடிக்கையாளர்கள்' : 'Customers'}
                              </span>
                            ) : (
                              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>0</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleSelectNominee(nom)}
                              style={{ gap: '0.35rem' }}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              {isExpanded
                                ? (lang === 'ta' ? 'வாடிக்கையாளர்களை மறை' : 'Hide Customers')
                                : (lang === 'ta' ? 'வாடிக்கையாளர்களைக் காண்' : 'View Customers')}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="expanded-nominee-row">
                            <td colSpan="6" style={{ padding: '1rem', backgroundColor: 'var(--bg-secondary)', borderTop: 'none' }}>
                              <div style={{ borderLeft: '4px solid var(--primary)', paddingLeft: '1rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                                  <div>
                                    <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem' }}>
                                      <ShieldCheck size={18} className="brand-icon" />
                                      <strong>{nom.nominee_name}</strong>
                                      {nom.nominee_customer_code && (
                                        <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>{nom.nominee_customer_code}</span>
                                      )}
                                    </h4>
                                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                      {lang === 'ta' ? 'இவருக்குக் கீழ் உள்ள வாடிக்கையாளர்கள் (கடன்களைக் காண வாடிக்கையாளரைக் கிளிக் செய்க)' : 'Linked customers under this person (click a customer to view loan details)'}
                                      {nom.nominee_mobile && ` | ${t.mobileNumber}: ${nom.nominee_mobile}`}
                                    </div>
                                  </div>

                                  <button
                                    className="btn btn-primary btn-sm"
                                    onClick={() => {
                                      setLinkedForm({ name: '', mobile: '', aadhaar_number: '', address: '' });
                                      setLinkedFormError('');
                                      setShowAddLinkedModal(true);
                                    }}
                                    style={{ gap: '0.4rem', fontWeight: 600 }}
                                  >
                                    <UserPlus size={15} /> {lang === 'ta' ? 'இவருக்கு கீழ் வாடிக்கையாளர் சேர்' : 'Add Customer Under This Person'}
                                  </button>
                                </div>

                                {detailsError && <div className="alert alert-danger">{detailsError}</div>}

                                <TableSelectionSummary
                                  selectedCount={linkedCustomerSelection.selectedCount}
                                  totalAmount={linkedCustomerSelection.selectedTotalAmount}
                                  amountLabel={lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட மொத்த கடன் தொகை:' : 'Selected Total Loan Amount:'}
                                  onClear={linkedCustomerSelection.clearSelection}
                                />

                                <div className="table-wrapper" style={{ margin: 0 }}>
                                  <table className="table">
                                    <thead>
                                      <tr>
                                        <th style={{ width: '40px', textAlign: 'center' }} className="no-print">
                                          <SelectAllCheckbox
                                            checked={linkedCustomerSelection.allDisplayedSelected}
                                            indeterminate={linkedCustomerSelection.someDisplayedSelected}
                                            disabled={groupedLinkedCustomers.length === 0}
                                            onChange={linkedCustomerSelection.toggleAll}
                                          />
                                        </th>
                                        <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                                        <th>{lang === 'ta' ? 'வாடிக்கையாளர் குறியீடு' : 'Customer Code'}</th>
                                        <th>{t.fullName}</th>
                                        <th>{t.mobileNumber}</th>
                                        <th>{t.aadhaarNumber || 'ஆதார் எண்'}</th>
                                        <th>{t.address}</th>
                                        <th>{lang === 'ta' ? 'கடன்கள்' : 'Loans'}</th>
                                        <th style={{ textAlign: 'right' }}>{t.actions}</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {detailsLoading ? (
                                        <tr>
                                          <td colSpan="9" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                                            <RefreshCw size={18} className="spin-icon" /> {t.loading}
                                          </td>
                                        </tr>
                                      ) : groupedLinkedCustomers.length === 0 ? (
                                        <tr>
                                          <td colSpan="9" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                                            {lang === 'ta' ? 'இணைக்கப்பட்ட வாடிக்கையாளர்கள் எவரும் இல்லை' : 'No linked customers found under this person.'}
                                          </td>
                                        </tr>
                                      ) : (
                                        groupedLinkedCustomers.map((cust, cIdx) => {
                                          const custKey = cust.group_key || String(cust.id);
                                          const isCustExpanded = expandedCustomerKey === custKey;
                                          const loansList = Array.isArray(cust.loans) ? cust.loans : [];

                                          return (
                                            <React.Fragment key={custKey}>
                                              <tr
                                                onClick={() => handleToggleCustomer(custKey)}
                                                style={{
                                                  cursor: 'pointer',
                                                  backgroundColor: isCustExpanded ? 'var(--bg-tertiary)' : 'transparent'
                                                }}
                                              >
                                                <td className="no-print" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                                                  <RowCheckbox
                                                    checked={linkedCustomerSelection.isSelected(cust, cIdx)}
                                                    onChange={(checked) => linkedCustomerSelection.toggleRow(cust, cIdx, checked)}
                                                    ariaLabel={`Select ${cust.customer_name || cust.name || `customer ${cIdx + 1}`}`}
                                                  />
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{cIdx + 1}</td>
                                                <td>
                                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                    {(cust.customer_codes && cust.customer_codes.length > 0 ? cust.customer_codes : [cust.customer_code]).map(code => (
                                                      <span key={code} className="badge badge-info">{code}</span>
                                                    ))}
                                                  </div>
                                                </td>
                                                <td>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                    {isCustExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                    <strong>{cust.customer_name || cust.name}</strong>
                                                  </div>
                                                </td>
                                                <td>{cust.mobile || '-'}</td>
                                                <td>{cust.aadhaar_number || '-'}</td>
                                                <td style={{ fontSize: '0.8rem', maxWidth: '200px' }}>{cust.address || '-'}</td>
                                                <td>
                                                  {loansList.length > 0 ? (
                                                    <div>
                                                      <span className="badge badge-primary" style={{ fontSize: '0.75rem' }}>
                                                        {loansList.length} {lang === 'ta' ? 'கடன்கள்' : (loansList.length === 1 ? 'Loan' : 'Loans')}
                                                      </span>
                                                      <div style={{ fontSize: '0.75rem', color: 'var(--success)', fontWeight: 600, marginTop: '2px' }}>
                                                        ₹{(cust.total_loan_amount || 0).toLocaleString('en-IN')}
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>0</span>
                                                  )}
                                                </td>
                                                <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                                                  <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'flex-end' }}>
                                                    <button
                                                      className="btn btn-secondary btn-sm"
                                                      onClick={() => openEditLinkedCustomer(cust)}
                                                      title={t.edit}
                                                      style={{ padding: '0.25rem 0.45rem' }}
                                                    >
                                                      <Pencil size={14} />
                                                    </button>
                                                    <button
                                                      className="btn btn-danger btn-sm"
                                                      onClick={() => openDeleteLinkedCustomer(cust)}
                                                      title={t.delete}
                                                      style={{ padding: '0.25rem 0.45rem' }}
                                                    >
                                                      <Trash2 size={14} />
                                                    </button>
                                                  </div>
                                                </td>
                                              </tr>

                                              {isCustExpanded && (
                                                <tr className="expanded-customer-loans-row">
                                                  <td colSpan="9" style={{ padding: '0.75rem 1rem 0.75rem 2.25rem', backgroundColor: 'var(--bg-tertiary)' }}>
                                                    {loansList.length === 0 ? (
                                                      <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>
                                                        {lang === 'ta' ? 'இந்த வாடிக்கையாளருக்கு கடன் பதிவுகள் எதுவுமில்லை.' : 'No loan records found for this customer.'}
                                                      </div>
                                                    ) : (
                                                      <div className="table-wrapper" style={{ margin: 0 }}>
                                                        <table className="table" style={{ fontSize: '0.85rem', marginBottom: 0 }}>
                                                          <thead>
                                                            <tr>
                                                              <th>{lang === 'ta' ? 'கடன் குறியீடு' : 'Loan Code'}</th>
                                                              {cust.customer_codes && cust.customer_codes.length > 1 && (
                                                                <th>{lang === 'ta' ? 'வாடிக்கையாளர் குறியீடு' : 'Customer Code'}</th>
                                                              )}
                                                              <th>{lang === 'ta' ? 'வகை' : 'Type'}</th>
                                                              <th>{lang === 'ta' ? 'தொடக்க தேதி' : 'Start Date'}</th>
                                                              <th>{lang === 'ta' ? 'கடன் தொகை' : 'Loan Amount'}</th>
                                                              <th>{lang === 'ta' ? 'நிலை' : 'Status'}</th>
                                                              <th>{lang === 'ta' ? 'செலுத்தியது' : 'Paid'}</th>
                                                              <th>{lang === 'ta' ? 'நிலுவைத் தொகை' : 'Outstanding Balance'}</th>
                                                            </tr>
                                                          </thead>
                                                          <tbody>
                                                            {loansList.map((loan) => {
                                                              const statusMeta = formatLoanStatus(loan.status);
                                                              return (
                                                                <tr key={loan.id}>
                                                                  <td>
                                                                    <span className="badge badge-primary">💳 {loan.loan_code}</span>
                                                                  </td>
                                                                  {cust.customer_codes && cust.customer_codes.length > 1 && (
                                                                    <td>
                                                                      <span className="badge badge-info">{loan.owner_customer_code || '-'}</span>
                                                                    </td>
                                                                  )}
                                                                  <td style={{ textTransform: 'capitalize' }}>{loan.loan_type || '-'}</td>
                                                                  <td>{loan.start_date ? String(loan.start_date).split('T')[0] : '-'}</td>
                                                                  <td style={{ fontWeight: 600 }}>
                                                                    ₹{parseFloat(loan.loan_amount || 0).toLocaleString('en-IN')}
                                                                  </td>
                                                                  <td>
                                                                    <span className={`badge ${statusMeta.badgeClass}`}>
                                                                      {statusMeta.label}
                                                                    </span>
                                                                  </td>
                                                                  <td style={{ color: 'var(--success)', fontWeight: 600 }}>
                                                                    {loan.has_schedules
                                                                      ? `₹${parseFloat(loan.total_paid || 0).toLocaleString('en-IN')}`
                                                                      : '-'}
                                                                  </td>
                                                                  <td style={{ fontWeight: 700, color: loan.outstanding_balance > 0 ? 'var(--warning)' : 'var(--success)' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                                      <span>
                                                                        {loan.has_schedules ? (
                                                                          `₹${parseFloat(loan.outstanding_balance || 0).toLocaleString('en-IN')}`
                                                                        ) : loan.outstanding_balance === 0 ? (
                                                                          '₹0'
                                                                        ) : (
                                                                          <span className="badge badge-secondary" style={{ fontSize: '0.75rem' }}>
                                                                            {lang === 'ta' ? 'அட்டவணை இல்லை' : 'No schedule'}
                                                                          </span>
                                                                        )}
                                                                      </span>
                                                                      {onCollectLoan && loan.id && (
                                                                        <button
                                                                          type="button"
                                                                          className="btn btn-success btn-sm"
                                                                          style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}
                                                                          onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onCollectLoan(loan);
                                                                          }}
                                                                          title={lang === 'ta' ? `${loan.loan_code} வசூல் பக்கத்திற்குச் செல்லவும்` : `Collect payment for ${loan.loan_code}`}
                                                                        >
                                                                          <Receipt size={12} />
                                                                          {lang === 'ta' ? 'வசூல்' : 'Collect'}
                                                                        </button>
                                                                      )}
                                                                    </div>
                                                                  </td>
                                                                </tr>
                                                              );
                                                            })}
                                                          </tbody>
                                                        </table>
                                                      </div>
                                                    )}
                                                  </td>
                                                </tr>
                                              )}
                                            </React.Fragment>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
                {loading && sortedNominees.length > 0 && (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
                      <RefreshCw size={18} className="spin-icon" /> {t.loading}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
            {lang === 'ta'
              ? `காண்பிக்கப்படுவது ${sortedNominees.length} / ${totalItems} பதிவுகள் (மேலும் காண கீழே உருட்டவும்)`
              : `Showing ${sortedNominees.length} of ${totalItems} entries (Scroll down to load more)`}
          </div>
        </div>

      {/* Modal 1: Create Normal Customer under Selected Person */}
      {showAddLinkedModal && selectedNominee && (
        <div className="modal-backdrop" style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '500px', margin: '1rem', padding: '1.5rem', position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <UserPlus className="brand-icon" size={22} />
                {lang === 'ta' ? `${selectedNominee.nominee_name}-க்கு கீழ் புதிய வாடிக்கையாளர்` : `Add Customer under ${selectedNominee.nominee_name}`}
              </h3>
              <button onClick={() => setShowAddLinkedModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {linkedFormError && <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>{linkedFormError}</div>}

            <form onSubmit={handleCreateLinkedCustomer} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {lang === 'ta' ? 'அறிமுகப்படுத்தியவர் / வாரிசுதாரர்' : 'Parent / Nominee Person'}
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={`${selectedNominee.nominee_name} ${selectedNominee.nominee_mobile ? `(${selectedNominee.nominee_mobile})` : ''}`}
                  disabled
                  style={{ backgroundColor: 'var(--bg-tertiary)', fontWeight: 600 }}
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.fullName} <span style={{ color: 'red' }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderName}
                  value={linkedForm.name}
                  onChange={(e) => setLinkedForm({ ...linkedForm, name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.mobileNumber}
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderMobile}
                  value={linkedForm.mobile}
                  onChange={(e) => setLinkedForm({ ...linkedForm, mobile: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.aadhaarNumber}
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderAadhaar}
                  value={linkedForm.aadhaar_number}
                  onChange={(e) => setLinkedForm({ ...linkedForm, aadhaar_number: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.address}
                </label>
                <textarea
                  className="form-control"
                  rows="2"
                  placeholder={t.placeholderAddress}
                  value={linkedForm.address}
                  onChange={(e) => setLinkedForm({ ...linkedForm, address: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddLinkedModal(false)} disabled={linkedFormLoading}>
                  {t.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={linkedFormLoading}>
                  {linkedFormLoading ? t.loading : (lang === 'ta' ? 'பதிவு செய்' : 'Register')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Edit Linked Customer */}
      {showEditModal && editingCustomer && (
        <div className="modal-backdrop" style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '500px', margin: '1rem', padding: '1.5rem', position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Pencil className="brand-icon" size={20} />
                {lang === 'ta' ? 'வாடிக்கையாளர் விவரங்களைத் திருத்து' : 'Edit Customer Details'}
              </h3>
              <button onClick={() => setShowEditModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {editFormError && <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>{editFormError}</div>}

            <form onSubmit={handleUpdateLinkedCustomer} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {editingRecordGroup.length > 1 && (
                <div>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                    {lang === 'ta' ? 'திருத்த வேண்டிய பதிவைத் தேர்ந்தெடுக்கவும்' : 'Select Original Customer Record'}
                  </label>
                  <select
                    className="form-control"
                    value={editingCustomer.id}
                    onChange={(e) => {
                      const chosen = editingRecordGroup.find(r => String(r.id) === e.target.value);
                      if (chosen) {
                        setEditingCustomer(chosen);
                        setEditForm({
                          name: chosen.customer_name || chosen.name || '',
                          mobile: chosen.mobile || '',
                          aadhaar_number: chosen.aadhaar_number || '',
                          address: chosen.address || ''
                        });
                      }
                    }}
                  >
                    {editingRecordGroup.map(rec => (
                      <option key={rec.id} value={rec.id}>
                        {rec.customer_code}{rec.active_loan_codes ? ` — Loans: ${rec.active_loan_codes}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.fullName} <span style={{ color: 'red' }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderName}
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.mobileNumber}
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderMobile}
                  value={editForm.mobile}
                  onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.aadhaarNumber}
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t.placeholderAadhaar}
                  value={editForm.aadhaar_number}
                  onChange={(e) => setEditForm({ ...editForm, aadhaar_number: e.target.value })}
                />
              </div>

              <div>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {t.address}
                </label>
                <textarea
                  className="form-control"
                  rows="2"
                  placeholder={t.placeholderAddress}
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditModal(false)} disabled={editFormLoading}>
                  {t.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={editFormLoading}>
                  {editFormLoading ? t.loading : (lang === 'ta' ? 'புதுப்பிக்க' : 'Update')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Delete Linked Customer Confirmation */}
      {showDeleteModal && deletingCustomer && (
        <div className="modal-backdrop" style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '450px', margin: '1rem', padding: '1.5rem', position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trash2 size={20} />
                {lang === 'ta' ? 'வாடிக்கையாளரை நீக்குதலை உறுதிசெய்' : 'Confirm Delete Customer'}
              </h3>
              <button onClick={() => setShowDeleteModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {deletingRecordGroup.length > 1 && (
              <div style={{ marginBottom: '1rem' }}>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  {lang === 'ta' ? 'நீக்க வேண்டிய பதிவைத் தேர்ந்தெடுக்கவும்' : 'Select Original Customer Record'}
                </label>
                <select
                  className="form-control"
                  value={deletingCustomer.id}
                  onChange={(e) => {
                    const chosen = deletingRecordGroup.find(r => String(r.id) === e.target.value);
                    if (chosen) setDeletingCustomer(chosen);
                  }}
                >
                  {deletingRecordGroup.map(rec => (
                    <option key={rec.id} value={rec.id}>
                      {rec.customer_code}{rec.active_loan_codes ? ` — Loans: ${rec.active_loan_codes}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
              {lang === 'ta'
                ? `"${deletingCustomer.customer_name || deletingCustomer.name}" (${deletingCustomer.customer_code}) என்ற வாடிக்கையாளரை நீக்க விரும்புகிறீர்களா?`
                : `Are you sure you want to delete customer "${deletingCustomer.customer_name || deletingCustomer.name}" (${deletingCustomer.customer_code})?`}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <button
                className="btn btn-danger"
                onClick={() => handleDeleteLinkedCustomer(false)}
                disabled={deleteLoading}
                style={{ justifyContent: 'center' }}
              >
                {deleteLoading ? t.loading : (lang === 'ta' ? 'வாடிக்கையாளரை மட்டும் நீக்கு' : 'Delete Only Customer')}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => handleDeleteLinkedCustomer(true)}
                disabled={deleteLoading}
                style={{ justifyContent: 'center' }}
              >
                {deleteLoading ? t.loading : (lang === 'ta' ? 'கடன் விவரங்களுடன் நீக்கு' : 'Delete Customer & Associated Loans')}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleteLoading}
                style={{ justifyContent: 'center', marginTop: '0.25rem' }}
              >
                {t.cancel}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .spin-icon {
          animation: spin 1.5s linear infinite;
        }
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
