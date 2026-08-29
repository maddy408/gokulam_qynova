import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { UserCheck, Users, Search, RefreshCw, Eye, ArrowLeft, ShieldCheck, Briefcase } from 'lucide-react';
import DataTablePagination from '../components/DataTablePagination';
import { SortableHeader, sortTableData } from '../utils/tableUtils';

export default function NomineePage() {
  const { lang, t } = useLanguage();

  const [nominees, setNominees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState({ totalNominees: 0, totalLinkedCustomers: 0 });

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('linked_customer_count');
  const [sortOrder, setSortOrder] = useState('desc');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Selected Nominee Details state
  const [selectedNominee, setSelectedNominee] = useState(null);
  const [linkedCustomers, setLinkedCustomers] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const detailsRef = useRef(null);

  const fetchNominees = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getNominees({ search: searchQuery });
      const fetchedData = res.data || (Array.isArray(res) ? res : []);
      setNominees(fetchedData);
      setSummary(res.summary || {
        totalNominees: fetchedData.length,
        totalLinkedCustomers: fetchedData.reduce((acc, curr) => acc + (parseInt(curr.linked_customer_count) || 0), 0)
      });
    } catch (err) {
      console.error('Fetch nominees error:', err);
      setError(err.message || 'Error loading nominees directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNominees();
  }, []);

  const handleSearchSubmit = (e) => {
    if (e) e.preventDefault();
    setCurrentPage(1);
    fetchNominees();
  };

  const handleSelectNominee = async (nominee) => {
    setSelectedNominee(nominee);
    setDetailsLoading(true);
    setDetailsError('');
    setLinkedCustomers([]);

    try {
      const params = nominee.nominee_id
        ? { nominee_id: nominee.nominee_id }
        : { nominee_name: nominee.nominee_name };
      
      const res = await api.getNomineeCustomers(params);
      setLinkedCustomers(res.data || []);

      setTimeout(() => {
        if (detailsRef.current) {
          detailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    } catch (err) {
      console.error('Fetch nominee customers error:', err);
      setDetailsError(err.message || 'Error loading linked customers.');
    } finally {
      setDetailsLoading(false);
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

  const sortedNominees = sortTableData(nominees, sortField, sortOrder);
  const totalItems = sortedNominees.length;
  const numPageSize = pageSize === 'all' ? (totalItems || 1) : Number(pageSize || 20);
  const startIndex = (currentPage - 1) * numPageSize;
  const paginatedNominees = sortedNominees.slice(startIndex, startIndex + numPageSize);

  return (
    <div>
      {/* Page Header */}
      <div className="page-header">
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <UserCheck className="brand-icon" size={28} />
          {lang === 'ta' ? 'வாரிசுதாரர்கள் அடைவு' : 'Nominees Directory'}
        </h1>
        <button className="btn btn-secondary btn-sm" onClick={fetchNominees} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'spin-icon' : ''} /> {t.refresh}
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {!selectedNominee ? (
        <>
          {/* Financial Summary Dashboard Cards */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1rem',
            marginBottom: '1.5rem'
          }}>
            <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--primary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                {lang === 'ta' ? 'மொத்த வாரிசுதாரர்கள்' : 'Total Nominees'}
              </span>
              <strong style={{ fontSize: '1.5rem', color: 'var(--primary)' }}>{summary.totalNominees || 0}</strong>
            </div>
            <div className="card" style={{ padding: '1rem', margin: 0, borderLeft: '4px solid var(--success)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                {lang === 'ta' ? 'இணைக்கப்பட்டுள்ள வாடிக்கையாளர்கள்' : 'Total Linked Customers'}
              </span>
              <strong style={{ fontSize: '1.5rem', color: 'var(--success)' }}>{summary.totalLinkedCustomers || 0}</strong>
            </div>
          </div>

          {/* Main Nominees Directory List */}
          <div className="card" style={{ margin: 0, marginBottom: '1.5rem', padding: '1rem' }}>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>
                <Users size={18} className="brand-icon" /> {lang === 'ta' ? 'வாரிசுதாரர்கள் பட்டியல்' : 'Nominees List'}
              </h3>
              <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: '0.5rem', flex: 1, maxWidth: '400px' }}>
                <input
                  type="text"
                  className="form-control"
                  placeholder={lang === 'ta' ? 'வாரிசுதாரர் பெயர் அல்லது மொபைல் மூலம் தேடுக...' : 'Search by nominee name or mobile...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{ fontSize: '0.85rem' }}
                />
                <button type="submit" className="btn btn-primary btn-sm" style={{ padding: '0 1rem' }}>
                  <Search size={16} />
                </button>
              </form>
            </div>

            <div className="table-wrapper">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '60px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                    <SortableHeader
                      label={lang === 'ta' ? 'வாரிசுதாரர் பெயர்' : 'Nominee Name'}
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
                      label={lang === 'ta' ? 'வாடிக்கையாளர்கள் எண்ணிக்கை' : 'Linked Customers Count'}
                      field="linked_customer_count"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <th style={{ textAlign: 'right' }}>{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                        <RefreshCw size={20} className="spin-icon" /> {t.loading}
                      </td>
                    </tr>
                  ) : paginatedNominees.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                        {lang === 'ta' ? 'வாரிசுதாரர் பதிவுகள் எதுவுமில்லை' : 'No nominee records found'}
                      </td>
                    </tr>
                  ) : (
                    paginatedNominees.map((nom, idx) => {
                      const sNo = (currentPage - 1) * numPageSize + idx + 1;
                      const isSelected = selectedNominee && selectedNominee.nominee_key === nom.nominee_key;

                      return (
                        <tr key={nom.nominee_key} style={{ backgroundColor: isSelected ? 'var(--bg-tertiary)' : 'transparent' }}>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{sNo}</td>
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
                            <span className="badge badge-primary" style={{ fontSize: '0.8rem', padding: '0.25rem 0.6rem' }}>
                              {nom.linked_customer_count} {lang === 'ta' ? 'வாடிக்கையாளர்கள்' : 'Customers'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleSelectNominee(nom)}
                              style={{ gap: '0.35rem' }}
                            >
                              <Eye size={14} /> {lang === 'ta' ? 'விவரங்கள்' : 'View Customers'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <DataTablePagination
              currentPage={currentPage}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(newSize) => { setPageSize(newSize); setCurrentPage(1); }}
            />
          </div>
        </>
      ) : (
        /* Selected Nominee Linked Customers Breakdown Card */
        <div ref={detailsRef} className="card" style={{ margin: 0, padding: '1.25rem', borderLeft: '4px solid var(--primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div>
              <h3 className="card-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <ShieldCheck size={20} className="brand-icon" />
                <strong>{selectedNominee.nominee_name}</strong>
                <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                  ({lang === 'ta' ? 'வாரிசுதாரராக உள்ள வாடிக்கையாளர்கள்' : 'Customers for whom this person is Nominee'})
                </span>
              </h3>
              {selectedNominee.nominee_mobile && (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {t.mobileNumber}: {selectedNominee.nominee_mobile}
                </div>
              )}
            </div>

            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedNominee(null)}
              style={{ gap: '0.4rem', fontWeight: 600 }}
            >
              <ArrowLeft size={16} /> {lang === 'ta' ? 'திரும்பிச் செல்' : 'Back to Nominees'}
            </button>
          </div>

          {detailsError && <div className="alert alert-danger">{detailsError}</div>}

          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: '50px', textAlign: 'center' }}>{lang === 'ta' ? 'வ.எண்' : 'S.No'}</th>
                  <th>{lang === 'ta' ? 'வாடிக்கையாளர் குறியீடு' : 'Customer Code'}</th>
                  <th>{t.fullName}</th>
                  <th>{t.mobileNumber}</th>
                  <th>{t.aadhaarNumber || 'ஆதார் எண்'}</th>
                  <th>{t.address}</th>
                  <th>{lang === 'ta' ? 'செயலில் உள்ள கடன்கள்' : 'Active Loans'}</th>
                </tr>
              </thead>
              <tbody>
                {detailsLoading ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      <RefreshCw size={20} className="spin-icon" /> {t.loading}
                    </td>
                  </tr>
                ) : linkedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      {lang === 'ta' ? 'இணைக்கப்பட்ட வாடிக்கையாளர்கள் எவரும் இல்லை' : 'No linked customers found'}
                    </td>
                  </tr>
                ) : (
                  linkedCustomers.map((cust, idx) => (
                    <tr key={cust.id}>
                      <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{idx + 1}</td>
                      <td><span className="badge badge-info">{cust.customer_code}</span></td>
                      <td><strong>{cust.customer_name}</strong></td>
                      <td>{cust.mobile || '-'}</td>
                      <td>{cust.aadhaar_number || '-'}</td>
                      <td style={{ fontSize: '0.8rem', maxWidth: '200px' }}>{cust.address || '-'}</td>
                      <td>
                        {cust.active_loan_codes ? (
                          <div>
                            <span className="badge badge-primary">💳 {cust.active_loan_codes}</span>
                            <div style={{ fontSize: '0.75rem', color: 'var(--success)', fontWeight: 600, marginTop: '2px' }}>
                              ₹{cust.total_loan_amount.toLocaleString('en-IN')}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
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
