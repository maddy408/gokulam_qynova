import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { Settings, CheckCircle2, AlertCircle } from 'lucide-react';

export default function SettingsPage() {
  const [weeklyDay, setWeeklyDay] = useState(1); // 1 = Monday
  const [monthlyType, setMonthlyType] = useState('day_of_week'); // day_of_week or date_of_month
  const [monthlyWeekNum, setMonthlyWeekNum] = useState(4); // 4 = 4th week
  const [monthlyDayOfWeek, setMonthlyDayOfWeek] = useState(1); // 1 = Monday
  const [monthlyDateNum, setMonthlyDateNum] = useState(4); // 4 = 4th date

  const [loading, setLoading] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Fetch active settings on mount
  useEffect(() => {
    const fetchSettingsData = async () => {
      try {
        const data = await api.getSettings();
        setWeeklyDay(data.weekly_collection_day);
        setMonthlyType(data.monthly_collection_type);
        setMonthlyWeekNum(data.monthly_collection_day_week_number);
        setMonthlyDayOfWeek(data.monthly_collection_day_of_week);
        setMonthlyDateNum(data.monthly_collection_date_number);
      } catch (err) {
        setError(err.message || 'Error fetching active settings.');
      } finally {
        setLoading(false);
      }
    };
    fetchSettingsData();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaveLoading(true);

    try {
      const payload = {
        weekly_collection_day: parseInt(weeklyDay),
        monthly_collection_type: monthlyType,
        monthly_collection_day_week_number: parseInt(monthlyWeekNum),
        monthly_collection_day_of_week: parseInt(monthlyDayOfWeek),
        monthly_collection_date_number: parseInt(monthlyDateNum)
      };

      await api.updateSettings(payload);
      setSuccess('Loan scheduling configurations updated successfully!');
    } catch (err) {
      setError(err.message || 'Error updating settings.');
    } finally {
      setSaveLoading(false);
    }
  };

  if (loading) {
    return <div className="empty-state">Loading active settings configurations...</div>;
  }

  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <div className="card">
        <h3 className="card-title">
          <Settings size={20} className="brand-icon" /> Loan Scheduling Settings
        </h3>

        {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          {/* Weekly configuration */}
          <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '1.25rem', marginBottom: '1.25rem' }}>
            <h4 style={{ color: 'var(--primary)', marginBottom: '0.75rem', fontWeight: 600 }}>Weekly Chit settings</h4>
            <div className="form-group">
              <label className="form-label">Weekly Collection Day</label>
              <select
                className="form-control"
                value={weeklyDay}
                onChange={(e) => setWeeklyDay(e.target.value)}
              >
                <option value="0">Sunday</option>
                <option value="1">Monday</option>
                <option value="2">Tuesday</option>
                <option value="3">Wednesday</option>
                <option value="4">Thursday</option>
                <option value="5">Friday</option>
                <option value="6">Saturday</option>
              </select>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
                All weekly loans created will be scheduled on successive days matching this selection.
              </span>
            </div>
          </div>

          {/* Monthly configuration */}
          <div>
            <h4 style={{ color: 'var(--primary)', marginBottom: '0.75rem', fontWeight: 600 }}>Monthly Chit settings</h4>
            <div className="form-group">
              <label className="form-label">Monthly Collection Basis</label>
              <select
                className="form-control"
                value={monthlyType}
                onChange={(e) => setMonthlyType(e.target.value)}
              >
                <option value="day_of_week">Specific Day of Week (e.g. 4th Monday)</option>
                <option value="date_of_month">Specific Date of Month (e.g. 4th date)</option>
              </select>
            </div>

            {monthlyType === 'day_of_week' ? (
              <div className="form-group row">
                <div>
                  <label className="form-label">Week Number</label>
                  <select
                    className="form-control"
                    value={monthlyWeekNum}
                    onChange={(e) => setMonthlyWeekNum(e.target.value)}
                  >
                    <option value="1">1st Week</option>
                    <option value="2">2nd Week</option>
                    <option value="3">3rd Week</option>
                    <option value="4">4th Week</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Weekday</label>
                  <select
                    className="form-control"
                    value={monthlyDayOfWeek}
                    onChange={(e) => setMonthlyDayOfWeek(e.target.value)}
                  >
                    <option value="0">Sunday</option>
                    <option value="1">Monday</option>
                    <option value="2">Tuesday</option>
                    <option value="3">Wednesday</option>
                    <option value="4">Thursday</option>
                    <option value="5">Friday</option>
                    <option value="6">Saturday</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label">Date Number (1 - 31)</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  className="form-control"
                  value={monthlyDateNum}
                  onChange={(e) => setMonthlyDateNum(e.target.value)}
                  required
                />
              </div>
            )}
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
              All monthly loans created will be scheduled on this recurring schedule basis.
            </span>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '1.75rem', height: '44px' }}
            disabled={saveLoading}
          >
            {saveLoading ? 'Saving Configurations...' : 'Save Settings'}
          </button>
        </form>
      </div>
    </div>
  );
}
