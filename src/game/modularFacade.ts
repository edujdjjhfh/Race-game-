import * as THREE from 'three';

export interface ModularFacadeResult {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Generates a subtle architectural slatted concrete / brushed aluminum bay texture
 * for the modular Grand Prix pit-lane & paddock facade.
 */
function createRollerShutterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#252b36';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = y % 16 === 0 ? '#323a48' : '#1e2430';
    ctx.fillRect(0, y, 128, 6);
    ctx.fillStyle = '#11151d';
    ctx.fillRect(0, y + 6, 128, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Assembles a multi-story modular Grand Prix Pit & Paddock Facade using GPU-instanced
 * architectural kit pieces:
 *   1. Structural concrete/steel column piers & spandrel floor slabs
 *   2. Recessed tinted curtain-wall glazing panels (reflects HDR IBL)
 *   3. Cantilevered anodized sun-shading louver fins
 *   4. Lower pit-garage roller shutters with glowing twilight bay lintels
 *   5. Rooftop VIP terrace overhang canopy & glass balustrade panels
 */
export function buildModularPaddockFacade(options: {
  bayCount: number;
  bayWidth: number;
  twilight: boolean;
  isSoftwareGl: boolean;
  accentColor: number;
}): ModularFacadeResult {
  const { bayCount, bayWidth, twilight, isSoftwareGl, accentColor } = options;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const totalWidth = bayCount * bayWidth;
  const startX = -totalWidth * 0.5;
  const depth = 9.5;
  const groundH = 4.2;
  const upperH = 3.8;
  const midSlabY = groundH;
  const roofY = groundH + upperH;

  // --- Shared Architectural Materials (high roughness contrast & HDR IBL glass) ---
  const concreteMat = new THREE.MeshStandardMaterial({
    color: twilight ? 0x2c3340 : 0xd6d3cd,
    roughness: 0.86,
    metalness: 0.05,
  });
  const metalFrameMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.34,
    metalness: 0.82,
  });
  const louverMat = new THREE.MeshStandardMaterial({
    color: twilight ? 0x475569 : 0x94a3b8,
    roughness: 0.3,
    metalness: 0.86,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.38,
    metalness: 0.25,
  });
  // Curtain-wall architectural glass picks up the procedural HDR IBL sky/sun/floodlights
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: twilight ? 0x101c30 : 0x1a334d,
    metalness: 0.28,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.65,
    emissive: twilight ? 0xffb870 : 0x000000,
    emissiveIntensity: twilight ? 0.34 : 0.0,
  });
  const shutterTex = createRollerShutterTexture();
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    roughness: 0.58,
    metalness: 0.48,
  });
  const bayLightMat = new THREE.MeshStandardMaterial({
    color: twilight ? 0xfff3c4 : 0xf1f5f9,
    emissive: twilight ? 0xffcb80 : 0x000000,
    emissiveIntensity: twilight ? 2.6 : 0.0,
    roughness: 0.2,
    toneMapped: false,
  });

  disposables.push(
    concreteMat,
    metalFrameMat,
    louverMat,
    accentMat,
    glassMat,
    shutterTex,
    shutterMat,
    bayLightMat,
  );

  // Main rear structural volume & continuous cantilevered floor/roof slabs
  const coreGeo = new THREE.BoxGeometry(totalWidth + 1.2, roofY, depth - 1.2);
  const core = new THREE.Mesh(coreGeo, concreteMat);
  core.position.set(0, roofY * 0.5, -0.6);
  core.castShadow = !isSoftwareGl;
  core.receiveShadow = true;

  const midSlabGeo = new THREE.BoxGeometry(totalWidth + 2.4, 0.48, depth + 2.4);
  const midSlab = new THREE.Mesh(midSlabGeo, metalFrameMat);
  midSlab.position.set(0, midSlabY, 0.6);
  midSlab.castShadow = !isSoftwareGl;
  midSlab.receiveShadow = true;

  const roofSlabGeo = new THREE.BoxGeometry(totalWidth + 3.4, 0.62, depth + 3.8);
  const roofSlab = new THREE.Mesh(roofSlabGeo, metalFrameMat);
  roofSlab.position.set(0, roofY + 0.22, 1.3);
  roofSlab.castShadow = !isSoftwareGl;

  const stripeGeo = new THREE.BoxGeometry(totalWidth + 3.5, 0.26, 0.24);
  const roofStripe = new THREE.Mesh(stripeGeo, accentMat);
  roofStripe.position.set(0, roofY + 0.4, depth * 0.5 + 3.16);

  group.add(core, midSlab, roofSlab, roofStripe);
  disposables.push(coreGeo, midSlabGeo, roofSlabGeo, stripeGeo);

  // --- Instanced Modular Facade Bays ---
  const pierCount = bayCount + 1;
  const pierGeo = new THREE.BoxGeometry(0.58, roofY + 0.2, 1.15);
  const pierInst = new THREE.InstancedMesh(pierGeo, concreteMat, pierCount);
  pierInst.castShadow = !isSoftwareGl;
  pierInst.receiveShadow = true;

  const glassGeo = new THREE.BoxGeometry(bayWidth - 0.68, upperH - 0.55, 0.14);
  const glassInst = new THREE.InstancedMesh(glassGeo, glassMat, bayCount);

  const mullionGeo = new THREE.BoxGeometry(0.14, upperH - 0.4, 0.34);
  const mullionInst = new THREE.InstancedMesh(mullionGeo, metalFrameMat, bayCount);

  const shutterGeo = new THREE.BoxGeometry(bayWidth - 1.1, groundH - 0.85, 0.18);
  const shutterInst = new THREE.InstancedMesh(shutterGeo, shutterMat, bayCount);

  const lintelGeo = new THREE.BoxGeometry(bayWidth - 1.0, 0.16, 0.26);
  const lintelInst = new THREE.InstancedMesh(lintelGeo, bayLightMat, bayCount);

  const balustradeGeo = new THREE.BoxGeometry(bayWidth - 0.2, 1.02, 0.1);
  const balustradeInst = new THREE.InstancedMesh(balustradeGeo, glassMat, bayCount);

  // 4 horizontal cantilevered architectural sun-shading louver fins per bay
  const finCount = bayCount * 4;
  const finGeo = new THREE.BoxGeometry(bayWidth - 0.5, 0.1, 0.58);
  const finInst = new THREE.InstancedMesh(finGeo, louverMat, finCount);
  finInst.castShadow = !isSoftwareGl;

  // Vertical side fins on each structural pier
  const sideFinGeo = new THREE.BoxGeometry(0.12, upperH - 0.35, 0.92);
  const sideFinInst = new THREE.InstancedMesh(sideFinGeo, louverMat, pierCount);
  sideFinInst.castShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  for (let i = 0; i < pierCount; i++) {
    const px = startX + i * bayWidth;
    dummy.position.set(px, roofY * 0.5, depth * 0.5 - 0.1);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px, midSlabY + upperH * 0.5, depth * 0.5 + 0.55);
    dummy.updateMatrix();
    sideFinInst.setMatrixAt(i, dummy.matrix);
  }

  let finIdx = 0;
  for (let b = 0; b < bayCount; b++) {
    const bx = startX + (b + 0.5) * bayWidth;

    // Upper reflective curtain-wall glazing
    dummy.position.set(bx, midSlabY + upperH * 0.5, depth * 0.5 - 0.32);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    glassInst.setMatrixAt(b, dummy.matrix);

    // Subtle per-bay glass hue/brightness variation for architectural realism
    if (twilight) {
      cTmp.setHSL(0.08 + (b % 3) * 0.015, 0.18, b % 2 === 0 ? 0.52 : 0.36);
    } else {
      cTmp.setHSL(0.58 + (b % 3) * 0.012, 0.25, 0.26 + (b % 2) * 0.06);
    }
    glassInst.setColorAt(b, cTmp);

    // Center vertical mullion dividing each glazing bay
    dummy.position.set(bx, midSlabY + upperH * 0.5, depth * 0.5 - 0.22);
    dummy.updateMatrix();
    mullionInst.setMatrixAt(b, dummy.matrix);

    // Ground floor pit-garage roller shutter
    dummy.position.set(bx, (groundH - 0.85) * 0.5, depth * 0.5 - 0.45);
    dummy.updateMatrix();
    shutterInst.setMatrixAt(b, dummy.matrix);

    // Illuminated pit-bay header lintel
    dummy.position.set(bx, groundH - 0.56, depth * 0.5 + 0.08);
    dummy.updateMatrix();
    lintelInst.setMatrixAt(b, dummy.matrix);

    // Rooftop VIP terrace glass balustrade
    dummy.position.set(bx, roofY + 1.02, depth * 0.5 + 2.85);
    dummy.updateMatrix();
    balustradeInst.setMatrixAt(b, dummy.matrix);

    // 4 angled horizontal sun-louvers across upper facade
    for (let f = 0; f < 4; f++) {
      dummy.position.set(bx, midSlabY + 0.9 + f * 0.72, depth * 0.5 + 0.22);
      dummy.rotation.set(0.28, 0, 0);
      dummy.updateMatrix();
      finInst.setMatrixAt(finIdx++, dummy.matrix);
    }
  }

  const instanced = [
    pierInst,
    glassInst,
    mullionInst,
    shutterInst,
    lintelInst,
    balustradeInst,
    finInst,
    sideFinInst,
  ];
  for (const m of instanced) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    group.add(m);
  }
  disposables.push(
    pierGeo,
    glassGeo,
    mullionGeo,
    shutterGeo,
    lintelGeo,
    balustradeGeo,
    finGeo,
    sideFinGeo,
  );

  // Flanking corner stairwell end-cap towers giving crisp architectural silhouette
  const towerGeo = new THREE.BoxGeometry(3.4, roofY + 2.6, depth + 0.6);
  const towerCapGeo = new THREE.BoxGeometry(3.8, 0.45, depth + 1.2);
  for (const s of [-1, 1]) {
    const tx = s * (totalWidth * 0.5 + 2.1);
    const tower = new THREE.Mesh(towerGeo, concreteMat);
    tower.position.set(tx, (roofY + 2.6) * 0.5, -0.1);
    tower.castShadow = !isSoftwareGl;
    tower.receiveShadow = true;
    const cap = new THREE.Mesh(towerCapGeo, accentMat);
    cap.position.set(tx, roofY + 2.65, -0.1);
    group.add(tower, cap);
  }
  disposables.push(towerGeo, towerCapGeo);

  return { group, disposables };
}
