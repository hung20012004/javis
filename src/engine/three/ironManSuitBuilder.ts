import * as THREE from 'three';
import type { SceneObject } from '../../types/scene';
import type { ObjectPartInfo } from './partRegistry';

export type RegisterArmorPartFn = (
  key: string,
  label: string,
  node: THREE.Object3D,
  explodeVec: THREE.Vector3,
  defaultColorHex: string
) => void;

const PALETTE = {
  crimson: '#B91C1C',
  crimsonDark: '#881313',
  gold: '#E5B43C',
  gunmetal: '#1E293B',
  silver: '#94A3B8',
  arcCyan: '#00F0FF',
  arcCore: '#E6FAFF',
};

function makeCrimsonMat(opacity: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.crimson),
    metalness: 0.86,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
    transparent: opacity < 0.99,
    opacity,
  });
}

function makeDarkCrimsonMat(opacity: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.crimsonDark),
    metalness: 0.84,
    roughness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.2,
    transparent: opacity < 0.99,
    opacity,
  });
}

function makeGoldMat(opacity: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PALETTE.gold),
    metalness: 0.94,
    roughness: 0.19,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.4,
    transparent: opacity < 0.99,
    opacity,
  });
}

function makeGunmetalMat(opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.gunmetal),
    metalness: 0.82,
    roughness: 0.48,
    envMapIntensity: 1.0,
    transparent: opacity < 0.99,
    opacity,
  });
}

function makeSilverMat(opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.silver),
    metalness: 0.92,
    roughness: 0.26,
    envMapIntensity: 1.25,
    transparent: opacity < 0.99,
    opacity,
  });
}

function makeArcEmissiveMat(isCore = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(isCore ? PALETTE.arcCore : PALETTE.arcCyan),
    emissive: new THREE.Color(isCore ? PALETTE.arcCore : PALETTE.arcCyan),
    emissiveIntensity: isCore ? 2.4 : 1.75,
    metalness: 0.15,
    roughness: 0.12,
  });
}

function makeHoloEdgeMat(colorHex: string, opacity: number): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: Math.min(0.65, opacity * 0.55),
  });
}

function tagArmorMesh(
  mesh: THREE.Mesh,
  obj: SceneObject,
  partKey: string,
  addWire = false,
  edgeThreshold = 26
) {
  const mat = mesh.material as THREE.MeshStandardMaterial;
  mesh.userData.role = 'importedNative';
  mesh.userData.partKey = partKey;
  mesh.userData.sceneObjectId = obj.id;
  if (mat.color) mesh.userData.origColor = mat.color.clone();
  if (typeof mat.metalness === 'number') mesh.userData.origMetalness = mat.metalness;
  if (typeof mat.roughness === 'number') mesh.userData.origRoughness = mat.roughness;
  if (typeof mat.opacity === 'number') mesh.userData.origOpacity = mat.opacity;
  if (mat.emissive) {
    mesh.userData.origEmissive = mat.emissive.clone();
    mesh.userData.origEmissiveIntensity = mat.emissiveIntensity ?? 0;
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (addWire) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, edgeThreshold);
    const wire = new THREE.LineSegments(edges, makeHoloEdgeMat(obj.color, obj.opacity));
    wire.userData.role = 'wire';
    wire.userData.partKey = partKey;
    wire.userData.sceneObjectId = obj.id;
    wire.visible = obj.wireframe;
    mesh.add(wire);
  }
}

function createBeveledShapeMesh(
  points: [number, number][],
  depth: number,
  bevelSize: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
  });
  geo.center();
  return new THREE.Mesh(geo, mat);
}

/**
 * Builds a hero-grade 12-module sculpted Iron Man Mark VII / Mark LXXXV armor assembly.
 * Every armor module is independently inspectable, paintable (with PBR finishes),
 * smoothly explodable in Stark workshop view, and cleanly detachable/reassemblable.
 * Local vertical bounds: approx -1.16 (boot soles) to +1.18 (helmet crown).
 */
