import * as THREE from 'three';
import {
  createBrakeRotorTexture,
  createBrushedMetalNormal,
  createCanopyGlassTexture,
  createCarbonFiberPbr,
  createCarPanelPbr,
  createCockpitDashTexture,
  createContactShadowTexture,
  createHoneycombGrillePbr,
  createLicensePlateTexture,
  createMetallicFlakeNormal,
  createTireSidewallTexture,
  createTireTreadPbr,
} from './textures';
import type { CarModelId } from './types';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelsSpin: THREE.Object3D[];
  wheelPivots: THREE.Object3D[]; // FL, FR, RL, RR pivots for individual vertical suspension travel
  wheelRestY: number[];
  suspensionSprings: THREE.Object3D[]; // visible coilover struts compressing dynamically
  frontSteerPivots: THREE.Object3D[];
  steeringWheel: THREE.Object3D | null;
  brakeLightMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  activeWing: THREE.Object3D | null;
  nitroFlames: THREE.Mesh[];
  headlightGlow: THREE.SpotLight | null;
  headlightBeams: THREE.Group;
  shadowPlane: THREE.Mesh;
  mirrorMeshes: THREE.Mesh[];
  mirrorGlassMat: THREE.MeshPhysicalMaterial;
  helmetMesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

let cachedShadowTex: THREE.CanvasTexture | null = null;
let cachedCarbonPbr: ReturnType<typeof createCarbonFiberPbr> | null = null;
let cachedFlakeNormal: THREE.DataTexture | null = null;
let cachedTirePbr: ReturnType<typeof createTireTreadPbr> | null = null;
let cachedRotorTex: THREE.CanvasTexture | null = null;
let cachedBrushedNormal: THREE.DataTexture | null = null;
let cachedCarPanelPbr: ReturnType<typeof createCarPanelPbr> | null = null;
let cachedHoneycombPbr: ReturnType<typeof createHoneycombGrillePbr> | null = null;
let cachedTireSidewallTex: THREE.CanvasTexture | null = null;
let cachedCockpitDashTex: THREE.CanvasTexture | null = null;
let cachedLicensePlateTex: THREE.CanvasTexture | null = null;
let cachedCanopyGlassTex: THREE.CanvasTexture | null = null;

function ensureSharedAssets(): void {
  if (!cachedShadowTex) cachedShadowTex = createContactShadowTexture();
  if (!cachedCarbonPbr) cachedCarbonPbr = createCarbonFiberPbr(4);
  if (!cachedFlakeNormal) cachedFlakeNormal = createMetallicFlakeNormal(4);
  if (!cachedTirePbr) cachedTirePbr = createTireTreadPbr(4);
  if (!cachedRotorTex) cachedRotorTex = createBrakeRotorTexture(4);
  if (!cachedBrushedNormal) cachedBrushedNormal = createBrushedMetalNormal(4);
  if (!cachedCarPanelPbr) cachedCarPanelPbr = createCarPanelPbr(8);
  if (!cachedHoneycombPbr) cachedHoneycombPbr = createHoneycombGrillePbr(4);
  if (!cachedTireSidewallTex) cachedTireSidewallTex = createTireSidewallTexture(8);
  if (!cachedCockpitDashTex) cachedCockpitDashTex = createCockpitDashTexture(8);
  if (!cachedLicensePlateTex) cachedLicensePlateTex = createLicensePlateTexture(8);
  if (!cachedCanopyGlassTex) cachedCanopyGlassTex = createCanopyGlassTexture(8);
}

function ensureUv1(geo: THREE.BufferGeometry): void {
  if (geo.attributes.uv && !geo.attributes.uv1) {
    geo.setAttribute('uv1', geo.attributes.uv);
  }
}

/** Smooth lathed radial automotive tire with curved bead seat, bulged sidewalls & rounded shoulders. */
function buildLathedTireGeometry(outerRadius: number, rimRadius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const wallH = outerRadius - rimRadius;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius, -hw + 0.012),
    new THREE.Vector2(rimRadius + wallH * 0.16, -hw - 0.008), // outer rim protector lip
    new THREE.Vector2(rimRadius + wallH * 0.52, -hw - 0.014), // subtle sidewall bulge
    new THREE.Vector2(outerRadius - wallH * 0.18, -hw + 0.016), // rounded shoulder
    new THREE.Vector2(outerRadius, -hw + 0.048), // tread edge
    new THREE.Vector2(outerRadius + 0.004, 0), // subtle crowned contact patch
    new THREE.Vector2(outerRadius, hw - 0.048),
    new THREE.Vector2(outerRadius - wallH * 0.18, hw - 0.016),
    new THREE.Vector2(rimRadius + wallH * 0.52, hw + 0.014),
    new THREE.Vector2(rimRadius + wallH * 0.16, hw + 0.008),
    new THREE.Vector2(rimRadius, hw - 0.012),
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Deep stepped concave forged alloy wheel barrel via LatheGeometry. */
function buildSteppedRimBarrelGeometry(rimRadius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius * 0.84, -hw),
    new THREE.Vector2(rimRadius + 0.008, -hw),
    new THREE.Vector2(rimRadius + 0.012, -hw + 0.025),
    new THREE.Vector2(rimRadius - 0.012, -hw + 0.036),
    new THREE.Vector2(rimRadius - 0.014, hw - 0.068),
    new THREE.Vector2(rimRadius + 0.012, hw - 0.028),
    new THREE.Vector2(rimRadius + 0.014, hw),
    new THREE.Vector2(rimRadius - 0.008, hw),
    new THREE.Vector2(rimRadius - 0.026, hw - 0.024),
    new THREE.Vector2(rimRadius - 0.028, -hw + 0.04),
    new THREE.Vector2(rimRadius * 0.84, -hw),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered beveled 3D forged alloy Y-spoke blade. */
function buildBeveledSpokeGeometry(length: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.022, 0.02);
  s.lineTo(0.022, 0.02);
  s.lineTo(0.015, length);
  s.lineTo(-0.015, length);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.034,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.017);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted beveled 6-piston Brembo-style brake caliper body. */
function buildBeveledCaliperGeometry(scale = 1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.055 * scale, -0.11 * scale);
  s.quadraticCurveTo(0.068 * scale, -0.125 * scale, 0.08 * scale, 0);
  s.quadraticCurveTo(0.068 * scale, 0.125 * scale, -0.055 * scale, 0.11 * scale);
  s.quadraticCurveTo(-0.018 * scale, 0, -0.055 * scale, -0.11 * scale);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.12 * scale,
    bevelEnabled: true,
    bevelThickness: 0.012 * scale,
    bevelSize: 0.01 * scale,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.06 * scale);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Real helical coilover suspension spring tube wrapping an inner shock piston. */
function buildHelicalSpringGeometry(height: number, radius: number, turns = 6): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = turns * 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, (t - 0.5) * height, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segs, 0.012, 6, false);
}

/** Dark curved inner wheel-well arch tub preventing see-through daylight behind wheels. */
function addWheelWellLiner(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  depth: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): void {
  const geo = new THREE.CylinderGeometry(radius, radius, depth, 20, 1, true, 0, Math.PI);
  geo.rotateZ(Math.PI / 2);
  const liner = new THREE.Mesh(geo, mat);
  liner.position.set(x * 0.88, y + 0.02, z);
  parent.add(liner);
  disposables.push(geo);
}

/** Double-walled hollow chamfered titanium exhaust tip with deep recessed dark throat. */
function buildHollowExhaustGeometry(outerR: number, length: number, segs = 20): THREE.BufferGeometry {
  const innerR = outerR * 0.82;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR * 0.65, -length * 0.5),
    new THREE.Vector2(outerR * 1.04, -length * 0.5),
    new THREE.Vector2(outerR, length * 0.42),
    new THREE.Vector2(outerR * 0.96, length * 0.5),
    new THREE.Vector2(innerR, length * 0.48),
    new THREE.Vector2(innerR * 0.92, -length * 0.25),
    new THREE.Vector2(innerR * 0.65, -length * 0.5),
  ];
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface BodyStation {
  z: number;
  halfW: number;
  bottomY: number;
  beltY: number;
  topY: number;
  crownW: number;
  pinch?: number; // wasp-waist door undercut depth
}

/**
 * High-resolution sculpted lofted fuselage (44 × 32 smooth vertices) featuring
 * flared haunches over both axles, coke-bottle door undercuts, curved crowns,
 * and smooth outward vertex normals.
 */
function buildSculptedBodyGeometry(
  stations: BodyStation[],
  frontAxleZ: number,
  rearAxleZ: number,
  archFlareAmount = 0.085,
  lengthSegs = 56,
  ringSegs = 40,
): THREE.BufferGeometry {
  const halfWCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.halfW)));
  const botCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.bottomY)));
  const beltCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.beltY)));
  const topCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.topY)));
  const crownWCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.crownW)));
  const pinchCurve = new THREE.SplineCurve(stations.map((s) => new THREE.Vector2(s.z, s.pinch ?? 0)));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const z = halfWCurve.getPoint(t).x;
    const hwBase = Math.max(0.08, halfWCurve.getPoint(t).y);
    const bot = botCurve.getPoint(t).y;
    const belt = Math.max(bot + 0.08, beltCurve.getPoint(t).y);
    const top = Math.max(belt + 0.02, topCurve.getPoint(t).y);
    const cw = THREE.MathUtils.clamp(crownWCurve.getPoint(t).y, 0.04, hwBase * 0.94);
    const pinch = Math.max(0, pinchCurve.getPoint(t).y);

    // Muscular wheel-arch flare bumps smoothly around front & rear axle stations
    const fDist = Math.abs(z - frontAxleZ);
    const rDist = Math.abs(z - rearAxleZ);
    const fArch = Math.exp(-(fDist * fDist) / 0.24) * archFlareAmount;
    const rArch = Math.exp(-(rDist * rDist) / 0.3) * archFlareAmount * 1.25;
    const hw = hwBase + fArch + rArch;

    // Slight wheel-well vertical cut near bottom sill so big forged wheels sit tucked cleanly
    const fWellCut = Math.exp(-(fDist * fDist) / 0.14) * 0.14;
    const rWellCut = Math.exp(-(rDist * rDist) / 0.17) * 0.16;

    for (let j = 0; j <= ringSegs; j++) {
      const s = j / ringSegs;
      const angle = s * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const xSign = sinA >= 0 ? 1 : -1;
      const absSin = Math.abs(sinA);

      let x = 0;
      let y = 0;
      if (cosA >= 0) {
        // Crown + sculpted haunch shoulder ridge (subtle concave deck dip like real mid-engine cars)
        const upT = Math.pow(cosA, 0.64);
        const sideT = Math.pow(absSin, 0.72);
        const ridgeLift = Math.sin(cosA * Math.PI) * 0.032;
        const wBlend = THREE.MathUtils.lerp(hw, cw, upT * 0.74);
        x = xSign * sideT * wBlend;
        y = THREE.MathUtils.lerp(belt, top, upT) + ridgeLift;
      } else {
        // Lower wasp-waist door undercut crease + rocker skirt flare
        const dnT = Math.pow(-cosA, 0.56);
        const sideT = Math.pow(absSin, 0.54);
        const undercut = Math.sin(dnT * Math.PI) * pinch;
        const skirtW = THREE.MathUtils.lerp(hw, hw * 0.88, dnT) - undercut;
        x = xSign * sideT * Math.max(0.1, skirtW);
        y = THREE.MathUtils.lerp(belt, bot, dnT);
        // Tuck wheel-arch underside subtly around the tires
        const sideMask = Math.pow(absSin, 1.8) * (1 - dnT * 0.45);
        y += sideMask * (fWellCut + rWellCut) * 0.4;
        if (sideMask > 0.4 && dnT > 0.35) {
          x *= 1 - (fWellCut + rWellCut) * 0.38;
        }
      }

      positions.push(x, y, z);
      uvs.push(s, t);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const rearCenterIdx = positions.length / 3;
  positions.push(0, (stations[0].bottomY + stations[0].topY) * 0.5, stations[0].z);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(rearCenterIdx, j, j + 1);
  }

  const noseCenterIdx = positions.length / 3;
  const last = stations[stations.length - 1];
  positions.push(0, (last.bottomY + last.topY) * 0.5, last.z);
  uvs.push(0.5, 1);
  const noseStart = lengthSegs * stride;
  for (let j = 0; j < ringSegs; j++) {
    indices.push(noseCenterIdx, noseStart + j + 1, noseStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a smooth sculpted glass cockpit greenhouse canopy matching each hypercar. */
function buildCanopyGeometry(
  zRear: number,
  zPeak: number,
  zFront: number,
  halfWidthBase: number,
  baseY: number,
  peakY: number,
): THREE.BufferGeometry {
  return buildSculptedBodyGeometry(
    [
      { z: zRear, halfW: halfWidthBase * 0.48, bottomY: baseY, beltY: baseY + 0.08, topY: baseY + 0.16, crownW: halfWidthBase * 0.28 },
      { z: THREE.MathUtils.lerp(zRear, zPeak, 0.52), halfW: halfWidthBase * 0.88, bottomY: baseY, beltY: baseY + 0.2, topY: peakY - 0.03, crownW: halfWidthBase * 0.52 },
      { z: zPeak, halfW: halfWidthBase, bottomY: baseY, beltY: baseY + 0.24, topY: peakY, crownW: halfWidthBase * 0.56 },
      { z: THREE.MathUtils.lerp(zPeak, zFront, 0.62), halfW: halfWidthBase * 0.9, bottomY: baseY - 0.02, beltY: baseY + 0.15, topY: THREE.MathUtils.lerp(baseY, peakY, 0.55), crownW: halfWidthBase * 0.5 },
      { z: zFront, halfW: halfWidthBase * 0.64, bottomY: baseY - 0.05, beltY: baseY + 0.04, topY: baseY + 0.09, crownW: halfWidthBase * 0.38 },
    ],
    99,
    -99,
    0,
    32,
    28,
  );
}

/** Generates smooth curved beveled airfoil wing element using ExtrudeGeometry. */
function buildAirfoilWing(span: number, chord: number, thickness: number, camber = 0.055): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-chord * 0.5, 0);
  shape.quadraticCurveTo(0, thickness + camber, chord * 0.5, thickness * 0.32);
  shape.quadraticCurveTo(0, -thickness * 0.32 + camber * 0.38, -chord * 0.5, 0);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geo.translate(0, 0, -span * 0.5);
  geo.rotateY(Math.PI / 2);
  ensureUv1(geo);
  return geo;
}

