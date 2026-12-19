import React from 'react';
import { Accessibility, Heart, Mail, Pencil, Phone, Users } from 'lucide-react';
import type { EventGuest, Household } from '../../types/domain';
import { Modal } from '../ui/Modal';

interface GuestDetailModalProps {
  guest: EventGuest | null;
  household: Household | null;
  companions: EventGuest[];
  onClose: () => void;
  onEdit: (guest: EventGuest) => void;
}

export const GuestDetailModal: React.FC<GuestDetailModalProps> = ({
  guest,
  household,
  companions,
  onClose,
  onEdit,
}) => {
  if (!guest) return null;

  const prefBadges: string[] = [];
  if (guest.preferences.sitWithFamily) prefBadges.push('Sit with family');
  if (guest.preferences.preferWarmSheltered) prefBadges.push('Warm / sheltered');
  if (guest.preferences.preferNearStage) prefBadges.push('Near stage');
  if (guest.preferences.preferQuieterArea) prefBadges.push('Quieter area');

  const accBadges: string[] = [];
  if (guest.accessibility.wheelchairAccessible) accBadges.push('Wheelchair accessible');
  if (guest.accessibility.limitedMobility) accBadges.push('Limited mobility');
  if (guest.accessibility.requiresCaregiver) {
    accBadges.push(`Caregiver: ${guest.accessibility.caregiverName || 'Required'}`);
  }

  return (
    <Modal
      isOpen
      title={guest.fullName}
      subtitle={`${guest.category} • ${guest.relationship}${guest.isRepresentative ? ' (Representative)' : ''}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              onClose();
              onEdit(guest);
            }}
          >
            <Pencil size={13} aria-hidden="true" />
            Edit Guest
          </button>
        </>
      }
    >
      <div className="panel-stack" style={{ gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span
            className={`badge badge-${guest.rsvpStatus === 'confirmed' ? 'success' : guest.rsvpStatus === 'declined' ? 'error' : 'warning'}`}
            style={{ textTransform: 'capitalize' }}
          >
            RSVP: {guest.rsvpStatus}
          </span>
          <span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>
            Invite: {guest.invitationStatus}
          </span>
        </div>

        <div className="card card-compact card-soft">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: 'var(--text-xs)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Users size={13} color="var(--accent-gold)" aria-hidden="true" />
              Household: <strong>{household?.name ?? 'Unknown'}</strong>
            </span>
            {guest.email && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Mail size={13} color="var(--accent-gold)" aria-hidden="true" />
                {guest.email}
              </span>
            )}
            {guest.phone && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Phone size={13} color="var(--accent-gold)" aria-hidden="true" />
                {guest.phone}
              </span>
            )}
          </div>
        </div>

        <div>
          <p className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem' }}>
            <Heart size={13} color="var(--accent-gold)" aria-hidden="true" />
            Seating Preferences
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {prefBadges.length > 0 ? (
              prefBadges.map((b) => (
                <span key={b} className="badge badge-gold">
                  {b}
                </span>
              ))
            ) : (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>No special preferences recorded.</span>
            )}
            {guest.preferences.preferredFriendNames.map((fn) => (
              <span key={fn} className="badge badge-info">
                With {fn}
              </span>
            ))}
          </div>
        </div>

        <div>
          <p className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem' }}>
            <Accessibility size={13} color="var(--accent-gold)" aria-hidden="true" />
            Accessibility Requirements
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {accBadges.length > 0 ? (
              accBadges.map((b) => (
                <span key={b} className="badge badge-warning">
                  {b}
                </span>
              ))
            ) : (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>None specified.</span>
            )}
          </div>
          {guest.accessibility.specialRequests && (
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: 6 }}>
              Note: {guest.accessibility.specialRequests}
            </p>
          )}
        </div>

        {companions.length > 0 && (
          <div>
            <p className="field-label" style={{ marginBottom: '0.35rem' }}>
              Other Household Members ({companions.length})
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {companions.map((c) => (
                <span key={c.id} className="badge badge-neutral">
                  {c.fullName} ({c.relationship})
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
