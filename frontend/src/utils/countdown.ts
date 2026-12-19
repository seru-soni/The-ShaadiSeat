export interface CountdownResult {
  label: string;
  sublabel: string;
  isPast: boolean;
}

export function getEventCountdown(dateISO: string): CountdownResult {
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) {
    return { label: '—', sublabel: 'Date TBD', isPast: false };
  }
  const target = new Date(y, m - 1, d);
  const diffDays = Math.round((target.getTime() - startToday.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays > 1) {
    return { label: `${diffDays} days`, sublabel: 'until the celebration', isPast: false };
  }
  if (diffDays === 1) {
    return { label: 'Tomorrow', sublabel: 'final preparations', isPast: false };
  }
  if (diffDays === 0) {
    return { label: 'Today', sublabel: 'celebration underway', isPast: false };
  }
  return {
    label: `${Math.abs(diffDays)} days ago`,
    sublabel: 'completed event',
    isPast: true,
  };
}

export function formatDisplayDate(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return dateISO || 'Date TBD';
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatTimeRange(startTime: string, endTime: string): string {
  if (!startTime) return 'Time TBD';
  if (!endTime) return formatTime12h(startTime);
  return `${formatTime12h(startTime)} – ${formatTime12h(endTime)}`;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function formatSeatingStatus(status: 'not_generated' | 'draft' | 'review_required' | 'published'): {
  label: string;
  tone: 'neutral' | 'warning' | 'gold' | 'success';
} {
  switch (status) {
    case 'published':
      return { label: 'Published', tone: 'success' };
    case 'review_required':
      return { label: 'Review Required', tone: 'warning' };
    case 'draft':
      return { label: 'Draft in Progress', tone: 'gold' };
    default:
      return { label: 'Not Generated', tone: 'neutral' };
  }
}
