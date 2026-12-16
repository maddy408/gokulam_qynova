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
} from 'lucide-react';
import StickyPageHeader from '../components/StickyPageHeader';
import CustomerSelect from '../components/CustomerSelect';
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

export default function NomineePage() {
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
  const [stagedMembers, setStagedMembers] = useState([]);
  const [memberPickerKey, setMemberPickerKey] = useState(0);
  const [groupSaveLoading, setGroupSaveLoading] = useState(false);
  const [groupSaveError, setGroupSaveError] = useState('');
  const [groupConflictWarning, setGroupConflictWarning] = useState('');

  // Add Members to Existing Group Modal state
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [addTargetGroup, setAddTargetGroup] = useState(null);
  const [addStagedMembers, setAddStagedMembers] = useState([]);
  const [addPickerKey, setAddPickerKey] = useState(0);
  const [addMembersLoading, setAddMembersLoading] = useState(false);
  const [addMembersError, setAddMembersError] = useState('');
  const [addConflictWarning, setAddConflictWarning] = useState('');

  // Remove Member Confirmation Modal state
  const [removingMember, setRemovingMember] = useState(null);
  const [removeLoading, setRemoveLoading] = useState(false);

  // View Customer Details Modal state (read-only)
  const [viewingCustomer, setViewingCustomer] = useState(null);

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
    void fetchGroupMembers(group);
  };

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
    setStagedMembers([]);
    setGroupSaveError('');
    setGroupConflictWarning('');
    setMemberPickerKey((k) => k + 1);
    setShowCreateGroupModal(true);
  };

  const handleStageMemberForCreate = (val, custObj) => {
    if (!val || !custObj) return;
    if (String(custObj.id) === String(groupLeaderId)) {
      setGroupSaveError('Group leader cannot be added as a member of their own group.');
      return;
    }
    setGroupSaveError('');
    setGroupConflictWarning('');
    setStagedMembers((prev) => {
      if (prev.some((m) => String(m.id) === String(custObj.id))) return prev;
      return [...prev, custObj];
    });
    setMemberPickerKey((k) => k + 1);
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
        member_ids: stagedMembers.map((m) => Number(m.id)),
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
    setAddStagedMembers([]);
    setAddMembersError('');
    setAddConflictWarning('');
    setAddPickerKey((k) => k + 1);
    setShowAddMembersModal(true);
  };

  const handleStageMemberForAdd = (val, custObj) => {
    if (!val || !custObj || !addTargetGroup) return;
    if (String(custObj.id) === String(addTargetGroup.nominee_id)) {
      setAddMembersError('Group leader cannot be added as a member.');
      return;
    }
    if (linkedCustomers.some((lc) => String(lc.id) === String(custObj.id))) {
      setAddMembersError(`${custObj.name} is already linked to this group.`);
      return;
    }
    setAddMembersError('');
    setAddConflictWarning('');
    setAddStagedMembers((prev) => {
      if (prev.some((m) => String(m.id) === String(custObj.id))) return prev;
      return [...prev, custObj];
    });
    setAddPickerKey((k) => k + 1);
  };

  const handleSaveAddMembers = async (reassign = false) => {
    if (!addTargetGroup || addStagedMembers.length === 0) {
      setAddMembersError('Please select at least one customer to add.');
      return;
    }
    setAddMembersLoading(true);
    setAddMembersError('');
    try {
      const res = await api.addGroupMembers(addTargetGroup.nominee_id, {
        member_ids: addStagedMembers.map((m) => Number(m.id)),
        reassign,
      });
      setShowAddMembersModal(false);
      setSuccessMsg(`Added ${res.assignedCount || addStagedMembers.length} member(s) to ${addTargetGroup.nominee_name}.`);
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.9rem' }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Special Customer Name</div>
              <div style={{ fontWeight: 700 }}>{selectedNominee.nominee_name}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Customer Code</div>
              <div style={{ fontWeight: 600 }}>{selectedNominee.nominee_customer_code || '-'}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Mobile Number</div>
              <div style={{ fontWeight: 600 }}>{selectedNominee.nominee_mobile || '-'}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total Linked Members</div>
              <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{linkedCustomers.length}</div>
            </div>
          </div>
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
                ) : linkedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                      No customers linked to this Special Customer group yet. Click "Add Members" to assign customers.
                    </td>
                  </tr>
                ) : (
                  linkedCustomers.map((cust, idx) => {
                    const loans = Array.isArray(cust.loans) ? cust.loans : [];
                    return (
                      <tr key={cust.id}>
                        <td>{idx + 1}</td>
                        <td>
                          <strong>{cust.customer_name || cust.name}</strong>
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
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontWeight: 600 }}>
                                      <span>{loan.loan_code} ({loan.loan_type})</span>
                                      {inst && <span>Inst #{inst.installment_number}</span>}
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
                              className="btn btn-danger btn-sm"
                              onClick={() => setRemovingMember(cust)}
                              title="Remove from Group"
                            >
                              <Trash2 size={14} /> Remove
                            </button>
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

        {/* View Customer Details Modal (Read-only) */}
        {viewingCustomer && (
          <div className="modal-backdrop">
            <div className="modal-content" style={{ maxWidth: '640px', width: '95%' }}>
              <div className="modal-header">
                <h3 className="modal-title">{viewingCustomer.customer_name || viewingCustomer.name}</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewingCustomer(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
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
          <div className="modal-backdrop">
            <div className="modal-content" style={{ maxWidth: '440px', width: '95%' }}>
              <div className="modal-header">
                <h3 className="modal-title">Remove Member from Group</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRemovingMember(null)}>
                  <X size={16} />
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
      <div className="modal-backdrop">
        <div className="modal-content" style={{ maxWidth: '560px', width: '95%', overflow: 'visible' }}>
          <div className="modal-header">
            <h3 className="modal-title">Add Members to {addTargetGroup.nominee_name}</h3>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAddMembersModal(false)}>
              <X size={16} />
            </button>
          </div>
          <div className="modal-body" style={{ overflow: 'visible', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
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
              <label className="form-label">Search & Select Customers to Add</label>
              <CustomerSelect
                key={addPickerKey}
                value=""
                onChange={handleStageMemberForAdd}
                placeholder="Search by customer name, code, or mobile..."
                allowClear={false}
              />
            </div>

            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Selected Customers ({addStagedMembers.length})
              </div>
              {addStagedMembers.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No customers selected yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '180px', overflowY: 'auto' }}>
                  {addStagedMembers.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.4rem 0.65rem',
                        backgroundColor: 'var(--bg-tertiary)',
                        borderRadius: 'var(--border-radius-sm)',
                        fontSize: '0.85rem',
                      }}
                    >
                      <span>
                        <strong>{m.name}</strong> ({m.customer_code}) {m.mobile ? `- ${m.mobile}` : ''}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setAddStagedMembers((prev) => prev.filter((x) => x.id !== m.id))}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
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
              disabled={addMembersLoading || addStagedMembers.length === 0}
            >
              {addMembersLoading ? 'Saving...' : `Add ${addStagedMembers.length} Member(s)`}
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
            onClick={() => void fetchNominees()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin-icon' : ''} /> {t.refresh || 'Refresh'}
          </button>
        </div>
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
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                    <RefreshCw size={16} className="spin-icon" /> {t.loading || 'Loading...'}
                  </td>
                </tr>
              ) : sortedNominees.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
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

      {/* Create Special Customer Modal */}
      {showCreateGroupModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '600px', width: '95%', overflow: 'visible' }}>
            <div className="modal-header">
              <h3 className="modal-title">Create Special Customer Group</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreateGroupModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ overflow: 'visible', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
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
                    setStagedMembers((prev) => prev.filter((m) => String(m.id) !== String(val)));
                  }}
                  placeholder="Search and select Group Leader..."
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">2. Add Customers Under Selected Group Leader</label>
                <CustomerSelect
                  key={memberPickerKey}
                  value=""
                  onChange={handleStageMemberForCreate}
                  placeholder="Search customers by name, code, or mobile..."
                  allowClear={false}
                />
              </div>

              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Selected Group Members ({stagedMembers.length})
                </div>
                {stagedMembers.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    No members selected yet. You can add multiple customers above before saving.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '200px', overflowY: 'auto' }}>
                    {stagedMembers.map((m, i) => (
                      <div
                        key={m.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.45rem 0.65rem',
                          backgroundColor: 'var(--bg-tertiary)',
                          borderRadius: 'var(--border-radius-sm)',
                          fontSize: '0.85rem',
                        }}
                      >
                        <span>
                          {i + 1}. <strong>{m.name}</strong> ({m.customer_code}) {m.mobile ? `- ${m.mobile}` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setStagedMembers((prev) => prev.filter((x) => x.id !== m.id))}
                          title="Remove from selection"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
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
