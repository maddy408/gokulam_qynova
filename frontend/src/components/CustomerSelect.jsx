import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Search, ChevronDown, X, RefreshCw, AlertCircle } from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { matchesCustomerSearch, normalizeSearch } from '../utils/searchUtils';

let cachedCustomers = null;
let inFlightCustomersPromise = null;

/**
 * Clears the shared CustomerSelect in-memory cache so the next dropdown open
 * or mount fetches the latest customer list from MySQL.
 */
export function invalidateCustomerSelectCache() {
  cachedCustomers = null;
  inFlightCustomersPromise = null;
}

function deduplicateCustomers(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || item.id == null) continue;
    const key = String(item.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function loadAllCustomers(forceRefresh = false) {
  if (!forceRefresh && Array.isArray(cachedCustomers)) {
    return cachedCustomers;
  }
  if (!forceRefresh && inFlightCustomersPromise) {
    return inFlightCustomersPromise;
  }

  inFlightCustomersPromise = api
    .getCustomers({ compact: 1 })
    .then((res) => {
      const raw = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      const deduped = deduplicateCustomers(raw);
      cachedCustomers = deduped;
      return deduped;
    })
    .finally(() => {
      inFlightCustomersPromise = null;
    });

  return inFlightCustomersPromise;
}

/**
 * Reusable searchable CustomerSelect dropdown backed by GET /api/customers?compact=1.
 * Supports searching by customer name, customer code, and mobile number,
 * keyboard navigation, loading/error states, optional "All" item, and clearing.
 */
export default function CustomerSelect({
  value = '',
  onChange,
  customers: externalCustomers = null,
  selectedLabelFallback = '',
  placeholder = 'Select customer...',
  allOptionLabel = '',
  allowAllOption = false,
  allowClear = true,
  required = false,
  disabled = false,
  className = '',
  style = {},
}) {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [internalCustomers, setInternalCustomers] = useState(() => cachedCustomers || []);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const effectiveCustomers = useMemo(() => {
    if (Array.isArray(externalCustomers) && externalCustomers.length > 0) {
      return deduplicateCustomers(externalCustomers);
    }
    return internalCustomers;
  }, [externalCustomers, internalCustomers]);

  const ensureLoaded = useCallback(async (forceRefresh = false) => {
    if (Array.isArray(externalCustomers) && externalCustomers.length > 0 && !forceRefresh) {
      return;
    }
    setLoading(true);
    setFetchError('');
    try {
      const list = await loadAllCustomers(forceRefresh);
      setInternalCustomers(list);
    } catch (err) {
      setFetchError(err?.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [externalCustomers]);

  useEffect(() => {
    if (!externalCustomers) {
      void ensureLoaded(false);
    }
    const handleCustomersChanged = () => {
      invalidateCustomerSelectCache();
      if (!externalCustomers) {
        void ensureLoaded(true);
      }
    };
    window.addEventListener('gokulam:customers-changed', handleCustomersChanged);
    return () => window.removeEventListener('gokulam:customers-changed', handleCustomersChanged);
  }, [externalCustomers, ensureLoaded]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(0);
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const options = listRef.current.querySelectorAll('[role="option"]');
    const activeEl = options[highlightedIndex];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const selectedCustomer = useMemo(() => {
    if (value === '' || value === null || value === undefined) return null;
    const valStr = String(value);
    return effectiveCustomers.find((c) => String(c.id) === valStr) || null;
  }, [effectiveCustomers, value]);

  const displayText = useMemo(() => {
    if (selectedCustomer) {
      const codePart = selectedCustomer.customer_code ? ` (${selectedCustomer.customer_code})` : '';
      const mobilePart = selectedCustomer.mobile ? ` - ${selectedCustomer.mobile}` : '';
      return `${selectedCustomer.name}${codePart}${mobilePart}`;
    }
    if (value && selectedLabelFallback) {
      return selectedLabelFallback;
    }
    if (allowAllOption && !value) {
      return allOptionLabel || t.allCustomers || 'All Customers';
    }
    return '';
  }, [selectedCustomer, value, selectedLabelFallback, allowAllOption, allOptionLabel, t.allCustomers]);

  const filteredCustomers = useMemo(() => {
    if (!normalizeSearch(searchQuery)) return effectiveCustomers;
    return effectiveCustomers.filter((c) => matchesCustomerSearch(c, searchQuery));
  }, [effectiveCustomers, searchQuery]);

  const handleOpenToggle = () => {
    if (disabled) return;
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      setSearchQuery('');
      if (effectiveCustomers.length === 0 || fetchError) {
        void ensureLoaded(true);
      }
    }
  };

  const handleSelect = (customer) => {
    setIsOpen(false);
    setSearchQuery('');
    if (onChange) {
      onChange(customer ? String(customer.id) : '', customer || null);
    }
  };

  const handleClear = (e) => {
    e.stopPropagation();
    setSearchQuery('');
    if (onChange) {
      onChange('', null);
    }
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleOpenToggle();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      return;
    }

    const totalOptions = filteredCustomers.length + (allowAllOption ? 1 : 0);
    if (totalOptions === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < 0 ? 0 : (prev + 1) % totalOptions));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? totalOptions - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      const targetIdx = highlightedIndex >= 0 ? highlightedIndex : 0;
      if (targetIdx < totalOptions) {
        e.preventDefault();
        if (allowAllOption) {
          if (targetIdx === 0) {
            handleSelect(null);
          } else {
            handleSelect(filteredCustomers[targetIdx - 1]);
          }
        } else {
          handleSelect(filteredCustomers[targetIdx]);
        }
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`customer-select ${isOpen ? 'is-open' : ''} ${className}`.trim()}
      style={style}
      onKeyDown={handleKeyDown}
    >
      {/* Hidden native input for HTML5 required form validation */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value ? String(value) : ''}
          onChange={() => {}}
          className="customer-select-hidden-input"
        />
      )}

      <div
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        tabIndex={disabled ? -1 : 0}
        onClick={handleOpenToggle}
        className={`form-control customer-select-trigger ${disabled ? 'is-disabled' : ''}`}
      >
        <span className={`customer-select-value ${!displayText ? 'is-placeholder' : ''}`}>
          {displayText || placeholder}
        </span>

        <span className="customer-select-icons">
          {allowClear && value && !disabled && (
            <button
              type="button"
              className="customer-select-clear-btn"
              onClick={handleClear}
              aria-label="Clear selection"
              title="Clear selection"
            >
              <X size={14} />
            </button>
          )}
          <ChevronDown size={15} className={`customer-select-chevron ${isOpen ? 'is-rotated' : ''}`} />
        </span>
      </div>

      {isOpen && (
        <div className="customer-select-dropdown" role="listbox">
          <div className="customer-select-search-wrap">
            <Search size={14} className="customer-select-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="customer-select-search-input"
              placeholder={t.searchCustomerPlaceholder || 'Search name, code, or mobile...'}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightedIndex(0);
              }}
              onClick={(e) => e.stopPropagation()}
            />
            {searchQuery && (
              <button
                type="button"
                className="customer-select-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div ref={listRef} className="customer-select-list">
            {loading && effectiveCustomers.length === 0 ? (
              <div className="customer-select-status">
                <RefreshCw size={14} className="spin-icon" />
                <span>{t.loading || 'Loading...'}</span>
              </div>
            ) : fetchError && effectiveCustomers.length === 0 ? (
              <div className="customer-select-status is-error">
                <AlertCircle size={14} />
                <span>{fetchError}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    void ensureLoaded(true);
                  }}
                >
                  Retry
                </button>
              </div>
            ) : (
              <>
                {allowAllOption && (
                  <div
                    role="option"
                    aria-selected={!value}
                    className={`customer-select-option is-all-option ${!value ? 'is-selected' : ''} ${highlightedIndex === 0 ? 'is-highlighted' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(0)}
                    onClick={() => handleSelect(null)}
                  >
                    [{allOptionLabel || t.allCustomers || 'All Customers'}]
                  </div>
                )}

                {filteredCustomers.length === 0 ? (
                  <div className="customer-select-empty">
                    {t.noCustomersFound || 'No customers found'}
                  </div>
                ) : (
                  filteredCustomers.map((c, idx) => {
                    const optionIdx = allowAllOption ? idx + 1 : idx;
                    const isSelected = String(value) === String(c.id);
                    const isHighlighted = highlightedIndex === optionIdx;
                    return (
                      <div
                        key={c.id}
                        role="option"
                        aria-selected={isSelected}
                        className={`customer-select-option ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlightedIndex(optionIdx)}
                        onClick={() => handleSelect(c)}
                      >
                        <div className="customer-select-option-name">{c.name}</div>
                        <div className="customer-select-option-meta">
                          {c.customer_code && <span className="customer-select-code">{c.customer_code}</span>}
                          {c.mobile && <span className="customer-select-mobile">{c.mobile}</span>}
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
