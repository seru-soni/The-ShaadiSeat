import React, { useState } from 'react';
import { CalendarPlus, ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEvents } from '../context/EventContext';
import type { EventFormInput } from '../types/domain';
import { WeddingHero } from '../components/hero/WeddingHero';
import { OrganizerDashboard } from '../components/dashboard/OrganizerDashboard';
import { GuestDashboard } from '../components/dashboard/GuestDashboard';
import { EmptyState } from '../components/ui/EmptyState';
import { ToastBanner } from '../components/ui/ToastBanner';
import { EventFormModal } from '../components/events/EventFormModal';

export const HomePage: React.FC = () => {
  const { user } = useAuth();
  const {
    weddings,
    events,
    selectedEvent,
    selectedEventId,
    selectEvent,
    isEmptyDemo,
    isBusy,
    toggleEmptyDemo,
    createEvent,
    updateEvent,
  } = useEvents();

  const isOrganizer = user?.role === 'organizer';
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const handleSubmit = async (input: EventFormInput) => {
    if (modalMode === 'edit' && selectedEvent) {
      const res = await updateEvent(selectedEvent.id, input);
      if (res.ok) {
        setFeedback({ tone: 'success', message: `Updated "${input.title}".` });
      }
      return res;
    }
    const res = await createEvent(input);
    if (res.ok) {
      setFeedback({ tone: 'success', message: `Created "${input.title}".` });
    }
    return res;
  };

  return (
    <div className="anim-page page-stack">
      {/* Event selector shown inline only on narrow mobile where TopBar hides it */}
      {events.length > 0 && (
        <div className="event-select-wrap mobile-only-selector">
          <label htmlFor="home-event-selector" className="sr-only">
            Switch active wedding event
          </label>
          <select
            id="home-event-selector"
            className="event-select"
            style={{ maxWidth: '100%', width: '100%' }}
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

      {feedback && (
        <ToastBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {!selectedEvent ? (
        <EmptyState
          icon={<CalendarPlus size={24} />}
          title={isOrganizer ? 'No wedding events yet' : 'No invitations yet'}
          description={
            isOrganizer
              ? 'Create your first wedding event to configure dates, venues, and schedules.'
              : 'Once an organizer invites your household, your welcome banner and schedule will appear here.'
          }
          action={
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              {isOrganizer && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setModalMode('create')}>
                  Create Event
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={toggleEmptyDemo}>
                Load Sample Events
              </button>
            </div>
          }
        />
      ) : (
        <>
          <WeddingHero event={selectedEvent} />
          {isOrganizer ? (
            <OrganizerDashboard
              event={selectedEvent}
              onEditEvent={() => setModalMode('edit')}
            />
          ) : (
            <GuestDashboard event={selectedEvent} />
          )}
        </>
      )}

      {/* Subtle footer note preserving dev transparency and empty-state preview */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
          flexWrap: 'wrap',
          paddingTop: '0.2rem',
        }}
      >
        <span className="dev-footnote">
          Development sample data · local browser storage only
        </span>
        <button
          type="button"
          className="dev-footnote"
          style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}
          onClick={toggleEmptyDemo}
        >
          {isEmptyDemo ? 'Restore sample events' : 'Preview empty state'}
        </button>
      </div>

      {isOrganizer && (
        <EventFormModal
          isOpen={modalMode !== null}
          mode={modalMode ?? 'create'}
          initialEvent={modalMode === 'edit' ? selectedEvent : null}
          isBusy={isBusy}
          onClose={() => setModalMode(null)}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
};
