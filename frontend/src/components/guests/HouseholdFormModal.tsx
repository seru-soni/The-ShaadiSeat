import React, { useState } from 'react';
import type { HouseholdFormInput } from '../../types/domain';
import { validateHouseholdInput, type FieldErrors } from '../../services/validation';
import { Modal } from '../ui/Modal';

interface HouseholdFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    input: HouseholdFormInput,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

export const HouseholdFormModal: React.FC<HouseholdFormModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  if (!isOpen) return null;
  return <HouseholdFormInner onClose={onClose} onSubmit={onSubmit} />;
};

const HouseholdFormInner: React.FC<Omit<HouseholdFormModalProps, 'isOpen'>> = ({
  onClose,
  onSubmit,
}) => {
  const [form, setForm] = useState<HouseholdFormInput>({
    name: '',
    maxAllowedGuests: 4,
    notes: '',
  });
  const [errors, setErrors] = useState<FieldErrors<keyof HouseholdFormInput>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    const valErr = validateHouseholdInput(form);
    if (Object.keys(valErr).length > 0) {
      setErrors(valErr);
      return;
    }
    setSubmitting(true);
    try {
      const res = await onSubmit(form);
      if (!res.ok) {
        setSubmitError(res.error ?? 'Could not create household.');
        return;
      }
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not create household.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      title="Create Household"
      subtitle="Group related family members or friends under one invitation."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form="hh-form-modal" className="btn btn-primary btn-sm" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create Household'}
          </button>
        </>
      }
    >
      <form id="hh-form-modal" onSubmit={handleSubmit} className="form-grid" noValidate>
        {submitError && (
          <div className="feedback-banner feedback-error form-col-full" role="alert">
            <span>{submitError}</span>
          </div>
        )}
        <div className="field form-col-full">
          <label htmlFor="hh-name" className="field-label">Household / Family Name *</label>
          <input
            id="hh-name"
            className={`input${errors.name ? ' input-error' : ''}`}
            placeholder="e.g. Verma Family"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
          />
          {errors.name && <span className="field-error">{errors.name}</span>}
        </div>
        <div className="field form-col-full">
          <label htmlFor="hh-max" className="field-label">Maximum Invited Guests *</label>
          <input
            id="hh-max"
            type="number"
            min={1}
            max={20}
            className={`input${errors.maxAllowedGuests ? ' input-error' : ''}`}
            value={form.maxAllowedGuests}
            onChange={(e) => setForm((p) => ({ ...p, maxAllowedGuests: Number(e.target.value) }))}
          />
          {errors.maxAllowedGuests && <span className="field-error">{errors.maxAllowedGuests}</span>}
        </div>
        <div className="field form-col-full">
          <label htmlFor="hh-notes" className="field-label">Household Notes</label>
          <textarea
            id="hh-notes"
            className="textarea"
            placeholder="Optional notes for organizers (never shown to other households)."
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />
        </div>
      </form>
    </Modal>
  );
};
