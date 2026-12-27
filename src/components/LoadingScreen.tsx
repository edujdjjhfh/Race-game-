import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  trackName: string;
  carName: string;
  onComplete: () => void;
}

const LOAD_STAGES = [
  'Sculpting hypercar bodywork',
  'Baking HDR sky lighting',
  'Calibrating spring suspension',
  'Warming up starting grid',
];

export function LoadingScreen({ trackName, carName, onComplete }: LoadingScreenProps) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const duration = 2200;
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Smooth motorsport ease-out acceleration curve
      const eased = 1 - Math.pow(1 - t, 3);
      setProgress(Math.round(eased * 100));
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        window.setTimeout(onComplete, 260);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [onComplete]);

  const stageIdx = Math.min(LOAD_STAGES.length - 1, Math.floor((progress / 100) * LOAD_STAGES.length));

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#070a10] text-white px-6 py-10 sm:py-14 overflow-hidden">
      {/* Subtle diagonal racing light streaks */}
      <div
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(220,38,38,0.22), transparent 55%), linear-gradient(125deg, transparent 40%, rgba(255,255,255,0.03) 50%, transparent 60%)',
        }}
      />

      {/* Top Credit Header */}
      <div className="relative z-10 text-center">
        <div className="text-xs font-medium tracking-[0.28em] uppercase text-slate-400">
          Created by
        </div>
        <div className="mt-1 font-[var(--font-display)] text-2xl sm:text-3xl font-bold italic tracking-wide text-amber-400">
          Mason
        </div>
      </div>

      {/* Center Animated Motorsport Emblem & Title */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-lg w-full">
        <svg
          viewBox="0 0 280 86"
          className="w-64 sm:w-72 h-auto mb-5"
          aria-hidden="true"
        >
          {/* Animated sweeping racing line silhouette */}
          <path
            d="M 16 62 C 62 62, 82 22, 138 22 C 184 22, 204 50, 264 34"
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M 16 62 C 62 62, 82 22, 138 22 C 184 22, 204 50, 264 34"
            fill="none"
            stroke="#dc2626"
            strokeWidth="5"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - progress}
          />
          <circle cx={16 + (progress / 100) * 248} cy={62 - Math.sin((progress / 100) * Math.PI) * 32} r="4.5" fill="#fbbf24" />
        </svg>

        <h1 className="font-[var(--font-display)] text-4xl sm:text-5xl font-bold italic tracking-tight text-white">
          Apex Circuit
        </h1>
        <p className="mt-2 text-sm text-slate-300 flex items-center justify-center gap-2">
          <span>{trackName}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>{carName}</span>
        </p>

        {/* Progress Bar */}
        <div className="mt-8 w-full max-w-sm">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>{LOAD_STAGES[stageIdx]}</span>
            <span className="font-mono font-semibold text-white tabular-nums">{progress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#dc2626] via-[#f97316] to-[#fbbf24] transition-transform duration-100 origin-left"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>
        </div>
      </div>

      {/* Bottom Credits Line */}
      <div className="relative z-10 text-center text-xs text-slate-500 flex items-center gap-2">
        <span>Lead Design &amp; Direction by Mason</span>
        <span aria-hidden="true">·</span>
        <span>Grand Prix Edition</span>
      </div>
    </div>
  );
}
