import React, { useEffect, useState } from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import {
  subscribeNetworkStatus,
  startNetworkMonitoring,
} from '../services/networkStatus.js';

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

  useEffect(() => {
    startNetworkMonitoring();
    return subscribeNetworkStatus(setStatus);
  }, []);

  const syncTimeLabel = formatSyncTime(status.lastSyncAt);
  const titleParts = [
    status.isOnline ? 'Backend API reachable' : 'Offline — backend unreachable',
    syncTimeLabel ? `Last sync: ${syncTimeLabel}` : 'No sync yet',
    `Pending: ${status.pendingCount || 0}`,
    `Conflicts: ${status.conflictCount || 0}`,
    `Failed: ${status.failedCount || 0}`,
  ];

  return (
    <button
      type="button"
      onClick={() => onOpenQueueModal && onOpenQueueModal()}
      className={`network-status-badge ${status.isOnline ? 'online' : 'offline'}`}
      title={`${titleParts.join(' | ')} (Click to open Sync Queue)`}
    >
      {status.isChecking ? (
        <RefreshCw size={14} className="spin-icon" />
      ) : status.isOnline ? (
        <Wifi size={14} />
      ) : (
        <WifiOff size={14} />
      )}
      <span>{status.isOnline ? 'Online' : 'Offline'}</span>
      {status.pendingCount > 0 && (
        <span className="badge badge-warning" style={{ padding: '0.05rem 0.4rem', fontSize: '0.68rem' }}>
          {status.pendingCount} pending
        </span>
      )}
      {status.conflictCount > 0 && (
        <span className="badge badge-danger" style={{ padding: '0.05rem 0.4rem', fontSize: '0.68rem' }}>
          {status.conflictCount} conflict
        </span>
      )}
      {status.failedCount > 0 && (
        <span className="badge badge-danger" style={{ padding: '0.05rem 0.4rem', fontSize: '0.68rem' }}>
          {status.failedCount} failed
        </span>
      )}
      {syncTimeLabel && (
        <span className="network-sync-time">· Synced {syncTimeLabel}</span>
      )}
    </button>
  );
}
