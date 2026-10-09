import React, { useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

/**
 * Asks for confirmation (and an optional reason) before cancelling a collection entry.
 *
 * Props:
 *  - summary:   short description of the entry being cancelled (string or JSX)
 *  - onConfirm: async (reason) => void   — throw to show an error
 *  - onClose:   close handler
 */
export default function CancelEntryModal({ summary, onConfirm, onClose }) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setError(err.message || 'Error');
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay no-print">
      <div className="modal-content" style={{ maxWidth: '460px' }}>
        <div className="modal-header">
          <h3 className="modal-title">{t.cancelEntryTitle}</h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={loading}>×</button>
        </div>

        {error && (
          <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>
            <AlertCircle size={18} /> {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {summary && (
            <div style={{
              backgroundColor: 'var(--bg-tertiary)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--border-radius-sm)',
              padding: '0.6rem 0.75rem',
              fontSize: '0.85rem',
              marginBottom: '0.75rem'
            }}>
              {summary}
            </div>
          )}

          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
            {t.cancelEntryNotice}
          </p>

          <div className="form-group">
            <label className="form-label">{t.cancelReason}</label>
            <textarea
              className="form-control"
              rows="2"
              maxLength={500}
              placeholder={t.cancelReasonPlaceholder}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              autoFocus
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
              {t.keepEntry}
            </button>
            <button type="submit" className="btn btn-danger" disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              {loading && <RefreshCw size={14} style={{ animation: 'spin 1.5s linear infinite' }} />}
              {t.confirmCancel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
