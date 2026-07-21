import React, { useState } from 'react';
import { api } from '../services/api';
import { ta } from '../i18n/t';
import { Landmark } from 'lucide-react';

export default function LoginPage({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await api.login(username, password);
      onLoginSuccess();
    } catch (err) {
      setError(err.message || ta.loginFailed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-card">
        <div className="brand" style={{ justifyContent: 'center', marginBottom: '1.5rem', fontSize: '1.5rem' }}>
          <span className="brand-icon">
            <Landmark size={32} />
          </span>
          <span>{ta.brandName.toUpperCase()}</span>
        </div>
        <h2 className="login-title">{ta.signInTitle}</h2>
        <p className="login-subtitle">{ta.signInSubtitle}</p>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="username">{ta.username}</label>
            <input
              type="text"
              id="username"
              className="form-control"
              placeholder={ta.placeholderUsername}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="password">{ta.password}</label>
            <input
              type="password"
              id="password"
              className="form-control"
              placeholder={ta.placeholderPassword}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '0.75rem', height: '44px' }}
            disabled={loading}
          >
            {loading ? ta.signingIn : ta.signInTitle}
          </button>
        </form>
      </div>
    </div>
  );
}
