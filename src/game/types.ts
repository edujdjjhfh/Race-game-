export type TrackId = 'coastal' | 'alpine';
export type TimeOfDay = 'golden' | 'twilight';
export type CameraMode = 'chase' | 'far' | 'hood' | 'bumper' | 'cockpit' | 'broadcast';
export type HandlingPreset = 'arcade' | 'sport' | 'sim';
export type TransmissionMode = 'auto' | 'manual';
export type GamePhase = 'menu' | 'lobby' | 'intro' | 'countdown' | 'racing' | 'paused' | 'finished';
export type CarModelId = 'svj' | 'lt765' | 'sf90' | 'gt3' | 'gle' | 'gemini' | 'bugatti' | 'gtr' | 'pagani';
export type RimFinishId = 'gold' | 'chrome' | 'gunmetal' | 'matte' | 'cyan';
export type WeatherMode = 'clear' | 'rain';
export type QualityPreset = 'auto' | 'ultra' | 'mobile';

export interface CarUpgrades {
  engine: number; // 0..3 (+top speed & accel)
  aero: number; // 0..3 (+cornering grip)
  turbo: number; // 0..3 (+nitro recharge & boost kick)
  suspension: number; // 0..3 (+sharper handling & damping)
}

export interface GarageConfig {
  modelOverride: CarModelId | null;
  paintHex: string | null;
  accentHex: string | null;
  rimFinish: RimFinishId;
  upgrades: Record<CarModelId, CarUpgrades>;
}

export interface CarSpecInfo {
  id: CarModelId;
  name: string;
  tagline: string;
  topSpeedBase: number;
  accelScore: number; // 0..100
  handlingScore: number; // 0..100
  weightKg: number;
  drive: string;
  defaultPaint: string;
  defaultAccent: string;
}

export const CAR_SPECS: CarSpecInfo[] = [
  {
    id: 'svj',
    name: 'Aventador SVJ',
    tagline: 'V12 Track Hypercar',
    topSpeedBase: 350,
    accelScore: 93,
    handlingScore: 89,
    weightKg: 1525,
    drive: 'AWD · V12',
    defaultPaint: '#d92626',
    defaultAccent: '#0f172a',
  },
  {
    id: 'lt765',
    name: 'McLaren 765LT',
    tagline: 'Longtail Aero Weapon',
    topSpeedBase: 335,
    accelScore: 94,
    handlingScore: 95,
    weightKg: 1339,
    drive: 'RWD · Twin-Turbo V8',
    defaultPaint: '#ea580c',
    defaultAccent: '#0ea5e9',
  },
  {
    id: 'sf90',
    name: 'Ferrari SF90',
    tagline: 'Hybrid Stradale',
    topSpeedBase: 342,
    accelScore: 96,
    handlingScore: 92,
    weightKg: 1570,
    drive: 'AWD · Hybrid V8',
    defaultPaint: '#eab308',
    defaultAccent: '#111827',
  },
  {
    id: 'gt3',
    name: 'Porsche 911 GT3 RS',
    tagline: 'DRS Downforce King',
    topSpeedBase: 304,
    accelScore: 86,
    handlingScore: 98,
    weightKg: 1450,
    drive: 'RWD · Flat-6',
    defaultPaint: '#0284c7',
    defaultAccent: '#f8fafc',
  },
  {
    id: 'gle',
    name: 'Mercedes-AMG GLE 63 S',
    tagline: 'Luxury Performance SUV',
    topSpeedBase: 286,
    accelScore: 82,
    handlingScore: 79,
    weightKg: 2370,
    drive: '4MATIC+ · Biturbo V8',
    defaultPaint: '#334155',
    defaultAccent: '#ef4444',
  },
  {
    id: 'gemini',
    name: 'Gemini X1',
    tagline: 'Aurora Concept Hypercar',
    topSpeedBase: 372,
    accelScore: 99,
    handlingScore: 97,
    weightKg: 1240,
    drive: 'Tri-Motor · Starlight EV',
    defaultPaint: '#4f46e5',
    defaultAccent: '#22d3ee',
  },
  {
    id: 'bugatti',
    name: 'Chiron Super Sport',
    tagline: 'W16 Speedtail Titan',
    topSpeedBase: 412,
    accelScore: 98,
    handlingScore: 90,
    weightKg: 1975,
    drive: 'AWD · Quad-Turbo W16',
    defaultPaint: '#0f172a',
    defaultAccent: '#f97316',
  },
  {
    id: 'gtr',
    name: 'GT-R Nismo R35',
    tagline: 'Twin-Turbo Circuit Weapon',
    topSpeedBase: 328,
    accelScore: 94,
    handlingScore: 94,
    weightKg: 1725,
    drive: 'AWD · Twin-Turbo V6',
    defaultPaint: '#e2e8f0',
    defaultAccent: '#dc2626',
  },
  {
    id: 'pagani',
    name: 'Pagani Utopia',
    tagline: 'Italian Titanium Sculpture',
    topSpeedBase: 358,
    accelScore: 95,
    handlingScore: 96,
    weightKg: 1280,
    drive: 'RWD · Twin-Turbo V12',
    defaultPaint: '#94a3b8',
    defaultAccent: '#d97706',
  },
];

