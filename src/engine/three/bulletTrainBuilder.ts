import * as THREE from 'three';
import type { SceneObject, TrainSimulationState } from '../../types/scene';
import { clamp } from '../../utils/math';
import { getTrainTextures, type TrainTextureSet } from './trainProceduralTextures';

export type RegisterTrainPartFn = (
  key: string,
  label: string,
  node: THREE.Object3D,
  explodeVec: THREE.Vector3,
  defaultColorHex: string
) => void;

export const DEFAULT_TRAIN_STATE: TrainSimulationState = {
  running: true,
  speedLevel: 2,
  direction: 1,
  doorsOpen: false,
  pantographRaised: true,
  headlightsOn: true,
};

export const TRAIN_SPEED_KMH: Record<1 | 2 | 3, number> = {
  1: 80,
  2: 180,
  3: 320,
};

interface TrainPhysicsRuntime {
  currentVel: number;
  wheelAngle: number;
  trackScroll: number;
  fanAngle: number;
  doorProgress: number;
  pantoProgress: number;
}

function signedPow(val: number, exp: number): number {
  return Math.sign(val) * Math.pow(Math.abs(val), exp);
}

function tagNativeMesh(mesh: THREE.Mesh): THREE.Mesh {
  mesh.userData.role = 'importedNative';
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const std = mat as THREE.MeshStandardMaterial | undefined;
  if (std?.color) mesh.userData.origColor = std.color.clone();
  if (std && typeof std.metalness === 'number') mesh.userData.origMetalness = std.metalness;
  if (std && typeof std.roughness === 'number') mesh.userData.origRoughness = std.roughness;
  if (mat && typeof mat.opacity === 'number') mesh.userData.origOpacity = mat.opacity;
  if (std?.emissive) {
    mesh.userData.origEmissive = std.emissive.clone();
    mesh.userData.origEmissiveIntensity = std.emissiveIntensity ?? 0;
  }
  if (std && (std.map || std.bumpMap || std.roughnessMap || std.emissiveMap)) {
    mesh.userData.sharedTemplateTextures = true;
  }
  return mesh;
}

function makeMesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  return tagNativeMesh(m);
}

// ============================================================================
// NEXT-GEN SHINKANSEN E8 / N700S SCULPTED PARAMETRIC GEOMETRY GENERATORS
// ============================================================================

/**
 * Evaluates the "Aero Double-Wing" Shinkansen E5/N700S duckbill nose envelope at t ∈ [0, 1].
 * Seamless flush transition from Car 1/2 curved tumblehome fuselage at t = 0 into low-drag nose tip.
 */
function evalNoseEnvelope(t: number, baseHalfW: number, baseH: number) {
  // Sleek S-curve aerodynamic roof line: proud cockpit canopy crest -> sweeping duckbill hood
  const topCurve =
    t < 0.42
      ? 1 - 0.30 * Math.pow(t / 0.42, 1.65)
      : 0.70 - 0.61 * Math.pow((t - 0.42) / 0.58, 1.24);
  const bottomCurve = 0.08 * Math.pow(t, 2.35);
  const topY = Math.max(bottomCurve + 0.024, baseH * topCurve);
  const bottomY = baseH * bottomCurve;
  const halfW = baseHalfW * Math.pow(Math.max(0.0001, 1 - Math.pow(t, 1.56)), 0.54);
  const exp = THREE.MathUtils.lerp(0.60, 0.96, t);
  return { topY, bottomY, halfW, exp };
}

/**
 * Generates the sculpted "Aero Double-Wing" Shinkansen nose or tail with subtle compound-curved
 * aerodynamic cheek fenders (N700S/E5 signature ridge) and smooth normals/UVs.
 */
