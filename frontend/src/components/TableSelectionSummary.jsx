import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

/**
 * Compact summary bar displayed above a data table when rows are selected.
 */
export function TableSelectionSummary({
  selectedCount = 0,
  totalAmount = 0,
  showAmount = true,
  amountLabel,
  onClear,
  showWhenEmpty = false,
  containerTestId = 'table-selection-summary',
  countTestId = 'selected-row-count',
  amountTestId = 'selected-total-amount',
}) {
  const { lang } = useLanguage();

  if (!showWhenEmpty && selectedCount === 0) {
    return null;
  }

  const defaultAmountLabel =
    lang === 'ta'
      ? 'தேர்ந்தெடுக்கப்பட்ட மொத்தத் தொகை:'
      : 'Selected Total Amount:';

  return (
    <div
      className="no-print"
      data-testid={containerTestId}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.55rem 0.9rem',
        marginBottom: '0.75rem',
        borderRadius: 'var(--border-radius-sm)',
        backgroundColor: selectedCount > 0 ? 'var(--primary-light)' : 'var(--bg-tertiary)',
        border: `1px solid ${selectedCount > 0 ? 'var(--primary)' : 'var(--border-color)'}`,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '1.25rem' }}>
        <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {lang === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட வரிசைகள்:' : 'Selected Rows:'}{' '}
          <strong style={{ color: 'var(--text-primary)' }} data-testid={countTestId}>
            {selectedCount}
          </strong>
        </span>
        {showAmount && (
          <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            {amountLabel || defaultAmountLabel}{' '}
            <strong style={{ color: 'var(--primary)', fontSize: '1rem' }} data-testid={amountTestId}>
              ₹{Number(totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </span>
        )}
      </div>
      {selectedCount > 0 && onClear && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onClear}
        >
          {lang === 'ta' ? 'தேர்வை அழி' : 'Clear Selection'}
        </button>
      )}
    </div>
  );
}

/**
 * Header select-all checkbox with indeterminate support.
 */
export function SelectAllCheckbox({
  checked,
  indeterminate,
  disabled,
  onChange,
  ariaLabel,
}) {
  const { lang } = useLanguage();
  return (
    <input
      type="checkbox"
      aria-label={ariaLabel || (lang === 'ta' ? 'அனைத்தையும் தேர்ந்தெடு' : 'Select all displayed rows')}
      style={{ transform: 'scale(1.15)', cursor: disabled ? 'not-allowed' : 'pointer' }}
      disabled={disabled}
      ref={(el) => {
        if (el) {
          el.indeterminate = Boolean(indeterminate && !checked);
        }
      }}
      checked={Boolean(checked)}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/**
 * Row selection checkbox.
 */
export function RowCheckbox({ checked, onChange, ariaLabel }) {
  return (
    <input
      type="checkbox"
      aria-label={ariaLabel || 'Select row'}
      style={{ transform: 'scale(1.15)', cursor: 'pointer' }}
      checked={Boolean(checked)}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
