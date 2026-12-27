import { useRef, useState } from 'react';
import { ArrowLeft, Camera, Compass, Download, Gauge, Play, RotateCcw, Sparkles, Wrench, X } from 'lucide-react';
import {
  CAR_SPECS,
  GARAGE_PAINT_SWATCHES,
  RIM_FINISH_OPTIONS,
  type CarModelId,
  type CarUpgrades,
  type GarageConfig,
  type RimFinishId,
} from '../game/types';

interface GaragePanelProps {
  config: GarageConfig;
  fallbackModel: CarModelId;
  onChangeConfig: (next: GarageConfig) => void;
  onOrbit: (deltaYaw: number, deltaPitch: number, deltaZoom: number) => void;
  onCaptureSnapshot: () => string | null;
  onClose: () => void;
  onDriveRace: () => void;
  onDriveFreeRoam: () => void;
}

const UPGRADE_ROWS: Array<{
  key: keyof CarUpgrades;
  label: string;
  effect: string;
}> = [
  { key: 'engine', label: 'Engine Tune', effect: 'Top speed & pull' },
  { key: 'aero', label: 'Aero Package', effect: 'Cornering grip' },
  { key: 'turbo', label: 'Twin Turbo', effect: 'Boost & recharge' },
  { key: 'suspension', label: 'Coilover Rig', effect: 'Turn sharpness' },
];

