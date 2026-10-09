import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { getPaginationRange } from '../utils/pagination';

export default function DataTablePagination({
  currentPage = 1,
  totalItems = 0,
  pageSize = 20,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  showRowsPerPage = true
}) {
  const { lang, t } = useLanguage();

  if (!totalItems || totalItems === 0) return null;

  const numericPageSize = pageSize === 'all' || pageSize === 'All' ? totalItems : Number(pageSize);
  const totalPages = Math.ceil(totalItems / numericPageSize) || 1;

  if (totalPages <= 1 && !showRowsPerPage) return null;

  const startIndex = (currentPage - 1) * numericPageSize + 1;
  const endIndex = Math.min(currentPage * numericPageSize, totalItems);
  const paginationRange = getPaginationRange(currentPage, totalPages);

  return (
    <div className="pagination-container no-print" style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: '0.75rem',
      padding: '0.75rem 0.25rem',
      borderTop: '1px solid var(--border-color)',
      fontSize: '0.85rem'
    }}>
      {/* Entries summary & Rows per page selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <span style={{ color: 'var(--text-secondary)' }}>
          {lang === 'ta'
            ? `${totalItems} பதிவுகளில் ${startIndex} முதல் ${endIndex} வரை காண்பிக்கப்படுகிறது`
            : `Showing ${startIndex} to ${endIndex} of ${totalItems} entries`}
        </span>

        {showRowsPerPage && onPageSizeChange && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label htmlFor="rows-per-page" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {t.rowsPerPage || 'Rows per page'}:
            </label>
            <select
              id="rows-per-page"
              className="rows-per-page-select"
              value={pageSize}
              onChange={(e) => {
                const val = e.target.value === 'all' ? 'all' : Number(e.target.value);
                onPageSizeChange(val);
              }}
            >
              {pageSizeOptions.map(opt => (
                <option key={opt} value={opt}>
                  {opt === 'all' || opt === 'All' ? (t.all || 'All') : opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => onPageChange(1)}
            disabled={currentPage === 1}
            title={t.first || 'First'}
          >
            &laquo;
          </button>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
          >
            {t.prev || 'Prev'}
          </button>

          {paginationRange.map((page, index) => {
            if (page === '...') {
              return (
                <span key={`dots-${index}`} style={{ padding: '0 4px', color: 'var(--text-muted)' }}>
                  ...
                </span>
              );
            }

            return (
              <button
                key={page}
                type="button"
                className={`pagination-btn ${currentPage === page ? 'active' : ''}`}
                onClick={() => onPageChange(page)}
              >
                {page}
              </button>
            );
          })}

          <button
            type="button"
            className="pagination-btn"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
          >
            {t.next || 'Next'}
          </button>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => onPageChange(totalPages)}
            disabled={currentPage === totalPages}
            title={t.last || 'Last'}
          >
            &raquo;
          </button>
        </div>
      )}
    </div>
  );
}
