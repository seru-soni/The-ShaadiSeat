import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, Calendar, Clock, Info, MapPin, ShieldCheck } from 'lucide-react';
import { isAwsMode, isRemoteApiMode } from '../config/env';
import { useGuests } from '../context/GuestContext';
import { loadEventStore } from '../services/eventService';
import type { InviteValidationResult } from '../services/guestService';
import { RsvpFormPanel } from '../components/guests/RsvpFormPanel';

/**
 * Public guest-facing invitation portal (/invite/:token).
 * Validates SHA-256 token hash, expiry, revocation, and event scope,
 * and exposes ONLY the invited household's records.
 */
export const InvitationPage: React.FC = () => {
  const { token = '' } = useParams();
  const { validateToken, submitRsvp, store } = useGuests();
  const [result, setResult] = useState<InviteValidationResult | null>(null);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    let active = true;
    const activeEvents = isRemoteApiMode
      ? []
      : loadEventStore().events.filter((e) => e.status === 'active');
    validateToken(token, activeEvents).then((res) => {
      if (active) setResult(res);
    });
    return () => {
      active = false;
    };
  }, [token, validateToken, store]);

  return (
    <div className="app-canvas" style={{ paddingBlock: 'var(--space-6)' }}>
      <div className="container" style={{ maxWidth: 820 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)', flexWrap: 'wrap', gap: '0.5rem' }}>
          <Link to="/" className="brand-mark">
            <div className="brand-emblem" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <circle cx="9.5" cy="12" r="5.5" />
                <circle cx="14.5" cy="12" r="5.5" />
              </svg>
            </div>
            <div className="brand-text">
              <span className="brand-title">Shaadi Seating Solver</span>
              <span className="brand-sub">Household Invitation Portal</span>
            </div>
          </Link>
          <span className="demo-strip">
            <Info size={12} aria-hidden="true" />
            {isAwsMode ? 'Private Household Link' : 'Dev Simulated Invitation Link'}
          </span>
        </div>

        {!result ? (
          <div className="card empty-state">
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
              Verifying your invitation securely…
            </p>
          </div>
        ) : !result.valid ? (
          <div className="card empty-state anim-card">
            <div className="empty-icon" style={{ background: 'var(--error-bg)', borderColor: 'var(--error-border)', color: 'var(--error)' }}>
              <AlertTriangle size={24} aria-hidden="true" />
            </div>
            <h1 className="card-title" style={{ fontSize: '1.5rem', marginBottom: '0.4rem' }}>
              Invitation Unavailable
            </h1>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginBottom: 'var(--space-4)' }}>
              {result.message}
            </p>
            <Link to="/auth" className="btn btn-secondary btn-sm">
              Go to Sign In
            </Link>
          </div>
        ) : (
          <div className="page-stack anim-page">
            {/* Wedding Hero Invitation Card */}
            <section className="wedding-hero" style={{ marginBottom: 0 }}>
              <p className="wedding-hero-eyebrow">You Are Warmly Invited</p>
              <h1 className="wedding-hero-couple">
                <span>{result.event.couplePrimary}</span>
                <span className="wedding-hero-ampersand">&amp;</span>
                <span>{result.event.coupleSecondary}</span>
              </h1>
              <div className="ornament-divider wedding-hero-ornament" aria-hidden="true">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" />
                </svg>
              </div>
              <p className="wedding-hero-tagline">{result.event.title}</p>
              <div className="wedding-hero-meta">
                <span className="wedding-hero-meta-item">
                  <Calendar size={14} aria-hidden="true" />
                  {result.event.displayDate}
                </span>
                <span className="wedding-hero-meta-item">
                  <Clock size={14} aria-hidden="true" />
                  {result.event.timeRange}
                </span>
                <span className="wedding-hero-meta-item">
                  <MapPin size={14} aria-hidden="true" />
                  {result.event.venueName}
                </span>
              </div>
              {result.event.description && (
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', maxWidth: 540, margin: '0.75rem auto 0' }}>
                  {result.event.description}
                </p>
              )}
              <div style={{ marginTop: '0.85rem' }}>
                <span className="badge badge-gold">
                  <ShieldCheck size={12} aria-hidden="true" />
                  Private link for {result.household.name}
                </span>
              </div>
            </section>

            {!activated && result.invitation.status !== 'accepted' ? (
              <div className="card" style={{ textAlign: 'center' }}>
                <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>
                  Welcome, {result.household.name}
                </h2>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginBottom: 'var(--space-4)' }}>
                  Activate your household invitation to confirm attendance, preferences, and accessibility
                  requirements for your {result.members.length} invited{' '}
                  {result.members.length === 1 ? 'member' : 'members'}. Other households are never visible.
                </p>
                <button type="button" className="btn btn-primary" onClick={() => setActivated(true)}>
                  Activate Invitation &amp; Respond
                </button>
              </div>
            ) : (
              <div className="card">
                <div className="section-header">
                  <div>
                    <h2 className="card-title">Household RSVP Form</h2>
                    <p className="section-subtitle">
                      Respond individually for each member of {result.household.name}.
                    </p>
                  </div>
                  <span className="badge badge-info">RSVP by {result.event.rsvpDeadline}</span>
                </div>
                <RsvpFormPanel
                  event={result.event}
                  household={result.household}
                  members={result.members}
                  defaultSubmitterName={
                    result.members.find((m) => m.isRepresentative)?.fullName ??
                    result.members[0]?.fullName ??
                    ''
                  }
                  onSubmit={(submittedBy, responses) =>
                    submitRsvp(
                      result.event,
                      result.household.id,
                      submittedBy,
                      responses,
                      result.invitation.id,
                    )
                  }
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
