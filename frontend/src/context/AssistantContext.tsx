import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { isRemoteApiMode } from '../config/env';
import { apiRequest } from '../services/apiClient';
import type { ChatMessage, ComputedRsvpStats, SeatingPlan, UserRole, WeddingEvent } from '../types/domain';
import type { PublishedSeatLookup } from '../services/seatingService';
import { formatSeatingStatus } from '../utils/countdown';

interface AssistantContextValue {
  isOpen: boolean;
  messages: ChatMessage[];
  open: () => void;
  close: () => void;
  toggle: () => void;
  sendMessage: (
    question: string,
    event: WeddingEvent | null,
    role: UserRole,
    liveStats?: ComputedRsvpStats,
    seatingInfo?: {
      latestPlan?: SeatingPlan | null;
      guestPublishedSeat?: PublishedSeatLookup | null;
    },
  ) => void;
  clearMessages: () => void;
}

const AssistantContext = createContext<AssistantContextValue | undefined>(undefined);

function nowLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Clearly labelled Phase 1 development mock responder.
 * Reads ONLY from the currently selected event record and strictly respects role boundaries.
 * Never fabricates timings, venue info, or seating assignments.
 */
function buildMockResponse(
  question: string,
  event: WeddingEvent | null,
  role: UserRole,
  liveStats?: ComputedRsvpStats,
  seatingInfo?: {
    latestPlan?: SeatingPlan | null;
    guestPublishedSeat?: PublishedSeatLookup | null;
  },
): {
  text: string;
  sourceNote: string;
} {
  const q = question.toLowerCase();

  if (!event) {
    return {
      text: 'There is no event selected right now, so I cannot look up timings, venue details, or seating status. Please select or create an event first.',
      sourceNote: 'Dev Mock Mode • No active event data',
    };
  }

  const couple = `${event.couplePrimary} & ${event.coupleSecondary}`;

  if (q.includes('time') || q.includes('start') || q.includes('arrive') || q.includes('schedule')) {
    const lines = event.schedule
      .map((item) => `• ${item.timeRange} — ${item.title} (${item.location})`)
      .join('\n');
    return {
      text: `Schedule for ${couple} — ${event.title} on ${event.displayDate} (${event.timeRange}):\n${lines}`,
      sourceNote: 'Dev Mock Mode • Read from selected event schedule',
    };
  }

  if (q.includes('where') || q.includes('venue') || q.includes('address') || q.includes('location')) {
    return {
      text: `${event.venueName}\n${event.venueAddress}\nEvent hours: ${event.timeRange} on ${event.displayDate}.`,
      sourceNote: 'Dev Mock Mode • Read from selected event record',
    };
  }

  if (role === 'guest') {
    if (q.includes('table') || q.includes('seat') || q.includes('assign')) {
      const pub = seatingInfo?.guestPublishedSeat;
      if (pub && pub.status === 'assigned') {
        const zoneTxt = pub.zones.length > 0 ? ` (${pub.zones.map((z) => z.replace(/_/g, ' ')).join(', ')})` : '';
        return {
          text: `Your seat for ${pub.eventName} is ${pub.tableLabel}${zoneTxt}. Published on ${pub.publishedAt}. For seating changes, please contact the organizer.`,
          sourceNote: 'Dev Mock Mode • Published OR-Tools seating plan',
        };
      }
      return {
        text: `Your table assignment for ${couple} (${event.title}) has not been published yet. It will appear on your Home dashboard once the organizer approves and publishes the seating plan.`,
        sourceNote: 'Dev Mock Mode • No published assignment yet',
      };
    }

    if (q.includes('rsvp') || q.includes('confirm') || q.includes('attendance')) {
      if (!event.guestView) {
        return {
          text: `Open the Guest tab to view or submit your household RSVP for ${event.title}. Deadline: ${event.rsvpDeadline}.`,
          sourceNote: 'Dev Mock Mode • Live household RSVP is on the Guest tab',
        };
      }
      return {
        text: `Your RSVP status for ${event.title} is "${event.guestView.rsvpStatus.toUpperCase()}". Attending count: ${event.guestView.attendingCount} of ${event.guestView.maxAllowedGuests} allowed. Deadline: ${event.rsvpDeadline}.`,
        sourceNote: 'Dev Mock Mode • Scoped to your household only',
      };
    }

    if (q.includes('contact') || q.includes('organizer') || q.includes('host')) {
      return {
        text: `You can reach ${event.organizerContact.name} (${event.organizerContact.role}) at ${event.organizerContact.email} or ${event.organizerContact.phone}.`,
        sourceNote: 'Dev Mock Mode • Event organizer contact',
      };
    }

    // Privacy guard for guest asking about other guests / organizer-only stats
    if (q.includes('how many') || q.includes('pending') || q.includes('conflict') || q.includes('who else')) {
      return {
        text: 'I can only share details for your own household and public event information. Overall guest counts, family lists, and seating conflicts are visible only to the event organizer.',
        sourceNote: 'Dev Mock Mode • Guest privacy boundary enforced',
      };
    }

    return {
      text: `I am in Phase 1 Development Mock Mode (Amazon Bedrock is not connected yet). I can look up the schedule, venue, your RSVP status, your published table assignment, or organizer contact info for ${couple}.`,
      sourceNote: 'Dev Mock Mode • Bedrock integration scheduled for Phase 7',
    };
  }

  // Organizer-scoped answers (always read live computed Phase 3 guest records!)
  if (q.includes('confirm') || q.includes('how many') || q.includes('pending') || q.includes('rsvp')) {
    const invited = liveStats ? liveStats.totalInvited : 0;
    const confirmed = liveStats ? liveStats.confirmed : 0;
    const pending = liveStats ? liveStats.pending : 0;
    const declined = liveStats ? liveStats.declined : 0;
    const pendingHh = liveStats ? liveStats.pendingHouseholds : 0;
    return {
      text: `Live guest records for ${couple} (${event.title}):\n• Total invited individuals: ${invited}\n• Confirmed: ${confirmed}\n• Pending RSVPs: ${pending} (${pendingHh} households pending)\n• Declined: ${declined}`,
      sourceNote: 'Dev Mock Mode • Computed from live guest records',
    };
  }

  if (q.includes('access') || q.includes('wheelchair') || q.includes('warm')) {
    const wheelchair = liveStats ? liveStats.wheelchairCount : 0;
    const mobility = liveStats ? liveStats.limitedMobilityCount : 0;
    const warmReq = liveStats ? liveStats.warmPreferredCount : 0;
    return {
      text: `Accessibility & preference summary for ${event.title}:\n• Wheelchair-accessible seats requested: ${wheelchair}\n• Limited mobility requests: ${mobility}\n• Warm / sheltered seating preferences: ${warmReq}`,
      sourceNote: 'Dev Mock Mode • Computed from individual guest records',
    };
  }

  if (q.includes('unassign') || q.includes('conflict') || q.includes('seating') || q.includes('table')) {
    const plan = seatingInfo?.latestPlan;
    if (plan) {
      return {
        text: `Latest OR-Tools seating plan (v${plan.version}, ${plan.status}, ${plan.solverStatus} in ${plan.solveTimeMs}ms):\n• Seated: ${plan.summary.assignedCount}/${plan.summary.confirmedCount}\n• Unassigned: ${plan.summary.unassignedCount}\n• Family cohesion: ${plan.summary.familyCohesionPct}%\n• Conflicts/warnings: ${plan.conflicts.length}`,
        sourceNote: 'Dev Mock Mode • Real OR-Tools optimizer result',
      };
    }
    const status = event.stats ? formatSeatingStatus(event.stats.seatingStatus).label : 'Not generated';
    return {
      text: `Seating plan status: ${status}. No OR-Tools seating plan has been generated for ${event.title} yet. Open Events → Seating to run the optimizer.`,
      sourceNote: 'Dev Mock Mode • Optimizer is source of truth',
    };
  }

  return {
    text: `I am running in Development Mock Mode (Amazon Bedrock is not connected yet). For ${couple}, ask me about confirmed/pending counts, accessible seats, warm tables, schedule, venue, or seating plan status.`,
    sourceNote: 'Dev Mock Mode • Bedrock integration scheduled for Phase 7',
  };
}

