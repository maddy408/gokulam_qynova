import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import {
  UserCheck,
  Users,
  Search,
  RefreshCw,
  UserPlus,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Eye,
  ShieldCheck,
  Pencil,
  Receipt,
} from 'lucide-react';
import StickyPageHeader from '../components/StickyPageHeader';
import CustomerSelect from '../components/CustomerSelect';
import CustomerMultiSelect from '../components/CustomerMultiSelect';
import { SortableHeader, sortTableData } from '../utils/tableUtils';
import { formatDate } from '../utils/dateFormatter';

const STATUS_BADGE_MAP = {
  PAID: { cls: 'badge-success', labelEn: 'PAID', labelTa: 'செலுத்தப்பட்டது' },
  'PARTIALLY PAID': { cls: 'badge-warning', labelEn: 'PARTIALLY PAID', labelTa: 'பகுதி செலுத்தப்பட்டது' },
  OVERDUE: { cls: 'badge-danger', labelEn: 'OVERDUE', labelTa: 'காலதாமதம்' },
  UNPAID: { cls: 'badge-secondary', labelEn: 'UNPAID', labelTa: 'செலுத்தவில்லை' },
  'NO LOAN / NO COLLECTION RECORD': {
    cls: 'badge-secondary',
    labelEn: 'NO LOAN / NO COLLECTION RECORD',
    labelTa: 'கடன் / வசூல் பதிவு இல்லை',
  },
};

