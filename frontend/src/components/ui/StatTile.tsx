import React from 'react';

interface StatTileProps {
  label: string;
  value: string | number;
  note?: string;
  icon: React.ReactNode;
  delayClass?: string;
}

export const StatTile: React.FC<StatTileProps> = ({ label, value, note, icon, delayClass = '' }) => {
  return (
    <div className={`stat-tile anim-card ${delayClass}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="stat-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
};