export const GARAGE_PAINT_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Rosso Corsa', hex: '#d92626' },
  { name: 'Papaya Spark', hex: '#ea580c' },
  { name: 'Giallo Modena', hex: '#eab308' },
  { name: 'Verde Mantis', hex: '#65a30d' },
  { name: 'Azure Coast', hex: '#0284c7' },
  { name: 'Gemini Aurora', hex: '#4f46e5' },
  { name: 'Violet Nebula', hex: '#7c3aed' },
  { name: 'Obsidian Matte', hex: '#1e293b' },
  { name: 'Pearl White', hex: '#e2e8f0' },
  { name: 'Carbon Silver', hex: '#64748b' },
];

export const RIM_FINISH_OPTIONS: Array<{ id: RimFinishId; label: string; color: number; hex: string }> = [
  { id: 'gold', label: 'Gold', color: 0xd2b87c, hex: '#d2b87c' },
  { id: 'chrome', label: 'Chrome', color: 0xdbe4ef, hex: '#dbe4ef' },
  { id: 'gunmetal', label: 'Gunmetal', color: 0x4b5563, hex: '#4b5563' },
  { id: 'matte', label: 'Matte', color: 0x181c24, hex: '#181c24' },
  { id: 'cyan', label: 'Cyan', color: 0x38bdf8, hex: '#38bdf8' },
];

export interface RacerOfMatchAward {
  racerId: string;
  name: string;
  color: string;
  title: string;
  reason: string;
  topSpeedKmh: number;
  driftPoints: number;
  overtakes: number;
}

export interface DriveAssistConfig {
  racingLine: boolean; // dynamic 3D corner speed/braking ribbon on asphalt
  abs: boolean; // anti-lock braking stabilizer
  tcs: boolean; // traction control preventing unintended wheelspin snap
  brakeAssist: boolean; // gentle braking-zone deceleration & corner warning (never autopilot)
  stabilityAssist: boolean; // gentle counter-steer yaw stabilization
}

export interface ActiveAssistFlags {
  absActive: boolean;
  tcsActive: boolean;
  stabilityActive: boolean;
  brakeWarn: boolean;
  brakeAssistActive: boolean;
}

export interface StoryResultSummary {
  chapterId: string;
  passed: boolean;
  checklist: Array<{ label: string; done: boolean }>;
}

export interface CarLivery {
  id: string;
  name: string;
  body: number;
  hex: string;
  accent: number;
  helmet: number;
  number: string;
  code: string;
  model: CarModelId;
}

