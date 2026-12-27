import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RacingAudio, getEngineLabel } from './audio';
import { createCarMesh, createRiggedDriverRagdoll, type CarMeshRig } from './carMesh';
import { buildProceduralIbl, type IblResult } from './ibl';
import { CrispSharpenShader, MotionBlurShader } from './shaders';
import { loadGarageConfig, loadRecords, saveGarageConfig, saveRaceResult } from './storage';
import {
  evaluateChapterObjective,
  saveStoryChapterResult,
  type StoryChapter,
} from './story';
import { createParticleSprite } from './textures';
import { buildTrack, type BuiltTrack } from './trackBuilder';
import { TRACK_DEFINITIONS } from './tracks';
import {
  AI_RIVAL_PROFILES,
  CAR_LIVERIES,
  CAR_SPECS,
  RIM_FINISH_OPTIONS,
  type ActiveAssistFlags,
  type CameraMode,
  type CarModelId,
  type ControlState,
  type DriveAssistConfig,
  type GamePhase,
  type GarageConfig,
  type HandlingPreset,
  type HudSnapshot,
  type MinimapPoint,
  type QualityPreset,
  type RaceConfig,
  type RacerOfMatchAward,
  type RacerTelemetryPacket,
  type RemoteLabel,
  type RoomStatePayload,
  type StandingRow,
  type StoryResultSummary,
  type TimeOfDay,
  type WeatherMode,
} from './types';

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  size: number;
  isSpark: boolean;
  groundY: number;
}

interface SparkStreak {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  groundY: number;
  color: THREE.Color;
}

interface GlassShard {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  groundY: number;
  scale: number;
}

interface EjectedDriverState {
  active: boolean;
  timer: number;
  duration: number;
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  groundY: number;
}

interface RemoteTarget {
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
  receivedAtMs: number;
}

interface RacerState {
  id: string;
  code: string;
  name: string;
  colorHex: string;
  isPlayer: boolean;
  isRemote: boolean;
  model: CarModelId;
  remoteTarget: RemoteTarget | null;
  rig: CarMeshRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  speed: number;
  steerAngle: number;
  angularVel: number;
  wheelSpin: number;
  bodyPitch: number;
  bodyRoll: number;
  bodyHeave: number;
  suspPos: [number, number, number, number]; // FL, FR, RL, RR vertical displacement (m)
  suspVel: [number, number, number, number];
  manualGear: number;
  driftPoints: number;
  topSpeedKmh: number;
  overtakes: number;
  lastStandingRank: number;
  nitro: number;
  isBoosting: boolean;
  isDrifting: boolean;
  offTrack: boolean;
  onCurb: boolean;
  slipIntensity: number;
  aiSkill: number;
  aiPreferredLane: number;
  aiLaneOffset: number;
  aiLaneTimer: number;
  sampleIdx: number;
  lastProgressIdx: number;
  checkpointsHit: number;
  lap: number;
  lapStartMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  finished: boolean;
  finishTimeMs: number | null;
  totalProgress: number;
  wrongWay: boolean;
  brakeHeat: number;
  exhaustPopTimer: number;
  lastGear: number;
  skidAccum: number;
  isAirborne: boolean;
  airTime: number;
  airPitch: number;
  rampSlope: number;
  wasOnRamp: boolean;
  prevFwdSpeed: number;
  longG: number;
  latG: number;
  shiftCutTimer: number;
}

const _v2 = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _skidDummy = new THREE.Object3D();

const PARTICLE_COUNT = 220;
const SPARK_STREAK_COUNT = 180;
const GLASS_SHARD_COUNT = 64;
const SKID_POOL = 380;
const GEAR_THRESHOLDS = [0, 14, 27, 39, 50, 62, 82];

