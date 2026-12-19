import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Calendar,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Home,
  MailCheck,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEvents } from '../context/EventContext';
import { useGuests } from '../context/GuestContext';
import { useSeating } from '../context/SeatingContext';
import { exportGuestsToCsv } from '../services/csvUtils';
import { getEffectiveInvitationStatus } from '../services/guestService';
import type { EventGuest, GuestCategory, Household, RsvpStatus } from '../types/domain';
import { EmptyState } from '../components/ui/EmptyState';
import { ToastBanner } from '../components/ui/ToastBanner';
import { GuestFormModal } from '../components/guests/GuestFormModal';
import { HouseholdFormModal } from '../components/guests/HouseholdFormModal';
import { GuestDetailModal } from '../components/guests/GuestDetailModal';
import { CsvImportModal } from '../components/guests/CsvImportModal';
import { RsvpFormPanel } from '../components/guests/RsvpFormPanel';

type OrganizerTab = 'overview' | 'guests' | 'invitations' | 'notifications';

function summarizeGuestNeeds(g: EventGuest): string {
  const parts: string[] = [];
  if (g.accessibility.wheelchairAccessible) parts.push('Wheelchair');
  if (g.accessibility.limitedMobility) parts.push('Limited mobility');
  if (g.accessibility.requiresCaregiver) parts.push('Caregiver');
  if (g.preferences.preferWarmSheltered) parts.push('Warm');
  if (g.preferences.preferNearStage) parts.push('Near stage');
  if (g.preferences.preferQuieterArea) parts.push('Quieter');
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export const GuestPage: React.FC = () => {
  const { user } = useAuth();
  const { events, selectedEvent, selectEvent, isEmptyDemo, toggleEmptyDemo } = useEvents();
  const {
    getEventHouseholds,
    getEventGuests,
    getEventInvitations,
    getEventNotifications,
    getEventStats,
    getGuestHouseholdForEvent,
    store: guestStore,
    createHousehold,
    createGuest,
    updateGuest,
    deleteGuest,
    importCsvRows,
    generateInvitation,
    revokeInvitation,
    sendReminder,
    submitRsvp,
    resetDemoGuests,
  } = useGuests();

  const isOrganizer = user?.role === 'organizer';
  const { getGuestPublishedTable } = useSeating();

  const [tab, setTab] = useState<OrganizerTab>('guests');
  const [listMode, setListMode] = useState<'flat' | 'household'>('household');
  const [search, setSearch] = useState('');
  const [rsvpFilter, setRsvpFilter] = useState<'all' | RsvpStatus>('all');
  const [catFilter, setCatFilter] = useState<'all' | GuestCategory>('all');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; message: string } | null>(null);

  const [guestModal, setGuestModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    guest?: EventGuest | null;
    defaultHouseholdId?: string;
  }>({ open: false, mode: 'create' });
  const [hhModalOpen, setHhModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [detailGuest, setDetailGuest] = useState<EventGuest | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<EventGuest | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const households = useMemo(
    () => (selectedEvent ? getEventHouseholds(selectedEvent.id) : []),
    [selectedEvent, getEventHouseholds],
  );
  const guests = useMemo(
    () => (selectedEvent ? getEventGuests(selectedEvent.id) : []),
    [selectedEvent, getEventGuests],
  );
  const invitations = selectedEvent ? getEventInvitations(selectedEvent.id) : [];
  const notifications = selectedEvent ? getEventNotifications(selectedEvent.id) : [];
  const stats = selectedEvent ? getEventStats(selectedEvent.id) : null;

  const householdMap = useMemo(
    () => new Map<string, Household>(households.map((h) => [h.id, h])),
    [households],
  );
  const householdNameMap = useMemo(
    () => new Map<string, string>(households.map((h) => [h.id, h.name])),
    [households],
  );

  const filteredGuests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests.filter((g) => {
      if (rsvpFilter !== 'all' && g.rsvpStatus !== rsvpFilter) return false;
      if (catFilter !== 'all' && g.category !== catFilter) return false;
      if (!q) return true;
      const hhName = householdNameMap.get(g.householdId)?.toLowerCase() ?? '';
      return (
        g.fullName.toLowerCase().includes(q) ||
        (g.email ?? '').toLowerCase().includes(q) ||
        (g.phone ?? '').toLowerCase().includes(q) ||
        hhName.includes(q)
      );
    });
  }, [guests, rsvpFilter, catFilter, search, householdNameMap]);

  if (!selectedEvent) {
    return (
      <div className="anim-page">
        <EmptyState
          icon={<Users size={24} />}
          title="No active event selected"
          description="Select an event from the top bar to manage guests or view your RSVP."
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

  // ==================== GUEST ROLE VIEW (strictly own household) ====================
  if (!isOrganizer) {
    const myHousehold = user ? getGuestHouseholdForEvent(selectedEvent.id, user.email) : null;
    const seatLookup = user
      ? getGuestPublishedTable(selectedEvent.id, selectedEvent.title, user.email, guestStore.guests)
      : { status: 'plan_not_published' as const, eventId: selectedEvent.id, eventName: selectedEvent.title };
    const siblingFunctions = events
      .filter((e) => e.weddingId === selectedEvent.weddingId)
      .sort((a, b) => a.dateISO.localeCompare(b.dateISO));

    return (
      <div className="anim-page page-stack">
        <header className="page-header">
          <div>
            <h1 className="page-title">Your RSVP</h1>
            <p className="section-subtitle">
              {selectedEvent.couplePrimary} &amp; {selectedEvent.coupleSecondary} · {selectedEvent.title} · Deadline {selectedEvent.rsvpDeadline}
            </p>
          </div>
          {myHousehold?.invitation?.devRawToken && (
            <Link
              to={`/invite/${myHousehold.invitation.devRawToken}`}
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={12} aria-hidden="true" />
              Invite Link
            </Link>
          )}
        </header>

        {siblingFunctions.length > 1 && (
          <div className="function-pills" aria-label="Switch wedding function">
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

        {/* Read-only Published Seating Assignment (strictly current guest only) */}
        <section className="card card-compact" aria-label="Your assigned table">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <div>
              <span className="metric-cell-label">Your Assigned Table · {selectedEvent.title}</span>
              {seatLookup.status === 'assigned' ? (
                <>
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.45rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.15, marginTop: 2 }}>
                    {seatLookup.tableLabel}
                  </div>
                  <p className="subtle-meta" style={{ marginTop: 2 }}>
                    {seatLookup.zones.length > 0
                      ? seatLookup.zones.map((z) => z.replace(/_/g, ' ')).join(' · ')
                      : 'Assigned seating'}
                    {` · Published ${seatLookup.publishedAt}`}
                  </p>
                </>
              ) : (
                <p className="subtle-meta" style={{ marginTop: 2 }}>
                  {seatLookup.status === 'plan_not_published'
                    ? 'Seating plan pending publication. Your table will appear here once finalized by the organizer.'
                    : seatLookup.reason === 'rsvp_pending'
                      ? 'Please confirm your RSVP below to become eligible for table assignment.'
                      : seatLookup.reason === 'rsvp_declined'
                        ? 'Your RSVP is currently marked as declined — no seat is assigned.'
                        : 'No published seat assignment found for your account on this event.'}
                </p>
              )}
            </div>
            <span
              className={`status-dot status-dot-${
                seatLookup.status === 'assigned' ? 'success' : 'warning'
              }`}
            >
              {seatLookup.status === 'assigned' ? 'Published' : 'Pending'}
            </span>
          </div>
        </section>

        {!myHousehold ? (
          <EmptyState
            icon={<MailCheck size={24} />}
            title="No household record linked"
            description={`No guest record matches ${user?.email ?? 'your email'} for ${selectedEvent.title}. Open your invitation link or contact the host.`}
          />
        ) : (
          <div className="card">
            <RsvpFormPanel
              event={selectedEvent}
              household={myHousehold.household}
              members={myHousehold.members}
              defaultSubmitterName={user?.fullName ?? myHousehold.members[0]?.fullName ?? ''}
              onSubmit={(submittedBy, responses) =>
                submitRsvp(
                  selectedEvent,
                  myHousehold.household.id,
                  submittedBy,
                  responses,
                  myHousehold.invitation?.id,
                )
              }
            />
          </div>
        )}
      </div>
    );
  }

  // ==================== ORGANIZER GUEST, INVITE & RSVP WORKSPACE ====================
  const handleExportCsv = () => {
    const csv = exportGuestsToCsv(guests, householdNameMap);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedEvent.id}-guests.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: 'success', message: `Exported ${guests.length} guest records.` });
  };

  const handleCopyInviteLink = async (rawToken?: string) => {
    if (!rawToken) {
      setFeedback({ tone: 'warning', message: 'Regenerate this invitation to copy a fresh link.' });
      return;
    }
    const url = `${window.location.origin}/invite/${rawToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ tone: 'success', message: 'Invitation link copied.' });
    } catch {
      setFeedback({ tone: 'warning', message: url });
    }
  };

  const handleGenerateInvite = async (householdId: string, householdName: string) => {
    if (pendingAction) return;
    setPendingAction(`gen:${householdId}`);
    try {
      const res = await generateInvitation(selectedEvent, householdId);
      if (res.ok) {
        setFeedback({ tone: 'success', message: `Invitation link generated for ${householdName} (simulated).` });
      } else {
        setFeedback({ tone: 'error', message: res.error ?? 'Could not generate invitation.' });
      }
    } finally {
      setPendingAction(null);
    }
  };

  const closeParentMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const details = e.currentTarget.closest('details');
    if (details) details.open = false;
  };

  const activeDenominator = Math.max((stats?.totalInvited ?? 0) - (stats?.declined ?? 0), 1);

  return (
    <div className="anim-page page-stack">
      {/* Clean Page Header: Title, Concise Context, Primary Action + Secondary Menu */}
      <header className="page-header">
        <div>
          <h1 className="page-title">Guests</h1>
          <p className="section-subtitle">
            {selectedEvent.couplePrimary} &amp; {selectedEvent.coupleSecondary} · {guests.length} invited · RSVP by {selectedEvent.rsvpDeadline}
          </p>
        </div>
        <div className="page-header-actions">
          <details className="action-menu">
            <summary className="btn btn-secondary btn-sm" aria-label="More guest actions">
              <MoreHorizontal size={14} aria-hidden="true" />
              <span>More</span>
            </summary>
            <div className="action-menu-panel">
              <button
                type="button"
                className="action-menu-item"
                onClick={(e) => {
                  closeParentMenu(e);
                  setHhModalOpen(true);
                }}
              >
                <Home size={13} aria-hidden="true" />
                New household
              </button>
              <button
                type="button"
                className="action-menu-item"
                onClick={(e) => {
                  closeParentMenu(e);
                  setCsvModalOpen(true);
                }}
              >
                <FileSpreadsheet size={13} aria-hidden="true" />
                Import CSV
              </button>
              <button
                type="button"
                className="action-menu-item"
                disabled={guests.length === 0}
                onClick={(e) => {
                  closeParentMenu(e);
                  handleExportCsv();
                }}
              >
                <Download size={13} aria-hidden="true" />
                Export CSV
              </button>
              <button
                type="button"
                className="action-menu-item"
                onClick={async (e) => {
                  closeParentMenu(e);
                  await resetDemoGuests();
                  setFeedback({ tone: 'success', message: 'Sample guest records reset.' });
                }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                Reset sample data
              </button>
            </div>
          </details>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setGuestModal({ open: true, mode: 'create' })}
          >
            <UserPlus size={13} aria-hidden="true" />
            Add Guest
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

      {/* Clean Minimal Underline Tabs */}
      <nav className="tabs-underline" role="tablist" aria-label="Guest sections">
        {(
          [
            ['guests', `Guests (${guests.length})`],
            ['overview', 'RSVP Summary'],
            ['invitations', `Invitations (${households.length})`],
            ['notifications', `Notifications (${notifications.length})`],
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

      {/* ---------- TAB: GUESTS & HOUSEHOLDS ---------- */}
      {tab === 'guests' && (
        <div className="panel-stack">
          <div className="toolbar-row">
            <div className="search-input-wrap">
              <Search size={14} className="search-input-icon" aria-hidden="true" />
              <label htmlFor="guest-search" className="sr-only">Search guests</label>
              <input
                id="guest-search"
                className="input"
                placeholder="Search name, email, phone, household…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                aria-label="Filter by RSVP status"
                className="select"
                style={{ width: 'auto' }}
                value={rsvpFilter}
                onChange={(e) => setRsvpFilter(e.target.value as 'all' | RsvpStatus)}
              >
                <option value="all">All RSVPs</option>
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending</option>
                <option value="declined">Declined</option>
              </select>
              <select
                aria-label="Filter by category"
                className="select"
                style={{ width: 'auto' }}
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as 'all' | GuestCategory)}
              >
                <option value="all">All Categories</option>
                <option value="Family">Family</option>
                <option value="Friends">Friends</option>
                <option value="Relatives">Relatives</option>
                <option value="Colleagues">Colleagues</option>
                <option value="VIP">VIP</option>
              </select>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setListMode((m) => (m === 'household' ? 'flat' : 'household'))}
              >
                {listMode === 'household' ? 'Flat list' : 'By household'}
              </button>
            </div>
          </div>

          {filteredGuests.length === 0 ? (
            <EmptyState
              icon={<Users size={24} />}
              title="No matching guests"
              description="Adjust your filters or add guests manually / via CSV."
              action={
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setGuestModal({ open: true, mode: 'create' })}
                >
                  Add Guest
                </button>
              }
            />
          ) : listMode === 'household' ? (
            <div className="card" style={{ paddingBlock: '0.25rem' }}>
              {households.map((hh, idx) => {
                const members = filteredGuests.filter((g) => g.householdId === hh.id);
                if (members.length === 0) return null;
                const confirmed = members.filter((m) => m.rsvpStatus === 'confirmed').length;
                return (
                  <details key={hh.id} className="collapsible-group" open={idx < 2 || Boolean(search.trim())}>
                    <summary className="collapsible-summary">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flexWrap: 'wrap' }}>
                        <ChevronDown size={14} color="var(--text-subtle)" aria-hidden="true" />
                        <span className="collapsible-title" style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                          {hh.name}
                        </span>
                        <span className="subtle-meta">
                          {members.length} {members.length === 1 ? 'guest' : 'guests'} · {confirmed} confirmed
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setGuestModal({ open: true, mode: 'create', defaultHouseholdId: hh.id });
                        }}
                      >
                        + Member
                      </button>
                    </summary>

                    <div className="collapsible-body table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Guest</th>
                            <th>Role</th>
                            <th>RSVP</th>
                            <th>Preferences &amp; Needs</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {members.map((g) => (
                            <tr key={g.id}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{g.fullName}</div>
                                <div className="subtle-meta" style={{ fontSize: '0.68rem' }}>
                                  {g.email || g.phone || '—'}
                                </div>
                              </td>
                              <td>
                                {g.relationship}
                                <div className="subtle-meta" style={{ fontSize: '0.68rem' }}>{g.category}</div>
                              </td>
                              <td>
                                <span
                                  className={`status-dot status-dot-${
                                    g.rsvpStatus === 'confirmed' ? 'success' : g.rsvpStatus === 'declined' ? 'error' : 'warning'
                                  }`}
                                >
                                  {g.rsvpStatus}
                                </span>
                              </td>
                              <td className="inline-note-list">{summarizeGuestNeeds(g)}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '0.28rem' }}
                                  aria-label={`View ${g.fullName}`}
                                  onClick={() => setDetailGuest(g)}
                                >
                                  <Eye size={13} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '0.28rem' }}
                                  aria-label={`Edit ${g.fullName}`}
                                  onClick={() => setGuestModal({ open: true, mode: 'edit', guest: g })}
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-danger-ghost btn-sm"
                                  style={{ padding: '0.28rem' }}
                                  aria-label={`Remove ${g.fullName}`}
                                  onClick={() => setConfirmDelete(g)}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                );
              })}
            </div>
          ) : (
            <div className="card">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Guest</th>
                      <th>Household</th>
                      <th>Category</th>
                      <th>RSVP</th>
                      <th>Needs</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGuests.map((g) => (
                      <tr key={g.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{g.fullName}</div>
                          <div className="subtle-meta" style={{ fontSize: '0.68rem' }}>{g.email || g.phone || '—'}</div>
                        </td>
                        <td>{householdNameMap.get(g.householdId) ?? '—'}</td>
                        <td>{g.category}</td>
                        <td>
                          <span
                            className={`status-dot status-dot-${
                              g.rsvpStatus === 'confirmed' ? 'success' : g.rsvpStatus === 'declined' ? 'error' : 'warning'
                            }`}
                          >
                            {g.rsvpStatus}
                          </span>
                        </td>
                        <td className="inline-note-list">{summarizeGuestNeeds(g)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0.28rem' }} onClick={() => setDetailGuest(g)} aria-label={`View ${g.fullName}`}>
                            <Eye size={13} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0.28rem' }} onClick={() => setGuestModal({ open: true, mode: 'edit', guest: g })} aria-label={`Edit ${g.fullName}`}>
                            <Pencil size={13} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-danger-ghost btn-sm" style={{ padding: '0.28rem' }} onClick={() => setConfirmDelete(g)} aria-label={`Remove ${g.fullName}`}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------- TAB: RSVP SUMMARY ---------- */}
      {tab === 'overview' && stats && (
        <div className="panel-stack">
          <section className="metric-strip" aria-label="RSVP counts">
            <div className="metric-cell">
              <span className="metric-cell-label">Invited</span>
              <span className="metric-cell-value">{stats.totalInvited}</span>
              <span className="metric-cell-note">{stats.totalHouseholds} households</span>
            </div>
            <div className="metric-cell">
              <span className="metric-cell-label">Confirmed</span>
              <span className="metric-cell-value">{stats.confirmed}</span>
              <span className="metric-cell-note">
                {stats.totalInvited > 0 ? `${Math.round((stats.confirmed / stats.totalInvited) * 100)}%` : '0%'}
              </span>
            </div>
            <div className="metric-cell">
              <span className="metric-cell-label">Pending</span>
              <span className="metric-cell-value">{stats.pending}</span>
              <span className="metric-cell-note">{stats.pendingHouseholds} households open</span>
            </div>
            <div className="metric-cell">
              <span className="metric-cell-label">Declined</span>
              <span className="metric-cell-value">{stats.declined}</span>
              <span className="metric-cell-note">{stats.respondedHouseholds} households done</span>
            </div>
          </section>

          <div className="grid-2">
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
                Accessibility Requests
              </h2>
              <div className="panel-stack" style={{ gap: '0.6rem' }}>
                {(
                  [
                    ['Wheelchair-accessible', stats.wheelchairCount],
                    ['Limited mobility', stats.limitedMobilityCount],
                    ['Caregiver / companion', stats.caregiverCount],
                  ] as const
                ).map(([label, val]) => (
                  <div className="meter-row" key={label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                      <span>{label}</span>
                      <strong>{val}</strong>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill meter-fill-sage" style={{ width: `${Math.min(100, (val / activeDenominator) * 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
                Seating Preferences
              </h2>
              <div className="panel-stack" style={{ gap: '0.6rem' }}>
                {(
                  [
                    ['Sit with family', stats.familyTogetherCount],
                    ['Warm / sheltered', stats.warmPreferredCount],
                    ['Near stage', stats.nearStageCount],
                    ['Quieter area', stats.quietPreferredCount],
                  ] as const
                ).map(([label, val]) => (
                  <div className="meter-row" key={label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                      <span>{label}</span>
                      <strong>{val}</strong>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill" style={{ width: `${Math.min(100, (val / activeDenominator) * 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------- TAB: INVITATIONS ---------- */}
      {tab === 'invitations' && (
        <div className="card">
          {households.length === 0 ? (
            <EmptyState
              icon={<MailCheck size={24} />}
              title="No households yet"
              description="Create a household to generate invitation links."
            />
          ) : (
            <div className="list-stack">
              {households.map((hh) => {
                const members = guests.filter((g) => g.householdId === hh.id);
                const latestInv = invitations.find((i) => i.householdId === hh.id) ?? null;
                const effStatus = latestInv ? getEffectiveInvitationStatus(latestInv) : 'draft';
                const dotTone =
                  effStatus === 'accepted'
                    ? 'success'
                    : effStatus === 'sent'
                      ? 'gold'
                      : effStatus === 'revoked' || effStatus === 'expired'
                        ? 'error'
                        : '';

                return (
                  <div key={hh.id} className="function-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 'var(--text-sm)' }}>{hh.name}</strong>
                        <span className={`status-dot ${dotTone ? `status-dot-${dotTone}` : ''}`}>
                          {effStatus}
                        </span>
                      </div>
                      <p className="subtle-meta" style={{ marginTop: 2 }}>
                        {members.length} {members.length === 1 ? 'member' : 'members'}
                        {latestInv ? ` · Expires ${new Date(latestInv.expiresAt).toLocaleDateString()}` : ' · Not generated'}
                      </p>
                    </div>

                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {latestInv?.devRawToken && effStatus !== 'revoked' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCopyInviteLink(latestInv.devRawToken)}
                          >
                            <Copy size={12} aria-hidden="true" />
                            Copy
                          </button>
                          <Link to={`/invite/${latestInv.devRawToken}`} className="btn btn-ghost btn-sm">
                            <ExternalLink size={12} aria-hidden="true" />
                            Open
                          </Link>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={pendingAction === `gen:${hh.id}`}
                        onClick={() => void handleGenerateInvite(hh.id, hh.name)}
                      >
                        <Send size={12} aria-hidden="true" />
                        {pendingAction === `gen:${hh.id}` ? 'Generating…' : latestInv ? 'Regenerate' : 'Generate'}
                      </button>
                      {effStatus === 'sent' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={pendingAction === `rem:${hh.id}`}
                          onClick={async () => {
                            if (pendingAction) return;
                            setPendingAction(`rem:${hh.id}`);
                            try {
                              const res = await sendReminder(selectedEvent, hh.id, 'invitation_reminder');
                              if (res.ok) setFeedback({ tone: 'success', message: `Reminder logged for ${hh.name}.` });
                              else setFeedback({ tone: 'error', message: res.error ?? 'Could not log reminder.' });
                            } finally {
                              setPendingAction(null);
                            }
                          }}
                        >
                          {pendingAction === `rem:${hh.id}` ? 'Logging…' : 'Remind'}
                        </button>
                      )}
                      {latestInv && effStatus !== 'revoked' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-danger-ghost btn-sm"
                          disabled={pendingAction === `rev:${latestInv.id}`}
                          onClick={async () => {
                            if (pendingAction) return;
                            setPendingAction(`rev:${latestInv.id}`);
                            try {
                              const res = await revokeInvitation(selectedEvent, latestInv.id);
                              if (res.ok) setFeedback({ tone: 'warning', message: `Revoked invite for ${hh.name}.` });
                              else setFeedback({ tone: 'error', message: res.error ?? 'Could not revoke invitation.' });
                            } finally {
                              setPendingAction(null);
                            }
                          }}
                        >
                          <XCircle size={12} aria-hidden="true" />
                          {pendingAction === `rev:${latestInv.id}` ? 'Revoking…' : 'Revoke'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------- TAB: NOTIFICATIONS ---------- */}
      {tab === 'notifications' && (
        <div className="card">
          <div className="section-header">
            <h2 className="card-title">Activity &amp; Reminders</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pendingAction === 'bulk_reminders'}
              onClick={async () => {
                if (pendingAction) return;
                const pendingHh = households.filter((h) =>
                  guests.some((g) => g.householdId === h.id && g.rsvpStatus === 'pending'),
                );
                if (pendingHh.length === 0) {
                  setFeedback({ tone: 'warning', message: 'No pending households need reminders.' });
                  return;
                }
                setPendingAction('bulk_reminders');
                try {
                  let okCount = 0;
                  let lastError: string | undefined;
                  for (const h of pendingHh) {
                    const res = await sendReminder(selectedEvent, h.id, 'deadline_approaching');
                    if (res.ok) okCount += 1;
                    else lastError = res.error;
                  }
                  if (lastError) {
                    setFeedback({
                      tone: 'error',
                      message: `Logged ${okCount} of ${pendingHh.length} reminders. Error: ${lastError}`,
                    });
                  } else {
                    setFeedback({ tone: 'success', message: `Logged deadline reminders for ${okCount} household(s).` });
                  }
                } finally {
                  setPendingAction(null);
                }
              }}
            >
              <Bell size={12} aria-hidden="true" />
              {pendingAction === 'bulk_reminders' ? 'Logging…' : 'Log reminders'}
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="subtle-meta">No notification records yet.</p>
          ) : (
            <div className="list-stack">
              {notifications.map((n) => (
                <div className="list-row" key={n.id}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>{n.title}</div>
                    <p className="subtle-meta" style={{ marginTop: 2 }}>{n.message}</p>
                  </div>
                  <span className="subtle-meta" style={{ whiteSpace: 'nowrap' }}>
                    {new Date(n.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <p className="dev-footnote">
        Simulated local delivery only — no real email or SMS is sent yet (Amazon SES arrives in Phase 6).
      </p>

      {/* Confirmation Dialog for Destructive Removal */}
      {confirmDelete && (
        <div className="modal-backdrop" role="presentation" onClick={() => setConfirmDelete(null)}>
          <div className="modal-panel" style={{ maxWidth: 400 }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="card-title">Remove guest?</h2>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                Remove <strong>{confirmDelete.fullName}</strong> from {selectedEvent.title}? Other household members stay intact.
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pendingAction === `del:${confirmDelete.id}`}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ background: 'var(--error)' }}
                disabled={pendingAction === `del:${confirmDelete.id}`}
                onClick={async () => {
                  if (pendingAction) return;
                  setPendingAction(`del:${confirmDelete.id}`);
                  try {
                    const res = await deleteGuest(selectedEvent, confirmDelete.id);
                    if (res.ok) {
                      setFeedback({ tone: 'warning', message: `Removed "${confirmDelete.fullName}".` });
                      setConfirmDelete(null);
                    } else {
                      setFeedback({ tone: 'error', message: res.error ?? 'Could not remove guest.' });
                      setConfirmDelete(null);
                    }
                  } finally {
                    setPendingAction(null);
                  }
                }}
              >
                {pendingAction === `del:${confirmDelete.id}` ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <GuestFormModal
        isOpen={guestModal.open}
        mode={guestModal.mode}
        households={households}
        initialGuest={guestModal.guest}
        defaultHouseholdId={guestModal.defaultHouseholdId}
        onClose={() => setGuestModal({ open: false, mode: 'create' })}
        onSubmit={async (input, guestId) => {
          const res = guestId
            ? await updateGuest(selectedEvent, guestId, input)
            : await createGuest(selectedEvent, input);
          if (res.ok) {
            setFeedback({
              tone: 'success',
              message: guestId ? `Updated "${input.fullName}".` : `Added "${input.fullName}".`,
            });
          }
          return res;
        }}
      />
      <HouseholdFormModal
        isOpen={hhModalOpen}
        onClose={() => setHhModalOpen(false)}
        onSubmit={async (input) => {
          const res = await createHousehold(selectedEvent, input);
          if (res.ok) setFeedback({ tone: 'success', message: `Created household "${input.name}".` });
          return res;
        }}
      />
      <GuestDetailModal
        guest={detailGuest}
        household={detailGuest ? householdMap.get(detailGuest.householdId) ?? null : null}
        companions={
          detailGuest
            ? guests.filter((g) => g.householdId === detailGuest.householdId && g.id !== detailGuest.id)
            : []
        }
        onClose={() => setDetailGuest(null)}
        onEdit={(g) => setGuestModal({ open: true, mode: 'edit', guest: g })}
      />
      <CsvImportModal
        isOpen={csvModalOpen}
        existingGuests={guests}
        households={households}
        onClose={() => setCsvModalOpen(false)}
        onImport={async (rows, skipDup) => {
          const res = await importCsvRows(selectedEvent, rows, skipDup);
          if (res.ok && res.data) {
            setFeedback({
              tone: 'success',
              message: `Imported ${res.data.importedCount} guest(s), skipped ${res.data.skippedCount}.`,
            });
          }
          return res;
        }}
      />
    </div>
  );
};
