import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { api } from './services/api';
import { useLanguage } from './i18n/LanguageContext';
import LoginPage from './pages/LoginPage';
import CollectionPage from './pages/CollectionPage';
import { Landmark, UserPlus, UserCheck, FilePlus2, Receipt, Settings, LogOut, LayoutGrid, Users, Sparkles, Globe, Ban, Menu, X, Trash2 } from 'lucide-react';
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
const RecycleBinPage = lazy(() => import('./pages/RecycleBinPage'));

export default function App() {
  const { lang, setLang, t } = useLanguage();
  const [authenticated, setAuthenticated] = useState(api.isAuthenticated());
  const [currentPage, setCurrentPage] = useState('collection'); // collection, dashboard, customer, nominees, loan, reports, settings
  const [currentUser, setCurrentUser] = useState(api.getCurrentUser());
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncBanner, setSyncBanner] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const headerRef = useRef(null);

  useEffect(() => {
    if (!authenticated || !headerRef.current) return undefined;
    const el = headerRef.current;
    const updateHeaderHeight = () => {
      document.documentElement.style.setProperty('--app-header-height', `${el.offsetHeight}px`);
    };
    updateHeaderHeight();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateHeaderHeight);
      return () => window.removeEventListener('resize', updateHeaderHeight);
    }
    const ro = new ResizeObserver(updateHeaderHeight);
    ro.observe(el);
    window.addEventListener('resize', updateHeaderHeight);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateHeaderHeight);
    };
  }, [authenticated, mobileMenuOpen, lang]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setMobileMenuOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [mobileMenuOpen]);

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
    setMobileMenuOpen(false);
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
      case 'recycle_bin':
        return <RecycleBinPage />;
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

  const navItems = [
    { id: 'collection', label: t.navBarCollection || t.navCollection, icon: Receipt },
    { id: 'special_collection', label: t.navBarSpecialCollection || t.navSpecialCollection, icon: Sparkles },
    { id: 'dashboard', label: t.navBarDashboard || t.navDashboard, icon: LayoutGrid },
    { id: 'customer', label: t.navBarCustomers || t.navCustomers, icon: UserPlus },
    { id: 'nominees', label: t.navBarSpecialCustomers || t.navSpecialCustomers || t.navNominees, icon: UserCheck },
    { id: 'loan', label: t.navBarLoans || t.navLoans, icon: FilePlus2 },
    { id: 'reports', label: t.navBarReports || t.navReports, icon: Users },
    { id: 'cancelled', label: t.navBarCancelled || t.navCancelled, icon: Ban },
    ...(currentUser?.role?.toLowerCase() === 'admin'
      ? [{ id: 'recycle_bin', label: 'Recycle Bin', icon: Trash2 }]
      : []),
    ...(currentUser
      ? [{ id: 'settings', label: t.navBarSettings || t.navSettings, icon: Settings }]
      : []),
  ];

  const handleNavSelect = (pageId) => {
    setCurrentPage(pageId);
    setMobileMenuOpen(false);
  };

  return (
    <div className="app-container">
      {/* Header / Nav */}
      <header className="app-header no-print" ref={headerRef}>
        <div className="header-top">
          <div className="header-left">
            <button
              type="button"
              className="hamburger-btn"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="brand">
              <span className="brand-icon">
                <img src="/logo.png" alt="Logo" className="brand-logo-img" />
              </span>
              <span>{t.brandName}</span>
            </div>
          </div>

          <div className="user-info">
            <NetworkStatusBadge onOpenQueueModal={() => setShowSyncModal(true)} />
            {/* Language Selector */}
            <div className="language-selector">
              <Globe size={16} className="language-selector-icon" />
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                aria-label="Language"
                className="language-select"
              >
                <option value="ta">தமிழ்</option>
                <option value="en">English</option>
              </select>
            </div>

            <span className="user-badge" style={{ textTransform: 'capitalize' }}>
              {currentUser ? `${currentUser.name} (${getRoleLabel(currentUser.role)})` : t.member}
            </span>
            <button className="logout-btn" onClick={handleLogout} title={t.signOut} aria-label={t.signOut}>
              <LogOut size={18} />
            </button>
          </div>
        </div>

        <nav className={`nav-links ${mobileMenuOpen ? 'mobile-open' : ''}`} aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${currentPage === id ? 'active' : ''}`}
              onClick={() => handleNavSelect(id)}
              title={label}
            >
              <Icon size={16} strokeWidth={1.9} />
              <span className="nav-item-label">{label}</span>
            </button>
          ))}
        </nav>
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