export const CAR_LIVERIES: CarLivery[] = [
  {
    id: 'crimson',
    name: 'Rosso SVJ',
    body: 0xd92626,
    hex: '#d92626',
    accent: 0x0f172a,
    helmet: 0xf8fafc,
    number: '07',
    code: 'YOU',
    model: 'svj',
  },
  {
    id: 'papaya',
    name: 'Verde SVJ',
    body: 0x65a30d,
    hex: '#65a30d',
    accent: 0x111827,
    helmet: 0xfacc15,
    number: '63',
    code: 'YOU',
    model: 'svj',
  },
  {
    id: 'emerald',
    name: 'Papaya 765LT',
    body: 0xea580c,
    hex: '#ea580c',
    accent: 0x0ea5e9,
    helmet: 0x38bdf8,
    number: '04',
    code: 'YOU',
    model: 'lt765',
  },
  {
    id: 'silver',
    name: 'Giallo SF90',
    body: 0xeab308,
    hex: '#eab308',
    accent: 0x111827,
    helmet: 0xf43f5e,
    number: '16',
    code: 'YOU',
    model: 'sf90',
  },
  {
    id: 'obsidian-gle',
    name: 'Obsidian GLE 63',
    body: 0x1e293b,
    hex: '#334155',
    accent: 0xef4444,
    helmet: 0xf8fafc,
    number: '63',
    code: 'YOU',
    model: 'gle',
  },
  {
    id: 'selenite-gle',
    name: 'Alpine GLE 63',
    body: 0xe2e8f0,
    hex: '#cbd5e1',
    accent: 0x0f172a,
    helmet: 0xf59e0b,
    number: '53',
    code: 'YOU',
    model: 'gle',
  },
  {
    id: 'gemini-x1',
    name: 'Gemini X1',
    body: 0x4f46e5,
    hex: '#4f46e5',
    accent: 0x22d3ee,
    helmet: 0x38bdf8,
    number: '01',
    code: 'GEM',
    model: 'gemini',
  },
  {
    id: 'chiron-300',
    name: 'Chiron 300+',
    body: 0x0f172a,
    hex: '#1e293b',
    accent: 0xf97316,
    helmet: 0xf97316,
    number: '30',
    code: 'YOU',
    model: 'bugatti',
  },
  {
    id: 'gtr-nismo',
    name: 'GT-R Nismo',
    body: 0xe2e8f0,
    hex: '#cbd5e1',
    accent: 0xdc2626,
    helmet: 0xef4444,
    number: '23',
    code: 'YOU',
    model: 'gtr',
  },
  {
    id: 'utopia-silver',
    name: 'Pagani Utopia',
    body: 0x94a3b8,
    hex: '#94a3b8',
    accent: 0xd97706,
    helmet: 0xf59e0b,
    number: '12',
    code: 'YOU',
    model: 'pagani',
  },
];

export const AI_RIVAL_PROFILES: Array<{
  code: string;
  name: string;
  body: number;
  hex: string;
  accent: number;
  helmet: number;
  skill: number;
  preferredLane: number;
  model: CarModelId;
}> = [
  {
    code: 'NOR',
    name: 'K. Takahashi · 765LT',
    body: 0xf97316,
    hex: '#f97316',
    accent: 0x111827,
    helmet: 0x22d3ee,
    skill: 0.99,
    preferredLane: -0.22,
    model: 'lt765',
  },
  {
    code: 'LEC',
    name: 'L. Moretti · SF90',
    body: 0xdc2626,
    hex: '#dc2626',
    accent: 0xfef08a,
    helmet: 0xfef08a,
    skill: 0.955,
    preferredLane: 0.24,
    model: 'sf90',
  },
  {
    code: 'VER',
    name: 'M. Lindholm · GT3 RS',
    body: 0x0284c7,
    hex: '#0284c7',
    accent: 0xf8fafc,
    helmet: 0xf59e0b,
    skill: 0.925,
    preferredLane: -0.05,
    model: 'gt3',
  },
];

export interface MinimapPoint {
  x: number;
  z: number;
}

export interface MinimapRacer {
  id: string;
  x: number;
  z: number;
  heading: number;
  color: string;
  isPlayer: boolean;
}

