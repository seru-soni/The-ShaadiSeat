import React from 'react';
import { History as HistoryIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEvents } from '../context/EventContext';
import { DEMO_HISTORY } from '../data/sampleData';
import { EmptyState } from '../components/ui/EmptyState';

export const HistoryPage: React.FC = () => {
  const { user } = useAuth();
  const { isEmptyDemo, toggleEmptyDemo } = useEvents();
  const isOrganizer = user?.role === 'organizer';
  const records = isEmptyDemo
    ? []
    : DEMO_HISTORY.filter((r) => r.roleContext === user?.role);

  if (records.length === 0) {
    return (
      <div className="anim-page">
        <EmptyState
          icon={<HistoryIcon size={24} />}
          title={isOrganizer ? 'No managed event history yet' : 'No attended events yet'}
          description={
            isOrganizer
              ? 'Past events, guest totals, and seating plan versions will appear here.'
              : 'Previously attended weddings and table assignments will appear here.'
          }
          action={
            isEmptyDemo ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={toggleEmptyDemo}>
                Load Sample Events
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="anim-page page-stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">History</h1>
          <p className="section-subtitle">
            {isOrganizer
              ? 'Previously managed wedding events and seating plan summaries.'
              : 'Past wedding celebrations and your seating assignments.'}
          </p>
        </div>
      </header>

      <section className="card">
        <div className="list-stack">
          {records.map((rec) => {
            const dotTone =
              rec.badgeTone === 'success' ? 'success' : rec.badgeTone === 'gold' ? 'gold' : '';
            return (
              <article key={rec.id} className="function-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <h2 className="card-title" style={{ fontSize: '1.28rem' }}>
                      {rec.coupleLabel}
                    </h2>
                    <span className={`status-dot ${dotTone ? `status-dot-${dotTone}` : ''}`}>
                      {rec.badge}
                    </span>
                  </div>
                  <p className="subtle-meta" style={{ marginTop: 2 }}>
                    {rec.eventTitle} · {rec.date} · {rec.venue}
                  </p>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {rec.summary}
                  </div>
                  <p className="subtle-meta" style={{ marginTop: 1 }}>{rec.detail}</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <p className="dev-footnote">
        Sample archive records · Full audit trail and reports arrive in Phase 8.
      </p>
    </div>
  );
};
