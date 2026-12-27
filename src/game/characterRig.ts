import * as THREE from 'three';
import { getMocapClips, type MocapClipName } from './mocap';

export interface RiggedCharacterHandle {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<MocapClipName, THREE.AnimationAction>;
  playClip: (name: MocapClipName, fadeSec?: number) => void;
  update: (dt: number) => void;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Generates a crisp checkered flag CanvasTexture for the starter marshal prop.
 */
function createCheckeredFlagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const cellsX = 8;
  const cellsY = 6;
  const cw = c.width / cellsX;
  const ch = c.height / cellsY;
  for (let y = 0; y < cellsY; y++) {
    for (let x = 0; x < cellsX; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x * cw, y * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Appends a tapered cylindrical/capsule limb segment into a unified vertex buffer
 * weighted smoothly to two adjacent bones (parent/child blend at mid-joint).
 */
function appendSkinnedSegment(
  target: {
    pos: number[];
    norm: number[];
    uv: number[];
    skinIdx: number[];
    skinW: number[];
    indices: number[];
  },
  pStart: [number, number, number],
  pEnd: [number, number, number],
  rStart: number,
  rEnd: number,
  boneA: number,
  boneB: number,
  radialSegs = 10,
  heightSegs = 5,
): void {
  const baseVert = target.pos.length / 3;
  const start = new THREE.Vector3(...pStart);
  const end = new THREE.Vector3(...pEnd);
  const axis = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.001, axis.length());
  const dir = axis.clone().divideScalar(len);

  const refUp = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const tan = new THREE.Vector3().crossVectors(refUp, dir).normalize();
  const bitan = new THREE.Vector3().crossVectors(dir, tan).normalize();

  for (let h = 0; h <= heightSegs; h++) {
    const t = h / heightSegs;
    const center = start.clone().lerp(end, t);
    const r = THREE.MathUtils.lerp(rStart, rEnd, t);
    // Smooth joint weight transition across the segment
    const wB = boneA === boneB ? 0 : THREE.MathUtils.smoothstep(t, 0.25, 0.95);
    const wA = 1 - wB;

    for (let s = 0; s <= radialSegs; s++) {
      const a = (s / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = tan.x * ca + bitan.x * sa;
      const ny = tan.y * ca + bitan.y * sa;
      const nz = tan.z * ca + bitan.z * sa;

      target.pos.push(center.x + nx * r, center.y + ny * r, center.z + nz * r);
      target.norm.push(nx, ny, nz);
      target.uv.push(s / radialSegs, t);
      target.skinIdx.push(boneA, boneB, 0, 0);
      target.skinW.push(wA, wB, 0, 0);
    }
  }

  const stride = radialSegs + 1;
  for (let h = 0; h < heightSegs; h++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = baseVert + h * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      target.indices.push(a, c, b, b, c, d);
    }
  }
}

/**
 * Builds a real Three.js rigged humanoid character using `THREE.SkinnedMesh`,
 * a 15-bone hierarchical `THREE.Skeleton`, smooth dual-bone skin weights,
 * bone-attached clearcoat racing helmet/visor, and optional checkered starter flag.
 */
export function createRiggedCharacter(options: {
  suitColor: number;
  accentColor: number;
  helmetColor: number;
  role: 'marshal' | 'pit_crew' | 'spectator';
  initialClip?: MocapClipName;
  isSoftwareGl: boolean;
  scale?: number;
}): RiggedCharacterHandle {
  const { suitColor, accentColor, helmetColor, role, isSoftwareGl } = options;
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // --- 15-Bone Humanoid Hierarchy (rest T/A-pose facing +Z) ---
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.94, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.16, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = 'Chest';
  chest.position.set(0, 0.24, 0);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = 'Neck';
  neck.position.set(0, 0.22, 0);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.1, 0);
  neck.add(head);

  const leftShoulder = new THREE.Bone();
  leftShoulder.name = 'LeftShoulder';
  leftShoulder.position.set(0.14, 0.17, 0);
  chest.add(leftShoulder);

  const leftUpperArm = new THREE.Bone();
  leftUpperArm.name = 'LeftUpperArm';
  leftUpperArm.position.set(0.08, 0, 0);
  leftShoulder.add(leftUpperArm);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = 'LeftForeArm';
  leftForeArm.position.set(0, -0.28, 0);
  leftUpperArm.add(leftForeArm);

  const leftHand = new THREE.Bone();
  leftHand.name = 'LeftHand';
  leftHand.position.set(0, -0.25, 0);
  leftForeArm.add(leftHand);

  const rightShoulder = new THREE.Bone();
  rightShoulder.name = 'RightShoulder';
  rightShoulder.position.set(-0.14, 0.17, 0);
  chest.add(rightShoulder);

  const rightUpperArm = new THREE.Bone();
  rightUpperArm.name = 'RightUpperArm';
  rightUpperArm.position.set(-0.08, 0, 0);
  rightShoulder.add(rightUpperArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = 'RightForeArm';
  rightForeArm.position.set(0, -0.28, 0);
  rightUpperArm.add(rightForeArm);

  const rightHand = new THREE.Bone();
  rightHand.name = 'RightHand';
  rightHand.position.set(0, -0.25, 0);
  rightForeArm.add(rightHand);

  const leftUpperLeg = new THREE.Bone();
  leftUpperLeg.name = 'LeftUpperLeg';
  leftUpperLeg.position.set(0.11, -0.02, 0);
  hips.add(leftUpperLeg);

  const leftLowerLeg = new THREE.Bone();
  leftLowerLeg.name = 'LeftLowerLeg';
  leftLowerLeg.position.set(0, -0.43, 0);
  leftUpperLeg.add(leftLowerLeg);

  const leftFoot = new THREE.Bone();
  leftFoot.name = 'LeftFoot';
  leftFoot.position.set(0, -0.42, 0.04);
  leftLowerLeg.add(leftFoot);

  const rightUpperLeg = new THREE.Bone();
  rightUpperLeg.name = 'RightUpperLeg';
  rightUpperLeg.position.set(-0.11, -0.02, 0);
  hips.add(rightUpperLeg);

  const rightLowerLeg = new THREE.Bone();
  rightLowerLeg.name = 'RightLowerLeg';
  rightLowerLeg.position.set(0, -0.43, 0);
  rightUpperLeg.add(rightLowerLeg);

  const rightFoot = new THREE.Bone();
  rightFoot.name = 'RightFoot';
  rightFoot.position.set(0, -0.42, 0.04);
  rightLowerLeg.add(rightFoot);

  const bones: THREE.Bone[] = [
    hips, // 0
    spine, // 1
    chest, // 2
    neck, // 3
    head, // 4
    leftUpperArm, // 5
    leftForeArm, // 6
    leftHand, // 7
    rightUpperArm, // 8
    rightForeArm, // 9
    rightHand, // 10
    leftUpperLeg, // 11
    leftLowerLeg, // 12
    leftFoot, // 13
    rightUpperLeg, // 14
    rightLowerLeg, // 15
    rightFoot, // 16
  ];

  // --- Sculpted Single-Mesh Skinned Race Suit Geometry (World Rest Coordinates) ---
  const buf = {
    pos: [] as number[],
    norm: [] as number[],
    uv: [] as number[],
    skinIdx: [] as number[],
    skinW: [] as number[],
    indices: [] as number[],
  };

  // Pelvis -> Spine -> Chest -> Neck
  appendSkinnedSegment(buf, [0, 0.88, 0], [0, 1.12, 0], 0.165, 0.145, 0, 1, 12, 4);
  appendSkinnedSegment(buf, [0, 1.1, 0], [0, 1.38, 0], 0.15, 0.195, 1, 2, 12, 5);
  appendSkinnedSegment(buf, [0, 1.35, 0], [0, 1.54, 0], 0.19, 0.14, 2, 2, 12, 3);
  appendSkinnedSegment(buf, [0, 1.52, 0], [0, 1.66, 0], 0.068, 0.064, 3, 4, 10, 3);

  // Left Arm (bones 5 -> 6 -> 7)
  appendSkinnedSegment(buf, [0.22, 1.5, 0], [0.22, 1.23, 0], 0.072, 0.056, 5, 6, 10, 4);
  appendSkinnedSegment(buf, [0.22, 1.24, 0], [0.22, 0.99, 0], 0.056, 0.044, 6, 7, 10, 4);

  // Right Arm (bones 8 -> 9 -> 10)
  appendSkinnedSegment(buf, [-0.22, 1.5, 0], [-0.22, 1.23, 0], 0.072, 0.056, 8, 9, 10, 4);
  appendSkinnedSegment(buf, [-0.22, 1.24, 0], [-0.22, 0.99, 0], 0.056, 0.044, 9, 10, 10, 4);

  // Left Leg (bones 11 -> 12 -> 13)
  appendSkinnedSegment(buf, [0.11, 0.94, 0], [0.11, 0.5, 0], 0.095, 0.068, 11, 12, 10, 5);
  appendSkinnedSegment(buf, [0.11, 0.51, 0], [0.11, 0.09, 0], 0.068, 0.052, 12, 13, 10, 5);

  // Right Leg (bones 14 -> 15 -> 16)
  appendSkinnedSegment(buf, [-0.11, 0.94, 0], [-0.11, 0.5, 0], 0.095, 0.068, 14, 15, 10, 5);
  appendSkinnedSegment(buf, [-0.11, 0.51, 0], [-0.11, 0.09, 0], 0.068, 0.052, 15, 16, 10, 5);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(buf.skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(buf.skinW, 4));
  geo.setIndex(buf.indices);

  const suitMat = new THREE.MeshStandardMaterial({
    color: suitColor,
    roughness: 0.72,
    metalness: 0.08,
  });

  const skinnedMesh = new THREE.SkinnedMesh(geo, suitMat);
  skinnedMesh.castShadow = !isSoftwareGl;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.frustumCulled = false;

  skinnedMesh.add(hips);
  const skeleton = new THREE.Skeleton(bones);
  root.add(skinnedMesh);
  root.updateMatrixWorld(true);
  skinnedMesh.bind(skeleton);

  // --- Secondary Bone-Attached Props ---
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: helmetColor,
    metalness: 0.35,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.9,
    roughness: 0.05,
    clearcoat: 1.0,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.42,
    metalness: 0.25,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.65,
    metalness: 0.15,
  });

