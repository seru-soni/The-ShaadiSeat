import React, { useState } from 'react';
import { Accessibility, CheckCircle2, Lock, Send } from 'lucide-react';
import type { EventGuest, Household, RsvpMemberResponse, WeddingEvent } from '../../types/domain';
import { isPastRsvpDeadline } from '../../services/permissions';
import { ToastBanner } from '../ui/ToastBanner';

interface RsvpFormPanelProps {
  event: WeddingEvent;
  household: Household;
  members: EventGuest[];
  defaultSubmitterName: string;
  onSubmit: (
    submittedByName: string,
    responses: RsvpMemberResponse[],
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

interface MemberDraft {
  guestId: string;
  fullName: string;
  relationship: string;
  rsvpStatus: 'confirmed' | 'declined';
  preferences: RsvpMemberResponse['preferences'];
  friendText: string;
  accessibility: RsvpMemberResponse['accessibility'];
}

export const RsvpFormPanel: React.FC<RsvpFormPanelProps> = ({
  event,
  household,
  members,
  defaultSubmitterName,
  onSubmit,
}) => {
  const formKey = `${event.id}-${household.id}-${members.map((m) => `${m.id}:${m.rsvpStatus}`).join('|')}`;
  return (
    <RsvpFormInner
      key={formKey}
      event={event}
      household={household}
      members={members}
      defaultSubmitterName={defaultSubmitterName}
      onSubmit={onSubmit}
    />
  );
};

const RsvpFormInner: React.FC<RsvpFormPanelProps> = ({
  event,
  household,
  members,
  defaultSubmitterName,
  onSubmit,
}) => {
  const deadlinePassed = isPastRsvpDeadline(event);
  const [submitterName, setSubmitterName] = useState(defaultSubmitterName);
  const [drafts, setDrafts] = useState<MemberDraft[]>(() =>
    members.map((m) => ({
      guestId: m.id,
      fullName: m.fullName,
      relationship: m.relationship,
      rsvpStatus: m.rsvpStatus === 'declined' ? 'declined' : 'confirmed',
      preferences: {
        ...m.preferences,
        preferredFriendNames: [...m.preferences.preferredFriendNames],
      },
      friendText: m.preferences.preferredFriendNames.join(', '),
      accessibility: { ...m.accessibility },
    })),
  );
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const updateDraft = (guestId: string, updater: (prev: MemberDraft) => MemberDraft) => {
    setDrafts((prev) => prev.map((d) => (d.guestId === guestId ? updater(d) : d)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);

    if (deadlinePassed) {
      setFeedback({
        tone: 'error',
        message: `The RSVP deadline (${event.rsvpDeadline}) has passed. Contact the organizer for updates.`,
      });
      return;
    }
    if (submitterName.trim().length < 2) {
      setFeedback({ tone: 'error', message: 'Please enter your name as the submitting representative.' });
      return;
    }

    const responses: RsvpMemberResponse[] = drafts.map((d) => ({
      guestId: d.guestId,
      fullName: d.fullName.trim() || 'Guest',
      rsvpStatus: d.rsvpStatus,
      preferences: {
        ...d.preferences,
        preferredFriendNames: d.friendText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      },
      accessibility: { ...d.accessibility },
    }));

    setSubmitting(true);
    try {
      const res = await onSubmit(submitterName.trim(), responses);
      if (!res.ok) {
        setFeedback({ tone: 'error', message: res.error ?? 'Could not submit RSVP.' });
        return;
      }
      const attending = responses.filter((r) => r.rsvpStatus === 'confirmed').length;
      setFeedback({
        tone: 'success',
        message: `RSVP saved for ${household.name}: ${attending} attending, ${responses.length - attending} declined. You can update this until ${event.rsvpDeadline}.`,
      });
    } catch (err) {
      setFeedback({ tone: 'error', message: err instanceof Error ? err.message : 'Could not submit RSVP.' });
    } finally {
      setSubmitting(false);
    }
  };

  const attendingTotal = drafts.filter((d) => d.rsvpStatus === 'confirmed').length;

  return (
    <form onSubmit={handleSubmit} className="panel-stack" noValidate>
      {deadlinePassed && (
        <div className="feedback-banner feedback-warning" role="status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <Lock size={14} aria-hidden="true" />
            RSVP deadline ({event.rsvpDeadline}) has passed. Submissions are locked—please contact the organizer.
          </span>
        </div>
      )}

      {feedback && (
        <ToastBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <div className="card card-compact card-soft">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div>
            <strong style={{ fontSize: 'var(--text-sm)' }}>{household.name}</strong>
            <p style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Authorized household allowance: {household.maxAllowedGuests} invited{' '}
              {household.maxAllowedGuests === 1 ? 'person' : 'people'}. Additional uninvited guests cannot be added.
            </p>
          </div>
          <span className="badge badge-gold">
            {attendingTotal} / {drafts.length} attending
          </span>
        </div>
      </div>

      <div className="field" style={{ maxWidth: 340 }}>
        <label htmlFor="rsvp-submitter" className="field-label">
          Submitted by (Household Representative) *
        </label>
        <input
          id="rsvp-submitter"
          className="input"
          value={submitterName}
          disabled={deadlinePassed}
          onChange={(e) => setSubmitterName(e.target.value)}
        />
      </div>

      <div className="panel-stack" style={{ gap: 'var(--space-3)' }}>
        {drafts.map((member) => {
          const isAttending = member.rsvpStatus === 'confirmed';
          return (
            <div key={member.guestId} className="card card-compact">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                  marginBottom: isAttending ? 'var(--space-3)' : 0,
                }}
              >
                <div className="field" style={{ flex: 1, minWidth: 180 }}>
                  <label htmlFor={`member-name-${member.guestId}`} className="field-label">
                    Guest Name ({member.relationship})
                  </label>
                  <input
                    id={`member-name-${member.guestId}`}
                    className="input"
                    disabled={deadlinePassed}
                    value={member.fullName}
                    onChange={(e) =>
                      updateDraft(member.guestId, (p) => ({ ...p, fullName: e.target.value }))
                    }
                  />
                </div>

                <div className="segment-bar" role="group" aria-label={`Attendance for ${member.fullName}`}>
                  <button
                    type="button"
                    disabled={deadlinePassed}
                    className={`segment-btn${isAttending ? ' segment-btn-active' : ''}`}
                    onClick={() => updateDraft(member.guestId, (p) => ({ ...p, rsvpStatus: 'confirmed' }))}
                  >
                    Attending
                  </button>
                  <button
                    type="button"
                    disabled={deadlinePassed}
                    className={`segment-btn${!isAttending ? ' segment-btn-active' : ''}`}
                    onClick={() => updateDraft(member.guestId, (p) => ({ ...p, rsvpStatus: 'declined' }))}
                  >
                    Declining
                  </button>
                </div>
              </div>

              {isAttending && (
                <div className="panel-stack" style={{ gap: 'var(--space-3)', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                  <div>
                    <span className="field-label" style={{ display: 'block', marginBottom: '0.35rem' }}>
                      Seating Preferences
                    </span>
                    <div className="check-grid">
                      {(
                        [
                          ['sitWithFamily', 'Sit with family'],
                          ['preferWarmSheltered', 'Warm / sheltered seating'],
                          ['preferNearStage', 'Near stage'],
                          ['preferQuieterArea', 'Quieter area'],
                        ] as const
                      ).map(([key, label]) => (
                        <label
                          key={key}
                          className={`check-chip${member.preferences[key] ? ' check-chip-active' : ''}`}
                        >
                          <input
                            type="checkbox"
                            disabled={deadlinePassed}
                            checked={member.preferences[key]}
                            onChange={(e) =>
                              updateDraft(member.guestId, (p) => ({
                                ...p,
                                preferences: { ...p.preferences, [key]: e.target.checked },
                              }))
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor={`member-friends-${member.guestId}`} className="field-label">
                      Prefer sitting with selected friends (optional, comma-separated)
                    </label>
                    <input
                      id={`member-friends-${member.guestId}`}
                      className="input"
                      disabled={deadlinePassed}
                      placeholder="e.g. Friend's full name"
                      value={member.friendText}
                      onChange={(e) =>
                        updateDraft(member.guestId, (p) => ({ ...p, friendText: e.target.value }))
                      }
                    />
                  </div>

                  <div>
                    <span
                      className="field-label"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem' }}
                    >
                      <Accessibility size={13} color="var(--accent-gold)" aria-hidden="true" />
                      Accessibility Requirements
                    </span>
                    <div className="check-grid">
                      {(
                        [
                          ['wheelchairAccessible', 'Wheelchair-accessible seating'],
                          ['limitedMobility', 'Limited mobility'],
                          ['requiresCaregiver', 'Needs caregiver / companion'],
                        ] as const
                      ).map(([key, label]) => (
                        <label
                          key={key}
                          className={`check-chip${member.accessibility[key] ? ' check-chip-active' : ''}`}
                        >
                          <input
                            type="checkbox"
                            disabled={deadlinePassed}
                            checked={member.accessibility[key]}
                            onChange={(e) =>
                              updateDraft(member.guestId, (p) => ({
                                ...p,
                                accessibility: { ...p.accessibility, [key]: e.target.checked },
                              }))
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {member.accessibility.requiresCaregiver && (
                    <div className="field">
                      <label htmlFor={`member-cg-${member.guestId}`} className="field-label">
                        Caregiver / Companion Name *
                      </label>
                      <input
                        id={`member-cg-${member.guestId}`}
                        className="input"
                        disabled={deadlinePassed}
                        placeholder="Companion sitting beside this guest"
                        value={member.accessibility.caregiverName ?? ''}
                        onChange={(e) =>
                          updateDraft(member.guestId, (p) => ({
                            ...p,
                            accessibility: { ...p.accessibility, caregiverName: e.target.value },
                          }))
                        }
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor={`member-req-${member.guestId}`} className="field-label">
                      Other Special Requests (optional)
                    </label>
                    <input
                      id={`member-req-${member.guestId}`}
                      className="input"
                      disabled={deadlinePassed}
                      placeholder="e.g. Prefer aisle seat or away from speakers"
                      value={member.accessibility.specialRequests ?? ''}
                      onChange={(e) =>
                        updateDraft(member.guestId, (p) => ({
                          ...p,
                          accessibility: { ...p.accessibility, specialRequests: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
          <CheckCircle2 size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} color="var(--success)" aria-hidden="true" />
          Preferences are saved separately for {event.title}. Deadline: {event.rsvpDeadline}.
        </span>
        <button type="submit" className="btn btn-primary" disabled={deadlinePassed || submitting}>
          <Send size={14} aria-hidden="true" />
          {submitting ? 'Saving RSVP…' : 'Save Household RSVP'}
        </button>
      </div>
    </form>
  );
};
