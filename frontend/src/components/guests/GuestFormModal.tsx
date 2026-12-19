import React, { useState } from 'react';
import type {
  GuestCategory,
  GuestFormInput,
  Household,
  HouseholdRelationship,
} from '../../types/domain';
import { EMPTY_ACCESSIBILITY, EMPTY_PREFS } from '../../data/guestSeedData';
import { validateHouseholdInput, type FieldErrors } from '../../services/validation';
import { Modal } from '../ui/Modal';

const CATEGORIES: GuestCategory[] = ['Family', 'Friends', 'Relatives', 'Colleagues', 'VIP'];
const RELATIONSHIPS: HouseholdRelationship[] = [
  'Representative',
  'Spouse',
  'Parent',
  'Child',
  'Sibling',
  'Grandparent',
  'Relative',
  'Friend',
  'Colleague',
];

interface GuestFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  households: Household[];
  initialGuest?: {
    id: string;
    fullName: string;
    email?: string;
    phone?: string;
    householdId: string;
    relationship: HouseholdRelationship;
    category: GuestCategory;
    isRepresentative: boolean;
    preferences: GuestFormInput['preferences'];
    accessibility: GuestFormInput['accessibility'];
  } | null;
  defaultHouseholdId?: string;
  onClose: () => void;
  onSubmit: (
    input: GuestFormInput,
    guestId?: string,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

function buildInitial(
  households: Household[],
  initialGuest?: GuestFormModalProps['initialGuest'],
  defaultHouseholdId?: string,
): GuestFormInput {
  if (initialGuest) {
    return {
      fullName: initialGuest.fullName,
      email: initialGuest.email ?? '',
      phone: initialGuest.phone ?? '',
      householdId: initialGuest.householdId,
      newHouseholdName: '',
      relationship: initialGuest.relationship,
      category: initialGuest.category,
      isRepresentative: initialGuest.isRepresentative,
      preferences: {
        ...initialGuest.preferences,
        preferredFriendNames: [...initialGuest.preferences.preferredFriendNames],
      },
      accessibility: { ...initialGuest.accessibility },
    };
  }
  return {
    fullName: '',
    email: '',
    phone: '',
    householdId: defaultHouseholdId ?? households[0]?.id ?? '__new__',
    newHouseholdName: '',
    relationship: 'Representative',
    category: 'Family',
    isRepresentative: true,
    preferences: { ...EMPTY_PREFS, preferredFriendNames: [] },
    accessibility: { ...EMPTY_ACCESSIBILITY },
  };
}

export const GuestFormModal: React.FC<GuestFormModalProps> = (props) => {
  if (!props.isOpen) return null;
  const key = `${props.mode}-${props.initialGuest?.id ?? 'new'}-${props.defaultHouseholdId ?? 'any'}`;
  return <GuestFormInner key={key} {...props} />;
};

const GuestFormInner: React.FC<GuestFormModalProps> = ({
  mode,
  households,
  initialGuest,
  defaultHouseholdId,
  onClose,
  onSubmit,
}) => {
  const [form, setForm] = useState<GuestFormInput>(() =>
    buildInitial(households, initialGuest, defaultHouseholdId),
  );
  const [friendText, setFriendText] = useState(() =>
    (initialGuest?.preferences.preferredFriendNames ?? []).join(', '),
  );
  const [errors, setErrors] = useState<FieldErrors<string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const nextErrors: FieldErrors<string> = {};
    if (form.fullName.trim().length < 2) nextErrors.fullName = 'Enter the guest’s full name.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      nextErrors.email = 'Enter a valid email or leave blank.';
    }
    if (form.phone.trim() && form.phone.trim().length < 7) {
      nextErrors.phone = 'Enter a valid phone number or leave blank.';
    }
    if (form.householdId === '__new__') {
      const hhErr = validateHouseholdInput({
        name: form.newHouseholdName ?? '',
        maxAllowedGuests: 2,
        notes: '',
      });
      if (hhErr.name) nextErrors.newHouseholdName = hhErr.name;
    } else if (!form.householdId) {
      nextErrors.householdId = 'Select a household.';
    }
    if (form.accessibility.requiresCaregiver && !(form.accessibility.caregiverName ?? '').trim()) {
      nextErrors.caregiverName = 'Enter the caregiver or companion name.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: GuestFormInput = {
      ...form,
      preferences: {
        ...form.preferences,
        preferredFriendNames: friendText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      },
    };
    setSubmitting(true);
    try {
      const res = await onSubmit(payload, initialGuest?.id);
      if (!res.ok) {
        setSubmitError(res.error ?? 'Could not save guest.');
        return;
      }
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save guest.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      title={mode === 'edit' ? 'Edit Individual Guest' : 'Add Individual Guest'}
      subtitle="Every person has their own record—even within the same household."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form="guest-form-modal" className="btn btn-primary btn-sm" disabled={submitting}>
            {submitting ? 'Saving…' : mode === 'edit' ? 'Save Guest' : 'Add Guest'}
          </button>
        </>
      }
    >
      <form id="guest-form-modal" onSubmit={handleSubmit} className="form-grid" noValidate>
        {submitError && (
          <div className="feedback-banner feedback-error form-col-full" role="alert">
            <span>{submitError}</span>
          </div>
        )}

        <div className="field form-col-full">
          <label htmlFor="gst-name" className="field-label">Full Name *</label>
          <input
            id="gst-name"
            className={`input${errors.fullName ? ' input-error' : ''}`}
            placeholder="e.g. Meera Sharma"
            value={form.fullName}
            onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
          />
          {errors.fullName && <span className="field-error">{errors.fullName}</span>}
        </div>

        <div className="field">
          <label htmlFor="gst-email" className="field-label">Email</label>
          <input
            id="gst-email"
            type="email"
            className={`input${errors.email ? ' input-error' : ''}`}
            placeholder="guest@example.com"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />
          {errors.email && <span className="field-error">{errors.email}</span>}
        </div>

        <div className="field">
          <label htmlFor="gst-phone" className="field-label">Phone</label>
          <input
            id="gst-phone"
            type="tel"
            className={`input${errors.phone ? ' input-error' : ''}`}
            placeholder="+91 98XXX XXXXX"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
          {errors.phone && <span className="field-error">{errors.phone}</span>}
        </div>

        <div className="field">
          <label htmlFor="gst-hh" className="field-label">Household / Family *</label>
          <select
            id="gst-hh"
            className="select"
            value={form.householdId}
            onChange={(e) => setForm((p) => ({ ...p, householdId: e.target.value }))}
          >
            {households.map((hh) => (
              <option key={hh.id} value={hh.id}>
                {hh.name}
              </option>
            ))}
            {mode === 'create' && <option value="__new__">+ Create new household…</option>}
          </select>
        </div>

        <div className="field">
          <label htmlFor="gst-cat" className="field-label">Category *</label>
          <select
            id="gst-cat"
            className="select"
            value={form.category}
            onChange={(e) => setForm((p) => ({ ...p, category: e.target.value as GuestCategory }))}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {form.householdId === '__new__' && (
          <div className="field form-col-full">
            <label htmlFor="gst-new-hh" className="field-label">New Household Name *</label>
            <input
              id="gst-new-hh"
              className={`input${errors.newHouseholdName ? ' input-error' : ''}`}
              placeholder="e.g. Joshi Family"
              value={form.newHouseholdName ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, newHouseholdName: e.target.value }))}
            />
            {errors.newHouseholdName && <span className="field-error">{errors.newHouseholdName}</span>}
          </div>
        )}

        <div className="field">
          <label htmlFor="gst-rel" className="field-label">Relationship to Representative</label>
          <select
            id="gst-rel"
            className="select"
            value={form.relationship}
            onChange={(e) =>
              setForm((p) => ({ ...p, relationship: e.target.value as HouseholdRelationship }))
            }
          >
            {RELATIONSHIPS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label className={`check-chip${form.isRepresentative ? ' check-chip-active' : ''}`}>
            <input
              type="checkbox"
              checked={form.isRepresentative}
              onChange={(e) => setForm((p) => ({ ...p, isRepresentative: e.target.checked }))}
            />
            <span>Household Representative</span>
          </label>
        </div>

        <div className="field form-col-full">
          <span className="field-label">Seating Preferences (Event-Specific)</span>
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
                className={`check-chip${form.preferences[key] ? ' check-chip-active' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={form.preferences[key]}
                  onChange={(e) =>
                    setForm((p) => ({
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

        <div className="field form-col-full">
          <label htmlFor="gst-friends" className="field-label">Preferred Friends (comma-separated)</label>
          <input
            id="gst-friends"
            className="input"
            placeholder="e.g. Deepa Nair, Arvind Nair"
            value={friendText}
            onChange={(e) => setFriendText(e.target.value)}
          />
        </div>

        <div className="field form-col-full">
          <span className="field-label">Accessibility Requirements</span>
          <div className="check-grid">
            {(
              [
                ['wheelchairAccessible', 'Wheelchair-accessible seat'],
                ['limitedMobility', 'Limited mobility'],
                ['requiresCaregiver', 'Needs caregiver / companion'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className={`check-chip${form.accessibility[key] ? ' check-chip-active' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={form.accessibility[key]}
                  onChange={(e) =>
                    setForm((p) => ({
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

        {form.accessibility.requiresCaregiver && (
          <div className="field form-col-full">
            <label htmlFor="gst-caregiver" className="field-label">Caregiver / Companion Name *</label>
            <input
              id="gst-caregiver"
              className={`input${errors.caregiverName ? ' input-error' : ''}`}
              placeholder="Name of accompanying caregiver"
              value={form.accessibility.caregiverName ?? ''}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  accessibility: { ...p.accessibility, caregiverName: e.target.value },
                }))
              }
            />
            {errors.caregiverName && <span className="field-error">{errors.caregiverName}</span>}
          </div>
        )}

        <div className="field form-col-full">
          <label htmlFor="gst-special" className="field-label">Special Requests / Notes</label>
          <textarea
            id="gst-special"
            className="textarea"
            placeholder="Any additional seating or accessibility instructions."
            value={form.accessibility.specialRequests ?? ''}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                accessibility: { ...p.accessibility, specialRequests: e.target.value },
              }))
            }
          />
        </div>
      </form>
    </Modal>
  );
};
