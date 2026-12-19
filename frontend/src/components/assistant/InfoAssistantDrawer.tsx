import React, { useEffect, useRef, useState } from 'react';
import { Info, Send, Sparkles, Trash2, X } from 'lucide-react';
import { isRemoteApiMode } from '../../config/env';
import { useAssistant } from '../../context/AssistantContext';
import { useAuth } from '../../context/AuthContext';
import { useEvents } from '../../context/EventContext';
import { useGuests } from '../../context/GuestContext';
import { useSeating } from '../../context/SeatingContext';

const GUEST_PROMPTS = [
  'What time does the wedding start?',
  'Where is the venue?',
  'Which table am I assigned to?',
  'Have I confirmed my RSVP?',
  'How can I contact the organizer?',
];

const ORGANIZER_PROMPTS = [
  'How many guests have confirmed?',
  'How many invitations are pending?',
  'How many accessible seats are required?',
  'How many warm tables are available?',
  'Are any guests unassigned?',
];

export const InfoAssistantDrawer: React.FC = () => {
  const { isOpen, close, messages, sendMessage, clearMessages } = useAssistant();
  const { user } = useAuth();
  const { selectedEvent } = useEvents();
  const { getEventStats, store } = useGuests();
  const { getLatestPlan, getGuestPublishedTable } = useSeating();
  const liveStats = selectedEvent && user?.role === 'organizer' ? getEventStats(selectedEvent.id) : undefined;
  const seatingInfo =
    selectedEvent && user
      ? user.role === 'organizer'
        ? { latestPlan: getLatestPlan(selectedEvent.id) }
        : {
            guestPublishedSeat: getGuestPublishedTable(
              selectedEvent.id,
              selectedEvent.title,
              user.email,
              store.guests,
            ),
          }
      : undefined;
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, close]);

  if (!isOpen || !user) return null;

  const prompts = user.role === 'organizer' ? ORGANIZER_PROMPTS : GUEST_PROMPTS;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendMessage(input, selectedEvent, user.role, liveStats, seatingInfo);
    setInput('');
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={close} aria-hidden="true" />
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Info AI assistant"
      >
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Sparkles size={17} color="var(--accent-gold)" aria-hidden="true" />
              <h2 className="font-display" style={{ fontSize: '1.5rem', fontWeight: 700, lineHeight: 1 }}>
                Info
              </h2>
              <span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>
                {user.role} mode
              </span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
              {selectedEvent
                ? `${selectedEvent.couplePrimary} & ${selectedEvent.coupleSecondary} • ${selectedEvent.title}`
                : 'No event selected'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.25rem' }}>
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={clearMessages}
                aria-label="Clear conversation"
                title="Clear conversation"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={close}
              aria-label="Close Info assistant"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {/* Honest Dev Mode Notice */}
          <div
            style={{
              display: 'flex',
              gap: '0.55rem',
              padding: '0.75rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--warning-bg)',
              border: '1px solid var(--warning-border)',
              color: 'var(--warning)',
              fontSize: '0.75rem',
              lineHeight: 1.45,
            }}
          >
            <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span>
              {isRemoteApiMode ? (
                <>
                  <strong>Database-Grounded Assistant:</strong> Answers come directly from live event
                  and seating records (no external LLM).
                </>
              ) : (
                <>
                  <strong>Development Mock Mode:</strong> Responses read directly from the selected
                  event record.
                </>
              )}
            </span>
          </div>

          {messages.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.5rem' }}>
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                {user.role === 'organizer'
                  ? 'Ask about guest counts, pending RSVPs, accessibility requirements, or seating plan status.'
                  : 'Ask about event timings, venue details, your RSVP status, your published table, or organizer contact info.'}
              </p>
              <div className="prompt-chips">
                {prompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="prompt-chip"
                    onClick={() => sendMessage(prompt, selectedEvent, user.role, liveStats, seatingInfo)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                  gap: '0.2rem',
                }}
              >
                <div
                  className={`chat-bubble ${
                    msg.sender === 'user' ? 'chat-bubble-user' : 'chat-bubble-assistant'
                  }`}
                  style={{ whiteSpace: 'pre-line' }}
                >
                  {msg.text}
                </div>
                <span style={{ fontSize: '0.68rem', color: 'var(--text-subtle)', paddingInline: '0.35rem' }}>
                  {msg.timestamp}
                  {msg.sourceNote ? ` • ${msg.sourceNote}` : ''}
                </span>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <form className="drawer-footer" onSubmit={handleSubmit}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <label htmlFor="info-assistant-input" className="sr-only">
              Ask Info a question
            </label>
            <input
              id="info-assistant-input"
              className="input"
              placeholder={
                user.role === 'organizer'
                  ? 'Ask about RSVPs, tables, or accessibility…'
                  : 'Ask about timings, venue, or your table…'
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" aria-label="Send message">
              <Send size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
      </aside>
    </>
  );
};
