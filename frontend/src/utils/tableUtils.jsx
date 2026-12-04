import React from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';

/**
 * Sorts an array of objects by a given field key and order ('asc' | 'desc')
 */
export function sortTableData(data, sortField, sortOrder = 'asc') {
  if (!data || !Array.isArray(data) || !sortField) return data;

  const sorted = [...data].sort((a, b) => {
    let valA = a[sortField];
    let valB = b[sortField];

    // Treat null/undefined as empty values
    if (valA === null || valA === undefined) valA = '';
    if (valB === null || valB === undefined) valB = '';

    // Numeric comparison if both are numbers or numeric strings
    const numA = parseFloat(String(valA).replace(/[^0-9.-]+/g, ''));
    const numB = parseFloat(String(valB).replace(/[^0-9.-]+/g, ''));
    
    // Check if values can be parsed as numbers (and are not dates or complex strings)
    const isNumA = !isNaN(numA) && String(valA).trim() !== '' && !String(valA).includes('-');
    const isNumB = !isNaN(numB) && String(valB).trim() !== '' && !String(valB).includes('-');

    if (isNumA && isNumB && typeof valA !== 'string' && typeof valB !== 'string') {
      return sortOrder === 'asc' ? numA - numB : numB - numA;
    }

    // Compare ISO / SQL date or timestamp strings chronologically before code-number extraction
    const isDateLikeA = /^\d{4}-\d{2}-\d{2}/.test(String(valA));
    const isDateLikeB = /^\d{4}-\d{2}-\d{2}/.test(String(valB));
    if (isDateLikeA && isDateLikeB) {
      const tA = Date.parse(String(valA).replace(' ', 'T'));
      const tB = Date.parse(String(valB).replace(' ', 'T'));
      if (!isNaN(tA) && !isNaN(tB) && tA !== tB) {
        return sortOrder === 'asc' ? tA - tB : tB - tA;
      }
    } else {
      // Attempt code-style numeric extraction (e.g. "LOAN-12" vs "LOAN-2")
      const codeMatchA = String(valA).match(/\d+/);
      const codeMatchB = String(valB).match(/\d+/);
      if (codeMatchA && codeMatchB && String(valA).replace(/\d+/g, '') === String(valB).replace(/\d+/g, '')) {
        const nA = parseInt(codeMatchA[0], 10);
        const nB = parseInt(codeMatchB[0], 10);
        return sortOrder === 'asc' ? nA - nB : nB - nA;
      }
    }

    // Default string comparison
    const strA = String(valA).toLowerCase();
    const strB = String(valB).toLowerCase();

    if (strA < strB) return sortOrder === 'asc' ? -1 : 1;
    if (strA > strB) return sortOrder === 'asc' ? 1 : -1;

    // Secondary tiebreaker by transaction ID when timestamps are identical
    if (sortField === 'created_at' && a.id !== undefined && b.id !== undefined) {
      return sortOrder === 'asc' ? Number(a.id) - Number(b.id) : Number(b.id) - Number(a.id);
    }
    return 0;
  });

  return sorted;
}

/**
 * Reusable component for rendering a sortable table header cell
 */
export function SortableHeader({ label, field, currentSortField, currentSortOrder, onSort, style = {} }) {
  const isActive = currentSortField === field;

  const handleClick = () => {
    if (isActive) {
      onSort(field, currentSortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      onSort(field, 'asc');
    }
  };

  return (
    <th
      className="sortable-header"
      onClick={handleClick}
      style={{ ...style, cursor: 'pointer', userSelect: 'none' }}
      title={`Click to sort by ${label}`}
    >
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', width: '100%', justifyContent: style.textAlign === 'right' ? 'flex-end' : 'flex-start' }}>
        <span>{label}</span>
        <span className={`sort-icon ${isActive ? 'active' : ''}`}>
          {isActive ? (
            currentSortOrder === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />
          ) : (
            <ArrowUpDown size={13} style={{ opacity: 0.4 }} />
          )}
        </span>
      </div>
    </th>
  );
}
