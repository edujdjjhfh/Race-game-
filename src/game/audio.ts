import type { CarModelId } from './types';

interface EngineProfile {
  label: string;
  baseHz: number;
  maxHz: number;
  harmonics: [number, number, number]; // frequency ratios relative to fundamental
  gains: [number, number, number];
  wave1: OscillatorType;
  wave2: OscillatorType;
  wave3: OscillatorType;
  filterBase: number;
  filterSpan: number;
  filterQ: number;
  drive: number; // waveshaper saturation
  turbo: number; // spool whine strength 0..1
  evWhine: number; // inverter sine strength 0..1
  popStyle: 'sharp' | 'deep' | 'none';
}

const ENGINE_PROFILES: Record<CarModelId, EngineProfile> = {
  svj: {
    label: '6.5L V12 NA',
    baseHz: 54,
    maxHz: 268,
    harmonics: [1.0, 1.5, 3.0], // screaming 12-cylinder fifth + octave-fifth stack
    gains: [0.55, 0.32, 0.24],
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    wave3: 'triangle',
    filterBase: 320,
    filterSpan: 2400,
    filterQ: 4.2,
    drive: 2.6,
    turbo: 0.0,
    evWhine: 0.0,
    popStyle: 'sharp',
  },
  lt765: {
    label: '4.0L TT V8',
    baseHz: 46,
    maxHz: 215,
    harmonics: [1.0, 2.0, 2.5], // flat-plane V8 snarling bark
    gains: [0.58, 0.35, 0.22],
    wave1: 'sawtooth',
    wave2: 'square',
    wave3: 'triangle',
    filterBase: 260,
    filterSpan: 1900,
    filterQ: 3.4,
    drive: 3.1,
    turbo: 0.85,
    evWhine: 0.0,
    popStyle: 'sharp',
  },
  sf90: {
    label: '4.0L Hybrid V8',
    baseHz: 48,
    maxHz: 228,
    harmonics: [1.0, 1.99, 3.0], // hybrid flat-plane V8 + slight e-axle shimmer
    gains: [0.52, 0.32, 0.2],
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    wave3: 'sine',
    filterBase: 290,
    filterSpan: 2050,
    filterQ: 3.6,
    drive: 2.5,
    turbo: 0.45,
    evWhine: 0.38,
    popStyle: 'sharp',
  },
  gt3: {
    label: '4.0L Flat-6',
    baseHz: 52,
    maxHz: 256,
    harmonics: [1.0, 1.5, 2.01], // raspy boxer flat-six wail
    gains: [0.52, 0.36, 0.24],
    wave1: 'sawtooth',
    wave2: 'triangle',
    wave3: 'square',
    filterBase: 340,
    filterSpan: 2250,
    filterQ: 4.5,
    drive: 2.9,
    turbo: 0.12,
    evWhine: 0.16,
    popStyle: 'sharp',
  },
  gle: {
    label: '4.0L Biturbo V8',
    baseHz: 34,
    maxHz: 158,
    harmonics: [0.5, 1.0, 1.5], // deep cross-plane AMG rumble + sub growl
    gains: [0.46, 0.54, 0.22],
    wave1: 'sawtooth',
    wave2: 'square',
    wave3: 'triangle',
    filterBase: 190,
    filterSpan: 1180,
    filterQ: 2.6,
    drive: 3.4,
    turbo: 0.55,
    evWhine: 0.0,
    popStyle: 'deep',
  },
  gemini: {
    label: 'Tri-Motor EV',
    baseHz: 110,
    maxHz: 540,
    harmonics: [1.0, 1.5, 2.0], // sleek sci-fi inverter harmonic chord
    gains: [0.42, 0.28, 0.22],
    wave1: 'sine',
    wave2: 'triangle',
    wave3: 'sine',
    filterBase: 620,
    filterSpan: 2800,
    filterQ: 2.2,
    drive: 0.6,
    turbo: 0.0,
    evWhine: 1.0,
    popStyle: 'none',
  },
  bugatti: {
    label: '8.0L Quad-T W16',
    baseHz: 42,
    maxHz: 202,
    harmonics: [0.5, 1.0, 2.0], // massive jet-like 16-cylinder sub thunder
    gains: [0.42, 0.56, 0.34],
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    wave3: 'triangle',
    filterBase: 240,
    filterSpan: 1750,
    filterQ: 3.1,
    drive: 3.2,
    turbo: 1.0,
    evWhine: 0.2,
    popStyle: 'deep',
  },
  gtr: {
    label: '3.8L TT V6',
    baseHz: 48,
    maxHz: 224,
    harmonics: [1.0, 1.5, 2.25], // unmistakable throaty R35 VR38DETT howl
    gains: [0.55, 0.36, 0.22],
    wave1: 'sawtooth',
    wave2: 'square',
    wave3: 'triangle',
    filterBase: 280,
    filterSpan: 1980,
    filterQ: 3.9,
    drive: 3.0,
    turbo: 0.95,
    evWhine: 0.0,
    popStyle: 'sharp',
  },
  pagani: {
    label: '6.0L TT V12',
    baseHz: 52,
    maxHz: 262,
    harmonics: [1.0, 1.5, 3.0], // operatic Italian titanium V12 + boost spool
    gains: [0.52, 0.34, 0.26],
    wave1: 'sawtooth',
    wave2: 'sawtooth',
    wave3: 'triangle',
    filterBase: 310,
    filterSpan: 2350,
    filterQ: 4.4,
    drive: 2.75,
    turbo: 0.58,
    evWhine: 0.0,
    popStyle: 'sharp',
  },
};

