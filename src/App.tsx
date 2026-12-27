import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CloudRain,
  Compass,
  Copy,
  Flag,
  Lock,
  Music2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Smartphone,
  Sparkles,
  Sun,
  Sunset,
  Trophy,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { GaragePanel } from './components/GaragePanel';
import { LoadingScreen } from './components/LoadingScreen';
import { RaceHud, formatRaceTime } from './components/RaceHud';
import { RacingEngine } from './game/engine';
import { MultiplayerClient } from './game/multiplayer';
import { SOUNDTRACK_LIST, SoundtrackPlayer, type SoundtrackInfo } from './game/soundtrack';
import { loadGarageConfig, loadRecords, saveGarageConfig } from './game/storage';
import {
  STORY_CHAPTERS,
  isChapterUnlocked,
  loadStoryProgress,
  type StoryChapter,
  type StoryProgress,
} from './game/story';
import { TRACK_LIST } from './game/tracks';
import {
  CAR_LIVERIES,
  CAR_SPECS,
  type CameraMode,
  type ControlState,
  type DriveAssistConfig,
  type GarageConfig,
  type HandlingPreset,
  type HudSnapshot,
  type MinimapPoint,
  type QualityPreset,
  type RecordsMap,
  type RoomStatePayload,
  type RoomSummary,
  type TimeOfDay,
  type TrackId,
  type TransmissionMode,
  type WeatherMode,
} from './game/types';

