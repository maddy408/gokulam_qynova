import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Search, RefreshCw, AlertCircle, X, CheckSquare, Square } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { loadAllCustomers, invalidateCustomerSelectCache } from './CustomerSelect';
import { matchesCustomerSearch, normalizeSearch } from '../utils/searchUtils';

/**
 * Reusable searchable checkbox list for selecting multiple customers
 * under a Special Customer / Group Leader.
 */
export default function CustomerMultiSelect({
  selectedIds = [],
  onChange,
  excludeIds = [],
  placeholder = 'Search customers by name, code, or mobile...',
}) {
  const { t } = useLanguage();
  const [customers, setCustomers] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');

  const fetchList = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setFetchError('');
    try {
      const list = await loadAllCustomers(forceRefresh);
      setCustomers(Array.isArray(list) ? list : []);
    } catch (err) {
      setFetchError(err?.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchList(false);
    const handleChanged = () => {
      invalidateCustomerSelectCache();
      void fetchList(true);
    };
    window.addEventListener('gokulam:customers-changed', handleChanged);
    return () => window.removeEventListener('gokulam:customers-changed', handleChanged);
  }, [fetchList]);

  const excludedSet = useMemo(
    () => new Set((excludeIds || []).map((id) => String(id))),
    [excludeIds]
  );

  const selectedSet = useMemo(
    () => new Set((selectedIds || []).map((id) => String(id))),
    [selectedIds]
  );

  const eligibleCustomers = useMemo(
    () => customers.filter((c) => c && c.id != null && !excludedSet.has(String(c.id))),
    [customers, excludedSet]
  );

  const filteredCustomers = useMemo(() => {
    if (!normalizeSearch(searchQuery)) return eligibleCustomers;
    return eligibleCustomers.filter((c) => matchesCustomerSearch(c, searchQuery));
  }, [eligibleCustomers, searchQuery]);

  const toggleCustomer = (id) => {
    if (!onChange) return;
    const idStr = String(id);
    const next = selectedSet.has(idStr)
      ? selectedIds.filter((x) => String(x) !== idStr)
      : [...selectedIds, Number(id)];
    onChange(next);
  };

  const handleSelectAllVisible = () => {
    if (!onChange) return;
    const nextMap = new Map();
    for (const id of selectedIds) nextMap.set(String(id), Number(id));
    for (const c of filteredCustomers) nextMap.set(String(c.id), Number(c.id));
    onChange(Array.from(nextMap.values()));
  };

  const handleClearAll = () => {
    if (!onChange) return;
    onChange([]);
  };

  const allVisibleSelected =
    filteredCustomers.length > 0 &&
    filteredCustomers.every((c) => selectedSet.has(String(c.id)));

  return (
    <div className="customer-multi-select">
      <div className="customer-multi-select-toolbar">
        <div className="customer-multi-select-search">
          <Search size={14} className="customer-select-search-icon" />
          <input
            type="text"
            className="customer-select-search-input"
            placeholder={placeholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="customer-select-clear-btn"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <div className="customer-multi-select-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={allVisibleSelected ? handleClearAll : handleSelectAllVisible}
            disabled={filteredCustomers.length === 0}
          >
            {allVisibleSelected ? <Square size={13} /> : <CheckSquare size={13} />}
            <span>{allVisibleSelected ? 'Unselect All' : 'Select All'}</span>
          </button>
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleClearAll}
            >
              Clear ({selectedIds.length})
            </button>
          )}
        </div>
      </div>

      <div className="customer-multi-select-list">
        {loading && eligibleCustomers.length === 0 ? (
          <div className="customer-select-status">
            <RefreshCw size={14} className="spin-icon" />
            <span>{t.loading || 'Loading...'}</span>
          </div>
        ) : fetchError && eligibleCustomers.length === 0 ? (
          <div className="customer-select-status is-error">
            <AlertCircle size={14} />
            <span>{fetchError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void fetchList(true)}>
              Retry
            </button>
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="customer-select-empty">
            {t.noCustomersFound || 'No customers found'}
          </div>
        ) : (
          filteredCustomers.map((c) => {
            const checked = selectedSet.has(String(c.id));
            return (
              <label
                key={c.id}
                className={`customer-multi-select-item ${checked ? 'is-checked' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCustomer(c.id)}
                  className="customer-multi-select-checkbox"
                />
                <div className="customer-multi-select-info">
                  <div className="customer-select-option-name">
                    {c.name}
                    {c.nominee_id && (
                      <span className="badge badge-secondary" style={{ marginLeft: '0.45rem', fontSize: '0.68rem' }}>
                        Group: {c.nominee_name || `#${c.nominee_id}`}
                      </span>
                    )}
                  </div>
                  <div className="customer-select-option-meta">
                    {c.customer_code && <span className="customer-select-code">{c.customer_code}</span>}
                    {c.mobile && <span className="customer-select-mobile">{c.mobile}</span>}
                  </div>
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
