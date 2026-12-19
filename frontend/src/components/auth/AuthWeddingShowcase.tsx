import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import couplePhoto from '../../assets/auth-couple.jpg';

interface InvitationPreview {
  id: string;
  eyebrow: string;
  primary: string;
  secondary: string;
  functionLabel: string;
  meta: string;
  tone: 'ivory' | 'blush' | 'champagne' | 'pearl';
  tilt: string;
}

const INVITATION_CARDS: InvitationPreview[] = [
  {
    id: 'ananya-arjun',
    eyebrow: 'Together With Their Families',
    primary: 'Ananya',
    secondary: 'Arjun',
    functionLabel: 'Wedding Ceremony & Dinner',
    meta: '24 Jan 2027 · Jaipur Courtyard',
    tone: 'ivory',
    tilt: '-1.5deg',
  },
  {
    id: 'meera-kabir',
    eyebrow: 'Cordially Invite You',
    primary: 'Meera',
    secondary: 'Kabir',
    functionLabel: 'Sangeet Under the Stars',
    meta: '12 Feb 2027 · Udaipur Lake Pavilion',
    tone: 'blush',
    tilt: '1.5deg',
  },
  {
    id: 'diya-rohan',
    eyebrow: 'With Joy & Blessings',
    primary: 'Diya',
    secondary: 'Rohan',
    functionLabel: 'Morning Phere & Brunch',
    meta: '06 Mar 2027 · The Heritage Lawn',
    tone: 'champagne',
    tilt: '-1.4deg',
  },
  {
    id: 'rhea-vikram',
    eyebrow: 'Save the Evening',
    primary: 'Rhea',
    secondary: 'Vikram',
    functionLabel: 'Candlelight Reception',
    meta: '19 Apr 2027 · Royal Conservatory',
    tone: 'pearl',
    tilt: '1.4deg',
  },
];

interface PetalConfig {
  id: string;
  x: string;
  size: string;
  duration: string;
  delay: string;
  driftA: string;
  driftB: string;
  opacity: number;
  color: string;
  edge: string;
}

// Positioned along the outer left & right flanks so petals never obscure the couple's faces.
const PETALS: PetalConfig[] = [
  { id: 'p1', x: '5%', size: '12px', duration: '15s', delay: '-2s', driftA: '18px', driftB: '-10px', opacity: 0.56, color: '#ebc7c3', edge: '#d5a19c' },
  { id: 'p2', x: '11%', size: '15px', duration: '18s', delay: '-9s', driftA: '14px', driftB: '-16px', opacity: 0.46, color: '#f2dad5', edge: '#dab0ab' },
  { id: 'p3', x: '18%', size: '10px', duration: '13s', delay: '-5s', driftA: '-12px', driftB: '14px', opacity: 0.52, color: '#e4b7b2', edge: '#cc9690' },
  { id: 'p4', x: '23%', size: '13px', duration: '17s', delay: '-12s', driftA: '10px', driftB: '-14px', opacity: 0.42, color: '#efd4ca', edge: '#d7b0a1' },
  { id: 'p5', x: '75%', size: '11px', duration: '14s', delay: '-4s', driftA: '-14px', driftB: '12px', opacity: 0.44, color: '#f1d9d4', edge: '#d9aea9' },
  { id: 'p6', x: '81%', size: '16px', duration: '19s', delay: '-11s', driftA: '-18px', driftB: '10px', opacity: 0.5, color: '#e7beb9', edge: '#cf9b95' },
  { id: 'p7', x: '88%', size: '12px', duration: '13.5s', delay: '-7s', driftA: '12px', driftB: '-16px', opacity: 0.58, color: '#ecc8c0', edge: '#d6a49a' },
  { id: 'p8', x: '93%', size: '14px', duration: '16.5s', delay: '-14s', driftA: '-16px', driftB: '8px', opacity: 0.45, color: '#f3ddd7', edge: '#dbb2a8' },
  { id: 'p9', x: '14%', size: '9px', duration: '12s', delay: '-1s', driftA: '12px', driftB: '-8px', opacity: 0.48, color: '#e8c4be', edge: '#d19e97' },
];

const AUTO_ADVANCE_MS = 4500;

function getCircularOffset(index: number, active: number, length: number): number {
  let diff = index - active;
  if (diff > length / 2) diff -= length;
  if (diff < -length / 2) diff += length;
  return diff;
}

