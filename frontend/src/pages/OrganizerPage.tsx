import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  CalendarPlus,
  Check,
  LayoutGrid,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEvents } from '../context/EventContext';
import { useGuests } from '../context/GuestContext';
import { useSeating } from '../context/SeatingContext';
import { canManageEvent, sanitizeOrganizerContactForGuest } from '../services/permissions';
import type { EventFormInput, ScheduleFormInput, ScheduleItem, WeddingEvent, WeddingGroup } from '../types/domain';
import { EmptyState } from '../components/ui/EmptyState';
import { ToastBanner } from '../components/ui/ToastBanner';
import { ScheduleTimeline } from '../components/ui/ScheduleTimeline';
import { EventFormModal } from '../components/events/EventFormModal';
import { ScheduleItemModal } from '../components/events/ScheduleItemModal';
import { VenueEditorPanel } from '../components/seating/VenueEditorPanel';
import { SeatingWorkspace } from '../components/seating/SeatingWorkspace';

type OrgTab = 'active' | 'schedule' | 'venue' | 'seating' | 'archived';

export const OrganizerPage: React.FC = () => {
  const { user } = useAuth();
  const {
    weddings,
    events,
    archivedEvents,
    selectedEvent,
    selectEvent,
    isEmptyDemo,
    isBusy,
    toggleEmptyDemo,
    createEvent,
    updateEvent,
    archiveEvent,
    restoreEvent,
    saveScheduleItem,
    removeScheduleItem,
    resetDemoData,
  } = useEvents();

  const isOrganizer = user?.role === 'organizer';
  const { getEventGuests } = useGuests();
  const {
    getVenue,
    getRules,
    getLatestPlan,
    isSolving,
    health,
    checkHealth,
    saveVenue,
    createStarterVenue,
    addRule,
    deleteRule,
    solveForEvent,
    moveGuestToTable,
    publishPlan,
  } = useSeating();

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const validTabs: OrgTab[] = ['active', 'schedule', 'venue', 'seating', 'archived'];
  const tab: OrgTab = validTabs.includes(rawTab as OrgTab) ? (rawTab as OrgTab) : 'active';
  const setTab = (next: OrgTab) => setSearchParams(next === 'active' ? {} : { tab: next }, { replace: true });
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; message: string } | null>(null);
  const [confirmArchive, setConfirmArchive] = useState<WeddingEvent | null>(null);
  const [eventModal, setEventModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit' | 'add-function';
    event?: WeddingEvent | null;
    wedding?: WeddingGroup | null;
  }>({ open: false, mode: 'create' });
  const [scheduleModal, setScheduleModal] = useState<{
    open: boolean;
    item?: ScheduleItem | null;
  }>({ open: false, item: null });

  const groupedEvents = useMemo(() => {
    const list = tab === 'archived' ? archivedEvents : events;
    return weddings
      .map((wedding) => ({
        wedding,
        functions: list
          .filter((evt) => evt.weddingId === wedding.id)
          .sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
      }))
      .filter((group) => group.functions.length > 0 || tab === 'active');
  }, [weddings, events, archivedEvents, tab]);

  // ==================== GUEST READ-ONLY VIEW ====================
  if (!isOrganizer) {
    if (!selectedEvent) {
      return (
        <div className="anim-page">
          <EmptyState
            icon={<LayoutGrid size={24} />}
            title="No event selected"
            description="Once invited to an event, organizer contact and venue details will appear here."
            action={
              isEmptyDemo ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={toggleEmptyDemo}>
                  Load Sample Events
                </button>
              ) : undefined
            }
          />
        </div>
      );
    }

    const contact = sanitizeOrganizerContactForGuest(selectedEvent);
    const siblingFunctions = events
      .filter((e) => e.weddingId === selectedEvent.weddingId)
      .sort((a, b) => a.dateISO.localeCompare(b.dateISO));

    return (
      <div className="anim-page page-stack">
        <header className="page-header">
          <div>
            <h1 className="page-title">Host &amp; Venue</h1>
            <p className="section-subtitle">
              {selectedEvent.couplePrimary} &amp; {selectedEvent.coupleSecondary} · {selectedEvent.title}
            </p>
          </div>
        </header>

        {siblingFunctions.length > 1 && (
          <div className="function-pills" aria-label="Functions under this wedding">
            {siblingFunctions.map((fn) => (
              <button
                key={fn.id}
                type="button"
                className={`function-pill${fn.id === selectedEvent.id ? ' function-pill-active' : ''}`}
                onClick={() => selectEvent(fn.id)}
              >
                <Calendar size={12} aria-hidden="true" />
                <span>{fn.title}</span>
              </button>
            ))}
          </div>
        )}

        <div className="grid-2">
          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 4 }}>{contact.name}</h2>
            <p className="subtle-meta" style={{ marginBottom: '0.75rem' }}>
              {contact.role}
              {contact.organization ? ` · ${contact.organization}` : ''}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: 'var(--text-sm)' }}>
              <a href={`mailto:${contact.email}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Mail size={14} color="var(--accent-gold)" aria-hidden="true" />
                <span>{contact.email}</span>
              </a>
              <a href={`tel:${contact.phone.replace(/\s+/g, '')}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Phone size={14} color="var(--accent-gold)" aria-hidden="true" />
                <span>{contact.phone}</span>
              </a>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 4 }}>{selectedEvent.venueName}</h2>
            <p style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
              <MapPin size={14} color="var(--accent-gold)" style={{ flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
              <span>{selectedEvent.venueAddress}</span>
            </p>
            <p className="subtle-meta" style={{ marginTop: 8 }}>
              {selectedEvent.displayDate} · {selectedEvent.timeRange}
            </p>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>Schedule</h2>
          <ScheduleTimeline items={selectedEvent.schedule} emptyMessage="Schedule details will appear here once shared." />
        </div>
      </div>
    );
  }

  // ==================== ORGANIZER WORKSPACE ====================
  const handleEventSubmit = async (input: EventFormInput) => {
    if (eventModal.mode === 'edit' && eventModal.event) {
      const res = await updateEvent(eventModal.event.id, input);
      if (res.ok) setFeedback({ tone: 'success', message: `Updated "${input.title}".` });
      return res;
    }
    const res = await createEvent(input);
    if (res.ok) {
      setTab('active');
      setFeedback({ tone: 'success', message: `Created "${input.title}".` });
    }
    return res;
  };

  const handleConfirmArchive = async () => {
    if (!confirmArchive) return;
    if (!canManageEvent(user, confirmArchive)) {
      setFeedback({ tone: 'error', message: 'Unauthorized.' });
      setConfirmArchive(null);
      return;
    }
    const res = await archiveEvent(confirmArchive.id);
    if (res.ok) setFeedback({ tone: 'warning', message: `Archived "${confirmArchive.title}".` });
    else setFeedback({ tone: 'error', message: res.error ?? 'Could not archive event.' });
    setConfirmArchive(null);
  };

  const handleRestore = async (evt: WeddingEvent) => {
    const res = await restoreEvent(evt.id);
    if (res.ok) {
      setTab('active');
      setFeedback({ tone: 'success', message: `Restored "${evt.title}".` });
    } else {
      setFeedback({ tone: 'error', message: res.error ?? 'Could not restore event.' });
    }
  };

  const handleScheduleSubmit = async (input: ScheduleFormInput, itemId?: string) => {
    if (!selectedEvent) return { ok: false, error: 'Select an event first.' };
    const res = await saveScheduleItem(selectedEvent.id, input, itemId);
    if (res.ok) {
      setFeedback({ tone: 'success', message: itemId ? `Updated "${input.title}".` : `Added "${input.title}".` });
    }
    return res;
  };

  const handleScheduleDelete = async (item: ScheduleItem) => {
    if (!selectedEvent) return;
    const res = await removeScheduleItem(selectedEvent.id, item.id);
    if (res.ok) setFeedback({ tone: 'warning', message: `Removed "${item.title}".` });
  };

  return (
    <div className="anim-page page-stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">Events</h1>
          <p className="section-subtitle">Manage your weddings, functions, and schedules.</p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await resetDemoData();
              setFeedback({ tone: 'success', message: 'Sample events restored.' });
            }}
            disabled={isBusy}
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset demo
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setEventModal({ open: true, mode: 'create' })}
          >
            <CalendarPlus size={13} aria-hidden="true" />
            New Event
          </button>
        </div>
      </header>

      {feedback && (
        <ToastBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Minimal Underline Tabs */}
      <nav className="tabs-underline" role="tablist" aria-label="Event management sections">
        {(
          [
            ['active', `Active (${events.length})`],
            ['schedule', 'Schedule'],
            ['venue', 'Venue'],
            ['seating', 'Seating'],
            ['archived', `Archived (${archivedEvents.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`tab-link${tab === key ? ' tab-link-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* ---------- TAB: ACTIVE / ARCHIVED EVENTS ---------- */}
      {(tab === 'active' || tab === 'archived') &&
        (groupedEvents.length === 0 ? (
          <EmptyState
            icon={<CalendarPlus size={24} />}
            title={tab === 'archived' ? 'No archived events' : 'No wedding events yet'}
            description={
              tab === 'archived'
                ? 'Archived events appear here and can be restored anytime.'
                : 'Create your first wedding event to start planning.'
            }
            action={
              tab === 'active' ? (
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setEventModal({ open: true, mode: 'create' })}>
                    Create Event
                  </button>
                  {isEmptyDemo && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={toggleEmptyDemo}>
                      Load Sample Events
                    </button>
                  )}
                </div>
              ) : undefined
            }
          />
        ) : (
          <div className="panel-stack">
            {groupedEvents.map(({ wedding, functions }) => (
              <section key={wedding.id} className="card">
                <div className="section-header" style={{ alignItems: 'center' }}>
                  <div>
                    <h2 className="card-title" style={{ fontSize: '1.35rem' }}>
                      {wedding.couplePrimary} &amp; {wedding.coupleSecondary}
                    </h2>
                    <p className="subtle-meta">
                      {functions.length} {tab} {functions.length === 1 ? 'function' : 'functions'}
                    </p>
                  </div>
                  {tab === 'active' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setEventModal({ open: true, mode: 'add-function', wedding })}
                    >
                      <Plus size={12} aria-hidden="true" />
                      Add function
                    </button>
                  )}
                </div>

                {functions.length === 0 ? (
                  <p className="subtle-meta">No active functions in this wedding.</p>
                ) : (
                  <div>
                    {functions.map((evt) => {
                      const isSelected = evt.status === 'active' && selectedEvent?.id === evt.id;
                      return (
                        <div key={evt.id} className="function-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 'var(--text-sm)' }}>{evt.title}</strong>
                              {isSelected && <span className="status-dot status-dot-gold">Active</span>}
                            </div>
                            <p className="subtle-meta" style={{ marginTop: 2 }}>
                              {evt.functionType} · {evt.displayDate} · {evt.timeRange} · {evt.venueName}
                            </p>
                            <p className="subtle-meta">
                              Capacity {evt.expectedCapacity} · RSVP by {evt.rsvpDeadline} · {evt.schedule.length} schedule items
                            </p>
                          </div>

                          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                            {evt.status === 'active' && !isSelected && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  selectEvent(evt.id);
                                  setFeedback({ tone: 'success', message: `Switched active event to "${evt.title}".` });
                                }}
                              >
                                <Check size={12} aria-hidden="true" />
                                Set active
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setEventModal({ open: true, mode: 'edit', event: evt })}
                            >
                              <Pencil size={12} aria-hidden="true" />
                              Edit
                            </button>
                            {evt.status === 'active' ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-danger-ghost btn-sm"
                                onClick={() => setConfirmArchive(evt)}
                                disabled={isBusy}
                              >
                                <Archive size={12} aria-hidden="true" />
                                Archive
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => handleRestore(evt)}
                                disabled={isBusy}
                              >
                                <ArchiveRestore size={12} aria-hidden="true" />
                                Restore
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        ))}

      {/* ---------- TAB: SELECTED EVENT SCHEDULE ---------- */}
      {tab === 'schedule' &&
        (selectedEvent ? (
          <section className="card">
            <div className="section-header">
              <div>
                <h2 className="card-title">{selectedEvent.couplePrimary} &amp; {selectedEvent.coupleSecondary} — {selectedEvent.title}</h2>
                <p className="subtle-meta">
                  {selectedEvent.displayDate} · {selectedEvent.timeRange} · {selectedEvent.venueName}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setScheduleModal({ open: true, item: null })}
              >
                <Plus size={13} aria-hidden="true" />
                Add activity
              </button>
            </div>
            <ScheduleTimeline
              items={selectedEvent.schedule}
              editable
              emptyMessage="No activities scheduled yet."
              onEdit={(item) => setScheduleModal({ open: true, item })}
              onDelete={handleScheduleDelete}
            />
          </section>
        ) : (
          <EmptyState
            icon={<Calendar size={24} />}
            title="No active event selected"
            description="Select an active event to manage its schedule."
          />
        ))}

      {/* ---------- TAB: VENUE CONFIGURATION ---------- */}
      {tab === 'venue' &&
        (selectedEvent ? (
          <VenueEditorPanel
            event={selectedEvent}
            venue={getVenue(selectedEvent.id)}
            onSaveVenue={(venue) => saveVenue(selectedEvent, venue)}
            onCreateStarter={() => createStarterVenue(selectedEvent)}
          />
        ) : (
          <EmptyState
            icon={<LayoutGrid size={24} />}
            title="No active event selected"
            description="Select an active event to configure its venue and tables."
          />
        ))}

      {/* ---------- TAB: INTELLIGENT SEATING OPTIMIZER ---------- */}
      {tab === 'seating' &&
        (selectedEvent ? (
          <SeatingWorkspace
            event={selectedEvent}
            guests={getEventGuests(selectedEvent.id)}
            venue={getVenue(selectedEvent.id)}
            rules={getRules(selectedEvent.id)}
            latestPlan={getLatestPlan(selectedEvent.id)}
            isSolving={isSolving}
            health={health}
            onCheckHealth={checkHealth}
            onAddRule={(rule) => addRule(selectedEvent, rule)}
            onDeleteRule={(ruleId) => deleteRule(selectedEvent, ruleId)}
            onSolve={() => solveForEvent(selectedEvent, getEventGuests(selectedEvent.id))}
            onMoveGuest={(plan, guestId, tableId) =>
              moveGuestToTable(selectedEvent, getEventGuests(selectedEvent.id), plan, guestId, tableId)
            }
            onPublish={(planId) => publishPlan(selectedEvent, planId)}
            onGoToVenue={() => setTab('venue')}
          />
        ) : (
          <EmptyState
            icon={<LayoutGrid size={24} />}
            title="No active event selected"
            description="Select an active event to run the seating optimizer."
          />
        ))}

      <p className="dev-footnote">
        Local browser storage · Optimizer runs locally via Python OR-Tools CP-SAT.
      </p>

      {/* Archive Confirmation Dialog */}
      {confirmArchive && (
        <div className="modal-backdrop" role="presentation" onClick={() => setConfirmArchive(null)}>
          <div className="modal-panel" style={{ maxWidth: 400 }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="card-title">Archive event?</h2>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                Move <strong>{confirmArchive.title}</strong> to Archived? Guests will no longer see it until restored.
              </p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmArchive(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ background: 'var(--error)' }}
                onClick={handleConfirmArchive}
              >
                Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <EventFormModal
        isOpen={eventModal.open}
        mode={eventModal.mode}
        initialEvent={eventModal.event}
        targetWedding={eventModal.wedding}
        isBusy={isBusy}
        onClose={() => setEventModal({ open: false, mode: 'create' })}
        onSubmit={handleEventSubmit}
      />
      <ScheduleItemModal
        isOpen={scheduleModal.open}
        defaultDateISO={selectedEvent?.dateISO ?? ''}
        initialItem={scheduleModal.item}
        isBusy={isBusy}
        onClose={() => setScheduleModal({ open: false, item: null })}
        onSubmit={handleScheduleSubmit}
      />
    </div>
  );
};
