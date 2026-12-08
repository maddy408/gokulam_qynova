import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, RefreshCw, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { buildReceiptHtml } from '../utils/receipt';
import { getPrinterSettings, printReceipt } from '../utils/printer';

/**
 * Shows a customer receipt (single payment or bulk entry) with Print support.
 *
 * Props:
 *  - collectionId: id of a single payment (a payment that belongs to a bulk entry prints the whole bulk receipt)
 *  - groupCode:    bulk entry code (BULK-...)
 *  - notice:       optional message shown above the preview (e.g. "Collection saved")
 *  - onClose:      close handler
 */
export default function ReceiptModal({ collectionId = null, groupCode = null, notice = '', onClose }) {
  const { lang, t } = useLanguage();
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [perCustomer, setPerCustomer] = useState(false);
  const [savedPrinter] = useState(() => getPrinterSettings());
  const [printMode, setPrintMode] = useState(savedPrinter.printMode);
  const [paperSize, setPaperSize] = useState(savedPrinter.paperSize);
  const [printing, setPrinting] = useState(false);
  const iframeRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.getReceipt(groupCode ? { group: groupCode } : { id: collectionId })
      .then(data => {
        if (active) setReceipt(data);
      })
      .catch(err => {
        if (active) setError(err.message || (lang === 'ta' ? 'ரசீதைப் பெற முடியவில்லை' : 'Unable to load receipt'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [collectionId, groupCode, lang]);

  const html = useMemo(
    () => (receipt ? buildReceiptHtml(receipt, { lang, perCustomer, printMode, paperSize }) : ''),
    [receipt, lang, perCustomer, printMode, paperSize]
  );

  const handlePrint = async () => {
    if (!receipt) return;
    setError('');
    setPrinting(true);
    try {
      await printReceipt({
        iframeEl: iframeRef.current,
        receipt,
        lang,
        perCustomer,
        printMode,
        paperSize,
        settings: savedPrinter
      });
    } catch (err) {
      setError(err.message || (lang === 'ta' ? 'அச்சிட முடியவில்லை' : 'Unable to print receipt'));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="modal-overlay no-print" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-content" style={{ maxWidth: '620px', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header" style={{ marginBottom: '0.75rem' }}>
          <h3 className="modal-title">
            {t.receipt}{receipt ? ` · ${receipt.receipt_no}` : ''}
          </h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.close}>×</button>
        </div>

        {receipt?.is_provisional && (
          <div className="alert alert-warning" style={{ padding: '0.55rem 0.75rem', marginBottom: '0.5rem' }}>
            <Clock size={18} />
            <div>
              <strong>PROVISIONAL RECEIPT – PENDING SYNC</strong>
              <div style={{ fontSize: '0.78rem', marginTop: '0.15rem' }}>
                Receipt: <code>{receipt.receipt_no}</code> · TX: <code>{receipt.client_tx_id}</code> · Status: <strong>{receipt.sync_status || 'pending'}</strong>
              </div>
            </div>
          </div>
        )}

        {notice && !receipt?.is_provisional && (
          <div className="alert alert-success" style={{ padding: '0.5rem 0.75rem' }}>
            <CheckCircle2 size={18} /> {notice}
          </div>
        )}

        {error && (
          <div className="alert alert-danger" style={{ padding: '0.5rem 0.75rem' }}>
            <AlertCircle size={18} /> {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
            <RefreshCw size={20} style={{ animation: 'spin 1.5s linear infinite' }} /> {t.loading}
          </div>
        ) : receipt && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${printMode === 'standard' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setPrintMode('standard')}
                >
                  {t.standardPrint}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${printMode === 'thermal' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setPrintMode('thermal')}
                >
                  {t.thermalPrint}
                </button>
                {printMode === 'thermal' && (
                  <select
                    className="form-control"
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value)}
                    aria-label={t.paperSize}
                    style={{ width: 'auto', padding: '0.25rem 0.5rem', height: '31px', fontSize: '0.82rem' }}
                  >
                    <option value="58mm">58mm</option>
                    <option value="80mm">80mm</option>
                  </select>
                )}
              </div>

              {receipt.customer_count > 1 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input type="checkbox" checked={perCustomer} onChange={(e) => setPerCustomer(e.target.checked)} />
                  {t.separateReceiptPerCustomer} ({receipt.customer_count})
                </label>
              )}
            </div>
            <iframe
              ref={iframeRef}
              title="receipt-preview"
              srcDoc={html}
              style={{
                width: '100%',
                flex: 1,
                minHeight: '420px',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--border-radius-sm)',
                background: '#fff'
              }}
            />
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.85rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t.close}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePrint}
            disabled={loading || printing || !receipt}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <Printer size={16} /> {t.printReceipt}
          </button>
        </div>
      </div>
    </div>
  );
}