const HANDLING_OPTIONS: Array<{ id: HandlingPreset; label: string }> = [
  { id: 'arcade', label: 'Arcade' },
  { id: 'sport', label: 'Sport' },
  { id: 'sim', label: 'Sim' },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const radioRef = useRef<SoundtrackPlayer | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [minimapPoints, setMinimapPoints] = useState<MinimapPoint[]>([]);
  const [trackId, setTrackId] = useState<TrackId>('coastal');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('golden');
  const [liveryId, setLiveryId] = useState<string>(CAR_LIVERIES[0].id);
  const [handlingPreset, setHandlingPreset] = useState<HandlingPreset>('sport');
  const [transmission, setTransmission] = useState<TransmissionMode>('auto');
  const [steerSensitivity, setSteerSensitivity] = useState<number>(1.0);
  const [weather, setWeather] = useState<WeatherMode>('clear');
  const [quality, setQuality] = useState<QualityPreset>('auto');
  const [assists, setAssists] = useState<DriveAssistConfig>({
    racingLine: true,
    abs: true,
    tcs: true,
    brakeAssist: false,
    stabilityAssist: true,
  });
  const [records, setRecords] = useState<RecordsMap>(() => loadRecords());

  // Story mode state
  const [showStoryModal, setShowStoryModal] = useState(false);
  const [selectedChapter, setSelectedChapter] = useState<StoryChapter | null>(null);
  const [storyProgress, setStoryProgress] = useState<StoryProgress>(() => loadStoryProgress());

  // Garage customization state
  const [showGarage, setShowGarage] = useState(false);
  const [garageConfig, setGarageConfig] = useState<GarageConfig>(() => loadGarageConfig());

  // Radio soundtrack state
  const [radioTrackId, setRadioTrackId] = useState<SoundtrackInfo['id']>('whisper');
  const [radioPlaying, setRadioPlaying] = useState(false);

  // Multiplayer state
  const [showLobby, setShowLobby] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState<string>(() => {
    try {
      return localStorage.getItem('apex_driver_name') || 'Driver';
    } catch {
      return 'Driver';
    }
  });
  const [joinCode, setJoinCode] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [room, setRoom] = useState<RoomStatePayload | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const myPlayerIdRef = useRef<string | null>(null);
  useEffect(() => {
    myPlayerIdRef.current = myPlayerId;
  }, [myPlayerId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const radio = new SoundtrackPlayer();
    radioRef.current = radio;

    const mp = new MultiplayerClient({
      onWelcome: (id) => setMyPlayerId(id),
      onStatusChange: (ok) => setWsConnected(ok),
      onRoomsList: (list) => setRooms(list),
      onRoomState: (r) => {
        setRoom(r);
        setMpError(null);
        setTrackId(r.trackId);
        setTimeOfDay(r.timeOfDay);
        if (r.status === 'lobby') {
          setShowLobby(true);
          engineRef.current?.setLobbyPreview('lobby');
        }
      },
      onRoomLeft: () => {
        setRoom(null);
        setMpError(null);
      },
      onRoomError: (message) => setMpError(message),
      onRaceCountdown: (goAtMs, r) => {
        setRoom(r);
        setShowLobby(false);
        const pid = myPlayerIdRef.current;
        if (pid) {
          engineRef.current?.startMultiplayerRace(r, pid, goAtMs);
        }
      },
      onRemoteTelemetry: (pid, packet) => {
        engineRef.current?.applyRemoteTelemetry(pid, packet);
      },
    });
    mpRef.current = mp;

    const engine = new RacingEngine(
      container,
      (snapshot) => {
        setHud(snapshot);
        radio.setMuted(snapshot.muted);
        if (snapshot.phase === 'finished') {
          setRecords(loadRecords());
          setStoryProgress(loadStoryProgress());
        }
      },
      (points) => setMinimapPoints(points),
      (packet) => mp.sendTelemetry(packet),
    );
    engineRef.current = engine;

    return () => {
      radio.dispose();
      radioRef.current = null;
      mp.disconnect();
      mpRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const persistName = useCallback((name: string) => {
    setDriverName(name);
    try {
      localStorage.setItem('apex_driver_name', name);
    } catch {
      // ignore
    }
  }, []);

  const handleLoadingComplete = useCallback(() => {
    setIsLoading(false);
  }, []);

  const handleSelectTrack = useCallback((id: TrackId) => {
    setTrackId(id);
    engineRef.current?.updateConfig({ trackId: id });
  }, []);

  const handleSelectTime = useCallback((mood: TimeOfDay) => {
    setTimeOfDay(mood);
    engineRef.current?.updateConfig({ timeOfDay: mood });
  }, []);

  const handleSelectLivery = useCallback((id: string) => {
    setLiveryId(id);
    setGarageConfig((prev) => {
      const next: GarageConfig = {
        ...prev,
        modelOverride: null,
        paintHex: null,
        accentHex: null,
      };
      saveGarageConfig(next);
      engineRef.current?.updateGarageConfig(next);
      return next;
    });
    engineRef.current?.updateConfig({ liveryId: id });
  }, []);

  const handleChangeGarageConfig = useCallback((next: GarageConfig) => {
    setGarageConfig(next);
    saveGarageConfig(next);
    engineRef.current?.updateGarageConfig(next);
  }, []);

  const handleOpenGarage = useCallback(() => {
    setShowLobby(false);
    setShowStoryModal(false);
    setShowGarage(true);
    engineRef.current?.setGarageMode(true);
  }, []);

  const handleCloseGarage = useCallback(() => {
    setShowGarage(false);
    engineRef.current?.setGarageMode(false);
  }, []);

  const handleSelectHandling = useCallback((preset: HandlingPreset) => {
    setHandlingPreset(preset);
    engineRef.current?.updateConfig({ handlingPreset: preset });
  }, []);

  const handleSelectTransmission = useCallback((mode: TransmissionMode) => {
    setTransmission(mode);
    engineRef.current?.updateConfig({ transmission: mode });
  }, []);

  const handleChangeSteerSensitivity = useCallback((value: number) => {
    setSteerSensitivity(value);
    engineRef.current?.updateConfig({ steerSensitivity: value });
  }, []);

  const handleSelectWeather = useCallback((mode: WeatherMode) => {
    setWeather(mode);
    engineRef.current?.updateConfig({ weather: mode });
  }, []);

  const handleSelectQuality = useCallback((preset: QualityPreset) => {
    setQuality(preset);
    engineRef.current?.updateConfig({ quality: preset });
  }, []);

  const handleToggleAssist = useCallback((key: keyof DriveAssistConfig) => {
    setAssists((prev) => {
      const nextVal = !prev[key];
      engineRef.current?.updateAssists({ [key]: nextVal });
      return { ...prev, [key]: nextVal };
    });
  }, []);

  const handleToggleRacingLine = useCallback(() => {
    setAssists((prev) => {
      const nextVal = !prev.racingLine;
      engineRef.current?.updateAssists({ racingLine: nextVal });
      return { ...prev, racingLine: nextVal };
    });
  }, []);

  const handleSelectRadioTrack = useCallback((id: SoundtrackInfo['id'], autoPlay = true) => {
    setRadioTrackId(id);
    radioRef.current?.setTrack(id, autoPlay);
    if (autoPlay) setRadioPlaying(true);
  }, []);

  const handleToggleRadioPlay = useCallback(() => {
    const playing = radioRef.current?.togglePlay() ?? false;
    setRadioPlaying(playing);
  }, []);

  const handleNextRadioTrack = useCallback(() => {
    const next = radioRef.current?.nextTrack() ?? 'whisper';
    setRadioTrackId(next);
  }, []);

  const handleStartSoloRace = useCallback(() => {
    setShowLobby(false);
    setShowStoryModal(false);
    setShowGarage(false);
    setSelectedChapter(null);
    engineRef.current?.startSoloRace();
  }, []);

  const handleStartFreeRoam = useCallback(() => {
    setShowLobby(false);
    setShowStoryModal(false);
    setShowGarage(false);
    setSelectedChapter(null);
    engineRef.current?.startFreeRoam();
  }, []);

  const handleGarageDriveRace = useCallback(() => {
    setShowGarage(false);
    engineRef.current?.setGarageMode(false);
    engineRef.current?.startSoloRace();
  }, []);

  const handleGarageDriveFreeRoam = useCallback(() => {
    setShowGarage(false);
    engineRef.current?.setGarageMode(false);
    engineRef.current?.startFreeRoam();
  }, []);

  const handleOpenStory = useCallback(() => {
    setShowGarage(false);
    setStoryProgress(loadStoryProgress());
    setSelectedChapter(null);
    setShowStoryModal(true);
  }, []);

  const handleStartStoryChapter = useCallback((chapter: StoryChapter) => {
    setShowLobby(false);
    setShowStoryModal(false);
    setShowGarage(false);
    setSelectedChapter(null);
    setTrackId(chapter.trackId);
    setTimeOfDay(chapter.timeOfDay);
    engineRef.current?.startStoryChapter(chapter);
  }, []);

  const handleOpenMultiplayer = useCallback(() => {
    setShowGarage(false);
    setShowLobby(true);
    setMpError(null);
    mpRef.current?.connect();
    mpRef.current?.requestRooms();
    engineRef.current?.setLobbyPreview('lobby');
  }, []);

  const handleCloseLobby = useCallback(() => {
    setShowLobby(false);
    setMpError(null);
    if (!room) {
      engineRef.current?.setLobbyPreview('menu');
    }
  }, [room]);

  const handleCreateRoom = useCallback(() => {
    setMpError(null);
    mpRef.current?.createRoom(driverName.trim() || 'Driver', liveryId, trackId, timeOfDay);
  }, [driverName, liveryId, trackId, timeOfDay]);

  const handleJoinRoom = useCallback(
    (codeToJoin?: string) => {
      const code = (codeToJoin ?? joinCode).trim().toUpperCase();
      if (!code) {
        setMpError('Enter a 4-character room code.');
        return;
      }
      setMpError(null);
      mpRef.current?.joinRoom(code, driverName.trim() || 'Driver', liveryId);
    },
    [joinCode, driverName, liveryId],
  );

  const handleLeaveRoom = useCallback(() => {
    mpRef.current?.leaveRoom();
    setRoom(null);
    setShowLobby(false);
    engineRef.current?.returnToMenu();
  }, []);

  const handleCopyCode = useCallback(() => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  }, [room]);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleReturnMenu = useCallback(() => {
    setRecords(loadRecords());
    if (room) {
      mpRef.current?.leaveRoom();
      setRoom(null);
    }
    setShowLobby(false);
    engineRef.current?.returnToMenu();
  }, [room]);

  const phase = hud?.phase ?? 'menu';
  const activeTrack = TRACK_LIST.find((t) => t.id === trackId) ?? TRACK_LIST[0];
  const activeLivery = CAR_LIVERIES.find((l) => l.id === liveryId) ?? CAR_LIVERIES[0];
  const activeGarageSpec = garageConfig.modelOverride
    ? CAR_SPECS.find((c) => c.id === garageConfig.modelOverride) ?? null
    : null;
  const displayVehicleName = activeGarageSpec?.name ?? activeLivery.name;
  const displayVehicleModel = activeGarageSpec?.id ?? activeLivery.model;
  const activeRadio = SOUNDTRACK_LIST.find((t) => t.id === radioTrackId) ?? SOUNDTRACK_LIST[0];
  const playerStanding = hud?.standings.find((s) => s.isPlayer);
  const trackRecord = records[trackId];
  const isHost = Boolean(room && myPlayerId && room.players.some((p) => p.id === myPlayerId && p.isHost));
  const finishedStoryChapter = hud?.storyResult
    ? STORY_CHAPTERS.find((c) => c.id === hud.storyResult?.chapterId) ?? null
    : null;
  const nextStoryChapter = finishedStoryChapter
    ? STORY_CHAPTERS.find((c) => c.number === finishedStoryChapter.number + 1) ?? null
    : null;

  const handleReturnLobby = useCallback(() => {
    if (room && isHost) {
      mpRef.current?.returnToLobby();
      setShowLobby(true);
    } else if (room) {
      setShowLobby(true);
      engineRef.current?.setLobbyPreview('lobby');
    }
  }, [room, isHost]);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleSelectCamera = useCallback((mode: CameraMode) => {
    engineRef.current?.setCameraMode(mode);
  }, []);

  const handleSetRearView = useCallback((active: boolean) => {
    engineRef.current?.setRearView(active);
  }, []);

  const handleShiftGear = useCallback((delta: -1 | 1) => {
    engineRef.current?.shiftGear(delta);
  }, []);

  const handleResetToTrack = useCallback(() => {
    engineRef.current?.resetPlayerToTrack();
  }, []);

  const handleSkipIntro = useCallback(() => {
    engineRef.current?.skipIntro();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleSetControl = useCallback((key: keyof ControlState, value: boolean | number) => {
    engineRef.current?.setControl(key, value);
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0f16] text-white">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Initial Animated Loading Screen with Credits to Mason */}
      {isLoading && (
        <LoadingScreen
          trackName={activeTrack.name}
          carName={activeLivery.name}
          onComplete={handleLoadingComplete}
        />
      )}

      {/* Menu screen — unobstructed center 3D scene showing hypercar, lake reflections, caustics & god rays */}
      {!isLoading && phase === 'menu' && !showLobby && !showStoryModal && !showGarage && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-[var(--font-display)] text-4xl sm:text-5xl font-bold italic tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.65)]">
                Apex Circuit
              </h1>
              <p className="mt-1 text-sm text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)] flex items-center gap-2">
                <span>{activeTrack.name}</span>
                <span aria-hidden="true">·</span>
                <span>{activeTrack.lengthLabel}</span>
                <span aria-hidden="true">·</span>
                <span>3 Laps</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300/90">By Mason</span>
              </p>
            </div>

            {trackRecord.bestLapMs !== null && (
              <div className="hud-surface rounded-lg px-4 py-2 text-right">
                <div className="text-[11px] font-medium text-slate-400">Personal Best</div>
                <div className="font-mono text-lg font-semibold text-white tabular-nums">
                  {formatRaceTime(trackRecord.bestLapMs)}
                </div>
                {trackRecord.wins > 0 && (
                  <div className="text-[11px] text-amber-400 tabular-nums">
                    {trackRecord.wins} {trackRecord.wins === 1 ? 'Win' : 'Wins'}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pointer-events-auto mx-auto w-full max-w-[1140px] hud-surface-strong rounded-xl p-4 sm:p-5 shadow-2xl flex flex-col gap-3.5">
            {/* Row 1: Circuit, Lighting, Car Paint, Primary Actions */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
              <div className="flex flex-wrap items-center gap-4 sm:gap-5">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Circuit</span>
                  <div className="flex items-center gap-1 p-1 bg-white/8 rounded-lg">
                    {TRACK_LIST.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectTrack(t.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          t.id === trackId
                            ? 'bg-white text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Lighting</span>
                  <div className="flex items-center gap-1 p-1 bg-white/8 rounded-lg">
                    <button
                      type="button"
                      onClick={() => handleSelectTime('golden')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        timeOfDay === 'golden'
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      Golden Hour
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTime('twilight')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        timeOfDay === 'twilight'
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Sunset className="w-3.5 h-3.5" />
                      Twilight
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Weather</span>
                  <div className="flex items-center gap-1 p-1 bg-white/8 rounded-lg">
                    <button
                      type="button"
                      onClick={() => handleSelectWeather('clear')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        weather === 'clear'
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectWeather('rain')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        weather === 'rain'
                          ? 'bg-sky-300 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <CloudRain className="w-3.5 h-3.5" />
                      Rain
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-slate-400">Vehicle</span>
                    <span className="text-[11px] font-semibold text-white/90 whitespace-nowrap">
                      {displayVehicleName}
                      {displayVehicleModel === 'gle' ? ' · SUV' : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 py-1 flex-wrap">
                    {CAR_LIVERIES.map((liv) => (
                      <button
                        key={liv.id}
                        type="button"
                        onClick={() => handleSelectLivery(liv.id)}
                        aria-label={`Select ${liv.name}`}
                        title={liv.model === 'gle' ? `${liv.name} (Mercedes-AMG SUV)` : liv.name}
                        className={`relative w-7 h-7 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          liv.id === liveryId
                            ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#0a0e15]'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: liv.hex,
                          boxShadow: liv.model === 'gle' ? 'inset 0 0 0 2px rgba(255,255,255,0.45)' : undefined,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenGarage}
                  className="h-12 px-4 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 font-semibold text-sm text-cyan-200 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                >
                  <Wrench className="w-4 h-4" />
                  Garage
                </button>
                <button
                  type="button"
                  onClick={handleStartFreeRoam}
                  className="h-12 px-4 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 font-semibold text-sm text-emerald-200 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  <Compass className="w-4 h-4" />
                  Free Roam
                </button>
                <button
                  type="button"
                  onClick={handleOpenStory}
                  className="h-12 px-4 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 font-semibold text-sm text-amber-200 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <BookOpen className="w-4 h-4" />
                  Story
                </button>
                <button
                  type="button"
                  onClick={handleOpenMultiplayer}
                  className="h-12 px-4 rounded-lg bg-white/10 hover:bg-white/16 border border-white/15 font-semibold text-sm text-white flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Users className="w-4 h-4" />
                  Multiplayer
                </button>
                <button
                  type="button"
                  onClick={handleStartSoloRace}
                  className="h-12 px-6 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] active:scale-[0.98] transition-all font-[var(--font-display)] text-lg font-bold italic tracking-wide text-white flex items-center justify-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Start Race
                </button>
              </div>
            </div>

            {/* Row 2: Handling Tuning, Gearbox, Sensitivity & Radio Station */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-400">Handling</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    {HANDLING_OPTIONS.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => handleSelectHandling(h.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          handlingPreset === h.id
                            ? 'bg-white text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-400">Gearbox</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    <button
                      type="button"
                      onClick={() => handleSelectTransmission('auto')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        transmission === 'auto'
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTransmission('manual')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        transmission === 'manual'
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
                  <span className="whitespace-nowrap">Steer</span>
                  <input
                    type="range"
                    min={0.6}
                    max={1.5}
                    step={0.05}
                    value={steerSensitivity}
                    onChange={(e) => handleChangeSteerSensitivity(Number(e.target.value))}
                    className="w-20 accent-amber-400"
                  />
                  <span className="font-mono text-slate-200 w-8 tabular-nums">
                    {steerSensitivity.toFixed(2)}
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-400">Definition</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'ultra', label: 'Ultra DLSS' },
                        { id: 'mobile', label: 'Mobile' },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handleSelectQuality(q.id)}
                        className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                          quality === q.id
                            ? 'bg-white text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {q.id === 'ultra' && <Sparkles className="w-3 h-3" />}
                        {q.id === 'mobile' && <Smartphone className="w-3 h-3" />}
                        <span>{q.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Radio station selector */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <Music2 className={`w-3.5 h-3.5 shrink-0 ${radioPlaying ? 'text-amber-400' : 'text-slate-400'}`} />
                <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                  {SOUNDTRACK_LIST.map((trk) => (
                    <button
                      key={trk.id}
                      type="button"
                      onClick={() => handleSelectRadioTrack(trk.id, true)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        radioTrackId === trk.id
                          ? radioPlaying
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {trk.title}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleToggleRadioPlay}
                  aria-label={radioPlaying ? 'Pause radio' : 'Play radio'}
                  className="h-7 w-7 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
                >
                  {radioPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                </button>
              </div>
            </div>

            {/* Row 3: AI Assistive Driving Aids (Never Autopilot) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400 mr-1 whitespace-nowrap">
                  Driver Aids
                </span>
                {(
                  [
                    { key: 'racingLine', label: 'Racing Line' },
                    { key: 'abs', label: 'ABS' },
                    { key: 'tcs', label: 'TCS' },
                    { key: 'stabilityAssist', label: 'Stability' },
                    { key: 'brakeAssist', label: 'Brake Assist' },
                  ] as const
                ).map((item) => {
                  const on = assists[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleToggleAssist(item.key)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                        on
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] text-slate-400 whitespace-nowrap">
                Assistive only · Full steering & pedal control
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Interactive 3D Garage Showroom & Vehicle Tuning */}
      {!isLoading && phase === 'menu' && showGarage && (
        <GaragePanel
          config={garageConfig}
          fallbackModel={activeLivery.model}
          onChangeConfig={handleChangeGarageConfig}
          onOrbit={(dy, dp, dz) => engineRef.current?.orbitGarage(dy, dp, dz)}
          onCaptureSnapshot={() => engineRef.current?.captureGarageSnapshot() ?? null}
          onClose={handleCloseGarage}
          onDriveRace={handleGarageDriveRace}
          onDriveFreeRoam={handleGarageDriveFreeRoam}
        />
      )}

      {/* Story Mode — Apex Chronicles Chapter Select & Pre-Race Rival Briefing */}
      {!isLoading && showStoryModal && phase === 'menu' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4">
          <div className="hud-surface-strong rounded-xl p-6 w-full max-w-2xl shadow-2xl">
            <div className="flex items-start justify-between border-b border-white/12 pb-3.5">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-400">
                  Story Mode
                </div>
                <h2 className="font-[var(--font-display)] text-3xl font-bold italic text-white">
                  Apex Chronicles
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowStoryModal(false);
                  setSelectedChapter(null);
                }}
                className="h-9 px-3 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white flex items-center gap-1 text-xs font-medium transition-colors"
              >
                <X className="w-4 h-4" />
                Close
              </button>
            </div>

            {!selectedChapter ? (
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STORY_CHAPTERS.map((ch) => {
                  const unlocked = isChapterUnlocked(ch.number, storyProgress);
                  const completed = storyProgress.completedIds.includes(ch.id);
                  const bestPos = storyProgress.bestPositions[ch.id];
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => setSelectedChapter(ch)}
                      className={`text-left rounded-lg p-4 border transition-all flex flex-col justify-between gap-2.5 ${
                        unlocked
                          ? 'bg-white/6 hover:bg-white/12 border-white/15 cursor-pointer'
                          : 'bg-white/3 border-white/8 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-400">
                            Chapter {ch.number}
                          </div>
                          <div className="font-[var(--font-display)] text-lg font-bold italic text-white leading-snug">
                            {ch.title}
                          </div>
                          <div className="text-[11px] text-slate-400">{ch.subtitle}</div>
                        </div>
                        {completed ? (
                          <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : !unlocked ? (
                          <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-white/10">
                        <span className="text-slate-200 font-medium">{ch.objectiveLabel}</span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {bestPos !== undefined ? `Best P${bestPos}` : `${ch.totalLaps} Laps`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                <div className="rounded-lg bg-white/6 border border-white/12 p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-400">
                        Chapter {selectedChapter.number} Briefing
                      </div>
                      <h3 className="font-[var(--font-display)] text-2xl font-bold italic text-white">
                        {selectedChapter.title}
                      </h3>
                    </div>
                    <div className="text-right text-[11px] text-slate-300">
                      <div className="font-semibold text-white">
                        {TRACK_LIST.find((t) => t.id === selectedChapter.trackId)?.name}
                      </div>
                      <div className="capitalize">
                        {selectedChapter.timeOfDay} · {selectedChapter.totalLaps} Laps
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-200 leading-relaxed italic">
                    &ldquo;{selectedChapter.briefingQuote}&rdquo;
                  </p>

                  <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-white/10 text-xs">
                    <span className="flex items-center gap-1.5 text-white">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: selectedChapter.rivalColor }}
                        aria-hidden="true"
                      />
                      Rival: <strong className="font-semibold">{selectedChapter.rivalName}</strong>
                    </span>
                    <span className="text-amber-300 font-semibold">
                      Goal: {selectedChapter.objectiveLabel}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedChapter(null)}
                    className="h-11 px-5 rounded-lg border border-white/15 hover:bg-white/10 text-sm font-medium text-slate-200 transition-colors"
                  >
                    Back to Chapters
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartStoryChapter(selectedChapter)}
                    className="h-11 px-7 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] font-[var(--font-display)] text-base font-bold italic tracking-wide text-white flex items-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Start Chapter {selectedChapter.number}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Real-time WebSocket Multiplayer Browser & Room Lobby */}
      {!isLoading && showLobby && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-4">
          <div className="hud-surface-strong rounded-xl p-6 w-full max-w-xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/12 pb-3.5">
              <div>
                <h2 className="font-[var(--font-display)] text-2xl font-bold italic text-white">
                  {room ? `Room ${room.code}` : 'Multiplayer'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {room
                    ? `${room.players.length}/4 Drivers · ${TRACK_LIST.find((t) => t.id === room.trackId)?.name ?? ''}`
                    : wsConnected
                      ? 'Create a room or join with a code'
                      : 'Connecting to server...'}
                </p>
              </div>
              <button
                type="button"
                onClick={room ? handleLeaveRoom : handleCloseLobby}
                className="h-9 px-3 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white flex items-center gap-1 text-xs font-medium transition-colors"
                aria-label={room ? 'Leave room' : 'Close multiplayer'}
              >
                <X className="w-4 h-4" />
                {room ? 'Leave' : 'Close'}
              </button>
            </div>

            {mpError && (
              <div className="mt-3 rounded-lg bg-red-500/15 border border-red-500/35 px-3 py-2 text-xs text-red-200">
                {mpError}
              </div>
            )}

            {!room ? (
              <div className="mt-4 flex flex-col gap-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="mp-name" className="text-[11px] font-medium text-slate-400">
                      Driver Name
                    </label>
                    <input
                      id="mp-name"
                      type="text"
                      maxLength={16}
                      value={driverName}
                      onChange={(e) => persistName(e.target.value)}
                      placeholder="Your name"
                      className="h-10 rounded-lg bg-white/8 border border-white/15 px-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="mp-code" className="text-[11px] font-medium text-slate-400">
                      Join Room Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="mp-code"
                        type="text"
                        maxLength={4}
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="APX7"
                        className="h-10 w-full rounded-lg bg-white/8 border border-white/15 px-3 font-mono text-sm uppercase tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleJoinRoom()}
                        className="h-10 px-4 rounded-lg bg-white text-slate-950 hover:bg-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        Join
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-medium text-slate-400">Open Rooms</span>
                  <button
                    type="button"
                    onClick={handleCreateRoom}
                    className="h-9 px-4 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-semibold whitespace-nowrap transition-colors"
                  >
                    Create Room
                  </button>
                </div>

                {rooms.length === 0 ? (
                  <div className="rounded-lg bg-white/5 border border-white/10 py-6 text-center text-xs text-slate-400">
                    No open rooms yet. Create one to invite friends.
                  </div>
                ) : (
                  <div className="divide-y divide-white/8 max-h-48 overflow-y-auto">
                    {rooms.map((rm) => (
                      <div
                        key={rm.code}
                        className="flex items-center justify-between py-2.5 px-2 hover:bg-white/5 rounded-md"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-sm font-semibold text-amber-400">
                            {rm.code}
                          </span>
                          <div className="text-xs text-slate-300 truncate">
                            {rm.hostName} ·{' '}
                            {TRACK_LIST.find((t) => t.id === rm.trackId)?.name ?? rm.trackId} ·{' '}
                            <span className="tabular-nums">
                              {rm.playerCount}/{rm.maxPlayers}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={rm.status !== 'lobby' || rm.playerCount >= rm.maxPlayers}
                          onClick={() => handleJoinRoom(rm.code)}
                          className="h-8 px-3 rounded-md bg-white/12 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap transition-colors"
                        >
                          {rm.status === 'lobby' ? 'Join' : 'Racing'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                <div className="flex items-center justify-between rounded-lg bg-white/6 border border-white/12 px-4 py-2.5">
                  <div className="text-xs text-slate-300">
                    Share room code:{' '}
                    <span className="font-mono text-base font-bold tracking-widest text-white ml-1">
                      {room.code}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="h-8 px-3 rounded-md bg-white/12 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="divide-y divide-white/8">
                  {room.players.map((p) => {
                    const liv = CAR_LIVERIES.find((l) => l.id === p.liveryId) ?? CAR_LIVERIES[0];
                    const isMe = p.id === myPlayerId;
                    return (
                      <div key={p.id} className="flex items-center justify-between py-2.5 px-1">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: liv.hex }}
                            aria-hidden="true"
                          />
                          <span className={`text-sm ${isMe ? 'font-bold text-white' : 'text-slate-200'}`}>
                            {p.name}
                          </span>
                          <span className="text-xs text-slate-400">
                            {p.isHost ? 'Host' : `Grid P${p.slotIdx + 1}`}
                          </span>
                        </div>

                        {isMe ? (
                          <div className="flex items-center gap-1.5">
                            {CAR_LIVERIES.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setLiveryId(c.id);
                                  mpRef.current?.updateRoom({ liveryId: c.id });
                                }}
                                aria-label={`Pick ${c.name}`}
                                className={`w-5 h-5 rounded-full ${
                                  p.liveryId === c.id ? 'ring-2 ring-white ring-offset-1 ring-offset-[#0a0e15]' : 'opacity-70 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: c.hex }}
                              />
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{liv.name}</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isHost && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                    <div className="flex items-center gap-1 p-1 bg-white/8 rounded-lg">
                      {TRACK_LIST.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => mpRef.current?.updateRoom({ trackId: t.id })}
                          className={`px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                            room.trackId === t.id ? 'bg-white text-slate-950' : 'text-slate-300'
                          }`}
                        >
                          {t.name}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          mpRef.current?.updateRoom({
                            timeOfDay: room.timeOfDay === 'golden' ? 'twilight' : 'golden',
                          })
                        }
                        className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/16 text-xs font-medium text-white flex items-center gap-1.5"
                      >
                        {room.timeOfDay === 'golden' ? (
                          <Sun className="w-3.5 h-3.5" />
                        ) : (
                          <Sunset className="w-3.5 h-3.5" />
                        )}
                        {room.timeOfDay === 'golden' ? 'Golden Hour' : 'Twilight'}
                      </button>

                      <button
                        type="button"
                        onClick={() => mpRef.current?.updateRoom({ fillAi: !room.fillAi })}
                        className={`h-8 px-3 rounded-md text-xs font-medium border transition-colors ${
                          room.fillAi
                            ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                            : 'bg-white/5 border-white/15 text-slate-400'
                        }`}
                      >
                        Fill AI: {room.fillAi ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  {isHost ? (
                    <button
                      type="button"
                      onClick={() => mpRef.current?.startRace()}
                      className="h-11 px-7 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] font-[var(--font-display)] text-base font-bold italic tracking-wide text-white flex items-center gap-2 transition-colors"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Start Race
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400 py-2">
                      Waiting for host to start race...
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Intro, Countdown, Active Race & Pause HUD */}
      {!isLoading &&
        hud &&
        (phase === 'intro' || phase === 'countdown' || phase === 'racing' || phase === 'paused') && (
          <RaceHud
            hud={hud}
            minimapPoints={minimapPoints}
            radioTrackId={radioTrackId}
            radioPlaying={radioPlaying}
            onSelectCamera={handleSelectCamera}
            onCycleCamera={handleCycleCamera}
            onSetRearView={handleSetRearView}
            onShiftGear={handleShiftGear}
            onExitFreeRoam={handleReturnMenu}
            onResetToTrack={handleResetToTrack}
            onSkipIntro={handleSkipIntro}
            onToggleRacingLine={handleToggleRacingLine}
            onToggleMute={handleToggleMute}
            onTogglePause={handleTogglePause}
            onToggleRadioPlay={handleToggleRadioPlay}
            onNextRadioTrack={handleNextRadioTrack}
            onSetControl={handleSetControl}
          />
        )}

      {/* Pause Overlay (solo mode only) with live tuning & radio */}
      {!isLoading && phase === 'paused' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-4">
          <div className="hud-surface-strong rounded-xl p-6 w-full max-w-sm text-center">
            <h2 className="font-[var(--font-display)] text-3xl font-bold italic text-white">
              Race Paused
            </h2>
            <p className="mt-1 text-sm text-slate-400">{activeTrack.name}</p>

            {/* Quick live control tuning */}
            <div className="mt-4 pt-4 border-t border-white/10 flex flex-col gap-3 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Handling</span>
                <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                  {HANDLING_OPTIONS.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => handleSelectHandling(h.id)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold ${
                        handlingPreset === h.id ? 'bg-white text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Gearbox</span>
                <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                  <button
                    type="button"
                    onClick={() => handleSelectTransmission('auto')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      transmission === 'auto' ? 'bg-white text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectTransmission('manual')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      transmission === 'manual' ? 'bg-white text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Manual
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Weather</span>
                <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                  <button
                    type="button"
                    onClick={() => handleSelectWeather('clear')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      weather === 'clear' ? 'bg-white text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectWeather('rain')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                      weather === 'rain' ? 'bg-sky-300 text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Rain
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Definition</span>
                <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'ultra', label: 'Ultra' },
                      { id: 'mobile', label: 'Mobile' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleSelectQuality(q.id)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold ${
                        quality === q.id ? 'bg-white text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Assists</span>
                <div className="flex flex-wrap items-center justify-end gap-1">
                  {(
                    [
                      { key: 'racingLine', label: 'Line' },
                      { key: 'abs', label: 'ABS' },
                      { key: 'tcs', label: 'TCS' },
                      { key: 'stabilityAssist', label: 'STB' },
                      { key: 'brakeAssist', label: 'BRK' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleToggleAssist(item.key)}
                      className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                        assists[item.key]
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Radio</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-white truncate max-w-[130px]">
                    {activeRadio.title}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleRadioPlay}
                    className="h-7 w-7 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                    aria-label={radioPlaying ? 'Pause radio' : 'Play radio'}
                  >
                    {radioPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleNextRadioTrack}
                    className="h-7 w-7 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                    aria-label="Next radio track"
                  >
                    <SkipForward className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="h-11 rounded-lg bg-white text-slate-950 hover:bg-slate-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume
              </button>
              <button
                type="button"
                onClick={handleStartSoloRace}
                className="h-11 rounded-lg bg-white/10 hover:bg-white/16 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Restart Race
              </button>
              <button
                type="button"
                onClick={handleReturnMenu}
                className="h-11 rounded-lg border border-white/15 hover:bg-white/10 text-slate-200 font-medium text-sm transition-colors"
              >
                Change Circuit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Finish Podium, Results & Racer of the Match Award */}
      {!isLoading && phase === 'finished' && hud && playerStanding && !showLobby && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/62 p-4">
          <div className="hud-surface-strong rounded-xl p-6 sm:p-7 w-full max-w-lg">
            <div className="flex items-start justify-between gap-4 border-b border-white/12 pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
                  {playerStanding.position === 1 ? (
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Flag className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{activeTrack.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>Race Complete</span>
                </div>
                <h2 className="mt-1 font-[var(--font-display)] text-4xl font-bold italic text-white">
                  {playerStanding.position === 1
                    ? 'Victory'
                    : `Finished P${playerStanding.position}`}
                </h2>
              </div>

              <div className="text-right">
                <div className="text-[11px] font-medium text-slate-400">Total Time</div>
                <div className="font-mono text-2xl font-semibold text-white tabular-nums">
                  {formatRaceTime(playerStanding.finishTimeMs)}
                </div>
                {hud.newRecord && (
                  <div className="text-[11px] font-semibold text-amber-400">New Personal Best</div>
                )}
              </div>
            </div>

            {/* Story Mode Chapter Objective Debrief */}
            {hud.storyResult && finishedStoryChapter && (
              <div
                className={`mt-4 rounded-lg border px-4 py-3 ${
                  hud.storyResult.passed
                    ? 'bg-emerald-500/12 border-emerald-400/40'
                    : 'bg-red-500/12 border-red-400/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
                    Ch {finishedStoryChapter.number}: {finishedStoryChapter.title}
                  </div>
                  <span
                    className={`text-[11px] font-bold uppercase ${
                      hud.storyResult.passed ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {hud.storyResult.passed ? 'Objective Complete' : 'Retry Chapter'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-200 italic">
                  &ldquo;
                  {hud.storyResult.passed
                    ? finishedStoryChapter.victoryQuote
                    : finishedStoryChapter.defeatQuote}
                  &rdquo;
                </p>
                <div className="mt-2 flex flex-col gap-1">
                  {hud.storyResult.checklist.map((item) => (
                    <div key={item.label} className="flex items-center gap-2 text-[11px]">
                      <Check
                        className={`w-3.5 h-3.5 shrink-0 ${
                          item.done ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      />
                      <span className={item.done ? 'text-white' : 'text-slate-400'}>
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
                {hud.storyResult.passed && (
                  <div className="mt-2 text-[11px] font-semibold text-amber-300">
                    Unlocked: {finishedStoryChapter.rewardLabel}
                  </div>
                )}
              </div>
            )}

            {/* Racer of the Match Award Showcase */}
            {hud.racerOfMatch && (
              <div className="mt-4 rounded-lg bg-amber-400/10 border border-amber-400/35 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-amber-400/20 flex items-center justify-center text-amber-300 shrink-0">
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                        Racer of the Match
                      </span>
                      <span className="text-[10px] text-amber-200/80">· {hud.racerOfMatch.title}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: hud.racerOfMatch.color }}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-bold text-white truncate">
                        {hud.racerOfMatch.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">{hud.racerOfMatch.reason}</div>
                  </div>
                </div>
                <div className="hidden sm:flex flex-col items-end font-mono text-[11px] text-slate-200 tabular-nums shrink-0">
                  <span>{hud.racerOfMatch.topSpeedKmh} km/h</span>
                  <span className="text-amber-300">{hud.racerOfMatch.driftPoints} drift</span>
                  <span className="text-slate-400">{hud.racerOfMatch.overtakes} passes</span>
                </div>
              </div>
            )}

            <div className="mt-4 divide-y divide-white/8">
              {hud.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between py-2.5 px-2.5 rounded-md ${
                    row.isPlayer ? 'bg-white/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-[var(--font-display)] text-lg font-bold italic w-6 text-slate-300 tabular-nums">
                      P{row.position}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                      aria-hidden="true"
                    />
                    <span className={`text-sm ${row.isPlayer ? 'font-bold text-white' : 'text-slate-200'}`}>
                      {row.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span className="text-slate-400 hidden sm:inline">
                      Best {formatRaceTime(row.bestLapMs)}
                    </span>
                    <span className="text-white font-semibold w-16 text-right">
                      {row.position === 1
                        ? formatRaceTime(row.finishTimeMs)
                        : `+${(row.gapMs / 1000).toFixed(2)}s`}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
              {hud.isMultiplayer ? (
                <button
                  type="button"
                  onClick={handleReturnLobby}
                  className="flex-1 h-11 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white font-[var(--font-display)] text-base font-bold italic tracking-wide flex items-center justify-center gap-2 transition-colors"
                >
                  <Users className="w-4 h-4" />
                  Return to Lobby
                </button>
              ) : hud.storyResult && finishedStoryChapter ? (
                hud.storyResult.passed && nextStoryChapter ? (
                  <button
                    type="button"
                    onClick={() => handleStartStoryChapter(nextStoryChapter)}
                    className="flex-1 h-11 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white font-[var(--font-display)] text-base font-bold italic tracking-wide flex items-center justify-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Next Chapter
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStartStoryChapter(finishedStoryChapter)}
                    className="flex-1 h-11 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white font-[var(--font-display)] text-base font-bold italic tracking-wide flex items-center justify-center gap-2 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    {hud.storyResult.passed ? 'Replay Chapter' : 'Retry Chapter'}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={handleStartSoloRace}
                  className="flex-1 h-11 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white font-[var(--font-display)] text-base font-bold italic tracking-wide flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Race Again
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnMenu}
                className="flex-1 h-11 rounded-lg border border-white/15 hover:bg-white/10 text-white font-semibold text-sm transition-colors"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
