import React, { useState } from 'react';
import { api } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { Globe, Eye, EyeOff, ShieldCheck, WalletCards, ReceiptText } from 'lucide-react';

export default function LoginPage({ onLoginSuccess }) {
  const { lang, setLang, t } = useLanguage();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await api.login(username, password);
      onLoginSuccess();
    } catch (err) {
      setError(err.message || t.loginFailed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      {/* Top-right language selector */}
      <div className="login-lang-bar">
        <div className="login-lang-switcher" role="group" aria-label="Language selector">
          <Globe size={15} className="login-lang-icon" aria-hidden="true" />
          <button
            type="button"
            className={`login-lang-btn ${lang === 'ta' ? 'active' : ''}`}
            onClick={() => setLang('ta')}
            aria-pressed={lang === 'ta'}
          >
            தமிழ்
          </button>
          <button
            type="button"
            className={`login-lang-btn ${lang === 'en' ? 'active' : ''}`}
            onClick={() => setLang('en')}
            aria-pressed={lang === 'en'}
          >
            English
          </button>
        </div>
      </div>

      {/* Left Branding Section (Top on mobile) */}
      <section className="login-brand-panel" aria-label="Gokul Finance Branding">
        <div className="login-brand-inner">
          <p className="login-blessing">
            {lang === 'ta' ? 'ஸ்ரீ முப்பிடாதி அம்மன் துணை' : 'Sri Muppidathi Amman Thunai'}
          </p>

          <div className="login-logo-wrap">
            <img src="/logo.png" alt="Gokul Finance" className="login-logo-img" />
          </div>

          <h1 className="login-brand-name">{t.loginBrandTitle}</h1>
          <p className="login-brand-tagline">{t.loginTagline}</p>

          <ul className="login-highlights">
            <li className="login-highlight-item">
              <span className="login-highlight-icon" aria-hidden="true">
                <ShieldCheck size={17} />
              </span>
              <span>{t.loginHighlightSecurity}</span>
            </li>
            <li className="login-highlight-item">
              <span className="login-highlight-icon" aria-hidden="true">
                <WalletCards size={17} />
              </span>
              <span>{t.loginHighlightLoans}</span>
            </li>
            <li className="login-highlight-item">
              <span className="login-highlight-icon" aria-hidden="true">
                <ReceiptText size={17} />
              </span>
              <span>{t.loginHighlightReports}</span>
            </li>
          </ul>
        </div>
      </section>

      {/* Right Login Card Section (Below branding on mobile) */}
      <main className="login-form-panel">
        <div className="login-card">
          <div className="login-card-header">
            <h2 className="login-title">{t.signInTitle}</h2>
            <p className="login-subtitle">{t.signInSubtitle}</p>
          </div>

          {error && (
            <div className="alert alert-danger login-alert" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form" autoComplete="off">
            <div className="login-field">
              <label className="login-label" htmlFor="username">
                {t.username}
              </label>
              <input
                type="text"
                id="username"
                name="gf_username"
                className="login-input"
                placeholder={t.placeholderUsername}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
                required
              />
            </div>

            <div className="login-field">
              <label className="login-label" htmlFor="password">
                {t.password}
              </label>
              <div className="login-password-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  name="gf_password"
                  className="login-input login-input-password"
                  placeholder={t.placeholderPassword}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t.hidePassword : t.showPassword}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary login-submit-btn"
              disabled={loading}
            >
              {loading ? t.signingIn : t.loginBtn}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
