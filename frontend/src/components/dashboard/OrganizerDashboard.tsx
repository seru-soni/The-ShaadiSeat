import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, LayoutGrid, Pencil, Sparkles, UserPlus } from 'lucide-react';
import type { WeddingEvent } from '../../types/domain';
import { getEventCountdown } from '../../utils/countdown';
import { ScheduleTimeline } from '../ui/ScheduleTimeline';
import { useAssistant } from '../../context/AssistantContext';
import { useGuests } from '../../context/GuestContext';

interface OrganizerDashboardProps {
  event: WeddingEvent;
  onEditEvent?: () => void;
}

export const OrganizerDashboard: React.FC<OrganizerDashboardProps> = ({ event, onEditEvent }) => {
  const { open: openAssistant } = useAssistant();
  const { getEventStats, store } = useGuests();
  const stats = getEventStats(event.id);
  const countdown = getEventCountdown(event.dateISO);
  const householdNameMap = new Map(store.households.map((h) => [h.id, h.name]));

  return (
    <div className="page-stack">
      {/* Selected Event Context Line */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
          flexWrap: 'wrap',
        }}
      >
        <span className="subtle-meta">
          <strong style={{ color: 'var(--text-primary)' }}>{event.title}</strong> · {countdown.label} · RSVP by {event.rsvpDeadline}
        </span>
        <span className="subtle-meta">
          Capacity {event.expectedCapacity} · {stats.totalHouseholds} households
        </span>
      </div>

      {/* Four Compact Statistics in One Serene Strip */}
      <section className="metric-strip anim-card anim-delay-1" aria-label="Guest statistics">
        <div className="metric-cell">
          <span className="metric-cell-label">Invited</span>
          <span className="metric-cell-value">{stats.totalInvited}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-cell-label">Confirmed</span>
          <span className="metric-cell-value">{stats.confirmed}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-cell-label">Pending</span>
          <span className="metric-cell-value">{stats.pending}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-cell-label">Declined</span>
          <span className="metric-cell-value">{stats.declined}</span>
        </div>
      </section>

      {/* Main Content: Upcoming Schedule & Recent RSVP Activity */}
      <section className="grid-asymmetric">
        <div className="card anim-card anim-delay-2">
          <div className="section-header">
            <h2 className="card-title">Upcoming Schedule</h2>
            <Link to="/organizer" className="btn btn-ghost btn-sm">
              Manage
            </Link>
          </div>
          <ScheduleTimeline
            items={event.schedule ?? []}
            limit={4}
            emptyMessage="No schedule items yet."
          />
        </div>

        <div className="card anim-card anim-delay-3">
          <div className="section-header">
            <h2 className="card-title">Recent RSVP Activity</h2>
            <Link to="/guest" className="btn btn-ghost btn-sm">
              View all
            </Link>
          </div>
          {stats.recentSubmissions.length === 0 ? (
            <p className="subtle-meta" style={{ paddingBlock: '0.4rem' }}>
              No RSVP submissions yet for this event.
            </p>
          ) : (
            <div className="list-stack">
              {stats.recentSubmissions.slice(0, 4).map((sub) => {
                const attending = sub.memberResponses.filter((m) => m.rsvpStatus === 'confirmed').length;
                return (
                  <div className="list-row" key={sub.id}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                        {householdNameMap.get(sub.householdId) ?? 'Household'}
                      </div>
                      <div className="subtle-meta">
                        {attending} attending · {sub.memberResponses.length - attending} declined
                      </div>
                    </div>
                    <span className={`status-dot status-dot-${attending > 0 ? 'success' : 'error'}`}>
                      {attending > 0 ? 'Confirmed' : 'Declined'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Compact Quick Actions */}
      <div className="quick-actions-bar anim-card anim-delay-4">
        <span className="quick-actions-label">Quick actions</span>
        <div className="quick-actions-group">
          <Link to="/guest" className="btn btn-primary btn-sm">
            <UserPlus size={13} aria-hidden="true" />
            Guests &amp; RSVPs
          </Link>
          <Link to="/organizer" className="btn btn-secondary btn-sm">
            <CalendarHeart size={13} aria-hidden="true" />
            Events
          </Link>
          <Link to="/organizer?tab=venue" className="btn btn-secondary btn-sm">
            <LayoutGrid size={13} aria-hidden="true" />
            Venue
          </Link>
          <Link to="/organizer?tab=seating" className="btn btn-secondary btn-sm">
            <Sparkles size={13} aria-hidden="true" />
            Seating
          </Link>
          {onEditEvent && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onEditEvent}>
              <Pencil size={12} aria-hidden="true" />
              Edit event
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={openAssistant}>
            <Sparkles size={13} aria-hidden="true" />
            Ask Info
          </button>
        </div>
      </div>
    </div>
  );
};
