import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { ta } from '../i18n/t';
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
        setError(err.message || 'அமைப்புகளைப் பெறுவதில் பிழை.');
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
      setSuccess('கடன் தவணை அட்டவணை அமைப்புகள் வெற்றிகரமாகப் புதுப்பிக்கப்பட்டன!');
    } catch (err) {
      setError(err.message || 'அமைப்புகளைப் புதுப்பிப்பதில் பிழை.');
    } finally {
      setSaveLoading(false);
    }
  };

  if (loading) {
    return <div className="empty-state">{ta.loading}</div>;
  }

  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <div className="card">
        <h3 className="card-title">
          <Settings size={20} className="brand-icon" /> கடன் அட்டவணை அமைப்புகள்
        </h3>

        {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
        {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

        <form onSubmit={handleSubmit}>
          {/* Weekly configuration */}
          <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '1.25rem', marginBottom: '1.25rem' }}>
            <h4 style={{ color: 'var(--primary)', marginBottom: '0.75rem', fontWeight: 600 }}>வாராந்திர சீட்டு அமைப்புகள்</h4>
            <div className="form-group">
              <label className="form-label">வாராந்திர வசூல் நாள்</label>
              <select
                className="form-control"
                value={weeklyDay}
                onChange={(e) => setWeeklyDay(e.target.value)}
              >
                <option value="0">ஞாயிறு</option>
                <option value="1">திங்கள்</option>
                <option value="2">செவ்வாய்</option>
                <option value="3">புதன்</option>
                <option value="4">வியாழன்</option>
                <option value="5">வெள்ளி</option>
                <option value="6">சனி</option>
              </select>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
                உருவாக்கப்படும் அனைத்து வாராந்திர சீட்டுகளின் தவணைகளும் தேர்ந்தெடுக்கப்பட்ட கிழமையில் திட்டமிடப்படும்.
              </span>
            </div>
          </div>

          {/* Monthly configuration */}
          <div>
            <h4 style={{ color: 'var(--primary)', marginBottom: '0.75rem', fontWeight: 600 }}>மாதாந்திர சீட்டு அமைப்புகள்</h4>
            <div className="form-group">
              <label className="form-label">மாதாந்திர வசூல் முறை</label>
              <select
                className="form-control"
                value={monthlyType}
                onChange={(e) => setMonthlyType(e.target.value)}
              >
                <option value="day_of_week">குறிப்பிட்ட வாரம் & கிழமை (எ.கா. 4வது திங்கள்)</option>
                <option value="date_of_month">குறிப்பிட்ட மாதாந்திர தேதி (எ.கா. 4வது தேதி)</option>
              </select>
            </div>

            {monthlyType === 'day_of_week' ? (
              <div className="form-group row">
                <div>
                  <label className="form-label">வார எண்</label>
                  <select
                    className="form-control"
                    value={monthlyWeekNum}
                    onChange={(e) => setMonthlyWeekNum(e.target.value)}
                  >
                    <option value="1">1வது வாரம்</option>
                    <option value="2">2வது வாரம்</option>
                    <option value="3">3வது வாரம்</option>
                    <option value="4">4வது வாரம்</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">கிழமை</label>
                  <select
                    className="form-control"
                    value={monthlyDayOfWeek}
                    onChange={(e) => setMonthlyDayOfWeek(e.target.value)}
                  >
                    <option value="0">ஞாயிறு</option>
                    <option value="1">திங்கள்</option>
                    <option value="2">செவ்வாய்</option>
                    <option value="3">புதன்</option>
                    <option value="4">வியாழன்</option>
                    <option value="5">வெள்ளி</option>
                    <option value="6">சனி</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label">தேதி எண் (1 - 31)</label>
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
              உருவாக்கப்படும் அனைத்து மாதாந்திர சீட்டுகளின் தவணைகளும் இந்த முறையின் அடிப்படையில் திட்டமிடப்படும்.
            </span>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '1.75rem', height: '44px' }}
            disabled={saveLoading}
          >
            {saveLoading ? ta.loading : ta.saveSettings}
          </button>
        </form>
      </div>
    </div>
  );
}