function createLoftedNoseGeometry(
  length: number,
  baseHalfW: number,
  baseH: number,
  directionSign: 1 | -1
): THREE.BufferGeometry {
  const stations = 30;
  const radialSegs = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const x = directionSign * t * length;
    const { topY, bottomY, halfW, exp } = evalNoseEnvelope(t, baseHalfW, baseH);
    const midY = (topY + bottomY) * 0.5;
    const halfH = Math.max(0.008, (topY - bottomY) * 0.5);

    // Aero Double-Wing sculpted cheek prominence along mid-nose (t ∈ [0.22, 0.85])
    const wingWave = Math.sin(clamp((t - 0.14) / 0.78, 0, 1) * Math.PI);

    for (let j = 0; j <= radialSegs; j++) {
      const vFrac = j / radialSegs;
      const theta = vFrac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Authentic Shinkansen tumblehome + sculpted upper-cheek aero fender ridge
      const tumble = sinT > 0 ? 1 - 0.15 * sinT * sinT : 1 - 0.09 * sinT * sinT;
      const absCos = Math.abs(cosT);
      const cheekBoost =
        sinT > 0.05 && sinT < 0.72
          ? wingWave * 0.024 * Math.sin(((sinT - 0.05) / 0.67) * Math.PI) * absCos
          : 0;
      // Subtle concave center hood trough along top centerline in front of canopy
      const hoodChannel =
        t > 0.44 && t < 0.9 && sinT > 0.82
          ? -0.014 * Math.sin(((t - 0.44) / 0.46) * Math.PI) * Math.pow(sinT, 4)
          : 0;

      const z = (halfW * tumble + cheekBoost) * signedPow(cosT, exp);
      const y = midY + halfH * signedPow(sinT, exp) + cheekBoost * 0.55 + hoodChannel;

      positions.push(x, y, z);
      const uvV = clamp(1 - y / baseH, 0.02, 0.98);
      uvs.push(t * 0.58, uvV);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = i * stride + (j + 1);
      const d = (i + 1) * stride + (j + 1);
      if (directionSign === 1) {
        indices.push(a, b, d, a, d, c);
      } else {
        indices.push(a, d, b, a, c, d);
      }
    }
  }

  const tipCenterIdx = positions.length / 3;
  const tipEnv = evalNoseEnvelope(1, baseHalfW, baseH);
  positions.push(directionSign * (length + 0.014), (tipEnv.topY + tipEnv.bottomY) * 0.5, 0);
  uvs.push(0.58, 0.72);
  const lastRingStart = stations * stride;
  for (let j = 0; j < radialSegs; j++) {
    const p1 = lastRingStart + j;
    const p2 = lastRingStart + j + 1;
    if (directionSign === 1) {
      indices.push(p1, tipCenterIdx, p2);
    } else {
      indices.push(p1, p2, tipCenterIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a flush sculpted wrap-around smoked-glass cockpit windshield canopy
 * with subtle fighter-jet aerodynamic bubble lift over the driver cockpit.
 */
function createCurvedCanopyGeometry(
  length: number,
  baseHalfW: number,
  baseH: number,
  directionSign: 1 | -1
): THREE.BufferGeometry {
  const tStart = 0.05;
  const tEnd = 0.45;
  const uSegs = 16;
  const vSegs = 20;
  const thetaStart = Math.PI * 0.14;
  const thetaEnd = Math.PI * 0.86;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= uSegs; i++) {
    const uFrac = i / uSegs;
    const t = THREE.MathUtils.lerp(tStart, tEnd, uFrac);
    const x = directionSign * t * length;
    const { topY, bottomY, halfW, exp } = evalNoseEnvelope(t, baseHalfW, baseH);
    const midY = (topY + bottomY) * 0.5;
    const halfH = Math.max(0.01, (topY - bottomY) * 0.5);
    const bubbleLift = 0.011 + 0.014 * Math.sin(uFrac * Math.PI);

    for (let j = 0; j <= vSegs; j++) {
      const vFrac = j / vSegs;
      const theta = THREE.MathUtils.lerp(thetaStart, thetaEnd, vFrac);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const tumble = 1 - 0.15 * sinT * sinT;
      const z = (halfW * tumble + bubbleLift * 0.85) * signedPow(cosT, exp);
      const y = midY + (halfH + bubbleLift) * signedPow(sinT, exp);
      positions.push(x, y, z);
      uvs.push(uFrac, vFrac);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = i * stride + (j + 1);
      const d = (i + 1) * stride + (j + 1);
      if (directionSign === 1) {
        indices.push(a, b, d, a, d, c);
      } else {
        indices.push(a, d, b, a, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a continuous smooth arched aerodynamic roof fairing matching the tumblehome shoulders.
 */
function createArchedRoofGeometry(length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.432, -0.025);
  shape.quadraticCurveTo(-0.425, 0.045, -0.34, 0.105);
  shape.quadraticCurveTo(-0.18, 0.148, 0, 0.152);
  shape.quadraticCurveTo(0.18, 0.148, 0.34, 0.105);
  shape.quadraticCurveTo(0.425, 0.045, 0.432, -0.025);
  shape.lineTo(0.372, -0.025);
  shape.quadraticCurveTo(0.28, 0.088, 0, 0.098);
  shape.quadraticCurveTo(-0.28, 0.088, -0.372, -0.025);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 3,
    curveSegments: 20,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a compound-curved lower fuselage body-side skirt with belly tuck-in.
 */
function createCurvedSkirtGeometry(length: number, sideSign: 1 | -1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-sideSign * 0.022, -0.19);
  s.quadraticCurveTo(sideSign * 0.032, -0.09, sideSign * 0.036, 0.02);
  s.quadraticCurveTo(sideSign * 0.034, 0.085, sideSign * 0.022, 0.125);
  s.lineTo(-sideSign * 0.018, 0.125);
  s.quadraticCurveTo(-sideSign * 0.014, -0.04, -sideSign * 0.048, -0.19);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved upper cantrail shoulder seamlessly uniting window band and arched roof.
 */
function createCurvedCantrailGeometry(length: number, sideSign: 1 | -1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(sideSign * 0.018, -0.055);
  s.quadraticCurveTo(sideSign * 0.012, 0.015, -sideSign * 0.012, 0.068);
  s.lineTo(-sideSign * 0.044, 0.062);
  s.quadraticCurveTo(-sideSign * 0.024, 0.005, -sideSign * 0.02, -0.055);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek low-noise Shinkansen T-Wing aerodynamic pantograph collector airfoil.
 */
function createAirfoilWingGeometry(span = 0.54): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.072, 0);
  s.quadraticCurveTo(-0.025, 0.024, 0.072, 0);
  s.quadraticCurveTo(-0.025, -0.014, -0.072, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -span * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic stepped machined railway steel wheel via LatheGeometry.
 */
function createMachinedWheelGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.028, -0.032),
    new THREE.Vector2(0.056, -0.032),
    new THREE.Vector2(0.064, -0.022),
    new THREE.Vector2(0.106, -0.018),
    new THREE.Vector2(0.118, -0.028),
    new THREE.Vector2(0.135, -0.028),
    new THREE.Vector2(0.139, 0.018),
    new THREE.Vector2(0.158, 0.026),
    new THREE.Vector2(0.156, 0.036),
    new THREE.Vector2(0.116, 0.032),
    new THREE.Vector2(0.102, 0.018),
    new THREE.Vector2(0.062, 0.02),
    new THREE.Vector2(0.056, 0.032),
    new THREE.Vector2(0.028, 0.032),
  ];
  const geo = new THREE.LatheGeometry(pts, 30);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a genuine 3D helical suspension coil spring via TubeGeometry.
 */
function createHelicalSpringGeometry(
  radius = 0.034,
  height = 0.115,
  turns = 3.5,
  wireR = 0.0075
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(ang) * radius, (t - 0.5) * height, Math.sin(ang) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 36, wireR, 7, false);
}

/**
 * Generates a ribbed porcelain high-voltage ceramic insulator stack via LatheGeometry.
 */
function createRibbedInsulatorGeometry(height = 0.095, rMax = 0.032): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.002, 0)];
  const ribs = 4;
  for (let i = 0; i < ribs; i++) {
    const y0 = (i / ribs) * height;
    const yMid = ((i + 0.5) / ribs) * height;
    const y1 = ((i + 1) / ribs) * height;
    pts.push(new THREE.Vector2(rMax * 0.55, y0));
    pts.push(new THREE.Vector2(rMax, yMid));
    pts.push(new THREE.Vector2(rMax * 0.58, y1));
  }
  pts.push(new THREE.Vector2(0.002, height));
  return new THREE.LatheGeometry(pts, 14);
}

/**
 * Generates a trapezoidal crushed-granite railway ballast embankment prism along X.
 */
function createBallastPrismGeometry(length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.84, 0);
  shape.lineTo(-0.60, 0.044);
  shape.lineTo(0.60, 0.044);
  shape.lineTo(0.84, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek prestressed precast concrete Shinkansen viaduct deck slab with beveled edge girders
 * and low-profile noise-curb lips (kept low so bogies & spinning wheels stay 100% visible!).
 */
function createViaductDeckGeometry(length: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-1.12, 0.055);
  s.lineTo(-1.02, 0.055);
  s.lineTo(-0.98, 0.002);
  s.lineTo(0.98, 0.002);
  s.lineTo(1.02, 0.055);
  s.lineTo(1.12, 0.055);
  s.lineTo(1.12, -0.05);
  s.lineTo(0.95, -0.14);
  s.lineTo(-0.95, -0.14);
  s.lineTo(-1.12, -0.05);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an authentic Vignoles I-beam steel railway rail profile along X.
 */
function createSteelRailGeometry(length: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.024, 0);
  s.lineTo(0.024, 0);
  s.lineTo(0.024, 0.009);
  s.lineTo(0.008, 0.015);
  s.lineTo(0.008, 0.036);
  s.lineTo(0.017, 0.041);
  s.lineTo(0.017, 0.052);
  s.quadraticCurveTo(0, 0.056, -0.017, 0.052);
  s.lineTo(-0.017, 0.041);
  s.lineTo(-0.008, 0.036);
  s.lineTo(-0.008, 0.015);
  s.lineTo(-0.024, 0.009);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic gooseneck forged-steel railway bogie sideframe casting.
 */
function createBogieSideframeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.49, -0.02);
  s.lineTo(-0.49, 0.075);
  s.lineTo(-0.22, 0.075);
  s.quadraticCurveTo(-0.15, 0.075, -0.12, 0.02);
  s.lineTo(0.12, 0.02);
  s.quadraticCurveTo(0.15, 0.075, 0.22, 0.075);
  s.lineTo(0.49, 0.075);
  s.lineTo(0.49, -0.02);
  s.lineTo(0.24, -0.02);
  s.lineTo(0.16, -0.065);
  s.lineTo(-0.16, -0.065);
  s.lineTo(-0.24, -0.02);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.026);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an ultra-detailed motorized Shinkansen bogie with forged gooseneck sideframes,
 * 3D helical coil springs, primary hydraulic dampers, ribbed pneumatic air bellows,
 * yaw dampers, machined flanged wheels, cross-drilled brake rotors, and red 4-piston calipers.
 */
function createBogieGroup(
  centerX: number,
  withMagneticBrake: boolean,
  tex: TrainTextureSet,
  sharedWheelGeo: THREE.BufferGeometry,
  sharedSpringGeo: THREE.BufferGeometry,
  sharedSideframeGeo: THREE.BufferGeometry
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(centerX, 0.235, 0);

  const forgedSteel = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.88,
    roughness: 0.34,
    bumpMap: tex.metalBump,
    bumpScale: 0.008,
    roughnessMap: tex.metalRoughness,
  });
  const darkCast = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.86,
    roughness: 0.30,
    bumpMap: tex.metalBump,
    bumpScale: 0.006,
  });
  const machinedWheelMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.95,
    roughness: 0.16,
    bumpMap: tex.metalBump,
    bumpScale: 0.004,
  });
  const chromeRodMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    metalness: 0.98,
    roughness: 0.07,
  });
  const springMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    metalness: 0.78,
    roughness: 0.26,
  });
  const caliperRedMat = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    metalness: 0.65,
    roughness: 0.26,
  });
  const damperBlueMat = new THREE.MeshStandardMaterial({
    color: '#0369a1',
    metalness: 0.74,
    roughness: 0.28,
  });
  const rubberBellowsMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    metalness: 0.14,
    roughness: 0.84,
  });
  const motorMat = new THREE.MeshStandardMaterial({
    color: '#0c4a6e',
    metalness: 0.84,
    roughness: 0.25,
    emissive: '#00e5ff',
    emissiveIntensity: 0.22,
    bumpMap: tex.metalBump,
    bumpScale: 0.008,
  });

  // Twin forged gooseneck sideframes + full primary & secondary suspension stack
  for (const sz of [-0.355, 0.355]) {
    g.add(makeMesh(sharedSideframeGeo, forgedSteel, [0, 0.03, sz]));

    // Ribbed pneumatic secondary air-spring bellows
    g.add(makeMesh(new THREE.CylinderGeometry(0.088, 0.094, 0.038, 18), darkCast, [0, 0.115, sz * 0.92]));
    g.add(makeMesh(new THREE.TorusGeometry(0.084, 0.022, 10, 20), rubberBellowsMat, [0, 0.145, sz * 0.92], [Math.PI * 0.5, 0, 0]));
    g.add(makeMesh(new THREE.TorusGeometry(0.082, 0.022, 10, 20), rubberBellowsMat, [0, 0.176, sz * 0.92], [Math.PI * 0.5, 0, 0]));
    g.add(makeMesh(new THREE.CylinderGeometry(0.086, 0.086, 0.018, 18), forgedSteel, [0, 0.198, sz * 0.92]));

    // Horizontal hydraulic yaw damper with chrome piston rod
    g.add(makeMesh(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 10), caliperRedMat, [-0.08, 0.095, sz * 1.1], [0, 0, Math.PI * 0.5]));
    g.add(makeMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 8), chromeRodMat, [0.1, 0.095, sz * 1.1], [0, 0, Math.PI * 0.5]));

    // Primary helical springs + vertical hydraulic shock dampers + axlebox journal caps
    for (const sx of [-0.32, 0.32]) {
      g.add(makeMesh(sharedSpringGeo, springMat, [sx, 0.055, sz]));
      // Primary vertical hydraulic shock damper beside coil spring
      g.add(makeMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.09, 8), damperBlueMat, [sx + (sx > 0 ? 0.055 : -0.055), 0.045, sz * 1.07]));
      g.add(makeMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8), chromeRodMat, [sx + (sx > 0 ? 0.055 : -0.055), 0.095, sz * 1.07]));
      // Axlebox casting + bolted bronze/steel grounding brush cap
      g.add(makeMesh(new THREE.BoxGeometry(0.115, 0.105, 0.075), darkCast, [sx, -0.005, sz * 1.02]));
      g.add(makeMesh(new THREE.CylinderGeometry(0.036, 0.036, 0.032, 14), forgedSteel, [sx, -0.005, sz * 1.13], [Math.PI * 0.5, 0, 0]));
      g.add(makeMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.015, 10), springMat, [sx, -0.005, sz * 1.175], [Math.PI * 0.5, 0, 0]));
    }
  }

  // Central bolster beam, traction tie-rods & dual induction traction gearboxes
  g.add(makeMesh(new THREE.BoxGeometry(0.24, 0.095, 0.72), forgedSteel, [0, 0.045, 0]));
  for (const mx of [-0.14, 0.14]) {
    g.add(makeMesh(new THREE.CylinderGeometry(0.075, 0.075, 0.36, 16), motorMat, [mx, 0.01, 0], [Math.PI * 0.5, 0, 0]));
  }

  // Eddy-current magnetic track brake shoes between wheelsets
  if (withMagneticBrake) {
    for (const sz of [-0.27, 0.27]) {
      const magShoe = makeMesh(
        new THREE.BoxGeometry(0.32, 0.042, 0.052),
        new THREE.MeshStandardMaterial({
          color: '#334155',
          metalness: 0.85,
          roughness: 0.3,
          emissive: '#ff3b30',
          emissiveIntensity: 0.08,
        }),
        [0, -0.102, sz]
      );
      magShoe.userData.trainAnim = 'brakeGlow';
      g.add(magShoe);
    }
  }

  // 2 Live Rotating Machined Wheelsets (4 flanged wheels + cross-drilled brake rotors + calipers)
  for (const ax of [-0.32, 0.32]) {
    const wheelset = new THREE.Group();
    wheelset.position.set(ax, 0.0, 0);
    wheelset.userData.trainAnim = 'wheelset';

    wheelset.add(
      makeMesh(new THREE.CylinderGeometry(0.031, 0.031, 0.74, 14), darkCast, [0, 0, 0], [Math.PI * 0.5, 0, 0])
    );

    for (const wz of [-0.27, 0.27]) {
      const wheelMesh = makeMesh(
        sharedWheelGeo,
        machinedWheelMat,
        [0, 0, wz],
        [0, wz > 0 ? Math.PI : 0, 0]
      );
      wheelset.add(wheelMesh);

      // 4 machined wheel-web balance studs (clear rotational feedback!)
      for (let sp = 0; sp < 4; sp++) {
        const ang = (sp / 4) * Math.PI * 2;
        wheelset.add(
          makeMesh(
            new THREE.CylinderGeometry(0.011, 0.011, 0.068, 8),
            darkCast,
            [Math.cos(ang) * 0.082, Math.sin(ang) * 0.082, wz],
            [Math.PI * 0.5, 0, 0]
          )
        );
      }

      // Cross-drilled ventilated steel brake rotor (glows cherry red under regenerative braking!)
      const disc = makeMesh(
        new THREE.CylinderGeometry(0.104, 0.104, 0.02, 24),
        new THREE.MeshStandardMaterial({
          map: tex.brakeRotorMap,
          color: '#cbd5e1',
          metalness: 0.9,
          roughness: 0.22,
          emissive: '#ff3b30',
          emissiveIntensity: 0,
        }),
        [0, 0, wz * 0.7],
        [Math.PI * 0.5, 0, 0]
      );
      disc.userData.trainAnim = 'brakeGlow';
      wheelset.add(disc);
    }

    // Fixed red 4-piston performance brake calipers around rotors
    for (const cz of [-0.19, 0.19]) {
      g.add(makeMesh(new THREE.BoxGeometry(0.075, 0.072, 0.052), caliperRedMat, [ax + (ax > 0 ? -0.075 : 0.075), 0.054, cz]));
    }

    g.add(wheelset);
  }

  return g;
}

