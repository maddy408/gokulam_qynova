import React, { useState, useEffect } from 'react';
import { api } from './services/api';
import { ta } from './i18n/t';
import LoginPage from './pages/LoginPage';
import CollectionPage from './pages/CollectionPage';
import SpecialCollectionPage from './pages/SpecialCollectionPage';
import DashboardPage from './pages/DashboardPage';
import CustomerPage from './pages/CustomerPage';
import LoanPage from './pages/LoanPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';
import { Landmark, UserPlus, FilePlus2, Receipt, Settings, LogOut, LayoutGrid, Users, Sparkles } from 'lucide-react';

export default function App() {
  const [authenticated, setAuthenticated] = useState(api.isAuthenticated());
  const [currentPage, setCurrentPage] = useState('collection'); // collection, dashboard, customer, loan, reports, settings
  const [currentUser, setCurrentUser] = useState(api.getCurrentUser());

  useEffect(() => {
    // Re-validate auth state on mount
    const authState = api.isAuthenticated();
    setAuthenticated(authState);
    if (authState) {
      setCurrentUser(api.getCurrentUser());
    }
  }, []);

  const handleLoginSuccess = () => {
    setAuthenticated(true);
    setCurrentUser(api.getCurrentUser());
    setCurrentPage('collection'); // Redirect to home collection page on login
  };

  const handleLogout = async () => {
    await api.logout();
    setAuthenticated(false);
    setCurrentUser(null);
  };

  if (!authenticated) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'collection':
        return <CollectionPage customerType="default" />;
      case 'special_collection':
        return <SpecialCollectionPage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'customer':
        return <CustomerPage />;
      case 'loan':
        return <LoanPage />;
      case 'reports':
        return <ReportsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <CollectionPage customerType="default" />;
    }
  };

  const getRoleLabel = (role) => {
    if (!role) return ta.member;
    const r = role.toLowerCase();
    if (r === 'employee' || r === 'staff' || r === 'member') return ta.member;
    if (r === 'admin') return ta.admin;
    return role;
  };

  return (
    <div className="app-container">
      {/* Header / Nav */}
      <header className="app-header no-print">
        <div className="brand">
          <span className="brand-icon">
            <Landmark size={24} />
          </span>
          <span>{ta.brandName}</span>
        </div>

        <nav className="nav-links">
          <button
            className={`nav-item ${currentPage === 'collection' ? 'active' : ''}`}
            onClick={() => setCurrentPage('collection')}
          >
            <Receipt size={18} /> {ta.navCollection}
          </button>
          <button
            className={`nav-item ${currentPage === 'special_collection' ? 'active' : ''}`}
            onClick={() => setCurrentPage('special_collection')}
          >
            <Sparkles size={18} /> {ta.navSpecialCollection}
          </button>
          <button
            className={`nav-item ${currentPage === 'dashboard' ? 'active' : ''}`}
            onClick={() => setCurrentPage('dashboard')}
          >
            <LayoutGrid size={18} /> {ta.navDashboard}
          </button>
          <button
            className={`nav-item ${currentPage === 'customer' ? 'active' : ''}`}
            onClick={() => setCurrentPage('customer')}
          >
            <UserPlus size={18} /> {ta.navCustomers}
          </button>
          <button
            className={`nav-item ${currentPage === 'loan' ? 'active' : ''}`}
            onClick={() => setCurrentPage('loan')}
          >
            <FilePlus2 size={18} /> {ta.navLoans}
          </button>
          <button
            className={`nav-item ${currentPage === 'reports' ? 'active' : ''}`}
            onClick={() => setCurrentPage('reports')}
          >
            <Users size={18} /> {ta.navReports}
          </button>
          {currentUser && (
            <button
              className={`nav-item ${currentPage === 'settings' ? 'active' : ''}`}
              onClick={() => setCurrentPage('settings')}
            >
              <Settings size={18} /> {ta.navSettings}
            </button>
          )}
        </nav>

        <div className="user-info">
          <span className="user-badge" style={{ textTransform: 'capitalize' }}>
            {currentUser ? `${currentUser.name} (${getRoleLabel(currentUser.role)})` : ta.member}
          </span>
          <button className="logout-btn" onClick={handleLogout} title={ta.signOut}>
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className="app-main">
        {renderPage()}
      </main>
    </div>
  );
}