const RAIN_MAX_COUNT = 950;
const RAIN_MOBILE_COUNT = 420;
const RAIN_BOX_W = 54;
const RAIN_BOX_H = 26;

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const narrow = window.innerWidth < 860;
  const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (narrow && touch);
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onTrackMinimapReady: (points: MinimapPoint[]) => void;
  private onSendTelemetry: (packet: RacerTelemetryPacket) => void;

  private isSoftwareGl: boolean;
  private isMobileDevice: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private sharpenPass: ShaderPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private iblHandle: IblResult | null = null;
  private currentIblMood: TimeOfDay | null = null;

  private audio = new RacingAudio();
  private track: BuiltTrack | null = null;
  private racers: RacerState[] = [];
  private config: RaceConfig = {
    trackId: 'coastal',
    timeOfDay: 'golden',
    liveryId: CAR_LIVERIES[0].id,
    totalLaps: 3,
    handlingPreset: 'sport',
    transmission: 'auto',
    steerSensitivity: 1.0,
    weather: 'clear',
    quality: 'auto',
    assists: {
      racingLine: true,
      abs: true,
      tcs: true,
      brakeAssist: false,
      stabilityAssist: true,
    },
  };

  private phase: GamePhase = 'menu';
  private isMultiplayer = false;
  private isFreeRoam = false;
  private mpGoAtMs: number | null = null;
  private mpIsHost = false;
  private cameraMode: CameraMode = 'chase';
  private rearView = false;
  private roadMirrorRT: THREE.WebGLRenderTarget | null = null;
  private roadMirrorCam: THREE.PerspectiveCamera | null = null;
  private roadClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private rearMirrorRT: THREE.WebGLRenderTarget | null = null;
  private rearMirrorCam: THREE.PerspectiveCamera | null = null;
  private rearMirrorMat: THREE.MeshBasicMaterial | null = null;
  private introTimer = 0;
  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private raceTimeMs = 0;
  private elapsedTime = 0;
  private menuOrbitAngle = 0;
  private finishOrbitAngle = 0;
  private hudEmitAccum = 0;
  private netEmitAccum = 0;
  private camRoll = 0;
  private camShake = 0;
  private shiftKick = 0;
  private impactFlash = 0;
  private impactBlur = 0;
  private lapFlash: string | null = null;
  private lapFlashTimer = 0;
  private newRecord = false;
  private playerBestRecordMs: number | null = null;
  private racerOfMatch: RacerOfMatchAward | null = null;
  private activeStoryChapter: StoryChapter | null = null;
  private storyResult: StoryResultSummary | null = null;
  private assistFlags: ActiveAssistFlags = {
    absActive: false,
    tcsActive: false,
    stabilityActive: false,
    brakeWarn: false,
    brakeAssistActive: false,
  };

  private controls: ControlState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
    steerAnalog: 0,
  };

  private particles: Particle[] = [];
  private particlePoints: THREE.Points;
  private particlePosAttr: THREE.BufferAttribute;
  private particleColAttr: THREE.BufferAttribute;
  private particleCursor = 0;
  private garageConfig: GarageConfig = loadGarageConfig();
  private garageMode = false;
  private garageYaw = 0.65;
  private garagePitch = 0.28;
  private garageDist = 8.4;
  private geminiJoined = false;
  private geminiJoinTimer = 0;

  private sparks: SparkStreak[] = [];
  private sparkLines: THREE.LineSegments;
  private sparkPosAttr: THREE.BufferAttribute;
  private sparkColAttr: THREE.BufferAttribute;
  private sparkCursor = 0;
  private contactLight: THREE.PointLight;
  private contactLightLife = 0;

  private rainLines: THREE.LineSegments;
  private rainPosAttr: THREE.BufferAttribute;
  private rainOffsets: Float32Array;
  private rainSpeeds: Float32Array;
  private rainActiveCount = RAIN_MAX_COUNT;
  private rainWetBlend = 0;

  private shards: GlassShard[] = [];
  private shardInst: THREE.InstancedMesh;
  private shardGeo: THREE.BufferGeometry;
  private shardMat: THREE.MeshPhysicalMaterial;
  private shardCursor = 0;
  private ejectedDriver: EjectedDriverState | null = null;

  private skidInst: THREE.InstancedMesh;
  private skidGeo: THREE.PlaneGeometry;
  private skidMat: THREE.MeshBasicMaterial;
  private skidCursor = 0;

  private frameId = 0;
  private lastFrameTime = 0;
  private disposed = false;
  private contextLost = false;
  private resizeObserver: ResizeObserver | null = null;

  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleBlurBound: () => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onTrackMinimapReady: (points: MinimapPoint[]) => void,
    onSendTelemetry: (packet: RacerTelemetryPacket) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onTrackMinimapReady = onTrackMinimapReady;
    this.onSendTelemetry = onSendTelemetry;

    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobileDevice = detectMobileDevice();
    const effectiveMobile = this.isEffectiveMobile();
    this.rainActiveCount = effectiveMobile ? RAIN_MOBILE_COUNT : RAIN_MAX_COUNT;

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !effectiveMobile,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ACES Filmic tone mapping (applied once via OutputPass when EffectComposer runs)
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(this.getTargetPixelRatio());
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    this.scene = scene;
    const camera = new THREE.PerspectiveCamera(62, width / height, 0.25, 2800);
    this.camera = camera;

    // Post-processing: Selective Emissive Bloom + Radial Motion Blur + DLSS-style CAS Sharpen + ACES OutputPass
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(renderer);
      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width * 0.5), Math.floor(height * 0.5)),
        0.46, // crisp controlled strength
        0.38, // subtle halo radius
        0.92, // selective HDR threshold
      );
      const motionBlurPass = new ShaderPass(MotionBlurShader);
      const sharpenPass = new ShaderPass(CrispSharpenShader);
      const pr = this.getTargetPixelRatio();
      sharpenPass.uniforms.uResolution.value.set(width * pr, height * pr);
      sharpenPass.uniforms.uSharpness.value = this.getTargetSharpness();
      const outputPass = new OutputPass();
      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(motionBlurPass);
      composer.addPass(sharpenPass);
      composer.addPass(outputPass);
      this.composer = composer;
      this.bloomPass = bloomPass;
      this.motionBlurPass = motionBlurPass;
      this.sharpenPass = sharpenPass;

      // Real-time planar asphalt reflection pass + live rear-view car mirror pass (hardware GL)
      renderer.localClippingEnabled = true;
      const mirrorW = effectiveMobile ? 256 : 512;
      const mirrorH = effectiveMobile ? 144 : 288;
      this.roadMirrorRT = new THREE.WebGLRenderTarget(mirrorW, mirrorH, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.HalfFloatType,
      });
      this.roadMirrorCam = new THREE.PerspectiveCamera(62, width / height, 0.25, 2200);
      this.rearMirrorRT = new THREE.WebGLRenderTarget(effectiveMobile ? 160 : 256, effectiveMobile ? 80 : 128, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.HalfFloatType,
      });
      this.rearMirrorCam = new THREE.PerspectiveCamera(62, 2.0, 0.45, 1600);
      this.rearMirrorMat = new THREE.MeshBasicMaterial({
        map: this.rearMirrorRT.texture,
        color: 0xe6effc,
      });
    }

    // Procedural HDR equirectangular Image-Based Lighting (IBL) initialized via applyLightingMood
    const initialSun = new THREE.Vector3(0.62, 0.28, -0.7).normalize();
    this.iblHandle = buildProceduralIbl(renderer, this.config.timeOfDay, initialSun);
    this.currentIblMood = this.config.timeOfDay;
    scene.environment = this.iblHandle.envMap;

    // Soft warm/cool 3-point outdoor lighting rig with PCFSoftShadowMap
    this.hemiLight = new THREE.HemisphereLight(0xaad4ff, 0x5c5346, 0.78);
    scene.add(this.hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe2b8, 2.45);
    keyLight.position.set(85, 115, -75);
    keyLight.castShadow = !this.isSoftwareGl;
    const shadowRes = effectiveMobile ? 1024 : 2048;
    keyLight.shadow.mapSize.width = shadowRes;
    keyLight.shadow.mapSize.height = shadowRes;
    keyLight.shadow.radius = 2.6; // Crisp soft directional shadow penumbra
    const d = 44;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.camera.near = 12;
    keyLight.shadow.camera.far = 310;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.035;
    scene.add(keyLight);
    scene.add(keyLight.target);
    this.keyLight = keyLight;

    const rimLight = new THREE.DirectionalLight(0x9bd0ff, 0.65);
    rimLight.position.set(-70, 55, 90);
    scene.add(rimLight);
    this.rimLight = rimLight;

    // Particle pool
    const posArr = new Float32Array(PARTICLE_COUNT * 3);
    const colArr = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      posArr[i * 3 + 1] = -999;
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 1,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        color: new THREE.Color(1, 1, 1),
        size: 1,
        isSpark: false,
        groundY: 0,
      });
    }

    // Real high-velocity metal-scrape spark streak pool (LineSegments stretched along velocity)
    const sPosArr = new Float32Array(SPARK_STREAK_COUNT * 6);
    const sColArr = new Float32Array(SPARK_STREAK_COUNT * 6);
    for (let i = 0; i < SPARK_STREAK_COUNT; i++) {
      sPosArr[i * 6 + 1] = -999;
      sPosArr[i * 6 + 4] = -999;
      this.sparks.push({
        active: false,
        life: 0,
        maxLife: 0.4,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        groundY: 0,
        color: new THREE.Color(1, 0.78, 0.25),
      });
    }
    const sparkGeo = new THREE.BufferGeometry();
    this.sparkPosAttr = new THREE.BufferAttribute(sPosArr, 3);
    this.sparkColAttr = new THREE.BufferAttribute(sColArr, 3);
    sparkGeo.setAttribute('position', this.sparkPosAttr);
    sparkGeo.setAttribute('color', this.sparkColAttr);
    const sparkMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkLines = new THREE.LineSegments(sparkGeo, sparkMat);
    this.sparkLines.frustumCulled = false;
    scene.add(this.sparkLines);

    // Subtle localized dynamic spark contact PointLight illuminating asphalt & nearby paint
    this.contactLight = new THREE.PointLight(0xffb84d, 0, 14, 1.8);
    scene.add(this.contactLight);

    // 3D velocity-tilted falling rain streaks anchored around the camera
    this.rainOffsets = new Float32Array(RAIN_MAX_COUNT * 3);
    this.rainSpeeds = new Float32Array(RAIN_MAX_COUNT);
    const rainPosArr = new Float32Array(RAIN_MAX_COUNT * 2 * 3);
    for (let i = 0; i < RAIN_MAX_COUNT; i++) {
      this.rainOffsets[i * 3] = (Math.random() - 0.5) * RAIN_BOX_W;
      this.rainOffsets[i * 3 + 1] = Math.random() * RAIN_BOX_H;
      this.rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * RAIN_BOX_W;
      this.rainSpeeds[i] = 28 + Math.random() * 14;
    }
    const rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(rainPosArr, 3);
    this.rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('position', this.rainPosAttr);
    rainGeo.setDrawRange(0, this.rainActiveCount * 2);
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xd8ebff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    scene.add(this.rainLines);

    // Tempered windshield shatter glass shard InstancedMesh pool
    const shardShape = new Float32Array([
      0, 0.08, 0,
      -0.065, -0.055, 0,
      0.07, -0.03, 0,
    ]);
    this.shardGeo = new THREE.BufferGeometry();
    this.shardGeo.setAttribute('position', new THREE.BufferAttribute(shardShape, 3));
    this.shardGeo.computeVertexNormals();
    this.shardMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.3,
      roughness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    this.shardInst = new THREE.InstancedMesh(this.shardGeo, this.shardMat, GLASS_SHARD_COUNT);
    this.shardInst.frustumCulled = false;
    for (let i = 0; i < GLASS_SHARD_COUNT; i++) {
      this.shards.push({
        active: false,
        life: 0,
        maxLife: 1.2,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        groundY: 0,
        scale: 1,
      });
      _skidDummy.scale.set(0, 0, 0);
      _skidDummy.position.set(0, -999, 0);
      _skidDummy.updateMatrix();
      this.shardInst.setMatrixAt(i, _skidDummy.matrix);
    }
    this.shardInst.instanceMatrix.needsUpdate = true;
    scene.add(this.shardInst);
    const pGeo = new THREE.BufferGeometry();
    this.particlePosAttr = new THREE.BufferAttribute(posArr, 3);
    this.particleColAttr = new THREE.BufferAttribute(colArr, 3);
    pGeo.setAttribute('position', this.particlePosAttr);
    pGeo.setAttribute('color', this.particleColAttr);
    const pMat = new THREE.PointsMaterial({
      size: 2.35,
      map: createParticleSprite(),
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.particlePoints = new THREE.Points(pGeo, pMat);
    this.particlePoints.frustumCulled = false;
    scene.add(this.particlePoints);

    // Persistent asphalt tire skid mark ring pool
    this.skidGeo = new THREE.PlaneGeometry(0.36, 1.35);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0d11,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.skidInst = new THREE.InstancedMesh(this.skidGeo, this.skidMat, SKID_POOL);
    this.skidInst.frustumCulled = false;
    _skidDummy.scale.set(0, 0, 0);
    _skidDummy.position.set(0, -999, 0);
    _skidDummy.updateMatrix();
    for (let i = 0; i < SKID_POOL; i++) {
      this.skidInst.setMatrixAt(i, _skidDummy.matrix);
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
    scene.add(this.skidInst);

    this.rebuildSoloWorld(this.config);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.handleKeyDownBound = (e) => this.onKey(e, true);
    this.handleKeyUpBound = (e) => this.onKey(e, false);
    this.handleContextLostBound = (e) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.handleContextRestoredBound = () => {
      this.contextLost = false;
    };
    this.handleBlurBound = () => {
      this.controls.throttle = false;
      this.controls.brake = false;
      this.controls.left = false;
      this.controls.right = false;
      this.controls.drift = false;
      this.controls.boost = false;
      this.controls.steerAnalog = 0;
      this.rearView = false;
    };
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('blur', this.handleBlurBound);
    document.addEventListener('visibilitychange', this.handleBlurBound);
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastFrameTime = performance.now();
    this.emitHud();
    this.startLoop();
  }

  private isEffectiveMobile(): boolean {
    return this.config.quality === 'mobile' || (this.config.quality === 'auto' && this.isMobileDevice);
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    if (this.isEffectiveMobile()) return Math.min(window.devicePixelRatio || 1, 1.15);
    if (this.config.quality === 'ultra') return Math.min(window.devicePixelRatio || 1, 2.0);
    return Math.min(window.devicePixelRatio || 1, 1.65);
  }

  private getTargetSharpness(): number {
    if (this.isEffectiveMobile()) return 0.24;
    if (this.config.quality === 'ultra') return 0.58;
    return 0.46;
  }

  private applyQualitySettings(): void {
    const mobile = this.isEffectiveMobile();
    this.rainActiveCount = mobile ? RAIN_MOBILE_COUNT : RAIN_MAX_COUNT;
    this.rainLines.geometry.setDrawRange(0, this.rainActiveCount * 2);
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    const pr = this.getTargetPixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    if (this.composer && this.bloomPass) {
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(
        Math.floor(w * (mobile ? 0.35 : 0.5)),
        Math.floor(h * (mobile ? 0.35 : 0.5)),
      );
    }
    if (this.sharpenPass) {
      this.sharpenPass.uniforms.uResolution.value.set(w * pr, h * pr);
      this.sharpenPass.uniforms.uSharpness.value = this.getTargetSharpness();
    }
    if (this.roadMirrorRT && !this.isSoftwareGl) {
      const mw = mobile ? 256 : 512;
      const mh = mobile ? 144 : 288;
      if (this.roadMirrorRT.width !== mw) {
        this.roadMirrorRT.setSize(mw, mh);
      }
    }
    if (this.rearMirrorRT && !this.isSoftwareGl) {
      const rw = mobile ? 160 : 256;
      const rh = mobile ? 80 : 128;
      if (this.rearMirrorRT.width !== rw) {
        this.rearMirrorRT.setSize(rw, rh);
      }
    }
  }

  private applyLightingMood(timeOfDay: TimeOfDay, weather: WeatherMode = this.config.weather): void {
    const twilight = timeOfDay === 'twilight';
    const rainy = weather === 'rain';
    const fogColor = rainy
      ? twilight
        ? 0x1a2232
        : 0x6c7c8e
      : twilight
        ? 0x262a40
        : 0xdcc5a4;
    this.scene.background = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(
      fogColor,
      rainy ? (twilight ? 0.0036 : 0.0029) : twilight ? 0.0024 : 0.0016,
    );

    // Regenerate HDR equirectangular IBL cubemap whenever lighting mood changes
    if (this.currentIblMood !== timeOfDay) {
      this.iblHandle?.dispose();
      const sunVec = new THREE.Vector3(
        twilight ? -0.6 : 0.62,
        twilight ? 0.1 : 0.28,
        -0.7,
      ).normalize();
      this.iblHandle = buildProceduralIbl(this.renderer, timeOfDay, sunVec);
      this.currentIblMood = timeOfDay;
      this.scene.environment = this.iblHandle.envMap;
    }

    if (twilight) {
      this.hemiLight.color.setHex(rainy ? 0x52698c : 0x6378b5);
      this.hemiLight.groundColor.setHex(0x28232c);
      this.hemiLight.intensity = rainy ? 0.78 : 0.68;
      this.keyLight.color.setHex(rainy ? 0x9ab4d6 : 0xffb48a);
      this.keyLight.intensity = rainy ? 0.88 : 1.48;
      this.rimLight.color.setHex(0x60a5fa);
      this.rimLight.intensity = rainy ? 1.05 : 0.85;
      this.renderer.toneMappingExposure = rainy ? 1.08 : 1.16;
      if (this.bloomPass) {
        this.bloomPass.strength = rainy ? 0.68 : 0.62;
        this.bloomPass.threshold = rainy ? 0.82 : 0.88;
      }
    } else {
      this.hemiLight.color.setHex(rainy ? 0x8ea4be : 0xaad4ff);
      this.hemiLight.groundColor.setHex(rainy ? 0x3b4147 : 0x635943);
      this.hemiLight.intensity = rainy ? 0.92 : 0.82;
      this.keyLight.color.setHex(rainy ? 0xc8d8eb : 0xffe1b5);
      this.keyLight.intensity = rainy ? 1.25 : 2.48;
      this.rimLight.color.setHex(0x9bd0ff);
      this.rimLight.intensity = rainy ? 0.9 : 0.62;
      this.renderer.toneMappingExposure = rainy ? 0.96 : 1.04;
      if (this.bloomPass) {
        this.bloomPass.strength = rainy ? 0.44 : 0.36;
        this.bloomPass.threshold = rainy ? 0.88 : 0.96;
      }
    }
  }

  private clearWorld(): void {
    if (this.track) {
      this.scene.remove(this.track.group);
      this.track.disposables.forEach((d) => d.dispose());
      this.track = null;
    }
    for (const r of this.racers) {
      this.scene.remove(r.rig.root);
      r.rig.disposables.forEach((d) => d.dispose());
    }
    this.racers = [];
  }

  private resetParticles(): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles[i].active = false;
      this.particles[i].pos.set(0, -999, 0);
      this.particlePosAttr.setXYZ(i, 0, -999, 0);
    }
    this.particlePosAttr.needsUpdate = true;
    for (let i = 0; i < SPARK_STREAK_COUNT; i++) {
      this.sparks[i].active = false;
      this.sparkPosAttr.setXYZ(i * 2, 0, -999, 0);
      this.sparkPosAttr.setXYZ(i * 2 + 1, 0, -999, 0);
    }
    this.sparkPosAttr.needsUpdate = true;
    this.contactLight.intensity = 0;
    this.contactLightLife = 0;
    _skidDummy.scale.set(0, 0, 0);
    _skidDummy.position.set(0, -999, 0);
    _skidDummy.updateMatrix();
    for (let i = 0; i < GLASS_SHARD_COUNT; i++) {
      this.shards[i].active = false;
      this.shardInst.setMatrixAt(i, _skidDummy.matrix);
    }
    this.shardInst.instanceMatrix.needsUpdate = true;
    this.clearEjectedDriver();
    this.impactFlash = 0;
    this.impactBlur = 0;
    this.shiftKick = 0;
    _skidDummy.scale.set(0, 0, 0);
    _skidDummy.position.set(0, -999, 0);
    _skidDummy.updateMatrix();
    for (let i = 0; i < SKID_POOL; i++) {
      this.skidInst.setMatrixAt(i, _skidDummy.matrix);
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidCursor = 0;
  }

  private spawnRacerOnGrid(def: {
    id: string;
    code: string;
    name: string;
    model: CarModelId;
    body: number;
    hex: string;
    accent: number;
    helmet: number;
    isPlayer: boolean;
    isRemote: boolean;
    skill: number;
    lane: number;
    slotIdx: number;
  }): void {
    if (!this.track) return;
    const twilight = this.config.timeOfDay === 'twilight';
    const sampleCount = this.track.samples.length;

    const rimFinish = def.isPlayer
      ? RIM_FINISH_OPTIONS.find((r) => r.id === this.garageConfig.rimFinish)?.color
      : undefined;

    const rig = createCarMesh({
      bodyColor: def.body,
      accentColor: def.accent,
      helmetColor: def.helmet,
      isSoftwareGl: this.isSoftwareGl,
      isPlayer: def.isPlayer,
      twilight,
      model: def.model,
      rimColorOverride: rimFinish,
    });
    this.scene.add(rig.root);

    const idx = (sampleCount - 3 - def.slotIdx * 2 + sampleCount) % sampleCount;
    const sample = this.track.samples[idx];
    const lateral = def.slotIdx % 2 === 0 ? -3.1 : 3.1;
    const pos = new THREE.Vector3(
      sample.position.x + sample.right.x * lateral,
      sample.position.y,
      sample.position.z + sample.right.z * lateral,
    );
    const heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    rig.root.position.copy(pos);
    rig.root.rotation.y = heading;

    // Bind live rear-view render target onto player car's side & interior mirrors
    if (def.isPlayer && this.rearMirrorMat) {
      for (const m of rig.mirrorMeshes) {
        m.material = this.rearMirrorMat;
      }
    }

    this.racers.push({
      id: def.id,
      code: def.code,
      name: def.name,
      colorHex: def.hex,
      isPlayer: def.isPlayer,
      isRemote: def.isRemote,
      model: def.model,
      remoteTarget: null,
      rig,
      pos,
      vel: new THREE.Vector3(),
      heading,
      speed: 0,
      steerAngle: 0,
      angularVel: 0,
      wheelSpin: 0,
      bodyPitch: 0,
      bodyRoll: 0,
      bodyHeave: 0,
      suspPos: [0, 0, 0, 0],
      suspVel: [0, 0, 0, 0],
      manualGear: 1,
      driftPoints: 0,
      topSpeedKmh: 0,
      overtakes: 0,
      lastStandingRank: def.slotIdx + 1,
      nitro: 45,
      isBoosting: false,
      isDrifting: false,
      offTrack: false,
      onCurb: false,
      slipIntensity: 0,
      aiSkill: def.skill,
      aiPreferredLane: def.lane,
      aiLaneOffset: def.lane * (this.track.definition.roadWidth * 0.3),
      aiLaneTimer: 1.5 + Math.random() * 2,
      sampleIdx: idx,
      lastProgressIdx: idx,
      checkpointsHit: 0,
      lap: 1,
      lapStartMs: 0,
      lastLapMs: null,
      bestLapMs: null,
      finished: false,
      finishTimeMs: null,
      totalProgress: -def.slotIdx * 0.02,
      wrongWay: false,
      brakeHeat: 0,
      exhaustPopTimer: 0,
      lastGear: 1,
      skidAccum: 0,
      isAirborne: false,
      airTime: 0,
      airPitch: 0,
      rampSlope: 0,
      wasOnRamp: false,
      prevFwdSpeed: 0,
      longG: 0,
      latG: 0,
      shiftCutTimer: 0,
    });
  }

  private rebuildSoloWorld(config: RaceConfig): void {
    this.config = { ...config };
    this.clearWorld();
    this.applyLightingMood(config.timeOfDay);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const trackDef = TRACK_DEFINITIONS[config.trackId];
    this.track = buildTrack(trackDef, config.timeOfDay, maxAniso, this.isSoftwareGl);
    this.scene.add(this.track.group);
    this.onTrackMinimapReady(this.track.minimapPoints);

    const saved = loadRecords();
    this.playerBestRecordMs = saved[config.trackId].bestLapMs;

    const playerLivery =
      CAR_LIVERIES.find((l) => l.id === config.liveryId) ?? CAR_LIVERIES[0];

    const skillBoost = this.activeStoryChapter?.rivalSkillBoost ?? 0;
    if (!this.isFreeRoam) {
      for (let i = 0; i < 3; i++) {
        const p = AI_RIVAL_PROFILES[i];
        this.spawnRacerOnGrid({
          id: `ai-${i}`,
          code: p.code,
          name: p.name,
          model: p.model,
          body: p.body,
          hex: p.hex,
          accent: p.accent,
          helmet: p.helmet,
          isPlayer: false,
          isRemote: false,
          skill: THREE.MathUtils.clamp(p.skill + skillBoost, 0.84, 1.04),
          lane: p.preferredLane,
          slotIdx: i,
        });
      }
    }

    const playerModel = this.garageConfig.modelOverride ?? playerLivery.model;
    const playerBody = this.garageConfig.paintHex
      ? parseInt(this.garageConfig.paintHex.replace('#', ''), 16)
      : playerLivery.body;
    const playerHex = this.garageConfig.paintHex ?? playerLivery.hex;
    const playerAccent = this.garageConfig.accentHex
      ? parseInt(this.garageConfig.accentHex.replace('#', ''), 16)
      : playerLivery.accent;

    this.spawnRacerOnGrid({
      id: 'player',
      code: playerLivery.code,
      name: 'You',
      model: playerModel,
      body: playerBody,
      hex: playerHex,
      accent: playerAccent,
      helmet: playerLivery.helmet,
      isPlayer: true,
      isRemote: false,
      skill: 1,
      lane: 0,
      slotIdx: this.isFreeRoam ? 0 : 3,
    });

    this.track.setRacingLineVisible(config.assists.racingLine);
    this.track.setWeather(config.weather);
    this.resetParticles();
    this.setGantryLights('off');
    this.positionCameraImmediate();
  }

  private rebuildMultiplayerWorld(room: RoomStatePayload, myPlayerId: string): void {
    this.config = {
      ...this.config,
      trackId: room.trackId,
      timeOfDay: room.timeOfDay,
      liveryId:
        room.players.find((p) => p.id === myPlayerId)?.liveryId ?? this.config.liveryId,
      totalLaps: room.totalLaps,
    };
    this.clearWorld();
    this.applyLightingMood(room.timeOfDay);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const trackDef = TRACK_DEFINITIONS[room.trackId];
    this.track = buildTrack(trackDef, room.timeOfDay, maxAniso, this.isSoftwareGl);
    this.scene.add(this.track.group);
    this.onTrackMinimapReady(this.track.minimapPoints);

    const saved = loadRecords();
    this.playerBestRecordMs = saved[room.trackId].bestLapMs;

    const usedSlots = new Set<number>();
    for (const p of room.players) {
      usedSlots.add(p.slotIdx);
      const liv = CAR_LIVERIES.find((l) => l.id === p.liveryId) ?? CAR_LIVERIES[0];
      const isMe = p.id === myPlayerId;
      this.spawnRacerOnGrid({
        id: p.id,
        code: p.name.slice(0, 3).toUpperCase(),
        name: isMe ? `${p.name} (You)` : p.name,
        model: liv.model,
        body: liv.body,
        hex: liv.hex,
        accent: liv.accent,
        helmet: liv.helmet,
        isPlayer: isMe,
        isRemote: !isMe,
        skill: 1,
        lane: 0,
        slotIdx: p.slotIdx,
      });
    }

    // Fill open grid slots with AI racers when enabled by room host
    if (room.fillAi) {
      let aiIdx = 0;
      for (let slot = 0; slot < 4; slot++) {
        if (usedSlots.has(slot)) continue;
        const prof = AI_RIVAL_PROFILES[aiIdx % AI_RIVAL_PROFILES.length];
        // Host simulates the AI cars in multiplayer and broadcasts their telemetry
        this.spawnRacerOnGrid({
          id: `mp-ai-${slot}`,
          code: prof.code,
          name: prof.name,
          model: prof.model,
          body: prof.body,
          hex: prof.hex,
          accent: prof.accent,
          helmet: prof.helmet,
          isPlayer: false,
          isRemote: !this.mpIsHost,
          skill: prof.skill,
          lane: prof.preferredLane,
          slotIdx: slot,
        });
        aiIdx++;
      }
    }

    this.track.setRacingLineVisible(this.config.assists.racingLine);
    this.track.setWeather(this.config.weather);
    this.resetParticles();
    this.setGantryLights('r1');
    this.positionCameraImmediate();
  }

  private setGantryLights(state: 'off' | 'r1' | 'r2' | 'r3' | 'green'): void {
    if (!this.track) return;
    this.track.gantryLights.forEach((mat, i) => {
      if (state === 'off') {
        mat.color.setHex(0x262b36);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (state === 'green') {
        mat.color.setHex(0x22c55e);
        mat.emissive.setHex(0x22ff66);
        mat.emissiveIntensity = 3.2;
      } else {
        const count = state === 'r1' ? 1 : state === 'r2' ? 2 : 4;
        const lit = i < count;
        mat.color.setHex(lit ? 0xef4444 : 0x262b36);
        mat.emissive.setHex(lit ? 0xff2222 : 0x000000);
        mat.emissiveIntensity = lit ? 3.1 : 0;
      }
    });
  }

  // --- Public API ---

  updateConfig(partial: Partial<RaceConfig>): void {
    const worldChanged =
      (partial.trackId !== undefined && partial.trackId !== this.config.trackId) ||
      (partial.timeOfDay !== undefined && partial.timeOfDay !== this.config.timeOfDay) ||
      (partial.liveryId !== undefined && partial.liveryId !== this.config.liveryId) ||
      (partial.totalLaps !== undefined && partial.totalLaps !== this.config.totalLaps);

    const next: RaceConfig = {
      ...this.config,
      ...partial,
      assists: partial.assists ? { ...this.config.assists, ...partial.assists } : this.config.assists,
    };
    this.config = next;
    this.track?.setRacingLineVisible(next.assists.racingLine);
    if (partial.weather !== undefined) {
      this.applyLightingMood(next.timeOfDay, next.weather);
      this.track?.setWeather(next.weather);
    }
    if (partial.quality !== undefined) {
      this.applyQualitySettings();
    }

    // Allow live tuning of handling, gearbox, assists, weather, quality, and steering sensitivity without rebuilding the world
    if (worldChanged && !this.isMultiplayer) {
      this.rebuildSoloWorld(next);
    }
    this.emitHud();
  }

  updateAssists(partial: Partial<DriveAssistConfig>): void {
    const nextAssists: DriveAssistConfig = {
      ...this.config.assists,
      ...partial,
    };
    this.config = { ...this.config, assists: nextAssists };
    this.track?.setRacingLineVisible(nextAssists.racingLine);
    this.emitHud();
  }

  toggleRacingLine(): void {
    this.updateAssists({ racingLine: !this.config.assists.racingLine });
  }

  setLobbyPreview(phase: 'menu' | 'lobby'): void {
    this.phase = phase;
    this.emitHud();
  }

  startStoryChapter(chapter: StoryChapter): void {
    this.audio.unlock();
    this.isMultiplayer = false;
    this.isFreeRoam = false;
    this.garageMode = false;
    this.clearEjectedDriver();
    this.scheduleGeminiWildcard();
    this.mpGoAtMs = null;
    this.mpIsHost = false;
    this.rearView = false;
    this.racerOfMatch = null;
    this.activeStoryChapter = chapter;
    this.storyResult = null;
    this.finishOrbitAngle = 0;
    this.assistFlags = {
      absActive: false,
      tcsActive: false,
      stabilityActive: false,
      brakeWarn: false,
      brakeAssistActive: false,
    };
    const nextConfig: RaceConfig = {
      ...this.config,
      trackId: chapter.trackId,
      timeOfDay: chapter.timeOfDay,
      totalLaps: chapter.totalLaps,
    };
    this.rebuildSoloWorld(nextConfig);
    this.phase = 'intro';
    this.introTimer = 0;
    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.raceTimeMs = 0;
    this.lapFlash = null;
    this.lapFlashTimer = 0;
    this.newRecord = false;
    this.setGantryLights('r1');
    this.track?.setCharacterMood('active');
    this.emitHud();
  }

  startFreeRoam(): void {
    this.audio.unlock();
    this.isMultiplayer = false;
    this.isFreeRoam = true;
    this.garageMode = false;
    this.clearEjectedDriver();
    this.geminiJoined = false;
    this.geminiJoinTimer = 0;
    this.mpGoAtMs = null;
    this.mpIsHost = false;
    this.rearView = false;
    this.racerOfMatch = null;
    this.activeStoryChapter = null;
    this.storyResult = null;
    this.finishOrbitAngle = 0;
    this.assistFlags = {
      absActive: false,
      tcsActive: false,
      stabilityActive: false,
      brakeWarn: false,
      brakeAssistActive: false,
    };
    this.rebuildSoloWorld(this.config);
    this.phase = 'racing';
    this.raceTimeMs = 0;
    this.lapFlash = 'Free Roam';
    this.lapFlashTimer = 1.8;
    this.newRecord = false;
    this.setGantryLights('off');
    this.track?.setCharacterMood('active');
    this.emitHud();
  }

  startSoloRace(): void {
    this.audio.unlock();
    this.isMultiplayer = false;
    this.isFreeRoam = false;
    this.garageMode = false;
    this.clearEjectedDriver();
    this.scheduleGeminiWildcard();
    this.mpGoAtMs = null;
    this.mpIsHost = false;
    this.rearView = false;
    this.racerOfMatch = null;
    this.activeStoryChapter = null;
    this.storyResult = null;
    this.finishOrbitAngle = 0;
    this.assistFlags = {
      absActive: false,
      tcsActive: false,
      stabilityActive: false,
      brakeWarn: false,
      brakeAssistActive: false,
    };
    this.rebuildSoloWorld(this.config);
    this.phase = 'intro';
    this.introTimer = 0;
    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.raceTimeMs = 0;
    this.lapFlash = null;
    this.lapFlashTimer = 0;
    this.newRecord = false;
    this.setGantryLights('r1');
    this.track?.setCharacterMood('active');
    this.emitHud();
  }

  skipIntro(): void {
    if (this.phase !== 'intro') return;
    this.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.positionCameraImmediate();
    this.emitHud();
  }

  startMultiplayerRace(room: RoomStatePayload, myPlayerId: string, goAtMs: number): void {
    this.audio.unlock();
    this.isMultiplayer = true;
    this.isFreeRoam = false;
    this.rearView = false;
    this.racerOfMatch = null;
    this.activeStoryChapter = null;
    this.storyResult = null;
    this.finishOrbitAngle = 0;
    this.assistFlags = {
      absActive: false,
      tcsActive: false,
      stabilityActive: false,
      brakeWarn: false,
      brakeAssistActive: false,
    };
    this.mpGoAtMs = goAtMs;
    this.mpIsHost = room.players.some((p) => p.id === myPlayerId && p.isHost);
    this.rebuildMultiplayerWorld(room, myPlayerId);
    this.phase = 'countdown';
    this.countdownTimer = Math.max(0.1, (goAtMs - Date.now()) / 1000);
    this.lastCountdownBeep = 4;
    this.raceTimeMs = 0;
    this.lapFlash = null;
    this.lapFlashTimer = 0;
    this.newRecord = false;
    this.setGantryLights('r1');
    this.track?.setCharacterMood('active');
    this.emitHud();
  }

  applyRemoteTelemetry(playerId: string, packet: RacerTelemetryPacket): void {
    // Allow host AI packet ids to match spawned mp-ai-* cars
    const targetId = packet.id || playerId;
    const racer = this.racers.find((r) => r.id === targetId && r.isRemote);
    if (!racer) return;
    racer.remoteTarget = {
      ...packet,
      receivedAtMs: performance.now(),
    };
  }

  togglePause(): void {
    if (this.isMultiplayer) return; // Never freeze live multiplayer session
    if (this.phase === 'racing') {
      this.phase = 'paused';
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = 'racing';
      this.lastFrameTime = performance.now();
      this.emitHud();
    }
  }

  setGarageMode(active: boolean): void {
    this.garageMode = active;
    if (active) {
      this.garageYaw = 0.65;
      this.garagePitch = 0.24;
      this.garageDist = 7.6;
      this.updateCameraMenu();
    }
    this.emitHud();
  }

  orbitGarage(deltaYaw: number, deltaPitch: number, deltaZoom = 0): void {
    this.garageYaw += deltaYaw;
    this.garagePitch = THREE.MathUtils.clamp(this.garagePitch + deltaPitch, 0.08, 0.92);
    this.garageDist = THREE.MathUtils.clamp(this.garageDist + deltaZoom, 5.2, 13.5);
  }

  captureGarageSnapshot(): string | null {
    try {
      this.updateCameraMenu();
      const player = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
      if (!this.isSoftwareGl && this.track && player) {
        this.renderRoadMirror(player);
        this.renderCarRearMirror(player);
      }
      if (this.composer) {
        const prevSharp = this.sharpenPass?.uniforms.uSharpness.value;
        if (this.sharpenPass && !this.isEffectiveMobile()) {
          this.sharpenPass.uniforms.uSharpness.value = 0.68;
        }
        this.composer.render();
        if (this.sharpenPass && prevSharp !== undefined) {
          this.sharpenPass.uniforms.uSharpness.value = prevSharp;
        }
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  updateGarageConfig(cfg: GarageConfig): void {
    this.garageConfig = cfg;
    saveGarageConfig(cfg);
    if (!this.isMultiplayer && (this.phase === 'menu' || this.garageMode)) {
      this.rebuildSoloWorld(this.config);
    }
    this.emitHud();
  }

  private scheduleGeminiWildcard(): void {
    this.geminiJoined = false;
    // Randomly enter race between 9 and 22 seconds into solo/story races
    this.geminiJoinTimer = 9 + Math.random() * 13;
  }

  private spawnGeminiWildcard(): void {
    if (!this.track || this.geminiJoined || this.isMultiplayer || this.isFreeRoam) return;
    const player = this.racers.find((r) => r.isPlayer);
    if (!player) return;
    this.geminiJoined = true;

    const sampleCount = this.track.samples.length;
    const spawnIdx = (player.sampleIdx - 12 + sampleCount) % sampleCount;
    const sample = this.track.samples[spawnIdx];
    const lateral = (Math.random() > 0.5 ? 1 : -1) * 2.8;
    const pos = new THREE.Vector3(
      sample.position.x + sample.right.x * lateral,
      sample.position.y,
      sample.position.z + sample.right.z * lateral,
    );
    const heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    const twilight = this.config.timeOfDay === 'twilight';

    const rig = createCarMesh({
      bodyColor: 0x4f46e5,
      accentColor: 0x22d3ee,
      helmetColor: 0x38bdf8,
      isSoftwareGl: this.isSoftwareGl,
      isPlayer: false,
      twilight,
      model: 'gemini',
      rimColorOverride: 0x38bdf8,
    });
    rig.root.position.copy(pos);
    rig.root.rotation.y = heading;
    this.scene.add(rig.root);

    this.racers.push({
      id: 'gemini-wildcard',
      code: 'GEM',
      name: 'Gemini X1',
      colorHex: '#22d3ee',
      isPlayer: false,
      isRemote: false,
      model: 'gemini',
      remoteTarget: null,
      rig,
      pos,
      vel: new THREE.Vector3(sample.tangent.x * 48, 0, sample.tangent.z * 48),
      heading,
      speed: 48,
      steerAngle: 0,
      angularVel: 0,
      wheelSpin: 0,
      bodyPitch: 0,
      bodyRoll: 0,
      bodyHeave: 0,
      suspPos: [0, 0, 0, 0],
      suspVel: [0, 0, 0, 0],
      manualGear: 1,
      driftPoints: 0,
      topSpeedKmh: 0,
      overtakes: 0,
      lastStandingRank: this.racers.length + 1,
      nitro: 95,
      isBoosting: true,
      isDrifting: false,
      offTrack: false,
      onCurb: false,
      slipIntensity: 0,
      aiSkill: 1.03,
      aiPreferredLane: 0.0,
      aiLaneOffset: lateral,
      aiLaneTimer: 1.4,
      sampleIdx: spawnIdx,
      lastProgressIdx: spawnIdx,
      checkpointsHit: player.checkpointsHit,
      lap: player.lap,
      lapStartMs: this.raceTimeMs,
      lastLapMs: null,
      bestLapMs: null,
      finished: false,
      finishTimeMs: null,
      totalProgress: Math.max(0, player.totalProgress - 0.05),
      wrongWay: false,
      brakeHeat: 0,
      exhaustPopTimer: 0,
      lastGear: 4,
      skidAccum: 0,
      isAirborne: false,
      airTime: 0,
      airPitch: 0,
      rampSlope: 0,
      wasOnRamp: false,
      prevFwdSpeed: 32,
      longG: 0,
      latG: 0,
      shiftCutTimer: 0,
    });

    // Dramatic cyan spark burst marking wildcard entry
    this.spawnSparkBurst(pos.x, pos.y + 0.5, pos.z, 0, 1, 24, true);
    this.lapFlash = 'Gemini X1 Joined!';
    this.lapFlashTimer = 2.6;
    this.emitHud();
  }

  private clearEjectedDriver(): void {
    if (!this.ejectedDriver) return;
    this.scene.remove(this.ejectedDriver.group);
    for (const d of this.ejectedDriver.disposables) d.dispose();
    this.ejectedDriver = null;
    const player = this.racers.find((r) => r.isPlayer);
    if (player) player.rig.helmetMesh.visible = true;
  }

  private triggerDriverEjection(racer: RacerState, dirX: number, dirZ: number, speed: number): void {
    if (!racer.isPlayer || this.ejectedDriver?.active) return;

    const fx = Math.sin(racer.heading);
    const fz = Math.cos(racer.heading);
    const suitColor = parseInt(racer.colorHex.replace('#', ''), 16) || 0xdc2626;
    const rag = createRiggedDriverRagdoll(suitColor, 0xf8fafc);
    const startY = racer.pos.y + (racer.model === 'gle' ? 1.42 : 0.98);
    const startX = racer.pos.x + fx * 0.95;
    const startZ = racer.pos.z + fz * 0.95;
    rag.group.position.set(startX, startY, startZ);
    this.scene.add(rag.group);

    // Hide helmet inside the car while driver flies out through the shattered windshield!
    racer.rig.helmetMesh.visible = false;

    const launchMag = Math.min(28, 12 + speed * 0.55);
    this.ejectedDriver = {
      active: true,
      timer: 0,
      duration: 2.65,
      group: rag.group,
      disposables: rag.disposables,
      pos: new THREE.Vector3(startX, startY, startZ),
      vel: new THREE.Vector3(
        (dirX * 0.55 + fx * 0.45) * launchMag,
        7.8 + Math.min(6.5, speed * 0.18),
        (dirZ * 0.55 + fz * 0.45) * launchMag,
      ),
      rot: new THREE.Euler(0, racer.heading, 0),
      rotVel: new THREE.Vector3(
        8.5 + Math.random() * 5,
        (Math.random() - 0.5) * 9,
        6.5 + Math.random() * 6,
      ),
      groundY: racer.pos.y + 0.35,
    };

    // Shattered tempered windshield glass burst flying outward with driver
    for (let i = 0; i < 36; i++) {
      const sh = this.shards[this.shardCursor];
      this.shardCursor = (this.shardCursor + 1) % GLASS_SHARD_COUNT;
      sh.active = true;
      sh.life = 0;
      sh.maxLife = 1.25 + Math.random() * 0.9;
      sh.pos.set(
        startX + (Math.random() - 0.5) * 0.9,
        startY + (Math.random() - 0.5) * 0.45,
        startZ + (Math.random() - 0.5) * 0.9,
      );
      sh.vel.set(
        (dirX * 0.4 + fx * 0.6) * (6 + Math.random() * 14) + (Math.random() - 0.5) * 7,
        3.2 + Math.random() * 6.5,
        (dirZ * 0.4 + fz * 0.6) * (6 + Math.random() * 14) + (Math.random() - 0.5) * 7,
      );
      sh.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      sh.rotVel.set(
        (Math.random() - 0.5) * 20,
        (Math.random() - 0.5) * 20,
        (Math.random() - 0.5) * 20,
      );
      sh.groundY = racer.pos.y + 0.08;
      sh.scale = 0.7 + Math.random() * 1.45;
    }

    this.lapFlash = 'Ejected!';
    this.lapFlashTimer = 2.4;
    this.emitHud();
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    count: number,
    cyan = false,
  ): void {
    for (let s = 0; s < count; s++) {
      const sp = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_STREAK_COUNT;
      const spread = 6 + Math.random() * 18;
      const dirSign = s % 3 === 0 ? -1 : 1;
      const hot = Math.random();
      sp.active = true;
      sp.life = 0;
      sp.maxLife = 0.22 + Math.random() * 0.36;
      sp.pos.set(
        x + (Math.random() - 0.5) * 0.35,
        y + (Math.random() - 0.5) * 0.25,
        z + (Math.random() - 0.5) * 0.35,
      );
      sp.vel.set(
        nx * dirSign * spread * 0.55 + (Math.random() - 0.5) * spread,
        2.8 + Math.random() * 9.5,
        nz * dirSign * spread * 0.55 + (Math.random() - 0.5) * spread,
      );
      sp.groundY = Math.max(0, y - 0.36);
      if (cyan) {
        sp.color.setRGB(0.65 + hot * 1.8, 2.2 + hot * 1.2, 3.6);
      } else if (hot > 0.72) {
        // White-hot titanium metal core spark
        sp.color.setRGB(4.2, 3.6, 2.4);
      } else if (hot > 0.32) {
        // Molten gold steel spark
        sp.color.setRGB(3.6, 2.1, 0.45);
      } else {
        // Glowing ember orange spark tail
        sp.color.setRGB(2.8, 0.95, 0.16);
      }
    }
  }

  returnToMenu(): void {
    this.isMultiplayer = false;
    this.isFreeRoam = false;
    this.garageMode = false;
    this.clearEjectedDriver();
    this.mpGoAtMs = null;
    this.rearView = false;
    this.racerOfMatch = null;
    this.activeStoryChapter = null;
    this.storyResult = null;
    this.phase = 'menu';
    this.lapFlash = null;
    this.setGantryLights('off');
    this.rebuildSoloWorld(this.config);
    this.emitHud();
  }

  cycleCamera(): void {
    const modes: CameraMode[] = ['chase', 'far', 'hood', 'bumper', 'cockpit', 'broadcast'];
    const next = (modes.indexOf(this.cameraMode) + 1) % modes.length;
    this.cameraMode = modes[next];
    this.emitHud();
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitHud();
  }

  setRearView(active: boolean): void {
    this.rearView = active;
    this.emitHud();
  }

  shiftGear(delta: -1 | 1): void {
    if (this.config.transmission !== 'manual') return;
    const player = this.racers.find((r) => r.isPlayer);
    if (!player) return;
    const nextGear = THREE.MathUtils.clamp(player.manualGear + delta, 1, 6);
    if (nextGear !== player.manualGear) {
      player.manualGear = nextGear;
      player.shiftCutTimer = delta > 0 ? 0.08 : 0.04;
      player.exhaustPopTimer = 0.12;
      this.shiftKick = delta > 0 ? 0.9 : 0.45;
      this.audio.playGearShift(delta > 0);
    }
    this.emitHud();
  }

  resetPlayerToTrack(): void {
    if (!this.track || (this.phase !== 'racing' && this.phase !== 'paused')) return;
    const player = this.racers.find((r) => r.isPlayer);
    if (!player) return;
    const sample = this.track.samples[player.sampleIdx] ?? this.track.samples[0];
    player.pos.copy(sample.position);
    player.vel.set(0, 0, 0);
    player.speed = 0;
    player.prevFwdSpeed = 0;
    player.angularVel = 0;
    player.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    player.suspPos = [0, 0, 0, 0];
    player.suspVel = [0, 0, 0, 0];
    player.isAirborne = false;
    player.airTime = 0;
    player.airPitch = 0;
    player.rampSlope = 0;
    player.wasOnRamp = false;
    player.longG = 0;
    player.latG = 0;
    player.wrongWay = false;
    player.manualGear = 1;
    player.rig.root.position.copy(player.pos);
    player.rig.root.rotation.y = player.heading;
    player.rig.bodyGroup.rotation.x = 0;
    this.emitHud();
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  setControl(key: keyof ControlState, value: boolean | number): void {
    this.audio.unlock();
    (this.controls as unknown as Record<string, boolean | number>)[key] = value;
  }

  private onKey(e: KeyboardEvent, pressed: boolean): void {
    // Ignore driving hotkeys while typing in lobby name/code inputs
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (pressed) {
      this.audio.unlock();
      if (this.phase === 'intro' && !e.repeat && (code === 'Space' || code === 'Enter')) {
        this.skipIntro();
        return;
      }
      if (code === 'KeyC' && !e.repeat) {
        this.cycleCamera();
        return;
      }
      if (code === 'KeyM' && !e.repeat) {
        this.toggleMute();
        return;
      }
      if (code === 'KeyQ' && !e.repeat && this.config.transmission === 'manual') {
        this.shiftGear(-1);
        return;
      }
      if (code === 'KeyE' && !e.repeat && this.config.transmission === 'manual') {
        this.shiftGear(1);
        return;
      }
      if (code === 'Backspace' && !e.repeat) {
        e.preventDefault();
        this.resetPlayerToTrack();
        return;
      }
      if ((code === 'Escape' || code === 'KeyP') && !e.repeat && !this.isMultiplayer) {
        if (this.phase === 'racing' || this.phase === 'paused') {
          this.togglePause();
        }
        return;
      }
      if (code === 'KeyL' && !e.repeat) {
        this.toggleRacingLine();
        return;
      }
      if (
        code === 'KeyR' &&
        !e.repeat &&
        !this.isMultiplayer &&
        (this.phase === 'racing' || this.phase === 'paused')
      ) {
        if (this.activeStoryChapter) {
          this.startStoryChapter(this.activeStoryChapter);
        } else {
          this.startSoloRace();
        }
        return;
      }
    }

    if (code === 'KeyB') this.setRearView(pressed);
    if (code === 'KeyW' || code === 'ArrowUp') this.controls.throttle = pressed;
    if (code === 'KeyS' || code === 'ArrowDown') this.controls.brake = pressed;
    if (code === 'KeyA' || code === 'ArrowLeft') this.controls.left = pressed;
    if (code === 'KeyD' || code === 'ArrowRight') this.controls.right = pressed;
    if (code === 'Space') this.controls.drift = pressed;
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.controls.boost = pressed;
    } else if (code === 'KeyE' && this.config.transmission === 'auto') {
      this.controls.boost = pressed;
    }
  }

  private handleResize(): void {
    this.isMobileDevice = detectMobileDevice();
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyQualitySettings();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (!this.contextLost) {
        this.step(dt);
        this.updateRain(dt);
        if (!this.isSoftwareGl && this.track) {
          const player = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
          if (player) {
            this.renderRoadMirror(player);
            this.renderCarRearMirror(player);
          }
        }
        if (this.composer) {
          this.composer.render();
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  /** Animates 3D velocity-tilted falling rain streaks and drives GTA V filmic finishing uniforms. */
  private updateRain(dt: number): void {
    const rainy = this.config.weather === 'rain';
    const twilight = this.config.timeOfDay === 'twilight';
    this.rainWetBlend = THREE.MathUtils.damp(this.rainWetBlend, rainy ? 1 : 0, 3.2, dt);

    const player = this.racers.find((r) => r.isPlayer);
    const speedRatio = player ? Math.min(1, Math.abs(player.speed) / 72) : 0;

    if (this.sharpenPass) {
      this.sharpenPass.uniforms.uWetTint.value = this.rainWetBlend;
      this.sharpenPass.uniforms.uTime.value = this.elapsedTime;
      this.sharpenPass.uniforms.uWarmth.value = THREE.MathUtils.damp(
        this.sharpenPass.uniforms.uWarmth.value,
        twilight ? 0.08 : 0.85,
        4,
        dt,
      );
      const targetCa =
        this.phase === 'racing'
          ? 0.0007 + speedRatio * 0.0014 + (player?.isBoosting ? 0.0022 : 0) + this.impactFlash * 0.004
          : 0.0005;
      this.sharpenPass.uniforms.uCAStrength.value = THREE.MathUtils.damp(
        this.sharpenPass.uniforms.uCAStrength.value,
        targetCa,
        10,
        dt,
      );
      this.sharpenPass.uniforms.uVignette.value = this.garageMode ? 0.34 : 0.24;
    }

    // Dynamic volumetric headlight cones & real road spotlight beams for twilight & rainstorms
    const lightsOn = twilight || rainy;
    for (const r of this.racers) {
      r.rig.headlightBeams.visible = lightsOn;
      if (lightsOn) {
        const firstBeam = r.rig.headlightBeams.children[0] as THREE.Mesh | undefined;
        const bMat = firstBeam?.material as THREE.MeshBasicMaterial | undefined;
        if (bMat) {
          bMat.opacity = twilight && rainy ? 0.13 : twilight ? 0.095 : 0.055;
        }
      }
      if (r.rig.headlightGlow) {
        r.rig.headlightGlow.intensity = lightsOn ? (twilight ? 36 : 18) : 0;
      }
    }

    this.rainLines.visible = rainy;
    if (!rainy) return;

    const windX = player ? -player.vel.x * 0.032 : 0;
    const windZ = player ? -player.vel.z * 0.032 : 0;
    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;
    const halfW = RAIN_BOX_W * 0.5;
    const baseY = cy - 7;
    const count = this.rainActiveCount;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const sp = this.rainSpeeds[i];
      let oy = this.rainOffsets[idx + 1] - sp * dt;
      if (oy < 0) {
        oy += RAIN_BOX_H;
        this.rainOffsets[idx] = (Math.random() - 0.5) * RAIN_BOX_W;
        this.rainOffsets[idx + 2] = (Math.random() - 0.5) * RAIN_BOX_W;
      }
      this.rainOffsets[idx + 1] = oy;

      const rx = cx + this.rainOffsets[idx];
      const ry = baseY + oy;
      const rz = cz + this.rainOffsets[idx + 2];
      const tailLen = 0.85 + sp * 0.015;
      this.rainPosAttr.setXYZ(i * 2, rx, ry, rz);
      this.rainPosAttr.setXYZ(i * 2 + 1, rx - windX * 2.4, ry + tailLen, rz - windZ * 2.4);
    }
    this.rainPosAttr.needsUpdate = true;
    // Wrap camera box anchor smoothly without jitter
    void halfW;
  }

  /** Renders real-time planar mirror reflection onto the track asphalt shader. */
  private renderRoadMirror(player: RacerState): void {
    if (!this.track || !this.roadMirrorRT || !this.roadMirrorCam) return;
    const roadMesh = this.track.roadMesh;
    const uniforms = this.track.roadMirrorUniforms;

    const planeY = player.pos.y + 0.035;
    const reflPosX = this.camera.position.x;
    const reflPosY = planeY * 2 - this.camera.position.y;
    const reflPosZ = this.camera.position.z;

    // Reflect camera forward direction across horizontal plane y = planeY
    this.camera.getWorldDirection(_v2);
    _camLookAt.set(
      reflPosX + _v2.x * 60,
      reflPosY - _v2.y * 60,
      reflPosZ + _v2.z * 60,
    );

    const mCam = this.roadMirrorCam;
    mCam.fov = this.camera.fov;
    mCam.aspect = this.camera.aspect;
    mCam.near = this.camera.near;
    mCam.far = 2200;
    mCam.position.set(reflPosX, reflPosY, reflPosZ);
    mCam.up.set(0, 1, 0);
    mCam.lookAt(_camLookAt);
    mCam.updateMatrixWorld();
    mCam.updateProjectionMatrix();

    // Update projection matrix uniform consumed by asphalt fragment shader
    uniforms.uMirrorMatrix.value.multiplyMatrices(
      mCam.projectionMatrix,
      mCam.matrixWorldInverse,
    );
    uniforms.uMirrorMap.value = this.roadMirrorRT.texture;
    uniforms.uMirrorStrength.value =
      this.config.timeOfDay === 'twilight' ? 0.56 : 0.44;

    // Hide road surface itself so camera reflects cars, headlights, sky, mountains, and trees cleanly
    const prevTarget = this.renderer.getRenderTarget();
    const prevClips = this.renderer.clippingPlanes;
    roadMesh.visible = false;
    this.roadClipPlane.constant = -planeY + 0.02;
    this.renderer.clippingPlanes = [this.roadClipPlane];
    this.renderer.setRenderTarget(this.roadMirrorRT);
    this.renderer.clear();
    this.renderer.render(this.scene, mCam);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.clippingPlanes = prevClips;
    roadMesh.visible = true;
  }

  /** Renders live rear-facing camera onto player car's side & interior mirrors. */
  private renderCarRearMirror(player: RacerState): void {
    if (!this.rearMirrorRT || !this.rearMirrorCam || player.rig.mirrorMeshes.length === 0) return;
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);
    const eyeY = player.pos.y + (player.model === 'gle' ? 1.52 : 1.04);

    const rCam = this.rearMirrorCam;
    rCam.position.set(player.pos.x - fx * 2.65, eyeY, player.pos.z - fz * 2.65);
    rCam.up.set(0, 1, 0);
    rCam.lookAt(player.pos.x - fx * 45, eyeY - 0.14, player.pos.z - fz * 45);
    rCam.updateMatrixWorld();

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.rearMirrorRT);
    this.renderer.clear();
    this.renderer.render(this.scene, rCam);
    this.renderer.setRenderTarget(prevTarget);
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    maxLife: number,
    isSpark = false,
    groundY = 0,
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.color.setRGB(r, g, b);
    p.isSpark = isSpark;
    p.groundY = groundY;
  }

  private triggerCollisionEffect(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    intensity: number,
    affectsPlayer: boolean,
    racerA?: RacerState,
    racerB?: RacerState,
    impactSpeed = 0,
  ): void {
    const clamped = THREE.MathUtils.clamp(intensity, 0.25, 1.0);

    // High-velocity ballistic metal-scrape spark streaks (white-hot -> gold -> orange)
    const sparkCount = Math.round(16 + clamped * 28);
    this.spawnSparkBurst(x, y + 0.45, z, nx, nz, sparkCount, false);

    // Subtle localized dynamic PointLight illuminating road/car metal for ~95ms
    this.contactLight.position.set(x, y + 0.65, z);
    this.contactLight.intensity = 10 + clamped * 22;
    this.contactLightLife = 0.095;

    // Fine dark carbon/tire smoke puff on impact
    for (let d = 0; d < 5; d++) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.5,
        y + 0.32 + Math.random() * 0.28,
        z + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 3.8,
        1.1 + Math.random() * 1.9,
        (Math.random() - 0.5) * 3.8,
        0.38,
        0.36,
        0.34,
        0.4 + Math.random() * 0.26,
        false,
        y,
      );
    }

    // Physically jolt the 4-corner coilover springs on impacted car(s)
    const jolt = 1.25 + clamped * 1.85;
    if (racerA) {
      racerA.suspVel[0] += (Math.random() - 0.25) * jolt;
      racerA.suspVel[1] += (Math.random() - 0.75) * jolt;
      racerA.suspVel[2] += (Math.random() - 0.3) * jolt;
      racerA.suspVel[3] += (Math.random() - 0.7) * jolt;
    }
    if (racerB) {
      racerB.suspVel[0] += (Math.random() - 0.75) * jolt;
      racerB.suspVel[1] += (Math.random() - 0.25) * jolt;
      racerB.suspVel[2] += (Math.random() - 0.7) * jolt;
      racerB.suspVel[3] += (Math.random() - 0.3) * jolt;
    }

    // Violent impact windshield driver ejection!
    if (affectsPlayer && impactSpeed > 15.5) {
      const target = racerA?.isPlayer ? racerA : racerB?.isPlayer ? racerB : undefined;
      if (target) {
        this.triggerDriverEjection(target, nx, nz, impactSpeed);
      }
    }

    if (affectsPlayer) {
      this.audio.playBump(clamped);
      this.camShake = Math.max(this.camShake, Math.min(0.68, clamped * 0.62));
      this.impactFlash = Math.max(this.impactFlash, Math.min(0.88, 0.26 + clamped * 0.56));
      this.impactBlur = Math.max(this.impactBlur, clamped * 0.42);
    }
  }

  private step(dt: number): void {
    if (!this.track) return;
    this.elapsedTime += dt;
    this.track.updateAtmosphere(this.elapsedTime, dt);

    if (this.lapFlashTimer > 0) {
      this.lapFlashTimer -= dt;
      if (this.lapFlashTimer <= 0) this.lapFlash = null;
    }

    if (this.phase === 'menu' || this.phase === 'lobby') {
      if (this.motionBlurPass) this.motionBlurPass.uniforms.uStrength.value = 0;
      this.menuOrbitAngle += dt * 0.24;
      this.audio.updateContinuous({
        active: false,
        rpmRatio: 0,
        throttle: false,
        slipIntensity: 0,
        boosting: false,
        onCurb: false,
        speedRatio: 0,
        rain: this.config.weather === 'rain',
      });
      this.updateCameraMenu();
      return;
    }

    if (this.phase === 'paused') {
      if (this.motionBlurPass) this.motionBlurPass.uniforms.uStrength.value = 0;
      this.audio.updateContinuous({
        active: false,
        rpmRatio: 0,
        throttle: false,
        slipIntensity: 0,
        boosting: false,
        onCurb: false,
        speedRatio: 0,
        rain: false,
      });
      return;
    }

    if (this.phase === 'intro') {
      if (this.motionBlurPass) this.motionBlurPass.uniforms.uStrength.value = 0;
      this.introTimer += dt;
      const introDuration = 3.6;
      const player = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
      if (player) {
        this.updateCameraIntro(player, Math.min(1, this.introTimer / introDuration));
        this.updateShadowLight(player);
        // Subtle grid revving exhaust pops during hero close-up phase
        const revPop = this.introTimer > 1.8 && this.introTimer < 3.1 && Math.random() < dt * 4.5;
        for (const flame of player.rig.nitroFlames) {
          const mat = flame.material as THREE.MeshBasicMaterial;
          if (revPop) {
            mat.color.setRGB(2.6, 1.4, 0.4);
            mat.opacity = 0.88;
            flame.scale.set(0.85, 0.85, 0.55 + Math.random() * 0.4);
          } else {
            mat.opacity = Math.max(0, mat.opacity - dt * 10);
          }
        }
      }
      if (this.introTimer >= introDuration) {
        this.skipIntro();
      }
      return;
    }

    if (this.phase === 'countdown') {
      if (this.motionBlurPass) this.motionBlurPass.uniforms.uStrength.value = 0;
      if (this.isMultiplayer && this.mpGoAtMs !== null) {
        this.countdownTimer = (this.mpGoAtMs - Date.now()) / 1000;
      } else {
        this.countdownTimer -= dt;
      }
      const ceil = Math.ceil(this.countdownTimer);
      if (ceil < this.lastCountdownBeep && ceil >= 0) {
        this.lastCountdownBeep = ceil;
        if (ceil === 3) {
          this.setGantryLights('r1');
          this.audio.playCountdownBeep(false);
        } else if (ceil === 2) {
          this.setGantryLights('r2');
          this.audio.playCountdownBeep(false);
        } else if (ceil === 1) {
          this.setGantryLights('r3');
          this.audio.playCountdownBeep(false);
        } else if (ceil <= 0) {
          this.setGantryLights('green');
          this.audio.playCountdownBeep(true);
          this.phase = 'racing';
          for (const r of this.racers) r.lapStartMs = 0;
        }
        this.emitHud();
      }
      const player = this.racers.find((r) => r.isPlayer)!;
      if (player) {
        this.audio.updateContinuous({
          active: true,
          rpmRatio: this.controls.throttle
            ? 0.55 + Math.sin(performance.now() * 0.025) * 0.14
            : 0.16,
          throttle: this.controls.throttle,
          slipIntensity: 0,
          boosting: false,
          onCurb: false,
          speedRatio: 0,
          airborne: false,
          model: player.model,
          rain: this.config.weather === 'rain',
        });
        this.updateCameraGameplay(player, dt);
        this.updateShadowLight(player);
      }
      return;
    }

    if (this.phase === 'racing') {
      this.raceTimeMs += dt * 1000;
      if (this.raceTimeMs > 2800) {
        this.setGantryLights('off');
      }
    }

    for (const r of this.racers) {
      if (r.isRemote) {
        this.stepRemoteRacer(r, dt);
      } else {
        this.stepLocalRacer(r, dt);
      }
    }

    this.resolveCarCollisions();

    // Decay collision screen flash, shift recoil & radial blur impulse
    this.impactFlash = Math.max(0, this.impactFlash - dt * 3.4);
    this.impactBlur = Math.max(0, this.impactBlur - dt * 2.2);
    this.shiftKick = Math.max(0, this.shiftKick - dt * 5.8);

    // Update particles (metallic sparks obey gravity + asphalt bounce)
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.particlePosAttr.setXYZ(i, 0, -999, 0);
        continue;
      }
      if (p.isSpark) {
        p.vel.y -= 24 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < p.groundY) {
          p.pos.y = p.groundY;
          p.vel.y = Math.abs(p.vel.y) * 0.42;
          p.vel.x *= 0.82;
          p.vel.z *= 0.82;
        }
        p.vel.multiplyScalar(0.985);
      } else {
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.94);
      }
      const fade = 1 - p.life / p.maxLife;
      this.particlePosAttr.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
      this.particleColAttr.setXYZ(i, p.color.r * fade, p.color.g * fade, p.color.b * fade);
    }
    this.particlePosAttr.needsUpdate = true;
    this.particleColAttr.needsUpdate = true;

    // Update random Gemini X1 wildcard entrant timer during solo/story races
    if (
      this.phase === 'racing' &&
      !this.isMultiplayer &&
      !this.isFreeRoam &&
      !this.geminiJoined &&
      this.geminiJoinTimer > 0
    ) {
      this.geminiJoinTimer -= dt;
      if (this.geminiJoinTimer <= 0) {
        this.spawnGeminiWildcard();
      }
    }

    // Update ballistic velocity-stretched metallic sparks (LineSegments with ground bounce!)
    for (let i = 0; i < SPARK_STREAK_COUNT; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        this.sparkPosAttr.setXYZ(i * 2, 0, -999, 0);
        this.sparkPosAttr.setXYZ(i * 2 + 1, 0, -999, 0);
        continue;
      }
      sp.vel.y -= 28 * dt;
      sp.pos.addScaledVector(sp.vel, dt);
      if (sp.pos.y < sp.groundY) {
        sp.pos.y = sp.groundY;
        sp.vel.y = Math.abs(sp.vel.y) * 0.45;
        sp.vel.x *= 0.84;
        sp.vel.z *= 0.84;
      }
      sp.vel.multiplyScalar(0.985);

      const fade = 1 - sp.life / sp.maxLife;
      const tailLen = 0.048;
      this.sparkPosAttr.setXYZ(i * 2, sp.pos.x, sp.pos.y, sp.pos.z);
      this.sparkPosAttr.setXYZ(
        i * 2 + 1,
        sp.pos.x - sp.vel.x * tailLen,
        sp.pos.y - sp.vel.y * tailLen,
        sp.pos.z - sp.vel.z * tailLen,
      );
      this.sparkColAttr.setXYZ(i * 2, sp.color.r * fade, sp.color.g * fade, sp.color.b * fade);
      this.sparkColAttr.setXYZ(
        i * 2 + 1,
        sp.color.r * fade * 0.28,
        sp.color.g * fade * 0.14,
        sp.color.b * fade * 0.04,
      );
    }
    this.sparkPosAttr.needsUpdate = true;
    this.sparkColAttr.needsUpdate = true;

    if (this.contactLightLife > 0) {
      this.contactLightLife -= dt;
      if (this.contactLightLife <= 0) {
        this.contactLight.intensity = 0;
      } else {
        this.contactLight.intensity *= Math.max(0, 1 - dt * 16);
      }
    }

    // Update tumbling tempered windshield glass shards
    let shardsDirty = false;
    for (let i = 0; i < GLASS_SHARD_COUNT; i++) {
      const sh = this.shards[i];
      if (!sh.active) continue;
      shardsDirty = true;
      sh.life += dt;
      if (sh.life >= sh.maxLife) {
        sh.active = false;
        _skidDummy.scale.set(0, 0, 0);
        _skidDummy.position.set(0, -999, 0);
        _skidDummy.updateMatrix();
        this.shardInst.setMatrixAt(i, _skidDummy.matrix);
        continue;
      }
      sh.vel.y -= 24 * dt;
      sh.pos.addScaledVector(sh.vel, dt);
      if (sh.pos.y < sh.groundY) {
        sh.pos.y = sh.groundY;
        sh.vel.y = Math.abs(sh.vel.y) * 0.35;
        sh.vel.x *= 0.7;
        sh.vel.z *= 0.7;
        sh.rotVel.multiplyScalar(0.75);
      }
      sh.rot.x += sh.rotVel.x * dt;
      sh.rot.y += sh.rotVel.y * dt;
      sh.rot.z += sh.rotVel.z * dt;
      const sc = sh.scale * Math.max(0.1, 1 - (sh.life / sh.maxLife) * 0.65);
      _skidDummy.position.copy(sh.pos);
      _skidDummy.rotation.copy(sh.rot);
      _skidDummy.scale.setScalar(sc);
      _skidDummy.updateMatrix();
      this.shardInst.setMatrixAt(i, _skidDummy.matrix);
    }
    if (shardsDirty) {
      this.shardInst.instanceMatrix.needsUpdate = true;
    }

    // Update ejected driver ragdoll physics & auto-recovery back into car
    if (this.ejectedDriver?.active) {
      const ed = this.ejectedDriver;
      ed.timer += dt;
      ed.vel.y -= 22 * dt;
      ed.pos.addScaledVector(ed.vel, dt);
      if (ed.pos.y < ed.groundY) {
        ed.pos.y = ed.groundY;
        ed.vel.y = Math.abs(ed.vel.y) * 0.34;
        ed.vel.x *= 0.76;
        ed.vel.z *= 0.76;
        ed.rotVel.multiplyScalar(0.78);
      }
      ed.rot.x += ed.rotVel.x * dt;
      ed.rot.y += ed.rotVel.y * dt;
      ed.rot.z += ed.rotVel.z * dt;
      ed.group.position.copy(ed.pos);
      ed.group.rotation.copy(ed.rot);
      if (ed.timer >= ed.duration) {
        this.clearEjectedDriver();
        this.resetPlayerToTrack();
        this.emitHud();
      }
    }

    const player = this.racers.find((r) => r.isPlayer);
    if (player) {
      const absSpeed = Math.abs(player.speed);
      const gearInfo = this.computeGearRpm(absSpeed, player.manualGear);
      this.audio.updateContinuous({
        active: this.phase === 'racing',
        rpmRatio: gearInfo.rpmRatio,
        throttle: this.controls.throttle || player.isBoosting,
        slipIntensity: player.slipIntensity,
        boosting: player.isBoosting,
        onCurb: player.onCurb,
        speedRatio: Math.min(1, absSpeed / 68),
        airborne: player.isAirborne,
        model: player.model,
        rain: this.config.weather === 'rain',
      });
      if (this.motionBlurPass) {
        const targetBlur =
          this.phase === 'racing'
            ? THREE.MathUtils.clamp(
                Math.max(0, (absSpeed - 26) / 48) * 0.52 +
                  (player.isBoosting ? 0.36 : 0) +
                  this.impactBlur,
                0,
                0.96,
              )
            : 0;
        this.motionBlurPass.uniforms.uStrength.value = THREE.MathUtils.damp(
          this.motionBlurPass.uniforms.uStrength.value,
          targetBlur,
          10,
          dt,
        );
      }
      if (this.phase === 'finished') {
        this.finishOrbitAngle += dt * 0.42;
        this.updateCameraFinishOrbit(player);
      } else {
        this.updateCameraGameplay(player, dt);
      }
      this.updateShadowLight(player);
    }

    // Broadcast local player (and host-simulated AI) telemetry at ~20Hz
    if (this.isMultiplayer && (this.phase === 'racing' || this.phase === 'finished')) {
      this.netEmitAccum += dt;
      if (this.netEmitAccum >= 0.05) {
        this.netEmitAccum = 0;
        for (const r of this.racers) {
          if (r.isPlayer || (this.mpIsHost && !r.isRemote)) {
            this.onSendTelemetry({
              id: r.id,
              x: r.pos.x,
              y: r.pos.y,
              z: r.pos.z,
              vx: r.vel.x,
              vz: r.vel.z,
              heading: r.heading,
              speed: r.speed,
              steerAngle: r.steerAngle,
              braking: r.isPlayer ? this.controls.brake : false,
              isBoosting: r.isBoosting,
              isDrifting: r.isDrifting,
              lap: r.lap,
              totalProgress: r.totalProgress,
              finished: r.finished,
              finishTimeMs: r.finishTimeMs,
              bestLapMs: r.bestLapMs,
            });
          }
        }
      }
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private stepRemoteRacer(r: RacerState, dt: number): void {
    const tgt = r.remoteTarget;
    if (!tgt) return;

    // Gentle dead-reckoning extrapolation capped to avoid overshoot on hiccups
    const ageSec = Math.min(0.18, (performance.now() - tgt.receivedAtMs) / 1000);
    const predX = tgt.x + tgt.vx * ageSec;
    const predZ = tgt.z + tgt.vz * ageSec;

    const alpha = 1 - Math.exp(-12 * dt);
    r.pos.x = THREE.MathUtils.lerp(r.pos.x, predX, alpha);
    r.pos.y = THREE.MathUtils.lerp(r.pos.y, tgt.y, alpha);
    r.pos.z = THREE.MathUtils.lerp(r.pos.z, predZ, alpha);
    r.vel.set(tgt.vx, 0, tgt.vz);

    let dh = tgt.heading - r.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    r.heading += dh * alpha;

    r.speed = THREE.MathUtils.damp(r.speed, tgt.speed, 10, dt);
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, tgt.steerAngle, 12, dt);
    r.wheelSpin += (r.speed / 0.39) * dt;
    r.isBoosting = tgt.isBoosting;
    r.isDrifting = tgt.isDrifting;
    r.lap = tgt.lap;
    r.totalProgress = tgt.totalProgress;
    r.finished = tgt.finished;
    r.finishTimeMs = tgt.finishTimeMs;
    r.bestLapMs = tgt.bestLapMs;

    r.rig.root.position.copy(r.pos);
    r.rig.root.rotation.y = r.heading;
    for (const w of r.rig.wheelsSpin) w.rotation.x = r.wheelSpin;
    for (const p of r.rig.frontSteerPivots) p.rotation.y = r.steerAngle;
    if (r.rig.steeringWheel) {
      r.rig.steeringWheel.rotation.z = -r.steerAngle * 2.1;
    }

    // Subtle visual suspension heave/roll on remote cars
    const rPitch = tgt.braking ? 0.025 : tgt.isBoosting ? -0.025 : 0;
    const rRoll = THREE.MathUtils.clamp(tgt.steerAngle * (Math.abs(tgt.speed) / 42) * 0.08, -0.08, 0.08);
    r.bodyPitch = THREE.MathUtils.damp(r.bodyPitch, rPitch, 10, dt);
    r.bodyRoll = THREE.MathUtils.damp(r.bodyRoll, rRoll, 10, dt);
    r.rig.bodyGroup.rotation.x = r.bodyPitch;
    r.rig.bodyGroup.rotation.z = r.bodyRoll;

    r.rig.brakeLightMat.emissiveIntensity = tgt.braking || tgt.isDrifting ? 4.2 : 1.0;
    if (r.rig.activeWing) {
      const wingTarget = tgt.braking ? 0.48 : tgt.isBoosting ? -0.08 : 0.06;
      r.rig.activeWing.rotation.x = THREE.MathUtils.damp(
        r.rig.activeWing.rotation.x,
        wingTarget,
        12,
        dt,
      );
    }
    for (const flame of r.rig.nitroFlames) {
      const mat = flame.material as THREE.MeshBasicMaterial;
      if (tgt.isBoosting) {
        mat.opacity = 0.8 + Math.random() * 0.2;
        flame.scale.set(1, 1, 0.9 + Math.random() * 0.7);
      } else {
        mat.opacity = 0;
      }
    }
  }

  private stepLocalRacer(r: RacerState, dt: number): void {
    const track = this.track!;
    const samples = track.samples;
    const sampleCount = samples.length;

    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let driftHeld = false;
    let boostHeld = false;

    if (r.isPlayer && this.phase === 'racing') {
      throttle = this.controls.throttle ? 1 : 0;
      brake = this.controls.brake ? 1 : 0;
      steerInput =
        this.controls.steerAnalog !== 0
          ? -this.controls.steerAnalog
          : (this.controls.left ? 1 : 0) - (this.controls.right ? 1 : 0);
      driftHeld = this.controls.drift;
      boostHeld = this.controls.boost;
    } else {
      const lookAhead = r.isPlayer ? 9 : 11;
      const targetSample = samples[(r.sampleIdx + lookAhead) % sampleCount];
      const farSample = samples[(r.sampleIdx + 22) % sampleCount];

      if (!r.isPlayer) {
        r.aiLaneTimer -= dt;
        if (r.aiLaneTimer <= 0) {
          r.aiLaneTimer = 2.0 + Math.random() * 2.5;
          r.aiLaneOffset =
            (r.aiPreferredLane + (Math.random() - 0.5) * 0.25) *
            track.definition.roadWidth *
            0.35;
        }
      }

      const tx = targetSample.position.x + targetSample.right.x * (r.isPlayer ? 0 : r.aiLaneOffset);
      const tz = targetSample.position.z + targetSample.right.z * (r.isPlayer ? 0 : r.aiLaneOffset);

      const dx = tx - r.pos.x;
      const dz = tz - r.pos.z;
      const desiredHeading = Math.atan2(dx, dz);
      let angleDiff = desiredHeading - r.heading;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

      steerInput = THREE.MathUtils.clamp(angleDiff * 2.4, -1, 1);

      const upcomingCurv = Math.max(
        Math.abs(targetSample.curvature),
        Math.abs(farSample.curvature),
      );
      const cornerMaxSpeed = upcomingCurv > 0.015 ? 36 : upcomingCurv > 0.01 ? 47 : 68;

      let skillFactor = r.aiSkill;
      if (!r.isPlayer && this.phase === 'racing' && !this.isMultiplayer) {
        const player = this.racers.find((p) => p.isPlayer)!;
        const progressDelta = r.totalProgress - player.totalProgress;
        if (progressDelta > 0.14) skillFactor -= 0.08;
        else if (progressDelta < -0.14) skillFactor += 0.06;
      }

      const targetSpeed = r.isPlayer ? 28 : cornerMaxSpeed * skillFactor;
      if (r.speed < targetSpeed) {
        throttle = 0.92;
      } else if (r.speed > targetSpeed + 8) {
        brake = 0.65;
      }
      driftHeld = Math.abs(angleDiff) > 0.42 && r.speed > 26;
    }

    r.isBoosting = boostHeld && r.nitro > 1.5 && (throttle > 0 || r.speed > 5);
    if (r.isBoosting) {
      r.nitro = Math.max(0, r.nitro - 28 * dt);
    } else if (!r.isDrifting) {
      r.nitro = Math.min(100, r.nitro + 1.8 * dt);
    }

    const nearest = track.queryNearestSample(r.pos.x, r.pos.z, r.sampleIdx);
    r.sampleIdx = nearest.index;
    const halfRoad = track.definition.roadWidth * 0.5;
    const absLat = Math.abs(nearest.lateralOffset);
    r.onCurb = absLat > halfRoad - 0.55 && absLat <= halfRoad + 1.35;
    r.offTrack = absLat > halfRoad + 1.35;

    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const rx = -fz;
    const rz = fx;

    let fwdSpeed = r.vel.x * fx + r.vel.z * fz;
    let latSpeed = r.vel.x * rx + r.vel.z * rz;

    // Reset live AI assist telemetry lights for player each tick
    if (r.isPlayer) {
      this.assistFlags.absActive = false;
      this.assistFlags.tcsActive = false;
      this.assistFlags.stabilityActive = false;
      this.assistFlags.brakeWarn = false;
      this.assistFlags.brakeAssistActive = false;
    }

    // AI Assistive Driving (real driver aids only — player retains 100% control, never autopilot)
    if (r.isPlayer && this.phase === 'racing') {
      const look1 = samples[(r.sampleIdx + 12) % sampleCount];
      const look2 = samples[(r.sampleIdx + 24) % sampleCount];
      const upcomingCurv = Math.max(Math.abs(look1.curvature), Math.abs(look2.curvature));
      const recSpeed =
        upcomingCurv > 0.022 ? 28 : upcomingCurv > 0.015 ? 37 : upcomingCurv > 0.01 ? 47 : 72;
      const needsBrake = fwdSpeed > recSpeed + 8 && fwdSpeed > 24;
      this.assistFlags.brakeWarn = needsBrake;

      if (this.config.assists.brakeAssist && needsBrake && brake < 0.25) {
        throttle *= 0.45;
        brake = 0.35;
        this.assistFlags.brakeAssistActive = true;
      }
    }

    // Handling preset physics tuning
    const preset: HandlingPreset = r.isPlayer ? this.config.handlingPreset : 'sport';
    const gripMul = preset === 'arcade' ? 1.24 : preset === 'sim' ? 0.84 : 1.0;
    const turnMul = preset === 'arcade' ? 1.12 : preset === 'sim' ? 0.94 : 1.0;
    const steerScale = r.isPlayer ? THREE.MathUtils.clamp(this.config.steerSensitivity, 0.55, 1.55) : 1.0;
    const tunedSteer = THREE.MathUtils.clamp(steerInput * steerScale, -1.1, 1.1);

    // Traction Control System (TCS): gently bleeds excess throttle spike during unintended rear slip
    if (
      r.isPlayer &&
      this.phase === 'racing' &&
      this.config.assists.tcs &&
      !driftHeld &&
      throttle > 0.2 &&
      Math.abs(latSpeed) > 3.2
    ) {
      throttle *= 0.82;
      this.assistFlags.tcsActive = true;
    }

    // Optional manual transmission torque/speed envelope for player
    let gearSpeedCap = Infinity;
    let gearAccelMul = 1.0;
    if (r.isPlayer && this.config.transmission === 'manual') {
      const gearCaps = [18, 30, 42, 53, 64, 82];
      gearSpeedCap = gearCaps[r.manualGear - 1] ?? 82;
      gearAccelMul = r.speed > gearSpeedCap - 4 ? 0.35 : r.manualGear <= 2 ? 1.18 : 1.0;
    }

    // --- Real-World Vehicle Specs (mass, aero downforce, drag, drivetrain feel) ---
    const spec = CAR_SPECS.find((s) => s.id === r.model) ?? CAR_SPECS[0];
    const massFactor = THREE.MathUtils.clamp(1500 / spec.weightKg, 0.72, 1.24);
    const specAccelMul = THREE.MathUtils.lerp(0.84, 1.14, (spec.accelScore - 78) / 22);
    const specGripMul = THREE.MathUtils.lerp(0.86, 1.12, (spec.handlingScore - 78) / 22);
    const specSpeedCap = spec.topSpeedBase / 5.28; // maps 350 km/h -> ~66.3 game m/s

    const upg = r.isPlayer ? this.garageConfig.upgrades[r.model] : null;
    const engineSpeedBonus = upg ? upg.engine * 3.8 : 0;
    const engineAccelBonus = upg ? 1 + upg.engine * 0.08 : 1.0;
    const turboBoostBonus = upg ? upg.turbo * 3.5 : 0;
    const aeroGripBonus = upg ? 1 + upg.aero * 0.075 : 1.0;
    const suspTurnBonus = upg ? 1 + upg.suspension * 0.055 : 1.0;
    const geminiBonus = r.model === 'gemini' ? 3.5 : 0;

    // Velocity-squared aerodynamic downforce builds real high-speed stability & corner grip
    const speedSq = fwdSpeed * fwdSpeed;
    const aeroDownforceGrip = 1.0 + Math.min(0.46, speedSq * 0.000085) * (r.model === 'gt3' || r.model === 'gemini' ? 1.22 : 1.0);

    // Aerodynamic slipstream tow when tucked closely behind another racer at speed
    let slipstreamFactor = 0;
    if (!r.isAirborne && fwdSpeed > 20 && !this.isFreeRoam) {
      const fx = Math.sin(r.heading);
      const fz = Math.cos(r.heading);
      for (const other of this.racers) {
        if (other.id === r.id) continue;
        const dx = other.pos.x - r.pos.x;
        const dz = other.pos.z - r.pos.z;
        const ahead = dx * fx + dz * fz;
        if (ahead > 3.8 && ahead < 22) {
          const lateral = Math.abs(dx * -fz + dz * fx);
          if (lateral < 2.6) {
            const tow = (1 - (ahead - 3.8) / 18.2) * (1 - lateral / 2.6);
            if (tow > slipstreamFactor) slipstreamFactor = tow;
          }
        }
      }
    }

    const freeOffroad = r.isPlayer && this.isFreeRoam;
    const baseMaxSpeed = r.offTrack && !freeOffroad
      ? 38
      : Math.min(specSpeedCap + engineSpeedBonus + geminiBonus + slipstreamFactor * 4.2, gearSpeedCap);
    const maxSpeed = r.isBoosting
      ? Math.min(baseMaxSpeed + 16 + turboBoostBonus, r.offTrack && !freeOffroad ? 52 : 90 + engineSpeedBonus)
      : baseMaxSpeed;

    // Upshift ignition/clutch cut briefly dips torque for tactile DCT realism
    r.shiftCutTimer = Math.max(0, r.shiftCutTimer - dt);
    const shiftTorqueMul = r.shiftCutTimer > 0 ? 0.25 : 1.0;
    const accelForce =
      (r.isBoosting ? 48 : 28) *
      gearAccelMul *
      specAccelMul *
      engineAccelBonus *
      shiftTorqueMul *
      (1 + slipstreamFactor * 0.14) *
      (0.75 + massFactor * 0.25);

    const canApplyRoadForce = !r.isAirborne;
    if (canApplyRoadForce && throttle > 0) {
      const ratio = Math.max(0, fwdSpeed / Math.max(10, maxSpeed));
      // Bell-shaped torque envelope: strong low-mid pull tapering at aero top speed
      const torqueCurve = Math.max(0.28, 1.05 - ratio * 0.62);
      fwdSpeed += accelForce * throttle * torqueCurve * dt;
    }
    if (canApplyRoadForce && brake > 0) {
      const wetBrakeMul = this.config.weather === 'rain' ? 0.88 : 1.0;
      let brakeStrength = (preset === 'sim' ? 37 : 42) * (0.86 + massFactor * 0.14) * wetBrakeMul;
      // Anti-lock Braking System (ABS): stabilizes heavy trail-braking into turns
      if (
        r.isPlayer &&
        this.phase === 'racing' &&
        this.config.assists.abs &&
        brake > 0.2 &&
        Math.abs(steerInput) > 0.25 &&
        Math.abs(fwdSpeed) > 15
      ) {
        brakeStrength *= 0.94;
        latSpeed *= Math.max(0, 1 - 2.6 * dt);
        this.assistFlags.absActive = true;
      }
      if (fwdSpeed > 1.2) {
        fwdSpeed -= brakeStrength * brake * dt;
      } else {
        fwdSpeed -= 18 * brake * dt;
      }
    }

    // Real quadratic aerodynamic drag + rolling resistance + engine braking off-throttle
    const rollingDrag = r.isAirborne ? 0.025 : r.offTrack && !freeOffroad ? 1.85 : throttle > 0 ? (freeOffroad && r.offTrack ? 0.24 : 0.09) : 0.44;
    const aeroDrag = (r.model === 'gle' ? 0.0042 : 0.0029) * Math.abs(fwdSpeed) * fwdSpeed * massFactor;
    fwdSpeed -= Math.sign(fwdSpeed) * aeroDrag * dt;
    fwdSpeed *= Math.max(0, 1 - rollingDrag * dt);
    fwdSpeed = THREE.MathUtils.clamp(fwdSpeed, -18, maxSpeed);

    // Measure live longitudinal G-force for HUD & weight transfer physics
    const rawLongAccel = (fwdSpeed - r.prevFwdSpeed) / Math.max(0.008, dt);
    r.prevFwdSpeed = fwdSpeed;
    r.longG = THREE.MathUtils.damp(r.longG, THREE.MathUtils.clamp(rawLongAccel / 9.81, -2.8, 2.4), 10, dt);

    r.isDrifting = !r.isAirborne && driftHeld && Math.abs(fwdSpeed) > 16 && Math.abs(tunedSteer) > 0.15;
    const speedFactor = THREE.MathUtils.clamp(Math.abs(fwdSpeed) / 14, 0, 1);
    const highSpeedTighten = THREE.MathUtils.lerp(1.0, 0.72, Math.abs(fwdSpeed) / 76);
    const turnDir = fwdSpeed >= -0.5 ? 1 : -1;
    // Longitudinal weight transfer: trail-braking loads front tires for sharper turn-in!
    const weightTransferTurn = canApplyRoadForce
      ? 1.0 + THREE.MathUtils.clamp(-r.longG * 0.085, -0.09, 0.16)
      : 0.22;
    const turnAuthority =
      (r.isDrifting ? 2.55 : 1.95) * highSpeedTighten * turnMul * suspTurnBonus * weightTransferTurn;
    const targetAngVel = tunedSteer * turnAuthority * speedFactor * turnDir;

    r.angularVel = THREE.MathUtils.damp(
      r.angularVel,
      targetAngVel,
      r.isAirborne ? 2.5 : r.isDrifting ? 8 : preset === 'sim' ? 11 : 13,
      dt,
    );

    // Stability Assist: gently damps unintended oversteer yaw outside manual drift
    if (
      r.isPlayer &&
      this.phase === 'racing' &&
      this.config.assists.stabilityAssist &&
      !r.isAirborne &&
      !driftHeld &&
      Math.abs(latSpeed) > 4.0 &&
      Math.abs(r.angularVel) > 1.1
    ) {
      r.angularVel *= Math.max(0, 1 - 3.8 * dt);
      this.assistFlags.stabilityActive = true;
    }

    r.heading += r.angularVel * dt;

    // Tire friction ellipse: heavy braking/accel eats slightly into lateral grip
    const longDemand = Math.min(1, (brake > 0.25 ? brake * 0.65 : throttle * 0.28) * (r.isPlayer && this.config.assists.abs ? 0.6 : 1));
    const frictionEllipse = Math.sqrt(Math.max(0.45, 1 - longDemand * longDemand * 0.48));
    const wetGripMul = this.config.weather === 'rain' ? 0.83 : 1.0;
    const grip =
      (r.isAirborne ? 0.15 : r.isDrifting ? 2.15 : r.offTrack ? 3.8 : 8.5) *
      gripMul *
      specGripMul *
      aeroGripBonus *
      aeroDownforceGrip *
      frictionEllipse *
      wetGripMul;
    latSpeed *= Math.max(0, 1 - grip * dt);
    r.latG = THREE.MathUtils.damp(
      r.latG,
      THREE.MathUtils.clamp((r.angularVel * fwdSpeed) / 9.81, -2.6, 2.6),
      10,
      dt,
    );

    if (r.isDrifting) {
      const turboMul = upg ? 1 + upg.turbo * 0.14 : 1.0;
      r.nitro = Math.min(100, r.nitro + (18 + Math.abs(latSpeed) * 0.9) * turboMul * dt);
      if (this.phase === 'racing') {
        r.driftPoints += (45 + Math.abs(latSpeed) * 14) * dt;
      }
    }

    const nfx = Math.sin(r.heading);
    const nfz = Math.cos(r.heading);
    const nrx = -nfz;
    const nrz = nfx;

    r.vel.x = nfx * fwdSpeed + nrx * latSpeed;
    r.vel.z = nfz * fwdSpeed + nrz * latSpeed;
    r.speed = fwdSpeed;

    r.pos.x += r.vel.x * dt;
    r.pos.z += r.vel.z * dt;

    const afterNearest = track.queryNearestSample(r.pos.x, r.pos.z, r.sampleIdx);
    r.sampleIdx = afterNearest.index;
    if (r.isPlayer && this.isFreeRoam) {
      // Wide open scenic valley boundary so player can cruise anywhere freely
      const distOrigin = Math.hypot(r.pos.x, r.pos.z);
      const maxRoamRadius = 245;
      if (distOrigin > maxRoamRadius) {
        const nx = r.pos.x / distOrigin;
        const nz = r.pos.z / distOrigin;
        r.pos.x = nx * maxRoamRadius;
        r.pos.z = nz * maxRoamRadius;
        const vOut = r.vel.x * nx + r.vel.z * nz;
        if (vOut > 0) {
          r.vel.x -= nx * vOut * 1.2;
          r.vel.z -= nz * vOut * 1.2;
        }
      }
    } else {
      const wallLimit = track.definition.guardrailOffset - 1.35;
      if (Math.abs(afterNearest.lateralOffset) > wallLimit) {
        const sign = Math.sign(afterNearest.lateralOffset);
        const excess = Math.abs(afterNearest.lateralOffset) - wallLimit;
        r.pos.x -= afterNearest.sample.right.x * sign * excess;
        r.pos.z -= afterNearest.sample.right.z * sign * excess;

        const vOut =
          r.vel.x * afterNearest.sample.right.x * sign +
          r.vel.z * afterNearest.sample.right.z * sign;
        if (vOut > 0) {
          r.vel.x -= afterNearest.sample.right.x * sign * vOut * 1.32;
          r.vel.z -= afterNearest.sample.right.z * sign * vOut * 1.32;
          r.vel.multiplyScalar(0.84);
          if (vOut > 3.2) {
            this.triggerCollisionEffect(
              r.pos.x + afterNearest.sample.right.x * sign * 0.95,
              r.pos.y,
              r.pos.z + afterNearest.sample.right.z * sign * 0.95,
              -afterNearest.sample.right.x * sign,
              -afterNearest.sample.right.z * sign,
              Math.min(1, vOut / 20),
              r.isPlayer,
              r,
              undefined,
              vOut,
            );
          }
        }
      }
    }

    // --- Real-World 3D Vertical, Ramp Launch & Airborne Gravity Physics ---
    const groundY = freeOffroad
      ? track.evalGroundHeightAt(r.pos.x, r.pos.z, r.sampleIdx)
      : afterNearest.sample.position.y;
    const rampInfo = track.queryRampSurface(r.pos.x, r.pos.z, r.pos.y);
    const supportY = rampInfo.onRamp ? Math.max(groundY, rampInfo.surfaceY) : groundY;
    const GRAVITY = 21.8; // tuned to car scale so jumps carry authentic hangtime

    if (rampInfo.onRamp && r.pos.y <= rampInfo.surfaceY + 0.55) {
      const fwdDotRamp = nfx * rampInfo.launchDirX + nfz * rampInfo.launchDirZ;
      if (fwdDotRamp > 0.25 && fwdSpeed > 12) {
        // Ride up the curved steel launch deck flush & track slope pitch
        r.pos.y = THREE.MathUtils.damp(r.pos.y, rampInfo.surfaceY, 32, dt);
        r.rampSlope = rampInfo.slopeAngle;
        r.airPitch = THREE.MathUtils.damp(r.airPitch, -rampInfo.slopeAngle * 0.95, 16, dt);
        r.vel.y = fwdSpeed * Math.tan(rampInfo.slopeAngle);
        r.wasOnRamp = true;
        r.isAirborne = false;
        // Launch off the upper crest lip with heroic parabolic momentum
        if (rampInfo.nearLip && fwdSpeed > 18) {
          r.vel.y = Math.max(r.vel.y, 6.2 + fwdSpeed * 0.14);
          r.isAirborne = true;
          r.airTime = 0;
          if (r.isPlayer) {
            this.audio.playRampLaunch(Math.min(1, fwdSpeed / 56));
          }
        }
      } else {
        r.pos.y = THREE.MathUtils.damp(r.pos.y, supportY, 20, dt);
      }
    } else if (r.wasOnRamp && !rampInfo.onRamp && r.vel.y > 2.2) {
      // Just left ramp lip airborne!
      r.isAirborne = true;
      r.wasOnRamp = false;
      r.airTime = 0;
      if (r.isPlayer) {
        this.audio.playRampLaunch(Math.min(1, fwdSpeed / 56));
      }
    }

    if (r.isAirborne || r.pos.y > supportY + 0.28) {
      r.isAirborne = true;
      r.airTime += dt;
      r.vel.y -= GRAVITY * dt;
      r.pos.y += r.vel.y * dt;

      // Subtle mid-air aerodynamic pitch nose-leveling + player throttle/brake air trim
      const pitchTrim = r.isPlayer ? (brake - throttle) * 0.34 : 0;
      const targetAirPitch = THREE.MathUtils.clamp(-r.vel.y * 0.032 + pitchTrim, -0.46, 0.42);
      r.airPitch = THREE.MathUtils.damp(r.airPitch, targetAirPitch, 4.5, dt);

      if (r.pos.y <= supportY) {
        const impactVy = Math.abs(r.vel.y);
        r.pos.y = supportY;
        r.vel.y = 0;
        const totalAir = r.airTime;
        r.isAirborne = false;
        r.wasOnRamp = false;
        r.airTime = 0;

        // Slam all 4 coilover springs proportional to real landing velocity & vehicle mass
        const compImpulse = THREE.MathUtils.clamp((impactVy / 14) / massFactor * 1.45, 0.35, 2.2);
        for (let i = 0; i < 4; i++) {
          r.suspVel[i] += compImpulse * 1.15;
        }
        if (r.isPlayer) {
          this.camShake = Math.max(this.camShake, Math.min(0.45, impactVy * 0.025));
          this.audio.playLanding(Math.min(1, impactVy / 16));
          if (impactVy > 9.5) {
            this.spawnSparkBurst(r.pos.x, r.pos.y + 0.12, r.pos.z, 0, 1, Math.min(28, Math.round(impactVy * 1.8)));
          }
          if (totalAir >= 0.65) {
            const airBonus = Math.round(totalAir * 180);
            r.driftPoints += airBonus;
            r.nitro = Math.min(100, r.nitro + totalAir * 18);
            this.lapFlash = `Big Air! ${totalAir.toFixed(1)}s`;
            this.lapFlashTimer = 1.9;
          }
        }
      }
    } else {
      r.wasOnRamp = rampInfo.onRamp;
      r.pos.y = THREE.MathUtils.damp(r.pos.y, supportY, 22, dt);
      r.vel.y = 0;
      r.airPitch = THREE.MathUtils.damp(r.airPitch, 0, 11, dt);
    }

    const dotFwd = nfx * afterNearest.sample.tangent.x + nfz * afterNearest.sample.tangent.z;
    r.wrongWay = !this.isFreeRoam && r.speed > 4 && dotFwd < -0.35;

    r.slipIntensity = r.isAirborne
      ? 0
      : THREE.MathUtils.clamp(
          (Math.abs(latSpeed) - 3.0) / 14 + (r.isDrifting ? 0.35 : 0),
          0,
          1,
        );
    if (
      !r.isAirborne &&
      (r.slipIntensity > 0.25 || (r.offTrack && Math.abs(r.speed) > 10)) &&
      Math.random() < 0.72
    ) {
      const dust = r.offTrack && !r.isDrifting;
      for (const side of [-0.95, 0.95]) {
        const px = r.pos.x - nfx * 1.45 + nrx * side;
        const pz = r.pos.z - nfz * 1.45 + nrz * side;
        this.spawnParticle(
          px,
          r.pos.y + 0.28,
          pz,
          (Math.random() - 0.5) * 2.2,
          0.9 + Math.random() * 1.4,
          (Math.random() - 0.5) * 2.2,
          dust ? 0.65 : 0.9,
          dust ? 0.58 : 0.92,
          dust ? 0.44 : 0.95,
          0.42 + Math.random() * 0.28,
        );
      }
    }

    // Wet-road rear-tire roostertail water spray when raining at speed
    if (
      this.config.weather === 'rain' &&
      !r.isAirborne &&
      !r.offTrack &&
      Math.abs(r.speed) > 10 &&
      Math.random() < (this.isEffectiveMobile() ? 0.42 : 0.78)
    ) {
      const sprayScale = Math.min(1, Math.abs(r.speed) / 48);
      for (const side of [-0.96, 0.96]) {
        const px = r.pos.x - nfx * 1.65 + nrx * side;
        const pz = r.pos.z - nfz * 1.65 + nrz * side;
        this.spawnParticle(
          px,
          r.pos.y + 0.22,
          pz,
          -nfx * (2.2 + sprayScale * 4.2) + (Math.random() - 0.5) * 1.6,
          0.95 + Math.random() * 1.55 * sprayScale,
          -nfz * (2.2 + sprayScale * 4.2) + (Math.random() - 0.5) * 1.6,
          0.74,
          0.86,
          0.98,
          0.26 + Math.random() * 0.2,
        );
      }
    }

    if (r.isPlayer && !r.isAirborne && r.onCurb && Math.abs(r.speed) > 16) {
      this.camShake = Math.max(this.camShake, 0.06);
    }

    // Persistent rubber skid marks stamped beneath rear tires on drift / hard slip / locked braking
    const leavingSkids =
      !r.isAirborne &&
      !r.offTrack &&
      (r.isDrifting ||
        r.slipIntensity > 0.36 ||
        (brake > 0.65 && Math.abs(r.speed) > 18 && (!r.isPlayer || !this.config.assists.abs)));
    if (leavingSkids) {
      r.skidAccum += Math.abs(r.speed) * dt;
      if (r.skidAccum >= 0.95) {
        r.skidAccum = 0;
        for (const side of [-0.92, 0.92]) {
          const sx = r.pos.x - nfx * 1.38 + nrx * side;
          const sz = r.pos.z - nfz * 1.38 + nrz * side;
          _skidDummy.position.set(sx, r.pos.y + 0.055, sz);
          _skidDummy.rotation.set(0, r.heading, 0);
          _skidDummy.scale.set(1, 1, 1);
          _skidDummy.updateMatrix();
          this.skidInst.setMatrixAt(this.skidCursor, _skidDummy.matrix);
          this.skidCursor = (this.skidCursor + 1) % SKID_POOL;
        }
        this.skidInst.instanceMatrix.needsUpdate = true;
      }
    }

    const quarter = Math.floor((r.sampleIdx / sampleCount) * 4);
    if (quarter >= 1 && quarter <= 3) {
      r.checkpointsHit |= 1 << (quarter - 1);
    }

    if (!this.isFreeRoam && r.lastProgressIdx > sampleCount * 0.75 && r.sampleIdx < sampleCount * 0.25) {
      if ((r.checkpointsHit & 0b111) === 0b111 && !r.finished) {
        const lapTime = this.raceTimeMs - r.lapStartMs;
        r.lastLapMs = lapTime;
        if (r.bestLapMs === null || lapTime < r.bestLapMs) {
          r.bestLapMs = lapTime;
        }
        r.lapStartMs = this.raceTimeMs;
        r.checkpointsHit = 0;

        if (r.lap >= this.config.totalLaps) {
          r.finished = true;
          r.finishTimeMs = this.raceTimeMs;
          if (r.isPlayer && this.phase === 'racing') {
            const standings = this.computeStandings();
            const playerPos = standings.find((s) => s.isPlayer)?.position ?? 1;
            const won = playerPos === 1;
            const res = saveRaceResult(this.config.trackId, r.bestLapMs, this.raceTimeMs, won);
            this.playerBestRecordMs = res.records[this.config.trackId].bestLapMs;
            this.newRecord = res.newBestLap || res.newBestRace;
            this.racerOfMatch = this.computeRacerOfMatch(standings);
            if (this.activeStoryChapter) {
              const evalRes = evaluateChapterObjective(this.activeStoryChapter, {
                position: playerPos,
                driftPoints: Math.round(r.driftPoints),
                topSpeedKmh: Math.round(r.topSpeedKmh),
                overtakes: r.overtakes,
              });
              saveStoryChapterResult(this.activeStoryChapter.id, playerPos, evalRes.passed);
              this.storyResult = {
                chapterId: this.activeStoryChapter.id,
                passed: evalRes.passed,
                checklist: evalRes.checklist,
              };
            }
            this.finishOrbitAngle = 0;
            this.phase = 'finished';
            this.track?.setCharacterMood('celebrate');
            this.audio.playFinishFanfare(won);
            this.emitHud();
          }
        } else {
          r.lap += 1;
          if (r.isPlayer) {
            const isFinal = r.lap === this.config.totalLaps;
            this.lapFlash = isFinal ? 'Final Lap' : `Lap ${r.lap}`;
            this.lapFlashTimer = 2.1;
            this.audio.playLapChime(isFinal);
          }
        }
      }
    }
    r.lastProgressIdx = r.sampleIdx;

    let frac = r.sampleIdx / sampleCount;
    if (r.lap === 1 && r.checkpointsHit === 0 && frac > 0.75) {
      frac -= 1;
    }
    r.totalProgress = r.finished
      ? this.config.totalLaps + 100 - (r.finishTimeMs ?? 0) * 0.00001
      : r.lap - 1 + frac;

    // Track Racer-of-the-Match telemetry stats
    const curKmh = Math.abs(r.speed) * 3.6;
    if (this.phase === 'racing' && curKmh > r.topSpeedKmh) {
      r.topSpeedKmh = curKmh;
    }

    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, steerInput * 0.42, 14, dt);
    r.wheelSpin += (r.speed / 0.39) * dt;

    // 4-Corner Spring-Damper Suspension Simulation (mass-tuned + airborne droop!)
    const presetSuspMul =
      (r.isPlayer && this.config.handlingPreset === 'sim'
        ? 1.25
        : r.isPlayer && this.config.handlingPreset === 'arcade'
          ? 0.8
          : 1.0) / Math.sqrt(massFactor);
    const longLoad = r.isAirborne
      ? 0
      : (brake * 0.072 - throttle * 0.048 - (r.isBoosting ? 0.042 : 0)) * presetSuspMul;
    const latLoad = r.isAirborne
      ? 0
      : THREE.MathUtils.clamp(steerInput * (Math.abs(r.speed) / 52) * 0.072, -0.095, 0.095) *
        presetSuspMul;
    const bumpAmp = r.isAirborne
      ? 0
      : (r.onCurb ? 0.055 : r.offTrack ? 0.072 : 0.008) *
        THREE.MathUtils.clamp(Math.abs(r.speed) / 28, 0.1, 1.35);
    const aeroSquat = r.isAirborne
      ? -0.085 // full rebound droop when wheels hang off the ground in mid-air!
      : Math.pow(Math.min(1, Math.abs(r.speed) / 68), 2) * 0.032;

    const targets = [
      aeroSquat + longLoad + latLoad + Math.sin(this.elapsedTime * 42 + 0.0) * bumpAmp, // Front Right (-X)
      aeroSquat + longLoad - latLoad + Math.sin(this.elapsedTime * 42 + 1.6) * bumpAmp, // Front Left (+X)
      aeroSquat - longLoad + latLoad + Math.sin(this.elapsedTime * 42 + 3.1) * bumpAmp, // Rear Right (-X)
      aeroSquat - longLoad - latLoad + Math.sin(this.elapsedTime * 42 + 4.7) * bumpAmp, // Rear Left (+X)
    ];

    const springK = (r.isPlayer && this.config.handlingPreset === 'sim' ? 88 : 74) * (r.model === 'gle' ? 0.78 : 1.0);
    const damperC = r.model === 'gle' ? 8.8 : 10.4;
    for (let i = 0; i < 4; i++) {
      const disp = r.suspPos[i] - targets[i];
      const acc = -springK * disp - damperC * r.suspVel[i];
      r.suspVel[i] += acc * dt;
      r.suspPos[i] = THREE.MathUtils.clamp(r.suspPos[i] + r.suspVel[i] * dt, -0.15, 0.15);

      if (r.rig.wheelPivots[i]) {
        r.rig.wheelPivots[i].position.y = r.rig.wheelRestY[i] + r.suspPos[i] * 0.65;
        // Subtle dynamic camber tuck under suspension compression
        const sideSign = i % 2 === 0 ? 1 : -1;
        r.rig.wheelPivots[i].rotation.z = sideSign * Math.max(0, r.suspPos[i]) * 0.35;
      }
      if (r.rig.suspensionSprings[i]) {
        r.rig.suspensionSprings[i].scale.y = THREE.MathUtils.clamp(
          1 - r.suspPos[i] * 3.8,
          0.58,
          1.42,
        );
      }
    }

    const frontAvg = (r.suspPos[0] + r.suspPos[1]) * 0.5;
    const rearAvg = (r.suspPos[2] + r.suspPos[3]) * 0.5;
    const rightAvg = (r.suspPos[0] + r.suspPos[2]) * 0.5;
    const leftAvg = (r.suspPos[1] + r.suspPos[3]) * 0.5;

    r.bodyHeave = -(frontAvg + rearAvg) * 0.45;
    r.bodyPitch = THREE.MathUtils.clamp((frontAvg - rearAvg) * 0.72 + r.airPitch, -0.52, 0.46);
    r.bodyRoll = THREE.MathUtils.clamp((rightAvg - leftAvg) * 0.95, -0.12, 0.12);

    r.rig.root.position.copy(r.pos);
    r.rig.root.rotation.y = r.heading;
    r.rig.bodyGroup.position.y = r.bodyHeave;
    r.rig.bodyGroup.rotation.x = r.bodyPitch;
    r.rig.bodyGroup.rotation.z = r.bodyRoll;

    for (const w of r.rig.wheelsSpin) w.rotation.x = r.wheelSpin;
    for (const p of r.rig.frontSteerPivots) p.rotation.y = r.steerAngle;
    if (r.rig.steeringWheel) {
      r.rig.steeringWheel.rotation.z = -r.steerAngle * 2.15;
    }

    // Glowing cherry-red carbon-ceramic brake rotors driven by braking heat & airflow cooling
    r.brakeHeat = THREE.MathUtils.clamp(
      r.brakeHeat + brake * (Math.abs(r.speed) / 36) * 0.95 * dt - (0.28 + Math.abs(r.speed) * 0.008) * dt,
      0,
      1,
    );
    const heat = r.brakeHeat;
    r.rig.rotorMat.emissive.setRGB(heat * 3.2, heat * heat * 0.85, heat * heat * 0.18);
    r.rig.rotorMat.emissiveIntensity = heat > 0.08 ? heat * 2.4 : 0;

    // Detect gear upshift or high-RPM throttle lift-off for exhaust pop/backfire flash + audio cut
    const gInfo = this.computeGearRpm(Math.abs(r.speed), r.manualGear);
    if (gInfo.gear > r.lastGear && Math.abs(r.speed) > 12) {
      r.exhaustPopTimer = 0.15;
      r.shiftCutTimer = 0.075;
      if (r.isPlayer) {
        this.shiftKick = 1.0;
        this.audio.playGearShift(true);
      }
    } else if (
      r.model !== 'gemini' &&
      throttle < 0.05 &&
      r.speed > 44 &&
      gInfo.rpmRatio > 0.72 &&
      Math.random() < dt * 2.6
    ) {
      r.exhaustPopTimer = 0.1;
    }
    r.lastGear = gInfo.gear;
    r.exhaustPopTimer = Math.max(0, r.exhaustPopTimer - dt);

    // Drive HDR emissive bloom intensities on brake bar, active aero DRS/airbrake & exhaust cones
    r.rig.brakeLightMat.emissiveIntensity = brake > 0.1 || r.isDrifting ? 4.4 : 1.05;
    if (r.rig.activeWing) {
      const wingTarget = r.isAirborne ? -0.14 : brake > 0.2 ? 0.52 : r.isBoosting ? -0.1 : 0.06;
      r.rig.activeWing.rotation.x = THREE.MathUtils.damp(
        r.rig.activeWing.rotation.x,
        wingTarget,
        14,
        dt,
      );
    }
    for (const flame of r.rig.nitroFlames) {
      const mat = flame.material as THREE.MeshBasicMaterial;
      if (r.isBoosting) {
        mat.color.setRGB(0.65, 1.85, 3.2);
        mat.opacity = 0.8 + Math.random() * 0.2;
        flame.scale.set(1, 1, 0.9 + Math.random() * 0.72);
      } else if (r.exhaustPopTimer > 0 && r.model !== 'gemini') {
        mat.color.setRGB(3.1, 1.45, 0.35);
        mat.opacity = 0.75 + Math.random() * 0.25;
        flame.scale.set(0.85, 0.85, 0.45 + Math.random() * 0.45);
      } else {
        mat.opacity = 0;
      }
    }
  }

  private resolveCarCollisions(): void {
    const minDist = 2.65;
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const overlap = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;

          if (!a.isRemote) {
            a.pos.x -= nx * overlap;
            a.pos.z -= nz * overlap;
          }
          if (!b.isRemote) {
            b.pos.x += nx * overlap;
            b.pos.z += nz * overlap;
          }

          const rvx = b.vel.x - a.vel.x;
          const rvz = b.vel.z - a.vel.z;
          const sepVel = rvx * nx + rvz * nz;
          if (sepVel < 0) {
            const impulse = -sepVel * 0.75;
            if (!a.isRemote) {
              a.vel.x -= nx * impulse;
              a.vel.z -= nz * impulse;
            }
            if (!b.isRemote) {
              b.vel.x += nx * impulse;
              b.vel.z += nz * impulse;
            }
            if (Math.abs(sepVel) > 2.2) {
              this.triggerCollisionEffect(
                (a.pos.x + b.pos.x) * 0.5,
                (a.pos.y + b.pos.y) * 0.5,
                (a.pos.z + b.pos.z) * 0.5,
                nx,
                nz,
                Math.min(1, Math.abs(sepVel) / 16),
                a.isPlayer || b.isPlayer,
                a,
                b,
                Math.abs(sepVel),
              );
            }
          }
        }
      }
    }
  }

  private computeGearRpm(absSpeedMs: number, manualGear?: number): { gear: number; rpmRatio: number } {
    if (this.config.transmission === 'manual' && manualGear !== undefined) {
      const g = THREE.MathUtils.clamp(manualGear, 1, 6);
      const low = GEAR_THRESHOLDS[g - 1];
      const high = GEAR_THRESHOLDS[Math.min(g, GEAR_THRESHOLDS.length - 1)];
      const ratio = THREE.MathUtils.clamp((absSpeedMs - low) / Math.max(1, high - low), 0, 1);
      return { gear: g, rpmRatio: 0.18 + ratio * 0.82 };
    }
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (absSpeedMs >= GEAR_THRESHOLDS[g - 1]) gear = g;
    }
    const low = GEAR_THRESHOLDS[gear - 1];
    const high = GEAR_THRESHOLDS[Math.min(gear, GEAR_THRESHOLDS.length - 1)];
    const ratio = THREE.MathUtils.clamp((absSpeedMs - low) / Math.max(1, high - low), 0, 1);
    return { gear, rpmRatio: 0.22 + ratio * 0.78 };
  }

  private computeRacerOfMatch(standings: StandingRow[]): RacerOfMatchAward {
    let bestRacer = this.racers[0];
    let bestScore = -1;
    for (const r of this.racers) {
      const row = standings.find((s) => s.id === r.id);
      const posBonus = row ? Math.max(0, 5 - row.position) * 260 : 0;
      const score = posBonus + r.topSpeedKmh * 1.6 + r.driftPoints * 0.45 + r.overtakes * 130;
      if (score > bestScore) {
        bestScore = score;
        bestRacer = r;
      }
    }
    const row = standings.find((s) => s.id === bestRacer.id);
    let title = 'Track Legend';
    let reason = `Finished P${row?.position ?? 1} with commanding pace`;
    if (bestRacer.driftPoints >= 650 && bestRacer.driftPoints >= bestRacer.overtakes * 220) {
      title = 'Drift Master';
      reason = `${Math.round(bestRacer.driftPoints)} drift points through the corners`;
    } else if (bestRacer.overtakes >= 3) {
      title = 'Overtake King';
      reason = `${bestRacer.overtakes} clean passes on the field`;
    } else if (bestRacer.topSpeedKmh >= 265) {
      title = 'Speed Demon';
      reason = `Topped ${Math.round(bestRacer.topSpeedKmh)} km/h on the straights`;
    } else if (row?.position === 1) {
      title = 'Race Dominant';
      reason = `Victory at ${Math.round(bestRacer.topSpeedKmh)} km/h peak speed`;
    }

    return {
      racerId: bestRacer.id,
      name: bestRacer.name,
      color: bestRacer.colorHex,
      title,
      reason,
      topSpeedKmh: Math.round(bestRacer.topSpeedKmh),
      driftPoints: Math.round(bestRacer.driftPoints),
      overtakes: bestRacer.overtakes,
    };
  }

  private computeStandings(): StandingRow[] {
    const sorted = [...this.racers].sort((a, b) => b.totalProgress - a.totalProgress);
    const leader = sorted[0];
    return sorted.map((r, i) => {
      const gapMeters = Math.max(
        0,
        (leader.totalProgress - r.totalProgress) * (this.track?.totalLength ?? 1800),
      );
      const gapMs =
        r.finished && leader.finished
          ? Math.max(0, (r.finishTimeMs ?? 0) - (leader.finishTimeMs ?? 0))
          : Math.round((gapMeters / 52) * 1000);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        color: r.colorHex,
        isPlayer: r.isPlayer,
        isRemote: r.isRemote,
        position: i + 1,
        lap: Math.min(r.lap, this.config.totalLaps),
        finished: r.finished,
        finishTimeMs: r.finishTimeMs,
        bestLapMs: r.bestLapMs,
        gapMs,
      };
    });
  }

  private computeRemoteLabels(): RemoteLabel[] {
    if (!this.isMultiplayer) return [];
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const out: RemoteLabel[] = [];

    for (const r of this.racers) {
      if (r.isPlayer || !r.isRemote) continue;
      _proj.set(r.pos.x, r.pos.y + 2.35, r.pos.z);
      const dist = _proj.distanceTo(this.camera.position);
      _proj.project(this.camera);
      const visible = _proj.z > -1 && _proj.z < 1 && dist < 140;
      if (!visible) continue;
      out.push({
        id: r.id,
        name: r.name,
        color: r.colorHex,
        screenX: (_proj.x * 0.5 + 0.5) * w,
        screenY: (-_proj.y * 0.5 + 0.5) * h,
        visible: true,
      });
    }
    return out;
  }

  private positionCameraImmediate(): void {
    const player = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
    if (!player) return;
    if (this.phase === 'menu' || this.phase === 'lobby') {
      this.updateCameraMenu();
      return;
    }
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);
    this.camera.position.set(
      player.pos.x - fx * 9.6,
      player.pos.y + 4.4,
      player.pos.z - fz * 9.6,
    );
    this.camera.lookAt(player.pos.x + fx * 6, player.pos.y + 1.1, player.pos.z + fz * 6);
  }

  private updateCameraMenu(): void {
    const focus = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
    if (!focus) return;
    if (this.garageMode) {
      const horiz = Math.cos(this.garagePitch) * this.garageDist;
      const vert = Math.sin(this.garagePitch) * this.garageDist + 0.95;
      const cx = focus.pos.x + Math.sin(focus.heading + this.garageYaw) * horiz;
      const cz = focus.pos.z + Math.cos(focus.heading + this.garageYaw) * horiz;
      this.camera.position.lerp(_camTargetPos.set(cx, focus.pos.y + vert, cz), 0.16);
      this.camera.lookAt(focus.pos.x, focus.pos.y + (focus.model === 'gle' ? 1.05 : 0.72), focus.pos.z);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 8, 0.016);
      this.camera.updateProjectionMatrix();
      this.updateShadowLight(focus);
      return;
    }
    const radius = 11.4;
    const cx = focus.pos.x + Math.sin(focus.heading + this.menuOrbitAngle) * radius;
    const cz = focus.pos.z + Math.cos(focus.heading + this.menuOrbitAngle) * radius;
    this.camera.position.set(cx, focus.pos.y + 3.85, cz);
    this.camera.lookAt(focus.pos.x, focus.pos.y + 0.9, focus.pos.z);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.updateShadowLight(focus);
  }

  private updateCameraIntro(player: RacerState, u: number): void {
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);
    const rx = -fz;
    const rz = fx;
    // 4-stage cinematic grid intro fly-by
    if (u < 0.28) {
      // Stage 1: High mountain/lake overview sweeping down toward the paddock straight
      const p = u / 0.28;
      const e = p * p * (3 - 2 * p);
      _camTargetPos.set(
        player.pos.x + fx * THREE.MathUtils.lerp(48, 26, e) + rx * THREE.MathUtils.lerp(-28, -14, e),
        player.pos.y + THREE.MathUtils.lerp(24, 9.5, e),
        player.pos.z + fz * THREE.MathUtils.lerp(48, 26, e) + rz * THREE.MathUtils.lerp(-28, -14, e),
      );
      _camLookAt.set(
        player.pos.x + fx * THREE.MathUtils.lerp(18, 12, e),
        player.pos.y + 1.4,
        player.pos.z + fz * THREE.MathUtils.lerp(18, 12, e),
      );
    } else if (u < 0.54) {
      // Stage 2: Low dolly gliding past waving starter marshal & cheering rigged grandstands
      const p = (u - 0.28) / 0.26;
      const e = p * p * (3 - 2 * p);
      _camTargetPos.set(
        player.pos.x + fx * THREE.MathUtils.lerp(26, 9.2, e) + rx * THREE.MathUtils.lerp(-14, 7.8, e),
        player.pos.y + THREE.MathUtils.lerp(9.5, 2.35, e),
        player.pos.z + fz * THREE.MathUtils.lerp(26, 9.2, e) + rz * THREE.MathUtils.lerp(-14, 7.8, e),
      );
      _camLookAt.set(
        player.pos.x + fx * THREE.MathUtils.lerp(12, 2.2, e),
        player.pos.y + 1.2,
        player.pos.z + fz * THREE.MathUtils.lerp(12, 2.2, e),
      );
    } else if (u < 0.78) {
      // Stage 3: Tight hero pass showcasing hypercar clearcoat, rotors & revving exhaust pops
      const p = (u - 0.54) / 0.24;
      const e = p * p * (3 - 2 * p);
      const angle = THREE.MathUtils.lerp(0.55, 2.15, e);
      const radius = THREE.MathUtils.lerp(6.8, 5.8, e);
      _camTargetPos.set(
        player.pos.x + Math.sin(player.heading + angle) * radius,
        player.pos.y + THREE.MathUtils.lerp(1.85, 1.55, e),
        player.pos.z + Math.cos(player.heading + angle) * radius,
      );
      _camLookAt.set(player.pos.x, player.pos.y + 0.85, player.pos.z);
    } else {
      // Stage 4: Smooth settle into active chase camera behind the player car
      const p = (u - 0.78) / 0.22;
      const e = p * p * (3 - 2 * p);
      const angle = THREE.MathUtils.lerp(2.15, Math.PI, e);
      const radius = THREE.MathUtils.lerp(5.8, 8.9, e);
      _camTargetPos.set(
        player.pos.x + Math.sin(player.heading + angle) * radius,
        player.pos.y + THREE.MathUtils.lerp(1.55, 3.85, e),
        player.pos.z + Math.cos(player.heading + angle) * radius,
      );
      _camLookAt.set(
        player.pos.x + fx * THREE.MathUtils.lerp(0.0, 7.2, e),
        player.pos.y + THREE.MathUtils.lerp(0.85, 1.1, e),
        player.pos.z + fz * THREE.MathUtils.lerp(0.0, 7.2, e),
      );
    }
    this.camera.position.copy(_camTargetPos);
    this.camera.lookAt(_camLookAt);
    this.camera.fov = THREE.MathUtils.lerp(50, 60, u);
    this.camera.updateProjectionMatrix();
  }

  private updateCameraFinishOrbit(player: RacerState): void {
    const radius = 9.4;
    const cx = player.pos.x + Math.sin(player.heading + this.finishOrbitAngle) * radius;
    const cz = player.pos.z + Math.cos(player.heading + this.finishOrbitAngle) * radius;
    _camTargetPos.set(cx, player.pos.y + 2.9 + Math.sin(this.finishOrbitAngle * 0.7) * 0.55, cz);
    this.camera.position.lerp(_camTargetPos, 0.08);
    this.camera.lookAt(player.pos.x, player.pos.y + 0.95, player.pos.z);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 54, 0.06);
    this.camera.updateProjectionMatrix();
  }

  private updateCameraGameplay(player: RacerState, dt: number): void {
    const fx = Math.sin(player.heading);
    const fz = Math.cos(player.heading);
    const rx = -fz;
    const rz = fx;
    const speedRatio = THREE.MathUtils.clamp(Math.abs(player.speed) / 68, 0, 1.25);

    this.camShake = Math.max(0, this.camShake - dt * 1.6);
    const shakeX = (Math.random() - 0.5) * this.camShake;
    const shakeY = (Math.random() - 0.5) * this.camShake;

    if (this.ejectedDriver?.active) {
      const ed = this.ejectedDriver;
      _camTargetPos.set(
        ed.pos.x - fx * 6.5 + rx * 4.5,
        ed.pos.y + 2.8,
        ed.pos.z - fz * 6.5 + rz * 4.5,
      );
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-8 * dt));
      this.camera.lookAt(ed.pos);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 66, 7, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.rearView) {
      _camTargetPos.set(
        player.pos.x + fx * 5.2 + shakeX * 0.4,
        player.pos.y + 2.55 + shakeY * 0.4,
        player.pos.z + fz * 5.2,
      );
      _camLookAt.set(player.pos.x - fx * 22, player.pos.y + 1.15, player.pos.z - fz * 22);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-24 * dt));
      this.camera.lookAt(_camLookAt);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 64, 9, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    const gleLift = player.model === 'gle' ? 0.38 : 0;
    if (this.cameraMode === 'hood') {
      _camTargetPos.set(
        player.pos.x + fx * 0.55 + shakeX * 0.3,
        player.pos.y + 1.48 + gleLift + player.bodyHeave + shakeY * 0.3,
        player.pos.z + fz * 0.55,
      );
      _camLookAt.set(player.pos.x + fx * 28, player.pos.y + 1.12 + gleLift * 0.85, player.pos.z + fz * 28);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-26 * dt));
      this.camera.lookAt(_camLookAt);
    } else if (this.cameraMode === 'bumper') {
      _camTargetPos.set(
        player.pos.x + fx * 1.92 + shakeX * 0.35,
        player.pos.y + 0.68 + gleLift * 0.45 + shakeY * 0.35,
        player.pos.z + fz * 1.92,
      );
      _camLookAt.set(player.pos.x + fx * 30, player.pos.y + 0.78 + gleLift * 0.35, player.pos.z + fz * 30);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-28 * dt));
      this.camera.lookAt(_camLookAt);
    } else if (this.cameraMode === 'cockpit') {
      // Positioned inside framed glasshouse behind LHD steering wheel (car local +X = -rx)
      const sideX = player.model === 'gle' ? 0.38 : 0.32;
      _camTargetPos.set(
        player.pos.x - rx * sideX + fx * 0.02 + shakeX * 0.1,
        player.pos.y + 1.03 + gleLift + player.bodyHeave * 0.8 + shakeY * 0.1,
        player.pos.z - rz * sideX + fz * 0.02,
      );
      _camLookAt.set(
        player.pos.x - rx * (sideX * 0.75) + fx * 24,
        player.pos.y + 0.92 + gleLift - player.bodyPitch * 1.8,
        player.pos.z - rz * (sideX * 0.75) + fz * 24,
      );
      this.camera.position.copy(_camTargetPos);
      this.camera.lookAt(_camLookAt);
    } else if (this.cameraMode === 'broadcast') {
      // Sweeping elevated helicopter / TV crane tracking camera
      const sway = Math.sin(this.elapsedTime * 0.35) * 14;
      _camTargetPos.set(
        player.pos.x - fx * 15 + rx * (18 + sway * 0.4),
        player.pos.y + 12.5 + Math.cos(this.elapsedTime * 0.25) * 2.2,
        player.pos.z - fz * 15 + rz * (18 + sway * 0.4),
      );
      _camLookAt.set(player.pos.x + fx * 3, player.pos.y + 1.0, player.pos.z + fz * 3);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-4.2 * dt));
      this.camera.lookAt(_camLookAt);
    } else {
      const dist = this.cameraMode === 'far' ? 12.8 : 8.8;
      const height = this.cameraMode === 'far' ? 5.6 : 3.75;
      _camTargetPos.set(
        player.pos.x - fx * dist + shakeX,
        player.pos.y + height + shakeY,
        player.pos.z - fz * dist,
      );
      _camLookAt.set(player.pos.x + fx * 7.5, player.pos.y + 1.1, player.pos.z + fz * 7.5);
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-8.5 * dt));
      this.camera.lookAt(_camLookAt);
    }

    const baseFov =
      this.cameraMode === 'bumper'
        ? 74
        : this.cameraMode === 'hood'
          ? 68
          : this.cameraMode === 'cockpit'
            ? 66
            : this.cameraMode === 'broadcast'
              ? 46
              : 60;
    const targetFov =
      baseFov +
      speedRatio * (this.cameraMode === 'broadcast' ? 5 : 12) +
      (player.isBoosting ? 9 : 0) +
      (player.isAirborne ? 5.5 : 0) +
      this.shiftKick * 2.2;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    const rollScale = this.cameraMode === 'broadcast' ? 0.008 : 0.028;
    const targetRoll = THREE.MathUtils.clamp(
      -player.angularVel * speedRatio * rollScale,
      -0.055,
      0.055,
    );
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 7, dt);
    this.camera.rotation.z += this.camRoll;
  }

  private updateShadowLight(focus: RacerState): void {
    _v2.set(focus.pos.x + 80, focus.pos.y + 115, focus.pos.z - 70);
    this.keyLight.position.copy(_v2);
    this.keyLight.target.position.copy(focus.pos);
    this.keyLight.target.updateMatrixWorld();
  }

  private emitHud(): void {
    const player = this.racers.find((r) => r.isPlayer) ?? this.racers[0];
    if (!player) return;

    const standings = this.computeStandings();
    // Track live overtakes whenever a racer climbs up the standings during racing
    if (this.phase === 'racing') {
      for (const row of standings) {
        const r = this.racers.find((x) => x.id === row.id);
        if (!r) continue;
        if (row.position < r.lastStandingRank) {
          r.overtakes += r.lastStandingRank - row.position;
        }
        r.lastStandingRank = row.position;
      }
    }

    const pRow = standings.find((s) => s.isPlayer) ?? standings[0];
    const gearInfo = this.computeGearRpm(Math.abs(player.speed), player.manualGear);

    this.onHudUpdate({
      phase: this.phase,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      speedKmh: Math.round(Math.abs(player.speed) * 3.6),
      rpmRatio: gearInfo.rpmRatio,
      gear: gearInfo.gear,
      nitro: Math.round(player.nitro),
      isBoosting: player.isBoosting,
      isDrifting: player.isDrifting,
      position: pRow.position,
      totalRacers: this.racers.length,
      lap: Math.min(player.lap, this.config.totalLaps),
      totalLaps: this.config.totalLaps,
      currentLapMs:
        this.phase === 'racing' ? Math.max(0, this.raceTimeMs - player.lapStartMs) : 0,
      lastLapMs: player.lastLapMs,
      bestLapMs: player.bestLapMs,
      totalRaceMs: this.raceTimeMs,
      wrongWay: player.wrongWay,
      offTrack: player.offTrack,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      standings,
      minimapRacers: this.racers.map((r) => ({
        id: r.id,
        x: r.pos.x,
        z: r.pos.z,
        heading: r.heading,
        color: r.colorHex,
        isPlayer: r.isPlayer,
      })),
      remoteLabels: this.computeRemoteLabels(),
      trackId: this.config.trackId,
      timeOfDay: this.config.timeOfDay,
      playerBestRecordMs: this.playerBestRecordMs,
      newRecord: this.newRecord,
      lapFlash: this.lapFlash,
      isMultiplayer: this.isMultiplayer,
      isFreeRoam: this.isFreeRoam,
      handlingPreset: this.config.handlingPreset,
      transmission: this.config.transmission,
      rearView: this.rearView,
      steerSensitivity: this.config.steerSensitivity,
      driftPoints: Math.round(player.driftPoints),
      topSpeedKmh: Math.round(player.topSpeedKmh),
      overtakes: player.overtakes,
      racerOfMatch: this.racerOfMatch,
      suspensionCompression: [
        THREE.MathUtils.clamp(player.suspPos[1] / 0.13, -1, 1), // FL (+X)
        THREE.MathUtils.clamp(player.suspPos[0] / 0.13, -1, 1), // FR (-X)
        THREE.MathUtils.clamp(player.suspPos[3] / 0.13, -1, 1), // RL (+X)
        THREE.MathUtils.clamp(player.suspPos[2] / 0.13, -1, 1), // RR (-X)
      ],
      impactFlash: this.impactFlash,
      assists: { ...this.config.assists },
      assistFlags: { ...this.assistFlags },
      brakeHeat: player.brakeHeat,
      storyChapterId: this.activeStoryChapter?.id ?? null,
      storyResult: this.storyResult,
      isEjected: Boolean(this.ejectedDriver?.active),
      geminiJoined: this.geminiJoined,
      isAirborne: player.isAirborne,
      airTime: player.airTime,
      gForce: [player.latG, player.longG],
      engineLabel: getEngineLabel(player.model),
      weather: this.config.weather,
      quality: this.config.quality,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('blur', this.handleBlurBound);
    document.removeEventListener('visibilitychange', this.handleBlurBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestoredBound,
    );
    this.resizeObserver?.disconnect();
    this.clearWorld();
    this.particlePoints.geometry.dispose();
    (this.particlePoints.material as THREE.Material).dispose();
    this.scene.remove(this.sparkLines);
    this.sparkLines.geometry.dispose();
    (this.sparkLines.material as THREE.Material).dispose();
    this.scene.remove(this.rainLines);
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.scene.remove(this.contactLight);
    this.scene.remove(this.shardInst);
    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.clearEjectedDriver();
    this.scene.remove(this.skidInst);
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.roadMirrorRT?.dispose();
    this.rearMirrorRT?.dispose();
    this.rearMirrorMat?.dispose();
    this.composer?.dispose();
    this.iblHandle?.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