export function GaragePanel({
  config,
  fallbackModel,
  onChangeConfig,
  onOrbit,
  onCaptureSnapshot,
  onClose,
  onDriveRace,
  onDriveFreeRoam,
}: GaragePanelProps) {
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const activeModel: CarModelId = config.modelOverride ?? fallbackModel;
  const spec = CAR_SPECS.find((c) => c.id === activeModel) ?? CAR_SPECS[0];
  const upg = config.upgrades[activeModel] ?? { engine: 0, aero: 0, turbo: 0, suspension: 0 };

  const effectiveTopSpeed = spec.topSpeedBase + upg.engine * 12 + upg.turbo * 5;
  const effectiveAccel = Math.min(100, spec.accelScore + upg.engine * 2 + upg.turbo * 2);
  const effectiveHandling = Math.min(100, spec.handlingScore + upg.aero * 2 + upg.suspension * 2);
  const activePaint = config.paintHex ?? spec.defaultPaint;

  const handleCaptureShot = () => {
    setSnapshotError(null);
    const url = onCaptureSnapshot();
    if (!url) {
      setSnapshotError('Unable to capture showroom photo from this graphics context.');
      return;
    }
    setSnapshotUrl(url);
  };

  const selectModel = (model: CarModelId) => {
    const nextSpec = CAR_SPECS.find((c) => c.id === model);
    onChangeConfig({
      ...config,
      modelOverride: model,
      paintHex: nextSpec?.defaultPaint ?? config.paintHex,
      accentHex: nextSpec?.defaultAccent ?? config.accentHex,
    });
  };

  const selectPaint = (hex: string) => {
    onChangeConfig({ ...config, paintHex: hex });
  };

  const selectRim = (rimFinish: RimFinishId) => {
    onChangeConfig({ ...config, rimFinish });
  };

  const setUpgradeLevel = (key: keyof CarUpgrades, lvl: number) => {
    onChangeConfig({
      ...config,
      upgrades: {
        ...config.upgrades,
        [activeModel]: {
          ...upg,
          [key]: lvl,
        },
      },
    });
  };

  const resetCurrent = () => {
    onChangeConfig({
      ...config,
      paintHex: spec.defaultPaint,
      accentHex: spec.defaultAccent,
      rimFinish: activeModel === 'gemini' ? 'cyan' : activeModel === 'gle' ? 'chrome' : 'gold',
      upgrades: {
        ...config.upgrades,
        [activeModel]: { engine: 0, aero: 0, turbo: 0, suspension: 0 },
      },
    });
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
      {/* Interactive invisible orbit surface covering the clear center showroom */}
      <div
        className="pointer-events-auto absolute inset-0 cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current.x = e.clientX;
          dragRef.current.y = e.clientY;
          onOrbit(-dx * 0.0085, dy * 0.006, 0);
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          onOrbit(0, 0, Math.sign(e.deltaY) * 0.65);
        }}
        aria-label="Drag to orbit around vehicle"
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="hud-surface-strong hover:bg-white/15 active:scale-95 transition-all h-10 px-3.5 rounded-lg flex items-center gap-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-400 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5" />
              <span>Apex Garage</span>
            </div>
            <h2 className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold italic text-white leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
              {spec.name}
            </h2>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-xs text-white/70 hud-surface rounded-lg px-3 py-1.5">
          <span>Drag to rotate</span>
          <span aria-hidden="true">·</span>
          <span>Scroll to zoom</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
          <button
            type="button"
            onClick={handleCaptureShot}
            className="h-10 px-3 sm:px-3.5 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/50 text-xs font-semibold text-indigo-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title="Capture a crisp showroom snapshot of this vehicle"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-300" />
            <span>Studio Shot</span>
          </button>
          <button
            type="button"
            onClick={resetCurrent}
            className="hud-surface hover:bg-white/15 active:scale-95 transition-all h-10 px-3 rounded-lg flex items-center gap-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
            title="Reset paint and upgrades"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Stock</span>
          </button>
          <button
            type="button"
            onClick={onDriveFreeRoam}
            className="h-10 px-3 sm:px-4 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Roam</span>
          </button>
          <button
            type="button"
            onClick={onDriveRace}
            className="h-10 px-4 sm:px-5 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-sm font-[var(--font-display)] font-bold italic text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Race</span>
          </button>
        </div>
      </div>

      {/* Inline capture error banner if snapshot fails */}
      {snapshotError && !snapshotUrl && (
        <div className="relative z-10 mx-auto mt-2 pointer-events-auto hud-surface-strong border border-red-400/45 rounded-lg px-4 py-2 flex items-center gap-3 text-xs text-red-200 max-w-lg">
          <span className="truncate">{snapshotError}</span>
          <button
            type="button"
            onClick={() => setSnapshotError(null)}
            className="text-red-200/80 hover:text-white shrink-0"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Left & Right Showroom Drawers — Center 3D Car stays fully open */}
      <div className="relative z-10 flex items-end justify-between gap-2.5 sm:gap-4 mt-auto">
        {/* Left Drawer: Vehicle List + Live Spec Bars */}
        <div className="pointer-events-auto hud-surface-strong rounded-xl p-2.5 sm:p-3.5 w-[270px] max-w-[47vw] max-h-[54vh] sm:max-h-[70vh] overflow-y-auto flex flex-col gap-2.5 sm:gap-3">
          <div className="flex flex-col gap-1">
            {CAR_SPECS.map((car) => {
              const selected = car.id === activeModel;
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => selectModel(car.id)}
                  className={`w-full px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                    selected
                      ? 'bg-white text-slate-950'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <div className="flex flex-col leading-tight min-w-0">
                    <span className="text-xs font-bold truncate flex items-center gap-1">
                      {car.id === 'gemini' && (
                        <Sparkles className={`w-3 h-3 shrink-0 ${selected ? 'text-indigo-600' : 'text-cyan-400'}`} />
                      )}
                      {car.name}
                    </span>
                    <span className={`text-[10px] truncate ${selected ? 'text-slate-600' : 'text-slate-400'}`}>
                      {car.tagline}
                    </span>
                  </div>
                  <span className={`text-[10px] font-mono tabular-nums shrink-0 ${selected ? 'text-slate-700 font-semibold' : 'text-slate-400'}`}>
                    {car.topSpeedBase}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-2.5 border-t border-white/10 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 flex items-center gap-1">
                <Gauge className="w-3 h-3" />
                Top Speed
              </span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {effectiveTopSpeed} km/h
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {[
                { label: 'Acceleration', val: effectiveAccel, color: 'bg-amber-400' },
                { label: 'Handling', val: effectiveHandling, color: 'bg-emerald-400' },
              ].map((stat) => (
                <div key={stat.label} className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{stat.label}</span>
                    <span className="font-mono text-slate-200 tabular-nums">{stat.val}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${stat.color}`}
                      style={{ width: `${stat.val}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 pt-1">
              <span>{spec.drive}</span>
              <span className="font-mono tabular-nums">{spec.weightKg} kg</span>
            </div>
          </div>
        </div>

        {/* Right Drawer: Paint, Wheel Finish & Live Performance Upgrades */}
        <div className="pointer-events-auto hud-surface-strong rounded-xl p-2.5 sm:p-3.5 w-[285px] max-w-[47vw] max-h-[54vh] sm:max-h-[70vh] overflow-y-auto flex flex-col gap-2.5 sm:gap-3">
          <div>
            <div className="text-[11px] font-medium text-slate-400 mb-2">Body Paint</div>
            <div className="flex flex-wrap gap-2">
              {GARAGE_PAINT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => selectPaint(sw.hex)}
                  title={sw.name}
                  aria-label={`Paint ${sw.name}`}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    activePaint.toLowerCase() === sw.hex.toLowerCase()
                      ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#0a0e15]'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/10">
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">Wheel Finish</div>
            <div className="flex flex-wrap gap-1.5">
              {RIM_FINISH_OPTIONS.map((rim) => (
                <button
                  key={rim.id}
                  type="button"
                  onClick={() => selectRim(rim.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    config.rimFinish === rim.id
                      ? 'bg-white text-slate-950'
                      : 'bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/30 shrink-0"
                    style={{ backgroundColor: rim.hex }}
                    aria-hidden="true"
                  />
                  <span>{rim.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/10 flex flex-col gap-2">
            <div className="text-[11px] font-medium text-slate-400">Performance Upgrades</div>
            {UPGRADE_ROWS.map((row) => {
              const lvl = upg[row.key];
              return (
                <div key={row.key} className="flex items-center justify-between gap-2">
                  <div className="flex flex-col leading-tight min-w-0">
                    <span className="text-[11px] font-semibold text-white truncate">{row.label}</span>
                    <span className="text-[10px] text-slate-400 truncate">{row.effect}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {[1, 2, 3].map((step) => {
                      const active = lvl >= step;
                      return (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setUpgradeLevel(row.key, lvl === step ? step - 1 : step)}
                          aria-label={`Set ${row.label} level ${step}`}
                          className={`w-6 h-4 rounded transition-colors ${
                            active
                              ? 'bg-amber-400 hover:bg-amber-300'
                              : 'bg-white/12 hover:bg-white/25'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live 3D Showroom Studio Snapshot Preview Overlay */}
      {snapshotUrl && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-4 sm:p-8">
          <div className="hud-surface-strong rounded-2xl overflow-hidden max-w-4xl w-full shadow-2xl border border-white/15 flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-4 h-4 text-cyan-300 shrink-0" />
                <span className="font-[var(--font-display)] text-lg font-bold italic text-white truncate">
                  {spec.name} · Studio Shot
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={snapshotUrl}
                  download={`${spec.id}-showroom.png`}
                  className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-xs font-semibold text-emerald-100 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={handleCaptureShot}
                  className="h-8 px-3 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/45 text-xs font-semibold text-indigo-100 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSnapshotUrl(null)}
                  className="h-8 w-8 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center"
                  aria-label="Close studio snapshot preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="relative aspect-video bg-[#080c12]">
              <img
                src={snapshotUrl}
                alt={`Studio showroom snapshot of ${spec.name}`}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
