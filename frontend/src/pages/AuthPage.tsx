import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthWeddingShowcase } from '../components/auth/AuthWeddingShowcase';

export const AuthPage: React.FC = () => {
  const { isAuthenticated, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(email, password, 'organizer');
      if (!res.ok) setError(res.error ?? 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-canvas auth-shell">
      {/* Left seamless romantic wedding showcase */}
      <AuthWeddingShowcase />

      {/* Right compact authentication card */}
      <main className="auth-panel-wrap">
        <div className="card auth-card anim-card">
          <div className="auth-card-header">
            <div className="auth-card-brand">
              <div className="brand-emblem auth-card-emblem" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <circle cx="9.5" cy="12" r="5.5" />
                  <circle cx="14.5" cy="12" r="5.5" />
                </svg>
              </div>
              <span className="auth-card-brand-name">Shaadi Seating Solver</span>
            </div>
            <h2 className="auth-card-title">Welcome back</h2>
            <p className="auth-card-subtitle">Sign in to continue to your wedding workspace.</p>
          </div>

          {error && (
            <div className="auth-card-error" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="auth-card-form" noValidate>
            <div className="field">
              <label htmlFor="auth-email" className="field-label">Email address</label>
              <input
                id="auth-email"
                type="email"
                className="input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password" className="field-label">Password</label>
              <input
                id="auth-password"
                type="password"
                className="input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full auth-card-submit"
              disabled={submitting}
            >
              {submitting ? 'Signing In…' : <>Sign In <ArrowRight size={14} aria-hidden="true" /></>}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
