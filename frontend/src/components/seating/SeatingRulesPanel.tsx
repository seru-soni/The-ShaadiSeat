import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { EventGuest, SeatingRule, SeatingRuleType } from '../../types/domain';

interface SeatingRulesPanelProps {
  guests: EventGuest[];
  rules: SeatingRule[];
  onAddRule: (
    rule: Omit<SeatingRule, 'id' | 'createdAt' | 'eventId' | 'organizerId'>,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onDeleteRule: (ruleId: string) => Promise<{ ok: boolean; error?: string }> | void;
}

const RULE_LABELS: Record<SeatingRuleType, string> = {
  must_separate: 'Must sit separately (hard)',
  must_sit_together: 'Must sit together (hard)',
  prefer_together: 'Prefer sitting together (soft)',
  avoid_draught: 'Avoid draught-prone tables (hard)',
  require_warm: 'Require warm/sheltered table (hard)',
};

export const SeatingRulesPanel: React.FC<SeatingRulesPanelProps> = ({
  guests,
  rules,
  onAddRule,
  onDeleteRule,
}) => {
  const confirmed = guests.filter((g) => g.rsvpStatus === 'confirmed');
  const [type, setType] = useState<SeatingRuleType>('must_separate');
  const [guestA, setGuestA] = useState(confirmed[0]?.id ?? '');
  const [guestB, setGuestB] = useState(confirmed[1]?.id ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isPair = type === 'must_separate' || type === 'must_sit_together' || type === 'prefer_together';
  const nameMap = new Map(guests.map((g) => [g.id, g.fullName]));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    const idA = guestA || confirmed[0]?.id || '';
    const idB = guestB || confirmed[1]?.id || '';
    if (!idA) {
      setError('Need at least one confirmed guest.');
      return;
    }
    if (isPair && (!idB || idA === idB)) {
      setError('Choose two different confirmed guests.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await onAddRule({
        type,
        guestIds: isPair ? [idA, idB] : [idA],
        isHard: type !== 'prefer_together',
        reason: reason.trim() || undefined,
      });
      if (!res.ok) setError(res.error ?? 'Could not add rule.');
      else setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add rule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (ruleId: string) => {
    if (deletingId) return;
    setError(null);
    setDeletingId(ruleId);
    try {
      const res = await onDeleteRule(ruleId);
      if (res && !res.ok) {
        setError(res.error ?? 'Could not delete rule.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete rule.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <details className="card card-compact collapsible-group" style={{ border: '1px solid var(--border-subtle)' }}>
      <summary className="collapsible-summary" style={{ padding: '0.2rem 0' }}>
        <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
          Seating Rules ({rules.length})
        </span>
        <span className="subtle-meta">Manage separations, pairings &amp; zone rules</span>
      </summary>

      <div className="collapsible-body" style={{ paddingTop: 'var(--space-3)', paddingBottom: 0 }}>
        <form onSubmit={handleAdd} className="form-grid" style={{ marginBottom: 'var(--space-3)' }}>
          {error && <div className="feedback-banner feedback-error form-col-full">{error}</div>}
          <div className="field">
            <label htmlFor="rule-type" className="field-label">Rule Type</label>
            <select
              id="rule-type"
              className="select"
              value={type}
              onChange={(e) => setType(e.target.value as SeatingRuleType)}
            >
              {Object.entries(RULE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rule-ga" className="field-label">{isPair ? 'Guest A' : 'Guest'}</label>
            <select
              id="rule-ga"
              className="select"
              value={guestA}
              onChange={(e) => setGuestA(e.target.value)}
            >
              {confirmed.map((g) => (
                <option key={g.id} value={g.id}>{g.fullName}</option>
              ))}
            </select>
          </div>
          {isPair && (
            <div className="field">
              <label htmlFor="rule-gb" className="field-label">Guest B</label>
              <select
                id="rule-gb"
                className="select"
                value={guestB}
                onChange={(e) => setGuestB(e.target.value)}
              >
                {confirmed.map((g) => (
                  <option key={g.id} value={g.id}>{g.fullName}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="rule-reason" className="field-label">Reason (optional)</label>
            <input
              id="rule-reason"
              className="input"
              placeholder="Brief note for diagnostics"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="form-col-full" style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-secondary btn-sm" disabled={confirmed.length === 0 || submitting}>
              <Plus size={12} aria-hidden="true" />
              {submitting ? 'Adding…' : 'Add Rule'}
            </button>
          </div>
        </form>

        {rules.length > 0 && (
          <div className="list-stack" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.4rem' }}>
            {rules.map((r) => (
              <div key={r.id} className="function-row" style={{ paddingBlock: '0.45rem' }}>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                    {RULE_LABELS[r.type]}: {r.guestIds.map((id) => nameMap.get(id) ?? id).join(' ↔ ')}
                  </div>
                  {r.reason && <div className="subtle-meta" style={{ fontSize: '0.7rem' }}>{r.reason}</div>}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-danger-ghost btn-sm"
                  style={{ padding: '0.28rem' }}
                  aria-label="Delete rule"
                  disabled={deletingId === r.id}
                  onClick={() => void handleDelete(r.id)}
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );
};
