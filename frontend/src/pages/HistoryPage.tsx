import React, { useEffect, useState } from 'react';
import { History as HistoryIcon } from 'lucide-react';
import { isRemoteApiMode } from '../config/env';
import { useAuth } from '../context/AuthContext';
import { useEvents } from '../context/EventContext';
import { DEMO_HISTORY } from '../data/sampleData';
import { apiRequest } from '../services/apiClient';
import type { HistoryRecord } from '../types/domain';
import { EmptyState } from '../components/ui/EmptyState';
import { ToastBanner } from '../components/ui/ToastBanner';

export const HistoryPage: React.FC = () => {
  const { user } = useAuth();
  const { isEmptyDemo, toggleEmptyDemo } = useEvents();
  const isOrganizer = user?.role === 'organizer';
  const [remoteRecords, setRemoteRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(isRemoteApiMode);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isRemoteApiMode || !user) return;
    let active = true;
    (async () => {
      try {
        setError(null);
        const data = await apiRequest<HistoryRecord[]>('/history', { method: 'GET' });
        if (active) setRemoteRecords(Array.isArray(data) ? data : []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load event history.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const records = isRemoteApiMode
    ? remoteRecords
    : isEmptyDemo
      ? []
      : DEMO_HISTORY.filter((r) => r.roleContext === user?.role);

  if (loading && isRemoteApiMode) {
    return (
      <div className="anim-page">
        <div className="card empty-state">
          <p className="subtle-meta">Loading history from backend…</p>
        </div>
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="anim-page page-stack">
        {error && <ToastBanner tone="error" message={error} onDismiss={() => setError(null)} />}
        <EmptyState
          icon={<HistoryIcon size={24} />}
          title={isOrganizer ? 'No managed event history yet' : 'No attended events yet'}
          description={
            isOrganizer
              ? 'Events, guest totals, and seating plan versions will appear here.'
              : 'Invited wedding events and published table assignments will appear here.'
          }
          action={
            !isRemoteApiMode && isEmptyDemo ? (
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
              ? 'Managed wedding events, guest counts, and seating plan summaries.'
              : 'Wedding celebrations and your published seating assignments.'}
          </p>
        </div>
      </header>

      {error && <ToastBanner tone="error" message={error} onDismiss={() => setError(null)} />}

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
        {isRemoteApiMode
          ? 'Live event history and audit summaries from backend database.'
          : 'Sample archive records (local demo mode).'}
      </p>
    </div>
  );
};