/** Sculpted wheel-arch fender lip molding hugging top half of tire. */
function addWheelArchLip(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): void {
  const geo = new THREE.TorusGeometry(radius, 0.036, 8, 18, Math.PI * 1.06);
  geo.rotateY(Math.PI / 2);
  geo.rotateZ(-0.03);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  disposables.push(geo);
}

/** Detailed interior cockpit tub visible through glass & in Cockpit Camera view. */
function addCockpitInterior(
  parent: THREE.Group,
  carbonMat: THREE.Material,
  accentMat: THREE.Material,
  mirrorGlassMat: THREE.Material,
  alcantaraMat: THREE.Material,
  dashDisplayMat: THREE.Material,
  isGle: boolean,
  mirrorMeshes: THREE.Mesh[],
  disposables: Array<{ dispose: () => void }>,
): THREE.Object3D {
  const yOff = isGle ? 0.34 : 0;
  const dashGeo = new THREE.BoxGeometry(isGle ? 1.44 : 1.26, isGle ? 0.28 : 0.22, 0.44);
  ensureUv1(dashGeo);
  const dash = new THREE.Mesh(dashGeo, alcantaraMat);
  dash.position.set(0, 0.72 + yOff, isGle ? 0.72 : 0.62);

  // Illuminated GT digital telemetry instrument cluster angled toward driver
  const clusterGeo = new THREE.PlaneGeometry(isGle ? 0.88 : 0.46, isGle ? 0.14 : 0.125);
  const cluster = new THREE.Mesh(clusterGeo, dashDisplayMat);
  cluster.position.set(isGle ? 0.12 : 0.32, isGle ? 0.88 + yOff : 0.835 + yOff, isGle ? 0.56 : 0.485);
  cluster.rotation.set(-0.18, Math.PI, 0);
  parent.add(cluster);

  // Sculpted carbon center console tunnel dividing driver & passenger
  const consoleGeo = new THREE.BoxGeometry(isGle ? 0.28 : 0.22, 0.22, isGle ? 1.22 : 1.12);
  ensureUv1(consoleGeo);
  const consoleMesh = new THREE.Mesh(consoleGeo, carbonMat);
  consoleMesh.position.set(0, 0.56 + yOff, 0.14);
  parent.add(consoleMesh);

  // Bolstered racing bucket seats with side wings, headrest & dual racing harness straps
  const seatBaseGeo = new THREE.BoxGeometry(0.42, 0.08, 0.44);
  const seatBackGeo = new THREE.BoxGeometry(0.4, isGle ? 0.58 : 0.48, 0.12);
  const bolsterGeo = new THREE.BoxGeometry(0.08, isGle ? 0.46 : 0.38, 0.24);
  const headRestGeo = new THREE.BoxGeometry(0.24, 0.16, 0.1);
  const harnessGeo = new THREE.BoxGeometry(0.048, isGle ? 0.46 : 0.38, 0.03);
  for (const sx of [isGle ? -0.4 : -0.34, isGle ? 0.4 : 0.34]) {
    const sGrp = new THREE.Group();
    sGrp.position.set(sx, 0.5 + yOff, -0.04);
    const sBase = new THREE.Mesh(seatBaseGeo, alcantaraMat);
    sBase.position.set(0, 0.02, 0.12);
    const sBack = new THREE.Mesh(seatBackGeo, alcantaraMat);
    sBack.position.set(0, isGle ? 0.28 : 0.24, -0.05);
    sBack.rotation.x = -0.2;
    const hr = new THREE.Mesh(headRestGeo, carbonMat);
    hr.position.set(0, isGle ? 0.58 : 0.5, -0.1);
    hr.rotation.x = -0.15;
    for (const bx of [-0.18, 0.18]) {
      const wing = new THREE.Mesh(bolsterGeo, alcantaraMat);
      wing.position.set(bx, 0.16, 0.03);
      wing.rotation.x = -0.18;
      sGrp.add(wing);
    }
    for (const hx of [-0.085, 0.085]) {
      const strap = new THREE.Mesh(harnessGeo, accentMat);
      strap.position.set(hx, isGle ? 0.29 : 0.24, 0.015);
      strap.rotation.x = -0.2;
      sGrp.add(strap);
    }
    sGrp.add(sBase, sBack, hr);
    parent.add(sGrp);
  }

  // Tubular motorsport roll-cage hoop & rear diagonal bars visible through glass
  const rollMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.28 });
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(isGle ? -0.68 : -0.56, 0.62 + yOff, -0.44),
    new THREE.Vector3(isGle ? -0.64 : -0.52, isGle ? 1.56 : 1.04, -0.44),
    new THREE.Vector3(0, isGle ? 1.62 : 1.08, -0.44),
    new THREE.Vector3(isGle ? 0.64 : 0.52, isGle ? 1.56 : 1.04, -0.44),
    new THREE.Vector3(isGle ? 0.68 : 0.56, 0.62 + yOff, -0.44),
  ]);
  const hoopGeo = new THREE.TubeGeometry(hoopCurve, 22, 0.022, 8, false);
  const hoop = new THREE.Mesh(hoopGeo, rollMat);
  parent.add(hoop);

  // Flat-bottom F1/hypercar/AMG steering wheel pivot with brushed aluminum paddle shifters
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(isGle ? 0.38 : 0.32, 0.84 + yOff, isGle ? 0.52 : 0.44);
  const rimGeo = new THREE.TorusGeometry(isGle ? 0.14 : 0.125, 0.02, 10, 24);
  const rim = new THREE.Mesh(rimGeo, alcantaraMat);
  const topMarkGeo = new THREE.BoxGeometry(0.032, 0.045, 0.045);
  const topMark = new THREE.Mesh(topMarkGeo, accentMat);
  topMark.position.set(0, isGle ? 0.136 : 0.122, 0);
  const hubGeo = new THREE.BoxGeometry(0.22, 0.048, 0.028);
  const hub = new THREE.Mesh(hubGeo, carbonMat);
  const paddleGeo = new THREE.BoxGeometry(0.028, 0.095, 0.014);
  for (const px of [-0.095, 0.095]) {
    const pad = new THREE.Mesh(paddleGeo, rollMat);
    pad.position.set(px, 0.02, 0.022);
    wheelPivot.add(pad);
  }
  wheelPivot.add(rim, topMark, hub);
  parent.add(dash, wheelPivot);

  // Body-colored A-pillar trim frames visible from cockpit camera
  const pillarGeo = new THREE.BoxGeometry(0.05, isGle ? 0.68 : 0.56, 0.065);
  for (const sx of [isGle ? -0.78 : -0.66, isGle ? 0.78 : 0.66]) {
    const pil = new THREE.Mesh(pillarGeo, carbonMat);
    pil.position.set(sx, 0.96 + yOff + (isGle ? 0.06 : 0), isGle ? 0.86 : 0.74);
    pil.rotation.x = isGle ? -0.68 : -0.92;
    pil.rotation.z = sx > 0 ? 0.16 : -0.16;
    parent.add(pil);
  }

  // Interior rearview mirror suspended at top center of windshield (faces -Z toward driver)
  const rvStemGeo = new THREE.BoxGeometry(0.024, 0.08, 0.024);
  const rvCaseGeo = new THREE.BoxGeometry(0.26, 0.072, 0.03);
  const rvGlassGeo = new THREE.PlaneGeometry(0.235, 0.055);
  // Rotate so face points toward driver (-Z) and flip X horizontally like a real mirror
  rvGlassGeo.rotateY(Math.PI);
  const rvUv = rvGlassGeo.attributes.uv;
  for (let i = 0; i < rvUv.count; i++) {
    rvUv.setX(i, 1 - rvUv.getX(i));
  }
  const rvGroup = new THREE.Group();
  rvGroup.position.set(0, isGle ? 1.54 : 1.07, isGle ? 0.66 : 0.58);
  const rvStem = new THREE.Mesh(rvStemGeo, carbonMat);
  rvStem.position.set(0, 0.055, 0.02);
  const rvCase = new THREE.Mesh(rvCaseGeo, carbonMat);
  const rvGlass = new THREE.Mesh(rvGlassGeo, mirrorGlassMat);
  rvGlass.position.set(0, 0, -0.017);
  rvGroup.add(rvStem, rvCase, rvGlass);
  parent.add(rvGroup);
  mirrorMeshes.push(rvGlass);

  disposables.push(
    dashGeo,
    clusterGeo,
    consoleGeo,
    seatBaseGeo,
    seatBackGeo,
    bolsterGeo,
    headRestGeo,
    harnessGeo,
    rollMat,
    hoopGeo,
    rimGeo,
    topMarkGeo,
    hubGeo,
    paddleGeo,
    pillarGeo,
    rvStemGeo,
    rvCaseGeo,
    rvGlassGeo,
  );
  return wheelPivot;
}

/** Iconic Lamborghini Y-shaped LED DRL headlight assembly + projector pod. */
function addYHeadlight(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  side: 1 | -1,
  drlMat: THREE.Material,
  housingMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): void {
  const g = new THREE.Group();
  const housingGeo = new THREE.BoxGeometry(0.26, 0.08, 0.52);
  const housing = new THREE.Mesh(housingGeo, housingMat);
  housing.position.set(0, -0.015, 0.06);
  const stemGeo = new THREE.BoxGeometry(0.038, 0.028, 0.52);
  const armGeo = new THREE.BoxGeometry(0.034, 0.026, 0.25);
  const stem = new THREE.Mesh(stemGeo, drlMat);
  stem.position.set(0, 0.01, 0.15);
  stem.rotation.y = side * -0.24;
  const armA = new THREE.Mesh(armGeo, drlMat);
  armA.position.set(side * 0.075, 0.02, -0.08);
  armA.rotation.y = side * 0.58;
  const armB = new THREE.Mesh(armGeo, drlMat);
  armB.position.set(side * -0.068, 0.024, -0.08);
  armB.rotation.y = side * -0.68;
  const lensGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const lens = new THREE.Mesh(lensGeo, drlMat);
  lens.position.set(side * 0.03, 0.008, 0.08);
  g.add(housing, stem, armA, armB, lens);
  g.position.set(x, y, z);
  g.rotation.x = 0.22;
  parent.add(g);
  disposables.push(housingGeo, stemGeo, armGeo, lensGeo);
}

