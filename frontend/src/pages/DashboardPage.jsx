import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Wallet, RefreshCw, CalendarRange, Clock, TrendingUp, AlertCircle } from 'lucide-react';

export default function DashboardPage() {
  const { t } = useLanguage();
  const [stats, setStats] = useState({
    weekly: { collected: 0, pending: 0, disbursed: 0 },
    monthly: { collected: 0, pending: 0, disbursed: 0 },
    total: { collected: 0, pending: 0, disbursed: 0 }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStats = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getDashboardStats();
      setStats(data);
    } catch (err) {
      setError(err.message || 'நிதிப் புள்ளிவிவரங்களைப் பெறுவதில் பிழை.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  if (loading) {
    return (
      <div className="empty-state">
        <RefreshCw className="empty-icon" size={32} style={{ animation: 'spin 1.5s linear infinite' }} />
        <p>{ta.loading}</p>
        <style>{`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  // Calculate percentages
  const weeklyTotal = stats.weekly.collected + stats.weekly.pending;
  const weeklyCollectedPercent = weeklyTotal > 0 ? Math.round((stats.weekly.collected / weeklyTotal) * 100) : 0;

  const monthlyTotal = stats.monthly.collected + stats.monthly.pending;
  const monthlyCollectedPercent = monthlyTotal > 0 ? Math.round((stats.monthly.collected / monthlyTotal) * 100) : 0;

  const totalSum = stats.total.collected + stats.total.pending;
  const totalCollectedPercent = totalSum > 0 ? Math.round((stats.total.collected / totalSum) * 100) : 0;

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">{ta.navDashboard}</h1>
        <button className="btn btn-secondary btn-sm" onClick={fetchStats}>
          <RefreshCw size={16} /> புதுப்பி
        </button>
      </div>

      {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

      {/* Stats Cards */}
      <div className="stats-grid">
        {/* Total Collected */}
        <div className="stat-card primary">
          <div className="stat-icon-wrapper">
            <TrendingUp size={24} />
          </div>
          <div className="stat-details">
            <div className="stat-label">மொத்த வசூல் தொகை</div>
            <div className="stat-value">₹{stats.total.collected.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="stat-subtext">இதுவரை வசூலிக்கப்பட்ட ரொக்கம்</div>
            <div className="stat-breakdown">
              <span>வாராந்திரம்: <strong>₹{stats.weekly.collected.toLocaleString('en-IN')}</strong></span>
              <span>மாதாந்திரம்: <strong>₹{stats.monthly.collected.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>

        {/* Total Pending */}
        <div className="stat-card warning">
          <div className="stat-icon-wrapper">
            <Clock size={24} />
          </div>
          <div className="stat-details">
            <div className="stat-label">{ta.totalOutstanding}</div>
            <div className="stat-value" style={{ color: 'var(--warning)' }}>
              ₹{stats.total.pending.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="stat-subtext">வசூலாக வேண்டிய மொத்த நிலுவை</div>
            <div className="stat-breakdown">
              <span>வாராந்திரம்: <strong>₹{stats.weekly.pending.toLocaleString('en-IN')}</strong></span>
              <span>மாதாந்திரம்: <strong>₹{stats.monthly.pending.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>

        {/* Total Disbursed */}
        <div className="stat-card info">
          <div className="stat-icon-wrapper">
            <Wallet size={24} />
          </div>
          <div className="stat-details">
            <div className="stat-label">மொத்த தொகையளிப்பு</div>
            <div className="stat-value" style={{ color: 'var(--info)' }}>
              ₹{stats.total.disbursed.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="stat-subtext">வழங்கப்பட்ட மொத்த நிதி</div>
            <div className="stat-breakdown">
              <span>வாராந்திரம்: <strong>₹{stats.weekly.disbursed.toLocaleString('en-IN')}</strong></span>
              <span>மாதாந்திரம்: <strong>₹{stats.monthly.disbursed.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Dynamic Progress Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', marginTop: '1.5rem' }}>
        {/* Weekly Progress */}
        <div className="card">
          <h3 className="card-title"><CalendarRange size={18} className="brand-icon" /> வாராந்திர சீட்டு செயல்பாடு</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>வசூல் விகிதம்</span>
              <strong>{weeklyCollectedPercent}% ({weeklyCollectedPercent === 0 && weeklyTotal === 0 ? 'நடப்பு கடன்கள் இல்லை' : `₹${stats.weekly.collected.toLocaleString('en-IN')} / ₹${weeklyTotal.toLocaleString('en-IN')}`})</strong>
            </div>
            <div style={{ height: '8px', backgroundColor: 'var(--bg-primary)', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${weeklyCollectedPercent}%`, backgroundColor: 'var(--primary)', transition: 'width 0.5s ease' }}></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem', fontSize: '0.85rem' }}>
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--border-color)' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>வசூலானது</span>
                <strong style={{ color: 'var(--primary)', fontSize: '1rem' }}>₹{stats.weekly.collected.toLocaleString('en-IN')}</strong>
              </div>
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--border-color)' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>நிலுவையில் உள்ளது</span>
                <strong style={{ color: 'var(--warning)', fontSize: '1rem' }}>₹{stats.weekly.pending.toLocaleString('en-IN')}</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Monthly Progress */}
        <div className="card">
          <h3 className="card-title"><CalendarRange size={18} className="brand-icon" /> மாதாந்திர சீட்டு செயல்பாடு</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>வசூல் விகிதம்</span>
              <strong>{monthlyCollectedPercent}% ({monthlyCollectedPercent === 0 && monthlyTotal === 0 ? 'நடப்பு கடன்கள் இல்லை' : `₹${stats.monthly.collected.toLocaleString('en-IN')} / ₹${monthlyTotal.toLocaleString('en-IN')}`})</strong>
            </div>
            <div style={{ height: '8px', backgroundColor: 'var(--bg-primary)', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${monthlyCollectedPercent}%`, backgroundColor: 'var(--primary)', transition: 'width 0.5s ease' }}></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem', fontSize: '0.85rem' }}>
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--border-color)' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>வசூலானது</span>
                <strong style={{ color: 'var(--primary)', fontSize: '1rem' }}>₹{stats.monthly.collected.toLocaleString('en-IN')}</strong>
              </div>
              <div style={{ backgroundColor: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--border-color)' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>நிலுவையில் உள்ளது</span>
                <strong style={{ color: 'var(--warning)', fontSize: '1rem' }}>₹{stats.monthly.pending.toLocaleString('en-IN')}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
