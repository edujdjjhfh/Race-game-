import type { MinimapPoint, TrackId } from './types';

export interface TrackDefinition {
  id: TrackId;
  name: string;
  location: string;
  lengthLabel: string;
  roadWidth: number;
  runoffWidth: number;
  guardrailOffset: number;
  controlPoints: Array<[number, number, number]>; // [x, y, z]
  grandstandIndices: number[]; // fraction 0..1 along track
}

export const TRACK_DEFINITIONS: Record<TrackId, TrackDefinition> = {
  coastal: {
    id: 'coastal',
    name: 'Azure Coast GP',
    location: 'Mediterranean Circuit',
    lengthLabel: '2.1 km',
    roadWidth: 16.5,
    runoffWidth: 7.5,
    guardrailOffset: 15.2,
    // Clockwise sweeping Grand Prix circuit with fast straights, a chicane, and a dramatic hairpin
    controlPoints: [
      [0, 0, -90],
      [85, 0, -90],
      [155, 1.5, -78],
      [192, 4.0, -35],
      [182, 5.5, 25],
      [135, 3.0, 58],
      [82, 1.0, 32],
      [48, 0.5, 68],
      [8, 2.5, 128],
      [-58, 4.5, 146],
      [-128, 3.2, 122],
      [-168, 1.8, 72],
      [-148, 0.5, 18],
      [-172, 0.0, -36],
      [-142, 0.0, -82],
      [-82, 0.0, -90],
    ],
    grandstandIndices: [0.02, 0.96, 0.34, 0.62],
  },
  alpine: {
    id: 'alpine',
    name: 'Stelvio Ring',
    location: 'Highland Pass Circuit',
    lengthLabel: '2.4 km',
    roadWidth: 15.5,
    runoffWidth: 7.0,
    guardrailOffset: 14.5,
    // Technical flowing circuit with sweeping S-curves and elevation undulation
    controlPoints: [
      [0, 0, -108],
      [96, 0, -108],
      [168, 3.0, -94],
      [205, 8.0, -40],
      [162, 11.0, 14],
      [94, 8.5, 10],
      [58, 6.0, 52],
      [92, 9.5, 112],
      [48, 12.0, 160],
      [-28, 9.0, 168],
      [-84, 5.5, 128],
      [-118, 4.0, 62],
      [-174, 6.5, 36],
      [-196, 4.5, -24],
      [-162, 1.5, -86],
      [-92, 0, -108],
    ],
    grandstandIndices: [0.015, 0.955, 0.25, 0.55],
  },
};

export const TRACK_LIST: TrackDefinition[] = [
  TRACK_DEFINITIONS.coastal,
  TRACK_DEFINITIONS.alpine,
];

export interface MinimapBounds {
  points: MinimapPoint[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  span: number;
}

export function computeMinimapBounds(points: MinimapPoint[]): MinimapBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  return { points, minX, maxX, minZ, maxZ, span };
}
