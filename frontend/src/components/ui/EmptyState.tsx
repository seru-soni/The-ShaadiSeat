import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, description, action }) => {
  return (
    <div className="card empty-state anim-card">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <h2 className="card-title" style={{ fontSize: '1.45rem', marginBottom: '0.4rem' }}>
        {title}
      </h2>
      <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', marginBottom: action ? '1.35rem' : 0 }}>
        {description}
      </p>
      {action}
    </div>
  );
};
