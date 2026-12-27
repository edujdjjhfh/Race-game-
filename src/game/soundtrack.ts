export interface SoundtrackInfo {
  id: 'whisper' | 'schemin' | 'guap';
  title: string;
  artist: string;
  bpm: number;
}

export const SOUNDTRACK_LIST: SoundtrackInfo[] = [
  { id: 'whisper', title: 'Whisper My Name', artist: 'Inspired Synth Beat', bpm: 98 },
  { id: 'schemin', title: 'Stay Schemin', artist: 'Inspired Synth Beat', bpm: 136 },
  { id: 'guap', title: 'Guap Up', artist: 'Inspired Synth Beat', bpm: 144 },
];

interface BeatPattern {
  kick: number[]; // 16-step grid (0..15)
  snare: number[];
  hat: number[]; // 1 = normal, 2 = fast roll
  bassNotes: number[]; // Hz per bar-step
  chordFreqs: number[][]; // 4-bar minor chords
  leadNotes: Array<{ step: number; freq: number; dur: number }>;
}

const PATTERNS: Record<SoundtrackInfo['id'], BeatPattern> = {
  whisper: {
    kick: [0, 7, 10],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 13, 14, 15],
    bassNotes: [55, 55, 49, 43.65, 55, 55, 65.41, 49],
    chordFreqs: [
      [220, 261.63, 329.63, 392.0], // Am7
      [174.61, 220, 261.63, 329.63], // Fmaj7
      [196, 246.94, 293.66, 392], // G
      [164.81, 196, 246.94, 329.63], // Em7
    ],
    leadNotes: [
      { step: 0, freq: 523.25, dur: 0.35 },
      { step: 3, freq: 493.88, dur: 0.2 },
      { step: 6, freq: 440, dur: 0.4 },
      { step: 11, freq: 392, dur: 0.25 },
      { step: 14, freq: 440, dur: 0.3 },
    ],
  },
  schemin: {
    kick: [0, 3, 6, 10, 14],
    snare: [4, 12],
    hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    bassNotes: [46.25, 46.25, 51.91, 41.2, 46.25, 46.25, 55, 61.74],
    chordFreqs: [
      [185, 220, 277.18, 329.63], // F#m7
      [146.83, 185, 220, 277.18], // Dmaj7
      [164.81, 207.65, 246.94, 329.63], // E
      [138.59, 164.81, 207.65, 246.94], // C#m7
    ],
    leadNotes: [
      { step: 0, freq: 554.37, dur: 0.2 },
      { step: 2, freq: 554.37, dur: 0.16 },
      { step: 4, freq: 659.25, dur: 0.24 },
      { step: 8, freq: 554.37, dur: 0.2 },
      { step: 10, freq: 493.88, dur: 0.2 },
      { step: 12, freq: 440, dur: 0.28 },
    ],
  },
  guap: {
    kick: [0, 6, 8, 13],
    snare: [4, 12],
    hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    bassNotes: [49, 49, 43.65, 38.89, 49, 58.27, 43.65, 49],
    chordFreqs: [
      [196, 233.08, 293.66, 349.23], // Gm7
      [155.56, 196, 233.08, 293.66], // Ebmaj7
      [174.61, 220, 261.63, 349.23], // F
      [146.83, 174.61, 220, 261.63], // Dm7
    ],
    leadNotes: [
      { step: 0, freq: 587.33, dur: 0.16 },
      { step: 2, freq: 698.46, dur: 0.16 },
      { step: 4, freq: 783.99, dur: 0.18 },
      { step: 7, freq: 698.46, dur: 0.15 },
      { step: 9, freq: 587.33, dur: 0.18 },
      { step: 12, freq: 523.25, dur: 0.2 },
      { step: 14, freq: 587.33, dur: 0.22 },
    ],
  },
};

/**
 * 100% procedural Web Audio API hip-hop / trap beat synthesizer powering the
 * in-game car radio deck with three selectable vibe tracks and zero external files.
 */
