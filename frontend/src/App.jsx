import React, { useState, useEffect, Suspense, lazy } from 'react';
import { api } from './services/api';
import { useLanguage } from './i18n/LanguageContext';
import LoginPage from './pages/LoginPage';
import CollectionPage from './pages/CollectionPage';
import { Landmark, UserPlus, UserCheck, FilePlus2, Receipt, Settings, LogOut, LayoutGrid, Users, Sparkles, Globe, Ban } from 'lucide-react';
import NetworkStatusBadge from './components/NetworkStatusBadge';
import SyncQueueModal from './components/SyncQueueModal';
import { refreshOfflineMeta, subscribeNetworkStatus } from './services/networkStatus';
import { processSyncQueue, resumeSyncQueue } from './services/syncEngine';

const SpecialCollectionPage = lazy(() => import('./pages/SpecialCollectionPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const CustomerPage = lazy(() => import('./pages/CustomerPage'));
const NomineePage = lazy(() => import('./pages/NomineePage'));
const LoanPage = lazy(() => import('./pages/LoanPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const CancelledEntriesPage = lazy(() => import('./pages/CancelledEntriesPage'));

export default function App() {
  const { lang, setLang, t } = useLanguage();
  const [authenticated, setAuthenticated] = useState(api.isAuthenticated());
  const [currentPage, setCurrentPage] = useState('collection'); // collection, dashboard, customer, nominees, loan, reports, settings
  const [currentUser, setCurrentUser] = useState(api.getCurrentUser());
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncBanner, setSyncBanner] = useState(null);

  const handleSyncOutcome = (res) => {
    if (!res) return;
    if (res.conflicted > 0 || res.failed > 0) {
      setSyncBanner({
        type: 'danger',
        text: `Offline sync completed with ${res.conflicted || 0} conflict(s) and ${res.failed || 0} failed item(s). Click the status badge to review.`,
      });
    } else if (res.synced > 0) {
      setSyncBanner({
        type: 'success',
        text: `Synchronized ${res.synced} offline collection(s) successfully.`,
      });
    }
  };

  useEffect(() => {
    // Re-validate auth state on mount
    const authState = api.isAuthenticated();
    setAuthenticated(authState);
    if (authState) {
      setCurrentUser(api.getCurrentUser());
      void processSyncQueue({
        onComplete: () => api.syncOfflineCache(),
      })
        .then(handleSyncOutcome)
        .catch((err) => console.warn('Mount queue sync skipped:', err))
        .finally(() => {
          void api.syncOfflineCache().catch((err) => console.warn('Mount cache hydration skipped:', err));
        });
    }

    let wasOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const unsubNetwork = subscribeNetworkStatus((net) => {
      if (!wasOnline && net.isOnline && api.isAuthenticated()) {
        void processSyncQueue({
          force: true,
          onComplete: () => api.syncOfflineCache(),
        })
          .then(handleSyncOutcome)
          .catch((err) => console.warn('Reconnect queue sync failed:', err))
          .finally(() => {
            void api.syncOfflineCache().catch((err) => console.warn('Reconnect cache hydration failed:', err));
          });
      }
      wasOnline = net.isOnline;
    });

    const handleAuthExpired = () => {
      setAuthenticated(false);
      setCurrentUser(null);
    };
    window.addEventListener('gokulam:auth-expired', handleAuthExpired);
    return () => {
      unsubNetwork();
      window.removeEventListener('gokulam:auth-expired', handleAuthExpired);
    };
  }, []);

  const handleLoginSuccess = () => {
    setAuthenticated(true);
    setCurrentUser(api.getCurrentUser());
    refreshOfflineMeta();
    void resumeSyncQueue({ onComplete: () => api.syncOfflineCache() }).catch((err) =>
      console.warn('Post-login queue resume skipped:', err)
    );
    setCurrentPage('collection'); // Redirect to home collection page on login
  };

  const handleLogout = async () => {
    await api.logout();
    setAuthenticated(false);
    setCurrentUser(null);
  };

  const [selectedLoanForCollection, setSelectedLoanForCollection] = useState(null);

  const handleSelectIndividualLoanFromSpecial = (loan) => {
    setSelectedLoanForCollection(loan);
    setCurrentPage('collection');
  };

  if (!authenticated) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'collection':
        return (
          <CollectionPage
            customerType="normal"
            initialLoan={selectedLoanForCollection}
            onClearInitialLoan={() => setSelectedLoanForCollection(null)}
          />
        );
      case 'special_collection':
        return (
          <SpecialCollectionPage
            onSelectIndividualLoan={handleSelectIndividualLoanFromSpecial}
          />
        );
      case 'dashboard':
        return <DashboardPage />;
      case 'customer':
        return <CustomerPage />;
      case 'nominees':
        return <NomineePage onCollectLoan={handleSelectIndividualLoanFromSpecial} />;
      case 'loan':
        return <LoanPage />;
      case 'reports':
        return <ReportsPage />;
      case 'cancelled':
        return <CancelledEntriesPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <CollectionPage customerType="normal" />;
    }
  };

  const getRoleLabel = (role) => {
    if (!role) return t.member;
    const r = role.toLowerCase();
    if (r === 'employee' || r === 'staff' || r === 'member') return t.member;
    if (r === 'admin') return t.admin;
    return role;
  };

  return (
    <div className="app-container">
      {/* Header / Nav */}
      <header className="app-header no-print">
        <div className="brand" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className="brand-icon" style={{ display: 'flex', alignItems: 'center' }}>
            <img src="/logo.png" alt="Logo" style={{ height: '32px', width: 'auto', objectFit: 'contain' }} />
          </span>
          <span>{t.brandName}</span>
        </div>

        <nav className="nav-links">
          <button
            className={`nav-item ${currentPage === 'collection' ? 'active' : ''}`}
            onClick={() => setCurrentPage('collection')}
          >
            <Receipt size={18} /> {t.navCollection}
          </button>
          <button
            className={`nav-item ${currentPage === 'special_collection' ? 'active' : ''}`}
            onClick={() => setCurrentPage('special_collection')}
          >
            <Sparkles size={18} /> {t.navSpecialCollection}
          </button>
          <button
            className={`nav-item ${currentPage === 'dashboard' ? 'active' : ''}`}
            onClick={() => setCurrentPage('dashboard')}
          >
            <LayoutGrid size={18} /> {t.navDashboard}
          </button>
          <button
            className={`nav-item ${currentPage === 'customer' ? 'active' : ''}`}
            onClick={() => setCurrentPage('customer')}
          >
            <UserPlus size={18} /> {t.navCustomers}
          </button>
          <button
            className={`nav-item ${currentPage === 'nominees' ? 'active' : ''}`}
            onClick={() => setCurrentPage('nominees')}
          >
            <UserCheck size={18} /> {t.navSpecialCustomers || t.navNominees}
          </button>
          <button
            className={`nav-item ${currentPage === 'loan' ? 'active' : ''}`}
            onClick={() => setCurrentPage('loan')}
          >
            <FilePlus2 size={18} /> {t.navLoans}
          </button>
          <button
            className={`nav-item ${currentPage === 'reports' ? 'active' : ''}`}
            onClick={() => setCurrentPage('reports')}
          >
            <Users size={18} /> {t.navReports}
          </button>
          <button
            className={`nav-item ${currentPage === 'cancelled' ? 'active' : ''}`}
            onClick={() => setCurrentPage('cancelled')}
          >
            <Ban size={18} /> {t.navCancelled}
          </button>
          {currentUser && (
            <button
              className={`nav-item ${currentPage === 'settings' ? 'active' : ''}`}
              onClick={() => setCurrentPage('settings')}
            >
              <Settings size={18} /> {t.navSettings}
            </button>
          )}
        </nav>

        <div className="user-info" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <NetworkStatusBadge onOpenQueueModal={() => setShowSyncModal(true)} />
          {/* Language Selector */}
          <div className="language-selector" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', background: 'var(--bg-tertiary)', padding: '0.25rem 0.6rem', borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--border-color)' }}>
            <Globe size={16} style={{ color: 'var(--primary)' }} />
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-primary)',
                fontWeight: 600,
                fontSize: '0.85rem',
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              <option value="ta">தமிழ்</option>
              <option value="en">English</option>
            </select>
          </div>

          <span className="user-badge" style={{ textTransform: 'capitalize' }}>
            {currentUser ? `${currentUser.name} (${getRoleLabel(currentUser.role)})` : t.member}
          </span>
          <button className="logout-btn" onClick={handleLogout} title={t.signOut}>
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className="app-main">
        {syncBanner && (
          <div
            className={`alert alert-${syncBanner.type} no-print`}
            style={{ marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>{syncBanner.text}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSyncBanner(null)}
            >
              ×
            </button>
          </div>
        )}
        <Suspense fallback={<div className="empty-state"><p>{t.loading}</p></div>}>
          {renderPage()}
        </Suspense>
      </main>

      <SyncQueueModal
        isOpen={showSyncModal}
        onClose={() => setShowSyncModal(false)}
        onQueueChanged={() => api.syncOfflineCache().catch(() => { })}
      />
    </div>
  );
}