export const AssistantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((p) => !p), []);
  const clearMessages = useCallback(() => setMessages([]), []);

  const sendMessage = useCallback(
    (
      question: string,
      event: WeddingEvent | null,
      role: UserRole,
      liveStats?: ComputedRsvpStats,
      seatingInfo?: {
        latestPlan?: SeatingPlan | null;
        guestPublishedSeat?: PublishedSeatLookup | null;
      },
    ) => {
      const clean = question.trim();
      if (!clean) return;
      const timestamp = nowLabel();
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        sender: 'user',
        text: clean,
        timestamp,
      };
      if (isRemoteApiMode) {
        setMessages((prev) => [...prev, userMsg]);
        void (async () => {
          try {
            const reply = await apiRequest<{ text: string; sourceNote: string }>('/assistant/query', {
              method: 'POST',
              body: JSON.stringify({ eventId: event?.id ?? '', question: clean }),
            });
            setMessages((prev) => [
              ...prev,
              {
                id: `msg-a-${Date.now() + 1}`,
                sender: 'assistant',
                text: reply.text,
                timestamp: nowLabel(),
                sourceNote: reply.sourceNote,
              },
            ]);
          } catch (err) {
            setMessages((prev) => [
              ...prev,
              {
                id: `msg-a-${Date.now() + 1}`,
                sender: 'assistant',
                text: err instanceof Error ? err.message : 'Unable to reach the assistant API right now.',
                timestamp: nowLabel(),
                sourceNote: 'Database-Grounded Assistant • Error',
              },
            ]);
          }
        })();
        return;
      }

      const reply = buildMockResponse(clean, event, role, liveStats, seatingInfo);
      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        sender: 'assistant',
        text: reply.text,
        timestamp,
        sourceNote: reply.sourceNote,
      };
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
    },
    [],
  );

  const value = useMemo<AssistantContextValue>(
    () => ({ isOpen, messages, open, close, toggle, sendMessage, clearMessages }),
    [isOpen, messages, open, close, toggle, sendMessage, clearMessages],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
};

export function useAssistant(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) {
    throw new Error('useAssistant must be used inside AssistantProvider');
  }
  return ctx;
}
