import React, { useState, useEffect, useMemo, useRef } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Settings, CheckCircle2, AlertCircle, Globe, Key, Eye, EyeOff, Printer, WifiOff } from 'lucide-react';
import { subscribeNetworkStatus } from '../services/networkStatus';
import { buildReceiptHtml, getSampleReceipt } from '../utils/receipt';
import {
  getPrinterSettings,
  savePrinterSettings,
  getPrinterCapabilities,
  connectSerialPrinter,
  connectUsbPrinter,
  printReceipt
} from '../utils/printer';

export default function SettingsPage() {
  const { lang, setLang, t } = useLanguage();
  const [weeklyDay, setWeeklyDay] = useState(1); // 1 = Monday
  const [monthlyType, setMonthlyType] = useState('day_of_week'); // day_of_week or date_of_month
  const [monthlyWeekNum, setMonthlyWeekNum] = useState(4); // 4 = 4th week
  const [monthlyDayOfWeek, setMonthlyDayOfWeek] = useState(1); // 1 = Monday
  const [monthlyDateNum, setMonthlyDateNum] = useState(4); // 4 = 4th date

  const [loading, setLoading] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Change Password State
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Printer & Receipt Settings State (saved locally without touching loan_settings DB)
  const [printerSettings, setPrinterSettings] = useState(() => getPrinterSettings());
  const [printerSuccess, setPrinterSuccess] = useState('');
  const [printerError, setPrinterError] = useState('');
  const [testPrinting, setTestPrinting] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const previewIframeRef = useRef(null);
  const printerCaps = useMemo(() => getPrinterCapabilities(), []);

  useEffect(() => {
    return subscribeNetworkStatus((s) => setIsOnline(s.isOnline));
  }, []);
  const sampleReceipt = useMemo(() => getSampleReceipt(), []);
  const sampleReceiptHtml = useMemo(
    () => buildReceiptHtml(sampleReceipt, {
      lang,
      printMode: printerSettings.printMode,
      paperSize: printerSettings.paperSize
    }),
    [sampleReceipt, lang, printerSettings.printMode, printerSettings.paperSize]
  );

  const handlePrinterField = (field, value) => {
    setPrinterSettings((prev) => ({ ...prev, [field]: value }));
    setPrinterSuccess('');
    setPrinterError('');
  };

  const handleSavePrinter = (e) => {
    e.preventDefault();
    setPrinterError('');
    const saved = savePrinterSettings(printerSettings);
    setPrinterSettings(saved);
    setPrinterSuccess(t.printerSettingsSaved);
  };

  const handleConnectPrinter = async () => {
    setPrinterError('');
    setPrinterSuccess('');
    try {
      const result = printerSettings.connectionType === 'serial'
        ? await connectSerialPrinter(printerSettings.baudRate)
        : await connectUsbPrinter();
      const updated = savePrinterSettings({ ...printerSettings, deviceLabel: result.label });
      setPrinterSettings(updated);
      setPrinterSuccess(`${t.connectedDevice}: ${result.label}`);
    } catch (err) {
      setPrinterError(err.message || 'Unable to connect printer.');
    }
  };

  const handleTestPrint = async () => {
    setPrinterError('');
    setPrinterSuccess('');
    setTestPrinting(true);
    try {
      await printReceipt({
        iframeEl: previewIframeRef.current,
        receipt: sampleReceipt,
        lang,
        printMode: printerSettings.printMode,
        paperSize: printerSettings.paperSize,
        settings: printerSettings
      });
      setPrinterSuccess(t.testPrintSuccess);
    } catch (err) {
      setPrinterError(err.message || 'Test print failed.');
    } finally {
      setTestPrinting(false);
    }
  };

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
        setError(err.message || 'Error loading settings.');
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
      setSuccess('Settings updated successfully!');
    } catch (err) {
      setError(err.message || 'Error updating settings.');
    } finally {
      setSaveLoading(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (newPassword !== confirmPassword) {
      setPwError(t.passwordMismatch);
      return;
    }

    setPwLoading(true);
    try {
      await api.changePassword(oldPassword, newPassword);
      setPwSuccess(t.passwordChangedSuccess);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwError(err.message || 'Error updating password.');
    } finally {
      setPwLoading(false);
    }
  };

  if (loading) {
    return <div className="empty-state">{t.loading}</div>;
  }

  return (
    <div className="settings-page-layout">
      {!isOnline && (
        <div className="alert alert-warning" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <WifiOff size={18} />
          <span>Offline Mode — Language & printer settings are saved locally. Collection schedule settings and password changes require an internet connection.</span>
        </div>
      )}
      <div className="settings-page-grid">
        <div className="settings-page-column">
          {/* Language Settings Card */}
          <div className="card" style={{ margin: 0 }}>
            <h3 className="card-title">
              <Globe size={20} className="brand-icon" /> {t.languageSettings}
            </h3>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t.selectLanguage}</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className={`btn ${lang === 'ta' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setLang('ta')}
                  style={{ height: '45px', fontWeight: 600, fontSize: '1rem' }}
                >
                  தமிழ் (Tamil)
                </button>
                <button
                  type="button"
                  className={`btn ${lang === 'en' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setLang('en')}
                  style={{ height: '45px', fontWeight: 600, fontSize: '1rem' }}
                >
                  English
                </button>
              </div>
            </div>
          </div>

          {/* Loan Scheduling Settings Card */}
          <div className="card" style={{ margin: 0 }}>
            <h3 className="card-title">
              <Settings size={20} className="brand-icon" /> {t.settingsTitle}
            </h3>

            {success && <div className="alert alert-success"><CheckCircle2 size={18} /> {success}</div>}
            {error && <div className="alert alert-danger"><AlertCircle size={18} /> {error}</div>}

            <form onSubmit={handleSubmit}>
              {/* Weekly configuration */}
              <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', marginBottom: '0.75rem' }}>
                <h4 style={{ color: 'var(--primary)', marginBottom: '0.5rem', fontWeight: 600 }}>{t.weeklyChitSettings}</h4>
                <div className="form-group">
                  <label className="form-label">{t.weeklyCollectionDay}</label>
                  <select
                    className="form-control"
                    value={weeklyDay}
                    onChange={(e) => setWeeklyDay(e.target.value)}
                  >
                    <option value="0">{t.days[0]}</option>
                    <option value="1">{t.days[1]}</option>
                    <option value="2">{t.days[2]}</option>
                    <option value="3">{t.days[3]}</option>
                    <option value="4">{t.days[4]}</option>
                    <option value="5">{t.days[5]}</option>
                    <option value="6">{t.days[6]}</option>
                  </select>
                </div>
              </div>

              {/* Monthly configuration */}
              <div>
                <h4 style={{ color: 'var(--primary)', marginBottom: '0.5rem', fontWeight: 600 }}>{t.monthlyChitSettings}</h4>
                <div className="form-group">
                  <label className="form-label">{t.monthlyCollectionBasis}</label>
                  <select
                    className="form-control"
                    value={monthlyType}
                    onChange={(e) => setMonthlyType(e.target.value)}
                  >
                    <option value="day_of_week">{t.specificDayOfWeek}</option>
                    <option value="date_of_month">{t.specificDateOfMonth}</option>
                  </select>
                </div>

                {monthlyType === 'day_of_week' ? (
                  <div className="form-group row">
                    <div>
                      <label className="form-label">{t.weekNumber}</label>
                      <select
                        className="form-control"
                        value={monthlyWeekNum}
                        onChange={(e) => setMonthlyWeekNum(e.target.value)}
                      >
                        <option value="1">{t.weeks[0]}</option>
                        <option value="2">{t.weeks[1]}</option>
                        <option value="3">{t.weeks[2]}</option>
                        <option value="4">{t.weeks[3]}</option>
                      </select>
                    </div>
                    <div>
                      <label className="form-label">{t.weekday}</label>
                      <select
                        className="form-control"
                        value={monthlyDayOfWeek}
                        onChange={(e) => setMonthlyDayOfWeek(e.target.value)}
                      >
                        <option value="0">{t.days[0]}</option>
                        <option value="1">{t.days[1]}</option>
                        <option value="2">{t.days[2]}</option>
                        <option value="3">{t.days[3]}</option>
                        <option value="4">{t.days[4]}</option>
                        <option value="5">{t.days[5]}</option>
                        <option value="6">{t.days[6]}</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="form-group">
                    <label className="form-label">{t.dateNumber}</label>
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
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1.25rem', height: '44px' }}
                disabled={saveLoading || !isOnline}
              >
                {saveLoading ? t.loading : t.saveSettings}
              </button>
            </form>
          </div>

          {/* Change Password Card */}
          <div className="card" style={{ margin: 0 }}>
            <h3 className="card-title">
              <Key size={20} className="brand-icon" /> {t.changePasswordTitle}
            </h3>

            {pwSuccess && <div className="alert alert-success"><CheckCircle2 size={18} /> {pwSuccess}</div>}
            {pwError && <div className="alert alert-danger"><AlertCircle size={18} /> {pwError}</div>}

            <form onSubmit={handlePasswordSubmit}>
              <div className="form-group">
                <label className="form-label">{t.oldPassword}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showOldPassword ? "text" : "password"}
                    className="form-control"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    style={{ paddingRight: '2.5rem' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldPassword(!showOldPassword)}
                    style={{
                      position: 'absolute',
                      right: '0.75rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {showOldPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">{t.newPassword}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNewPassword ? "text" : "password"}
                    className="form-control"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ paddingRight: '2.5rem' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    style={{
                      position: 'absolute',
                      right: '0.75rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">{t.confirmNewPassword}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    className="form-control"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{ paddingRight: '2.5rem' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={{
                      position: 'absolute',
                      right: '0.75rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1.25rem', height: '44px' }}
                disabled={pwLoading || !isOnline}
              >
                {pwLoading ? t.loading : t.updatePasswordBtn}
              </button>
            </form>
          </div>
        </div>

        <div className="settings-page-column">
          {/* Printer & Receipt Settings Card */}
          <div className="card" style={{ margin: 0 }}>
            <h3 className="card-title">
              <Printer size={20} className="brand-icon" /> {t.printerSettings}
            </h3>

            {printerSuccess && <div className="alert alert-success"><CheckCircle2 size={18} /> {printerSuccess}</div>}
            {printerError && <div className="alert alert-danger"><AlertCircle size={18} /> {printerError}</div>}

            <form onSubmit={handleSavePrinter}>
              <div className="form-group">
                <label className="form-label">{t.defaultPrintMode}</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className={`btn ${printerSettings.printMode === 'standard' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handlePrinterField('printMode', 'standard')}
                  >
                    {t.standardPrint}
                  </button>
                  <button
                    type="button"
                    className={`btn ${printerSettings.printMode === 'thermal' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handlePrinterField('printMode', 'thermal')}
                  >
                    {t.thermalPrint}
                  </button>
                </div>
              </div>

              {printerSettings.printMode === 'thermal' && (
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '0.75rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div className="form-group">
                      <label className="form-label">{t.paperSize}</label>
                      <select
                        className="form-control"
                        value={printerSettings.paperSize}
                        onChange={(e) => handlePrinterField('paperSize', e.target.value)}
                      >
                        <option value="58mm">58mm</option>
                        <option value="80mm">80mm</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label">{t.connectionType}</label>
                      <select
                        className="form-control"
                        value={printerSettings.connectionType}
                        onChange={(e) => handlePrinterField('connectionType', e.target.value)}
                      >
                        <option value="browser">{t.browserDriver}</option>
                        <option value="serial" disabled={!printerCaps.serial}>{t.serialPort}</option>
                        <option value="webusb" disabled={!printerCaps.webusb}>{t.usbDirect}</option>
                        <option value="network">{t.networkPrinter}</option>
                      </select>
                    </div>
                  </div>

                  {printerSettings.connectionType === 'serial' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'end' }}>
                      <div className="form-group">
                        <label className="form-label">{t.baudRate}</label>
                        <select
                          className="form-control"
                          value={printerSettings.baudRate}
                          onChange={(e) => handlePrinterField('baudRate', parseInt(e.target.value, 10))}
                        >
                          <option value={9600}>9600</option>
                          <option value={19200}>19200</option>
                          <option value={38400}>38400</option>
                          <option value={115200}>115200</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <button type="button" className="btn btn-secondary" onClick={handleConnectPrinter}>
                          {t.connectPrinter}
                        </button>
                      </div>
                    </div>
                  )}

                  {printerSettings.connectionType === 'webusb' && (
                    <div className="form-group" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {printerSettings.deviceLabel ? `${t.connectedDevice}: ${printerSettings.deviceLabel}` : t.usbDirect}
                      </span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleConnectPrinter}>
                        {t.connectPrinter}
                      </button>
                    </div>
                  )}

                  {printerSettings.connectionType === 'network' && (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
                        <div className="form-group">
                          <label className="form-label">{t.printerIp}</label>
                          <input
                            type="text"
                            className="form-control"
                            placeholder="192.168.1.100"
                            value={printerSettings.networkHost}
                            onChange={(e) => handlePrinterField('networkHost', e.target.value)}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label">{t.printerPort}</label>
                          <input
                            type="number"
                            className="form-control"
                            value={printerSettings.networkPort}
                            onChange={(e) => handlePrinterField('networkPort', parseInt(e.target.value, 10) || 9100)}
                          />
                        </div>
                      </div>
                      <div className="form-group">
                        <label className="form-label">{t.bridgeUrl}</label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="http://localhost:9101/print"
                          value={printerSettings.bridgeUrl}
                          onChange={(e) => handlePrinterField('bridgeUrl', e.target.value)}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="form-group" style={{ marginTop: '0.75rem' }}>
                <label className="form-label">{t.liveReceiptPreview}</label>
                <iframe
                  ref={previewIframeRef}
                  title="settings-receipt-preview"
                  srcDoc={sampleReceiptHtml}
                  className="settings-receipt-preview"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.75rem' }}>
                <button type="submit" className="btn btn-primary" style={{ height: '42px' }}>
                  {t.savePrinterSettings}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: '42px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                  onClick={handleTestPrint}
                  disabled={testPrinting}
                >
                  <Printer size={16} /> {t.testPrint}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