function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = Math.max(0.5, amount * 14);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

export function getEngineLabel(model: CarModelId): string {
  return ENGINE_PROFILES[model]?.label ?? 'V12 NA';
}

export class RacingAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private osc1Gain: GainNode | null = null;
  private osc2Gain: GainNode | null = null;
  private osc3Gain: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineResonance: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Combustion LFO flutter simulating firing-order cylinder pulsation
  private pulseLfo: OscillatorNode | null = null;
  private pulseGain: GainNode | null = null;

  // Turbo spool / straight-cut / EV inverter whine oscillator
  private whineOsc: OscillatorNode | null = null;
  private whineFilter: BiquadFilterNode | null = null;
  private whineGain: GainNode | null = null;

  // Shared white noise loops
  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private boostSource: AudioBufferSourceNode | null = null;
  private boostFilter: BiquadFilterNode | null = null;
  private boostGain: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private currentModel: CarModelId = 'svj';
  private muted = false;
  private initialized = false;
  private lastCurbThump = 0;
  private lastBumpTime = 0;
  private lastOverrunPop = 0;
  private lastTurboFlutter = 0;
  private wasThrottle = false;
  private shiftCutUntil = 0;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.44;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Multi-oscillator combustion engine synth with harmonic waveshaper & exhaust resonance
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeSaturationCurve(2.6);
      shaper.oversample = '2x';

      const eFilter = ctx.createBiquadFilter();
      eFilter.type = 'lowpass';
      eFilter.frequency.value = 360;
      eFilter.Q.value = 3.8;

      const eRes = ctx.createBiquadFilter();
      eRes.type = 'peaking';
      eRes.frequency.value = 480;
      eRes.Q.value = 2.4;
      eRes.gain.value = 5.5;

      const eGain = ctx.createGain();
      eGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const osc3 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      const g3 = ctx.createGain();

      osc1.connect(g1).connect(shaper);
      osc2.connect(g2).connect(shaper);
      osc3.connect(g3).connect(shaper);
      shaper.connect(eFilter);
      eFilter.connect(eRes);
      eRes.connect(eGain);
      eGain.connect(master);

      // Firing-order amplitude ripple LFO for tactile cylinder chop
      const pulseLfo = ctx.createOscillator();
      pulseLfo.type = 'sine';
      pulseLfo.frequency.value = 24;
      const pulseGain = ctx.createGain();
      pulseGain.gain.value = 0.0;
      pulseLfo.connect(pulseGain);
      pulseGain.connect(eGain.gain);
      pulseLfo.start();

      // Turbo spool / gearbox whine / EV inverter channel
      const whineOsc = ctx.createOscillator();
      whineOsc.type = 'sine';
      whineOsc.frequency.value = 620;
      const whineFilter = ctx.createBiquadFilter();
      whineFilter.type = 'bandpass';
      whineFilter.frequency.value = 1800;
      whineFilter.Q.value = 1.6;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0.0;
      whineOsc.connect(whineFilter);
      whineFilter.connect(whineGain);
      whineGain.connect(master);

      osc1.start();
      osc2.start();
      osc3.start();
      whineOsc.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineOsc3 = osc3;
      this.osc1Gain = g1;
      this.osc2Gain = g2;
      this.osc3Gain = g3;
      this.engineShaper = shaper;
      this.engineFilter = eFilter;
      this.engineResonance = eRes;
      this.engineGain = eGain;
      this.pulseLfo = pulseLfo;
      this.pulseGain = pulseGain;
      this.whineOsc = whineOsc;
      this.whineFilter = whineFilter;
      this.whineGain = whineGain;

      // Shared white-noise buffer for tire screech, nitro turbine, wind rush & exhaust pops
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech loop
      const sSrc = ctx.createBufferSource();
      sSrc.buffer = noiseBuf;
      sSrc.loop = true;
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.value = 1650;
      sFilter.Q.value = 6.2;
      const sGain = ctx.createGain();
      sGain.gain.value = 0.0;
      sSrc.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(master);
      sSrc.start();
      this.screechSource = sSrc;
      this.screechFilter = sFilter;
      this.screechGain = sGain;

      // Nitro whoosh loop
      const bSrc = ctx.createBufferSource();
      bSrc.buffer = noiseBuf;
      bSrc.loop = true;
      const bFilter = ctx.createBiquadFilter();
      bFilter.type = 'bandpass';
      bFilter.frequency.value = 620;
      bFilter.Q.value = 2.0;
      const bGain = ctx.createGain();
      bGain.gain.value = 0.0;
      bSrc.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(master);
      bSrc.start();
      this.boostSource = bSrc;
      this.boostFilter = bFilter;
      this.boostGain = bGain;

      // Real aerodynamic wind rush (scales with v²)
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = noiseBuf;
      wSrc.loop = true;
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 380;
      wFilter.Q.value = 0.9;
      const wGain = ctx.createGain();
      wGain.gain.value = 0.0;
      wSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      wSrc.start();
      this.windSource = wSrc;
      this.windFilter = wFilter;
      this.windGain = wGain;

      // Ambient rain patter & wet tire spray hiss loop
      const rSrc = ctx.createBufferSource();
      rSrc.buffer = noiseBuf;
      rSrc.loop = true;
      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'bandpass';
      rFilter.frequency.value = 1850;
      rFilter.Q.value = 0.75;
      const rGain = ctx.createGain();
      rGain.gain.value = 0.0;
      rSrc.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(master);
      rSrc.start();
      this.rainSource = rSrc;
      this.rainFilter = rFilter;
      this.rainGain = rGain;

      this.initialized = true;
      this.setEngineModel(this.currentModel);
    } catch {
      // Ignore audio init errors in restricted sandboxes
    }
  }

  setEngineModel(model: CarModelId): void {
    this.currentModel = model;
    if (!this.initialized || !this.engineOsc1 || !this.engineOsc2 || !this.engineOsc3) return;
    const p = ENGINE_PROFILES[model] ?? ENGINE_PROFILES.svj;
    this.engineOsc1.type = p.wave1;
    this.engineOsc2.type = p.wave2;
    this.engineOsc3.type = p.wave3;
    this.osc1Gain?.gain.setTargetAtTime(p.gains[0], this.ctx!.currentTime, 0.05);
    this.osc2Gain?.gain.setTargetAtTime(p.gains[1], this.ctx!.currentTime, 0.05);
    this.osc3Gain?.gain.setTargetAtTime(p.gains[2], this.ctx!.currentTime, 0.05);
    if (this.engineShaper) {
      this.engineShaper.curve = makeSaturationCurve(p.drive);
    }
    if (this.engineFilter) {
      this.engineFilter.Q.setTargetAtTime(p.filterQ, this.ctx!.currentTime, 0.05);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.44, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateContinuous(params: {
    active: boolean;
    rpmRatio: number;
    throttle: boolean;
    slipIntensity: number; // 0..1
    boosting: boolean;
    onCurb: boolean;
    speedRatio: number;
    airborne?: boolean;
    model?: CarModelId;
    rain?: boolean;
  }): void {
    if (params.model && params.model !== this.currentModel) {
      this.setEngineModel(params.model);
    }
    if (
      !this.initialized ||
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineOsc3 ||
      !this.engineFilter ||
      !this.engineGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const prof = ENGINE_PROFILES[this.currentModel] ?? ENGINE_PROFILES.svj;

    if (!params.active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.pulseGain?.gain.setTargetAtTime(0, now, 0.04);
      this.whineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.06);
      this.boostGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(params.rain ? 0.022 : 0, now, 0.16);
      this.wasThrottle = false;
      return;
    }

    const rpm = Math.max(0.08, Math.min(1.08, params.rpmRatio + (params.airborne ? 0.08 : 0)));
    const baseFreq =
      prof.baseHz + (prof.maxHz - prof.baseHz) * Math.pow(rpm, 1.05) + (params.boosting ? 24 : 0);

    // Slight detune makes dual-bank V8/V12 chords breathe organically
    this.engineOsc1.frequency.setTargetAtTime(baseFreq * prof.harmonics[0], now, 0.025);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * prof.harmonics[1] * 1.004, now, 0.025);
    this.engineOsc3.frequency.setTargetAtTime(baseFreq * prof.harmonics[2] * 0.996, now, 0.025);

    const openThrottle = params.throttle ? 1.0 : 0.0;
    const shiftCut = now < this.shiftCutUntil ? 0.25 : 1.0;

    this.engineFilter.frequency.setTargetAtTime(
      prof.filterBase + rpm * prof.filterSpan + openThrottle * 620 + (params.boosting ? 480 : 0),
      now,
      0.035,
    );
    if (this.engineResonance) {
      this.engineResonance.frequency.setTargetAtTime(
        340 + rpm * (this.currentModel === 'gle' ? 420 : 980),
        now,
        0.04,
      );
    }

    if (this.pulseLfo && this.pulseGain) {
      const lfoHz = this.currentModel === 'gemini' ? 8 : 16 + rpm * 52;
      this.pulseLfo.frequency.setTargetAtTime(lfoHz, now, 0.04);
      const lfoDepth = this.currentModel === 'gemini' ? 0.002 : openThrottle ? 0.018 : 0.026;
      this.pulseGain.gain.setTargetAtTime(lfoDepth, now, 0.05);
    }

    const baseVol =
      this.currentModel === 'gemini'
        ? 0.06 + rpm * 0.085
        : params.throttle
          ? 0.115 + rpm * 0.095
          : 0.058 + rpm * 0.042;
    this.engineGain.gain.setTargetAtTime(baseVol * shiftCut, now, 0.035);

    // Turbo spool / straight-cut transmission / EV inverter whine
    if (this.whineOsc && this.whineGain && this.whineFilter) {
      const turboLoad = prof.turbo * (params.throttle ? 0.65 + rpm * 0.35 : rpm * 0.25);
      const evLoad = prof.evWhine * (0.25 + params.speedRatio * 0.75);
      const whineLevel = Math.min(0.11, turboLoad * 0.048 + evLoad * 0.072);
      const whineFreq =
        prof.evWhine > 0.5
          ? 340 + params.speedRatio * 2150
          : 920 + rpm * 2650 + params.speedRatio * 680;
      this.whineOsc.frequency.setTargetAtTime(whineFreq, now, 0.045);
      this.whineFilter.frequency.setTargetAtTime(whineFreq * 1.04, now, 0.05);
      this.whineGain.gain.setTargetAtTime(whineLevel, now, 0.05);
    }

    // Blow-off valve flutter ("stu-tu-tu") when lifting off throttle on turbocharged cars
    if (
      this.wasThrottle &&
      !params.throttle &&
      prof.turbo > 0.35 &&
      rpm > 0.58 &&
      now - this.lastTurboFlutter > 0.65
    ) {
      this.lastTurboFlutter = now;
      this.playTurboFlutter(prof.turbo);
    }
    this.wasThrottle = params.throttle;

    // Exhaust overrun crackle / burble off-throttle at high RPM
    if (
      !params.throttle &&
      prof.popStyle !== 'none' &&
      rpm > 0.66 &&
      params.speedRatio > 0.35 &&
      now - this.lastOverrunPop > 0.14 &&
      Math.random() < 0.16
    ) {
      this.lastOverrunPop = now;
      this.playExhaustPop(prof.popStyle === 'deep' ? 0.85 : 0.52, prof.popStyle === 'deep');
    }

    // Aerodynamic wind rush proportional to v^2
    if (this.windGain && this.windFilter) {
      const windLevel = Math.pow(params.speedRatio, 1.85) * (params.airborne ? 0.14 : 0.095);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.08);
      this.windFilter.frequency.setTargetAtTime(
        260 + params.speedRatio * 960 + (params.airborne ? 340 : 0),
        now,
        0.08,
      );
    }

    // Wet-road rain patter & high-speed tire spray hiss
    if (this.rainGain && this.rainFilter) {
      const rainVol = params.rain
        ? 0.028 + (params.airborne ? 0.01 : Math.pow(params.speedRatio, 1.3) * 0.085)
        : 0;
      this.rainGain.gain.setTargetAtTime(rainVol, now, 0.14);
      this.rainFilter.frequency.setTargetAtTime(
        1650 + params.speedRatio * 1450,
        now,
        0.14,
      );
    }

    if (this.screechGain && this.screechFilter) {
      const targetScreech = params.airborne ? 0 : Math.min(0.14, params.slipIntensity * 0.13);
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.04);
      this.screechFilter.frequency.setTargetAtTime(1400 + params.speedRatio * 680, now, 0.05);
    }

    if (this.boostGain && this.boostFilter) {
      this.boostGain.gain.setTargetAtTime(params.boosting ? 0.16 : 0, now, 0.06);
      this.boostFilter.frequency.setTargetAtTime(params.boosting ? 960 : 480, now, 0.08);
    }

    if (
      params.onCurb &&
      !params.airborne &&
      params.speedRatio > 0.12 &&
      now - this.lastCurbThump > 0.072
    ) {
      this.lastCurbThump = now;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.055);
      g.gain.setValueAtTime(0.085 * params.speedRatio, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.065);
    }
  }

  /** Authentic DCT/sequential upshift ignition cut + metallic exhaust crackle. */
  playGearShift(up: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const prof = ENGINE_PROFILES[this.currentModel] ?? ENGINE_PROFILES.svj;
    if (prof.popStyle === 'none') return;
    const now = this.ctx.currentTime;
    if (up) {
      this.shiftCutUntil = now + 0.075;
    }
    this.playExhaustPop(up ? 0.92 : 0.6, prof.popStyle === 'deep');
  }

  private playExhaustPop(intensity: number, deep: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = deep ? 'sawtooth' : 'triangle';
    const startHz = deep ? 115 + Math.random() * 25 : 220 + Math.random() * 90;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(deep ? 36 : 58, now + 0.085);
    g.gain.setValueAtTime(0.11 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = deep ? 320 : 780;
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playTurboFlutter(strength: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.072;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1650 - i * 180, t);
      osc.frequency.exponentialRampToValueAtTime(1020 - i * 120, t + 0.06);
      const amp = 0.042 * strength * Math.pow(0.7, i);
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.062);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.065);
    }
  }

  /** Deep hydraulic coilover landing thump after leaving a stunt ramp. */
  playLanding(impactStrength: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const s = Math.min(1, Math.max(0.15, impactStrength));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92 + s * 42, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.19);
    g.gain.setValueAtTime(0.16 + s * 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** Crisp aero launch whoosh when cresting a ramp at speed. */
  playRampLaunch(speedRatio: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180 + speedRatio * 120, now);
    osc.frequency.exponentialRampToValueAtTime(420 + speedRatio * 240, now + 0.24);
    g.gain.setValueAtTime(0.08 * Math.max(0.4, speedRatio), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playCountdownBeep(go: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = go ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 440, now);
    if (go) {
      osc.frequency.exponentialRampToValueAtTime(1174.6, now + 0.24);
    }
    g.gain.setValueAtTime(go ? 0.24 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.42 : 0.22));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (go ? 0.44 : 0.24));
  }

  playLapChime(finalLap: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = finalLap ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.075;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  playFinishFanfare(won: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = won ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [440, 523.25, 659.25];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.1;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  playBump(strength: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBumpTime < 0.16) return;
    this.lastBumpTime = now;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.12);
    g.gain.setValueAtTime(Math.min(0.24, 0.08 + strength * 0.16), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.engineOsc3?.stop();
      this.pulseLfo?.stop();
      this.whineOsc?.stop();
      this.screechSource?.stop();
      this.boostSource?.stop();
      this.windSource?.stop();
      this.rainSource?.stop();
      if (this.ctx) {
        void this.ctx.close();
      }
    } catch {
      // ignore
    }
    this.ctx = null;
    this.initialized = false;
  }
}
