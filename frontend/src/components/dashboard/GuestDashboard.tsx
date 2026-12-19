import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import type { WeddingEvent } from '../../types/domain';
import { useAssistant } from '../../context/AssistantContext';
import { useAuth } from '../../context/AuthContext';
import { useGuests } from '../../context/GuestContext';
import { useSeating } from '../../context/SeatingContext';
import { ScheduleTimeline } from '../ui/ScheduleTimeline';

interface GuestDashboardProps {
  event: WeddingEvent;
}

export const GuestDashboard: React.FC<GuestDashboardProps> = ({ event }) => {
  const { open: openAssistant } = useAssistant();
  const { user } = useAuth();
  const { getGuestHouseholdForEvent, store, isReady } = useGuests();
  const { getGuestPublishedTable } = useSeating();
  const guestView = event.guestView;
  const schedule = event.schedule ?? [];
  const announcements = event.announcements ?? [];

  // Strictly read table assignment ONLY from a published OR-Tools SeatingPlan (never drafts!).
  const seatLookup = user
    ? getGuestPublishedTable(event.id, event.title, user.email, store.guests)
    : { status: 'plan_not_published' as const, eventId: event.id, eventName: event.title };

  const hhRecord = user ? getGuestHouseholdForEvent(event.id, user.email) : null;
  const hasHouseholdData = Boolean(hhRecord || guestView);

  const confirmedCount = hhRecord
    ? hhRecord.members.filter((m) => m.rsvpStatus === 'confirmed').length
    : guestView?.attendingCount ?? null;
  const pendingCount = hhRecord
    ? hhRecord.members.filter((m) => m.rsvpStatus === 'pending').length
    : 0;
  const totalHhMembers = hhRecord
    ? hhRecord.members.length
    : guestView?.maxAllowedGuests ?? null;

  const derivedStatus = hhRecord
    ? pendingCount === totalHhMembers
      ? 'pending'
      : (confirmedCount ?? 0) > 0
        ? 'confirmed'
        : 'declined'
    : guestView?.rsvpStatus ?? 'pending';

  const statusTone =
    !hasHouseholdData
      ? 'warning'
      : derivedStatus === 'confirmed'
        ? 'success'
        : derivedStatus === 'pending'
          ? 'warning'
          : 'error';

  const statusLabel = !isReady && !hhRecord
    ? 'Loading…'
    : hasHouseholdData
      ? derivedStatus
      : 'Not linked';

  const pendingSeatMessage =
    seatLookup.status === 'plan_not_published'
      ? 'Seating plan has not been published yet.'
      : seatLookup.status === 'not_assigned'
        ? seatLookup.reason === 'rsvp_pending'
          ? 'Confirm your RSVP to receive a table assignment.'
          : seatLookup.reason === 'rsvp_declined'
            ? 'RSVP marked as declined — no seat assigned.'
            : 'No seat assigned for your account yet.'
        : '';

  return (
    <div className="page-stack">
      {/* Single Calm Summary Strip */}
      <section className="metric-strip metric-strip-3 anim-card anim-delay-1" aria-label="Your event summary">
        <div className="metric-cell">
          <span className="metric-cell-label">Invitation &amp; RSVP</span>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginTop: 2 }}>
            <span className={`status-dot status-dot-${statusTone}`} style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {statusLabel}
            </span>
            <Link to="/guest" className="btn btn-secondary btn-sm">
              {!hasHouseholdData ? 'View RSVP' : derivedStatus === 'pending' ? 'Submit RSVP' : 'Update RSVP'}
            </Link>
          </div>
          <span className="metric-cell-note">
            {!isReady && !hhRecord
              ? 'Loading your household RSVP details…'
              : hhRecord && confirmedCount !== null && totalHhMembers !== null
                ? `${confirmedCount} of ${totalHhMembers} attending · Deadline ${event.rsvpDeadline}`
                : !hasHouseholdData
                  ? `No household linked yet · Deadline ${event.rsvpDeadline}`
                  : `RSVP by ${event.rsvpDeadline}`}
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-cell-label">Event &amp; Venue</span>
          <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--text-primary)', marginTop: 2 }}>
            {event.title}
          </div>
          <span className="metric-cell-note">
            {event.displayDate} · {event.venueName}
          </span>
        </div>

        <div className="metric-cell">
          <span className="metric-cell-label">Assigned Table</span>
          {seatLookup.status === 'assigned' ? (
            <>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.38rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.15, marginTop: 2 }}>
                {seatLookup.tableLabel}
              </div>
              <span className="metric-cell-note">
                {seatLookup.zones.length > 0
                  ? `${seatLookup.zones.map((z) => z.replace(/_/g, ' ')).join(' · ')} · `
                  : ''}
                {seatLookup.eventName}
              </span>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 2 }}>
                Pending publication
              </div>
              <span className="metric-cell-note">{pendingSeatMessage}</span>
            </>
          )}
        </div>
      </section>

      {/* Main Content: Schedule & Announcements */}
      <section className="grid-asymmetric">
        <div className="card anim-card anim-delay-2">
          <div className="section-header">
            <h2 className="card-title">Upcoming Schedule</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openAssistant}>
              <Sparkles size={13} aria-hidden="true" />
              Ask Info
            </button>
          </div>
          <ScheduleTimeline
            items={schedule}
            emptyMessage="Schedule details will appear here once shared."
          />
        </div>

        <div className="card anim-card anim-delay-3">
          <div className="section-header">
            <h2 className="card-title">Announcements</h2>
            <Link to="/organizer" className="btn btn-ghost btn-sm">
              Contact host
            </Link>
          </div>
          {announcements.length === 0 ? (
            <p className="subtle-meta" style={{ paddingBlock: '0.4rem' }}>
              No announcements at the moment.
            </p>
          ) : (
            <div className="list-stack">
              {announcements.map((ann) => (
                <div className="list-row" key={ann.id}>
                  <div>
                    <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>
                      {ann.title}
                    </strong>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                      {ann.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
