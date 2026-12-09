import React, { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff, RefreshCw, List } from 'lucide-react';
import {
  checkBackendConnectivity,
  subscribeNetworkStatus,
  startNetworkMonitoring,
} from '../services/networkStatus.js';
import { processSyncQueue } from '../services/syncEngine.js';

function formatSyncTime(isoString) {
  if (!isoString) return null;
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}

export default function NetworkStatusBadge({ onOpenQueueModal }) {
  const [status, setStatus] = useState({
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    isChecking: false,
    lastSyncAt: null,
    pendingCount: 0,
    conflictCount: 0,
    failedCount: 0,
  });
  const [isOpen, setIsOpen] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState('');
  const wrapperRef = useRef(null);

  useEffect(() => {
    startNetworkMonitoring();
    return subscribeNetworkStatus(setStatus);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const handleManualSync = async () => {
    if (isSyncingNow) return;
    setSyncFeedback('');
    setIsSyncingNow(true);
    try {
      const online = await checkBackendConnectivity();
      if (!online) {
        setSyncFeedback('Backend unreachable');
        return;
      }
      const res = await processSyncQueue({ force: true });
      if (res?.stoppedReason === 'auth_expired') {
        setSyncFeedback('Session expired');
      } else if (res?.synced > 0) {
        setSyncFeedback(`Synced ${res.synced} item(s)`);
      } else if (res?.conflicted > 0 || res?.failed > 0) {
        setSyncFeedback('Check queue for errors');
      } else {
        setSyncFeedback('Up to date');
      }
    } catch {
      setSyncFeedback('Sync failed');
    } finally {
      setIsSyncingNow(false);
    }
  };

  const syncTimeLabel = formatSyncTime(status.lastSyncAt);
  const pendingCount = status.pendingCount || 0;
  const titleParts = [
    status.isOnline ? 'Online' : 'Offline',
    `Pending: ${pendingCount}`,
    syncTimeLabel ? `Last sync: ${syncTimeLabel}` : 'No sync yet',
  ];

  return (
    <div className="network-status-wrapper" ref={wrapperRef}>
      <button
        type="button"
        onClick={() => {
          setSyncFeedback('');
          setIsOpen((prev) => !prev);
        }}
        className={`network-status-badge ${status.isOnline ? 'online' : 'offline'}`}
        title={titleParts.join(' | ')}
        aria-label={status.isOnline ? 'Online status' : 'Offline status'}
        aria-expanded={isOpen}
      >
        {status.isOnline ? <Wifi size={16} /> : <WifiOff size={16} />}
        {pendingCount > 0 && (
          <span className="network-pending-badge" aria-label={`${pendingCount} pending`}>
            {pendingCount > 99 ? '99+' : pendingCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="network-status-popover" role="dialog" aria-label="Network and sync status">
          <div className="network-popover-row">
            <span className="network-popover-label">Status</span>
            <span className={`network-popover-status ${status.isOnline ? 'online' : 'offline'}`}>
              {status.isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
              {status.isChecking ? 'Checking...' : status.isOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          <div className="network-popover-row">
            <span className="network-popover-label">Pending Sync</span>
            <span className="network-popover-value">{pendingCount}</span>
          </div>

          {(status.conflictCount > 0 || status.failedCount > 0) && (
            <div className="network-popover-row">
              <span className="network-popover-label">Issues</span>
              <span className="network-popover-value network-popover-danger">
                {status.conflictCount > 0 ? `${status.conflictCount} conflict` : ''}
                {status.conflictCount > 0 && status.failedCount > 0 ? ', ' : ''}
                {status.failedCount > 0 ? `${status.failedCount} failed` : ''}
              </span>
            </div>
          )}

          <div className="network-popover-row">
            <span className="network-popover-label">Last Sync</span>
            <span className="network-popover-value">{syncTimeLabel || 'Not synced yet'}</span>
          </div>

          {syncFeedback && (
            <div className="network-popover-feedback">{syncFeedback}</div>
          )}

          <div className="network-popover-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm network-popover-btn"
              onClick={handleManualSync}
              disabled={isSyncingNow || (typeof navigator !== 'undefined' && navigator.onLine === false)}
            >
              <RefreshCw size={13} className={isSyncingNow ? 'spin-icon' : ''} />
              {isSyncingNow ? 'Syncing...' : 'Sync Now'}
            </button>
            {onOpenQueueModal && (
              <button
                type="button"
                className="btn btn-secondary btn-sm network-popover-btn"
                onClick={() => {
                  setIsOpen(false);
                  onOpenQueueModal();
                }}
                title="Open Sync Queue"
              >
                <List size={13} />
                Queue
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
