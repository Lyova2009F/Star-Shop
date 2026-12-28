import { useState } from 'react';

interface AnimatedStarProps {
  size?: 'sm' | 'md';
  onClick?: () => void;
}

const ORBIT_DOTS_INNER = [0, 72, 144, 216, 288];

export function AnimatedStar({ size = 'sm', onClick }: AnimatedStarProps) {
  const [pulse, setPulse] = useState(false);

  const handleTap = () => {
    setPulse(true);
    window.setTimeout(() => setPulse(false), 420);
    onClick?.();
  };

  const containerClass = size === 'sm' ? 'w-16 h-16 sm:w-20 sm:h-20' : 'w-32 h-32 sm:w-40 sm:h-40';
  const starClass = size === 'sm' ? 'w-11 h-11 sm:w-14 sm:h-14' : 'w-22 h-22 sm:w-28 sm:h-28';

  return (
    <button
      type="button"
      onClick={handleTap}
      aria-label="Star Shop"
      className={`group relative ${containerClass} flex items-center justify-center cursor-pointer focus-visible:outline-none select-none shrink-0`}
    >
      {/* Subtle warm halo */}
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full blur-xl animate-halo-breathe"
        style={{
          background:
            'radial-gradient(circle, rgba(245, 196, 81, 0.28) 0%, rgba(245, 196, 81, 0.05) 55%, transparent 100%)',
        }}
      />

      {/* Orbiting stardust dots */}
      <div aria-hidden="true" className="absolute inset-0 animate-orbit-slow pointer-events-none">
        {ORBIT_DOTS_INNER.map((deg, idx) => {
          const rad = (deg * Math.PI) / 180;
          const x = 50 + Math.cos(rad) * 46;
          const y = 50 + Math.sin(rad) * 46;
          return (
            <span
              key={deg}
              className="absolute rounded-full"
              style={{
                left: `${x}%`,
                top: `${y}%`,
                width: idx % 2 === 0 ? 3.5 : 2.5,
                height: idx % 2 === 0 ? 3.5 : 2.5,
                transform: 'translate(-50%, -50%)',
                background: idx % 2 === 0 ? '#FDE68A' : '#E2E8F0',
                opacity: 0.78,
              }}
            />
          );
        })}
      </div>

      {/* Sculpted golden star */}
      <div
        className={`relative ${starClass} animate-star-float transition-transform duration-300 group-hover:scale-108 ${
          pulse ? 'scale-115' : ''
        }`}
        style={{
          filter: 'drop-shadow(0 6px 14px rgba(234, 179, 8, 0.28))',
        }}
      >
        <svg viewBox="0 0 100 100" fill="none" className="w-full h-full">
          <defs>
            <linearGradient id="starWarmGrad" x1="15%" y1="10%" x2="85%" y2="90%">
              <stop offset="0%" stopColor="#FEF3C7" />
              <stop offset="35%" stopColor="#F5C451" />
              <stop offset="75%" stopColor="#D9941E" />
              <stop offset="100%" stopColor="#A16207" />
            </linearGradient>
            <linearGradient id="starWarmLight" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#FEF3C7" stopOpacity="0.06" />
            </linearGradient>
          </defs>
          <path
            d="M50 7.5c1.8 0 3.4 1 4.2 2.6l10.6 21.5c.6 1.3 1.9 2.2 3.3 2.4l23.7 3.4c3.6.5 5 4.9 2.4 7.5L77.1 61.6c-1 1-1.5 2.5-1.3 3.9l4 23.6c.6 3.6-3.1 6.3-6.4 4.6L52.2 82.6c-1.3-.7-2.9-.7-4.2 0L26.8 93.7c-3.2 1.7-7-1-6.4-4.6l4-23.6c.2-1.4-.2-2.9-1.3-3.9L5.9 44.9c-2.6-2.6-1.2-7 2.4-7.5l23.7-3.4c1.4-.2 2.7-1.1 3.3-2.4L45.9 10.1c.8-1.6 2.4-2.6 4.1-2.6z"
            fill="url(#starWarmGrad)"
          />
          <path
            d="M50 7.5L50 51L26.8 93.7c-3.2 1.7-7-1-6.4-4.6l4-23.6c.2-1.4-.2-2.9-1.3-3.9L5.9 44.9c-2.6-2.6-1.2-7 2.4-7.5l23.7-3.4c1.4-.2 2.7-1.1 3.3-2.4L45.9 10.1c.8-1.6 2.4-2.6 4.1-2.6z"
            fill="url(#starWarmLight)"
          />
        </svg>
      </div>
    </button>
  );
}
