import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ScheduleFormInput, ScheduleItem } from '../../types/domain';
import { validateScheduleInput, type FieldErrors } from '../../services/validation';
import { Modal } from '../ui/Modal';

interface ScheduleItemModalProps {
  isOpen: boolean;
  defaultDateISO: string;
  initialItem?: ScheduleItem | null;
  isBusy?: boolean;
  onClose: () => void;
  onSubmit: (input: ScheduleFormInput, itemId?: string) => Promise<{ ok: boolean; error?: string }>;
}

function buildInitial(defaultDateISO: string, item?: ScheduleItem | null): ScheduleFormInput {
  if (item) {
    return {
      title: item.title,
      dateISO: item.dateISO,
      startTime: item.startTime,
      endTime: item.endTime,
      location: item.location,
      description: item.description ?? '',
    };
  }
  return {
    title: '',
    dateISO: defaultDateISO,
    startTime: '17:00',
    endTime: '18:00',
    location: '',
    description: '',
  };
}

export const ScheduleItemModal: React.FC<ScheduleItemModalProps> = ({
  isOpen,
  defaultDateISO,
  initialItem,
  isBusy = false,
  onClose,
  onSubmit,
}) => {
  if (!isOpen) return null;
  const formKey = `${defaultDateISO}-${initialItem?.id ?? 'new'}`;
  return (
    <ScheduleItemModalInner
      key={formKey}
      defaultDateISO={defaultDateISO}
      initialItem={initialItem}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
};

const ScheduleItemModalInner: React.FC<Omit<ScheduleItemModalProps, 'isOpen'>> = ({
  defaultDateISO,
  initialItem,
  isBusy = false,
  onClose,
  onSubmit,
}) => {
  const [form, setForm] = useState<ScheduleFormInput>(() =>
    buildInitial(defaultDateISO, initialItem),
  );
  const [errors, setErrors] = useState<FieldErrors<keyof ScheduleFormInput>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const update = <K extends keyof ScheduleFormInput>(key: K, value: ScheduleFormInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validationErrors = validateScheduleInput(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    const res = await onSubmit(form, initialItem?.id);
    if (!res.ok) {
      setSubmitError(res.error ?? 'Could not save activity.');
      return;
    }
    onClose();
  };

  return (
    <Modal
      isOpen
      title={initialItem ? 'Edit Schedule Activity' : 'Add Schedule Activity'}
      subtitle="Displayed dynamically on dashboards and readable by the Info assistant."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={isBusy}>
            Cancel
          </button>
          <button type="submit" form="schedule-form-modal" className="btn btn-primary btn-sm" disabled={isBusy}>
            {isBusy && <Loader2 size={14} aria-hidden="true" />}
            {initialItem ? 'Save Activity' : 'Add Activity'}
          </button>
        </>
      }
    >
      <form id="schedule-form-modal" onSubmit={handleSubmit} className="form-grid" noValidate>
        {submitError && (
          <div className="feedback-banner feedback-error form-col-full" role="alert">
            <span>{submitError}</span>
          </div>
        )}

        <div className="field form-col-full">
          <label htmlFor="sch-title" className="field-label">Activity Name *</label>
          <input
            id="sch-title"
            className={`input${errors.title ? ' input-error' : ''}`}
            placeholder="e.g. Guest Arrival & Welcome Tea"
            value={form.title}
            onChange={(e) => update('title', e.target.value)}
          />
          {errors.title && <span className="field-error">{errors.title}</span>}
        </div>

        <div className="field">
          <label htmlFor="sch-date" className="field-label">Date *</label>
          <input
            id="sch-date"
            type="date"
            className={`input${errors.dateISO ? ' input-error' : ''}`}
            value={form.dateISO}
            onChange={(e) => update('dateISO', e.target.value)}
          />
          {errors.dateISO && <span className="field-error">{errors.dateISO}</span>}
        </div>

        <div className="field">
          <label htmlFor="sch-location" className="field-label">Location *</label>
          <input
            id="sch-location"
            className={`input${errors.location ? ' input-error' : ''}`}
            placeholder="e.g. Central Mandap Pavilion"
            value={form.location}
            onChange={(e) => update('location', e.target.value)}
          />
          {errors.location && <span className="field-error">{errors.location}</span>}
        </div>

        <div className="field">
          <label htmlFor="sch-start" className="field-label">Start Time *</label>
          <input
            id="sch-start"
            type="time"
            className={`input${errors.startTime ? ' input-error' : ''}`}
            value={form.startTime}
            onChange={(e) => update('startTime', e.target.value)}
          />
          {errors.startTime && <span className="field-error">{errors.startTime}</span>}
        </div>

        <div className="field">
          <label htmlFor="sch-end" className="field-label">End Time *</label>
          <input
            id="sch-end"
            type="time"
            className={`input${errors.endTime ? ' input-error' : ''}`}
            value={form.endTime}
            onChange={(e) => update('endTime', e.target.value)}
          />
          {errors.endTime && <span className="field-error">{errors.endTime}</span>}
        </div>

        <div className="field form-col-full">
          <label htmlFor="sch-desc" className="field-label">Description (optional)</label>
          <textarea
            id="sch-desc"
            className="textarea"
            placeholder="Notes for guests such as accessibility drop-off or dress guidance."
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
};
