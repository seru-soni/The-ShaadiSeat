import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, LogOut, Repeat, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEvents } from '../../context/EventContext';
import { useAssistant } from '../../context/AssistantContext';

export const TopBar: React.FC = () => {
  const { user, logout, switchDemoRole, isDemoMode } = useAuth();
  const { weddings, events, selectedEventId, selectEvent } = useEvents();
  const { toggle: toggleAssistant } = useAssistant();

  const nextRole = user?.role === 'organizer' ? 'guest' : 'organizer';

  return (
    <header className="topbar">
      <div className="container topbar-inner">
        <Link to="/" className="brand-mark" aria-label="Shaadi Seating Solver home">
          <div className="brand-emblem" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="9.5" cy="12" r="5.5" />
              <circle cx="14.5" cy="12" r="5.5" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title">Shaadi Seating Solver</span>
            <span className="brand-sub">A good plan, a better experience.</span>
          </div>
        </Link>

        <div className="topbar-actions">
          {events.length > 0 && (
            <div className="event-select-wrap">
              <label htmlFor="topbar-event-selector" className="sr-only">
                Select wedding event
              </label>
              <select
                id="topbar-event-selector"
                className="event-select"
                value={selectedEventId ?? ''}
                onChange={(e) => selectEvent(e.target.value)}
              >
                {weddings.map((wedding) => {
                  const groupFns = events.filter((evt) => evt.weddingId === wedding.id);
                  if (groupFns.length === 0) return null;
                  return (
                    <optgroup key={wedding.id} label={wedding.name}>
                      {groupFns.map((evt) => (
                        <option key={evt.id} value={evt.id}>
                          {evt.couplePrimary} &amp; {evt.coupleSecondary} — {evt.title}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
              <ChevronDown size={14} className="event-select-icon" aria-hidden="true" />
            </div>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleAssistant}
            aria-label="Open Info AI assistant"
          >
            <Sparkles size={14} color="var(--accent-gold)" aria-hidden="true" />
            <span className="btn-info-label">Info</span>
          </button>

          {isDemoMode && user && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => switchDemoRole(nextRole)}
              title={`Demo: Switch preview to ${nextRole} view`}
              aria-label={`Switch demo view to ${nextRole}`}
            >
              <Repeat size={14} aria-hidden="true" />
              <span className="btn-info-label" style={{ textTransform: 'capitalize' }}>
                Switch to {nextRole}
              </span>
            </button>
          )}

          {user && (
            <Link
              to="/profile"
              className="user-pill"
              title="Open profile & account settings"
              aria-label={`Open profile for ${user.fullName}`}
            >
              {user.photoDataUrl ? (
                <img src={user.photoDataUrl} alt="" className="avatar-circle-img" />
              ) : (
                <span className="avatar-circle" aria-hidden="true">
                  {user.initials}
                </span>
              )}
              <span className="user-meta">
                <span className="user-name">{user.fullName}</span>
                <span className="user-role">{user.role}</span>
              </span>
            </Link>
          )}

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
};