export default function NomineePage({ onCollectLoan }) {
  const { lang, t } = useLanguage();

  const [nominees, setNominees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [summary, setSummary] = useState({
    totalCustomers: 0,
    totalNominees: 0,
    totalLinkedCustomers: 0,
  });

  // Search & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('linked_customer_count');
  const [sortOrder, setSortOrder] = useState('desc');

  // Selected Special Customer Group Details state
  const [selectedNominee, setSelectedNominee] = useState(null);
  const [linkedCustomers, setLinkedCustomers] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  // Create Special Customer Group Modal state
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [groupLeaderId, setGroupLeaderId] = useState('');
  const [groupLeaderObj, setGroupLeaderObj] = useState(null);
  const [stagedMemberIds, setStagedMemberIds] = useState([]);
  const [groupSaveLoading, setGroupSaveLoading] = useState(false);
  const [groupSaveError, setGroupSaveError] = useState('');
  const [groupConflictWarning, setGroupConflictWarning] = useState('');

  // Add Members to Existing Group Modal state
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [addTargetGroup, setAddTargetGroup] = useState(null);
  const [addStagedMemberIds, setAddStagedMemberIds] = useState([]);
  const [addMembersLoading, setAddMembersLoading] = useState(false);
  const [addMembersError, setAddMembersError] = useState('');
  const [addConflictWarning, setAddConflictWarning] = useState('');

  // Remove Member Confirmation Modal state
  const [removingMember, setRemovingMember] = useState(null);
  const [removeLoading, setRemoveLoading] = useState(false);

  // Create New Linked Customer Modal state (restored)
  const [showAddLinkedModal, setShowAddLinkedModal] = useState(false);
  const [linkedForm, setLinkedForm] = useState({ name: '', mobile: '', aadhaar_number: '', address: '' });
  const [linkedFormLoading, setLinkedFormLoading] = useState(false);
  const [linkedFormError, setLinkedFormError] = useState('');

  // Edit Linked Customer Modal state (restored)
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', mobile: '', aadhaar_number: '', address: '' });
  const [editFormLoading, setEditFormLoading] = useState(false);
  const [editFormError, setEditFormError] = useState('');

  // View Customer Details Modal state (read-only)
  const [viewingCustomer, setViewingCustomer] = useState(null);

  // Group Details filters
  const [groupSearch, setGroupSearch] = useState('');
  const [groupPayFilter, setGroupPayFilter] = useState('all'); // 'all' | 'paid' | 'unpaid'

  // Directory Tabs & Cross-Group Payment Status Tracker state
  const [activeTab, setActiveTab] = useState('groups'); // 'groups' | 'tracker'
  const [trackerItems, setTrackerItems] = useState([]);
  const [trackerSummary, setTrackerSummary] = useState({
    totalCards: 0,
    paidCount: 0,
    unpaidCount: 0,
  });
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [trackerError, setTrackerError] = useState('');
  const [trackerGroupId, setTrackerGroupId] = useState('all');
  const [trackerPayFilter, setTrackerPayFilter] = useState('all');
  const [trackerSearch, setTrackerSearch] = useState('');

  const sortedNominees = sortTableData(nominees, sortField, sortOrder);

  const fetchNominees = useCallback(async (overrideSearch) => {
    setLoading(true);
    setError('');
    const q = overrideSearch !== undefined ? overrideSearch : searchQuery;
    try {
      const res = await api.getNominees({ limit: 'all', search: q });
      const fetchedData = res.data || (Array.isArray(res) ? res : []);
      setNominees(fetchedData);
      if (res.summary) {
        setSummary({
          totalCustomers: res.summary.totalCustomers ?? 0,
          totalNominees: res.summary.totalNominees ?? fetchedData.length,
          totalLinkedCustomers: res.summary.totalLinkedCustomers ?? 0,
        });
      }
    } catch (err) {
      console.error('Fetch special customers error:', err);
      setError(err.message || 'Error loading Special Customers directory.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    void fetchNominees('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchGroupMembers = async (group) => {
    if (!group) return;
    setDetailsLoading(true);
    setDetailsError('');
    try {
      const params =
        Array.isArray(group.nominee_ids) && group.nominee_ids.length > 0
          ? {
              nominee_ids: group.nominee_ids.join(','),
              ...(group.nominee_name ? { nominee_name: group.nominee_name } : {}),
            }
          : {
              nominee_id: group.nominee_id,
              ...(group.nominee_name ? { nominee_name: group.nominee_name } : {}),
            };
      const res = await api.getNomineeCustomers(params);
      setLinkedCustomers(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to fetch group members:', err);
      setDetailsError(err.message || 'Failed to load linked customers.');
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleOpenGroupDetails = (group) => {
    setSelectedNominee(group);
    setLinkedCustomers([]);
    setGroupSearch('');
    setGroupPayFilter('all');
    void fetchGroupMembers(group);
  };

  const fetchTrackerItems = useCallback(async () => {
    setTrackerLoading(true);
    setTrackerError('');
    try {
      const params = {};
      if (trackerGroupId && trackerGroupId !== 'all') params.nominee_id = trackerGroupId;
      if (trackerPayFilter !== 'all') params.payment_status = trackerPayFilter;
      if (trackerSearch.trim()) params.search = trackerSearch.trim();
      const res = await api.getSpecialChitCards(params);
      setTrackerItems(Array.isArray(res?.data) ? res.data : []);
      if (res?.summary) {
        setTrackerSummary(res.summary);
      }
    } catch (err) {
      console.error('Failed to fetch payment status tracker:', err);
      setTrackerError(err.message || 'Failed to load payment status tracker.');
    } finally {
      setTrackerLoading(false);
    }
  }, [trackerGroupId, trackerPayFilter, trackerSearch]);

  useEffect(() => {
    if (activeTab === 'tracker' && !selectedNominee) {
      void fetchTrackerItems();
    }
  }, [activeTab, selectedNominee, fetchTrackerItems]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    void fetchNominees(searchQuery);
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Create Special Customer Group handlers
  const openCreateGroupModal = () => {
    setGroupLeaderId('');
    setGroupLeaderObj(null);
    setStagedMemberIds([]);
    setGroupSaveError('');
    setGroupConflictWarning('');
    setShowCreateGroupModal(true);
  };

  const handleSaveCreateGroup = async (reassign = false) => {
    if (!groupLeaderId) {
      setGroupSaveError('Please select a Special Customer / Group Leader.');
      return;
    }
    setGroupSaveLoading(true);
    setGroupSaveError('');
    try {
      const res = await api.createSpecialCustomerGroup({
        leader_id: Number(groupLeaderId),
        member_ids: stagedMemberIds.map((id) => Number(id)),
        reassign,
      });
      setShowCreateGroupModal(false);
      setSuccessMsg(
        `Special Customer group "${res.leader?.name || groupLeaderObj?.name || ''}" saved (${res.assignedCount || 0} member(s) linked).`
      );
      await fetchNominees();
    } catch (err) {
      if (err.status === 409) {
        setGroupConflictWarning(err.message);
      } else {
        setGroupSaveError(err.message || 'Failed to save Special Customer group.');
      }
    } finally {
      setGroupSaveLoading(false);
    }
  };

  // Add Members to Existing Group handlers
  const openAddMembersModal = (group) => {
    setAddTargetGroup(group);
    setAddStagedMemberIds([]);
    setAddMembersError('');
    setAddConflictWarning('');
    setShowAddMembersModal(true);
  };

  const handleSaveAddMembers = async (reassign = false) => {
    if (!addTargetGroup || addStagedMemberIds.length === 0) {
      setAddMembersError('Please select at least one customer to add.');
      return;
    }
    setAddMembersLoading(true);
    setAddMembersError('');
    try {
      const res = await api.addGroupMembers(addTargetGroup.nominee_id, {
        member_ids: addStagedMemberIds.map((id) => Number(id)),
        reassign,
      });
      setShowAddMembersModal(false);
      setSuccessMsg(`Added ${res.assignedCount || addStagedMemberIds.length} member(s) to ${addTargetGroup.nominee_name}.`);
      await fetchNominees();
      if (selectedNominee && String(selectedNominee.nominee_id) === String(addTargetGroup.nominee_id)) {
        await fetchGroupMembers(selectedNominee);
      }
    } catch (err) {
      if (err.status === 409) {
        setAddConflictWarning(err.message);
      } else {
        setAddMembersError(err.message || 'Failed to add customers to group.');
      }
    } finally {
      setAddMembersLoading(false);
    }
  };

  // Create New Linked Customer handler (restored)
  const handleCreateLinkedCustomer = async (e) => {
    e.preventDefault();
    if (!selectedNominee) return;
    setLinkedFormError('');

    if (!linkedForm.name.trim()) {
      setLinkedFormError(lang === 'ta' ? 'பெயர் கட்டாயமானது' : 'Name is required');
      return;
    }
    const trimmedMobile = linkedForm.mobile.trim();
    const trimmedAadhaar = linkedForm.aadhaar_number.trim();
    if (trimmedMobile && !/^\d{10}$/.test(trimmedMobile)) {
      setLinkedFormError(lang === 'ta' ? 'கைபேசி எண் சரியாக 10 இலக்கங்களாக இருக்க வேண்டும்.' : 'Mobile number must be exactly 10 digits.');
      return;
    }
    if (trimmedAadhaar && !/^\d{12}$/.test(trimmedAadhaar)) {
      setLinkedFormError(lang === 'ta' ? 'ஆதார் எண் சரியாக 12 இலக்கங்களாக இருக்க வேண்டும்.' : 'Aadhaar number must be exactly 12 digits.');
      return;
    }

    setLinkedFormLoading(true);
    try {
      await api.createCustomer({
        name: linkedForm.name.trim(),
        mobile: trimmedMobile,
        aadhaar_number: trimmedAadhaar || null,
        address: linkedForm.address.trim(),
        customer_type: 'normal',
        nominee_id: selectedNominee.nominee_id,
        nominee_name: selectedNominee.nominee_name,
      });
      setShowAddLinkedModal(false);
      setLinkedForm({ name: '', mobile: '', aadhaar_number: '', address: '' });
      setSuccessMsg(
        lang === 'ta'
          ? 'புதிய வாடிக்கையாளர் குழுவில் சேர்க்கப்பட்டார்.'
          : `New customer created and linked under ${selectedNominee.nominee_name}.`
      );
      await fetchGroupMembers(selectedNominee);
      await fetchNominees();
    } catch (err) {
      setLinkedFormError(err.message || 'Failed to create customer.');
    } finally {
      setLinkedFormLoading(false);
    }
  };

  // Open Edit Linked Customer Modal (restored)
  const openEditLinkedCustomer = (cust) => {
    setEditingCustomer(cust);
    setEditForm({
      name: cust.customer_name || cust.name || '',
      mobile: cust.mobile || '',
      aadhaar_number: cust.aadhaar_number || '',
      address: cust.address || '',
    });
    setEditFormError('');
    setShowEditModal(true);
  };

  const handleUpdateLinkedCustomer = async (e) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setEditFormError('');

    if (!editForm.name.trim()) {
      setEditFormError(lang === 'ta' ? 'பெயர் கட்டாயமானது' : 'Name is required');
      return;
    }
    const trimmedMobile = editForm.mobile.trim();
    const trimmedAadhaar = editForm.aadhaar_number.trim();
    if (trimmedMobile && !/^\d{10}$/.test(trimmedMobile)) {
      setEditFormError(lang === 'ta' ? 'கைபேசி எண் சரியாக 10 இலக்கங்களாக இருக்க வேண்டும்.' : 'Mobile number must be exactly 10 digits.');
      return;
    }
    if (trimmedAadhaar && !/^\d{12}$/.test(trimmedAadhaar)) {
      setEditFormError(lang === 'ta' ? 'ஆதார் எண் சரியாக 12 இலக்கங்களாக இருக்க வேண்டும்.' : 'Aadhaar number must be exactly 12 digits.');
      return;
    }

    setEditFormLoading(true);
    try {
      await api.updateCustomer(editingCustomer.id, {
        name: editForm.name.trim(),
        mobile: trimmedMobile,
        aadhaar_number: trimmedAadhaar || null,
        address: editForm.address.trim(),
      });
      setShowEditModal(false);
      setEditingCustomer(null);
      setSuccessMsg(lang === 'ta' ? 'வாடிக்கையாளர் விவரங்கள் புதுப்பிக்கப்பட்டன.' : 'Customer details updated successfully.');
      if (selectedNominee) {
        await fetchGroupMembers(selectedNominee);
      }
      await fetchNominees();
    } catch (err) {
      setEditFormError(err.message || 'Failed to update customer.');
    } finally {
      setEditFormLoading(false);
    }
  };

  // Remove Member handler (removes only the group relationship)
  const handleConfirmRemoveMember = async () => {
    if (!removingMember || !selectedNominee) return;
    setRemoveLoading(true);
    try {
      await api.removeGroupMember(selectedNominee.nominee_id, removingMember.id);
      setRemovingMember(null);
      setSuccessMsg(`Removed ${removingMember.customer_name || removingMember.name} from ${selectedNominee.nominee_name}'s group.`);
      await fetchGroupMembers(selectedNominee);
      await fetchNominees();
    } catch (err) {
      setDetailsError(err.message || 'Failed to remove member from group.');
    } finally {
      setRemoveLoading(false);
    }
  };

  const renderStatusBadge = (statusKey) => {
    const cfg = STATUS_BADGE_MAP[statusKey] || STATUS_BADGE_MAP.UNPAID;
    return (
      <span className={`badge ${cfg.cls}`} style={{ fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
        {lang === 'ta' ? cfg.labelTa : cfg.labelEn}
      </span>
    );
  };

  // =========================================================================
  // VIEW 1: SPECIAL CUSTOMER GROUP DETAILS PAGE
  // =========================================================================
  if (selectedNominee) {
    // Compute group-level payment stats across all active loans in this group (leader + members)
    const allGroupLoans = linkedCustomers.flatMap((c) => (Array.isArray(c.loans) ? c.loans : []).filter((l) => l.status === 'active'));
    const groupPaidCount = allGroupLoans.filter((l) => l.collection_status === 'PAID').length;
    const groupUnpaidCount = allGroupLoans.length - groupPaidCount;

    const filteredGroupCustomers = linkedCustomers.filter((cust) => {
      const loans = Array.isArray(cust.loans) ? cust.loans : [];
      if (groupSearch.trim()) {
        const q = groupSearch.trim().toLowerCase();
        const matchCust =
          String(cust.customer_name || cust.name || '').toLowerCase().includes(q) ||
          String(cust.customer_code || '').toLowerCase().includes(q) ||
          String(cust.mobile || '').toLowerCase().includes(q) ||
          loans.some((l) => String(l.loan_code || '').toLowerCase().includes(q));
        if (!matchCust) return false;
      }
      if (groupPayFilter === 'paid') {
        if (!loans.some((l) => l.collection_status === 'PAID')) return false;
      } else if (groupPayFilter === 'unpaid') {
        if (!loans.some((l) => l.collection_status !== 'PAID')) return false;
      }
      return true;
    });

    return (
      <div className="page-container">
        <StickyPageHeader
          title={selectedNominee.nominee_name}
          subtitle={
            selectedNominee.nominee_customer_code
              ? `${selectedNominee.nominee_customer_code} • ${selectedNominee.nominee_mobile || '-'}`
              : selectedNominee.nominee_mobile || ''
          }
          backLabel={t.backToList || 'Return to List'}
          onBack={() => {
            setSelectedNominee(null);
            setLinkedCustomers([]);
            setDetailsError('');
          }}
          rightExtra={
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openAddMembersModal(selectedNominee)}
              >
                <UserPlus size={15} /> {lang === 'ta' ? 'உறுப்பினர்களைச் சேர்க்க' : 'Add Members'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setLinkedForm({ name: '', mobile: '', aadhaar_number: '', address: '' });
                  setLinkedFormError('');
                  setShowAddLinkedModal(true);
                }}
              >
                <UserPlus size={15} /> {lang === 'ta' ? 'புதிய வாடிக்கையாளர்' : 'New Customer'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fetchGroupMembers(selectedNominee)}
                disabled={detailsLoading}
              >
                <RefreshCw size={15} className={detailsLoading ? 'spin-icon' : ''} /> {t.refresh || 'Refresh'}
              </button>
            </>
          }
        />

        {successMsg && (
          <div className="alert alert-success">
            <CheckCircle2 size={16} /> {successMsg}
            <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setSuccessMsg('')}>×</button>
          </div>
        )}
        {detailsError && (
          <div className="alert alert-danger">
            <AlertCircle size={16} /> {detailsError}
          </div>
        )}

        {/* Group Information Summary */}
        <div className="card" style={{ marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
            <ShieldCheck size={18} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>
              {lang === 'ta' ? 'குழு தகவல் (Group Information)' : 'Group Information'}
            </h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem', fontSize: '0.9rem' }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Special Customer Name</div>
              <div style={{ fontWeight: 700 }}>{selectedNominee.nominee_name}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Customer Code / Mobile</div>
              <div style={{ fontWeight: 600 }}>
                {selectedNominee.nominee_customer_code || '-'} • {selectedNominee.nominee_mobile || '-'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total Members (incl. Leader)</div>
              <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{linkedCustomers.length}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {lang === 'ta' ? 'கட்டண நிலை (Paid / Unpaid)' : 'Payment Status (Paid / Unpaid)'}
              </div>
              <div style={{ fontWeight: 700 }}>
                <span style={{ color: '#15803d' }}>{groupPaidCount} Paid</span>
                {' / '}
                <span style={{ color: groupUnpaidCount > 0 ? '#b91c1c' : 'var(--text-muted)' }}>
                  {groupUnpaidCount} Unpaid
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Group Filters Bar */}
        <div className="card" style={{ marginBottom: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 200px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="form-control"
              style={{ paddingLeft: '2rem' }}
              placeholder={lang === 'ta' ? 'பெயர், குறியீடு, மொபைல் அல்லது கடன் எண்...' : 'Filter by name, code, mobile, or loan code...'}
              value={groupSearch}
              onChange={(e) => setGroupSearch(e.target.value)}
            />
          </div>
          <select
            className="form-control"
            style={{ width: 'auto', minWidth: '175px' }}
            value={groupPayFilter}
            onChange={(e) => setGroupPayFilter(e.target.value)}
          >
            <option value="all">{lang === 'ta' ? 'நிலை: அனைத்தும்' : 'Status: All'}</option>
            <option value="paid">{lang === 'ta' ? 'செலுத்தியவர்கள் (Paid)' : 'Paid'}</option>
            <option value="unpaid">{lang === 'ta' ? 'செலுத்தாதவர்கள் (Unpaid)' : 'Unpaid / Pending'}</option>
          </select>
        </div>

        {/* Linked Customers & Collection Status Table */}
        <div className="card table-card">
          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: '55px' }}>S.No</th>
                  <th>Customer Name</th>
                  <th>Customer Code</th>
                  <th>Mobile Number</th>
                  <th>Chit / Loan Details</th>
                  <th>Collection Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {detailsLoading ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                      <RefreshCw size={16} className="spin-icon" /> {t.loading || 'Loading...'}
                    </td>
                  </tr>
                ) : filteredGroupCustomers.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                      {linkedCustomers.length === 0
                        ? 'No customers linked to this Special Customer group yet. Click "Add Members" to assign customers.'
                        : 'No members match the selected filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredGroupCustomers.map((cust, idx) => {
                    const loans = Array.isArray(cust.loans) ? cust.loans : [];
                    return (
                      <tr key={cust.id}>
                        <td>{idx + 1}</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <strong>{cust.customer_name || cust.name}</strong>
                            {cust.is_group_leader && (
                              <span className="badge badge-primary" style={{ fontSize: '0.68rem' }}>
                                {lang === 'ta' ? 'குழு தலைவர்' : 'Group Leader'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>
                            {cust.customer_code}
                          </span>
                        </td>
                        <td>{cust.mobile || '-'}</td>
                        <td>
                          {loans.length === 0 ? (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>No active loan / chit</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                              {loans.map((loan) => {
                                const inst = loan.current_installment;
                                return (
                                  <div
                                    key={loan.id}
                                    style={{
                                      padding: '0.35rem 0.5rem',
                                      backgroundColor: 'var(--bg-tertiary)',
                                      borderRadius: 'var(--border-radius-sm)',
                                      fontSize: '0.8rem',
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
                                      <span>{loan.loan_code} ({loan.loan_type})</span>
                                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                        {inst && <span>Inst #{inst.installment_number}</span>}
                                        {onCollectLoan && loan.status === 'active' && (
                                          <button
                                            type="button"
                                            className="btn btn-primary btn-sm"
                                            style={{ padding: '0.12rem 0.45rem', fontSize: '0.7rem' }}
                                            onClick={() => onCollectLoan(loan)}
                                            title={lang === 'ta' ? 'வசூல் செய்ய' : 'Collect Payment'}
                                          >
                                            <Receipt size={11} /> {lang === 'ta' ? 'வசூல்' : 'Collect'}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.76rem', marginTop: '2px' }}>
                                      {inst ? (
                                        <>
                                          EMI: ₹{Number(inst.amount_due || 0).toLocaleString('en-IN')} | Paid: ₹{Number(inst.amount_paid || 0).toLocaleString('en-IN')}
                                          {inst.due_date ? ` | Due: ${formatDate(inst.due_date)}` : ''}
                                        </>
                                      ) : (
                                        <>
                                          Loan: ₹{Number(loan.loan_amount || 0).toLocaleString('en-IN')} | Paid: ₹{Number(loan.total_paid || 0).toLocaleString('en-IN')}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td>
                          {loans.length === 0 ? (
                            renderStatusBadge('NO LOAN / NO COLLECTION RECORD')
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'flex-start' }}>
                              {loans.map((loan) => (
                                <div key={`st-${loan.id}`}>
                                  {renderStatusBadge(loan.collection_status)}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setViewingCustomer(cust)}
                              title="View Customer Details"
                            >
                              <Eye size={14} /> View
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEditLinkedCustomer(cust)}
                              title={lang === 'ta' ? 'திருத்து' : 'Edit Customer'}
                            >
                              <Pencil size={14} /> {lang === 'ta' ? 'திருத்து' : 'Edit'}
                            </button>
                            {!cust.is_group_leader && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => setRemovingMember(cust)}
                                title="Remove from Group"
                              >
                                <Trash2 size={14} /> Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Add Members Modal */}
        {renderAddMembersModal()}

        {/* Create New Customer Under Special Customer Modal (Restored) */}
        {showAddLinkedModal && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '500px' }}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {lang === 'ta'
                    ? `${selectedNominee.nominee_name} கீழ் புதிய வாடிக்கையாளர்`
                    : `New Customer under ${selectedNominee.nominee_name}`}
                </h3>
                <button type="button" className="modal-close" onClick={() => setShowAddLinkedModal(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleCreateLinkedCustomer}>
                <div className="modal-body">
                  {linkedFormError && (
                    <div className="alert alert-danger"><AlertCircle size={15} /> {linkedFormError}</div>
                  )}
                  <div className="form-group">
                    <label className="form-label">{t.customerName || 'Name'} <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input
                      type="text"
                      className="form-control"
                      value={linkedForm.name}
                      onChange={(e) => setLinkedForm({ ...linkedForm, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.mobileNumber || 'Mobile Number'}</label>
                    <input
                      type="text"
                      className="form-control"
                      maxLength={10}
                      value={linkedForm.mobile}
                      onChange={(e) => setLinkedForm({ ...linkedForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.aadhaarNumber || 'Aadhaar Number'}</label>
                    <input
                      type="text"
                      className="form-control"
                      maxLength={12}
                      value={linkedForm.aadhaar_number}
                      onChange={(e) => setLinkedForm({ ...linkedForm, aadhaar_number: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.address || 'Address'}</label>
                    <textarea
                      className="form-control"
                      rows={2}
                      value={linkedForm.address}
                      onChange={(e) => setLinkedForm({ ...linkedForm, address: e.target.value })}
                    />
                  </div>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAddLinkedModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={linkedFormLoading}>
                    {linkedFormLoading ? 'Saving...' : 'Create Customer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Linked Customer Modal (Restored) */}
        {showEditModal && editingCustomer && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '500px' }}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {lang === 'ta' ? 'வாடிக்கையாளர் விவரங்களைத் திருத்து' : `Edit ${editingCustomer.customer_name || editingCustomer.name}`}
                </h3>
                <button type="button" className="modal-close" onClick={() => setShowEditModal(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleUpdateLinkedCustomer}>
                <div className="modal-body">
                  {editFormError && (
                    <div className="alert alert-danger"><AlertCircle size={15} /> {editFormError}</div>
                  )}
                  <div className="form-group">
                    <label className="form-label">{t.customerName || 'Name'} <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input
                      type="text"
                      className="form-control"
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.mobileNumber || 'Mobile Number'}</label>
                    <input
                      type="text"
                      className="form-control"
                      maxLength={10}
                      value={editForm.mobile}
                      onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.aadhaarNumber || 'Aadhaar Number'}</label>
                    <input
                      type="text"
                      className="form-control"
                      maxLength={12}
                      value={editForm.aadhaar_number}
                      onChange={(e) => setEditForm({ ...editForm, aadhaar_number: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.address || 'Address'}</label>
                    <textarea
                      className="form-control"
                      rows={2}
                      value={editForm.address}
                      onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    />
                  </div>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowEditModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={editFormLoading}>
                    {editFormLoading ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* View Customer Details Modal (Read-only) */}
        {viewingCustomer && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '640px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{viewingCustomer.customer_name || viewingCustomer.name}</h3>
                <button type="button" className="modal-close" onClick={() => setViewingCustomer(null)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <div className="modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem', fontSize: '0.88rem' }}>
                  <div><strong>Code:</strong> {viewingCustomer.customer_code}</div>
                  <div><strong>Mobile:</strong> {viewingCustomer.mobile || '-'}</div>
                  <div><strong>Address:</strong> {viewingCustomer.address || '-'}</div>
                </div>
                <h4 style={{ margin: '0.25rem 0 0', fontSize: '0.9rem' }}>Chit / Loan & Collection Status</h4>
                {(!viewingCustomer.loans || viewingCustomer.loans.length === 0) ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>No loans or collection records found.</div>
                ) : (
                  <div className="table-wrapper">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Loan Code</th>
                          <th>Installment</th>
                          <th>EMI Amount</th>
                          <th>Paid Amount</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {viewingCustomer.loans.map((l) => (
                          <tr key={l.id}>
                            <td>{l.loan_code}</td>
                            <td>{l.current_installment ? `#${l.current_installment.installment_number}` : '-'}</td>
                            <td>₹{Number(l.current_installment?.amount_due ?? l.emi_amount ?? 0).toLocaleString('en-IN')}</td>
                            <td>₹{Number(l.current_installment?.amount_paid ?? l.total_paid ?? 0).toLocaleString('en-IN')}</td>
                            <td>{renderStatusBadge(l.collection_status)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewingCustomer(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Remove Member Confirmation Modal */}
        {removingMember && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '440px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Remove Member from Group</h3>
                <button type="button" className="modal-close" onClick={() => setRemovingMember(null)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <div className="modal-body" style={{ fontSize: '0.9rem' }}>
                Remove <strong>{removingMember.customer_name || removingMember.name}</strong> ({removingMember.customer_code}) from{' '}
                <strong>{selectedNominee.nominee_name}</strong>'s group?
                <div style={{ marginTop: '0.5rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Only the group relationship is removed. Customer, loan, and payment records will be preserved.
                </div>
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRemovingMember(null)} disabled={removeLoading}>
                  Cancel
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={handleConfirmRemoveMember} disabled={removeLoading}>
                  {removeLoading ? 'Removing...' : 'Confirm Remove'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Helper Modal Renderer: Add Members to Existing Group
  function renderAddMembersModal() {
    if (!showAddMembersModal || !addTargetGroup) return null;
    return (
      <div className="modal-overlay">
        <div className="modal-content" style={{ maxWidth: '580px', overflow: 'visible' }}>
          <div className="modal-header">
            <h3 className="modal-title">Add Members to {addTargetGroup.nominee_name}</h3>
            <button type="button" className="modal-close" onClick={() => setShowAddMembersModal(false)} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <div className="modal-body" style={{ overflow: 'visible' }}>
            {addMembersError && (
              <div className="alert alert-danger"><AlertCircle size={15} /> {addMembersError}</div>
            )}
            {addConflictWarning && (
              <div className="alert alert-warning" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div><AlertCircle size={15} /> {addConflictWarning}</div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleSaveAddMembers(true)}
                  disabled={addMembersLoading}
                  style={{ alignSelf: 'flex-start' }}
                >
                  Confirm Reassign to {addTargetGroup.nominee_name}
                </button>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">
                Select Customers to Add ({addStagedMemberIds.length} selected)
              </label>
              <CustomerMultiSelect
                selectedIds={addStagedMemberIds}
                onChange={(ids) => {
                  setAddStagedMemberIds(ids);
                  setAddMembersError('');
                  setAddConflictWarning('');
                }}
                excludeIds={[
                  addTargetGroup.nominee_id,
                  ...linkedCustomers.map((lc) => lc.id),
                ]}
              />
            </div>
          </div>
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAddMembersModal(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleSaveAddMembers(false)}
              disabled={addMembersLoading || addStagedMemberIds.length === 0}
            >
              {addMembersLoading ? 'Saving...' : `Add ${addStagedMemberIds.length} Member(s)`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: SPECIAL CUSTOMER DIRECTORY PAGE
  // =========================================================================
  return (
    <div className="page-container">
      <div className="page-header no-print">
        <h1 className="page-title">{t.navNominees || 'Special Customers'}</h1>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreateGroupModal}>
            <UserPlus size={15} /> Create Special Customer
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (activeTab === 'tracker') {
                void fetchTrackerItems();
              } else {
                void fetchNominees();
              }
            }}
            disabled={loading || trackerLoading}
          >
            <RefreshCw size={15} className={(loading || trackerLoading) ? 'spin-icon' : ''} /> {t.refresh || 'Refresh'}
          </button>
        </div>
      </div>

      {/* Tab Switcher: Special Customer Groups vs Cross-Group Chit Card & Status Tracker */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'groups' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('groups')}
        >
          <ShieldCheck size={15} /> {lang === 'ta' ? 'சிறப்பு வாடிக்கையாளர் குழுக்கள்' : 'Special Customer Groups'}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'tracker' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('tracker')}
        >
          <UserCheck size={15} /> {lang === 'ta' ? 'கட்டண நிலை (Paid / Unpaid)' : 'Payment Status (Paid / Unpaid)'}
        </button>
      </div>

      {successMsg && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} /> {successMsg}
          <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setSuccessMsg('')}>×</button>
        </div>
      )}
      {error && (
        <div className="alert alert-danger">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {activeTab === 'tracker' ? (
        <>
          {/* Tracker Summary Cards */}
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon stat-icon-info"><Users size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">{lang === 'ta' ? 'மொத்த நடப்பு கடன்கள்' : 'Total Active Loans'}</div>
                <div className="stat-value">{trackerSummary.totalCards}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon stat-icon-success"><CheckCircle2 size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">{lang === 'ta' ? 'செலுத்தியவை (Paid)' : 'Paid'}</div>
                <div className="stat-value" style={{ color: '#15803d' }}>{trackerSummary.paidCount}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon stat-icon-danger"><AlertCircle size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">{lang === 'ta' ? 'செலுத்தாதவை (Unpaid)' : 'Unpaid / Pending'}</div>
                <div className="stat-value" style={{ color: '#b91c1c' }}>{trackerSummary.unpaidCount}</div>
              </div>
            </div>
          </div>

          {trackerError && (
            <div className="alert alert-danger">
              <AlertCircle size={16} /> {trackerError}
            </div>
          )}

          {/* Tracker Filters */}
          <div className="card" style={{ marginBottom: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 200px' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: '2rem' }}
                placeholder={lang === 'ta' ? 'வாடிக்கையாளர், குழு அல்லது கடன் எண்...' : 'Search customer, code, loan code, or group...'}
                value={trackerSearch}
                onChange={(e) => setTrackerSearch(e.target.value)}
              />
            </div>
            <select
              className="form-control"
              style={{ width: 'auto', minWidth: '185px' }}
              value={trackerGroupId}
              onChange={(e) => setTrackerGroupId(e.target.value)}
            >
              <option value="all">{lang === 'ta' ? 'எல்லா குழுக்களும்' : 'All Special Groups'}</option>
              {nominees.map((nom) => (
                <option key={nom.nominee_id} value={nom.nominee_id}>
                  {nom.nominee_name} ({nom.nominee_customer_code || nom.nominee_mobile})
                </option>
              ))}
            </select>
            <select
              className="form-control"
              style={{ width: 'auto', minWidth: '160px' }}
              value={trackerPayFilter}
              onChange={(e) => setTrackerPayFilter(e.target.value)}
            >
              <option value="all">{lang === 'ta' ? 'நிலை: அனைத்தும்' : 'Status: All'}</option>
              <option value="paid">{lang === 'ta' ? 'செலுத்தியவர்கள் (Paid)' : 'Paid'}</option>
              <option value="unpaid">{lang === 'ta' ? 'செலுத்தாதவர்கள் (Unpaid)' : 'Unpaid / Pending'}</option>
            </select>
          </div>

          {/* Cross-Group Tracker Table */}
          <div className="card table-card">
            <div className="table-wrapper">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '50px' }}>S.No</th>
                    <th>{lang === 'ta' ? 'குழு (சிறப்பு வாடிக்கையாளர்)' : 'Group (Special Customer)'}</th>
                    <th>{lang === 'ta' ? 'வாடிக்கையாளர்' : 'Customer'}</th>
                    <th>{lang === 'ta' ? 'கடன் / தவணை' : 'Loan / Installment'}</th>
                    <th>{lang === 'ta' ? 'கட்டண நிலை' : 'Payment Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {trackerLoading ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        <RefreshCw size={16} className="spin-icon" /> {t.loading || 'Loading...'}
                      </td>
                    </tr>
                  ) : trackerItems.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        {lang === 'ta' ? 'பொருந்தும் பதிவுகள் இல்லை.' : 'No matching records found.'}
                      </td>
                    </tr>
                  ) : (
                    trackerItems.map((item, idx) => {
                      const inst = item.current_installment;
                      const matchedGroup = nominees.find((n) => String(n.nominee_id) === String(item.leader_id));
                      return (
                        <tr key={item.loan_id}>
                          <td>{idx + 1}</td>
                          <td>
                            {matchedGroup ? (
                              <button
                                type="button"
                                onClick={() => handleOpenGroupDetails(matchedGroup)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  color: 'var(--primary)',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                {item.leader_name}
                              </button>
                            ) : (
                              <strong>{item.leader_name}</strong>
                            )}
                            {item.leader_code && (
                              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{item.leader_code}</div>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <strong>{item.customer_name}</strong>
                              {item.is_group_leader && (
                                <span className="badge badge-primary" style={{ fontSize: '0.66rem' }}>
                                  {lang === 'ta' ? 'குழு தலைவர்' : 'Group Leader'}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {item.customer_code} {item.customer_mobile ? `• ${item.customer_mobile}` : ''}
                            </div>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                              {item.loan_code} ({item.loan_type})
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              {inst ? (
                                <>
                                  Inst #{inst.installment_number} • EMI: ₹{Number(inst.amount_due || 0).toLocaleString('en-IN')} | Paid: ₹{Number(inst.amount_paid || 0).toLocaleString('en-IN')}
                                </>
                              ) : (
                                <>EMI: ₹{Number(item.emi_amount || 0).toLocaleString('en-IN')}</>
                              )}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                              {renderStatusBadge(item.collection_status)}
                              {onCollectLoan && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  style={{ padding: '0.15rem 0.5rem', fontSize: '0.72rem' }}
                                  onClick={() => onCollectLoan({ id: item.loan_id, loan_code: item.loan_code, customer_name: item.customer_name })}
                                  title={lang === 'ta' ? 'வசூல் செய்ய' : 'Collect Payment'}
                                >
                                  <Receipt size={12} /> {lang === 'ta' ? 'வசூல்' : 'Collect'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon stat-icon-info"><Users size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">Total Customers</div>
                <div className="stat-value">{summary.totalCustomers}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon stat-icon-primary"><ShieldCheck size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">Total Special Customers / Group Leaders</div>
                <div className="stat-value">{summary.totalNominees}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon stat-icon-success"><UserCheck size={20} /></div>
              <div className="stat-content">
                <div className="stat-label">Total Linked Customers</div>
                <div className="stat-value">{summary.totalLinkedCustomers}</div>
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <form onSubmit={handleSearchSubmit} className="card" style={{ marginBottom: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
              <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: '2.1rem' }}
                placeholder="Search by Special Customer Name, Customer Code, or Mobile..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Search size={14} /> Search
            </button>
            {searchQuery && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSearchQuery('');
                  void fetchNominees('');
                }}
              >
                Clear
              </button>
            )}
          </form>

          {/* Special Customer Directory Table */}
          <div className="card table-card">
            <div className="table-wrapper">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: '55px' }}>S.No</th>
                    <SortableHeader label="Special Customer Name" field="nominee_name" sortField={sortField} sortOrder={sortOrder} onSort={handleSort} />
                    <SortableHeader label="Customer Code" field="nominee_customer_code" sortField={sortField} sortOrder={sortOrder} onSort={handleSort} />
                    <SortableHeader label="Mobile Number" field="nominee_mobile" sortField={sortField} sortOrder={sortOrder} onSort={handleSort} />
                    <SortableHeader label="Linked Members" field="linked_customer_count" sortField={sortField} sortOrder={sortOrder} onSort={handleSort} />
                    <th>{lang === 'ta' ? 'கட்டண நிலை' : 'Paid / Unpaid'}</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        <RefreshCw size={16} className="spin-icon" /> {t.loading || 'Loading...'}
                      </td>
                    </tr>
                  ) : sortedNominees.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                        No Special Customer groups found. Click "Create Special Customer" to set up a group leader and link customers.
                      </td>
                    </tr>
                  ) : (
                    sortedNominees.map((nom, idx) => (
                      <tr key={nom.nominee_key || nom.nominee_id}>
                        <td>{idx + 1}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleOpenGroupDetails(nom)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: 'var(--primary)',
                              fontWeight: 700,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            {nom.nominee_name}
                          </button>
                        </td>
                        <td>
                          <span className="badge badge-info" style={{ fontSize: '0.75rem' }}>
                            {nom.nominee_customer_code || '-'}
                          </span>
                        </td>
                        <td>{nom.nominee_mobile || '-'}</td>
                        <td>
                          <span className="badge badge-primary" style={{ fontSize: '0.78rem' }}>
                            {nom.linked_customer_count} Member(s)
                          </span>
                        </td>
                        <td>
                          {(nom.total_cards || 0) === 0 ? (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>-</span>
                          ) : (
                            <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                              <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>
                                {nom.paid_count || 0} Paid
                              </span>
                              {(nom.unpaid_count || 0) > 0 && (
                                <span className="badge badge-secondary" style={{ fontSize: '0.72rem' }}>
                                  {nom.unpaid_count} Unpaid
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleOpenGroupDetails(nom)}
                            >
                              <Eye size={14} /> View Members
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openAddMembersModal(nom)}
                            >
                              <UserPlus size={14} /> Add Members
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Create Special Customer Modal */}
      {showCreateGroupModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '600px', overflow: 'visible' }}>
            <div className="modal-header">
              <h3 className="modal-title">Create Special Customer Group</h3>
              <button type="button" className="modal-close" onClick={() => setShowCreateGroupModal(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ overflow: 'visible' }}>
              {groupSaveError && (
                <div className="alert alert-danger"><AlertCircle size={15} /> {groupSaveError}</div>
              )}
              {groupConflictWarning && (
                <div className="alert alert-warning" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div><AlertCircle size={15} /> {groupConflictWarning}</div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleSaveCreateGroup(true)}
                    disabled={groupSaveLoading}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    Confirm Reassign Selected Customers
                  </button>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">
                  1. Select Special Customer / Group Leader <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <CustomerSelect
                  value={groupLeaderId}
                  onChange={(val, cust) => {
                    setGroupLeaderId(val);
                    setGroupLeaderObj(cust);
                    setStagedMemberIds((prev) => prev.filter((id) => String(id) !== String(val)));
                  }}
                  placeholder="Search and select Group Leader..."
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  2. Add Customers Under Selected Group Leader ({stagedMemberIds.length} selected)
                </label>
                <CustomerMultiSelect
                  selectedIds={stagedMemberIds}
                  onChange={(ids) => {
                    setStagedMemberIds(ids);
                    setGroupSaveError('');
                    setGroupConflictWarning('');
                  }}
                  excludeIds={groupLeaderId ? [groupLeaderId] : []}
                />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreateGroupModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleSaveCreateGroup(false)}
                disabled={groupSaveLoading || !groupLeaderId}
              >
                {groupSaveLoading ? 'Saving...' : 'Save Special Customer Group'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Members Modal */}
      {renderAddMembersModal()}
    </div>
  );
}