export interface RemoteLabel {
  id: string;
  name: string;
  color: string;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export interface StandingRow {
  id: string;
  code: string;
  name: string;
  color: string;
  isPlayer: boolean;
  isRemote?: boolean;
  position: number;
  lap: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  gapMs: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  speedKmh: number;
  rpmRatio: number;
  gear: number;
  nitro: number; // 0..100
  isBoosting: boolean;
  isDrifting: boolean;
  position: number; // 1..4
  totalRacers: number;
  lap: number; // 1..totalLaps
  totalLaps: number;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  totalRaceMs: number;
  wrongWay: boolean;
  offTrack: boolean;
  cameraMode: CameraMode;
  muted: boolean;
  standings: StandingRow[];
  minimapRacers: MinimapRacer[];
  remoteLabels: RemoteLabel[];
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  playerBestRecordMs: number | null;
  newRecord: boolean;
  lapFlash: string | null;
  isMultiplayer: boolean;
  handlingPreset: HandlingPreset;
  transmission: TransmissionMode;
  rearView: boolean;
  steerSensitivity: number;
  driftPoints: number;
  topSpeedKmh: number;
  overtakes: number;
  racerOfMatch: RacerOfMatchAward | null;
  suspensionCompression: [number, number, number, number]; // FL, FR, RL, RR (-1..1)
  impactFlash: number; // 0..1 collision shock vignette flash
  assists: DriveAssistConfig;
  assistFlags: ActiveAssistFlags;
  brakeHeat: number; // 0..1 glowing carbon-ceramic rotor temperature
  storyChapterId: string | null;
  storyResult: StoryResultSummary | null;
  isFreeRoam: boolean;
  isEjected: boolean;
  geminiJoined: boolean;
  isAirborne: boolean;
  airTime: number;
  gForce: [number, number]; // [lateralG, longitudinalG]
  engineLabel: string;
  weather: WeatherMode;
  quality: QualityPreset;
}

export interface SavedTrackRecord {
  bestLapMs: number | null;
  bestRaceMs: number | null;
  wins: number;
}

export type RecordsMap = Record<TrackId, SavedTrackRecord>;

export interface ControlState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost: boolean;
  steerAnalog: number; // -1..1 for touch steering
}

export interface RaceConfig {
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  quality: QualityPreset;
  liveryId: string;
  totalLaps: number;
  handlingPreset: HandlingPreset;
  transmission: TransmissionMode;
  steerSensitivity: number;
  assists: DriveAssistConfig;
}

// --- Real-time WebSocket Multiplayer Protocol ---

export interface RoomPlayerInfo {
  id: string;
  name: string;
  liveryId: string;
  slotIdx: number;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
}

export interface RoomSummary {
  code: string;
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  playerCount: number;
  maxPlayers: number;
  status: 'lobby' | 'racing';
  hostName: string;
}

export interface RoomStatePayload {
  code: string;
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  totalLaps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  goAtMs: number | null;
  players: RoomPlayerInfo[];
  fillAi: boolean;
}

export interface RacerTelemetryPacket {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  steerAngle: number;
  braking: boolean;
  isBoosting: boolean;
  isDrifting: boolean;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
}

export type ServerToClientMsg =
  | { type: 'welcome'; playerId: string }
  | { type: 'rooms:list'; rooms: RoomSummary[] }
  | { type: 'room:state'; room: RoomStatePayload }
  | { type: 'room:left' }
  | { type: 'room:error'; message: string }
  | { type: 'race:countdown'; goAtMs: number; room: RoomStatePayload }
  | { type: 'race:state'; playerId: string; packet: RacerTelemetryPacket; serverTimeMs: number };

export type ClientToServerMsg =
  | { type: 'rooms:list' }
  | { type: 'room:create'; name: string; liveryId: string; trackId: TrackId; timeOfDay: TimeOfDay }
  | { type: 'room:join'; code: string; name: string; liveryId: string }
  | { type: 'room:leave' }
  | { type: 'room:update'; trackId?: TrackId; timeOfDay?: TimeOfDay; fillAi?: boolean; liveryId?: string; ready?: boolean; name?: string }
  | { type: 'race:start' }
  | { type: 'race:returnLobby' }
  | { type: 'race:state'; packet: RacerTelemetryPacket };