export function createCarMesh(options: {
  bodyColor: number;
  accentColor: number;
  helmetColor: number;
  isSoftwareGl: boolean;
  isPlayer: boolean;
  twilight: boolean;
  model?: CarModelId;
  rimColorOverride?: number;
}): CarMeshRig {
  const { bodyColor, accentColor, helmetColor, isSoftwareGl, isPlayer, twilight, rimColorOverride } = options;
  const model: CarModelId = options.model ?? 'svj';

  ensureSharedAssets();
  const carbonPbr = cachedCarbonPbr!;
  const tirePbr = cachedTirePbr!;
  const carPanelPbr = cachedCarPanelPbr!;
  const honeycombPbr = cachedHoneycombPbr!;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const disposables: Array<{ dispose: () => void }> = [];

  // Dual-layer GTA V automotive CLEARCOAT paint:
  // - Base normalMap + aoMap carve razor-sharp door, hood, decklid & bumper shutlines
  // - Independent clearcoatNormalMap adds crystalline metallic flake beneath wet lacquer
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    metalness: model === 'gemini' ? 0.88 : model === 'pagani' ? 0.86 : 0.8,
    roughness: model === 'gemini' || model === 'bugatti' ? 0.11 : 0.16,
    normalMap: carPanelPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    aoMap: carPanelPbr.aoMap,
    aoMapIntensity: 0.72,
    clearcoat: 1.0,
    clearcoatRoughness: model === 'gemini' ? 0.018 : 0.028,
    clearcoatNormalMap: cachedFlakeNormal!,
    clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
    iridescence: model === 'gemini' ? 0.85 : model === 'pagani' ? 0.36 : 0.22,
    iridescenceIOR: model === 'gemini' ? 1.56 : 1.44,
    envMapIntensity: model === 'gemini' ? 1.85 : 1.65,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.48,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: carbonPbr.map,
    normalMap: carbonPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: carbonPbr.roughnessMap,
    aoMap: carbonPbr.aoMap,
    aoMapIntensity: 0.92,
    metalness: 0.38,
    roughness: 1.0,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });

  // Laminated optical canopy glass with dark ceramic frit border & racing sunstrip
  const glassMat = new THREE.MeshPhysicalMaterial({
    map: cachedCanopyGlassTex!,
    color: 0xffffff,
    metalness: 0.24,
    roughness: 0.035,
    ior: 1.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.85,
  });

  // Deep hexagonal honeycomb racing intake mesh with recessed radiator core AO
  const grilleMat = new THREE.MeshStandardMaterial({
    map: honeycombPbr.map,
    normalMap: honeycombPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: honeycombPbr.roughnessMap,
    aoMap: honeycombPbr.aoMap,
    aoMapIntensity: 0.95,
    metalness: 0.58,
    roughness: 1.0,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    map: tirePbr.map,
    normalMap: tirePbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: tirePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
  });

  const tireSidewallMat = new THREE.MeshStandardMaterial({
    map: cachedTireSidewallTex!,
    transparent: true,
    roughness: 0.72,
    metalness: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const archLinerMat = new THREE.MeshStandardMaterial({
    color: 0x090b10,
    roughness: 0.96,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const alcantaraMat = new THREE.MeshPhysicalMaterial({
    color: 0x151821,
    roughness: 0.92,
    metalness: 0.02,
    sheen: 0.65,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(0x2d3548),
  });

  const dashDisplayMat = new THREE.MeshStandardMaterial({
    map: cachedCockpitDashTex!,
    emissive: 0xffffff,
    emissiveMap: cachedCockpitDashTex!,
    emissiveIntensity: 1.25,
    roughness: 0.14,
    metalness: 0.1,
    toneMapped: false,
  });

  const licensePlateMat = new THREE.MeshStandardMaterial({
    map: cachedLicensePlateTex!,
    roughness: 0.34,
    metalness: 0.25,
  });

  const amberLedMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xffa500,
    emissiveIntensity: twilight ? 3.2 : 1.6,
    roughness: 0.12,
    toneMapped: false,
  });

  const rimMat = new THREE.MeshPhysicalMaterial({
    color:
      rimColorOverride ??
      (model === 'svj'
        ? 0xd2b87c
        : model === 'sf90'
          ? 0xa3b2c4
          : model === 'gle'
            ? 0xcbd5e1
            : model === 'gemini'
              ? 0x38bdf8
              : 0x4b5563),
    metalness: 0.96,
    roughness: 0.12,
    clearcoat: 0.78,
    normalMap: cachedBrushedNormal!,
    normalScale: new THREE.Vector2(0.28, 0.28),
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    map: cachedRotorTex!,
    metalness: 0.86,
    roughness: 0.28,
  });

  const rotorHatMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    metalness: 0.82,
    roughness: 0.32,
  });

  const caliperColor =
    model === 'svj'
      ? 0xeab308
      : model === 'lt765'
        ? 0xf97316
        : model === 'sf90' || model === 'gle'
          ? 0xef4444
          : 0x38bdf8;
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: caliperColor,
    metalness: 0.42,
    roughness: 0.2,
    clearcoat: 1.0,
  });

  // High-polish chrome-silver mirror glass (upgraded with live rear-view render target on player car)
  const mirrorGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    metalness: 0.98,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.1,
  });

  const springMat = new THREE.MeshPhysicalMaterial({
    color: model === 'svj' ? 0xeab308 : 0xef4444,
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 0.9,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.98,
    roughness: 0.1,
  });

  // Heat-blued motorsport titanium exhaust material
  const titaniumMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe4ef,
    metalness: 0.96,
    roughness: 0.14,
    iridescence: 0.48,
    iridescenceIOR: 1.5,
    normalMap: cachedBrushedNormal!,
    normalScale: new THREE.Vector2(0.24, 0.24),
    emissive: 0x1e2c44,
    emissiveIntensity: 0.14,
  });

  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: helmetColor,
    metalness: 0.34,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.55,
    roughness: 0.14,
    toneMapped: false,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f9ff,
    emissiveIntensity: twilight ? 4.4 : 2.1,
    roughness: 0.1,
    toneMapped: false,
  });

  const flameMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.38, 1.55, 3.0),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  disposables.push(
    paintMat,
    accentMat,
    carbonMat,
    glassMat,
    grilleMat,
    tireMat,
    tireSidewallMat,
    archLinerMat,
    alcantaraMat,
    dashDisplayMat,
    licensePlateMat,
    amberLedMat,
    rimMat,
    rotorMat,
    rotorHatMat,
    caliperMat,
    springMat,
    chromeMat,
    titaniumMat,
    helmetMat,
    brakeLightMat,
    headlightMat,
    flameMat,
    mirrorGlassMat,
  );

  const isGle = model === 'gle';
  const mirrorMeshes: THREE.Mesh[] = [];

  // Underbody flat carbon splitter & aero side-skirt blades (raised ground clearance for GLE)
  const floorGeo = new THREE.BoxGeometry(isGle ? 2.16 : 2.06, isGle ? 0.12 : 0.08, isGle ? 4.78 : 4.65);
  ensureUv1(floorGeo);
  const floorMesh = new THREE.Mesh(floorGeo, carbonMat);
  floorMesh.position.set(0, isGle ? 0.34 : 0.2, 0.0);
  floorMesh.castShadow = !isSoftwareGl;
  bodyGroup.add(floorMesh);

  const skirtGeo = new THREE.BoxGeometry(isGle ? 0.2 : 0.14, isGle ? 0.07 : 0.09, isGle ? 2.48 : 2.35);
  ensureUv1(skirtGeo);
  for (const s of [-1, 1]) {
    const sk = new THREE.Mesh(skirtGeo, isGle ? rimMat : carbonMat);
    sk.position.set(s * (isGle ? 1.1 : 1.04), isGle ? 0.33 : 0.22, 0.02);
    bodyGroup.add(sk);
  }
  disposables.push(floorGeo, skirtGeo);

  // Detailed cockpit interior visible through canopy & inside Cockpit Camera
  const steeringWheel = addCockpitInterior(
    bodyGroup,
    carbonMat,
    accentMat,
    mirrorGlassMat,
    alcantaraMat,
    dashDisplayMat,
    isGle,
    mirrorMeshes,
    disposables,
  );

  let activeWing: THREE.Object3D | null = null;
  let wheelBaseFront = 1.44;
  let wheelBaseRear = -1.36;
  let trackFront = 1.0;
  let trackRear = 1.04;

  // --- ARCHETYPE 1: Lamborghini Aventador SVJ ---
  if (model === 'svj') {
    wheelBaseFront = 1.46;
    wheelBaseRear = -1.38;
    trackFront = 1.02;
    trackRear = 1.05;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.42, halfW: 0.96, bottomY: 0.26, beltY: 0.64, topY: 0.78, crownW: 0.74 },
        { z: -1.92, halfW: 1.06, bottomY: 0.22, beltY: 0.74, topY: 0.91, crownW: 0.78 },
        { z: -1.25, halfW: 1.02, bottomY: 0.21, beltY: 0.77, topY: 0.95, crownW: 0.66, pinch: 0.06 },
        { z: -0.45, halfW: 0.96, bottomY: 0.21, beltY: 0.7, topY: 0.85, crownW: 0.62, pinch: 0.14 },
        { z: 0.45, halfW: 0.98, bottomY: 0.21, beltY: 0.67, topY: 0.77, crownW: 0.66, pinch: 0.08 },
        { z: 1.38, halfW: 1.01, bottomY: 0.22, beltY: 0.6, topY: 0.68, crownW: 0.65 },
        { z: 2.1, halfW: 0.92, bottomY: 0.23, beltY: 0.43, topY: 0.5, crownW: 0.56 },
        { z: 2.52, halfW: 0.62, bottomY: 0.24, beltY: 0.34, topY: 0.38, crownW: 0.4 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.095,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    // Sculpted wheel-arch lip moldings
    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 1.02, 0.39, wheelBaseFront, 0.43, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.05, 0.42, wheelBaseRear, 0.46, carbonMat, disposables);
    }

    const canopyGeo = buildCanopyGeometry(-0.92, 0.14, 1.22, 0.74, 0.74, 1.14);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    canopy.castShadow = !isSoftwareGl;
    bodyGroup.add(canopy);
    disposables.push(canopyGeo);

    // Suspended multi-tier carbon front splitter + side dive-plane canards + central aero splitter fins
    const splitGeo = new THREE.BoxGeometry(2.18, 0.055, 0.66);
    ensureUv1(splitGeo);
    const splitter = new THREE.Mesh(splitGeo, carbonMat);
    splitter.position.set(0, 0.18, 2.34);
    const grilleGeo = new THREE.BoxGeometry(1.58, 0.22, 0.14);
    const frontGrille = new THREE.Mesh(grilleGeo, grilleMat);
    frontGrille.position.set(0, 0.31, 2.36);
    const canardGeo = new THREE.BoxGeometry(0.05, 0.19, 0.4);
    for (const s of [-1, 1]) {
      const cn = new THREE.Mesh(canardGeo, carbonMat);
      cn.position.set(s * 1.02, 0.3, 2.18);
      cn.rotation.y = s * -0.22;
      bodyGroup.add(cn);
    }
    bodyGroup.add(splitter, frontGrille);
    disposables.push(splitGeo, grilleGeo, canardGeo);

    // Twin front hood nostril air extractors
    const ventGeo = new THREE.BoxGeometry(0.32, 0.04, 0.56);
    for (const s of [-0.36, 0.36]) {
      const vent = new THREE.Mesh(ventGeo, grilleMat);
      vent.position.set(s, 0.63, 1.5);
      vent.rotation.x = 0.24;
      bodyGroup.add(vent);
    }
    disposables.push(ventGeo);

    // Iconic Y-shaped Lamborghini LED DRL headlights
    addYHeadlight(bodyGroup, -0.68, 0.51, 1.92, -1, headlightMat, grilleMat, disposables);
    addYHeadlight(bodyGroup, 0.68, 0.51, 1.92, 1, headlightMat, grilleMat, disposables);

    // Enlarged angular SVJ side cooling intake pods with vertical aero strakes
    const scoopGeo = new THREE.BoxGeometry(0.24, 0.36, 0.94);
    const strakeGeo = new THREE.BoxGeometry(0.03, 0.3, 0.36);
    ensureUv1(scoopGeo);
    for (const s of [-1, 1]) {
      const sc = new THREE.Mesh(scoopGeo, carbonMat);
      sc.position.set(s * 0.98, 0.54, -0.6);
      sc.rotation.y = s * -0.14;
      const st = new THREE.Mesh(strakeGeo, paintMat);
      st.position.set(s * 1.07, 0.54, -0.24);
      st.rotation.y = s * -0.22;
      bodyGroup.add(sc, st);
    }
    disposables.push(scoopGeo, strakeGeo);

    // Aerospace louvered V12 engine bay cover + central spine fin
    const bayGeo = new THREE.BoxGeometry(0.86, 0.1, 1.2);
    const bay = new THREE.Mesh(bayGeo, grilleMat);
    bay.position.set(0, 0.92, -1.28);
    bay.rotation.x = -0.08;
    const louverGeo = new THREE.BoxGeometry(0.82, 0.035, 0.12);
    for (let i = 0; i < 6; i++) {
      const lv = new THREE.Mesh(louverGeo, carbonMat);
      lv.position.set(0, 0.98 - i * 0.016, -0.86 - i * 0.18);
      lv.rotation.x = -0.24;
      bodyGroup.add(lv);
    }
    const spineGeo = new THREE.BoxGeometry(0.06, 0.22, 0.95);
    const spineFin = new THREE.Mesh(spineGeo, paintMat);
    spineFin.position.set(0, 1.04, -1.45);
    bodyGroup.add(bay, spineFin);
    disposables.push(bayGeo, louverGeo, spineGeo);

    // ALA 2.0 Omega-shaped (Ω) Carbon Rear Wing with central pylons & sculpted endplates
    const wingGeo = buildAirfoilWing(2.14, 0.46, 0.058, 0.075);
    const rearWing = new THREE.Mesh(wingGeo, carbonMat);
    rearWing.position.set(0, 1.15, -2.18);
    rearWing.castShadow = !isSoftwareGl;

    const pylonGeo = new THREE.BoxGeometry(0.065, 0.46, 0.38);
    const epGeo = new THREE.BoxGeometry(0.048, 0.42, 0.56);
    for (const s of [-0.36, 0.36]) {
      const p = new THREE.Mesh(pylonGeo, carbonMat);
      p.position.set(s, 0.91, -2.08);
      bodyGroup.add(p);
    }
    for (const s of [-1.08, 1.08]) {
      const ep = new THREE.Mesh(epGeo, paintMat);
      ep.position.set(s, 1.12, -2.2);
      bodyGroup.add(ep);
    }
    bodyGroup.add(rearWing);
    disposables.push(wingGeo, pylonGeo, epGeo);

    // High-mounted SVJ twin center titanium exhausts + 7-fin carbon diffuser
    const exGeo = buildHollowExhaustGeometry(0.11, 0.34, 22);
    for (const s of [-0.17, 0.17]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(s, 0.64, -2.4);
      bodyGroup.add(ex);
    }
    const diffGeo = new THREE.BoxGeometry(1.78, 0.26, 0.52);
    ensureUv1(diffGeo);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.28, -2.28);
    const finGeo = new THREE.BoxGeometry(0.036, 0.24, 0.48);
    for (let i = -3; i <= 3; i++) {
      const fin = new THREE.Mesh(finGeo, carbonMat);
      fin.position.set(i * 0.24, 0.27, -2.38);
      bodyGroup.add(fin);
    }
    bodyGroup.add(diff);
    disposables.push(exGeo, diffGeo, finGeo);

    // Signature Y-motif LED rear taillight strip
    const tailBarGeo = new THREE.BoxGeometry(0.62, 0.05, 0.06);
    const tailDiagGeo = new THREE.BoxGeometry(0.18, 0.04, 0.06);
    for (const s of [-1, 1]) {
      const tl = new THREE.Mesh(tailBarGeo, brakeLightMat);
      tl.position.set(s * 0.6, 0.7, -2.4);
      const td = new THREE.Mesh(tailDiagGeo, brakeLightMat);
      td.position.set(s * 0.36, 0.72, -2.4);
      td.rotation.z = s * 0.55;
      bodyGroup.add(tl, td);
    }
    disposables.push(tailBarGeo, tailDiagGeo);
  }
  // --- ARCHETYPE 2: McLaren 765LT (Longtail) ---
  else if (model === 'lt765') {
    wheelBaseFront = 1.4;
    wheelBaseRear = -1.34;
    trackFront = 0.99;
    trackRear = 1.03;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.46, halfW: 0.92, bottomY: 0.27, beltY: 0.64, topY: 0.78, crownW: 0.64 },
        { z: -1.8, halfW: 1.04, bottomY: 0.22, beltY: 0.73, topY: 0.89, crownW: 0.72 },
        { z: -0.95, halfW: 0.99, bottomY: 0.21, beltY: 0.74, topY: 0.9, crownW: 0.58, pinch: 0.08 },
        { z: 0.0, halfW: 0.94, bottomY: 0.21, beltY: 0.67, topY: 0.8, crownW: 0.58, pinch: 0.16 },
        { z: 1.02, halfW: 0.98, bottomY: 0.21, beltY: 0.64, topY: 0.74, crownW: 0.62, pinch: 0.06 },
        { z: 1.78, halfW: 0.95, bottomY: 0.22, beltY: 0.54, topY: 0.63, crownW: 0.56 },
        { z: 2.38, halfW: 0.72, bottomY: 0.23, beltY: 0.39, topY: 0.45, crownW: 0.44 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.088,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 0.99, 0.39, wheelBaseFront, 0.42, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.03, 0.42, wheelBaseRear, 0.45, carbonMat, disposables);
    }

    const canopyGeo = buildCanopyGeometry(-1.08, 0.08, 1.16, 0.72, 0.72, 1.17);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);
    disposables.push(canopyGeo);

    // Recessed eye-socket front intakes + razor blade LED headlights + extended splitter
    const socketGeo = new THREE.BoxGeometry(0.48, 0.16, 0.2);
    const hlGeo = new THREE.BoxGeometry(0.4, 0.036, 0.05);
    for (const s of [-0.6, 0.6]) {
      const sock = new THREE.Mesh(socketGeo, grilleMat);
      sock.position.set(s, 0.47, 1.96);
      sock.rotation.x = 0.28;
      bodyGroup.add(sock);
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s, 0.49, 2.06);
      hl.rotation.y = s > 0 ? 0.25 : -0.25;
      bodyGroup.add(hl);
    }
    const splitGeo = new THREE.BoxGeometry(2.04, 0.05, 0.62);
    const splitter = new THREE.Mesh(splitGeo, carbonMat);
    splitter.position.set(0, 0.18, 2.24);
    bodyGroup.add(splitter);
    disposables.push(socketGeo, hlGeo, splitGeo);

    // Active Longtail rear wing (pivots forward as airbrake under braking & DRS on boost!)
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 1.01, -2.18);
    const wingGeo = buildAirfoilWing(2.02, 0.54, 0.052, 0.065);
    const wingMesh = new THREE.Mesh(wingGeo, carbonMat);
    wingMesh.castShadow = !isSoftwareGl;
    const epGeo = new THREE.BoxGeometry(0.045, 0.24, 0.58);
    for (const s of [-1.02, 1.02]) {
      const ep = new THREE.Mesh(epGeo, carbonMat);
      ep.position.set(s, -0.02, -0.02);
      wingPivot.add(ep);
    }
    wingPivot.add(wingMesh);
    bodyGroup.add(wingPivot);
    activeWing = wingPivot;
    disposables.push(wingGeo, epGeo);

    // Exposed twin hydraulic actuators + quad center titanium exhaust pipes
    const actGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.38, 10);
    for (const s of [-0.42, 0.42]) {
      const act = new THREE.Mesh(actGeo, titaniumMat);
      act.position.set(s, 0.85, -2.06);
      act.rotation.x = 0.22;
      bodyGroup.add(act);
    }
    const qExGeo = buildHollowExhaustGeometry(0.068, 0.34, 18);
    for (const ox of [-0.27, -0.09, 0.09, 0.27]) {
      const ex = new THREE.Mesh(qExGeo, titaniumMat);
      ex.position.set(ox, 0.68, -2.42);
      bodyGroup.add(ex);
    }
    disposables.push(actGeo, qExGeo);

    const ribGeo = new THREE.BoxGeometry(0.7, 0.032, 0.05);
    for (const s of [-0.58, 0.58]) {
      const tl = new THREE.Mesh(ribGeo, brakeLightMat);
      tl.position.set(s, 0.72, -2.45);
      bodyGroup.add(tl);
    }
    disposables.push(ribGeo);

    const diffGeo = new THREE.BoxGeometry(1.72, 0.23, 0.66);
    const finGeo = new THREE.BoxGeometry(0.035, 0.21, 0.58);
    ensureUv1(diffGeo);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.28, -2.4);
    for (let i = -2.5; i <= 2.5; i++) {
      const fn = new THREE.Mesh(finGeo, carbonMat);
      fn.position.set(i * 0.28, 0.26, -2.44);
      bodyGroup.add(fn);
    }
    bodyGroup.add(diff);
    disposables.push(diffGeo, finGeo);
  }
  // --- ARCHETYPE 3: Ferrari SF90 Stradale ---
  else if (model === 'sf90') {
    wheelBaseFront = 1.4;
    wheelBaseRear = -1.35;
    trackFront = 1.0;
    trackRear = 1.03;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.28, halfW: 0.98, bottomY: 0.26, beltY: 0.66, topY: 0.82, crownW: 0.78 },
        { z: -1.7, halfW: 1.05, bottomY: 0.22, beltY: 0.75, topY: 0.92, crownW: 0.72 },
        { z: -0.95, halfW: 1.0, bottomY: 0.21, beltY: 0.73, topY: 0.9, crownW: 0.62, pinch: 0.08 },
        { z: 0.08, halfW: 0.95, bottomY: 0.21, beltY: 0.68, topY: 0.82, crownW: 0.64, pinch: 0.13 },
        { z: 1.15, halfW: 1.02, bottomY: 0.21, beltY: 0.65, topY: 0.76, crownW: 0.66 },
        { z: 1.9, halfW: 0.94, bottomY: 0.22, beltY: 0.5, topY: 0.58, crownW: 0.6 },
        { z: 2.38, halfW: 0.68, bottomY: 0.23, beltY: 0.36, topY: 0.42, crownW: 0.46 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.086,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 1.0, 0.39, wheelBaseFront, 0.42, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.03, 0.42, wheelBaseRear, 0.45, carbonMat, disposables);
    }

    const canopyGeo = buildCanopyGeometry(-0.78, 0.24, 1.26, 0.74, 0.74, 1.18);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);
    // Signature SF90 twin body-colored flying buttresses + rear engine cooling grille
    const buttGeo = new THREE.BoxGeometry(0.18, 0.26, 1.18);
    const engGrilleGeo = new THREE.BoxGeometry(0.95, 0.08, 0.65);
    const engGrille = new THREE.Mesh(engGrilleGeo, grilleMat);
    engGrille.position.set(0, 0.87, -1.55);
    for (const s of [-0.56, 0.56]) {
      const b = new THREE.Mesh(buttGeo, paintMat);
      b.position.set(s, 0.89, -1.08);
      b.rotation.x = -0.18;
      bodyGroup.add(b);
    }
    bodyGroup.add(engGrille);
    disposables.push(canopyGeo, buttGeo, engGrilleGeo);

    // Slender C-shape Matrix LED headlights blending into front brake ducts
    const hlGeo = new THREE.BoxGeometry(0.46, 0.044, 0.08);
    const ductGeo = new THREE.BoxGeometry(0.18, 0.22, 0.14);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s * 0.62, 0.54, 2.02);
      hl.rotation.y = s * 0.22;
      const duct = new THREE.Mesh(ductGeo, grilleMat);
      duct.position.set(s * 0.78, 0.42, 2.06);
      bodyGroup.add(hl, duct);
    }
    disposables.push(hlGeo, ductGeo);

    // Assetto Fiorano active Shut-off Gurney lip spoiler
    const lipGeo = buildAirfoilWing(1.82, 0.34, 0.042, 0.048);
    const lip = new THREE.Mesh(lipGeo, carbonMat);
    lip.position.set(0, 0.87, -2.22);
    bodyGroup.add(lip);
    disposables.push(lipGeo);

    // Signature squared-off horizontal quad LED luminous ring taillights
    const sqGeo = new THREE.BoxGeometry(0.28, 0.115, 0.06);
    for (const ox of [-0.74, -0.4, 0.4, 0.74]) {
      const tl = new THREE.Mesh(sqGeo, brakeLightMat);
      tl.position.set(ox, 0.68, -2.28);
      bodyGroup.add(tl);
    }
    disposables.push(sqGeo);

    const exGeo = buildHollowExhaustGeometry(0.098, 0.32, 20);
    for (const ox of [-0.14, 0.14]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, 0.56, -2.27);
      bodyGroup.add(ex);
    }
    const diffGeo = new THREE.BoxGeometry(1.76, 0.25, 0.48);
    ensureUv1(diffGeo);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.27, -2.22);
    bodyGroup.add(diff);
    disposables.push(exGeo, diffGeo);
  }
  // --- ARCHETYPE 4: Mercedes-AMG GLE 63 S (Performance Luxury SUV / Coupe) ---
  else if (model === 'gle') {
    wheelBaseFront = 1.48;
    wheelBaseRear = -1.44;
    trackFront = 1.05;
    trackRear = 1.08;

    // Muscular wide SUV lower body with bold shoulders & flared arches
    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.42, halfW: 1.04, bottomY: 0.38, beltY: 1.12, topY: 1.24, crownW: 0.88 },
        { z: -1.9, halfW: 1.11, bottomY: 0.34, beltY: 1.2, topY: 1.34, crownW: 0.9 },
        { z: -1.15, halfW: 1.1, bottomY: 0.33, beltY: 1.22, topY: 1.36, crownW: 0.9 },
        { z: 0.0, halfW: 1.07, bottomY: 0.33, beltY: 1.18, topY: 1.29, crownW: 0.88, pinch: 0.045 },
        { z: 1.0, halfW: 1.1, bottomY: 0.33, beltY: 1.15, topY: 1.23, crownW: 0.88 },
        { z: 1.85, halfW: 1.07, bottomY: 0.35, beltY: 1.02, topY: 1.12, crownW: 0.82 },
        { z: 2.38, halfW: 0.94, bottomY: 0.36, beltY: 0.86, topY: 0.96, crownW: 0.72 },
        { z: 2.52, halfW: 0.78, bottomY: 0.38, beltY: 0.72, topY: 0.8, crownW: 0.58 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.085,
      44,
      32,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    // Tall SUV cabin greenhouse tapering cleanly at fastback D-pillar
    const cabinGeo = buildSculptedBodyGeometry(
      [
        { z: -2.06, halfW: 0.84, bottomY: 1.18, beltY: 1.36, topY: 1.54, crownW: 0.68 },
        { z: -1.42, halfW: 0.91, bottomY: 1.18, beltY: 1.5, topY: 1.69, crownW: 0.72 },
        { z: -0.45, halfW: 0.91, bottomY: 1.16, beltY: 1.52, topY: 1.72, crownW: 0.72 },
        { z: 0.45, halfW: 0.89, bottomY: 1.14, beltY: 1.48, topY: 1.67, crownW: 0.7 },
        { z: 1.02, halfW: 0.83, bottomY: 1.1, beltY: 1.24, topY: 1.33, crownW: 0.64 },
      ],
      99,
      -99,
      0,
      26,
      22,
    );
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.castShadow = !isSoftwareGl;
    bodyGroup.add(cabin);
    disposables.push(cabinGeo);

    // Body-colored roof arch + panoramic tinted sunroof panel + roof rails + shark-fin antenna
    const roofGeo = new THREE.BoxGeometry(1.42, 0.06, 2.02);
    const roof = new THREE.Mesh(roofGeo, paintMat);
    roof.position.set(0, 1.71, -0.48);
    const panoGeo = new THREE.BoxGeometry(1.16, 0.068, 1.48);
    const pano = new THREE.Mesh(panoGeo, glassMat);
    pano.position.set(0, 1.716, -0.44);
    const railGeo = new THREE.BoxGeometry(0.06, 0.065, 2.06);
    for (const s of [-0.66, 0.66]) {
      const rail = new THREE.Mesh(railGeo, rimMat);
      rail.position.set(s, 1.755, -0.5);
      bodyGroup.add(rail);
    }
    const finGeo = new THREE.ConeGeometry(0.055, 0.16, 6);
    const fin = new THREE.Mesh(finGeo, paintMat);
    fin.position.set(0, 1.81, -1.36);
    fin.rotation.x = -0.3;
    bodyGroup.add(roof, pano, fin);
    disposables.push(roofGeo, panoGeo, railGeo, finGeo);

    // Subtle body-colored B/C/D pillars around the side windows
    const bpGeo = new THREE.BoxGeometry(0.04, 0.42, 0.12);
    for (const s of [-1, 1]) {
      const bPil = new THREE.Mesh(bpGeo, grilleMat);
      bPil.position.set(s * 0.89, 1.43, -0.2);
      const cPil = new THREE.Mesh(bpGeo, paintMat);
      cPil.position.set(s * 0.85, 1.42, -1.34);
      cPil.rotation.x = 0.28;
      bodyGroup.add(bPil, cPil);
    }
    disposables.push(bpGeo);

    // Sculpted wide GLE wheel-arch fender moldings (matte carbon/obsidian cladding)
    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 1.08, 0.45, wheelBaseFront, 0.51, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.11, 0.46, wheelBaseRear, 0.52, carbonMat, disposables);
    }

    // Twin sculpted AMG hood power domes
    const domeGeo = new THREE.BoxGeometry(0.18, 0.055, 1.24);
    for (const s of [-0.36, 0.36]) {
      const dome = new THREE.Mesh(domeGeo, paintMat);
      dome.position.set(s, 1.16, 1.56);
      dome.rotation.x = 0.11;
      bodyGroup.add(dome);
    }
    disposables.push(domeGeo);

    // Iconic Panamericana vertical-slat chrome grille + Mercedes Star ring emblem
    const grilleBoxGeo = new THREE.BoxGeometry(1.16, 0.36, 0.1);
    const grilleBox = new THREE.Mesh(grilleBoxGeo, grilleMat);
    grilleBox.position.set(0, 0.78, 2.46);
    const slatGeo = new THREE.BoxGeometry(0.022, 0.34, 0.055);
    for (let i = -6; i <= 6; i++) {
      if (Math.abs(i) <= 1) continue;
      const slat = new THREE.Mesh(slatGeo, rimMat);
      slat.position.set(i * 0.082, 0.78, 2.5);
      bodyGroup.add(slat);
    }
    const ringGeo = new THREE.TorusGeometry(0.125, 0.018, 8, 24);
    const starRing = new THREE.Mesh(ringGeo, rimMat);
    starRing.position.set(0, 0.79, 2.52);
    const spokeStarGeo = new THREE.BoxGeometry(0.02, 0.12, 0.02);
    for (let k = 0; k < 3; k++) {
      const st = new THREE.Mesh(spokeStarGeo, rimMat);
      st.position.set(0, 0.79, 2.52);
      st.rotation.z = (k / 3) * Math.PI * 2;
      st.translateY(0.055);
      bodyGroup.add(st);
    }
    bodyGroup.add(grilleBox, starRing);
    disposables.push(grilleBoxGeo, slatGeo, ringGeo, spokeStarGeo);

    // Bold Mercedes-AMG lower bumper intake + chrome splitter lip
    const lowGrilleGeo = new THREE.BoxGeometry(1.78, 0.22, 0.14);
    const lowGrille = new THREE.Mesh(lowGrilleGeo, grilleMat);
    lowGrille.position.set(0, 0.48, 2.44);
    const lipGeo = new THREE.BoxGeometry(1.86, 0.05, 0.18);
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.set(0, 0.36, 2.46);
    bodyGroup.add(lowGrille, lip);
    disposables.push(lowGrilleGeo, lipGeo);

    // Signature dual-blade Mercedes Multibeam LED DRL headlights
    const hlBackGeo = new THREE.BoxGeometry(0.42, 0.13, 0.14);
    const drlBarGeo = new THREE.BoxGeometry(0.38, 0.032, 0.05);
    for (const s of [-1, 1]) {
      const hlb = new THREE.Mesh(hlBackGeo, grilleMat);
      hlb.position.set(s * 0.76, 0.88, 2.28);
      hlb.rotation.y = s * 0.28;
      const drlA = new THREE.Mesh(drlBarGeo, headlightMat);
      drlA.position.set(s * 0.76, 0.915, 2.34);
      drlA.rotation.y = s * 0.28;
      const drlB = new THREE.Mesh(drlBarGeo, headlightMat);
      drlB.position.set(s * 0.76, 0.845, 2.34);
      drlB.rotation.y = s * 0.28;
      bodyGroup.add(hlb, drlA, drlB);
    }
    disposables.push(hlBackGeo, drlBarGeo);

    // Tailgate upper spoiler lip + horizontal LED taillights + chrome trunk trim strip
    const roofSpoilGeo = new THREE.BoxGeometry(1.62, 0.075, 0.28);
    const roofSpoil = new THREE.Mesh(roofSpoilGeo, paintMat);
    roofSpoil.position.set(0, 1.56, -2.06);
    roofSpoil.rotation.x = 0.1;
    const tlGeo = new THREE.BoxGeometry(0.66, 0.085, 0.08);
    const trimGeo = new THREE.BoxGeometry(1.06, 0.032, 0.05);
    const trim = new THREE.Mesh(trimGeo, rimMat);
    trim.position.set(0, 1.07, -2.41);
    for (const s of [-1, 1]) {
      const tl = new THREE.Mesh(tlGeo, brakeLightMat);
      tl.position.set(s * 0.68, 1.06, -2.41);
      bodyGroup.add(tl);
    }
    // Aggressive AMG rear diffuser + signature quad squared-round titanium exhaust tips
    const diffGeo = new THREE.BoxGeometry(1.88, 0.28, 0.24);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.44, -2.38);
    const exGeo = buildHollowExhaustGeometry(0.075, 0.26, 18);
    for (const ox of [-0.74, -0.56, 0.56, 0.74]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, 0.44, -2.46);
      bodyGroup.add(ex);
    }
    bodyGroup.add(roofSpoil, trim, diff);
    disposables.push(roofSpoilGeo, tlGeo, trimGeo, diffGeo, exGeo);
  }
  // --- ARCHETYPE 5: Gemini X1 (Aurora Starlight Concept Hypercar) ---
  else if (model === 'gemini') {
    wheelBaseFront = 1.48;
    wheelBaseRear = -1.42;
    trackFront = 1.03;
    trackRear = 1.06;

    const auroraMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: twilight ? 3.8 : 2.2,
      roughness: 0.1,
      toneMapped: false,
    });
    const violetGlowMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x8b5cf6,
      emissiveIntensity: twilight ? 3.4 : 1.9,
      roughness: 0.12,
      toneMapped: false,
    });
    disposables.push(auroraMat, violetGlowMat);

    // Razor-sleek futuristic concept body with deep aero Venturi waist
    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.48, halfW: 0.98, bottomY: 0.24, beltY: 0.62, topY: 0.78, crownW: 0.66 },
        { z: -1.85, halfW: 1.08, bottomY: 0.2, beltY: 0.74, topY: 0.9, crownW: 0.72 },
        { z: -1.05, halfW: 1.0, bottomY: 0.2, beltY: 0.72, topY: 0.88, crownW: 0.56, pinch: 0.12 },
        { z: -0.1, halfW: 0.94, bottomY: 0.2, beltY: 0.65, topY: 0.78, crownW: 0.58, pinch: 0.2 },
        { z: 0.85, halfW: 1.01, bottomY: 0.2, beltY: 0.63, topY: 0.73, crownW: 0.62, pinch: 0.08 },
        { z: 1.75, halfW: 0.98, bottomY: 0.21, beltY: 0.5, topY: 0.58, crownW: 0.56 },
        { z: 2.38, halfW: 0.78, bottomY: 0.21, beltY: 0.35, topY: 0.4, crownW: 0.44 },
        { z: 2.58, halfW: 0.42, bottomY: 0.22, beltY: 0.29, topY: 0.32, crownW: 0.26 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.095,
      48,
      34,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    // Sculpted glowing side-skirt aurora light blades & wide arches
    const skirtLedGeo = new THREE.BoxGeometry(0.032, 0.035, 2.2);
    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 1.03, 0.39, wheelBaseFront, 0.43, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.06, 0.42, wheelBaseRear, 0.46, carbonMat, disposables);
      const led = new THREE.Mesh(skirtLedGeo, auroraMat);
      led.position.set(s * 1.02, 0.26, 0.04);
      bodyGroup.add(led);
    }
    disposables.push(skirtLedGeo);

    // Sweeping teardrop jet-fighter glass canopy
    const canopyGeo = buildCanopyGeometry(-1.18, 0.08, 1.38, 0.7, 0.72, 1.13);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    canopy.castShadow = !isSoftwareGl;
    bodyGroup.add(canopy);
    disposables.push(canopyGeo);

    // Full-width horizon LED headlight blade + iconic 4-point star emblem on nose
    const bladeGeo = new THREE.BoxGeometry(1.72, 0.042, 0.08);
    const frontBlade = new THREE.Mesh(bladeGeo, auroraMat);
    frontBlade.position.set(0, 0.44, 2.34);
    const starBarGeo = new THREE.OctahedronGeometry(0.09, 0);
    const noseStar = new THREE.Mesh(starBarGeo, auroraMat);
    noseStar.scale.set(1.2, 0.32, 1.5);
    noseStar.position.set(0, 0.49, 2.18);
    bodyGroup.add(frontBlade, noseStar);
    disposables.push(bladeGeo, starBarGeo);

    // Front active splitter with swept carbon fangs
    const splitGeo = new THREE.BoxGeometry(2.14, 0.05, 0.62);
    ensureUv1(splitGeo);
    const splitter = new THREE.Mesh(splitGeo, carbonMat);
    splitter.position.set(0, 0.18, 2.34);
    bodyGroup.add(splitter);
    disposables.push(splitGeo);

    // Twin swept flying buttresses carrying floating aurora halo wing
    const buttGeo = new THREE.BoxGeometry(0.11, 0.36, 1.48);
    const rearEdgeGeo = new THREE.BoxGeometry(2.04, 0.032, 0.06);
    for (const s of [-0.62, 0.62]) {
      const b = new THREE.Mesh(buttGeo, paintMat);
      b.position.set(s, 0.94, -1.32);
      b.rotation.x = -0.14;
      bodyGroup.add(b);
    }
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 1.14, -2.18);
    const wingGeo = buildAirfoilWing(2.12, 0.48, 0.055, 0.075);
    const wingMesh = new THREE.Mesh(wingGeo, carbonMat);
    wingMesh.castShadow = !isSoftwareGl;
    const wingGlow = new THREE.Mesh(rearEdgeGeo, violetGlowMat);
    wingGlow.position.set(0, 0.035, -0.22);
    wingPivot.add(wingMesh, wingGlow);
    bodyGroup.add(wingPivot);
    activeWing = wingPivot;
    disposables.push(buttGeo, rearEdgeGeo, wingGeo);

    // Full-width glowing rear starlight taillight strip + violet aero center star
    const tailBladeGeo = new THREE.BoxGeometry(1.9, 0.048, 0.06);
    const tailBlade = new THREE.Mesh(tailBladeGeo, auroraMat);
    tailBlade.position.set(0, 0.68, -2.46);
    const rearStar = new THREE.Mesh(starBarGeo, violetGlowMat);
    rearStar.scale.set(1.3, 1.3, 0.35);
    rearStar.position.set(0, 0.68, -2.49);
    bodyGroup.add(tailBlade, rearStar);
    disposables.push(tailBladeGeo);

    // Deep sculpted concept diffuser + quad plasma-rimmed exhausts
    const diffGeo = new THREE.BoxGeometry(1.88, 0.28, 0.56);
    ensureUv1(diffGeo);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.28, -2.32);
    const exGeo = buildHollowExhaustGeometry(0.088, 0.32, 20);
    for (const ox of [-0.46, -0.2, 0.2, 0.46]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, 0.44, -2.44);
      bodyGroup.add(ex);
    }
    bodyGroup.add(diff);
    disposables.push(diffGeo, exGeo);
  }
  // --- ARCHETYPE 6: Bugatti Chiron Super Sport 300+ (W16 Speedtail) ---
  else if (model === 'bugatti') {
    wheelBaseFront = 1.42;
    wheelBaseRear = -1.36;
    trackFront = 1.01;
    trackRear = 1.06;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.58, halfW: 0.96, bottomY: 0.24, beltY: 0.66, topY: 0.8, crownW: 0.74 },
        { z: -1.86, halfW: 1.06, bottomY: 0.22, beltY: 0.76, topY: 0.92, crownW: 0.76 },
        { z: -0.95, halfW: 1.04, bottomY: 0.21, beltY: 0.78, topY: 0.96, crownW: 0.68, pinch: 0.06 },
        { z: 0.18, halfW: 0.98, bottomY: 0.2, beltY: 0.72, topY: 0.86, crownW: 0.66, pinch: 0.11 },
        { z: 1.34, halfW: 1.0, bottomY: 0.21, beltY: 0.69, topY: 0.79, crownW: 0.66 },
        { z: 2.02, halfW: 0.9, bottomY: 0.21, beltY: 0.56, topY: 0.62, crownW: 0.56 },
        { z: 2.34, halfW: 0.68, bottomY: 0.22, beltY: 0.42, topY: 0.47, crownW: 0.48 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.095,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    // Signature Bugatti horseshoe radiator grille framed in accent rim
    const horseRingGeo = new THREE.TorusGeometry(0.28, 0.045, 10, 24, Math.PI * 1.15);
    horseRingGeo.rotateZ(-Math.PI * 0.075);
    const horseRing = new THREE.Mesh(horseRingGeo, accentMat);
    horseRing.position.set(0, 0.34, 2.31);
    const horseFillGeo = new THREE.CircleGeometry(0.24, 18);
    const horseFill = new THREE.Mesh(horseFillGeo, grilleMat);
    horseFill.position.set(0, 0.34, 2.29);
    bodyGroup.add(horseRing, horseFill);

    // Twin side-sweep C-line signature arcs wrapping the cockpit
    const cArcGeo = new THREE.TorusGeometry(0.56, 0.032, 8, 28, Math.PI * 1.06);
    cArcGeo.rotateY(Math.PI / 2);
    cArcGeo.rotateX(Math.PI * 0.52);
    for (const s of [-1, 1]) {
      const arc = new THREE.Mesh(cArcGeo, accentMat);
      arc.position.set(s * 0.97, 0.72, 0.02);
      bodyGroup.add(arc);
      addWheelArchLip(bodyGroup, s * 1.01, 0.39, wheelBaseFront, 0.42, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.06, 0.42, wheelBaseRear, 0.45, carbonMat, disposables);
    }

    // Center orange/accent speedtail racing stripes running hood over roof
    const stripeGeo = new THREE.BoxGeometry(0.14, 0.02, 4.4);
    for (const ox of [-0.14, 0.14]) {
      const st = new THREE.Mesh(stripeGeo, accentMat);
      st.position.set(ox, 0.92, -0.35);
      bodyGroup.add(st);
    }

    const canopyGeo = buildCanopyGeometry(-1.25, 0.05, 1.18, 0.76, 0.78, 1.24);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);

    // Quad-pixel Bugatti LED headlight blades
    const ledGeo = new THREE.BoxGeometry(0.08, 0.038, 0.08);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const led = new THREE.Mesh(ledGeo, headlightMat);
        led.position.set(s * (0.46 + k * 0.095), 0.52, 2.15 - k * 0.045);
        bodyGroup.add(led);
      }
    }

    // Full-width floating laser brake blade & active speedtail airbrake
    const tlGeo = new THREE.BoxGeometry(1.78, 0.042, 0.06);
    const tl = new THREE.Mesh(tlGeo, brakeLightMat);
    tl.position.set(0, 0.64, -2.56);
    bodyGroup.add(tl);

    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 0.94, -2.28);
    const wingGeo = buildAirfoilWing(1.68, 0.42, 0.045, 0.045);
    wingPivot.add(new THREE.Mesh(wingGeo, carbonMat));
    bodyGroup.add(wingPivot);
    activeWing = wingPivot;

    // Stacked twin-side titanium quad speedtail exhausts
    const exGeo = buildHollowExhaustGeometry(0.078, 0.34, 18);
    for (const ox of [-0.52, 0.52]) {
      for (const oy of [0.38, 0.52]) {
        const ex = new THREE.Mesh(exGeo, titaniumMat);
        ex.position.set(ox, oy, -2.56);
        bodyGroup.add(ex);
      }
    }
    const diffGeo = new THREE.BoxGeometry(1.82, 0.22, 0.58);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.28, -2.42);
    bodyGroup.add(diff);

    disposables.push(horseRingGeo, horseFillGeo, cArcGeo, stripeGeo, canopyGeo, ledGeo, tlGeo, wingGeo, exGeo, diffGeo);
  }
  // --- ARCHETYPE 7: Nissan GT-R Nismo (R35 Track Spec) ---
  else if (model === 'gtr') {
    wheelBaseFront = 1.38;
    wheelBaseRear = -1.32;
    trackFront = 0.98;
    trackRear = 1.02;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.3, halfW: 0.96, bottomY: 0.24, beltY: 0.72, topY: 0.88, crownW: 0.76 },
        { z: -1.52, halfW: 1.02, bottomY: 0.22, beltY: 0.8, topY: 0.96, crownW: 0.78 },
        { z: -0.55, halfW: 0.96, bottomY: 0.21, beltY: 0.78, topY: 0.94, crownW: 0.72, pinch: 0.05 },
        { z: 0.45, halfW: 0.95, bottomY: 0.21, beltY: 0.76, topY: 0.9, crownW: 0.72, pinch: 0.06 },
        { z: 1.4, halfW: 0.98, bottomY: 0.21, beltY: 0.72, topY: 0.84, crownW: 0.72 },
        { z: 2.02, halfW: 0.92, bottomY: 0.22, beltY: 0.62, topY: 0.68, crownW: 0.66 },
        { z: 2.28, halfW: 0.76, bottomY: 0.22, beltY: 0.48, topY: 0.54, crownW: 0.58 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.08,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    // Muscular coupe greenhouse cabin
    const canopyGeo = buildCanopyGeometry(-1.22, 0.02, 1.05, 0.76, 0.78, 1.32);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);

    // Bold Nismo red aero pinstripe around front splitter & rocker skirts
    const splitterGeo = new THREE.BoxGeometry(1.94, 0.05, 0.42);
    const splitter = new THREE.Mesh(splitterGeo, carbonMat);
    splitter.position.set(0, 0.2, 2.18);
    const lipTrimGeo = new THREE.BoxGeometry(1.98, 0.032, 0.06);
    const lipTrim = new THREE.Mesh(lipTrimGeo, accentMat);
    lipTrim.position.set(0, 0.21, 2.38);
    const skirtGeo = new THREE.BoxGeometry(0.06, 0.04, 2.1);
    for (const s of [-0.96, 0.96]) {
      const sk = new THREE.Mesh(skirtGeo, accentMat);
      sk.position.set(s, 0.22, 0.02);
      bodyGroup.add(sk);
    }
    // Dual NACA hood cooling ducts
    const ductGeo = new THREE.BoxGeometry(0.2, 0.035, 0.36);
    for (const s of [-0.34, 0.34]) {
      const d = new THREE.Mesh(ductGeo, grilleMat);
      d.position.set(s, 0.82, 1.32);
      d.rotation.x = 0.14;
      bodyGroup.add(d);
    }
    // Iconic R35 lightning headlights
    const hlGeo = new THREE.BoxGeometry(0.18, 0.075, 0.46);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s * 0.72, 0.68, 1.88);
      hl.rotation.set(0.18, s * -0.14, 0);
      bodyGroup.add(hl);
    }
    // Iconic QUAD CIRCULAR Godzilla taillights!
    const ringGeo = new THREE.TorusGeometry(0.11, 0.028, 10, 20);
    const innerRingGeo = new THREE.TorusGeometry(0.085, 0.024, 10, 18);
    for (const s of [-1, 1]) {
      const outer = new THREE.Mesh(ringGeo, brakeLightMat);
      outer.position.set(s * 0.68, 0.68, -2.29);
      const inner = new THREE.Mesh(innerRingGeo, brakeLightMat);
      inner.position.set(s * 0.42, 0.68, -2.29);
      bodyGroup.add(outer, inner);
    }
    // Tall carbon GT-R Nismo rear wing
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 1.24, -2.02);
    const wingGeo = buildAirfoilWing(1.88, 0.44, 0.052, 0.06);
    wingPivot.add(new THREE.Mesh(wingGeo, carbonMat));
    const strutGeo = new THREE.BoxGeometry(0.055, 0.44, 0.24);
    for (const s of [-0.52, 0.52]) {
      const st = new THREE.Mesh(strutGeo, carbonMat);
      st.position.set(s, 1.0, -1.98);
      bodyGroup.add(st);
    }
    bodyGroup.add(wingPivot, splitter, lipTrim);
    activeWing = wingPivot;

    const exGeo = buildHollowExhaustGeometry(0.09, 0.3, 18);
    for (const ox of [-0.56, -0.34, 0.34, 0.56]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, 0.32, -2.32);
      bodyGroup.add(ex);
    }

    disposables.push(canopyGeo, splitterGeo, lipTrimGeo, skirtGeo, ductGeo, hlGeo, ringGeo, innerRingGeo, wingGeo, strutGeo, exGeo);
  }
  // --- ARCHETYPE 8: Pagani Utopia (Italian Titanium V12 Sculpture) ---
  else if (model === 'pagani') {
    wheelBaseFront = 1.36;
    wheelBaseRear = -1.34;
    trackFront = 0.99;
    trackRear = 1.05;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.32, halfW: 0.94, bottomY: 0.24, beltY: 0.68, topY: 0.84, crownW: 0.64 },
        { z: -1.62, halfW: 1.04, bottomY: 0.22, beltY: 0.77, topY: 0.94, crownW: 0.68 },
        { z: -0.78, halfW: 0.98, bottomY: 0.21, beltY: 0.72, topY: 0.88, crownW: 0.62, pinch: 0.14 },
        { z: 0.22, halfW: 0.93, bottomY: 0.21, beltY: 0.69, topY: 0.83, crownW: 0.62, pinch: 0.15 },
        { z: 1.28, halfW: 0.97, bottomY: 0.21, beltY: 0.67, topY: 0.77, crownW: 0.6 },
        { z: 1.94, halfW: 0.88, bottomY: 0.22, beltY: 0.54, topY: 0.6, crownW: 0.52 },
        { z: 2.28, halfW: 0.62, bottomY: 0.23, beltY: 0.39, topY: 0.44, crownW: 0.44 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.1,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    const canopyGeo = buildCanopyGeometry(-1.18, 0.06, 1.15, 0.71, 0.74, 1.19);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);

    // Classic Pagani high-mounted central quad titanium exhaust ring!
    const bezelGeo = new THREE.TorusGeometry(0.24, 0.045, 12, 24);
    const bezel = new THREE.Mesh(bezelGeo, carbonMat);
    bezel.position.set(0, 0.72, -2.31);
    bodyGroup.add(bezel);
    const exGeo = buildHollowExhaustGeometry(0.072, 0.32, 20);
    for (const [ox, oy] of [
      [-0.085, 0.79],
      [0.085, 0.79],
      [-0.085, 0.65],
      [0.085, 0.65],
    ]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, oy, -2.38);
      bodyGroup.add(ex);
    }

    // Twin sculpted side aero flaps & rear bronze twin taillights
    const flapGeo = buildAirfoilWing(0.54, 0.34, 0.036, 0.04);
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 0.88, -2.14);
    for (const s of [-0.56, 0.56]) {
      const fl = new THREE.Mesh(flapGeo, paintMat);
      fl.position.set(s, 0, 0);
      wingPivot.add(fl);
    }
    bodyGroup.add(wingPivot);
    activeWing = wingPivot;

    const hlGeo = new THREE.CylinderGeometry(0.085, 0.09, 0.09, 14);
    hlGeo.rotateX(Math.PI / 2 - 0.3);
    for (const s of [-1, 1]) {
      for (const dz of [0, -0.18]) {
        const hl = new THREE.Mesh(hlGeo, headlightMat);
        hl.position.set(s * (0.64 + (dz < 0 ? 0.08 : 0)), 0.58 + (dz < 0 ? 0.05 : 0), 1.92 + dz);
        bodyGroup.add(hl);
      }
    }
    const tlGeo = new THREE.TorusGeometry(0.09, 0.025, 10, 18);
    for (const s of [-1, 1]) {
      const tl = new THREE.Mesh(tlGeo, brakeLightMat);
      tl.position.set(s * 0.68, 0.64, -2.28);
      bodyGroup.add(tl);
    }
    const diffGeo = new THREE.BoxGeometry(1.78, 0.2, 0.52);
    const diff = new THREE.Mesh(diffGeo, carbonMat);
    diff.position.set(0, 0.26, -2.22);
    bodyGroup.add(diff);
    disposables.push(canopyGeo, bezelGeo, exGeo, flapGeo, hlGeo, tlGeo, diffGeo);
  }
  // --- ARCHETYPE 9: Porsche 911 GT3 RS (992) ---
  else {
    wheelBaseFront = 1.34;
    wheelBaseRear = -1.3;
    trackFront = 0.98;
    trackRear = 1.04;

    const bodyGeo = buildSculptedBodyGeometry(
      [
        { z: -2.22, halfW: 0.98, bottomY: 0.25, beltY: 0.68, topY: 0.84, crownW: 0.76 },
        { z: -1.58, halfW: 1.04, bottomY: 0.22, beltY: 0.77, topY: 0.96, crownW: 0.74 },
        { z: -0.75, halfW: 0.98, bottomY: 0.22, beltY: 0.74, topY: 0.94, crownW: 0.66, pinch: 0.07 },
        { z: 0.15, halfW: 0.92, bottomY: 0.22, beltY: 0.7, topY: 0.84, crownW: 0.66, pinch: 0.1 },
        { z: 1.22, halfW: 0.96, bottomY: 0.22, beltY: 0.68, topY: 0.78, crownW: 0.62 },
        { z: 1.9, halfW: 0.9, bottomY: 0.23, beltY: 0.56, topY: 0.62, crownW: 0.54 },
        { z: 2.26, halfW: 0.66, bottomY: 0.24, beltY: 0.4, topY: 0.45, crownW: 0.44 },
      ],
      wheelBaseFront,
      wheelBaseRear,
      0.09,
    );
    const body = new THREE.Mesh(bodyGeo, paintMat);
    body.castShadow = !isSoftwareGl;
    bodyGroup.add(body);
    disposables.push(bodyGeo);

    for (const s of [-1, 1]) {
      addWheelArchLip(bodyGroup, s * 0.98, 0.39, wheelBaseFront, 0.42, carbonMat, disposables);
      addWheelArchLip(bodyGroup, s * 1.04, 0.42, wheelBaseRear, 0.45, carbonMat, disposables);
    }

    const canopyGeo = buildCanopyGeometry(-1.3, 0.02, 1.08, 0.74, 0.76, 1.27);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    bodyGroup.add(canopy);
    disposables.push(canopyGeo);

    // Classic round oval Porsche LED headlights + central radiator hood nostrils
    const hlGeo = new THREE.CylinderGeometry(0.145, 0.155, 0.08, 18);
    hlGeo.rotateX(Math.PI / 2 - 0.35);
    const nostrilGeo = new THREE.BoxGeometry(0.32, 0.04, 0.52);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(s * 0.64, 0.62, 1.82);
      const ns = new THREE.Mesh(nostrilGeo, grilleMat);
      ns.position.set(s * 0.26, 0.66, 1.48);
      ns.rotation.x = 0.2;
      bodyGroup.add(hl, ns);
    }
    // Front fender extraction louvers (slatted wheel-arch vents)
    const gillGeo = new THREE.BoxGeometry(0.24, 0.03, 0.06);
    for (const s of [-0.88, 0.88]) {
      for (let g = 0; g < 4; g++) {
        const gill = new THREE.Mesh(gillGeo, grilleMat);
        gill.position.set(s, 0.72, 1.18 + g * 0.12);
        bodyGroup.add(gill);
      }
    }
    disposables.push(hlGeo, nostrilGeo, gillGeo);

    // Towering dual-element swan-neck DRS rear wing + roof aero fins
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, 1.27, -2.04);
    const wingGeo = buildAirfoilWing(1.98, 0.5, 0.055, 0.068);
    const wing = new THREE.Mesh(wingGeo, carbonMat);
    wing.castShadow = !isSoftwareGl;
    const epGeo = new THREE.BoxGeometry(0.05, 0.4, 0.58);
    for (const s of [-1.0, 1.0]) {
      const ep = new THREE.Mesh(epGeo, paintMat);
      ep.position.set(s, -0.04, 0);
      wingPivot.add(ep);
    }
    wingPivot.add(wing);
    bodyGroup.add(wingPivot);
    activeWing = wingPivot;
    const swanGeo = new THREE.BoxGeometry(0.055, 0.56, 0.26);
    for (const s of [-0.4, 0.4]) {
      const st = new THREE.Mesh(swanGeo, carbonMat);
      st.position.set(s, 1.03, -1.96);
      bodyGroup.add(st);
    }
    const bladeGeo = new THREE.BoxGeometry(1.74, 0.05, 0.06);
    const tl = new THREE.Mesh(bladeGeo, brakeLightMat);
    tl.position.set(0, 0.72, -2.22);
    const exGeo = buildHollowExhaustGeometry(0.092, 0.3, 18);
    for (const ox of [-0.14, 0.14]) {
      const ex = new THREE.Mesh(exGeo, titaniumMat);
      ex.position.set(ox, 0.34, -2.26);
      bodyGroup.add(ex);
    }
    bodyGroup.add(tl);
    disposables.push(wingGeo, epGeo, swanGeo, bladeGeo, exGeo);
  }

  // Aero side mirrors on stalks WITH real rear-facing reflective mirror glass & amber LED repeaters
  const mirrorY = isGle ? 1.18 : 0.78;
  const mirrorZ = isGle ? 0.68 : 0.52;
  const mirrorX = isGle ? 1.13 : 1.0;
  const stalkGeo = new THREE.BoxGeometry(isGle ? 0.28 : 0.24, isGle ? 0.06 : 0.04, 0.075);
  const mirrorCapGeo = new THREE.BoxGeometry(isGle ? 0.24 : 0.2, isGle ? 0.13 : 0.09, isGle ? 0.16 : 0.14);
  const mirrorSigGeo = new THREE.BoxGeometry(isGle ? 0.18 : 0.14, 0.014, 0.025);
  const sideGlassGeo = new THREE.PlaneGeometry(isGle ? 0.21 : 0.175, isGle ? 0.105 : 0.072);
  // Orient toward rear (-Z) so driver & chase/cockpit cameras see live reflection behind the car
  sideGlassGeo.rotateY(Math.PI);
  const sideUv = sideGlassGeo.attributes.uv;
  for (let i = 0; i < sideUv.count; i++) {
    sideUv.setX(i, 1 - sideUv.getX(i));
  }
  for (const s of [-1, 1]) {
    const stalk = new THREE.Mesh(stalkGeo, isGle ? paintMat : carbonMat);
    stalk.position.set(s * (mirrorX - 0.12), mirrorY, mirrorZ);
    const cap = new THREE.Mesh(mirrorCapGeo, paintMat);
    cap.position.set(s * mirrorX, mirrorY + 0.03, mirrorZ - 0.02);
    const sig = new THREE.Mesh(mirrorSigGeo, amberLedMat);
    sig.position.set(s * (mirrorX + 0.01), mirrorY + 0.03, mirrorZ + (isGle ? 0.062 : 0.052));
    sig.rotation.y = s * -0.14;
    const glass = new THREE.Mesh(sideGlassGeo, mirrorGlassMat);
    glass.position.set(s * mirrorX, mirrorY + 0.03, mirrorZ - (isGle ? 0.102 : 0.092));
    // Slight inward toe toward driver
    glass.rotation.y = s * -0.14;
    cap.rotation.y = s * -0.14;
    bodyGroup.add(stalk, cap, sig, glass);
    mirrorMeshes.push(glass);
  }
  disposables.push(stalkGeo, mirrorCapGeo, mirrorSigGeo, sideGlassGeo);

  // Exterior GTA V micro-details: flush door handles, GT wiper, rear carbon plate frame,
  // license plate with LED lights, F1 central rain strobe light, and front tow-hook eyelet
  const handleGeo = new THREE.BoxGeometry(0.035, 0.022, 0.19);
  for (const s of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeo, carbonMat);
    handle.position.set(s * (isGle ? 1.09 : 0.975), isGle ? 1.08 : 0.65, isGle ? -0.05 : -0.14);
    bodyGroup.add(handle);
  }
  // Center-parked GT racing windshield wiper arm + blade
  const wiperGeo = new THREE.BoxGeometry(0.02, 0.02, isGle ? 0.56 : 0.48);
  const wiper = new THREE.Mesh(wiperGeo, carbonMat);
  wiper.position.set(0.02, isGle ? 1.32 : 0.87, isGle ? 1.05 : 1.0);
  wiper.rotation.set(isGle ? 0.68 : 0.52, -0.06, 0);
  bodyGroup.add(wiper);

  // Rear license plate recess, frame & glowing plate ("APEX-99") + F1 rain strobe light
  const plateZ = model === 'bugatti' ? -2.59 : model === 'svj' ? -2.43 : isGle ? -2.44 : -2.35;
  const plateY = isGle ? 0.84 : model === 'bugatti' ? 0.5 : 0.47;
  const plateFrameGeo = new THREE.BoxGeometry(0.56, 0.15, 0.03);
  const plateFrame = new THREE.Mesh(plateFrameGeo, carbonMat);
  plateFrame.position.set(0, plateY, plateZ);
  const plateFaceGeo = new THREE.PlaneGeometry(0.5, 0.125);
  plateFaceGeo.rotateY(Math.PI);
  const plateFace = new THREE.Mesh(plateFaceGeo, licensePlateMat);
  plateFace.position.set(0, plateY, plateZ - 0.017);
  const f1RainGeo = new THREE.BoxGeometry(0.11, 0.065, 0.045);
  const f1Rain = new THREE.Mesh(f1RainGeo, brakeLightMat);
  f1Rain.position.set(0, isGle ? 0.38 : 0.25, plateZ - 0.01);
  bodyGroup.add(plateFrame, plateFace, f1Rain);

  // Anodized front motorsport tow-hook ring peeking from splitter intake
  const towGeo = new THREE.TorusGeometry(0.048, 0.014, 8, 16);
  towGeo.rotateX(Math.PI / 2);
  const towRing = new THREE.Mesh(towGeo, accentMat);
  towRing.position.set(-0.46, isGle ? 0.42 : 0.22, model === 'svj' || model === 'gemini' ? 2.52 : 2.38);
  bodyGroup.add(towRing);
  disposables.push(handleGeo, wiperGeo, plateFrameGeo, plateFaceGeo, f1RainGeo, towGeo);

  // Sculpted driver helmet with curved iridescent visor, aero spoiler & HANS neck collar
  const helmetGeo = new THREE.SphereGeometry(0.15, 20, 14);
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(isGle ? 0.38 : 0.32, isGle ? 1.38 : 0.96, isGle ? 0.14 : 0.08);
  const visorGeo = new THREE.SphereGeometry(0.154, 16, 10, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.34, Math.PI * 0.28);
  visorGeo.rotateY(-Math.PI * 0.5);
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    metalness: 0.92,
    roughness: 0.05,
    clearcoat: 1.0,
    iridescence: 0.8,
  });
  const visor = new THREE.Mesh(visorGeo, visorMat);
  const hansGeo = new THREE.TorusGeometry(0.115, 0.028, 8, 16);
  hansGeo.rotateX(Math.PI / 2);
  const hans = new THREE.Mesh(hansGeo, alcantaraMat);
  hans.position.set(0, -0.115, -0.01);
  const hSpoilGeo = new THREE.BoxGeometry(0.16, 0.024, 0.06);
  const hSpoil = new THREE.Mesh(hSpoilGeo, carbonMat);
  hSpoil.position.set(0, 0.04, -0.145);
  hSpoil.rotation.x = 0.22;
  helmet.add(visor, hans, hSpoil);
  bodyGroup.add(helmet);
  disposables.push(helmetGeo, visorGeo, visorMat, hansGeo, hSpoilGeo);

  // Twin HDR Nitro exhaust flame cones
  const flameGeo = new THREE.ConeGeometry(isGle ? 0.13 : 0.15, 1.38, 10);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.68);
  const nitroFlames: THREE.Mesh[] = [];
  const flameXs =
    isGle ? [-0.65, 0.65] : model === 'bugatti' ? [-0.52, 0.52] : model === 'pagani' ? [-0.09, 0.09] : [-0.22, 0.22];
  const flameY =
    model === 'svj' ? 0.64 : model === 'pagani' ? 0.72 : isGle ? 0.44 : 0.44;
  const flameZ =
    model === 'bugatti' ? -2.62 : isGle ? -2.52 : -2.44;
  for (const s of flameXs) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(s, flameY, flameZ);
    bodyGroup.add(flame);
    nitroFlames.push(flame);
  }
  disposables.push(flameGeo);

  // --- Lathed Radial Tires, Sidewall Branding, Stepped Forged Y-Spoke Wheels,
  //     Beveled 6-Piston Calipers, Wheel-Well Arch Liners & Helical Coilover Suspension ---
  const wheelsSpin: THREE.Object3D[] = [];
  const wheelPivots: THREE.Object3D[] = [];
  const wheelRestY: number[] = [];
  const suspensionSprings: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];

  const frontTireRadius = isGle ? 0.44 : 0.37;
  const rearTireRadius = isGle ? 0.45 : 0.4;
  const frontTireWidth = isGle ? 0.36 : 0.33;
  const rearTireWidth = isGle ? 0.42 : 0.42;
  const barrelRadius = isGle ? 0.305 : 0.258;
  const frontTireGeo = buildLathedTireGeometry(frontTireRadius, barrelRadius - 0.008, frontTireWidth);
  const rearTireGeo = buildLathedTireGeometry(rearTireRadius, barrelRadius - 0.008, rearTireWidth);
  const sidewallFrontGeo = new THREE.RingGeometry(barrelRadius + 0.005, frontTireRadius - 0.015, 36);
  const sidewallRearGeo = new THREE.RingGeometry(barrelRadius + 0.005, rearTireRadius - 0.015, 36);
  const barrelFrontGeo = buildSteppedRimBarrelGeometry(barrelRadius, frontTireWidth + 0.025);
  const barrelRearGeo = buildSteppedRimBarrelGeometry(barrelRadius, rearTireWidth + 0.025);
  const rotorGeo = new THREE.CylinderGeometry(isGle ? 0.24 : 0.208, isGle ? 0.24 : 0.208, 0.044, 28);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotorHatGeo = new THREE.CylinderGeometry(isGle ? 0.115 : 0.102, isGle ? 0.115 : 0.102, 0.068, 20);
  rotorHatGeo.rotateZ(Math.PI / 2);
  const spokeGeo = buildBeveledSpokeGeometry(isGle ? 0.292 : 0.248);
  const nutGeo = new THREE.CylinderGeometry(0.058, 0.066, 0.085, 6);
  nutGeo.rotateZ(Math.PI / 2);
  const lugGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.055, 8);
  lugGeo.rotateZ(Math.PI / 2);
  const calGeo = buildBeveledCaliperGeometry(isGle ? 1.15 : 1.0);
  // Real helical coilover spring around inner chrome damper piston shaft + lower control arm
  const springHeight = isGle ? 0.34 : 0.28;
  const springGeo = buildHelicalSpringGeometry(springHeight, 0.036, 6);
  const damperGeo = new THREE.CylinderGeometry(0.018, 0.018, springHeight + 0.06, 10);
  const armGeo = new THREE.BoxGeometry(0.32, 0.028, 0.065);

  const wheelDefs = [
    { x: -trackFront, y: frontTireRadius, z: wheelBaseFront, front: true }, // FL
    { x: trackFront, y: frontTireRadius, z: wheelBaseFront, front: true }, // FR
    { x: -trackRear, y: rearTireRadius, z: wheelBaseRear, front: false }, // RL
    { x: trackRear, y: rearTireRadius, z: wheelBaseRear, front: false }, // RR
  ];

  for (const wd of wheelDefs) {
    const isRight = wd.x > 0;
    const width = wd.front ? frontTireWidth : rearTireWidth;

    // Dark curved inner wheel-well arch liner attached to chassis body
    addWheelWellLiner(
      bodyGroup,
      wd.x,
      wd.y,
      wd.z,
      (wd.front ? frontTireRadius : rearTireRadius) + 0.058,
      width + 0.16,
      archLinerMat,
      disposables,
    );

    const pivot = new THREE.Group();
    pivot.position.set(wd.x, wd.y, wd.z);

    // Helical coilover spring + inner chrome damper piston + lower control arm
    const springGrp = new THREE.Group();
    const springCoil = new THREE.Mesh(springGeo, springMat);
    const damper = new THREE.Mesh(damperGeo, chromeMat);
    springGrp.add(springCoil, damper);
    springGrp.position.set(isRight ? -0.18 : 0.18, 0.22, 0);
    springGrp.rotation.z = isRight ? 0.16 : -0.16;
    pivot.add(springGrp);
    suspensionSprings.push(springGrp);

    const lowerArm = new THREE.Mesh(armGeo, chromeMat);
    lowerArm.position.set(isRight ? -0.22 : 0.22, -0.06, 0);
    pivot.add(lowerArm);

    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(isRight ? -0.025 : 0.025, 0.05, -0.15);
    pivot.add(cal);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(wd.front ? frontTireGeo : rearTireGeo, tireMat);
    tire.castShadow = !isSoftwareGl;

    // Crisp radial tire sidewall branding stencil ("APEX CORSA • P-ZERO TROFEO")
    const sw = new THREE.Mesh(wd.front ? sidewallFrontGeo : sidewallRearGeo, tireSidewallMat);
    sw.rotation.y = isRight ? Math.PI / 2 : -Math.PI / 2;
    sw.position.x = (isRight ? 1 : -1) * (width * 0.5 + 0.015);

    const barrel = new THREE.Mesh(wd.front ? barrelFrontGeo : barrelRearGeo, rimMat);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = isRight ? -0.04 : 0.04;
    const hat = new THREE.Mesh(rotorHatGeo, rotorHatMat);
    hat.position.x = isRight ? -0.03 : 0.03;

    const outerX = (isRight ? 1 : -1) * (width * 0.42);
    const nut = new THREE.Mesh(nutGeo, accentMat);
    nut.position.x = outerX + (isRight ? 0.015 : -0.015);

    // 5 split-Y sculpted beveled forged spokes + 5 machined titanium lug bolts
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const spA = new THREE.Mesh(spokeGeo, rimMat);
      spA.position.x = outerX;
      spA.rotation.x = a + 0.14;
      const spB = new THREE.Mesh(spokeGeo, rimMat);
      spB.position.x = outerX;
      spB.rotation.x = a - 0.14;
      const lug = new THREE.Mesh(lugGeo, chromeMat);
      lug.position.set(outerX, Math.cos(a) * 0.088, Math.sin(a) * 0.088);
      spinGroup.add(spA, spB, lug);
    }

    spinGroup.add(tire, sw, barrel, rotor, hat, nut);
    pivot.add(spinGroup);
    root.add(pivot);

    wheelPivots.push(pivot);
    wheelRestY.push(wd.y);
    wheelsSpin.push(spinGroup);
    if (wd.front) {
      frontSteerPivots.push(pivot);
    }
  }

  // Contact shadow AO plane beneath hypercar
  const shadowGeo = new THREE.PlaneGeometry(3.15, 5.65);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: cachedShadowTex!,
    transparent: true,
    depthWrite: false,
    opacity: 0.76,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.set(0, 0.055, -0.02);
  root.add(shadowPlane);

  let headlightGlow: THREE.SpotLight | null = null;
  if (isPlayer) {
    headlightGlow = new THREE.SpotLight(0xfff4d6, twilight ? 32 : 0, 74, Math.PI * 0.27, 0.64, 1.15);
    headlightGlow.position.set(0, 0.72, 2.25);
    headlightGlow.target.position.set(0, 0.16, 30);
    bodyGroup.add(headlightGlow, headlightGlow.target);
  }

  // Dual volumetric additive headlight cone beams visible during twilight & rainstorms
  const headlightBeams = new THREE.Group();
  const beamGeo = new THREE.ConeGeometry(1.55, 14.5, 14, 1, true);
  beamGeo.rotateX(Math.PI * 0.5);
  beamGeo.translate(0, 0, 7.25);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xeef5ff,
    transparent: true,
    opacity: twilight ? 0.085 : 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (const side of [-0.68, 0.68]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(side, 0.54, 2.08);
    beam.rotation.x = 0.08;
    beam.rotation.y = side * 0.05;
    headlightBeams.add(beam);
  }
  headlightBeams.visible = twilight;
  bodyGroup.add(headlightBeams);

  disposables.push(
    frontTireGeo,
    rearTireGeo,
    sidewallFrontGeo,
    sidewallRearGeo,
    barrelFrontGeo,
    barrelRearGeo,
    rotorGeo,
    rotorHatGeo,
    spokeGeo,
    nutGeo,
    lugGeo,
    calGeo,
    springGeo,
    damperGeo,
    armGeo,
    shadowGeo,
    shadowMat,
    beamGeo,
    beamMat,
  );

  return {
    root,
    bodyGroup,
    wheelsSpin,
    wheelPivots,
    wheelRestY,
    suspensionSprings,
    frontSteerPivots,
    steeringWheel,
    brakeLightMat,
    rotorMat,
    activeWing,
    nitroFlames,
    headlightGlow,
    headlightBeams,
    shadowPlane,
    mirrorMeshes,
    mirrorGlassMat,
    helmetMesh: helmet,
    disposables,
  };
}

