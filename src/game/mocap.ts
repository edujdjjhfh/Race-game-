import * as THREE from 'three';

export type MocapClipName = 'flag_wave' | 'pit_signal' | 'celebrate' | 'idle_breathe' | 'crowd_cheer';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();

function sampleQuatTrack(
  boneName: string,
  times: number[],
  evalAngles: (t: number) => [number, number, number],
): THREE.QuaternionKeyframeTrack {
  const values = new Float32Array(times.length * 4);
  for (let i = 0; i < times.length; i++) {
    const [rx, ry, rz] = evalAngles(times[i]);
    _euler.set(rx, ry, rz, 'YXZ');
    _quat.setFromEuler(_euler);
    values[i * 4] = _quat.x;
    values[i * 4 + 1] = _quat.y;
    values[i * 4 + 2] = _quat.z;
    values[i * 4 + 3] = _quat.w;
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function samplePosTrack(
  boneName: string,
  times: number[],
  evalPos: (t: number) => [number, number, number],
): THREE.VectorKeyframeTrack {
  const values = new Float32Array(times.length * 3);
  for (let i = 0; i < times.length; i++) {
    const [px, py, pz] = evalPos(times[i]);
    values[i * 3] = px;
    values[i * 3 + 1] = py;
    values[i * 3 + 2] = pz;
  }
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

/**
 * Generates biomechanically coupled 30 FPS motion-capture AnimationClips targeting
 * the 15-bone humanoid skeleton created by `createRiggedCharacter`.
 * All hip positions remain anchored near rest Y = 0.94 so feet stay grounded.
 */
function buildFlagWaveClip(): THREE.AnimationClip {
  const duration = 2.0;
  const fps = 30;
  const count = Math.floor(duration * fps) + 1;
  const times = Array.from({ length: count }, (_, i) => i / fps);
  const w = (Math.PI * 2) / duration;

  const tracks: THREE.KeyframeTrack[] = [
    samplePosTrack('Hips', times, (t) => [
      Math.sin(t * w) * 0.035,
      0.94 + Math.abs(Math.sin(t * w * 2)) * 0.018,
      Math.cos(t * w * 2) * 0.015,
    ]),
    sampleQuatTrack('Hips', times, (t) => [
      0.04 + Math.sin(t * w * 2) * 0.025,
      Math.sin(t * w) * 0.14,
      Math.sin(t * w) * 0.045,
    ]),
    sampleQuatTrack('Spine', times, (t) => [
      0.03 + Math.sin(t * w * 2 - 0.3) * 0.04,
      Math.sin(t * w - 0.25) * 0.1,
      Math.sin(t * w - 0.35) * 0.055,
    ]),
    sampleQuatTrack('Chest', times, (t) => [
      -0.05 + Math.sin(t * w * 2 - 0.5) * 0.045,
      Math.sin(t * w - 0.45) * 0.12,
      Math.sin(t * w - 0.55) * 0.06,
    ]),
    sampleQuatTrack('Head', times, (t) => [
      0.16 + Math.sin(t * w * 2) * 0.035,
      -Math.sin(t * w - 0.2) * 0.16,
      Math.sin(t * w) * 0.05,
    ]),
    // Right arm drives the checkered flag in an expressive overhead figure-8
    sampleQuatTrack('RightUpperArm', times, (t) => [
      -2.35 + Math.sin(t * w * 2) * 0.28,
      0.15 + Math.cos(t * w * 2) * 0.16,
      -0.42 + Math.sin(t * w * 2) * 0.58,
    ]),
    sampleQuatTrack('RightForeArm', times, (t) => [
      -0.38 + Math.sin(t * w * 2 - 0.6) * 0.28,
      0,
      -0.25 + Math.sin(t * w * 2 - 0.55) * 0.35,
    ]),
    sampleQuatTrack('RightHand', times, (t) => [
      Math.sin(t * w * 2 - 1.0) * 0.26,
      Math.cos(t * w * 2 - 0.9) * 0.2,
      Math.sin(t * w * 2 - 1.1) * 0.52,
    ]),
    // Counter-balance left arm resting slightly outward
    sampleQuatTrack('LeftUpperArm', times, (t) => [
      -0.22 + Math.sin(t * w) * 0.12,
      0,
      0.34 + Math.sin(t * w * 2) * 0.08,
    ]),
    sampleQuatTrack('LeftForeArm', times, (t) => [
      -0.55 + Math.sin(t * w - 0.4) * 0.1,
      0,
      0.12,
    ]),
    // Slight athletic knee bounce
    sampleQuatTrack('LeftUpperLeg', times, (t) => [
      -0.08 + Math.sin(t * w) * 0.04,
      0,
      0.06,
    ]),
    sampleQuatTrack('RightUpperLeg', times, (t) => [
      -0.08 - Math.sin(t * w) * 0.04,
      0,
      -0.06,
    ]),
    sampleQuatTrack('LeftLowerLeg', times, (t) => [
      0.14 + Math.abs(Math.sin(t * w)) * 0.06,
      0,
      0,
    ]),
    sampleQuatTrack('RightLowerLeg', times, (t) => [
      0.14 + Math.abs(Math.cos(t * w)) * 0.06,
      0,
      0,
    ]),
  ];

  const clip = new THREE.AnimationClip('flag_wave', duration, tracks);
  clip.optimize();
  return clip;
}

function buildPitSignalClip(): THREE.AnimationClip {
  const duration = 2.4;
  const fps = 30;
  const count = Math.floor(duration * fps) + 1;
  const times = Array.from({ length: count }, (_, i) => i / fps);
  const w = (Math.PI * 2) / duration;

  const tracks: THREE.KeyframeTrack[] = [
    samplePosTrack('Hips', times, (t) => [
      Math.sin(t * w) * 0.045,
      0.94 + Math.abs(Math.sin(t * w)) * 0.02,
      0,
    ]),
    sampleQuatTrack('Hips', times, (t) => [0.06, Math.sin(t * w) * 0.18, 0]),
    sampleQuatTrack('Spine', times, (t) => [0.08, Math.sin(t * w - 0.2) * 0.12, 0]),
    sampleQuatTrack('Chest', times, (t) => [0.04, Math.sin(t * w - 0.35) * 0.14, 0]),
    sampleQuatTrack('Head', times, (t) => [0.04, Math.sin(t * w * 0.5) * 0.28, 0]),
    // Forward sweeping pit-lane "GO" release signal
    sampleQuatTrack('RightUpperArm', times, (t) => [
      -1.55 + Math.sin(t * w * 2) * 0.42,
      Math.sin(t * w) * 0.22,
      -0.32 + Math.cos(t * w * 2) * 0.22,
    ]),
    sampleQuatTrack('RightForeArm', times, (t) => [
      -0.65 + Math.sin(t * w * 2 - 0.45) * 0.38,
      0,
      -0.18,
    ]),
    sampleQuatTrack('LeftUpperArm', times, (t) => [
      -1.15 - Math.sin(t * w) * 0.32,
      0,
      0.38 + Math.sin(t * w * 2) * 0.15,
    ]),
    sampleQuatTrack('LeftForeArm', times, (t) => [-0.45 - Math.sin(t * w) * 0.25, 0, 0.1]),
    sampleQuatTrack('LeftUpperLeg', times, () => [-0.1, 0, 0.07]),
    sampleQuatTrack('RightUpperLeg', times, () => [-0.1, 0, -0.07]),
    sampleQuatTrack('LeftLowerLeg', times, (t) => [0.18 + Math.sin(t * w) * 0.04, 0, 0]),
    sampleQuatTrack('RightLowerLeg', times, (t) => [0.18 - Math.sin(t * w) * 0.04, 0, 0]),
  ];

  const clip = new THREE.AnimationClip('pit_signal', duration, tracks);
  clip.optimize();
  return clip;
}

function buildCelebrateClip(): THREE.AnimationClip {
  const duration = 1.6;
  const fps = 30;
  const count = Math.floor(duration * fps) + 1;
  const times = Array.from({ length: count }, (_, i) => i / fps);
  const w = (Math.PI * 2) / duration;

  const tracks: THREE.KeyframeTrack[] = [
    samplePosTrack('Hips', times, (t) => [
      0,
      0.94 + Math.max(0, Math.sin(t * w * 2)) * 0.14,
      0,
    ]),
    sampleQuatTrack('Hips', times, (t) => [
      -0.06 + Math.sin(t * w * 2) * 0.06,
      Math.sin(t * w) * 0.12,
      0,
    ]),
    sampleQuatTrack('Chest', times, (t) => [-0.12 + Math.sin(t * w * 2) * 0.06, 0, 0]),
    sampleQuatTrack('Head', times, (t) => [-0.18 + Math.sin(t * w * 2) * 0.08, 0, 0]),
    sampleQuatTrack('RightUpperArm', times, (t) => [
      -2.65 + Math.sin(t * w * 2) * 0.25,
      0,
      -0.38 - Math.abs(Math.sin(t * w * 2)) * 0.16,
    ]),
    sampleQuatTrack('LeftUpperArm', times, (t) => [
      -2.65 + Math.sin(t * w * 2 + 0.35) * 0.25,
      0,
      0.38 + Math.abs(Math.sin(t * w * 2 + 0.35)) * 0.16,
    ]),
    sampleQuatTrack('RightForeArm', times, (t) => [-0.28 + Math.sin(t * w * 2) * 0.24, 0, 0]),
    sampleQuatTrack('LeftForeArm', times, (t) => [-0.28 + Math.sin(t * w * 2 + 0.35) * 0.24, 0, 0]),
    sampleQuatTrack('LeftUpperLeg', times, (t) => [
      -0.12 - Math.max(0, Math.sin(t * w * 2)) * 0.14,
      0,
      0.06,
    ]),
    sampleQuatTrack('RightUpperLeg', times, (t) => [
      -0.12 - Math.max(0, Math.sin(t * w * 2)) * 0.14,
      0,
      -0.06,
    ]),
    sampleQuatTrack('LeftLowerLeg', times, (t) => [
      0.2 + Math.max(0, Math.sin(t * w * 2)) * 0.26,
      0,
      0,
    ]),
    sampleQuatTrack('RightLowerLeg', times, (t) => [
      0.2 + Math.max(0, Math.sin(t * w * 2)) * 0.26,
      0,
      0,
    ]),
  ];

  const clip = new THREE.AnimationClip('celebrate', duration, tracks);
  clip.optimize();
  return clip;
}

function buildIdleBreatheClip(): THREE.AnimationClip {
  const duration = 3.2;
  const fps = 24;
  const count = Math.floor(duration * fps) + 1;
  const times = Array.from({ length: count }, (_, i) => i / fps);
  const w = (Math.PI * 2) / duration;

  const tracks: THREE.KeyframeTrack[] = [
    samplePosTrack('Hips', times, (t) => [Math.sin(t * w) * 0.025, 0.94, 0]),
    sampleQuatTrack('Spine', times, (t) => [Math.sin(t * w) * 0.022, 0, Math.sin(t * w) * 0.018]),
    sampleQuatTrack('Chest', times, (t) => [Math.sin(t * w - 0.3) * 0.03, 0, 0]),
    sampleQuatTrack('Head', times, (t) => [
      0.04 + Math.sin(t * w) * 0.025,
      Math.sin(t * w) * 0.12,
      0,
    ]),
    sampleQuatTrack('RightUpperArm', times, (t) => [
      -0.12 + Math.sin(t * w) * 0.04,
      0,
      -0.18 - Math.sin(t * w) * 0.02,
    ]),
    sampleQuatTrack('LeftUpperArm', times, (t) => [
      -0.12 - Math.sin(t * w) * 0.04,
      0,
      0.18 + Math.sin(t * w) * 0.02,
    ]),
    sampleQuatTrack('RightForeArm', times, () => [-0.28, 0, 0]),
    sampleQuatTrack('LeftForeArm', times, () => [-0.28, 0, 0]),
  ];

  const clip = new THREE.AnimationClip('idle_breathe', duration, tracks);
  clip.optimize();
  return clip;
}

function buildCrowdCheerClip(): THREE.AnimationClip {
  const duration = 1.8;
  const fps = 24;
  const count = Math.floor(duration * fps) + 1;
  const times = Array.from({ length: count }, (_, i) => i / fps);
  const w = (Math.PI * 2) / duration;

  const tracks: THREE.KeyframeTrack[] = [
    samplePosTrack('Hips', times, (t) => [
      Math.sin(t * w) * 0.03,
      0.94 + Math.max(0, Math.sin(t * w * 2)) * 0.08,
      0,
    ]),
    sampleQuatTrack('Spine', times, (t) => [Math.sin(t * w * 2) * 0.08, Math.sin(t * w) * 0.14, 0]),
    sampleQuatTrack('Chest', times, (t) => [-0.08 + Math.sin(t * w * 2) * 0.08, 0, 0]),
    sampleQuatTrack('Head', times, (t) => [-0.06 + Math.sin(t * w * 2) * 0.07, Math.sin(t * w) * 0.18, 0]),
    sampleQuatTrack('RightUpperArm', times, (t) => [
      -2.45 + Math.sin(t * w * 2) * 0.34,
      0,
      -0.28 + Math.cos(t * w * 2) * 0.18,
    ]),
    sampleQuatTrack('LeftUpperArm', times, (t) => [
      -2.38 + Math.cos(t * w * 2) * 0.36,
      0,
      0.28 - Math.sin(t * w * 2) * 0.18,
    ]),
    sampleQuatTrack('RightForeArm', times, (t) => [-0.3 + Math.sin(t * w * 2) * 0.25, 0, 0]),
    sampleQuatTrack('LeftForeArm', times, (t) => [-0.32 + Math.cos(t * w * 2) * 0.25, 0, 0]),
    sampleQuatTrack('LeftUpperLeg', times, (t) => [-0.1 - Math.max(0, Math.sin(t * w * 2)) * 0.1, 0, 0.06]),
    sampleQuatTrack('RightUpperLeg', times, (t) => [-0.1 - Math.max(0, Math.sin(t * w * 2)) * 0.1, 0, -0.06]),
  ];

  const clip = new THREE.AnimationClip('crowd_cheer', duration, tracks);
  clip.optimize();
  return clip;
}

let cachedClips: Record<MocapClipName, THREE.AnimationClip> | null = null;

export function getMocapClips(): Record<MocapClipName, THREE.AnimationClip> {
  if (!cachedClips) {
    cachedClips = {
      flag_wave: buildFlagWaveClip(),
      pit_signal: buildPitSignalClip(),
      celebrate: buildCelebrateClip(),
      idle_breathe: buildIdleBreatheClip(),
      crowd_cheer: buildCrowdCheerClip(),
    };
  }
  return cachedClips;
}
