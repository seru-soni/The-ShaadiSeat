import React, { useMemo } from 'react';
import { MapPin, Pencil, Trash2 } from 'lucide-react';
import type { ScheduleItem } from '../../types/domain';
import { formatDisplayDate } from '../../utils/countdown';

interface ScheduleTimelineProps {
  items: ScheduleItem[];
  editable?: boolean;
  emptyMessage?: string;
  limit?: number;
  onEdit?: (item: ScheduleItem) => void;
  onDelete?: (item: ScheduleItem) => void;
}

export const ScheduleTimeline: React.FC<ScheduleTimelineProps> = ({
  items,
  editable = false,
  emptyMessage = 'No schedule items added yet.',
  limit,
  onEdit,
  onDelete,
}) => {
  const grouped = useMemo(() => {
    const visible = limit ? items.slice(0, limit) : items;
    const groups = new Map<string, ScheduleItem[]>();
    for (const item of visible) {
      const key = item.dateISO || 'TBD';
      const arr = groups.get(key) ?? [];
      arr.push(item);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [items, limit]);

  if (items.length === 0) {
    return (
      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)', paddingBlock: '0.5rem' }}>
        {emptyMessage}
      </p>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {grouped.map(([dateKey, entries]) => (
        <div className="timeline-group" key={dateKey}>
          {grouped.length > 1 || editable ? (
            <div className="timeline-date-heading">
              {dateKey === 'TBD' ? 'Date TBD' : formatDisplayDate(dateKey)}
            </div>
          ) : null}
          {entries.map((slot) => (
            <div className="timeline-item-enhanced" key={slot.id}>
              <span className="timeline-time">{slot.timeRange}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>
                  {slot.title}
                </div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    fontSize: '0.76rem',
                    color: 'var(--text-muted)',
                    marginTop: 1,
                  }}
                >
                  <MapPin size={12} color="var(--accent-gold)" aria-hidden="true" />
                  <span>{slot.location}</span>
                </div>
                {slot.description && (
                  <p style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {slot.description}
                  </p>
                )}
              </div>
              {editable && (
                <div style={{ display: 'inline-flex', gap: '0.2rem', flexShrink: 0 }}>
                  {onEdit && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onEdit(slot)}
                      aria-label={`Edit ${slot.title}`}
                      title="Edit activity"
                      style={{ padding: '0.32rem' }}
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-danger-ghost btn-sm"
                      onClick={() => onDelete(slot)}
                      aria-label={`Delete ${slot.title}`}
                      title="Delete activity"
                      style={{ padding: '0.32rem' }}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