/** Articulated 3D racing driver ragdoll ejected through the windshield on violent crashes. */
export function createRiggedDriverRagdoll(
  suitColor: number,
  helmetColor: number,
): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  const suitMat = new THREE.MeshStandardMaterial({ color: suitColor, roughness: 0.65, metalness: 0.15 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const helmMat = new THREE.MeshPhysicalMaterial({ color: helmetColor, roughness: 0.15, metalness: 0.3, clearcoat: 1.0 });
  const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.06, metalness: 0.9, clearcoat: 1.0 });

  const torsoGeo = new THREE.BoxGeometry(0.38, 0.56, 0.24);
  const headGeo = new THREE.SphereGeometry(0.145, 14, 10);
  const visorGeo = new THREE.BoxGeometry(0.2, 0.09, 0.11);
  const armGeo = new THREE.CapsuleGeometry(0.06, 0.44, 6, 8);
  const legGeo = new THREE.CapsuleGeometry(0.075, 0.56, 6, 8);

  const torso = new THREE.Mesh(torsoGeo, suitMat);
  const head = new THREE.Mesh(headGeo, helmMat);
  head.position.set(0, 0.44, 0.02);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.44, 0.11);

  const leftArm = new THREE.Mesh(armGeo, suitMat);
  leftArm.position.set(0.28, 0.14, 0.04);
  leftArm.rotation.set(-0.6, 0, -0.65);

  const rightArm = new THREE.Mesh(armGeo, suitMat);
  rightArm.position.set(-0.28, 0.14, 0.04);
  rightArm.rotation.set(-0.4, 0, 0.72);

  const leftLeg = new THREE.Mesh(legGeo, darkMat);
  leftLeg.position.set(0.11, -0.52, 0.06);
  leftLeg.rotation.set(0.45, 0, 0.14);

  const rightLeg = new THREE.Mesh(legGeo, darkMat);
  rightLeg.position.set(-0.11, -0.52, -0.04);
  rightLeg.rotation.set(-0.25, 0, -0.18);

  group.add(torso, head, visor, leftArm, rightArm, leftLeg, rightLeg);
  return {
    group,
    disposables: [suitMat, darkMat, helmMat, visorMat, torsoGeo, headGeo, visorGeo, armGeo, legGeo],
  };
}
