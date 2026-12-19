import React, { useState } from 'react';
import type { SeatingAssignment, VenueLayout } from '../../types/domain';

interface FloorPlanCanvasProps {
  venue: VenueLayout;
  assignments: SeatingAssignment[];
  selectedTableId: string | null;
  highlightedTableIds: Set<string>;
  onSelectTable: (tableId: string) => void;
  onDropGuestOnTable?: (guestId: string, tableId: string) => void;
}

export const FloorPlanCanvas: React.FC<FloorPlanCanvasProps> = ({
  venue,
  assignments,
  selectedTableId,
  highlightedTableIds,
  onSelectTable,
  onDropGuestOnTable,
}) => {
  const [dragOverTableId, setDragOverTableId] = useState<string | null>(null);

  const countMap = new Map<string, number>();
  for (const a of assignments) {
    countMap.set(a.tableId, (countMap.get(a.tableId) ?? 0) + 1);
  }

  return (
    <div>
      <div className="floorplan-wrap" role="region" aria-label="Interactive venue floor plan">
        {venue.landmarks.map((lm) => (
          <div
            key={lm.id}
            className={`floor-landmark${lm.type === 'stage' ? ' floor-landmark-stage' : ''}`}
            style={{
              left: `${lm.x}%`,
              top: `${lm.y}%`,
              width: `${lm.width}%`,
              height: `${lm.height}%`,
            }}
          >
            {lm.label}
          </div>
        ))}

        {venue.tables
          .filter((t) => t.isActive)
          .map((t) => {
            const occ = countMap.get(t.id) ?? 0;
            const isSelected = selectedTableId === t.id;
            const isDrop = dragOverTableId === t.id;
            const isHighlighted = highlightedTableIds.has(t.id);
            const hasWarm = t.zones.includes('warm_sheltered');
            const hasAcc = t.accessibleSeats > 0 || t.zones.includes('wheelchair_accessible');
            const hasDraught = t.zones.includes('draught_prone');
            const hasVip = t.isVipReserved || t.zones.includes('vip');

            const cls = [
              'floor-table',
              t.shape === 'round' ? 'floor-table-round' : 'floor-table-rect',
              hasWarm ? 'floor-table-warm' : '',
              hasDraught ? 'floor-table-draught' : '',
              isSelected ? 'floor-table-selected' : '',
              isHighlighted ? 'floor-table-highlight' : '',
              isDrop ? 'floor-table-drop' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <button
                key={t.id}
                type="button"
                className={cls}
                style={{ left: `${t.x}%`, top: `${t.y}%` }}
                onClick={() => onSelectTable(t.id)}
                onDragOver={(e) => {
                  if (!onDropGuestOnTable) return;
                  e.preventDefault();
                  setDragOverTableId(t.id);
                }}
                onDragLeave={() => {
                  if (dragOverTableId === t.id) setDragOverTableId(null);
                }}
                onDrop={(e) => {
                  if (!onDropGuestOnTable) return;
                  e.preventDefault();
                  setDragOverTableId(null);
                  const guestId = e.dataTransfer.getData('text/plain');
                  if (guestId) onDropGuestOnTable(guestId, t.id);
                }}
                aria-label={`${t.label}, ${occ} of ${t.capacity} seats occupied`}
              >
                <span className="floor-table-label">{t.label}</span>
                <span className="floor-table-count">
                  {occ}/{t.capacity}
                </span>
                <span className="floor-table-dots" aria-hidden="true">
                  {hasAcc && <span className="zone-dot zone-dot-acc" title="Wheelchair accessible" />}
                  {hasWarm && <span className="zone-dot zone-dot-warm" title="Warm / sheltered" />}
                  {hasDraught && <span className="zone-dot zone-dot-draught" title="Draught-prone" />}
                  {hasVip && <span className="zone-dot zone-dot-vip" title="VIP reserved" />}
                </span>
              </button>
            );
          })}
      </div>

      <div className="floor-legend" aria-hidden="true">
        <span className="legend-item"><span className="zone-dot zone-dot-acc" /> Accessible</span>
        <span className="legend-item"><span className="zone-dot zone-dot-warm" /> Warm / sheltered</span>
        <span className="legend-item"><span className="zone-dot zone-dot-draught" /> Draught-prone</span>
        <span className="legend-item"><span className="zone-dot zone-dot-vip" /> VIP reserved</span>
      </div>
    </div>
  );
};