export const AuthWeddingShowcase: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % INVITATION_CARDS.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused]);

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + INVITATION_CARDS.length) % INVITATION_CARDS.length);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % INVITATION_CARDS.length);
  };

  return (
    <aside className="auth-showcase" aria-label="Wedding invitation preview">
      {/* Subtle floating brand mark */}
      <div className="auth-brand-overlay">
        <div className="brand-mark">
          <div className="brand-emblem" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="9.5" cy="12" r="5.5" />
              <circle cx="14.5" cy="12" r="5.5" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title">Shaadi Seating Solver</span>
            <span className="brand-sub">A good plan, a better experience.</span>
          </div>
        </div>
      </div>

      <div className="auth-scene-stage">
        {/* Seamless dreamy couple photograph */}
        <div className="auth-couple-backdrop" aria-hidden="true">
          <img
            src={couplePhoto}
            alt=""
            className="auth-couple-img"
            style={{ objectPosition: '50% 16%' }}
            loading="eager"
          />
          <div className="auth-couple-veil" />
        </div>

        {/* Gentle CSS rose petals along outer flanks */}
        <div className="auth-petals-layer" aria-hidden="true">
          {PETALS.map((petal) => (
            <span
              key={petal.id}
              className="auth-petal"
              style={
                {
                  '--petal-x': petal.x,
                  '--petal-size': petal.size,
                  '--petal-duration': petal.duration,
                  '--petal-delay': petal.delay,
                  '--petal-drift-a': petal.driftA,
                  '--petal-drift-b': petal.driftB,
                  '--petal-opacity': petal.opacity,
                  '--petal-color': petal.color,
                  '--petal-edge': petal.edge,
                } as React.CSSProperties
              }
            />
          ))}
        </div>

        {/* Seamless invitation carousel resting in the same ivory canvas */}
        <div
          className="auth-invite-zone"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={() => setPaused(false)}
        >
          <div className="auth-scene-caption">
            <p className="auth-scene-eyebrow">Curated Wedding Seating</p>
            <h1 className="auth-scene-headline">
              Every guest seated with <em>grace &amp; care.</em>
            </h1>
          </div>

          <div
            className="auth-carousel"
            role="region"
            aria-roledescription="carousel"
            aria-label="Sample wedding invitations"
          >
            <div className="auth-carousel-track">
              {INVITATION_CARDS.map((card, index) => {
                const offset = getCircularOffset(index, activeIndex, INVITATION_CARDS.length);
                const isActive = offset === 0;
                const isNeighbor = Math.abs(offset) === 1;
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`auth-invite-card auth-invite-${card.tone}${
                      isActive
                        ? ' auth-invite-card-active'
                        : isNeighbor
                          ? ' auth-invite-card-neighbor'
                          : ''
                    }`}
                    style={
                      {
                        '--card-offset': offset,
                        '--card-tilt': offset < 0 ? '-1.6deg' : offset > 0 ? '1.6deg' : '0deg',
                      } as React.CSSProperties
                    }
                    tabIndex={isActive || isNeighbor ? 0 : -1}
                    aria-hidden={Math.abs(offset) > 1 ? true : undefined}
                    aria-label={`${card.primary} and ${card.secondary} — ${card.functionLabel}`}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => setActiveIndex(index)}
                  >
                    <span className="auth-invite-eyebrow">{card.eyebrow}</span>
                    <span className="auth-invite-couple">
                      {card.primary}
                      <span className="auth-invite-amp">&amp;</span>
                      {card.secondary}
                    </span>
                    <span className="auth-invite-ornament" aria-hidden="true" />
                    <span className="auth-invite-function">{card.functionLabel}</span>
                    <span className="auth-invite-meta">{card.meta}</span>
                  </button>
                );
              })}
            </div>

            <div className="auth-carousel-controls">
              <button
                type="button"
                className="auth-carousel-arrow"
                aria-label="Previous invitation"
                onClick={goPrev}
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>

              <div className="auth-carousel-dots" role="tablist" aria-label="Choose invitation">
                {INVITATION_CARDS.map((card, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Show ${card.primary} & ${card.secondary} invitation`}
                      className={`auth-carousel-dot${isActive ? ' auth-carousel-dot-active' : ''}`}
                      onClick={() => setActiveIndex(index)}
                    />
                  );
                })}
              </div>

              <button
                type="button"
                className="auth-carousel-arrow"
                aria-label="Next invitation"
                onClick={goNext}
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