/**
 * Builds sculpted ergonomic Shinkansen Gran-Class passenger seats with bolsters,
 * armrests, winged headrests, and glowing seatback infotainment touchscreens.
 */
function addSculptedSeatPair(
  parent: THREE.Group,
  x: number,
  seatMat: THREE.Material,
  frameMat: THREE.Material,
  headrestMat: THREE.Material,
  screenMat: THREE.Material,
  faceSign: 1 | -1
) {
  for (const sz of [-0.26, 0.26]) {
    parent.add(makeMesh(new THREE.CylinderGeometry(0.065, 0.085, 0.075, 10), frameMat, [x, 0.042, sz]));
    parent.add(makeMesh(new THREE.BoxGeometry(0.22, 0.052, 0.25), seatMat, [x, 0.105, sz]));
    parent.add(
      makeMesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.25, 10),
        seatMat,
        [x + faceSign * 0.11, 0.105, sz],
        [Math.PI * 0.5, 0, 0]
      )
    );
    parent.add(
      makeMesh(
        new THREE.BoxGeometry(0.056, 0.27, 0.235),
        seatMat,
        [x - faceSign * 0.095, 0.235, sz],
        [0, 0, faceSign * 0.18]
      )
    );
    // Seatback personal infotainment touchscreen + fold-down tray outline
    parent.add(
      makeMesh(
        new THREE.BoxGeometry(0.008, 0.072, 0.125),
        screenMat,
        [x - faceSign * 0.125, 0.275, sz],
        [0, 0, faceSign * 0.18]
      )
    );
    for (const bz of [-0.115, 0.115]) {
      parent.add(
        makeMesh(
          new THREE.BoxGeometry(0.045, 0.22, 0.028),
          seatMat,
          [x - faceSign * 0.078, 0.225, sz + bz],
          [0, 0, faceSign * 0.18]
        )
      );
      parent.add(makeMesh(new THREE.BoxGeometry(0.18, 0.02, 0.024), frameMat, [x - faceSign * 0.01, 0.175, sz + bz]));
    }
    parent.add(
      makeMesh(
        new THREE.BoxGeometry(0.046, 0.085, 0.19),
        headrestMat,
        [x - faceSign * 0.12, 0.365, sz],
        [0, 0, faceSign * 0.14]
      )
    );
  }
}

/**
 * Builds an automatic Scharfenberg nose coupler assembly (visible under the aerodynamic splitter).
 */
function addNoseCouplerAssembly(
  parent: THREE.Group,
  xTip: number,
  dirSign: 1 | -1,
  darkSteelMat: THREE.Material,
  chromeMat: THREE.Material,
  redMat: THREE.Material
) {
  const cx = dirSign * xTip;
  // Coupler drawbar housing
  parent.add(makeMesh(new THREE.BoxGeometry(0.24, 0.068, 0.13), darkSteelMat, [cx - dirSign * 0.1, 0.055, 0]));
  // Coupler mechanical locking cone & electric jumper box
  parent.add(makeMesh(new THREE.CylinderGeometry(0.036, 0.042, 0.08, 12), chromeMat, [cx + dirSign * 0.02, 0.055, 0], [0, 0, Math.PI * 0.5]));
  parent.add(makeMesh(new THREE.BoxGeometry(0.04, 0.036, 0.08), redMat, [cx + dirSign * 0.01, 0.095, 0]));
}

/**
 * Builds the museum-grade 17-part, multi-layer Mag-Rail E8 Shinkansen Bullet Train + Prestressed Viaduct.
 */