export class SoundtrackPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private trackId: SoundtrackInfo['id'] = 'schemin';
  private playing = false;
  private muted = false;
  private volume = 0.28;
  private timerId: number | null = null;
  private stepIdx = 0;

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    }
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(ctx.destination);

      // Shared white noise buffer for snare snaps and crisp hi-hats
      const nLen = Math.floor(ctx.sampleRate * 0.25);
      const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const ch = nBuf.getChannelData(0);
      for (let i = 0; i < nLen; i++) {
        ch[i] = Math.random() * 2 - 1;
      }

      this.ctx = ctx;
      this.masterGain = master;
      this.noiseBuffer = nBuf;
      return ctx;
    } catch {
      return null;
    }
  }

  getTrackId(): SoundtrackInfo['id'] {
    return this.trackId;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  setTrack(id: SoundtrackInfo['id'], autoPlay = false): void {
    this.trackId = id;
    this.stepIdx = 0;
    if (autoPlay && !this.playing) {
      this.play();
    } else if (this.playing) {
      this.restartScheduler();
    }
  }

  nextTrack(): SoundtrackInfo['id'] {
    const idx = SOUNDTRACK_LIST.findIndex((t) => t.id === this.trackId);
    const next = SOUNDTRACK_LIST[(idx + 1) % SOUNDTRACK_LIST.length].id;
    this.setTrack(next, this.playing);
    return next;
  }

  togglePlay(): boolean {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
    return this.playing;
  }

  play(): void {
    if (!this.ensureContext()) return;
    this.playing = true;
    this.restartScheduler();
  }

  pause(): void {
    this.playing = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(0.65, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  private restartScheduler(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    const info = SOUNDTRACK_LIST.find((t) => t.id === this.trackId) ?? SOUNDTRACK_LIST[0];
    const sixteenthMs = (60 / info.bpm / 4) * 1000;
    this.triggerStep();
    this.timerId = window.setInterval(() => this.triggerStep(), sixteenthMs);
  }

  private triggerStep(): void {
    if (!this.playing || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.muted || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const pat = PATTERNS[this.trackId];
    const step = this.stepIdx % 16;
    const bar = Math.floor(this.stepIdx / 16) % 4;

    // 808 Sub-Kick
    if (pat.kick.includes(step)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const baseFreq = pat.bassNotes[(bar * 2 + (step >= 8 ? 1 : 0)) % pat.bassNotes.length];
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.075);
      gain.gain.setValueAtTime(0.62, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.44);
    }

    // Crisp Clap / Snare
    if (pat.snare.includes(step)) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1850;
      filter.Q.value = 1.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.16);
    }

    // Trap Hi-Hat (+ occasional triplet roll)
    if (pat.hat.includes(step)) {
      const rolls = step === 13 || step === 15 ? 2 : 1;
      for (let r = 0; r < rolls; r++) {
        const t = now + r * 0.048;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 7200;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(r === 0 ? 0.085 : 0.055, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);
        src.connect(hp);
        hp.connect(gain);
        gain.connect(this.masterGain);
        src.start(t);
        src.stop(t + 0.05);
      }
    }

    // Atmospheric minor chord pad on beat 1 of each bar
    if (step === 0) {
      const chord = pat.chordFreqs[bar];
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = this.trackId === 'whisper' ? 780 : 1250;
      const pGain = this.ctx.createGain();
      pGain.gain.setValueAtTime(0.001, now);
      pGain.gain.linearRampToValueAtTime(0.065, now + 0.25);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
      lp.connect(pGain);
      pGain.connect(this.masterGain);
      for (const f of chord) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = f;
        osc.connect(lp);
        osc.start(now);
        osc.stop(now + 1.9);
      }
    }

    // Soft synth bell motif
    const note = pat.leadNotes.find((n) => n.step === step);
    if (note) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = this.trackId === 'guap' ? 'triangle' : 'sine';
      osc.frequency.value = note.freq;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + note.dur + 0.02);
    }

    this.stepIdx++;
  }

  dispose(): void {
    this.pause();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
