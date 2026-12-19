import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isRemoteApiMode } from '../../config/env';
import type { EventFormInput, EventType, WeddingEvent, WeddingGroup } from '../../types/domain';
import { validateEventInput, type FieldErrors } from '../../services/validation';
import { Modal } from '../ui/Modal';

const EVENT_TYPES: EventType[] = [
  'Wedding Ceremony',
  'Reception',
  'Engagement',
  'Sangeet & Dinner',
  'Dinner',
  'Mehendi',
  'Haldi',
];

interface EventFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit' | 'add-function';
  initialEvent?: WeddingEvent | null;
  targetWedding?: WeddingGroup | null;
  isBusy?: boolean;
  onClose: () => void;
  onSubmit: (input: EventFormInput) => Promise<{ ok: boolean; error?: string }>;
}

function defaultFormState(
  mode: EventFormModalProps['mode'],
  initialEvent?: WeddingEvent | null,
  targetWedding?: WeddingGroup | null,
): EventFormInput {
  if (mode === 'edit' && initialEvent) {
    return {
      weddingId: initialEvent.weddingId,
      title: initialEvent.title,
      functionType: initialEvent.functionType,
      couplePrimary: initialEvent.couplePrimary,
      coupleSecondary: initialEvent.coupleSecondary,
      dateISO: initialEvent.dateISO,
      startTime: initialEvent.startTime,
      endTime: initialEvent.endTime,
      venueName: initialEvent.venueName,
      venueAddress: initialEvent.venueAddress,
      expectedCapacity: initialEvent.expectedCapacity,
      rsvpDeadlineISO: initialEvent.rsvpDeadlineISO,
      description: initialEvent.description,
    };
  }
  if (mode === 'add-function' && targetWedding) {
    return {
      weddingId: targetWedding.id,
      title: '',
      functionType: 'Reception',
      couplePrimary: targetWedding.couplePrimary,
      coupleSecondary: targetWedding.coupleSecondary,
      dateISO: '',
      startTime: '18:00',
      endTime: '22:30',
      venueName: '',
      venueAddress: '',
      expectedCapacity: 150,
      rsvpDeadlineISO: '',
      description: '',
    };
  }
  return {
    title: '',
    functionType: 'Wedding Ceremony',
    couplePrimary: '',
    coupleSecondary: '',
    dateISO: '',
    startTime: '16:30',
    endTime: '22:30',
    venueName: '',
    venueAddress: '',
    expectedCapacity: 200,
    rsvpDeadlineISO: '',
    description: '',
  };
}