export function buildBulletTrainParts(
  root: THREE.Group,
  obj: SceneObject,
  registerPart: RegisterTrainPartFn,
  maxAnisotropy = 4
): void {
  const tex = getTrainTextures(maxAnisotropy);

  // Showroom Clearcoat Aerospace PBR Materials
  const hullLivery = new THREE.MeshPhysicalMaterial({
    map: tex.liveryMap,
    bumpMap: tex.liveryBump,
    bumpScale: 0.009,
    roughnessMap: tex.liveryRoughness,
    metalness: 0.36,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
  });

  const hullPearlWhite = new THREE.MeshPhysicalMaterial({
    color: '#f2f6fb',
    bumpMap: tex.liveryBump,
    bumpScale: 0.004,
    metalness: 0.30,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
  });

  const hullBrushedAlloy = new THREE.MeshPhysicalMaterial({
    color: '#a8b8cb',
    bumpMap: tex.metalBump,
    bumpScale: 0.007,
    roughnessMap: tex.metalRoughness,
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 0.48,
    clearcoatRoughness: 0.16,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    metalness: 0.98,
    roughness: 0.06,
  });

  const starkNavy = new THREE.MeshPhysicalMaterial({
    color: '#0a1b33',
    bumpMap: tex.metalBump,
    bumpScale: 0.004,
    metalness: 0.58,
    roughness: 0.2,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });

  const champagneGoldMat = new THREE.MeshPhysicalMaterial({
    color: '#d4a359',
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 0.8,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    map: tex.carbonMap,
    bumpMap: tex.carbonBump,
    bumpScale: 0.009,
    metalness: 0.44,
    roughness: 0.34,
  });

  const smokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#03101c',
    metalness: 0.14,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    emissive: '#00a8cc',
    emissiveIntensity: 0.05,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });

  const clearLensMat = new THREE.MeshPhysicalMaterial({
    color: '#e0f7ff',
    metalness: 0.05,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.35,
  });

  const cyanLedMat = new THREE.MeshStandardMaterial({
    color: '#e6faff',
    metalness: 0.15,
    roughness: 0.08,
    emissive: '#00e5ff',
    emissiveIntensity: 1.9,
  });

  const amberMarkerMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    metalness: 0.15,
    roughness: 0.1,
    emissive: '#f59e0b',
    emissiveIntensity: 2.0,
  });

  const emeraldDoorLedMat = new THREE.MeshStandardMaterial({
    color: '#d1fae5',
    metalness: 0.15,
    roughness: 0.1,
    emissive: '#10b981',
    emissiveIntensity: 1.6,
  });

  const warmStripMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    metalness: 0.1,
    roughness: 0.2,
    emissive: '#fde68a',
    emissiveIntensity: 1.25,
  });

  const amberCopperMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    metalness: 0.92,
    roughness: 0.2,
    bumpMap: tex.metalBump,
    bumpScale: 0.005,
    emissive: '#f59e0b',
    emissiveIntensity: 0.1,
  });

  const hvOrangeMat = new THREE.MeshStandardMaterial({
    color: '#ea580c',
    metalness: 0.48,
    roughness: 0.32,
    emissive: '#f97316',
    emissiveIntensity: 0.18,
  });

  const ceramicInsulatorMat = new THREE.MeshPhysicalMaterial({
    color: '#9a3412',
    metalness: 0.15,
    roughness: 0.14,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });

  const seatBlueMat = new THREE.MeshStandardMaterial({
    map: tex.seatFabricMap,
    color: '#c7d9f8',
    metalness: 0.08,
    roughness: 0.82,
  });

  const seatGoldMat = new THREE.MeshStandardMaterial({
    map: tex.seatFabricMap,
    color: '#d4a373',
    metalness: 0.12,
    roughness: 0.76,
  });

  const headrestMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    metalness: 0.05,
    roughness: 0.74,
  });

  const interiorDeckMat = new THREE.MeshStandardMaterial({
    map: tex.carbonMap,
    color: '#475569',
    metalness: 0.22,
    roughness: 0.62,
  });

  const consoleScreenMat = new THREE.MeshStandardMaterial({
    map: tex.consoleHudMap,
    emissiveMap: tex.consoleHudMap,
    emissive: '#ffffff',
    emissiveIntensity: 1.4,
    metalness: 0.1,
    roughness: 0.12,
  });

  const destinationSignMat = new THREE.MeshStandardMaterial({
    map: tex.destinationMap,
    emissiveMap: tex.destinationMap,
    emissive: '#ffffff',
    emissiveIntensity: 1.25,
    metalness: 0.12,
    roughness: 0.14,
  });

  const seatScreenMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    emissive: '#0284c7',
    emissiveIntensity: 0.55,
    metalness: 0.25,
    roughness: 0.15,
  });

  const upperBodyShakeParts: THREE.Object3D[] = [];
  const trackPart = (node: THREE.Object3D, vibrates = true) => {
    if (vibrates) upperBodyShakeParts.push(node);
    return node;
  };

  // Shared precision mechanical geometries
  const sharedWheelGeo = createMachinedWheelGeometry();
  const sharedSpringGeo = createHelicalSpringGeometry();
  const sharedSideframeGeo = createBogieSideframeGeometry();
  const sharedInsulatorGeo = createRibbedInsulatorGeometry();

  // =========================================================================
  // 1. AERO DOUBLE-WING SHINKANSEN NOSE, MATRIX HEADLIGHTS & SCHARFENBERG COUPLER
  // =========================================================================
  const noseGroup = new THREE.Group();
  noseGroup.position.set(2.38, 0.36, 0);

  const noseLen = 1.48;
  noseGroup.add(makeMesh(createLoftedNoseGeometry(noseLen, 0.445, 0.74, 1), hullLivery));
  noseGroup.add(makeMesh(createCurvedCanopyGeometry(noseLen, 0.445, 0.74, 1), smokedGlassMat));

  // Dual swept windshield wipers + A-pillar mullions + aerodynamic digital wing-mirror camera pods
  noseGroup.add(makeMesh(new THREE.BoxGeometry(0.28, 0.011, 0.014), carbonMat, [0.49, 0.61, 0.045], [0, 0.12, -0.44]));
  noseGroup.add(makeMesh(new THREE.BoxGeometry(0.24, 0.011, 0.014), carbonMat, [0.51, 0.595, -0.055], [0, -0.1, -0.44]));
  for (const sz of [-0.36, 0.36]) {
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.60, 0.022, 0.022), starkNavy, [0.34, 0.51, sz], [0, sz > 0 ? -0.18 : 0.18, -0.34]));
    // Aerodynamic digital rearview camera pod + Pitot-static airspeed probe
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.11, 0.028, 0.055), starkNavy, [0.22, 0.44, sz * 1.13]));
    noseGroup.add(makeMesh(new THREE.CylinderGeometry(0.004, 0.005, 0.09, 6), chromeMat, [0.88, 0.31, sz * 0.88], [0, 0, Math.PI * 0.5]));
  }
  // Roof-mounted twin ATC / 5G blade sharkfin antennas above cockpit
  noseGroup.add(makeMesh(new THREE.BoxGeometry(0.12, 0.052, 0.014), starkNavy, [0.06, 0.76, 0], [0, 0, -0.35]));

  // Sculpted carbon-fiber front aerodynamic splitter, brake-cooling air ducts & Scharfenberg automatic coupler!
  noseGroup.add(makeMesh(new THREE.BoxGeometry(0.84, 0.068, 0.66), carbonMat, [0.54, 0.01, 0], [0, 0, -0.05]));
  addNoseCouplerAssembly(noseGroup, 1.32, 1, carbonMat, chromeMat, hvOrangeMat);
  // Automatic coupler split-cover seam collar
  noseGroup.add(makeMesh(new THREE.TorusGeometry(0.11, 0.007, 8, 22), starkNavy, [1.32, 0.16, 0], [0, Math.PI * 0.5, 0]));

  // Recessed Multi-Projector LED Matrix Headlight Pods (bezel + twin chrome reflectors + lens + DRL + amber marker)
  for (const sz of [-0.215, 0.215]) {
    const yaw = sz > 0 ? -0.28 : 0.28;
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.24, 0.066, 0.135), carbonMat, [1.02, 0.245, sz], [0, yaw, -0.32]));
    // Twin gleaming chrome inner parabolic projector barrels
    for (const pz of [-0.028, 0.028]) {
      noseGroup.add(
        makeMesh(
          new THREE.CylinderGeometry(0.022, 0.018, 0.05, 12),
          chromeMat,
          [1.04, 0.245, sz + pz],
          [0, yaw, Math.PI * 0.5 - 0.32]
        )
      );
    }
    // Glowing LED matrix emitter core
    const lamp = makeMesh(
      new THREE.BoxGeometry(0.19, 0.036, 0.105),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        metalness: 0.2,
        roughness: 0.08,
        emissive: '#e0f7ff',
        emissiveIntensity: 2.8,
      }),
      [1.06, 0.252, sz * 0.99],
      [0, yaw, -0.32]
    );
    lamp.userData.trainAnim = 'headlightFront';
    noseGroup.add(lamp);

    // Clear polycarbonate headlight lens cover + amber corner marker lamp
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.22, 0.055, 0.125), clearLensMat, [1.07, 0.255, sz * 0.99], [0, yaw, -0.32]));
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.055, 0.018, 0.022), amberMarkerMat, [0.92, 0.23, sz * 1.32], [0, yaw, -0.24]));

    // Volumetric headlight beam cone
    const beamGeo = new THREE.ConeGeometry(0.28, 1.75, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(1.98, 0.19, sz);
    beam.rotation.z = Math.PI * 0.5;
    beam.userData.trainAnim = 'headlightBeamFront';
    noseGroup.add(beam);
  }

  // Swept cyan DRL blades + champagne gold shoulder accent hugging nose flanks
  for (const sz of [-0.365, 0.365]) {
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.84, 0.016, 0.018), cyanLedMat, [0.52, 0.255, sz], [0, sz > 0 ? -0.17 : 0.17, -0.12]));
    noseGroup.add(makeMesh(new THREE.BoxGeometry(0.86, 0.011, 0.016), champagneGoldMat, [0.50, 0.282, sz], [0, sz > 0 ? -0.17 : 0.17, -0.12]));
  }

  root.add(trackPart(noseGroup));
  registerPart('aero_nose', '1. Aero Nose & Headlights', noseGroup, new THREE.Vector3(1.92, 0.22, 0), '#f2f6fb');

  // =========================================================================
  // 2. CAR 1 ARCHED AERODYNAMIC ROOF FAIRING, HVAC SHROUD & ACOUSTIC BAFFLES
  // =========================================================================
  const roof1 = new THREE.Group();
  roof1.position.set(1.23, 0.98, 0);

  roof1.add(makeMesh(createArchedRoofGeometry(2.3), hullPearlWhite, [0, 0, 0]));
  roof1.add(makeMesh(new THREE.BoxGeometry(2.14, 0.024, 0.46), starkNavy, [0, 0.142, 0]));

  // Streamlined rooftop HVAC air-conditioning unit with dual fan shrouds & cooling louvers
  roof1.add(makeMesh(new THREE.BoxGeometry(0.88, 0.068, 0.44), hullBrushedAlloy, [0.44, 0.175, 0]));
  for (let l = -4; l <= 4; l++) {
    roof1.add(makeMesh(new THREE.BoxGeometry(0.032, 0.018, 0.36), carbonMat, [0.44 + l * 0.085, 0.214, 0]));
  }
  // Twin aerodynamic low-noise pantograph acoustic wing shields flanking roof bay
  for (const sz of [-0.27, 0.27]) {
    roof1.add(makeMesh(new THREE.BoxGeometry(0.76, 0.078, 0.022), hullPearlWhite, [-0.62, 0.17, sz]));
    roof1.add(makeMesh(new THREE.BoxGeometry(0.74, 0.012, 0.024), champagneGoldMat, [-0.62, 0.21, sz]));
  }
  // Armored orange 25kV HV roof busbar + ceramic standoffs + cyan roof crown stripe
  roof1.add(makeMesh(new THREE.CylinderGeometry(0.013, 0.013, 1.9, 10), hvOrangeMat, [-0.08, 0.165, 0.19], [0, 0, Math.PI * 0.5]));
  roof1.add(makeMesh(new THREE.BoxGeometry(2.18, 0.011, 0.026), cyanLedMat, [0, 0.156, 0]));

  root.add(trackPart(roof1));
  registerPart('roof_fairing', '2. Car 1 Roof & HVAC', roof1, new THREE.Vector3(0.32, 1.48, 0), '#f2f6fb');

  // =========================================================================
  // 3. SHINKANSEN LOW-NOISE T-WING SINGLE-ARM PANTOGRAPH + ARC CONTACT SPARK
  // =========================================================================
  const pantoGroup = new THREE.Group();
  pantoGroup.position.set(0.56, 1.14, 0);

  pantoGroup.add(makeMesh(new THREE.BoxGeometry(0.46, 0.026, 0.36), carbonMat, [0, 0, 0]));
  for (const ix of [-0.16, 0.16]) {
    for (const iz of [-0.12, 0.12]) {
      pantoGroup.add(makeMesh(sharedInsulatorGeo, ceramicInsulatorMat, [ix, 0.013, iz]));
    }
  }
  pantoGroup.add(makeMesh(new THREE.BoxGeometry(0.38, 0.022, 0.28), hullBrushedAlloy, [0, 0.105, 0]));
  // Twin hydraulic base lift actuator dampers
  for (const dz of [-0.085, 0.085]) {
    pantoGroup.add(makeMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8), hvOrangeMat, [0.05, 0.14, dz], [0, 0, 0.85]));
  }

  const pantoLowerPivot = new THREE.Group();
  pantoLowerPivot.position.set(-0.14, 0.115, 0);
  pantoLowerPivot.userData.trainAnim = 'pantoLower';
  pantoLowerPivot.add(makeMesh(new THREE.CylinderGeometry(0.016, 0.019, 0.42, 10), hullBrushedAlloy, [0.21, 0, 0], [0, 0, Math.PI * 0.5]));
  pantoLowerPivot.add(makeMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.39, 8), chromeMat, [0.2, 0.032, 0], [0, 0, Math.PI * 0.5]));
  pantoLowerPivot.add(makeMesh(new THREE.CylinderGeometry(0.019, 0.019, 0.15, 10), starkNavy, [0, 0, 0], [Math.PI * 0.5, 0, 0]));

  const pantoUpperPivot = new THREE.Group();
  pantoUpperPivot.position.set(0.42, 0, 0);
  pantoUpperPivot.userData.trainAnim = 'pantoUpper';
  pantoUpperPivot.add(makeMesh(new THREE.CylinderGeometry(0.016, 0.016, 0.13, 10), starkNavy, [0, 0, 0], [Math.PI * 0.5, 0, 0]));
  pantoUpperPivot.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 8), amberCopperMat, [-0.21, 0, -0.055], [0, 0, Math.PI * 0.5]));
  pantoUpperPivot.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 8), amberCopperMat, [-0.21, 0, 0.055], [0, 0, Math.PI * 0.5]));

  // Sculpted Low-Noise Teardrop T-Wing Collector Airfoil + Dual Copper Carbon Strips
  const pantoHead = new THREE.Group();
  pantoHead.position.set(-0.42, 0, 0);
  pantoHead.userData.trainAnim = 'pantoHead';
  pantoHead.add(makeMesh(createAirfoilWingGeometry(0.54), carbonMat, [0, 0.018, 0]));
  pantoHead.add(makeMesh(new THREE.BoxGeometry(0.026, 0.012, 0.52), amberCopperMat, [0.026, 0.034, 0]));
  pantoHead.add(makeMesh(new THREE.BoxGeometry(0.026, 0.012, 0.52), amberCopperMat, [-0.026, 0.034, 0]));
  for (const hz of [-0.29, 0.29]) {
    pantoHead.add(makeMesh(new THREE.BoxGeometry(0.036, 0.012, 0.095), hvOrangeMat, [0, 0.01, hz], [hz > 0 ? 0.34 : -0.34, 0, 0]));
  }

  const sparkMesh = makeMesh(
    new THREE.OctahedronGeometry(0.05, 0),
    new THREE.MeshStandardMaterial({
      color: '#e6faff',
      metalness: 0.1,
      roughness: 0.08,
      emissive: '#00e5ff',
      emissiveIntensity: 3.2,
    }),
    [0, 0.055, 0]
  );
  sparkMesh.userData.trainAnim = 'pantoSpark';
  pantoHead.add(sparkMesh);

  pantoUpperPivot.add(pantoHead);
  pantoLowerPivot.add(pantoUpperPivot);
  pantoGroup.add(pantoLowerPivot);

  root.add(trackPart(pantoGroup));
  registerPart('pantograph_assembly', '3. Pantograph Power Arm', pantoGroup, new THREE.Vector3(0.32, 2.25, 0), '#f59e0b');

  // =========================================================================
  // 4 & 5. CAR 1 CURVED TUMBLEHOME SIDE HULLS, LED DESTINATION BOARDS & PLUG DOORS
  // =========================================================================
  const buildSideHull = (sideSign: 1 | -1, key: string, label: string) => {
    const side = new THREE.Group();
    side.position.set(1.23, 0.67, sideSign * 0.435);

    // Compound-curved lower body skirt & curved upper cantrail shoulder
    side.add(makeMesh(createCurvedSkirtGeometry(2.3, sideSign), hullLivery, [0, -0.15, 0]));
    side.add(makeMesh(createCurvedCantrailGeometry(2.3, sideSign), hullPearlWhite, [0, 0.255, 0]));

    // Sculpted waist beltline ribbons (Navy + Champagne Gold + Electric Cyan)
    side.add(makeMesh(new THREE.BoxGeometry(2.31, 0.044, 0.034), starkNavy, [0, -0.058, sideSign * 0.018]));
    side.add(makeMesh(new THREE.BoxGeometry(2.30, 0.011, 0.038), champagneGoldMat, [0, -0.036, sideSign * 0.020]));
    side.add(makeMesh(new THREE.BoxGeometry(2.29, 0.014, 0.038), cyanLedMat, [0, -0.022, sideSign * 0.021]));

    // Recessed panoramic window band with anodized black surrounds + brushed silver reveal frames
    side.add(makeMesh(new THREE.BoxGeometry(1.66, 0.242, 0.018), smokedGlassMat, [0.32, 0.084, -sideSign * 0.012]));
    side.add(makeMesh(new THREE.BoxGeometry(1.70, 0.024, 0.036), starkNavy, [0.32, 0.205, 0]));
    side.add(makeMesh(new THREE.BoxGeometry(1.70, 0.024, 0.036), starkNavy, [0.32, -0.036, 0]));
    // Individual window aperture mullions + metallic silver inner trim rings
    for (const px of [-0.49, -0.04, 0.41, 0.86, 1.13]) {
      side.add(makeMesh(new THREE.BoxGeometry(0.068, 0.265, 0.038), starkNavy, [px, 0.084, 0]));
    }
    for (const wx of [-0.265, 0.185, 0.635]) {
      side.add(makeMesh(new THREE.BoxGeometry(0.36, 0.01, 0.026), hullBrushedAlloy, [wx, 0.19, -sideSign * 0.002]));
      side.add(makeMesh(new THREE.BoxGeometry(0.36, 0.01, 0.026), hullBrushedAlloy, [wx, -0.022, -sideSign * 0.002]));
    }

    // Glowing LED Destination Matrix Side Display beside door ("E8 EXPRESS · 320 TOKYO▸KYOTO▸OSAKA")
    side.add(makeMesh(new THREE.BoxGeometry(0.27, 0.082, 0.024), carbonMat, [-0.52, 0.125, sideSign * 0.016]));
    side.add(
      makeMesh(
        new THREE.PlaneGeometry(0.245, 0.062),
        destinationSignMat,
        [-0.52, 0.125, sideSign * 0.030],
        [0, sideSign > 0 ? 0 : Math.PI, 0]
      )
    );

    // Flush Animated Sliding Plug Door with emergency handle, LED status bar & step plate
    const doorGroup = new THREE.Group();
    doorGroup.position.set(-0.82, -0.02, sideSign * 0.016);
    doorGroup.userData.trainAnim = 'slidingDoor';
    doorGroup.userData.doorRestX = -0.82;
    doorGroup.userData.doorSlideOffset = 0.36;
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.36, 0.56, 0.03), hullBrushedAlloy, [0, 0, 0]));
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.372, 0.572, 0.018), carbonMat, [0, 0, -sideSign * 0.008]));
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.2, 0.24, 0.034), smokedGlassMat, [0, 0.1, 0]));
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.33, 0.016, 0.036), cyanLedMat, [0, -0.04, sideSign * 0.003]));
    // Top door-open status LED + chrome exterior touch-open/emergency handle
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.08, 0.012, 0.036), emeraldDoorLedMat, [0, 0.255, sideSign * 0.004]));
    doorGroup.add(makeMesh(new THREE.BoxGeometry(0.045, 0.018, 0.038), chromeMat, [0.11, -0.075, sideSign * 0.005]));
    side.add(doorGroup);

    // Door jamb posts + illuminated entry threshold step
    side.add(makeMesh(new THREE.BoxGeometry(0.045, 0.58, 0.042), carbonMat, [-1.02, -0.02, 0]));
    side.add(makeMesh(new THREE.BoxGeometry(0.045, 0.58, 0.042), carbonMat, [-0.62, -0.02, 0]));
    side.add(makeMesh(new THREE.BoxGeometry(0.38, 0.018, 0.06), hullBrushedAlloy, [-0.82, -0.31, sideSign * 0.012]));

    root.add(trackPart(side));
    registerPart(key, label, side, new THREE.Vector3(0.28, 0.16, sideSign * 1.48), '#f2f6fb');
  };

  buildSideHull(1, 'side_hull_front', '4. Car 1 Near Hull & Door');
  buildSideHull(-1, 'side_hull_back', '5. Car 1 Far Hull & Door');

  // =========================================================================
  // 6. GLASS-COCKPIT DRIVER HELM WITH LIVE TELEMETRY HUD DISPLAY
  // =========================================================================
  const cockpit = new THREE.Group();
  cockpit.position.set(2.34, 0.44, 0);

  cockpit.add(makeMesh(new THREE.BoxGeometry(0.64, 0.045, 0.72), interiorDeckMat, [0, 0, 0]));
  cockpit.add(makeMesh(new THREE.BoxGeometry(0.24, 0.23, 0.62), carbonMat, [0.24, 0.13, 0]));
  cockpit.add(
    makeMesh(
      new THREE.PlaneGeometry(0.48, 0.17),
      consoleScreenMat,
      [0.115, 0.24, 0],
      [0, -Math.PI * 0.5, 0.36]
    )
  );
  cockpit.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.11, 8), hvOrangeMat, [0.14, 0.25, 0.16], [0, 0, -0.35]));
  cockpit.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.11, 8), cyanLedMat, [0.14, 0.25, -0.16], [0, 0, -0.22]));
  cockpit.add(makeMesh(new THREE.CylinderGeometry(0.07, 0.09, 0.08, 12), carbonMat, [-0.08, 0.05, 0]));
  cockpit.add(makeMesh(new THREE.BoxGeometry(0.2, 0.055, 0.25), seatGoldMat, [-0.08, 0.12, 0]));
  cockpit.add(makeMesh(new THREE.BoxGeometry(0.06, 0.31, 0.23), seatGoldMat, [-0.16, 0.27, 0], [0, 0, 0.16]));
  cockpit.add(makeMesh(new THREE.BoxGeometry(0.05, 0.085, 0.18), headrestMat, [-0.185, 0.415, 0]));

  root.add(trackPart(cockpit));
  registerPart('cockpit_console', '6. Driver Cockpit & HUD', cockpit, new THREE.Vector3(1.12, 0.56, 0), '#00e5ff');

  // =========================================================================
  // 7. CAR 1 EXECUTIVE CABIN (SEATBACK SCREENS, GRAB POLES & COVE LIGHTING)
  // =========================================================================
  const cabin1 = new THREE.Group();
  cabin1.position.set(0.96, 0.44, 0);

  cabin1.add(makeMesh(new THREE.BoxGeometry(1.78, 0.038, 0.78), interiorDeckMat, [0, 0, 0]));
  for (const sz of [-0.095, 0.095]) {
    cabin1.add(makeMesh(new THREE.BoxGeometry(1.72, 0.01, 0.015), cyanLedMat, [0, 0.022, sz]));
  }
  for (let i = 0; i < 4; i++) {
    addSculptedSeatPair(cabin1, -0.62 + i * 0.42, seatBlueMat, hullBrushedAlloy, headrestMat, seatScreenMat, 1);
  }
  // Overhead luggage racks + warm indirect ceiling cove strips + stainless vestibule grab poles
  for (const sz of [-0.31, 0.31]) {
    cabin1.add(makeMesh(new THREE.BoxGeometry(1.68, 0.016, 0.14), hullBrushedAlloy, [0, 0.44, sz]));
    cabin1.add(makeMesh(new THREE.BoxGeometry(1.64, 0.01, 0.016), warmStripMat, [0, 0.428, sz * 0.85]));
    cabin1.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.48, 8), chromeMat, [-0.74, 0.25, sz * 0.72]));
  }
  cabin1.add(makeMesh(new THREE.BoxGeometry(0.04, 0.52, 0.74), hullBrushedAlloy, [0.86, 0.27, 0]));
  cabin1.add(makeMesh(new THREE.BoxGeometry(0.048, 0.36, 0.28), smokedGlassMat, [0.86, 0.29, 0]));

  root.add(trackPart(cabin1));
  registerPart('cabin_interior', '7. Car 1 Passenger Cabin', cabin1, new THREE.Vector3(0.28, 0.68, 0), '#1d4ed8');

  // =========================================================================
  // 8. HIGH-VOLTAGE ELECTRIC TRACTION ENGINE & SPINNING COOLING TURBINE
  // =========================================================================
  const engineBay = new THREE.Group();
  engineBay.position.set(1.96, 0.56, 0);

  for (const ez of [-0.19, 0.19]) {
    engineBay.add(makeMesh(new THREE.CylinderGeometry(0.112, 0.112, 0.38, 20), amberCopperMat, [0, 0, ez], [0, 0, Math.PI * 0.5]));
    for (let ring = -2; ring <= 2; ring++) {
      engineBay.add(makeMesh(new THREE.TorusGeometry(0.115, 0.012, 8, 20), hullBrushedAlloy, [ring * 0.068, 0, ez], [0, Math.PI * 0.5, 0]));
    }
    engineBay.add(makeMesh(new THREE.TorusGeometry(0.118, 0.015, 10, 22), cyanLedMat, [0, 0, ez], [0, Math.PI * 0.5, 0]));
  }
  engineBay.add(makeMesh(new THREE.BoxGeometry(0.32, 0.14, 0.52), carbonMat, [0, 0.16, 0]));
  for (let f = -4; f <= 4; f++) {
    engineBay.add(makeMesh(new THREE.BoxGeometry(0.34, 0.042, 0.018), hullBrushedAlloy, [0, 0.24, f * 0.055]));
  }
  engineBay.add(makeMesh(new THREE.BoxGeometry(0.38, 0.036, 0.048), hvOrangeMat, [0, 0.08, 0]));

  const fanHub = new THREE.Group();
  fanHub.position.set(-0.21, 0.08, 0);
  fanHub.userData.trainAnim = 'coolingFan';
  fanHub.add(makeMesh(new THREE.CylinderGeometry(0.038, 0.038, 0.05, 14), cyanLedMat, [0, 0, 0], [0, 0, Math.PI * 0.5]));
  for (let b = 0; b < 7; b++) {
    const ang = (b / 7) * Math.PI * 2;
    fanHub.add(makeMesh(new THREE.BoxGeometry(0.016, 0.16, 0.032), hullBrushedAlloy, [0, 0, 0], [ang, 0.32, 0]));
  }
  engineBay.add(fanHub);

  root.add(trackPart(engineBay));
  registerPart('traction_engine', '8. HV Electric Traction Core', engineBay, new THREE.Vector3(0.95, -0.08, 0.92), '#d97706');

  // =========================================================================
  // 9. UNDERFLOOR SOLID-STATE BATTERY PACK, AIR BRAKE TANKS & COOLANT PIPING
  // =========================================================================
  const batteryGroup = new THREE.Group();
  batteryGroup.position.set(1.18, 0.29, 0);

  batteryGroup.add(makeMesh(new THREE.BoxGeometry(1.18, 0.135, 0.72), carbonMat, [0, 0, 0]));
  for (let c = 0; c < 4; c++) {
    const cx = -0.42 + c * 0.28;
    for (const cz of [-0.18, 0.18]) {
      batteryGroup.add(makeMesh(new THREE.BoxGeometry(0.22, 0.105, 0.28), starkNavy, [cx, 0.01, cz]));
      batteryGroup.add(makeMesh(new THREE.BoxGeometry(0.18, 0.016, 0.025), cyanLedMat, [cx, 0.068, cz]));
    }
  }
  // Twin cylindrical pneumatic compressed-air brake reservoirs with mounting bands
  for (const rz of [-0.24, 0.24]) {
    batteryGroup.add(makeMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.44, 14), hullBrushedAlloy, [-0.36, -0.055, rz], [0, 0, Math.PI * 0.5]));
    batteryGroup.add(makeMesh(new THREE.TorusGeometry(0.057, 0.008, 6, 14), starkNavy, [-0.46, -0.055, rz], [0, Math.PI * 0.5, 0]));
    batteryGroup.add(makeMesh(new THREE.TorusGeometry(0.057, 0.008, 6, 14), starkNavy, [-0.26, -0.055, rz], [0, Math.PI * 0.5, 0]));
  }
  // Braided stainless coolant loop + armored orange HV distribution busbars
  const pipeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.56, -0.03, 0.36),
    new THREE.Vector3(0.0, -0.05, 0.39),
    new THREE.Vector3(0.56, -0.03, 0.36),
  ]);
  batteryGroup.add(makeMesh(new THREE.TubeGeometry(pipeCurve, 20, 0.012, 8, false), chromeMat));
  batteryGroup.add(makeMesh(new THREE.BoxGeometry(1.12, 0.026, 0.042), hvOrangeMat, [0, -0.015, 0.37]));
  batteryGroup.add(makeMesh(new THREE.BoxGeometry(1.12, 0.026, 0.042), hvOrangeMat, [0, -0.015, -0.37]));

  root.add(trackPart(batteryGroup));
  registerPart('battery_array', '9. Solid-State Battery Array', batteryGroup, new THREE.Vector3(0.32, -0.78, -0.88), '#00e5ff');

  // =========================================================================
  // 10. FULL-LENGTH ALUMINUM-TITANIUM SPINE CHASSIS & RIBBED ARTICULATION GANGWAY
  // =========================================================================
  const chassis = new THREE.Group();
  chassis.position.set(0, 0.4, 0);

  for (const sz of [-0.34, 0.34]) {
    chassis.add(makeMesh(new THREE.BoxGeometry(5.9, 0.072, 0.072), carbonMat, [0.02, 0, sz]));
  }
  for (let r = -6; r <= 6; r++) {
    chassis.add(makeMesh(new THREE.BoxGeometry(0.056, 0.052, 0.74), hullBrushedAlloy, [r * 0.44, 0, 0]));
  }
  // Ribbed acoustic inter-car articulation diaphragm + roof continuity shroud
  for (let g = -3; g <= 3; g++) {
    chassis.add(
      makeMesh(
        new THREE.BoxGeometry(0.036, 0.66, 0.81),
        g % 2 === 0 ? carbonMat : starkNavy,
        [-0.04 + g * 0.042, 0.345, 0]
      )
    );
  }
  // Inter-car high-voltage roof jumper cable arc
  const jumperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.74, 0.19),
    new THREE.Vector3(-0.04, 0.81, 0.21),
    new THREE.Vector3(0.14, 0.74, 0.19),
  ]);
  chassis.add(makeMesh(new THREE.TubeGeometry(jumperCurve, 14, 0.012, 8, false), hvOrangeMat));

  root.add(trackPart(chassis));
  registerPart('chassis_spine', '10. Spine Chassis & Coupler', chassis, new THREE.Vector3(0, -0.25, 0), '#475569');

  // =========================================================================
  // 11, 12, 13. THREE MOTORIZED BOGIES (12 SPINNING MACHINED FLANGED WHEELS!)
  // =========================================================================
  const bogieFront = createBogieGroup(2.12, false, tex, sharedWheelGeo, sharedSpringGeo, sharedSideframeGeo);
  root.add(bogieFront);
  registerPart('bogie_front', '11. Front Motorized Bogie', bogieFront, new THREE.Vector3(1.38, -0.95, 0), '#e2e8f0');

  const bogieCenter = createBogieGroup(-0.04, true, tex, sharedWheelGeo, sharedSpringGeo, sharedSideframeGeo);
  root.add(bogieCenter);
  registerPart('bogie_center', '12. Center Jacobs Bogie', bogieCenter, new THREE.Vector3(0, -1.05, 0), '#e2e8f0');

  const bogieRear = createBogieGroup(-2.14, true, tex, sharedWheelGeo, sharedSpringGeo, sharedSideframeGeo);
  root.add(bogieRear);
  registerPart('bogie_rear', '13. Rear Motorized Bogie', bogieRear, new THREE.Vector3(-1.38, -0.95, 0), '#e2e8f0');

  // =========================================================================
  // 14. CAR 2 ARCHED ROOF FAIRING & SATELLITE TELEMETRY RADOME
  // =========================================================================
  const roof2 = new THREE.Group();
  roof2.position.set(-1.37, 0.98, 0);

  roof2.add(makeMesh(createArchedRoofGeometry(2.38), hullPearlWhite, [0, 0, 0]));
  roof2.add(makeMesh(new THREE.BoxGeometry(2.22, 0.024, 0.46), starkNavy, [0, 0.142, 0]));
  roof2.add(makeMesh(new THREE.BoxGeometry(0.86, 0.068, 0.44), hullBrushedAlloy, [-0.18, 0.175, 0]));
  for (let l = -4; l <= 4; l++) {
    roof2.add(makeMesh(new THREE.BoxGeometry(0.032, 0.018, 0.36), carbonMat, [-0.18 + l * 0.085, 0.214, 0]));
  }
  roof2.add(
    makeMesh(
      new THREE.SphereGeometry(0.145, 20, 14),
      hullPearlWhite,
      [0.64, 0.155, 0],
      [0, 0, 0],
      [1.48, 0.42, 1.12]
    )
  );
  roof2.add(makeMesh(new THREE.BoxGeometry(2.2, 0.011, 0.026), cyanLedMat, [0, 0.156, 0]));

  root.add(trackPart(roof2));
  registerPart('coach_roof', '14. Car 2 Roof & Comms Pod', roof2, new THREE.Vector3(-0.65, 1.48, 0), '#f2f6fb');

  // =========================================================================
  // 15. CAR 2 CURVED TUMBLEHOME FUSELAGE, LED BOARDS, PLUG DOORS & LOFTED TAIL
  // =========================================================================
  const coachBody = new THREE.Group();
  coachBody.position.set(-1.37, 0.67, 0);

  for (const sideSign of [-1, 1] as const) {
    const zPos = sideSign * 0.435;
    coachBody.add(makeMesh(createCurvedSkirtGeometry(2.38, sideSign), hullLivery, [0, -0.15, zPos]));
    coachBody.add(makeMesh(createCurvedCantrailGeometry(2.38, sideSign), hullPearlWhite, [0, 0.255, zPos]));

    coachBody.add(makeMesh(new THREE.BoxGeometry(2.39, 0.044, 0.034), starkNavy, [0, -0.058, zPos + sideSign * 0.018]));
    coachBody.add(makeMesh(new THREE.BoxGeometry(2.38, 0.011, 0.038), champagneGoldMat, [0, -0.036, zPos + sideSign * 0.020]));
    coachBody.add(makeMesh(new THREE.BoxGeometry(2.36, 0.014, 0.038), cyanLedMat, [0, -0.022, zPos + sideSign * 0.021]));

    coachBody.add(makeMesh(new THREE.BoxGeometry(1.74, 0.242, 0.018), smokedGlassMat, [-0.32, 0.084, zPos - sideSign * 0.012]));
    coachBody.add(makeMesh(new THREE.BoxGeometry(1.78, 0.024, 0.036), starkNavy, [-0.32, 0.205, zPos]));
    coachBody.add(makeMesh(new THREE.BoxGeometry(1.78, 0.024, 0.036), starkNavy, [-0.32, -0.036, zPos]));
    for (const px of [-1.14, -0.74, -0.32, 0.1, 0.49]) {
      coachBody.add(makeMesh(new THREE.BoxGeometry(0.068, 0.265, 0.038), starkNavy, [px, 0.084, zPos]));
    }
    for (const wx of [-0.94, -0.53, -0.11, 0.30]) {
      coachBody.add(makeMesh(new THREE.BoxGeometry(0.32, 0.01, 0.026), hullBrushedAlloy, [wx, 0.19, zPos - sideSign * 0.002]));
      coachBody.add(makeMesh(new THREE.BoxGeometry(0.32, 0.01, 0.026), hullBrushedAlloy, [wx, -0.022, zPos - sideSign * 0.002]));
    }

    // LED Destination Matrix Side Display beside Car 2 door
    coachBody.add(makeMesh(new THREE.BoxGeometry(0.27, 0.082, 0.024), carbonMat, [0.54, 0.125, zPos + sideSign * 0.016]));
    coachBody.add(
      makeMesh(
        new THREE.PlaneGeometry(0.245, 0.062),
        destinationSignMat,
        [0.54, 0.125, zPos + sideSign * 0.030],
        [0, sideSign > 0 ? 0 : Math.PI, 0]
      )
    );

    // Car 2 Animated Sliding Plug Door
    const door2 = new THREE.Group();
    door2.position.set(0.84, -0.02, zPos + sideSign * 0.016);
    door2.userData.trainAnim = 'slidingDoor';
    door2.userData.doorRestX = 0.84;
    door2.userData.doorSlideOffset = -0.36;
    door2.add(makeMesh(new THREE.BoxGeometry(0.36, 0.56, 0.03), hullBrushedAlloy, [0, 0, 0]));
    door2.add(makeMesh(new THREE.BoxGeometry(0.372, 0.572, 0.018), carbonMat, [0, 0, -sideSign * 0.008]));
    door2.add(makeMesh(new THREE.BoxGeometry(0.2, 0.24, 0.034), smokedGlassMat, [0, 0.1, 0]));
    door2.add(makeMesh(new THREE.BoxGeometry(0.33, 0.016, 0.036), cyanLedMat, [0, -0.04, sideSign * 0.003]));
    door2.add(makeMesh(new THREE.BoxGeometry(0.08, 0.012, 0.036), emeraldDoorLedMat, [0, 0.255, sideSign * 0.004]));
    door2.add(makeMesh(new THREE.BoxGeometry(0.045, 0.018, 0.038), chromeMat, [-0.11, -0.075, sideSign * 0.005]));
    coachBody.add(door2);

    coachBody.add(makeMesh(new THREE.BoxGeometry(0.38, 0.018, 0.06), hullBrushedAlloy, [0.84, -0.31, zPos + sideSign * 0.012]));
  }

  // Symmetric Aero Double-Wing Lofted Tail Cone (-X) + Coupler + Crimson Matrix Tail Lamps
  const tailMount = new THREE.Group();
  tailMount.position.set(-1.19, -0.31, 0);
  const tailLen = 1.42;
  tailMount.add(makeMesh(createLoftedNoseGeometry(tailLen, 0.445, 0.74, -1), hullLivery));
  tailMount.add(makeMesh(createCurvedCanopyGeometry(tailLen, 0.445, 0.74, -1), smokedGlassMat));
  tailMount.add(makeMesh(new THREE.BoxGeometry(0.76, 0.068, 0.64), carbonMat, [-0.50, 0.01, 0], [0, 0, 0.05]));
  addNoseCouplerAssembly(tailMount, 1.26, -1, carbonMat, chromeMat, hvOrangeMat);
  for (const sz of [-0.215, 0.215]) {
    const yaw = sz > 0 ? 0.28 : -0.28;
    tailMount.add(makeMesh(new THREE.BoxGeometry(0.22, 0.064, 0.135), carbonMat, [-0.98, 0.245, sz], [0, yaw, 0.32]));
    const tailLamp = makeMesh(
      new THREE.BoxGeometry(0.18, 0.036, 0.105),
      new THREE.MeshStandardMaterial({
        color: '#ff4d6d',
        metalness: 0.2,
        roughness: 0.08,
        emissive: '#ff1e4d',
        emissiveIntensity: 2.5,
      }),
      [-1.02, 0.252, sz * 0.99],
      [0, yaw, 0.32]
    );
    tailLamp.userData.trainAnim = 'taillightRear';
    tailMount.add(tailLamp);
    tailMount.add(makeMesh(new THREE.BoxGeometry(0.20, 0.054, 0.125), clearLensMat, [-1.03, 0.255, sz * 0.99], [0, yaw, 0.32]));
  }
  coachBody.add(tailMount);

  root.add(trackPart(coachBody));
  registerPart('coach_body', '15. Car 2 Hull, Doors & Tail', coachBody, new THREE.Vector3(-1.35, 0.22, 1.12), '#f2f6fb');

  // =========================================================================
  // 16. CAR 2 GRAN-CLASS LOUNGE INTERIOR & UNDERFLOOR STEP-DOWN TRANSFORMER
  // =========================================================================
  const coachInterior = new THREE.Group();
  coachInterior.position.set(-1.37, 0.44, 0);

  coachInterior.add(makeMesh(new THREE.BoxGeometry(2.26, 0.038, 0.78), interiorDeckMat, [0, 0, 0]));
  for (const sz of [-0.095, 0.095]) {
    coachInterior.add(makeMesh(new THREE.BoxGeometry(2.14, 0.01, 0.015), cyanLedMat, [0, 0.022, sz]));
  }
  addSculptedSeatPair(coachInterior, -0.82, seatGoldMat, hullBrushedAlloy, headrestMat, seatScreenMat, 1);
  addSculptedSeatPair(coachInterior, -0.18, seatGoldMat, hullBrushedAlloy, headrestMat, seatScreenMat, -1);
  addSculptedSeatPair(coachInterior, 0.34, seatBlueMat, hullBrushedAlloy, headrestMat, seatScreenMat, 1);
  for (const sz of [-0.26, 0.26]) {
    coachInterior.add(makeMesh(new THREE.BoxGeometry(0.24, 0.02, 0.22), hullBrushedAlloy, [-0.5, 0.21, sz]));
    coachInterior.add(makeMesh(new THREE.BoxGeometry(0.2, 0.008, 0.18), cyanLedMat, [-0.5, 0.224, sz]));
    coachInterior.add(makeMesh(new THREE.CylinderGeometry(0.018, 0.024, 0.18, 10), hullBrushedAlloy, [-0.5, 0.11, sz]));
  }
  for (const sz of [-0.31, 0.31]) {
    coachInterior.add(makeMesh(new THREE.BoxGeometry(2.1, 0.016, 0.14), hullBrushedAlloy, [0, 0.44, sz]));
    coachInterior.add(makeMesh(new THREE.BoxGeometry(2.04, 0.01, 0.016), warmStripMat, [0, 0.428, sz * 0.85]));
    coachInterior.add(makeMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.48, 8), chromeMat, [0.74, 0.25, sz * 0.72]));
  }
  coachInterior.add(makeMesh(new THREE.BoxGeometry(1.06, 0.145, 0.66), amberCopperMat, [0.05, -0.155, 0]));
  for (let f = -5; f <= 5; f++) {
    coachInterior.add(makeMesh(new THREE.BoxGeometry(0.024, 0.12, 0.7), hullBrushedAlloy, [0.05 + f * 0.09, -0.155, 0]));
  }

  root.add(trackPart(coachInterior));
  registerPart('coach_interior', '16. Car 2 Lounge & Transformer', coachInterior, new THREE.Vector3(-1.05, 0.56, -0.95), '#d4a373');

  // =========================================================================
  // 17. PRESTRESSED CONCRETE SHINKANSEN VIADUCT, BALLAST & CANTILEVER CATENARY
  // =========================================================================
  const trackGroup = new THREE.Group();
  trackGroup.position.set(0, 0, 0);

  const trackLen = 10.0;
  const railMat = new THREE.MeshStandardMaterial({
    color: '#e8eef5',
    metalness: 0.96,
    roughness: 0.12,
  });
  const ballastMat = new THREE.MeshStandardMaterial({
    map: tex.ballastMap,
    bumpMap: tex.ballastBump,
    bumpScale: 0.035,
    metalness: 0.08,
    roughness: 0.92,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: tex.concreteMap,
    bumpMap: tex.concreteBump,
    bumpScale: 0.014,
    metalness: 0.06,
    roughness: 0.86,
  });
  const gantrySteelMat = new THREE.MeshStandardMaterial({
    color: '#2b3c52',
    bumpMap: tex.metalBump,
    bumpScale: 0.006,
    metalness: 0.85,
    roughness: 0.32,
  });

  // Elevated Precast Concrete High-Speed Viaduct Slab + Trackside Cable Troughs + Crushed Granite Ballast!
  trackGroup.add(makeMesh(createViaductDeckGeometry(trackLen), concreteMat, [0, 0, 0]));
  trackGroup.add(makeMesh(createBallastPrismGeometry(trackLen), ballastMat, [0, 0.002, 0]));
  trackGroup.add(makeMesh(new THREE.BoxGeometry(trackLen, 0.012, 0.065), cyanLedMat, [0, 0.05, 0]));

  // Trackside precast fiber-optic & signaling cable ducts along viaduct curbs
  for (const dz of [-0.90, 0.90]) {
    trackGroup.add(makeMesh(new THREE.BoxGeometry(trackLen, 0.032, 0.09), carbonMat, [0, 0.022, dz]));
    // Low stainless tubular safety rail on rear side only (keeps front bogie view wide open!)
    if (dz < 0) {
      trackGroup.add(makeMesh(new THREE.CylinderGeometry(0.008, 0.008, trackLen, 6), hullBrushedAlloy, [0, 0.16, -1.07], [0, 0, Math.PI * 0.5]));
      trackGroup.add(makeMesh(new THREE.CylinderGeometry(0.006, 0.006, trackLen, 6), hullBrushedAlloy, [0, 0.11, -1.07], [0, 0, Math.PI * 0.5]));
    }
  }

  // Twin authentic Vignoles I-beam polished steel rails (top surface at y = 0.098!)
  const railGeo = createSteelRailGeometry(trackLen);
  for (const rz of [-0.27, 0.27]) {
    trackGroup.add(makeMesh(railGeo, railMat, [0, 0.044, rz]));
  }

  // Dual Overhead High-Voltage Catenary Contact Wire (y = 1.68) + Messenger Cable (y = 1.88)
  trackGroup.add(makeMesh(new THREE.CylinderGeometry(0.006, 0.006, trackLen, 6), amberCopperMat, [0, 1.68, 0], [0, 0, Math.PI * 0.5]));
  trackGroup.add(makeMesh(new THREE.CylinderGeometry(0.0045, 0.0045, trackLen, 6), hullBrushedAlloy, [0, 1.88, 0], [0, 0, Math.PI * 0.5]));

  // 28 Animated Scrolling Concrete Sleepers + Pandrol Rail Clips + Rear Railing Stanchions
  const sleeperCount = 28;
  const trackSpan = 9.6;
  const sleeperGeo = new THREE.BoxGeometry(0.115, 0.028, 0.94);
  const clipGeo = new THREE.BoxGeometry(0.065, 0.016, 0.075);
  for (let i = 0; i < sleeperCount; i++) {
    const sx = -trackSpan * 0.5 + (i / sleeperCount) * trackSpan;
    const sleeperGroup = new THREE.Group();
    sleeperGroup.position.set(sx, 0.044, 0);
    sleeperGroup.userData.trainAnim = 'scrollingSleeper';
    sleeperGroup.userData.baseX = sx;
    sleeperGroup.userData.trackSpan = trackSpan;
    sleeperGroup.add(makeMesh(sleeperGeo, concreteMat, [0, 0, 0]));
    sleeperGroup.add(makeMesh(clipGeo, carbonMat, [0, 0.016, -0.27]));
    sleeperGroup.add(makeMesh(clipGeo, carbonMat, [0, 0.016, 0.27]));
    // Periodic rear railing posts & catenary vertical copper dropper wires!
    if (i % 4 === 0) {
      sleeperGroup.add(makeMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.14, 6), hullBrushedAlloy, [0, 0.07, -1.07]));
      sleeperGroup.add(makeMesh(new THREE.CylinderGeometry(0.003, 0.003, 0.20, 5), amberCopperMat, [0, 1.735, 0]));
    }
    trackGroup.add(sleeperGroup);
  }

  // 4 Animated Scrolling Truss-Braced Steel Catenary Gantry Portals with Cantilever Arms
  const gantryCount = 4;
  for (let i = 0; i < gantryCount; i++) {
    const gx = -trackSpan * 0.5 + (i / gantryCount) * trackSpan + 0.6;
    const gantry = new THREE.Group();
    gantry.position.set(gx, 0, 0);
    gantry.userData.trainAnim = 'scrollingGantry';
    gantry.userData.baseX = gx;
    gantry.userData.trackSpan = trackSpan;

    for (const mz of [-0.96, 0.96]) {
      gantry.add(makeMesh(new THREE.BoxGeometry(0.15, 0.14, 0.15), concreteMat, [0, 0.07, mz]));
      gantry.add(makeMesh(new THREE.BoxGeometry(0.058, 1.98, 0.058), gantrySteelMat, [0, 1.02, mz]));
      // Diagonal truss knee brace
      gantry.add(
        makeMesh(
          new THREE.BoxGeometry(0.032, 0.36, 0.032),
          gantrySteelMat,
          [0, 1.84, mz * 0.85],
          [mz > 0 ? 0.78 : -0.78, 0, 0]
        )
      );
    }
    // Dual truss crossbeam + diagonal registration arm + ribbed ceramic HV insulator
    gantry.add(makeMesh(new THREE.BoxGeometry(0.048, 0.045, 1.98), gantrySteelMat, [0, 1.97, 0]));
    gantry.add(makeMesh(new THREE.BoxGeometry(0.04, 0.035, 1.98), gantrySteelMat, [0, 1.85, 0]));
    gantry.add(makeMesh(sharedInsulatorGeo, ceramicInsulatorMat, [0, 1.73, 0]));
    gantry.add(makeMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.14, 6), chromeMat, [0, 1.74, 0]));
    // Trackside dual-aspect ATC signal mast head
    gantry.add(makeMesh(new THREE.BoxGeometry(0.06, 0.16, 0.055), carbonMat, [0, 1.48, -0.88]));
    gantry.add(makeMesh(new THREE.CylinderGeometry(0.017, 0.017, 0.02, 10), emeraldDoorLedMat, [0.032, 1.52, -0.88], [0, 0, Math.PI * 0.5]));
    gantry.add(makeMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10), cyanLedMat, [0.032, 1.44, -0.88], [0, 0, Math.PI * 0.5]));

    trackGroup.add(gantry);
  }

  // 6 Animated Aerodynamic Slipstream Speed Streaks (appear above 140 km/h)
  for (let s = 0; s < 6; s++) {
    const sx = -trackSpan * 0.5 + (s / 6) * trackSpan;
    const sz = s % 2 === 0 ? 0.66 + (s % 3) * 0.14 : -(0.66 + (s % 3) * 0.14);
    const sy = 0.30 + (s % 3) * 0.34;
    const streak = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.01, 0.01),
      new THREE.MeshBasicMaterial({
        color: '#38edff',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    streak.position.set(sx, sy, sz);
    streak.userData.trainAnim = 'speedStreak';
    streak.userData.baseX = sx;
    streak.userData.trackSpan = trackSpan;
    trackGroup.add(streak);
  }

  root.add(trackGroup);
  registerPart('rail_track', '17. Viaduct Track & Catenary', trackGroup, new THREE.Vector3(0, -1.45, 0), '#00e5ff');

  // Initialize runtime physics state on root group
  const initState = obj.trainState ?? DEFAULT_TRAIN_STATE;
  const runtime: TrainPhysicsRuntime = {
    currentVel: initState.running ? (TRAIN_SPEED_KMH[initState.speedLevel] / 50) * initState.direction : 0,
    wheelAngle: 0,
    trackScroll: 0,
    fanAngle: 0,
    doorProgress: initState.doorsOpen ? 1 : 0,
    pantoProgress: initState.pantographRaised ? 1 : 0,
  };
  root.userData.trainPhysics = runtime;
  root.userData.trainUpperParts = upperBodyShakeParts;
}

