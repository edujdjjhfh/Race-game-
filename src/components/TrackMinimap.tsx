import { useMemo } from 'react';
import { computeMinimapBounds } from '../game/tracks';
import type { MinimapPoint, MinimapRacer } from '../game/types';

interface TrackMinimapProps {
  points: MinimapPoint[];
  racers: MinimapRacer[];
  size?: number;
}

export function TrackMinimap({ points, racers, size = 128 }: TrackMinimapProps) {
  const pad = 12;
  const { pathD, project } = useMemo(() => {
    if (points.length === 0) {
      return {
        pathD: '',
        project: (_x: number, _z: number) => ({ x: 0, y: 0 }),
      };
    }
    const bounds = computeMinimapBounds(points);
    const drawSize = size - pad * 2;
    const scale = drawSize / bounds.span;
    const offsetX = pad + (drawSize - (bounds.maxX - bounds.minX) * scale) * 0.5;
    const offsetY = pad + (drawSize - (bounds.maxZ - bounds.minZ) * scale) * 0.5;

    const proj = (x: number, z: number) => ({
      x: offsetX + (x - bounds.minX) * scale,
      y: offsetY + (z - bounds.minZ) * scale,
    });

    const d =
      points
        .map((p, idx) => {
          const pt = proj(p.x, p.z);
          return `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    return { pathD: d, project: proj };
  }, [points, size]);

  if (points.length === 0) return null;

  const startPt = project(points[0].x, points[0].z);

  return (
    <div
      className="hud-surface rounded-lg p-1.5 shrink-0"
      style={{ width: size, height: size }}
      aria-label="Circuit minimap"
    >
      <svg width={size - 12} height={size - 12} viewBox={`0 0 ${size} ${size}`} className="w-full h-full">
        {/* Track outline */}
        <path
          d={pathD}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={8}
          strokeLinejoin="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke="rgba(241,245,249,0.72)"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        {/* Start/finish marker */}
        <circle cx={startPt.x} cy={startPt.y} r={3.5} fill="#ef4444" stroke="#ffffff" strokeWidth={1.2} />

        {/* Rivals first, player on top */}
        {[...racers]
          .sort((a, b) => (a.isPlayer ? 1 : b.isPlayer ? -1 : 0))
          .map((r) => {
            const p = project(r.x, r.z);
            if (!r.isPlayer) {
              return (
                <circle
                  key={r.id}
                  cx={p.x}
                  cy={p.y}
                  r={4}
                  fill={r.color}
                  stroke="#0b0f16"
                  strokeWidth={1.4}
                />
              );
            }
            return (
              <g key={r.id} transform={`translate(${p.x}, ${p.y})`}>
                <circle r={6.2} fill="#ffffff" stroke="#0b0f16" strokeWidth={1.6} />
                <circle r={3.1} fill={r.color} />
              </g>
            );
          })}
      </svg>
    </div>
  );
}