export function buildIronManSuitParts(
  root: THREE.Group,
  obj: SceneObject,
  registerPart: RegisterArmorPartFn
): ObjectPartInfo[] {
  const op = obj.opacity;

  const addMesh = (
    parent: THREE.Group,
    mesh: THREE.Mesh,
    partKey: string,
    pos?: [number, number, number],
    rot?: [number, number, number],
    scale?: [number, number, number],
    withWire = false
  ) => {
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
    tagArmorMesh(mesh, obj, partKey, withWire);
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // 1. HELMET & FACEPLATE (Mũ giáp & Mặt nạ Mark VII)
  // =========================================================================
  {
    const key = 'helmet_head';
    const g = new THREE.Group();
    g.position.set(0, 0.94, 0.01);

    // Armored cranium dome (crimson)
    const cranium = new THREE.Mesh(
      new THREE.SphereGeometry(0.175, 28, 22),
      makeCrimsonMat(op)
    );
    addMesh(g, cranium, key, [0, 0.03, -0.01], [0, 0, 0], [0.92, 1.12, 1.06], true);

    // Center forehead/crown crest ridge
    const crest = createBeveledShapeMesh(
      [
        [-0.045, -0.02],
        [0.045, -0.02],
        [0.03, 0.16],
        [-0.03, 0.16],
      ],
      0.21,
      0.014,
      makeCrimsonMat(op)
    );
    addMesh(g, crest, key, [0, 0.14, 0.01], [0.18, 0, 0]);

    // Iconic Gold Faceplate (sculpted brow, cheekbones, tapered chin)
    const faceplate = createBeveledShapeMesh(
      [
        [-0.095, 0.115],
        [-0.045, 0.095],
        [0.045, 0.095],
        [0.095, 0.115],
        [0.125, 0.03],
        [0.108, -0.045],
        [0.072, -0.11],
        [0.038, -0.135],
        [-0.038, -0.135],
        [-0.072, -0.11],
        [-0.108, -0.045],
        [-0.125, 0.03],
      ],
      0.055,
      0.016,
      makeGoldMat(op)
    );
    addMesh(g, faceplate, key, [0, 0.015, 0.138], [-0.04, 0, 0], [1, 1, 1], true);

    // Crimson jawline armor wrap & chin plate
    const jawGuard = createBeveledShapeMesh(
      [
        [-0.11, 0.03],
        [-0.078, -0.065],
        [0.078, -0.065],
        [0.11, 0.03],
        [0.088, -0.02],
        [0.045, -0.04],
        [-0.045, -0.04],
        [-0.088, -0.02],
      ],
      0.14,
      0.012,
      makeCrimsonMat(op)
    );
    addMesh(g, jawGuard, key, [0, -0.105, 0.06], [0.06, 0, 0]);

    // Recessed mouth slit accent
    const mouthSlit = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.012, 0.02),
      makeGunmetalMat(op)
    );
    addMesh(g, mouthSlit, key, [0, -0.072, 0.172]);

    // Twin slanted glowing cyan HUD eyes
    for (const side of [-1, 1]) {
      const eye = createBeveledShapeMesh(
        [
          [-0.034, -0.009],
          [0.032, -0.012],
          [0.036, 0.008],
          [-0.028, 0.013],
        ],
        0.016,
        0.004,
        makeArcEmissiveMat(true)
      );
      addMesh(
        g,
        eye,
        key,
        [side * 0.056, 0.046, 0.174],
        [0, side * 0.18, side * 0.16]
      );

      // Temple ear actuator disc
      const ear = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.046, 0.028, 18),
        makeSilverMat(op)
      );
      addMesh(g, ear, key, [side * 0.158, 0.01, -0.005], [0, 0, Math.PI * 0.5]);

      const earRim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.034, 14),
        makeGunmetalMat(op)
      );
      addMesh(g, earRim, key, [side * 0.16, 0.01, -0.005], [0, 0, Math.PI * 0.5]);
    }

    // Armored mechanical neck column & hydraulic cables
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.11, 0.14, 18),
      makeGunmetalMat(op)
    );
    addMesh(g, neck, key, [0, -0.175, -0.01]);

    const neckCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.022, 10, 24),
      makeDarkCrimsonMat(op)
    );
    addMesh(g, neckCollar, key, [0, -0.215, -0.005], [Math.PI * 0.52, 0, 0]);

    root.add(g);
    registerPart(key, 'Mũ giáp & Mặt nạ (Helmet)', g, new THREE.Vector3(0, 0.78, 0.25), PALETTE.gold);
  }

  // =========================================================================
  // 2. CHEST ARMOR & ARC REACTOR (Giáp ngực & Lò phản ứng Arc)
  // =========================================================================
  {
    const key = 'chest_reactor';
    const g = new THREE.Group();
    g.position.set(0, 0.48, 0.02);

    // Core dark thoracic chassis
    const innerTorso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.31, 0.24, 0.44, 12),
      makeGunmetalMat(op)
    );
    addMesh(g, innerTorso, key, [0, -0.01, -0.03], [0, 0, 0], [1.12, 1, 0.74]);

    // Sculpted hero V-taper Chest Breastplate
    const chestPlate = createBeveledShapeMesh(
      [
        [-0.31, 0.17],
        [-0.14, 0.22],
        [0.14, 0.22],
        [0.31, 0.17],
        [0.34, 0.01],
        [0.24, -0.18],
        [0, -0.22],
        [-0.24, -0.18],
        [-0.34, 0.01],
      ],
      0.16,
      0.026,
      makeCrimsonMat(op)
    );
    addMesh(g, chestPlate, key, [0, 0.01, 0.085], [-0.06, 0, 0], [1, 1, 1], true);

    // Angled left & right pectoral armor facets
    for (const side of [-1, 1]) {
      const pec = createBeveledShapeMesh(
        [
          [0, -0.06],
          [side * 0.19, -0.075],
          [side * 0.23, 0.055],
          [side * 0.14, 0.115],
          [side * 0.02, 0.085],
        ],
        0.048,
        0.014,
        makeCrimsonMat(op)
      );
      addMesh(g, pec, key, [side * 0.095, 0.055, 0.172], [-0.08, side * 0.22, 0]);

      // Collarbone gold-titanium armor accents
      const collarAccent = createBeveledShapeMesh(
        [
          [-0.07, -0.02],
          [0.07, -0.02],
          [0.055, 0.035],
          [-0.055, 0.035],
        ],
        0.04,
        0.008,
        makeGoldMat(op)
      );
      addMesh(
        g,
        collarAccent,
        key,
        [side * 0.19, 0.225, 0.055],
        [0.25, side * 0.25, -side * 0.24]
      );

      // Lateral rib gold vents
      const ribVent = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.16, 0.12),
        makeGoldMat(op)
      );
      addMesh(g, ribVent, key, [side * 0.295, -0.08, 0.02], [0, 0, side * 0.2]);
    }

    // Multi-layer Circular Mark VII Arc Reactor RT Unit
    const rtSocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.122, 0.045, 28),
      makeGunmetalMat(op)
    );
    addMesh(g, rtSocket, key, [0, 0.035, 0.188], [Math.PI * 0.5, 0, 0]);

    const rtBezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.018, 12, 32),
      makeSilverMat(op)
    );
    addMesh(g, rtBezel, key, [0, 0.035, 0.212]);

    const rtGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.078, 0.016, 12, 28),
      makeArcEmissiveMat(false)
    );
    addMesh(g, rtGlowRing, key, [0, 0.035, 0.215]);

    const rtCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.022, 20),
      makeArcEmissiveMat(true)
    );
    addMesh(g, rtCore, key, [0, 0.035, 0.216], [Math.PI * 0.5, 0, 0]);

    // 8 mini electromagnetic coil latches around Arc Reactor
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const coil = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.028, 0.018),
        makeGoldMat(op)
      );
      addMesh(
        g,
        coil,
        key,
        [Math.cos(ang) * 0.088, 0.035 + Math.sin(ang) * 0.088, 0.22],
        [0, 0, ang - Math.PI * 0.5]
      );
    }

    root.add(g);
    registerPart(
      key,
      'Giáp ngực & Lò Arc Reactor',
      g,
      new THREE.Vector3(0, 0.18, 0.92),
      PALETTE.crimson
    );
  }

  // =========================================================================
  // 3. BACK JETPACK & AERODYNAMIC FLIGHT FLAPS (Cánh bay & Động cơ lưng)
  // =========================================================================
  {
    const key = 'back_jetpack';
    const g = new THREE.Group();
    g.position.set(0, 0.47, -0.2);

    // Armored dorsal spine segments
    for (let i = 0; i < 5; i++) {
      const seg = createBeveledShapeMesh(
        [
          [-0.085 + i * 0.007, -0.032],
          [0.085 - i * 0.007, -0.032],
          [0.072 - i * 0.006, 0.032],
          [-0.072 + i * 0.006, 0.032],
        ],
        0.06,
        0.01,
        i % 2 === 0 ? makeCrimsonMat(op) : makeSilverMat(op)
      );
      addMesh(g, seg, key, [0, 0.16 - i * 0.088, -0.015], [0.1, 0, 0]);
    }

    // Twin swept-back aerodynamic flight stabilizer flaps + thruster vents
    for (const side of [-1, 1]) {
      const flap = createBeveledShapeMesh(
        [
          [0, -0.14],
          [side * 0.26, -0.09],
          [side * 0.34, 0.16],
          [side * 0.11, 0.21],
          [0, 0.12],
        ],
        0.042,
        0.012,
        makeCrimsonMat(op)
      );
      addMesh(
        g,
        flap,
        key,
        [side * 0.12, 0.04, -0.065],
        [-0.14, -side * 0.36, -side * 0.08],
        [1, 1, 1],
        true
      );

      // Gold hinge strut
      const hinge = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.04, 0.045),
        makeGoldMat(op)
      );
      addMesh(g, hinge, key, [side * 0.12, 0.08, -0.03], [0, -side * 0.28, 0]);

      // Back thruster vent glow
      const thrusterHousing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.042, 0.07, 16),
        makeGunmetalMat(op)
      );
      addMesh(g, thrusterHousing, key, [side * 0.14, -0.09, -0.055], [0.35, 0, 0]);

      const thrusterGlow = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.036, 0.02, 16),
        makeArcEmissiveMat(false)
      );
      addMesh(g, thrusterGlow, key, [side * 0.14, -0.115, -0.07], [0.35, 0, 0]);
    }

    root.add(g);
    registerPart(
      key,
      'Cánh bay & Động cơ lưng',
      g,
      new THREE.Vector3(0, 0.28, -1.12),
      PALETTE.crimson
    );
  }

  // =========================================================================
  // 4. ABDOMEN & PELVIS CORE (Giáp bụng & Khung hông)
  // =========================================================================
  {
    const key = 'abdomen_waist';
    const g = new THREE.Group();
    g.position.set(0, 0.04, 0);

    // Tapered mechanical core column
    const waistCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.2, 0.36, 16),
      makeGunmetalMat(op)
    );
    addMesh(g, waistCore, key, [0, 0.05, -0.01], [0, 0, 0], [1.08, 1, 0.72]);

    // 3 segmented crimson/gold abdominal armor plates
    for (let i = 0; i < 3; i++) {
      const w = 0.185 - i * 0.015;
      const abPlate = createBeveledShapeMesh(
        [
          [-w, 0.032],
          [w, 0.032],
          [w * 0.86, -0.032],
          [0, -0.048],
          [-w * 0.86, -0.032],
        ],
        0.045,
        0.009,
        i === 1 ? makeGoldMat(op) : makeCrimsonMat(op)
      );
      addMesh(g, abPlate, key, [0, 0.175 - i * 0.088, 0.145], [0.06, 0, 0]);
    }

    // Sculpted Pelvis & Hip Belt Armor
    const pelvisFront = createBeveledShapeMesh(
      [
        [-0.25, 0.085],
        [0.25, 0.085],
        [0.22, -0.015],
        [0.095, -0.145],
        [-0.095, -0.145],
        [-0.22, -0.015],
      ],
      0.22,
      0.018,
      makeCrimsonMat(op)
    );
    addMesh(g, pelvisFront, key, [0, -0.145, 0.01], [0, 0, 0], [1, 1, 1], true);

    // Gold waist trim belt plates
    for (const side of [-1, 1]) {
      const hipPod = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.11, 0.16),
        makeGoldMat(op)
      );
      addMesh(g, hipPod, key, [side * 0.245, -0.085, 0.01], [0, 0, -side * 0.14]);

      // Hip ball joint socket
      const hipJoint = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 16, 14),
        makeGunmetalMat(op)
      );
      addMesh(g, hipJoint, key, [side * 0.165, -0.205, 0]);
    }

    root.add(g);
    registerPart(
      key,
      'Giáp bụng & Khung hông',
      g,
      new THREE.Vector3(0, -0.05, 0.55),
      PALETTE.crimson
    );
  }

  // =========================================================================
  // 5 & 6. LEFT & RIGHT SHOULDER PAULDRONS (Giáp vai trái & phải)
  // =========================================================================
  for (const side of [-1, 1] as const) {
    const key = side === -1 ? 'shoulder_left' : 'shoulder_right';
    const label = side === -1 ? 'Giáp vai trái (L-Pauldron)' : 'Giáp vai phải (R-Pauldron)';
    const g = new THREE.Group();
    g.position.set(side * 0.43, 0.61, 0.0);

    // Internal rotary shoulder joint
    const joint = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 18, 16),
      makeGunmetalMat(op)
    );
    addMesh(g, joint, key, [-side * 0.03, -0.02, 0]);

    // Sculpted curved crimson outer pauldron shell
    const pauldronDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
      makeCrimsonMat(op)
    );
    addMesh(
      g,
      pauldronDome,
      key,
      [side * 0.02, 0.03, 0],
      [0, 0, -side * 0.65],
      [1.08, 0.92, 1.15],
      true
    );

    // Angular layered upper shoulder guard plate
    const upperBlade = createBeveledShapeMesh(
      [
        [-0.08, -0.08],
        [0.08, -0.08],
        [0.11, 0.08],
        [-0.11, 0.08],
      ],
      0.045,
      0.012,
      makeGoldMat(op)
    );
    addMesh(
      g,
      upperBlade,
      key,
      [side * 0.065, 0.09, 0],
      [0, Math.PI * 0.5, -side * 0.35]
    );

    // Silver micro-ordnance shoulder cap
    const podCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.05, 0.11),
      makeSilverMat(op)
    );
    addMesh(g, podCap, key, [side * 0.01, 0.12, -0.02], [0, 0, -side * 0.2]);

    root.add(g);
    registerPart(
      key,
      label,
      g,
      new THREE.Vector3(side * 0.98, 0.45, 0.05),
      PALETTE.crimson
    );
  }

  // =========================================================================
  // 7 & 8. LEFT & RIGHT ARMS & REPULSOR GAUNTLETS (Tay trái & phải)
  // =========================================================================
  for (const side of [-1, 1] as const) {
    const key = side === -1 ? 'arm_left' : 'arm_right';
    const label = side === -1 ? 'Cánh tay trái & Repulsor' : 'Cánh tay phải & Repulsor';
    const g = new THREE.Group();
    g.position.set(side * 0.49, 0.24, 0.02);
    g.rotation.z = side * 0.1;

    // Gold-titanium armored bicep
    const bicep = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.082, 0.32, 16),
      makeGoldMat(op)
    );
    addMesh(g, bicep, key, [0, 0.16, 0], [0, 0, 0], [1, 1, 1.08], true);

    // Outer crimson bicep armor strip
    const bicepPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.24, 0.11),
      makeCrimsonMat(op)
    );
    addMesh(g, bicepPlate, key, [side * 0.078, 0.16, 0]);

    // Mechanical elbow joint & guard
    const elbowJoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 16, 14),
      makeGunmetalMat(op)
    );
    addMesh(g, elbowJoint, key, [0, -0.02, -0.01]);

    const elbowCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12),
      makeSilverMat(op)
    );
    addMesh(g, elbowCap, key, [0, -0.02, -0.065], [Math.PI * 0.5, 0, 0]);

    // Forearm gauntlet (slightly angled forward in ready stance)
    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(0, -0.04, 0);
    forearmGroup.rotation.x = -0.22;

    const gauntlet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.098, 0.072, 0.34, 16),
      makeCrimsonMat(op)
    );
    addMesh(forearmGroup, gauntlet, key, [0, -0.17, 0], [0, 0, 0], [1.06, 1, 1.12], true);

    // Gold wrist cuff & outer gauntlet stabilizer fin
    const wristCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.075, 0.06, 16),
      makeGoldMat(op)
    );
    addMesh(forearmGroup, wristCuff, key, [0, -0.32, 0]);

    const armFin = createBeveledShapeMesh(
      [
        [-0.02, -0.12],
        [0.035, -0.08],
        [0.045, 0.1],
        [-0.02, 0.12],
      ],
      0.022,
      0.006,
      makeSilverMat(op)
    );
    addMesh(
      forearmGroup,
      armFin,
      key,
      [side * 0.105, -0.16, -0.01],
      [0, side > 0 ? 0 : Math.PI, 0]
    );

    // Articulated armored hand & glowing palm repulsor
    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.115, 0.055),
      makeCrimsonMat(op)
    );
    addMesh(forearmGroup, palm, key, [0, -0.405, 0.01], [0, side * 0.25, 0]);

    const repulsorBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.016, 16),
      makeSilverMat(op)
    );
    addMesh(
      forearmGroup,
      repulsorBezel,
      key,
      [-side * 0.028, -0.405, 0.022],
      [0, 0, Math.PI * 0.5]
    );

    const repulsorGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.022, 16),
      makeArcEmissiveMat(true)
    );
    addMesh(
      forearmGroup,
      repulsorGlow,
      key,
      [-side * 0.033, -0.405, 0.022],
      [0, 0, Math.PI * 0.5]
    );

    // Armored fingers cluster
    const fingers = new THREE.Mesh(
      new THREE.BoxGeometry(0.082, 0.075, 0.042),
      makeGoldMat(op)
    );
    addMesh(forearmGroup, fingers, key, [-side * 0.008, -0.485, 0.022], [0.22, 0, 0]);

    g.add(forearmGroup);
    root.add(g);
    registerPart(
      key,
      label,
      g,
      new THREE.Vector3(side * 1.32, 0.05, 0.28),
      PALETTE.crimson
    );
  }

  // =========================================================================
  // 9 & 10. LEFT & RIGHT THIGHS & KNEE GUARDS (Giáp đùi & đầu gối)
  // =========================================================================
  for (const side of [-1, 1] as const) {
    const key = side === -1 ? 'thigh_left' : 'thigh_right';
    const label = side === -1 ? 'Giáp đùi trái (L-Thigh)' : 'Giáp đùi phải (R-Thigh)';
    const g = new THREE.Group();
    g.position.set(side * 0.185, -0.37, 0);
    g.rotation.z = side * 0.045;

    // Gold-titanium main sculpted thigh column
    const thighCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.132, 0.104, 0.44, 18),
      makeGoldMat(op)
    );
    addMesh(g, thighCore, key, [0, 0, 0], [0, 0, 0], [1.04, 1, 1.12], true);

    // Crimson outer & front thigh armor plates
    const outerPlate = createBeveledShapeMesh(
      [
        [-0.075, -0.17],
        [0.075, -0.15],
        [0.095, 0.17],
        [-0.085, 0.19],
      ],
      0.05,
      0.012,
      makeCrimsonMat(op)
    );
    addMesh(g, outerPlate, key, [side * 0.108, 0.01, 0], [0, Math.PI * 0.5, 0]);

    const frontTrim = createBeveledShapeMesh(
      [
        [-0.068, -0.16],
        [0.068, -0.16],
        [0.082, 0.15],
        [0, 0.19],
        [-0.082, 0.15],
      ],
      0.036,
      0.01,
      makeDarkCrimsonMat(op)
    );
    addMesh(g, frontTrim, key, [0, 0.01, 0.125]);

    // Mechanical knee joint & sculpted knee shield
    const kneeJoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.096, 16, 14),
      makeGunmetalMat(op)
    );
    addMesh(g, kneeJoint, key, [0, -0.24, -0.01]);

    const kneeShield = createBeveledShapeMesh(
      [
        [-0.072, -0.075],
        [0.072, -0.075],
        [0.088, 0.035],
        [0, 0.095],
        [-0.088, 0.035],
      ],
      0.048,
      0.012,
      makeCrimsonMat(op)
    );
    addMesh(g, kneeShield, key, [0, -0.235, 0.105], [0.12, 0, 0], [1, 1, 1], true);

    root.add(g);
    registerPart(
      key,
      label,
      g,
      new THREE.Vector3(side * 0.72, -0.28, 0.35),
      PALETTE.gold
    );
  }

  // =========================================================================
  // 11 & 12. LEFT & RIGHT GREAVES & FLIGHT BOOTS (Ống chân & Giày phản lực)
  // =========================================================================
  for (const side of [-1, 1] as const) {
    const key = side === -1 ? 'boot_left' : 'boot_right';
    const label = side === -1 ? 'Giày phản lực trái (L-Boot)' : 'Giày phản lực phải (R-Boot)';
    const g = new THREE.Group();
    g.position.set(side * 0.21, -0.89, 0.01);
    g.rotation.y = side * 0.08;

    // Crimson sculpted shin greave
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.084, 0.44, 18),
      makeCrimsonMat(op)
    );
    addMesh(g, shin, key, [0, 0.06, 0], [0, 0, 0], [1.02, 1, 1.12], true);

    // Front shin armor ridge
    const shinRidge = createBeveledShapeMesh(
      [
        [-0.052, -0.19],
        [0.052, -0.19],
        [0.075, 0.18],
        [0, 0.22],
        [-0.075, 0.18],
      ],
      0.044,
      0.011,
      makeCrimsonMat(op)
    );
    addMesh(g, shinRidge, key, [0, 0.06, 0.098], [-0.04, 0, 0]);

    // Gold calf trim & silver ankle hydraulics
    const calfTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.22, 0.06),
      makeGoldMat(op)
    );
    addMesh(g, calfTrim, key, [0, 0.1, -0.095], [0.14, 0, 0]);

    for (const aSide of [-1, 1]) {
      const anklePiston = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.14, 10),
        makeSilverMat(op)
      );
      addMesh(g, anklePiston, key, [aSide * 0.078, -0.14, -0.02]);
    }

    // Heavy armored Mark VII Boot + Toe Cap + Heel Stabilizer
    const footMain = createBeveledShapeMesh(
      [
        [-0.092, -0.06],
        [0.092, -0.06],
        [0.078, 0.045],
        [-0.078, 0.045],
      ],
      0.27,
      0.016,
      makeCrimsonMat(op)
    );
    addMesh(g, footMain, key, [0, -0.2, 0.055], [0, 0, 0], [1, 1, 1], true);

    const toeGuard = new THREE.Mesh(
      new THREE.BoxGeometry(0.145, 0.065, 0.11),
      makeGoldMat(op)
    );
    addMesh(g, toeGuard, key, [0, -0.21, 0.165], [0.16, 0, 0]);

    // Glowing cyan boot flight thruster sole
    const soleGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.06, 0.02, 18),
      makeArcEmissiveMat(true)
    );
    addMesh(g, soleGlow, key, [0, -0.268, 0.04]);

    root.add(g);
    registerPart(
      key,
      label,
      g,
      new THREE.Vector3(side * 0.85, -0.72, 0.22),
      PALETTE.crimson
    );
  }

  return [];
}