  // Racing helmet & visor for marshal/pit_crew; sleek cap/head for audience spectator
  const helmGeo = new THREE.SphereGeometry(role === 'spectator' ? 0.132 : 0.148, 14, 10);
  const helmMesh = new THREE.Mesh(helmGeo, helmetMat);
  helmMesh.scale.set(0.95, 1.02, role === 'spectator' ? 1.0 : 1.08);
  helmMesh.position.set(0, 0.075, 0.01);
  helmMesh.castShadow = !isSoftwareGl;
  head.add(helmMesh);

  let visorGeo: THREE.BufferGeometry | null = null;
  if (role !== 'spectator') {
    visorGeo = new THREE.BoxGeometry(0.22, 0.085, 0.12);
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.082, 0.115);
    head.add(visor);
    disposables.push(visorGeo);
  } else {
    // Cap brim for audience fan silhouette
    visorGeo = new THREE.BoxGeometry(0.18, 0.03, 0.13);
    const brim = new THREE.Mesh(visorGeo, accentMat);
    brim.position.set(0, 0.12, 0.11);
    head.add(brim);
    disposables.push(visorGeo);
  }

  // Chest harness / hi-vis race marshal shoulder stripes attached to Chest bone
  const vestGeo = new THREE.BoxGeometry(0.39, 0.22, 0.27);
  const vest = new THREE.Mesh(vestGeo, accentMat);
  vest.position.set(0, 0.08, 0);
  chest.add(vest);

  // Gloved hands & boots attached to limb end bones
  const handGeo = new THREE.SphereGeometry(0.05, 8, 8);
  const lGlove = new THREE.Mesh(handGeo, bootMat);
  const rGlove = new THREE.Mesh(handGeo, bootMat);
  leftHand.add(lGlove);
  rightHand.add(rGlove);

  const bootGeo = new THREE.BoxGeometry(0.1, 0.09, 0.23);
  const lBoot = new THREE.Mesh(bootGeo, bootMat);
  lBoot.position.set(0, 0.0, 0.04);
  const rBoot = new THREE.Mesh(bootGeo, bootMat);
  rBoot.position.set(0, 0.0, 0.04);
  leftFoot.add(lBoot);
  rightFoot.add(rBoot);

  disposables.push(geo, suitMat, helmetMat, visorMat, accentMat, bootMat, helmGeo, vestGeo, handGeo, bootGeo);

  // Starter marshal holds the checkered flag attached directly to RightHand bone!
  if (role === 'marshal') {
    const poleGeo = new THREE.CylinderGeometry(0.016, 0.02, 1.05, 8);
    poleGeo.translate(0, 0.52, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.78, roughness: 0.28 });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(0, -0.02, 0.04);
    pole.rotation.x = Math.PI * 0.42;

    const flagTex = createCheckeredFlagTexture();
    const flagGeo = new THREE.PlaneGeometry(0.76, 0.52, 6, 4);
    flagGeo.translate(0.38, 0, 0);
    const flagMat = new THREE.MeshStandardMaterial({
      map: flagTex,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(0, 0.84, 0);
    flag.castShadow = !isSoftwareGl;
    pole.add(flag);
    rightHand.add(pole);

    disposables.push(poleGeo, poleMat, flagTex, flagGeo, flagMat);
  } else if (role === 'pit_crew') {
    // Pit crew holds a lollipop / glowing release wand
    const wandGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.45, 8);
    wandGeo.translate(0, 0.22, 0);
    const wandMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22ff66,
      emissiveIntensity: 1.8,
      roughness: 0.25,
      toneMapped: false,
    });
    const wand = new THREE.Mesh(wandGeo, wandMat);
    wand.rotation.x = Math.PI * 0.45;
    rightHand.add(wand);
    disposables.push(wandGeo, wandMat);
  }

  if (options.scale && options.scale !== 1) {
    root.scale.setScalar(options.scale);
  }

  // --- Motion Capture AnimationMixer Setup ---
  const mixer = new THREE.AnimationMixer(root);
  const clips = getMocapClips();
  const actions: Record<MocapClipName, THREE.AnimationAction> = {
    flag_wave: mixer.clipAction(clips.flag_wave),
    pit_signal: mixer.clipAction(clips.pit_signal),
    celebrate: mixer.clipAction(clips.celebrate),
    idle_breathe: mixer.clipAction(clips.idle_breathe),
    crowd_cheer: mixer.clipAction(clips.crowd_cheer),
  };

  let activeName: MocapClipName =
    options.initialClip ??
    (role === 'marshal' ? 'flag_wave' : role === 'pit_crew' ? 'pit_signal' : 'crowd_cheer');
  actions[activeName].play();

  const playClip = (name: MocapClipName, fadeSec = 0.35) => {
    if (name === activeName) return;
    const prev = actions[activeName];
    const next = actions[name];
    next.reset().setEffectiveWeight(1).fadeIn(fadeSec).play();
    prev.fadeOut(fadeSec);
    activeName = name;
  };

  // Start at a small random offset so multiple characters never move identically
  mixer.setTime(Math.random() * 1.4);

  return {
    root,
    mixer,
    actions,
    playClip,
    update: (dt: number) => {
      mixer.update(dt);
    },
    disposables,
  };
}
