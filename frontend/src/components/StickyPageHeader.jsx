import React from 'react';
import { ArrowLeft } from 'lucide-react';

/**
 * Reusable sticky page header and return/back action bar for detail views.
 * Pins below the main navigation bar while scrolling vertically so the
 * top-right Return / Back button stays accessible without overlapping content.
 */
export default function StickyPageHeader({
  title,
  subtitle,
  onBack,
  backLabel = 'Back to List',
  leftContent,
  rightExtra,
  className = '',
}) {
  return (
    <div className={`page-header sticky-page-header no-print ${className}`.trim()}>
      <div className="sticky-page-header-left">
        {title && <h1 className="page-title">{title}</h1>}
        {subtitle && <span className="sticky-page-subtitle">{subtitle}</span>}
        {leftContent}
      </div>
      <div className="sticky-page-header-actions">
        {rightExtra}
        {onBack && (
          <button
            type="button"
            className="btn btn-secondary btn-sm sticky-return-btn"
            onClick={onBack}
          >
            <ArrowLeft size={16} />
            <span>{backLabel}</span>
          </button>
        )}
      </div>
    </div>
  );
}
