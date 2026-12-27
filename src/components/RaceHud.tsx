import { useState } from 'react';
import {
  Camera,
  Compass,
  Eye,
  Flag,
  LogOut,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Route,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SOUNDTRACK_LIST, type SoundtrackInfo } from '../game/soundtrack';
import { STORY_CHAPTERS } from '../game/story';
import type { CameraMode, ControlState, HudSnapshot, MinimapPoint } from '../game/types';
import { TrackMinimap } from './TrackMinimap';

export function formatRaceTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalMs = Math.max(0, Math.floor(ms));
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const hundredths = Math.floor((totalMs % 1000) / 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

interface RaceHudProps {
  hud: HudSnapshot;
  minimapPoints: MinimapPoint[];
  radioTrackId: SoundtrackInfo['id'];
  radioPlaying: boolean;
  onSelectCamera: (mode: CameraMode) => void;
  onCycleCamera: () => void;
  onSetRearView: (active: boolean) => void;
  onShiftGear: (delta: -1 | 1) => void;
  onResetToTrack: () => void;
  onSkipIntro: () => void;
  onToggleRacingLine: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onToggleRadioPlay: () => void;
  onNextRadioTrack: () => void;
  onSetControl: (key: keyof ControlState, value: boolean | number) => void;
  onExitFreeRoam?: () => void;
}

const RPM_SEGMENTS = 14;

const CAMERA_OPTIONS: Array<{ id: CameraMode; label: string }> = [
  { id: 'chase', label: 'Chase' },
  { id: 'far', label: 'Wide' },
  { id: 'hood', label: 'Hood' },
  { id: 'bumper', label: 'Bumper' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'broadcast', label: 'TV' },
];

const SUSP_LABELS = ['FL', 'FR', 'RL', 'RR'] as const;

export function RaceHud({
  hud,
  minimapPoints,
  radioTrackId,
  radioPlaying,
  onSelectCamera,
  onCycleCamera,
  onSetRearView,
  onShiftGear,
  onResetToTrack,
  onSkipIntro,
  onToggleRacingLine,
  onToggleMute,
  onTogglePause,
  onToggleRadioPlay,
  onNextRadioTrack,
  onSetControl,
  onExitFreeRoam,
}: RaceHudProps) {
  const [showCamMenu, setShowCamMenu] = useState(false);

  const activeSegments = Math.round(hud.rpmRatio * RPM_SEGMENTS);
  const camLabel =
    CAMERA_OPTIONS.find((c) => c.id === hud.cameraMode)?.label ?? 'Chase';
  const activeTrack =
    SOUNDTRACK_LIST.find((t) => t.id === radioTrackId) ?? SOUNDTRACK_LIST[0];
  const activeStory = hud.storyChapterId
    ? STORY_CHAPTERS.find((c) => c.id === hud.storyChapterId) ?? null
    : null;

  if (hud.phase === 'intro') {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-400">
              {activeStory ? `Chapter ${activeStory.number} · ${activeStory.subtitle}` : 'Starting Grid'}
            </div>
            <h2 className="mt-1 font-[var(--font-display)] text-3xl sm:text-4xl font-bold italic text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.75)]">
              {activeStory ? activeStory.title : 'Apex Grand Prix'}
            </h2>
            {activeStory && (
              <div className="mt-2 inline-flex items-center gap-2 hud-surface rounded-lg px-3 py-1.5 text-xs font-semibold text-white">
                <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Objective: {activeStory.objectiveLabel}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onSkipIntro}
            className="pointer-events-auto hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-10 px-4 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            Skip Intro
          </button>
        </div>
        <div className="text-center text-xs text-white/75 tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
          Press Space or Enter to jump to lights
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3.5 sm:p-5 overflow-hidden">
      {/* Screen-edge collision shock vignette flash */}
      {hud.impactFlash > 0.02 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-75"
          style={{
            opacity: hud.impactFlash * 0.72,
            boxShadow: 'inset 0 0 120px 36px rgba(239, 68, 68, 0.75), inset 0 0 42px 8px rgba(251, 191, 36, 0.65)',
          }}
          aria-hidden="true"
        />
      )}

      {/* Subtle windshield rain streaks overlay during rain weather */}
      {hud.weather === 'rain' && (
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
            hud.cameraMode === 'cockpit' || hud.cameraMode === 'hood' || hud.cameraMode === 'bumper'
              ? 'opacity-55'
              : 'opacity-28'
          }`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full">
            <g stroke="rgba(218, 238, 255, 0.55)" strokeLinecap="round" fill="none">
              <path d="M8 12 L5 26" strokeWidth="0.18" />
              <path d="M16 42 L11 61" strokeWidth="0.22" />
              <path d="M24 8 L21 20" strokeWidth="0.16" />
              <path d="M31 66 L26 86" strokeWidth="0.2" />
              <path d="M88 15 L91 31" strokeWidth="0.2" />
              <path d="M80 48 L85 68" strokeWidth="0.22" />
              <path d="M72 10 L74 23" strokeWidth="0.15" />
              <path d="M93 58 L97 82" strokeWidth="0.24" />
              <path d="M4 52 L1 74" strokeWidth="0.24" />
              <path d="M62 78 L64 94" strokeWidth="0.16" />
              <path d="M44 6 L43 18" strokeWidth="0.14" />
              <path d="M55 82 L53 96" strokeWidth="0.16" />
            </g>
            <g fill="rgba(220, 240, 255, 0.35)">
              <ellipse cx="12" cy="30" rx="0.45" ry="0.9" />
              <ellipse cx="84" cy="24" rx="0.4" ry="0.85" />
              <ellipse cx="22" cy="72" rx="0.5" ry="1.0" />
              <ellipse cx="78" cy="74" rx="0.45" ry="0.95" />
              <ellipse cx="90" cy="40" rx="0.35" ry="0.7" />
              <ellipse cx="9" cy="60" rx="0.38" ry="0.75" />
            </g>
          </svg>
        </div>
      )}

      {/* Shattered windshield glass overlay during violent driver ejection */}
      {hud.isEjected && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center" aria-hidden="true">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full opacity-75"
          >
            <g stroke="rgba(226,242,255,0.85)" strokeWidth="0.35" fill="none">
              <path d="M50 48 L22 12 M50 48 L52 4 M50 48 L84 18 M50 48 L96 54 M50 48 L74 92 M50 48 L30 94 M50 48 L6 62 M50 48 L12 34" />
              <path d="M36 30 L51 26 L67 33 L73 51 L62 70 L40 71 L28 55 Z" />
              <path d="M24 18 L52 12 L81 24 L89 54 L69 84 L33 85 L14 58 Z" strokeOpacity="0.45" />
            </g>
          </svg>
          <div className="hud-surface-strong rounded-lg px-5 py-2 border border-red-500/60">
            <span className="font-[var(--font-display)] text-2xl font-bold italic text-red-300 tracking-wide">
              Ejected! Recovering…
            </span>
          </div>
        </div>
      )}

      {/* Projected floating driver tags over remote multiplayer opponents */}
      {hud.remoteLabels.map((lbl) => (
        <div
          key={lbl.id}
          className="absolute -translate-x-1/2 -translate-y-full pointer-events-none flex items-center gap-1.5 hud-surface rounded px-2 py-0.5 text-[11px] font-semibold text-white whitespace-nowrap"
          style={{ left: `${lbl.screenX}px`, top: `${lbl.screenY}px` }}
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: lbl.color }}
            aria-hidden="true"
          />
          <span>{lbl.name}</span>
        </div>
      ))}

      {/* Top Row: Left (Position / Lap / Minimap / Drift) — Right (Timer & Quick Controls) */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 sm:gap-3">
          <div className="flex flex-col gap-2">
            {hud.isFreeRoam ? (
              <div className="hud-surface rounded-lg px-3.5 sm:px-4 py-2 flex items-center gap-3">
                <Compass className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="flex flex-col leading-tight">
                  <span className="text-[11px] font-medium tracking-wider text-slate-400">Open Exploration</span>
                  <span className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold italic text-white leading-none">
                    Free Roam
                  </span>
                </div>
              </div>
            ) : (
              <div className="hud-surface rounded-lg px-3.5 sm:px-4 py-2 flex items-baseline gap-4 sm:gap-5">
                <div className="flex flex-col">
                  <span className="text-[11px] font-medium tracking-wider text-slate-400">Position</span>
                  <div className="flex items-baseline gap-1 font-[var(--font-display)] leading-none">
                    <span className="text-3xl sm:text-4xl font-bold italic text-white tabular-nums">
                      {hud.position}
                    </span>
                    <span className="text-sm font-semibold text-slate-400 tabular-nums">
                      /{hud.totalRacers}
                    </span>
                  </div>
                </div>
                <div className="h-9 w-px bg-white/12 self-center" aria-hidden="true" />
                <div className="flex flex-col">
                  <span className="text-[11px] font-medium tracking-wider text-slate-400">Lap</span>
                  <div className="flex items-baseline gap-1 font-[var(--font-display)] leading-none">
                    <span className="text-3xl sm:text-4xl font-bold italic text-white tabular-nums">
                      {hud.lap}
                    </span>
                    <span className="text-sm font-semibold text-slate-400 tabular-nums">
                      /{hud.totalLaps}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {!hud.isFreeRoam && activeStory && (
              <div className="hud-surface rounded-lg px-3 py-1.5 flex items-center gap-2 text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                <Flag className="w-3 h-3 shrink-0" />
                <span>Ch {activeStory.number}</span>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span className="text-white">{activeStory.objectiveLabel}</span>
              </div>
            )}

            {(hud.driftPoints > 0 || (!hud.isFreeRoam && hud.overtakes > 0)) && (
              <div className="hud-surface rounded-lg px-3 py-1.5 flex items-center gap-3 text-[11px] font-mono tabular-nums">
                <span className={hud.isDrifting ? 'text-amber-300 font-semibold' : 'text-slate-300'}>
                  Drift {hud.driftPoints}
                </span>
                {!hud.isFreeRoam && (
                  <>
                    <span className="text-white/20" aria-hidden="true">|</span>
                    <span className="text-slate-300">Pass {hud.overtakes}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="hidden sm:block">
            <TrackMinimap points={minimapPoints} racers={hud.minimapRacers} size={112} />
          </div>
        </div>

        {/* Right: Timers / Peak Speed + Action buttons */}
        <div className="flex items-start gap-2">
          {hud.isFreeRoam ? (
            <div className="hud-surface rounded-lg px-3.5 sm:px-4 py-2 text-right">
              <div className="text-[11px] font-medium tracking-wider text-slate-400">Peak Speed</div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums leading-tight">
                {hud.topSpeedKmh}
                <span className="ml-1 text-xs font-medium text-slate-400">km/h</span>
              </div>
              <div className="mt-0.5 flex items-center justify-end gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                <span>Drift {hud.driftPoints}</span>
              </div>
            </div>
          ) : (
            <div className="hud-surface rounded-lg px-3.5 sm:px-4 py-2 text-right">
              <div className="text-[11px] font-medium tracking-wider text-slate-400">Lap Time</div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums leading-tight">
                {formatRaceTime(hud.currentLapMs)}
              </div>
              <div className="mt-0.5 flex items-center justify-end gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                <span>Best {formatRaceTime(hud.bestLapMs ?? hud.playerBestRecordMs)}</span>
              </div>
            </div>
          )}

          <div className="pointer-events-auto flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onResetToTrack}
                className="hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-9 px-2.5 flex items-center justify-center text-white focus-visible:outline-2 focus-visible:outline-amber-400"
                aria-label="Reset car to track"
                title="Reset to Track (Backspace)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={() => onSetRearView(true)}
                onPointerUp={() => onSetRearView(false)}
                onPointerLeave={() => onSetRearView(false)}
                onPointerCancel={() => onSetRearView(false)}
                className={`hud-surface active:scale-95 transition-all rounded-lg h-9 px-2.5 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  hud.rearView ? 'bg-amber-400/25 text-amber-200' : 'text-white hover:bg-white/15'
                }`}
                aria-label="Hold for rear view"
                title="Rear View (Hold B)"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-9 px-2.5 flex items-center justify-center text-white focus-visible:outline-2 focus-visible:outline-amber-400"
                aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                title="Mute (M)"
              >
                {hud.muted ? <VolumeX className="w-3.5 h-3.5 text-slate-400" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              {hud.isFreeRoam && onExitFreeRoam && (
                <button
                  type="button"
                  onClick={onExitFreeRoam}
                  className="hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-9 px-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  aria-label="Exit Free Roam"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Exit</span>
                </button>
              )}
              {!hud.isMultiplayer && !hud.isFreeRoam && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-9 px-2.5 flex items-center justify-center text-white focus-visible:outline-2 focus-visible:outline-amber-400"
                  aria-label="Pause race"
                  title="Pause (Esc)"
                >
                  <Pause className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Racing Line toggle + Camera perspective selector */}
            <div className="relative flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleRacingLine}
                className={`hud-surface active:scale-95 transition-all rounded-lg h-9 px-2.5 flex items-center justify-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  hud.assists.racingLine
                    ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'text-slate-400 hover:bg-white/15 hover:text-white'
                }`}
                aria-label="Toggle 3D racing line"
                title="Toggle Racing Line (L)"
              >
                <Route className="w-3.5 h-3.5" />
                <span>Line</span>
              </button>

              <button
                type="button"
                onClick={() => setShowCamMenu((v) => !v)}
                onDoubleClick={onCycleCamera}
                className="hud-surface hover:bg-white/15 active:scale-95 transition-all rounded-lg h-9 px-3 flex items-center justify-center gap-1.5 text-white text-xs font-medium whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                aria-label="Choose camera perspective"
                title="Camera Perspectives (C to cycle)"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{hud.rearView ? 'Rear' : camLabel}</span>
              </button>

              {showCamMenu && (
                <div className="absolute right-0 top-10 hud-surface-strong rounded-lg p-1.5 flex items-center gap-1 shadow-xl">
                  {CAMERA_OPTIONS.map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => {
                        onSelectCamera(cam.id);
                        setShowCamMenu(false);
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        hud.cameraMode === cam.id
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Center Momentary Overlays: Countdown / Lap Flash / Wrong Way */}
      <div className="flex flex-col items-center justify-center gap-2 pointer-events-none">
        {hud.phase === 'countdown' && (
          <div className="font-[var(--font-display)] text-7xl sm:text-8xl font-bold italic text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.75)] tabular-nums">
            {hud.countdownValue > 0 ? hud.countdownValue : 'Go!'}
          </div>
        )}

        {hud.phase === 'racing' && !hud.isFreeRoam && hud.wrongWay && (
          <div className="hud-surface-strong rounded-lg px-5 py-2 border-red-500/70">
            <span className="font-[var(--font-display)] text-xl font-bold italic text-red-400 tracking-wide">
              Wrong Way
            </span>
          </div>
        )}

        {hud.phase === 'racing' && !hud.wrongWay && hud.lapFlash && (
          <div className="hud-surface rounded-lg px-5 py-1.5">
            <span className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold italic text-amber-400 tracking-wide">
              {hud.lapFlash}
            </span>
          </div>
        )}

        {hud.phase === 'racing' && !hud.isFreeRoam && !hud.wrongWay && hud.assistFlags.brakeWarn && (
          <div className="hud-surface-strong rounded-md px-4 py-1 border border-red-500/60">
            <span className="font-[var(--font-display)] text-sm font-bold italic tracking-[0.2em] text-red-400">
              Brake
            </span>
          </div>
        )}
      </div>

      {/* Bottom Row: Radio & Controls (desktop) / Touch controls (mobile) + Speedometer Cluster */}
      <div className="flex items-end justify-between gap-3">
        {/* Desktop left dock: Compact Radio + Quiet key hint strip */}
        <div className="hidden md:flex flex-col items-start gap-2">
          <div className="pointer-events-auto hud-surface rounded-lg px-3 py-1.5 flex items-center gap-2.5 text-xs">
            <Music2 className={`w-3.5 h-3.5 shrink-0 ${radioPlaying ? 'text-amber-400' : 'text-slate-400'}`} />
            <div className="flex flex-col leading-tight min-w-[116px]">
              <span className="font-semibold text-white whitespace-nowrap">{activeTrack.title}</span>
              <span className="text-[10px] text-slate-400 whitespace-nowrap">{activeTrack.bpm} BPM · Radio</span>
            </div>
            <button
              type="button"
              onClick={onToggleRadioPlay}
              aria-label={radioPlaying ? 'Pause radio' : 'Play radio'}
              className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
            >
              {radioPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
            </button>
            <button
              type="button"
              onClick={onNextRadioTrack}
              aria-label="Next radio track"
              title="Next Track"
              className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
            >
              <SkipForward className="w-3 h-3" />
            </button>
          </div>

          <div className="hud-surface rounded-lg px-3.5 py-1.5 flex items-center gap-2.5 text-[11px] text-slate-300 whitespace-nowrap">
            <span>
              <kbd className="font-mono text-white font-semibold">WASD</kbd> Drive
            </span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span>
              <kbd className="font-mono text-white font-semibold">Space</kbd> Drift
            </span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span>
              <kbd className="font-mono text-white font-semibold">Shift</kbd> Nitro
            </span>
            {hud.transmission === 'manual' && (
              <>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span>
                  <kbd className="font-mono text-white font-semibold">Q/E</kbd> Shift
                </span>
              </>
            )}
            <span className="text-white/25" aria-hidden="true">·</span>
            <span>
              <kbd className="font-mono text-white font-semibold">B</kbd> Rear
            </span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span>
              <kbd className="font-mono text-white font-semibold">L</kbd> Line
            </span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span>
              <kbd className="font-mono text-white font-semibold">C</kbd> Cam
            </span>
          </div>
        </div>

        {/* Touch controls for mobile / tablet */}
        <div className="pointer-events-auto touch-none select-none flex md:hidden flex-col gap-1.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onPointerDown={() => onSetControl('drift', true)}
              onPointerUp={() => onSetControl('drift', false)}
              onPointerLeave={() => onSetControl('drift', false)}
              onPointerCancel={() => onSetControl('drift', false)}
              className="touch-none hud-surface active:bg-amber-500/45 rounded-lg h-9 px-3 text-xs font-semibold text-amber-300 whitespace-nowrap"
            >
              Drift
            </button>
            <button
              type="button"
              onClick={onToggleRadioPlay}
              className="hud-surface active:bg-white/25 rounded-lg h-9 px-2.5 flex items-center gap-1 text-[11px] font-medium text-white whitespace-nowrap"
              aria-label={radioPlaying ? 'Pause radio' : 'Play radio'}
            >
              <Music2 className={`w-3.5 h-3.5 ${radioPlaying ? 'text-amber-400' : 'text-slate-400'}`} />
            </button>
          </div>
          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onPointerDown={() => onSetControl('left', true)}
              onPointerUp={() => onSetControl('left', false)}
              onPointerLeave={() => onSetControl('left', false)}
              onPointerCancel={() => onSetControl('left', false)}
              className="hud-surface active:bg-white/25 rounded-lg w-14 h-14 flex items-center justify-center text-white text-xl font-bold"
              aria-label="Steer left"
            >
              ←
            </button>
            <button
              type="button"
              onPointerDown={() => onSetControl('right', true)}
              onPointerUp={() => onSetControl('right', false)}
              onPointerLeave={() => onSetControl('right', false)}
              onPointerCancel={() => onSetControl('right', false)}
              className="hud-surface active:bg-white/25 rounded-lg w-14 h-14 flex items-center justify-center text-white text-xl font-bold"
              aria-label="Steer right"
            >
              →
            </button>
          </div>
        </div>

        {/* Speedometer, Suspension Travel, Gear, RPM Shift Lights & Nitro Bar */}
        <div className="flex items-end gap-2 ml-auto">
          {/* Touch pedals */}
          <div className="pointer-events-auto touch-none select-none flex md:hidden flex-col gap-1.5">
            <div className="flex gap-1.5 justify-end">
              {hud.transmission === 'manual' && (
                <>
                  <button
                    type="button"
                    onClick={() => onShiftGear(-1)}
                    className="touch-none hud-surface active:bg-white/25 rounded-lg w-9 h-9 text-xs font-bold text-white"
                    aria-label="Shift down"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => onShiftGear(1)}
                    className="touch-none hud-surface active:bg-white/25 rounded-lg w-9 h-9 text-xs font-bold text-white"
                    aria-label="Shift up"
                  >
                    +
                  </button>
                </>
              )}
              <button
                type="button"
                onPointerDown={() => onSetControl('boost', true)}
                onPointerUp={() => onSetControl('boost', false)}
                onPointerLeave={() => onSetControl('boost', false)}
                onPointerCancel={() => onSetControl('boost', false)}
                className="touch-none hud-surface active:bg-sky-500/50 rounded-lg px-3 h-9 text-xs font-semibold text-sky-300 whitespace-nowrap"
              >
                Nitro
              </button>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onPointerDown={() => onSetControl('brake', true)}
                onPointerUp={() => onSetControl('brake', false)}
                onPointerLeave={() => onSetControl('brake', false)}
                onPointerCancel={() => onSetControl('brake', false)}
                className="touch-none hud-surface active:bg-red-500/50 rounded-lg w-14 h-12 text-xs font-semibold text-red-300"
              >
                Brake
              </button>
              <button
                type="button"
                onPointerDown={() => onSetControl('throttle', true)}
                onPointerUp={() => onSetControl('throttle', false)}
                onPointerLeave={() => onSetControl('throttle', false)}
                onPointerCancel={() => onSetControl('throttle', false)}
                className="touch-none hud-surface active:bg-emerald-500/50 rounded-lg w-16 h-12 text-xs font-semibold text-emerald-300"
              >
                Gas
              </button>
            </div>
          </div>

          <div className="hud-surface rounded-lg px-3.5 sm:px-4 py-2.5 sm:py-3 min-w-[206px] sm:min-w-[254px]">
            {/* Live AI Assist Indicator Lights & Brake Rotor Heat */}
            <div className="flex items-center justify-between gap-2 mb-1.5 text-[9px] font-mono font-bold tracking-wider">
              <div className="flex items-center gap-1.5">
                <span
                  className={
                    hud.assistFlags.absActive
                      ? 'text-amber-300'
                      : hud.assists.abs
                        ? 'text-slate-400'
                        : 'text-slate-600 line-through'
                  }
                >
                  ABS
                </span>
                <span
                  className={
                    hud.assistFlags.tcsActive
                      ? 'text-amber-300'
                      : hud.assists.tcs
                        ? 'text-slate-400'
                        : 'text-slate-600 line-through'
                  }
                >
                  TCS
                </span>
                <span
                  className={
                    hud.assistFlags.stabilityActive
                      ? 'text-sky-300'
                      : hud.assists.stabilityAssist
                        ? 'text-slate-400'
                        : 'text-slate-600 line-through'
                  }
                >
                  STB
                </span>
                <span
                  className={
                    hud.assistFlags.brakeAssistActive
                      ? 'text-red-400'
                      : hud.assists.brakeAssist
                        ? 'text-slate-400'
                        : 'text-slate-600 line-through'
                  }
                >
                  BRK
                </span>
                <span className="text-cyan-300/90 ml-1 pl-1.5 border-l border-white/15 whitespace-nowrap">
                  {hud.engineLabel}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {hud.isAirborne && (
                  <span className="text-[9px] text-amber-300 font-bold whitespace-nowrap">
                    AIR {hud.airTime.toFixed(1)}s
                  </span>
                )}
                {hud.brakeHeat > 0.12 && (
                  <div className="flex items-center gap-1" title="Carbon-Ceramic Brake Rotor Temperature">
                    <span className="text-[8px] text-orange-300">ROT</span>
                    <div className="w-8 h-1 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.round(hud.brakeHeat * 100)}%`,
                          backgroundColor: hud.brakeHeat > 0.65 ? '#ef4444' : '#f59e0b',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Segmented RPM strip */}
            <div className="flex gap-1 mb-2" aria-hidden="true">
              {Array.from({ length: RPM_SEGMENTS }).map((_, i) => {
                const lit = i < activeSegments;
                const color =
                  i >= 11 ? '#ef4444' : i >= 8 ? '#f59e0b' : '#22c55e';
                return (
                  <div
                    key={i}
                    className="h-2 flex-1 rounded-[2px] transition-opacity duration-75"
                    style={{
                      backgroundColor: lit ? color : 'rgba(255,255,255,0.12)',
                    }}
                  />
                );
              })}
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="flex items-baseline gap-1.5 leading-none">
                <span className="font-[var(--font-display)] text-4xl sm:text-5xl font-bold italic text-white tabular-nums">
                  {hud.speedKmh}
                </span>
                <span className="text-[11px] font-medium text-slate-400">km/h</span>
              </div>

              {/* 4-Corner Spring Suspension Travel Indicator */}
              <div className="hidden sm:flex items-end gap-1 h-9 px-1.5 border-l border-white/12" title="4-Corner Suspension Travel">
                {hud.suspensionCompression.map((val, idx) => {
                  const pct = Math.min(100, Math.max(12, Math.round(50 + val * 44)));
                  const color = Math.abs(val) > 0.6 ? '#f59e0b' : '#38bdf8';
                  return (
                    <div key={SUSP_LABELS[idx]} className="flex flex-col items-center gap-0.5 h-full justify-end">
                      <div className="w-1.5 h-6 rounded-full bg-white/12 overflow-hidden flex items-end">
                        <div
                          className="w-full rounded-full"
                          style={{ height: `${pct}%`, backgroundColor: color }}
                        />
                      </div>
                      <span className="text-[8px] font-mono text-slate-400 leading-none">
                        {SUSP_LABELS[idx]}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Live 2-Axis G-Force Meter */}
              <div className="hidden sm:flex flex-col items-center justify-end h-9 pl-1 border-l border-white/12" title="Live G-Force Meter">
                <svg width="28" height="28" viewBox="-14 -14 28 28" aria-hidden="true">
                  <circle cx="0" cy="0" r="12" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
                  <circle cx="0" cy="0" r="6" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />
                  <line x1="-12" y1="0" x2="12" y2="0" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />
                  <line x1="0" y1="-12" x2="0" y2="12" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />
                  <circle
                    cx={Math.max(-10, Math.min(10, -hud.gForce[0] * 4.2))}
                    cy={Math.max(-10, Math.min(10, hud.gForce[1] * 4.2))}
                    r="2.4"
                    fill="#38bdf8"
                  />
                </svg>
                <span className="text-[8px] font-mono text-slate-400 leading-none">
                  {Math.hypot(hud.gForce[0], hud.gForce[1]).toFixed(1)}G
                </span>
              </div>

              <div className="flex flex-col items-center leading-none border-l border-white/15 pl-3">
                <span className="text-[9px] font-mono uppercase text-slate-400">
                  {hud.transmission === 'manual' ? 'MAN' : 'AUTO'}
                </span>
                <span className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold text-amber-400 tabular-nums">
                  {hud.gear}
                </span>
              </div>
            </div>

            {/* Nitro boost gauge */}
            <div className="mt-2">
              <div className="flex items-center justify-between text-[10px] font-medium mb-1">
                <span className={hud.isBoosting ? 'text-sky-300' : hud.isDrifting ? 'text-amber-300' : 'text-slate-400'}>
                  {hud.isBoosting ? 'Nitro Active' : hud.isDrifting ? 'Charging' : 'Nitro'}
                </span>
                <span className="font-mono text-slate-300 tabular-nums">{hud.nitro}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-75"
                  style={{
                    width: `${hud.nitro}%`,
                    backgroundColor: hud.isBoosting
                      ? '#38bdf8'
                      : hud.isDrifting
                        ? '#f59e0b'
                        : '#0ea5e9',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