/**
 * Per-frame zero-allocation 60 FPS mechanical & locomotion simulator for bulletTrain.
 */
export function animateBulletTrainGroup(
  group: THREE.Group,
  obj: SceneObject,
  delta: number,
  elapsed: number
): void {
  if (obj.kind !== 'bulletTrain') return;

  const state: TrainSimulationState = {
    ...DEFAULT_TRAIN_STATE,
    ...(obj.trainState ?? {}),
  };

  let phys = group.userData.trainPhysics as TrainPhysicsRuntime | undefined;
  if (!phys) {
    phys = {
      currentVel: 0,
      wheelAngle: 0,
      trackScroll: 0,
      fanAngle: 0,
      doorProgress: state.doorsOpen ? 1 : 0,
      pantoProgress: state.pantographRaised ? 1 : 0,
    };
    group.userData.trainPhysics = phys;
  }

  const kmh = TRAIN_SPEED_KMH[state.speedLevel] ?? 180;
  const targetVel = state.running ? (kmh / 39) * state.direction : 0;

  const accelRate = state.running ? 2.4 : 3.6;
  const prevVel = phys.currentVel;
  phys.currentVel += (targetVel - phys.currentVel) * (1 - Math.exp(-accelRate * delta));
  if (!state.running && Math.abs(phys.currentVel) < 0.02) {
    phys.currentVel = 0;
  }

  const absSpeed = Math.abs(phys.currentVel);
  const isBraking = !state.running && absSpeed > 0.15;
  const isAcceleratingReverse = Math.abs(targetVel) < Math.abs(prevVel) - 0.05 && absSpeed > 0.25;
  const brakeHeat = clamp(isBraking || isAcceleratingReverse ? absSpeed * 0.45 : 0, 0, 1.4);

  phys.wheelAngle -= (phys.currentVel * delta) / 0.137;
  phys.trackScroll -= phys.currentVel * delta;
  phys.fanAngle += (1.8 + absSpeed * 3.4) * delta;

  const mechAlpha = 1 - Math.exp(-6.5 * delta);
  phys.doorProgress += ((state.doorsOpen ? 1 : 0) - phys.doorProgress) * mechAlpha;
  phys.pantoProgress += ((state.pantographRaised ? 1 : 0) - phys.pantoProgress) * mechAlpha;

  const lowerAngle = THREE.MathUtils.lerp(0.15, 0.72, phys.pantoProgress);
  const upperAngle = -lowerAngle * 2;
  const headAngle = lowerAngle;

  const wrapCoord = (val: number, span: number) => {
    const half = span * 0.5;
    return (((val + half) % span) + span) % span - half;
  };

  group.traverse((child) => {
    const anim = child.userData?.trainAnim as string | undefined;
    if (!anim) return;

    if (anim === 'wheelset') {
      child.rotation.z = phys.wheelAngle;
    } else if (anim === 'coolingFan') {
      child.rotation.x = phys.fanAngle;
    } else if (anim === 'scrollingSleeper' || anim === 'scrollingGantry') {
      const baseX = child.userData.baseX as number;
      const span = child.userData.trackSpan as number;
      child.position.x = wrapCoord(baseX + phys.trackScroll, span);
    } else if (anim === 'speedStreak') {
      const baseX = child.userData.baseX as number;
      const span = child.userData.trackSpan as number;
      child.position.x = wrapCoord(baseX + phys.trackScroll * 1.45, span);
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = clamp((absSpeed - 1.8) / 5.5, 0, 0.48);
      child.scale.x = 0.6 + absSpeed * 0.16;
    } else if (anim === 'slidingDoor') {
      const restX = child.userData.doorRestX as number;
      const slideOffset = child.userData.doorSlideOffset as number;
      child.position.x = restX + slideOffset * phys.doorProgress;
    } else if (anim === 'pantoLower') {
      child.rotation.z = lowerAngle;
    } else if (anim === 'pantoUpper') {
      child.rotation.z = upperAngle;
    } else if (anim === 'pantoHead') {
      child.rotation.z = headAngle;
    } else if (anim === 'pantoSpark') {
      const energized = phys.pantoProgress > 0.88 && absSpeed > 0.5;
      const flicker = Math.sin(elapsed * 42) * Math.cos(elapsed * 19) > 0.52;
      child.visible = energized && flicker;
      const s = 0.7 + (Math.sin(elapsed * 60) * 0.5 + 0.5) * 0.9;
      child.scale.setScalar(s);
    } else if (anim === 'headlightFront') {
      const std = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (state.headlightsOn) {
        if (state.direction === 1) {
          std.color.set('#ffffff');
          std.emissive.set('#e0f7ff');
          std.emissiveIntensity = 2.8;
        } else {
          std.color.set('#ff4d6d');
          std.emissive.set('#ff1e4d');
          std.emissiveIntensity = 2.2;
        }
      } else {
        std.emissiveIntensity = 0.15;
      }
    } else if (anim === 'headlightBeamFront') {
      child.visible = state.headlightsOn && state.direction === 1;
    } else if (anim === 'taillightRear') {
      const std = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (state.headlightsOn) {
        if (state.direction === -1) {
          std.color.set('#ffffff');
          std.emissive.set('#e0f7ff');
          std.emissiveIntensity = 2.8;
        } else {
          std.color.set('#ff4d6d');
          std.emissive.set('#ff1e4d');
          std.emissiveIntensity = 2.4;
        }
      } else {
        std.emissiveIntensity = 0.15;
      }
    } else if (anim === 'brakeGlow') {
      const std = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (std?.emissive) {
        std.emissive.set('#ff3b30');
        std.emissiveIntensity = brakeHeat;
      }
    }
  });

  const explodeAmt = obj.explodeAmount ?? 0;
  if (absSpeed > 0.25 && explodeAmt < 0.05) {
    const bob = Math.sin(elapsed * (8 + absSpeed * 2.2)) * 0.004 * clamp(absSpeed / 4, 0.2, 1);
    const upperParts = (group.userData.trainUpperParts as THREE.Object3D[] | undefined) ?? [];
    for (const part of upperParts) {
      const rest = part.userData.restPos as THREE.Vector3 | undefined;
      if (rest) {
        part.position.y = rest.y + bob;
      }
    }
  }
}
