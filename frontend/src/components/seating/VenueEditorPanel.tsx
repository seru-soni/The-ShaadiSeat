import React, { useState } from 'react';
import { LayoutGrid, Plus, Trash2 } from 'lucide-react';
import type { TableShape, VenueLandmark, VenueLayout, VenueTable, WeddingEvent, ZoneTag } from '../../types/domain';
import { ToastBanner } from '../ui/ToastBanner';

const ZONE_OPTIONS: Array<{ key: ZoneTag; label: string }> = [
  { key: 'warm_sheltered', label: 'Warm / sheltered' },
  { key: 'wheelchair_accessible', label: 'Wheelchair accessible' },
  { key: 'draught_prone', label: 'Draught-prone' },
  { key: 'vip', label: 'VIP reserved' },
  { key: 'near_stage', label: 'Near stage' },
  { key: 'quiet_zone', label: 'Quiet zone' },
];

interface VenueEditorPanelProps {
  event: WeddingEvent;
  venue: VenueLayout | null;
  onSaveVenue: (venue: VenueLayout) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onCreateStarter: () => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

export const VenueEditorPanel: React.FC<VenueEditorPanelProps> = ({
  event,
  venue,
  onSaveVenue,
  onCreateStarter,
}) => {
  const [selectedTableId, setSelectedTableId] = useState<string | null>(venue?.tables[0]?.id ?? null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const commitVenue = async (next: VenueLayout, successMessage?: string): Promise<boolean> => {
    setIsSaving(true);
    try {
      const res = await onSaveVenue(next);
      if (!res.ok) {
        setFeedback({ tone: 'error', message: res.error ?? 'Could not save venue changes.' });
        return false;
      }
      if (successMessage) {
        setFeedback({ tone: 'success', message: successMessage });
      }
      return true;
    } catch (err) {
      setFeedback({ tone: 'error', message: err instanceof Error ? err.message : 'Could not save venue changes.' });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  if (!venue) {
    return (
      <div className="card empty-state">
        {feedback && (
          <div style={{ width: '100%', marginBottom: 'var(--space-3)' }}>
            <ToastBanner tone={feedback.tone} message={feedback.message} onDismiss={() => setFeedback(null)} />
          </div>
        )}
        <div className="empty-icon">
          <LayoutGrid size={22} aria-hidden="true" />
        </div>
        <h2 className="card-title" style={{ marginBottom: 4 }}>No venue layout yet</h2>
        <p className="subtle-meta" style={{ marginBottom: 'var(--space-4)' }}>
          Generate a starter layout sized for {event.expectedCapacity} guests, then customize table zones and capacities.
        </p>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={isSaving}
          onClick={async () => {
            if (isSaving) return;
            setIsSaving(true);
            try {
              const res = await onCreateStarter();
              if (res.ok) setFeedback({ tone: 'success', message: 'Starter layout created.' });
              else setFeedback({ tone: 'error', message: res.error ?? 'Failed to create starter layout.' });
            } catch (err) {
              setFeedback({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to create starter layout.' });
            } finally {
              setIsSaving(false);
            }
          }}
        >
          {isSaving ? 'Creating…' : 'Generate Starter Layout'}
        </button>
      </div>
    );
  }

  const selectedTable = venue.tables.find((t) => t.id === selectedTableId) ?? venue.tables[0] ?? null;
  const totalSeats = venue.tables.filter((t) => t.isActive).reduce((s, t) => s + t.capacity, 0);
  const totalAccSeats = venue.tables
    .filter((t) => t.isActive)
    .reduce((s, t) => s + (t.accessibleSeats || (t.zones.includes('wheelchair_accessible') ? t.capacity : 0)), 0);

  const updateTable = (tableId: string, patch: Partial<VenueTable>) => {
    const next: VenueLayout = {
      ...venue,
      tables: venue.tables.map((t) => (t.id === tableId ? { ...t, ...patch } : t)),
    };
    void commitVenue(next);
  };

  const toggleZone = (table: VenueTable, zone: ZoneTag) => {
    const has = table.zones.includes(zone);
    const nextZones = has ? table.zones.filter((z) => z !== zone) : [...table.zones, zone];
    const patch: Partial<VenueTable> = { zones: nextZones };
    if (zone === 'vip') patch.isVipReserved = !has;
    if (zone === 'wheelchair_accessible' && !has && table.accessibleSeats === 0) {
      patch.accessibleSeats = 2;
    }
    if (zone === 'wheelchair_accessible' && has) {
      patch.accessibleSeats = 0;
    }
    updateTable(table.id, patch);
  };

  const addTable = async () => {
    if (isSaving) return;
    const num = venue.tables.length + 1;
    const newTbl: VenueTable = {
      id: `tbl-${Date.now().toString(36)}`,
      eventId: event.id,
      label: `Table ${num}`,
      shape: 'round',
      capacity: 8,
      x: 20 + ((num * 17) % 60),
      y: 35 + ((num * 13) % 40),
      zones: [],
      accessibleSeats: 0,
      isVipReserved: false,
      isActive: true,
    };
    const ok = await commitVenue({ ...venue, tables: [...venue.tables, newTbl] }, `Added ${newTbl.label}.`);
    if (ok) setSelectedTableId(newTbl.id);
  };

  const deleteTable = async (tableId: string) => {
    if (isSaving) return;
    const ok = await commitVenue({ ...venue, tables: venue.tables.filter((t) => t.id !== tableId) }, 'Table removed.');
    if (ok && selectedTableId === tableId) setSelectedTableId(null);
  };

  const addLandmark = async (type: VenueLandmark['type']) => {
    if (isSaving) return;
    const labels: Record<VenueLandmark['type'], string> = {
      stage: 'Stage',
      entrance: 'Entrance',
      exit: 'Exit',
      buffet: 'Buffet',
      ramp: 'Accessible Ramp',
    };
    const lm: VenueLandmark = {
      id: `lm-${Date.now().toString(36)}`,
      type,
      label: labels[type],
      x: type === 'stage' ? 35 : type === 'exit' ? 84 : 40,
      y: type === 'stage' ? 4 : type === 'exit' ? 80 : 88,
      width: type === 'stage' ? 30 : 14,
      height: 9,
    };
    await commitVenue({ ...venue, landmarks: [...venue.landmarks, lm] }, `Added ${lm.label}.`);
  };

  return (
    <div className="panel-stack">
      {feedback && <ToastBanner tone={feedback.tone} message={feedback.message} onDismiss={() => setFeedback(null)} />}

      <section className="metric-strip metric-strip-3">
        <div className="metric-cell">
          <span className="metric-cell-label">Active Tables</span>
          <span className="metric-cell-value">{venue.tables.filter((t) => t.isActive).length}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-cell-label">Total Seats</span>
          <span className="metric-cell-value">{totalSeats}</span>
          <span className="metric-cell-note">Expected capacity {event.expectedCapacity}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-cell-label">Accessible Seats</span>
          <span className="metric-cell-value">{totalAccSeats}</span>
          <span className="metric-cell-note">{venue.tables.filter((t) => t.zones.includes('warm_sheltered')).length} warm tables</span>
        </div>
      </section>

      <div className="grid-asymmetric">
        {/* Table List */}
        <div className="card">
          <div className="section-header">
            <h2 className="card-title">Tables</h2>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void addTable()} disabled={isSaving}>
              <Plus size={13} aria-hidden="true" />
              {isSaving ? 'Saving…' : 'Add Table'}
            </button>
          </div>
          <div className="list-stack">
            {venue.tables.map((t) => (
              <div
                key={t.id}
                className="function-row"
                style={{
                  paddingBlock: '0.55rem',
                  cursor: 'pointer',
                  background: selectedTable?.id === t.id ? 'var(--bg-surface-muted)' : 'transparent',
                  paddingInline: selectedTable?.id === t.id ? '0.55rem' : 0,
                  borderRadius: 'var(--radius-xs)',
                }}
                onClick={() => setSelectedTableId(t.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                    {t.label}{' '}
                    {!t.isActive && <span className="subtle-meta">(inactive)</span>}
                  </div>
                  <div className="subtle-meta">
                    {t.shape} · {t.capacity} seats
                    {t.zones.length > 0 ? ` · ${t.zones.map((z) => z.replace('_', ' ')).join(', ')}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-danger-ghost btn-sm"
                  style={{ padding: '0.28rem' }}
                  aria-label={`Delete ${t.label}`}
                  disabled={isSaving}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteTable(t.id);
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
              <span className="field-label">Landmarks ({venue.landmarks.length})</span>
              <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                {(['stage', 'entrance', 'exit', 'ramp'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={isSaving}
                    onClick={() => void addLandmark(type)}
                  >
                    + {type}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Selected Table Inspector */}
        {selectedTable ? (
          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
              Edit {selectedTable.label}
            </h2>
            <div className="form-grid">
              <div className="field form-col-full">
                <label htmlFor="tbl-label" className="field-label">Table Label</label>
                <input
                  id="tbl-label"
                  className="input"
                  value={selectedTable.label}
                  onChange={(e) => updateTable(selectedTable.id, { label: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="tbl-shape" className="field-label">Shape</label>
                <select
                  id="tbl-shape"
                  className="select"
                  value={selectedTable.shape}
                  onChange={(e) => updateTable(selectedTable.id, { shape: e.target.value as TableShape })}
                >
                  <option value="round">Round</option>
                  <option value="rectangular">Rectangular</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="tbl-cap" className="field-label">Capacity</label>
                <input
                  id="tbl-cap"
                  type="number"
                  min={1}
                  max={20}
                  className="input"
                  value={selectedTable.capacity}
                  onChange={(e) =>
                    updateTable(selectedTable.id, { capacity: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="tbl-acc" className="field-label">Accessible Seats</label>
                <input
                  id="tbl-acc"
                  type="number"
                  min={0}
                  max={selectedTable.capacity}
                  className="input"
                  value={selectedTable.accessibleSeats}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(selectedTable.capacity, Number(e.target.value) || 0));
                    const zones =
                      val > 0 && !selectedTable.zones.includes('wheelchair_accessible')
                        ? [...selectedTable.zones, 'wheelchair_accessible' as ZoneTag]
                        : selectedTable.zones;
                    updateTable(selectedTable.id, { accessibleSeats: val, zones });
                  }}
                />
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <label className={`check-chip${selectedTable.isActive ? ' check-chip-active' : ''}`}>
                  <input
                    type="checkbox"
                    checked={selectedTable.isActive}
                    onChange={(e) => updateTable(selectedTable.id, { isActive: e.target.checked })}
                  />
                  <span>Active for optimizer</span>
                </label>
              </div>
              <div className="field">
                <label htmlFor="tbl-x" className="field-label">Position X ({selectedTable.x}%)</label>
                <input
                  id="tbl-x"
                  type="range"
                  min={10}
                  max={90}
                  value={selectedTable.x}
                  onChange={(e) => updateTable(selectedTable.id, { x: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="tbl-y" className="field-label">Position Y ({selectedTable.y}%)</label>
                <input
                  id="tbl-y"
                  type="range"
                  min={18}
                  max={82}
                  value={selectedTable.y}
                  onChange={(e) => updateTable(selectedTable.id, { y: Number(e.target.value) })}
                />
              </div>
              <div className="field form-col-full">
                <span className="field-label">Seating Zones</span>
                <div className="check-grid">
                  {ZONE_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className={`check-chip${selectedTable.zones.includes(opt.key) ? ' check-chip-active' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedTable.zones.includes(opt.key)}
                        onChange={() => toggleZone(selectedTable, opt.key)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="card">
            <p className="subtle-meta">Select a table to edit its capacity, position, and zones.</p>
          </div>
        )}
      </div>
    </div>
  );
};