export const EventFormModal: React.FC<EventFormModalProps> = ({
  isOpen,
  mode,
  initialEvent,
  targetWedding,
  isBusy = false,
  onClose,
  onSubmit,
}) => {
  if (!isOpen) return null;
  const formKey = `${mode}-${initialEvent?.id ?? 'new'}-${targetWedding?.id ?? 'root'}`;
  return (
    <EventFormModalInner
      key={formKey}
      mode={mode}
      initialEvent={initialEvent}
      targetWedding={targetWedding}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
};

const EventFormModalInner: React.FC<Omit<EventFormModalProps, 'isOpen'>> = ({
  mode,
  initialEvent,
  targetWedding,
  isBusy = false,
  onClose,
  onSubmit,
}) => {
  const [form, setForm] = useState<EventFormInput>(() =>
    defaultFormState(mode, initialEvent, targetWedding),
  );
  const [errors, setErrors] = useState<FieldErrors<keyof EventFormInput>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const update = <K extends keyof EventFormInput>(key: K, value: EventFormInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validationErrors = validateEventInput(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    const res = await onSubmit(form);
    if (!res.ok) {
      setSubmitError(res.error ?? 'Could not save event.');
      return;
    }
    onClose();
  };

  const title =
    mode === 'edit'
      ? 'Edit Event Details'
      : mode === 'add-function'
        ? `Add Function — ${targetWedding?.name ?? 'Wedding'}`
        : 'Create Wedding Event';

  const subtitle =
    mode === 'edit'
      ? 'Updating couple names syncs across linked functions in the same wedding.'
      : mode === 'add-function'
        ? 'This function shares the couple and wedding group with its sibling events.'
        : isRemoteApiMode
          ? 'Saved to the configured backend database.'
          : 'Saved locally in browser demo storage.';

  return (
    <Modal
      isOpen
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={isBusy}>
            Cancel
          </button>
          <button type="submit" form="event-form-modal" className="btn btn-primary btn-sm" disabled={isBusy}>
            {isBusy && <Loader2 size={14} className="spin" aria-hidden="true" />}
            {mode === 'edit' ? 'Save Changes' : mode === 'add-function' ? 'Add Function' : 'Create Event'}
          </button>
        </>
      }
    >
      <form id="event-form-modal" onSubmit={handleSubmit} className="form-grid" noValidate>
        {submitError && (
          <div className="feedback-banner feedback-error form-col-full" role="alert">
            <span>{submitError}</span>
          </div>
        )}

        <div className="field form-col-full">
          <label htmlFor="evt-title" className="field-label">Event / Function Name *</label>
          <input
            id="evt-title"
            className={`input${errors.title ? ' input-error' : ''}`}
            placeholder="e.g. Wedding Ceremony & Dinner"
            value={form.title}
            onChange={(e) => update('title', e.target.value)}
          />
          {errors.title && <span className="field-error">{errors.title}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-couple-1" className="field-label">Partner 1 Name *</label>
          <input
            id="evt-couple-1"
            className={`input${errors.couplePrimary ? ' input-error' : ''}`}
            placeholder="e.g. Ananya"
            value={form.couplePrimary}
            onChange={(e) => update('couplePrimary', e.target.value)}
            disabled={mode === 'add-function'}
          />
          {errors.couplePrimary && <span className="field-error">{errors.couplePrimary}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-couple-2" className="field-label">Partner 2 Name *</label>
          <input
            id="evt-couple-2"
            className={`input${errors.coupleSecondary ? ' input-error' : ''}`}
            placeholder="e.g. Arjun"
            value={form.coupleSecondary}
            onChange={(e) => update('coupleSecondary', e.target.value)}
            disabled={mode === 'add-function'}
          />
          {errors.coupleSecondary && <span className="field-error">{errors.coupleSecondary}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-type" className="field-label">Event Type *</label>
          <select
            id="evt-type"
            className="select"
            value={form.functionType}
            onChange={(e) => update('functionType', e.target.value as EventType)}
          >
            {EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="evt-capacity" className="field-label">Expected Guest Capacity (max 400) *</label>
          <input
            id="evt-capacity"
            type="number"
            min={1}
            max={400}
            className={`input${errors.expectedCapacity ? ' input-error' : ''}`}
            value={form.expectedCapacity}
            onChange={(e) => update('expectedCapacity', Number(e.target.value))}
          />
          {errors.expectedCapacity && <span className="field-error">{errors.expectedCapacity}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-date" className="field-label">Event Date *</label>
          <input
            id="evt-date"
            type="date"
            className={`input${errors.dateISO ? ' input-error' : ''}`}
            value={form.dateISO}
            onChange={(e) => update('dateISO', e.target.value)}
          />
          {errors.dateISO && <span className="field-error">{errors.dateISO}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-rsvp-deadline" className="field-label">RSVP Deadline *</label>
          <input
            id="evt-rsvp-deadline"
            type="date"
            className={`input${errors.rsvpDeadlineISO ? ' input-error' : ''}`}
            value={form.rsvpDeadlineISO}
            onChange={(e) => update('rsvpDeadlineISO', e.target.value)}
          />
          {errors.rsvpDeadlineISO && <span className="field-error">{errors.rsvpDeadlineISO}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-start" className="field-label">Start Time *</label>
          <input
            id="evt-start"
            type="time"
            className={`input${errors.startTime ? ' input-error' : ''}`}
            value={form.startTime}
            onChange={(e) => update('startTime', e.target.value)}
          />
          {errors.startTime && <span className="field-error">{errors.startTime}</span>}
        </div>

        <div className="field">
          <label htmlFor="evt-end" className="field-label">End Time *</label>
          <input
            id="evt-end"
            type="time"
            className={`input${errors.endTime ? ' input-error' : ''}`}
            value={form.endTime}
            onChange={(e) => update('endTime', e.target.value)}
          />
          {errors.endTime && <span className="field-error">{errors.endTime}</span>}
        </div>

        <div className="field form-col-full">
          <label htmlFor="evt-venue" className="field-label">Venue Name *</label>
          <input
            id="evt-venue"
            className={`input${errors.venueName ? ' input-error' : ''}`}
            placeholder="e.g. The Heritage Courtyard, Jaipur"
            value={form.venueName}
            onChange={(e) => update('venueName', e.target.value)}
          />
          {errors.venueName && <span className="field-error">{errors.venueName}</span>}
        </div>

        <div className="field form-col-full">
          <label htmlFor="evt-address" className="field-label">Venue Address *</label>
          <input
            id="evt-address"
            className={`input${errors.venueAddress ? ' input-error' : ''}`}
            placeholder="Full street address, city, postal code"
            value={form.venueAddress}
            onChange={(e) => update('venueAddress', e.target.value)}
          />
          {errors.venueAddress && <span className="field-error">{errors.venueAddress}</span>}
        </div>

        <div className="field form-col-full">
          <label htmlFor="evt-desc" className="field-label">Event Description</label>
          <textarea
            id="evt-desc"
            className="textarea"
            placeholder="Helpful context for guests such as arrival notes, attire theme, or weather guidance."
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
};
