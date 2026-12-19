import React from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';
import type { WeddingEvent } from '../../types/domain';

interface WeddingHeroProps {
  event: WeddingEvent;
}

/**
 * Serene centerpiece of the Home dashboard.
 * `key={event.id}` replays the subtle entrance animation when switching events.
 */
export const WeddingHero: React.FC<WeddingHeroProps> = ({ event }) => {
  return (
    <section className="wedding-hero" aria-label="Wedding Welcome">
      <div key={event.id}>
        <p className="wedding-hero-eyebrow">Welcome to the Wedding</p>

        <h1 className="wedding-hero-couple">
          <span>{event.couplePrimary}</span>
          <span className="wedding-hero-ampersand" aria-label="and">
            &amp;
          </span>
          <span>{event.coupleSecondary}</span>
        </h1>

        <div className="ornament-divider wedding-hero-ornament" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" />
          </svg>
        </div>

        <p className="wedding-hero-tagline">A good plan, a better experience.</p>

        <div className="wedding-hero-meta">
          <span className="wedding-hero-meta-item">
            <Calendar size={13} aria-hidden="true" />
            <span>{event.displayDate}</span>
          </span>
          <span className="wedding-hero-meta-item">
            <Clock size={13} aria-hidden="true" />
            <span>{event.timeRange}</span>
          </span>
          <span className="wedding-hero-meta-item">
            <MapPin size={13} aria-hidden="true" />
            <span>{event.venueName}</span>
          </span>
        </div>
      </div>
    </section>
  );
};
