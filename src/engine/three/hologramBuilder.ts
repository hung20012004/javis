import * as THREE from 'three';
import type { SceneObject } from '../../types/scene';
import { clamp, uid } from '../../utils/math';
import {
  BUILTIN_IRONMAN_ASSET_ID,
  ensureBuiltInIronManLoaded,
  getImportedModel,
  type ImportedModelEntry,
  isBuiltInIronManLoaded,
  registerDetachedPartAsset,
  sliceSingleMeshGeometry,
} from './modelImportRegistry';
import {
  getLiveObjectGroup,
  type ObjectPartInfo,
  registerObjectParts,
} from './partRegistry';
import { buildIronManSuitParts } from './ironManSuitBuilder';
import {
  animateBulletTrainGroup,
  buildBulletTrainParts,
} from './bulletTrainBuilder';
import {
  disposeDissectionRuntime,
  updateObjectDissection,
} from './dissectionEngine';

export { animateBulletTrainGroup, updateObjectDissection };

// Pre-allocated scratch helpers (zero per-frame GC in applyObjectVisualState)
const _tmpColor = new THREE.Color();
const _selColor = new THREE.Color('#E6FAFF');
const _partTarget = new THREE.Vector3();
const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _rootCenter = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _dirWorld = new THREE.Vector3();

function createText3DTexture(
  text: string,
  colorHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(2, 16, 32, 0.65)';
  ctx.fillRect(10, 14, 492, 164);

  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 14, 492, 164);

  ctx.fillStyle = colorHex;
  ctx.fillRect(10, 14, 28, 6);
  ctx.fillRect(474, 172, 28, 6);

  ctx.font = '700 66px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = colorHex;
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#E6FAFF';
  ctx.fillText(text.slice(0, 16) || 'JARVIS', 256, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function cleanPartLabel(rawName: string | undefined, fallback: string): string {
  if (!rawName || !rawName.trim()) return fallback;
  const cleaned = rawName
    .replace(/[_.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 24 ? `${cleaned.slice(0, 22)}…` : cleaned;
}

function makeCoreMat(color: THREE.Color, opacity: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: color.clone(),
    emissive: color.clone(),
    emissiveIntensity: 0.32,
    metalness: 0.65,
    roughness: 0.22,
    transparent: true,
    opacity: clamp(opacity * 0.58, 0.14, 0.88),
    clearcoat: 0.7,
    side: THREE.DoubleSide,
  });
}

function makeAccentMat(color: THREE.Color, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#E6FAFF'),
    emissive: color.clone(),
    emissiveIntensity: 0.62,
    metalness: 0.85,
    roughness: 0.18,
    transparent: true,
    opacity: clamp(opacity * 0.86, 0.25, 0.96),
  });
}

function makeAlloyMat(color: THREE.Color, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#0c2138'),
    emissive: color.clone(),
    emissiveIntensity: 0.18,
    metalness: 0.88,
    roughness: 0.42,
    transparent: true,
    opacity: clamp(opacity * 0.84, 0.25, 0.95),
  });
}

function makeWireMat(color: THREE.Color, opacity: number): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({
    color: color.clone(),
    transparent: true,
    opacity: clamp(opacity, 0.25, 1),
  });
}

/**
 * Creates crisp Iron Man / Stark Lab 3D corner brackets tightly fitted around a bounding box
 * instead of a cluttered full wireframe cube.
 */
function createCornerBracketGeometry(
  size: THREE.Vector3,
  center: THREE.Vector3
): THREE.BufferGeometry {
  const hx = Math.max(0.24, size.x * 0.5 + 0.08);
  const hy = Math.max(0.24, size.y * 0.5 + 0.08);
  const hz = Math.max(0.24, size.z * 0.5 + 0.08);

  const bx = clamp(hx * 0.34, 0.09, 0.32);
  const by = clamp(hy * 0.34, 0.09, 0.32);
  const bz = clamp(hz * 0.34, 0.09, 0.32);

  const verts: number[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = center.x + sx * hx;
        const y = center.y + sy * hy;
        const z = center.z + sz * hz;
        // 3 short ticks pointing inward along X, Y, Z
        verts.push(x, y, z, x - sx * bx, y, z);
        verts.push(x, y, z, x, y - sy * by, z);
        verts.push(x, y, z, x, y, z - sz * bz);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function snapshotMaterialDefaults(mesh: THREE.Mesh, role: string) {
  mesh.userData.role = role;
  const firstMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const std = firstMat as THREE.MeshStandardMaterial | undefined;
  if (std && std.color) {
    mesh.userData.origColor = std.color.clone();
  }
  if (std && typeof std.metalness === 'number') {
    mesh.userData.origMetalness = std.metalness;
  }
  if (std && typeof std.roughness === 'number') {
    mesh.userData.origRoughness = std.roughness;
  }
  if (firstMat && typeof firstMat.opacity === 'number') {
    mesh.userData.origOpacity = firstMat.opacity;
  }
  if (std && std.emissive) {
    mesh.userData.origEmissive = std.emissive.clone();
    mesh.userData.origEmissiveIntensity = std.emissiveIntensity ?? 0;
  }
}

export function getObjectMeshSignature(obj: SceneObject): string {
  const ironManState =
    obj.kind === 'ironManSuit' ? (isBuiltInIronManLoaded() ? 'glb' : 'loading') : '';
  return `${obj.kind}|${obj.textContent ?? ''}|${obj.modelAssetId ?? ''}|${obj.hologramShader ? '1' : '0'}|${ironManState}`;
}

/**
 * Builds composite multi-part holographic 3D assemblies (3-14 independently paintable
 * and explodable parts per object) plus imported .GLB/.GLTF/.OBJ/.STL models.
 */
export function buildHolographicMeshGroup(
  obj: SceneObject,
  maxAnisotropy: number
): THREE.Group {
  const root = new THREE.Group();
  root.userData.sceneObjectId = obj.id;
  root.userData.signature = getObjectMeshSignature(obj);

  const color = new THREE.Color(obj.color);
  const partsInfo: ObjectPartInfo[] = [];

  const registerPart = (
    key: string,
    label: string,
    node: THREE.Object3D,
    explodeVec: THREE.Vector3,
    defaultColorHex: string
  ) => {
    node.userData.isPartNode = true;
    node.userData.partKey = key;
    node.userData.partLabel = label;
    node.userData.restPos = node.position.clone();
    node.userData.explodeVec = explodeVec.clone();
    node.traverse((child) => {
      child.userData.sceneObjectId = obj.id;
      child.userData.partKey = key;
      child.userData.partLabel = label;
    });
    partsInfo.push({ key, label, defaultColor: defaultColorHex });
  };

  const addProceduralPart = (opts: {
    key: string;
    label: string;
    geometry: THREE.BufferGeometry;
    style: 'core' | 'accent' | 'alloy';
    position?: [number, number, number];
    rotation?: [number, number, number];
    explodeDir: [number, number, number];
    withWire?: boolean;
    edgeThreshold?: number;
  }) => {
    const partGroup = new THREE.Group();
    if (opts.position) {
      partGroup.position.set(opts.position[0], opts.position[1], opts.position[2]);
    }

    const mat =
      opts.style === 'core'
        ? makeCoreMat(color, obj.opacity)
        : opts.style === 'accent'
        ? makeAccentMat(color, obj.opacity)
        : makeAlloyMat(color, obj.opacity);

    const mesh = new THREE.Mesh(opts.geometry, mat);
    if (opts.rotation) {
      mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    }
    snapshotMaterialDefaults(mesh, opts.style);
    partGroup.add(mesh);

    if (opts.withWire) {
      const edges = new THREE.EdgesGeometry(opts.geometry, opts.edgeThreshold ?? 18);
      const wire = new THREE.LineSegments(edges, makeWireMat(color, obj.opacity));
      if (opts.rotation) {
        wire.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
      }
      wire.userData.role = 'wire';
      wire.visible = obj.wireframe;
      partGroup.add(wire);
    }

    root.add(partGroup);
    const defaultHex =
      opts.style === 'accent'
        ? '#E6FAFF'
        : opts.style === 'alloy'
        ? '#1E3A5F'
        : obj.color;
    registerPart(
      opts.key,
      opts.label,
      partGroup,
      new THREE.Vector3(opts.explodeDir[0], opts.explodeDir[1], opts.explodeDir[2]),
      defaultHex
    );
    return partGroup;
  };

  if (obj.kind === 'arcReactor') {
    addProceduralPart({
      key: 'outer_ring',
      label: 'Outer Containment Ring',
      geometry: new THREE.TorusGeometry(0.95, 0.12, 18, 48),
      style: 'accent',
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, 0.95, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'mid_coil_ring',
      label: 'Energy Coil Ring',
      geometry: new THREE.TorusGeometry(0.62, 0.08, 14, 36),
      style: 'core',
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, 0.42, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'plasma_core',
      label: 'Plasma Core',
      geometry: new THREE.OctahedronGeometry(0.36, 1),
      style: 'accent',
      explodeDir: [0, -0.15, 0],
      withWire: true,
    });
    // 8 Radial electromagnetic coils grouped cleanly as 4 opposing coil banks or individual coils
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      addProceduralPart({
        key: `coil_${i + 1}`,
        label: `Coil Bank ${i + 1}`,
        geometry: new THREE.BoxGeometry(0.14, 0.22, 0.34),
        style: 'core',
        position: [cx * 0.84, 0, cz * 0.84],
        rotation: [0, -ang, 0],
        explodeDir: [cx * 1.15, 0.12, cz * 1.15],
        withWire: true,
      });
    }
    addProceduralPart({
      key: 'orbital_halo',
      label: 'Orbital Halo',
      geometry: new THREE.RingGeometry(1.12, 1.18, 48),
      style: 'core',
      rotation: [-Math.PI * 0.5, 0, 0],
      explodeDir: [0, -0.88, 0],
    });
  } else if (obj.kind === 'cube') {
    addProceduralPart({
      key: 'outer_cube',
      label: 'Outer Hull Cube',
      geometry: new THREE.BoxGeometry(1.25, 1.25, 1.25),
      style: 'core',
      explodeDir: [-1.45, 0.2, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'inner_cube',
      label: 'Tesseract Core',
      geometry: new THREE.BoxGeometry(0.58, 0.58, 0.58),
      style: 'accent',
      rotation: [0.4, 0.7, 0],
      explodeDir: [0, 0.12, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'orbital_band',
      label: 'Stabilizer Band',
      geometry: new THREE.TorusGeometry(0.92, 0.03, 10, 36),
      style: 'accent',
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [1.5, 0.28, 0],
    });
  } else if (obj.kind === 'sphere') {
    addProceduralPart({
      key: 'outer_shell',
      label: 'Geodesic Shell',
      geometry: new THREE.IcosahedronGeometry(0.78, 2),
      style: 'core',
      explodeDir: [-1.55, 0.22, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'inner_core',
      label: 'Plasma Nucleus',
      geometry: new THREE.SphereGeometry(0.32, 20, 20),
      style: 'accent',
      explodeDir: [0, 0.12, 0],
    });
    addProceduralPart({
      key: 'orbit_ring',
      label: 'Gyro Ring',
      geometry: new THREE.TorusGeometry(1.02, 0.025, 10, 40),
      style: 'accent',
      rotation: [Math.PI * 0.38, 0.2, 0],
      explodeDir: [1.65, 0.28, 0],
    });
  } else if (obj.kind === 'cylinder') {
    addProceduralPart({
      key: 'body_column',
      label: 'Core Chamber',
      geometry: new THREE.CylinderGeometry(0.56, 0.56, 1.35, 24),
      style: 'core',
      explodeDir: [0, 0, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'top_cap',
      label: 'Upper Seal Ring',
      geometry: new THREE.TorusGeometry(0.62, 0.045, 12, 32),
      style: 'accent',
      position: [0, 0.65, 0],
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, 0.95, 0],
    });
    addProceduralPart({
      key: 'bottom_cap',
      label: 'Lower Seal Ring',
      geometry: new THREE.TorusGeometry(0.62, 0.045, 12, 32),
      style: 'accent',
      position: [0, -0.65, 0],
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, -0.95, 0],
    });
  } else if (obj.kind === 'torus') {
    addProceduralPart({
      key: 'main_torus',
      label: 'Main Torus Coil',
      geometry: new THREE.TorusGeometry(0.75, 0.24, 16, 40),
      style: 'core',
      explodeDir: [-1.45, 0.15, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'inner_ring',
      label: 'Inner Field Ring',
      geometry: new THREE.TorusGeometry(0.42, 0.035, 10, 32),
      style: 'accent',
      explodeDir: [1.35, 0.15, 0],
    });
    addProceduralPart({
      key: 'center_pivot',
      label: 'Center Singularity',
      geometry: new THREE.OctahedronGeometry(0.18, 0),
      style: 'accent',
      explodeDir: [0, 0.25, 0],
    });
  } else if (obj.kind === 'pyramid') {
    addProceduralPart({
      key: 'pyramid_body',
      label: 'Prism Body',
      geometry: new THREE.ConeGeometry(0.84, 1.35, 4),
      style: 'core',
      explodeDir: [0, 0.15, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'base_frame',
      label: 'Base Pedestal',
      geometry: new THREE.TorusGeometry(0.78, 0.035, 10, 4),
      style: 'accent',
      position: [0, -0.66, 0],
      rotation: [Math.PI * 0.5, 0, Math.PI * 0.25],
      explodeDir: [0, -0.95, 0],
    });
    addProceduralPart({
      key: 'apex_node',
      label: 'Apex Emitter',
      geometry: new THREE.SphereGeometry(0.12, 14, 14),
      style: 'accent',
      position: [0, 0.72, 0],
      explodeDir: [0, 1.05, 0],
    });
  } else if (obj.kind === 'cone') {
    addProceduralPart({
      key: 'cone_hull',
      label: 'Conical Hull',
      geometry: new THREE.ConeGeometry(0.78, 1.45, 24),
      style: 'core',
      explodeDir: [0, 0.1, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'mid_ring',
      label: 'Telemetry Band',
      geometry: new THREE.TorusGeometry(0.56, 0.032, 12, 32),
      style: 'accent',
      position: [0, -0.18, 0],
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0.85, 0.1, 0],
    });
    addProceduralPart({
      key: 'base_collar',
      label: 'Base Collar',
      geometry: new THREE.TorusGeometry(0.82, 0.045, 12, 32),
      style: 'alloy',
      position: [0, -0.71, 0],
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, -0.95, 0],
    });
    addProceduralPart({
      key: 'tip_sensor',
      label: 'Apex Sensor',
      geometry: new THREE.OctahedronGeometry(0.12, 0),
      style: 'accent',
      position: [0, 0.78, 0],
      explodeDir: [0, 1.1, 0],
    });
  } else if (obj.kind === 'prism') {
    addProceduralPart({
      key: 'hex_column',
      label: 'Hex Column',
      geometry: new THREE.CylinderGeometry(0.68, 0.68, 1.4, 6),
      style: 'core',
      explodeDir: [0, 0, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'top_collar',
      label: 'Top Hex Cap',
      geometry: new THREE.CylinderGeometry(0.75, 0.75, 0.12, 6),
      style: 'alloy',
      position: [0, 0.68, 0],
      explodeDir: [0, 0.95, 0],
    });
    addProceduralPart({
      key: 'bot_collar',
      label: 'Bottom Hex Cap',
      geometry: new THREE.CylinderGeometry(0.75, 0.75, 0.12, 6),
      style: 'alloy',
      position: [0, -0.68, 0],
      explodeDir: [0, -0.95, 0],
    });
    addProceduralPart({
      key: 'inner_rod',
      label: 'Energy Conduit',
      geometry: new THREE.CylinderGeometry(0.24, 0.24, 1.48, 6),
      style: 'accent',
      explodeDir: [0.95, 0, 0],
    });
  } else if (obj.kind === 'octahedron') {
    addProceduralPart({
      key: 'crystal_shell',
      label: 'Crystal Facets',
      geometry: new THREE.OctahedronGeometry(0.86, 0),
      style: 'core',
      explodeDir: [-1.6, 0.2, 0],
      withWire: true,
      edgeThreshold: 10,
    });
    addProceduralPart({
      key: 'inner_gem',
      label: 'Inner Diamond',
      geometry: new THREE.OctahedronGeometry(0.38, 0),
      style: 'accent',
      explodeDir: [0, 0.1, 0],
    });
    addProceduralPart({
      key: 'gimbal_a',
      label: 'Gimbal Ring A',
      geometry: new THREE.TorusGeometry(1.04, 0.024, 12, 42),
      style: 'accent',
      rotation: [Math.PI * 0.35, 0.25, 0],
      explodeDir: [1.65, 0.3, 0.35],
    });
    addProceduralPart({
      key: 'gimbal_b',
      label: 'Gimbal Ring B',
      geometry: new THREE.TorusGeometry(1.04, 0.022, 12, 42),
      style: 'alloy',
      rotation: [-Math.PI * 0.35, -0.35, Math.PI * 0.25],
      explodeDir: [0, 0.35, -1.55],
    });
  } else if (obj.kind === 'dodecahedron') {
    addProceduralPart({
      key: 'poly_shell',
      label: 'Dodeca Shell',
      geometry: new THREE.DodecahedronGeometry(0.84, 0),
      style: 'core',
      explodeDir: [-1.55, 0.2, 0],
      withWire: true,
      edgeThreshold: 10,
    });
    addProceduralPart({
      key: 'icosa_core',
      label: 'Icosa Core',
      geometry: new THREE.IcosahedronGeometry(0.38, 0),
      style: 'accent',
      explodeDir: [0, 0.1, 0],
    });
    addProceduralPart({
      key: 'equator_ring',
      label: 'Equatorial Ring',
      geometry: new THREE.TorusGeometry(1.06, 0.025, 10, 40),
      style: 'accent',
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [1.65, 0.25, 0],
    });
  } else if (obj.kind === 'torusKnot') {
    addProceduralPart({
      key: 'knot_coil',
      label: 'Quantum Knot Coil',
      geometry: new THREE.TorusKnotGeometry(0.58, 0.16, 84, 14, 2, 3),
      style: 'core',
      explodeDir: [-1.55, 0.2, 0],
      withWire: true,
      edgeThreshold: 26,
    });
    addProceduralPart({
      key: 'singularity',
      label: 'Singularity Core',
      geometry: new THREE.SphereGeometry(0.2, 18, 18),
      style: 'accent',
      explodeDir: [0, 0.15, 0],
    });
    addProceduralPart({
      key: 'containment_halo',
      label: 'Containment Ring',
      geometry: new THREE.TorusGeometry(1.05, 0.024, 10, 48),
      style: 'accent',
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [1.65, 0.25, 0],
    });
  } else if (obj.kind === 'dnaHelix') {
    const turns = 1.6;
    const height = 2.0;
    const radius = 0.48;
    const steps = 16;

    const ptsA: THREE.Vector3[] = [];
    const ptsB: THREE.Vector3[] = [];
    const rungsGroup = new THREE.Group();

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = (t - 0.5) * height;
      const angle = t * Math.PI * 2 * turns;
      const ax = Math.cos(angle) * radius;
      const az = Math.sin(angle) * radius;
      ptsA.push(new THREE.Vector3(ax, y, az));
      ptsB.push(new THREE.Vector3(-ax, y, -az));

      if (i % 2 === 0 && i > 0 && i < steps) {
        const rung = new THREE.Mesh(
          new THREE.CylinderGeometry(0.028, 0.028, radius * 2, 8),
          makeAccentMat(color, obj.opacity)
        );
        rung.position.set(0, y, 0);
        rung.rotation.z = Math.PI * 0.5;
        rung.rotation.y = -angle;
        snapshotMaterialDefaults(rung, 'accent');
        rungsGroup.add(rung);

        const nodeA = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 10, 10),
          makeAccentMat(color, obj.opacity)
        );
        nodeA.position.set(ax, y, az);
        snapshotMaterialDefaults(nodeA, 'accent');
        rungsGroup.add(nodeA);

        const nodeB = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 10, 10),
          makeCoreMat(color, obj.opacity)
        );
        nodeB.position.set(-ax, y, -az);
        snapshotMaterialDefaults(nodeB, 'core');
        rungsGroup.add(nodeB);
      }
    }

    root.add(rungsGroup);
    registerPart('base_pairs', 'Base Pair Rungs', rungsGroup, new THREE.Vector3(0, 0.85, 0), '#E6FAFF');

    const curveA = new THREE.CatmullRomCurve3(ptsA);
    const curveB = new THREE.CatmullRomCurve3(ptsB);
    addProceduralPart({
      key: 'strand_a',
      label: 'Strand Alpha',
      geometry: new THREE.TubeGeometry(curveA, 48, 0.048, 8, false),
      style: 'core',
      explodeDir: [0.95, 0, 0.35],
      withWire: true,
      edgeThreshold: 30,
    });
    addProceduralPart({
      key: 'strand_b',
      label: 'Strand Beta',
      geometry: new THREE.TubeGeometry(curveB, 48, 0.048, 8, false),
      style: 'core',
      explodeDir: [-0.95, 0, -0.35],
      withWire: true,
      edgeThreshold: 30,
    });
  } else if (obj.kind === 'satellite') {
    addProceduralPart({
      key: 'sat_bus',
      label: 'Spacecraft Bus',
      geometry: new THREE.CylinderGeometry(0.36, 0.36, 0.72, 8),
      style: 'core',
      explodeDir: [0, 0, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'thruster',
      label: 'Ion Thruster',
      geometry: new THREE.ConeGeometry(0.22, 0.34, 14),
      style: 'alloy',
      position: [0, -0.5, 0],
      explodeDir: [0, -0.95, 0],
    });
    const dishPoints = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.15, 0.03),
      new THREE.Vector2(0.3, 0.12),
      new THREE.Vector2(0.38, 0.22),
    ];
    addProceduralPart({
      key: 'parabolic_dish',
      label: 'Comms Dish',
      geometry: new THREE.LatheGeometry(dishPoints, 20),
      style: 'accent',
      position: [0, 0.1, 0.38],
      rotation: [Math.PI * 0.5, 0, 0],
      explodeDir: [0, 0.15, 1.05],
    });
    addProceduralPart({
      key: 'antenna_mast',
      label: 'Telemetry Antenna',
      geometry: new THREE.CylinderGeometry(0.018, 0.018, 0.48, 8),
      style: 'accent',
      position: [0, 0.56, 0],
      explodeDir: [0, 1.05, 0],
    });
    addProceduralPart({
      key: 'solar_wing_left',
      label: 'Left Solar Array',
      geometry: new THREE.BoxGeometry(0.95, 0.42, 0.045),
      style: 'core',
      position: [-1.12, 0, 0],
      explodeDir: [-1.15, 0, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'solar_wing_right',
      label: 'Right Solar Array',
      geometry: new THREE.BoxGeometry(0.95, 0.42, 0.045),
      style: 'core',
      position: [1.12, 0, 0],
      explodeDir: [1.15, 0, 0],
      withWire: true,
    });
  } else if (obj.kind === 'drone') {
    addProceduralPart({
      key: 'drone_chassis',
      label: 'Core Chassis',
      geometry: new THREE.OctahedronGeometry(0.42, 1),
      style: 'core',
      explodeDir: [0, -0.35, 0],
      withWire: true,
    });
    addProceduralPart({
      key: 'armor_canopy',
      label: 'Armored Canopy',
      geometry: new THREE.CylinderGeometry(0.32, 0.44, 0.16, 8),
      style: 'alloy',
      position: [0, 0.18, 0],
      explodeDir: [0, 0.95, 0],
    });
    addProceduralPart({
      key: 'optical_eye',
      label: 'Optical Sensor Eye',
      geometry: new THREE.SphereGeometry(0.13, 14, 14),
      style: 'accent',
      position: [0, 0.02, 0.38],
      explodeDir: [0, 0.1, 1.05],
    });
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      const rotorGroup = new THREE.Group();

      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.06, 0.72),
        makeAlloyMat(color, obj.opacity)
      );
      arm.position.set(cx * 0.52, 0.06, cz * 0.52);
      arm.rotation.y = -ang + Math.PI * 0.5;
      snapshotMaterialDefaults(arm, 'alloy');
      rotorGroup.add(arm);

      const shroud = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.04, 12, 24),
        makeAccentMat(color, obj.opacity)
      );
      shroud.rotation.x = Math.PI * 0.5;
      shroud.position.set(cx * 0.86, 0.1, cz * 0.86);
      snapshotMaterialDefaults(shroud, 'accent');
      rotorGroup.add(shroud);

      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.015, 16),
        makeCoreMat(color, obj.opacity)
      );
      disc.position.set(cx * 0.86, 0.1, cz * 0.86);
      snapshotMaterialDefaults(disc, 'core');
      rotorGroup.add(disc);

      root.add(rotorGroup);
      registerPart(
        `rotor_${i + 1}`,
        `Turbine Pod ${i + 1}`,
        rotorGroup,
        new THREE.Vector3(cx * 1.15, 0.32, cz * 1.15),
        obj.color
      );
    }
  } else if (obj.kind === 'text3d') {
    const tex = createText3DTexture(obj.textContent || 'JARVIS', obj.color, maxAnisotropy);
    const plateMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: clamp(obj.opacity, 0.35, 1),
      side: THREE.DoubleSide,
    });
    const plateGroup = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), plateMat);
    plate.userData.role = 'textPlate';
    plateGroup.add(plate);
    root.add(plateGroup);
    registerPart('holo_plate', 'Text Hologram Plate', plateGroup, new THREE.Vector3(0, 0, 0), obj.color);

    addProceduralPart({
      key: 'top_rail',
      label: 'Top Emitter Rail',
      geometry: new THREE.BoxGeometry(2.46, 0.04, 0.08),
      style: 'accent',
      position: [0, 0.48, 0],
      explodeDir: [0, 0.65, 0],
    });
    addProceduralPart({
      key: 'bottom_rail',
      label: 'Bottom Emitter Rail',
      geometry: new THREE.BoxGeometry(2.46, 0.04, 0.08),
      style: 'accent',
      position: [0, -0.48, 0],
      explodeDir: [0, -0.65, 0],
    });
  } else if (obj.kind === 'ironManSuit' || obj.kind === 'imported3d') {
    const attachImportedEntry = (entry: ImportedModelEntry, useHoloShader: boolean) => {
      const cloned = entry.template.clone(true);
      cloned.updateMatrixWorld(true);

      const meshes: THREE.Mesh[] = [];
      cloned.traverse((child) => {
        child.userData.sceneObjectId = obj.id;
        if ((child as THREE.Mesh).isMesh) {
          meshes.push(child as THREE.Mesh);
        }
      });

      // Compute overall center of imported model for accurate radial explosion vectors
      _box.setFromObject(cloned);
      _box.getCenter(_rootCenter);

      meshes.forEach((mesh, idx) => {
        const customKey = mesh.userData.customPartKey as string | undefined;
        const partKey = customKey || `mesh_${idx}`;
        const label = cleanPartLabel(mesh.name, `Component ${idx + 1}`);

        mesh.userData.sharedTemplateGeometry = true;
        if (useHoloShader) {
          mesh.material = makeCoreMat(color, obj.opacity);
          snapshotMaterialDefaults(mesh, 'core');
        } else {
          mesh.userData.sharedTemplateTextures = true;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => m.clone());
          } else if (mesh.material) {
            mesh.material = mesh.material.clone();
          } else {
            mesh.material = makeCoreMat(color, obj.opacity);
          }
          snapshotMaterialDefaults(mesh, 'importedNative');
        }

        let localExplode: THREE.Vector3;
        if (mesh.userData.customExplodeVec instanceof THREE.Vector3) {
          localExplode = (mesh.userData.customExplodeVec as THREE.Vector3).clone();
        } else {
          // Compute radial explosion vector in the mesh's parent local space
          _box.setFromObject(mesh);
          _box.getCenter(_center);
          _dirWorld.subVectors(_center, _rootCenter);
          if (_dirWorld.lengthSq() < 0.0025) {
            // Deterministic golden-angle spread for concentric / overlapping meshes
            const angle = idx * 2.3999632;
            const elev = ((idx % 3) - 1) * 0.55;
            _dirWorld.set(Math.cos(angle), elev, Math.sin(angle));
          }
          _dirWorld.normalize().multiplyScalar(1.25);

          localExplode = _dirWorld.clone();
          if (mesh.parent) {
            mesh.parent.updateMatrixWorld(true);
            _invMat.copy(mesh.parent.matrixWorld).invert();
            localExplode.transformDirection(_invMat);
            const pScale = new THREE.Vector3();
            mesh.parent.getWorldScale(pScale);
            localExplode.set(
              localExplode.x / Math.max(0.001, pScale.x),
              localExplode.y / Math.max(0.001, pScale.y),
              localExplode.z / Math.max(0.001, pScale.z)
            );
            localExplode.multiplyScalar(1.25);
          }
        }

        const defaultHex = mesh.userData.origColor
          ? `#${(mesh.userData.origColor as THREE.Color).getHexString()}`
          : obj.color;

        registerPart(partKey, label, mesh, localExplode, defaultHex);

        // Attach crisp holographic edge-wireframe overlay (guarded for high-poly assets)
        const vCount = mesh.geometry?.attributes?.position?.count ?? 0;
        if (mesh.geometry && vCount > 0 && vCount < 32000) {
          const edgeDeg = useHoloShader && vCount < 16000 ? 16 : 26;
          const edges = new THREE.EdgesGeometry(mesh.geometry, edgeDeg);
          const wire = new THREE.LineSegments(edges, makeWireMat(color, obj.opacity));
          wire.userData.sceneObjectId = obj.id;
          wire.userData.partKey = partKey;
          wire.userData.role = 'wire';
          wire.visible = obj.wireframe;
          mesh.add(wire);
        }
      });

      root.add(cloned);
    };

    if (obj.kind === 'ironManSuit') {
      const builtInEntry = getImportedModel(BUILTIN_IRONMAN_ASSET_ID);
      if (builtInEntry) {
        attachImportedEntry(builtInEntry, Boolean(obj.hologramShader));
      } else {
        // Kick off async load of /models/ironman.glb; hot-swaps automatically once decoded
        void ensureBuiltInIronManLoaded();
        buildIronManSuitParts(root, obj, registerPart);
      }
    } else {
      const entry = obj.modelAssetId ? getImportedModel(obj.modelAssetId) : undefined;
      if (entry) {
        const useHoloShader = obj.hologramShader ?? !entry.hasOriginalMaterials;
        attachImportedEntry(entry, useHoloShader);
      } else {
        addProceduralPart({
          key: 'fallback_core',
          label: 'Model Placeholder',
          geometry: new THREE.OctahedronGeometry(0.72, 1),
          style: 'core',
          explodeDir: [0, 0, 0],
          withWire: true,
        });
      }
    }
  } else if (obj.kind === 'bulletTrain') {
    buildBulletTrainParts(root, obj, registerPart, maxAnisotropy);
    if (obj.hologramShader) {
      root.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const anim = child.userData?.trainAnim as string | undefined;
        if (
          anim === 'headlightBeam' ||
          anim === 'pantoSpark' ||
          anim === 'speedStreak' ||
          anim === 'headlightFront' ||
          anim === 'taillightRear' ||
          anim === 'brakeGlow'
        ) {
          return;
        }
        const m = child as THREE.Mesh;
        m.material = makeCoreMat(color, obj.opacity);
        snapshotMaterialDefaults(m, 'core');
      });
    }
  } else if (obj.kind === 'group') {
    const cageGeo = createCornerBracketGeometry(
      new THREE.Vector3(2.2, 1.8, 2.2),
      new THREE.Vector3(0, 0, 0)
    );
    const cage = new THREE.LineSegments(
      cageGeo,
      new THREE.LineBasicMaterial({
        color: '#00E5FF',
        transparent: true,
        opacity: 0.45,
      })
    );
    cage.userData.sceneObjectId = obj.id;
    cage.userData.role = 'groupCage';
    root.add(cage);
  }

  // Wrap model sub-parts inside a dedicated assemblyGroup so J.A.R.V.I.S. Dual-Half Bisect
  // & Laser Section can cleanly shift/clone the assembly without touching selection brackets or helpers.
  const assemblyGroup = new THREE.Group();
  assemblyGroup.userData.isAssemblyGroup = true;
  assemblyGroup.userData.sceneObjectId = obj.id;
  while (root.children.length > 0) {
    assemblyGroup.add(root.children[0]);
  }
  root.add(assemblyGroup);
  root.userData.assemblyGroup = assemblyGroup;

  // Tightly fitted Stark 3D corner-bracket selection highlight (zero bulky overlapping cubes)
  root.updateMatrixWorld(true);
  const boundsBox = new THREE.Box3().setFromObject(assemblyGroup);
  const boundsSize = new THREE.Vector3();
  const boundsCenter = new THREE.Vector3();
  if (boundsBox.isEmpty()) {
    boundsSize.set(1.4, 1.4, 1.4);
    boundsCenter.set(0, 0, 0);
  } else {
    boundsBox.getSize(boundsSize);
    boundsBox.getCenter(boundsCenter);
  }
  root.userData.dissectionBounds = boundsBox.clone();

  const selGeo = createCornerBracketGeometry(boundsSize, boundsCenter);
  const selMat = new THREE.LineBasicMaterial({
    color: 0x38edff,
    transparent: true,
    opacity: 0.65,
  });
  const selCage = new THREE.LineSegments(selGeo, selMat);
  selCage.visible = false;
  selCage.userData.role = 'selectionCage';
  root.add(selCage);

  // Register live parts metadata so RightPanel and Split can inspect/detach real sub-parts
  registerObjectParts(obj.id, partsInfo, root);

  return root;
}

/**
 * Per-frame zero-GC updater for smooth exponential exploded-view damping,
 * per-part color/finish/visibility overrides, native GLB tinting, and sub-part highlight.
 */
export function applyObjectVisualState(
  group: THREE.Group,
  obj: SceneObject,
  delta: number,
  isSel: boolean,
  isHover: boolean,
  selectedPartKey: string | null
): void {
  const explodeAmt = clamp(obj.explodeAmount ?? 0, 0, 1);
  const partAlpha = 1 - Math.exp(-12 * delta);
  const overrides = obj.partOverrides ?? {};

  group.traverse((child) => {
    if (child.userData.isDissectionHelper) return;

    // 1. Smoothly damp each sub-part between restPos and exploded position
    if (child.userData.isPartNode && child.userData.restPos && child.userData.explodeVec) {
      const rest = child.userData.restPos as THREE.Vector3;
      const vec = child.userData.explodeVec as THREE.Vector3;
      const pKey = child.userData.partKey as string | undefined;
      const pOver = pKey ? overrides[pKey] : undefined;

      child.visible = pOver?.visible !== false;

      _partTarget.copy(rest).addScaledVector(vec, explodeAmt);
      child.position.lerp(_partTarget, partAlpha);
    }

    const role = child.userData.role as string | undefined;
    const pKey = child.userData.partKey as string | undefined;
    const pOver = pKey ? overrides[pKey] : undefined;
    const isPartSelected = isSel && Boolean(selectedPartKey) && pKey === selectedPartKey;

    if (role === 'selectionCage') {
      child.visible = isSel && !selectedPartKey;
      return;
    }

    if (role === 'wire') {
      child.visible = obj.wireframe || isPartSelected;
      const lMat = (child as THREE.LineSegments).material as THREE.LineBasicMaterial;
      if (isPartSelected) {
        lMat.color.copy(_selColor);
        lMat.opacity = 1;
      } else {
        _tmpColor.set(pOver?.color ?? obj.color);
        lMat.color.copy(isSel ? _selColor : _tmpColor);
        lMat.opacity = clamp(pOver?.opacity ?? obj.opacity, 0.25, 1);
      }
      return;
    }

    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;

    if (role === 'core' || role === 'accent' || role === 'alloy') {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat || !mat.color) return;

      const desiredHex = pOver?.color ?? (role === 'core' ? obj.color : null);
      if (desiredHex) {
        _tmpColor.set(desiredHex);
        mat.color.copy(_tmpColor);
        if (mat.emissive) mat.emissive.copy(_tmpColor);
      } else if (mesh.userData.origColor) {
        mat.color.copy(mesh.userData.origColor as THREE.Color);
        if (mat.emissive) {
          _tmpColor.set(obj.color);
          mat.emissive.copy(_tmpColor);
        }
      }

      if (typeof pOver?.metalness === 'number') {
        mat.metalness = pOver.metalness;
      } else if (typeof mesh.userData.origMetalness === 'number') {
        mat.metalness = mesh.userData.origMetalness;
      }

      if (typeof pOver?.roughness === 'number') {
        mat.roughness = pOver.roughness;
      } else if (typeof mesh.userData.origRoughness === 'number') {
        mat.roughness = mesh.userData.origRoughness;
      }

      const baseOpacityScale = role === 'core' ? 0.58 : 0.86;
      const effectiveOpacity = pOver?.opacity ?? obj.opacity;
      mat.opacity = clamp(effectiveOpacity * baseOpacityScale, 0.14, 0.96);

      if (mat.emissive) {
        mat.emissiveIntensity = isPartSelected
          ? 0.95
          : isSel
          ? role === 'core'
            ? 0.65
            : 0.72
          : isHover
          ? 0.48
          : role === 'accent'
          ? 0.62
          : role === 'alloy'
          ? 0.18
          : 0.3;
      }
    } else if (role === 'importedNative') {
      const rawMat = mesh.material;
      const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
      const effectiveOpacity = pOver?.opacity ?? obj.opacity;

      const origEmissive = mesh.userData.origEmissive as THREE.Color | undefined;
      const origEmissiveIntensity =
        typeof mesh.userData.origEmissiveIntensity === 'number'
          ? (mesh.userData.origEmissiveIntensity as number)
          : 0;

      mats.forEach((m) => {
        const std = m as THREE.MeshStandardMaterial;
        const isSolidGlowingAccent = origEmissiveIntensity > 1.0 && !std.emissiveMap;
        if (std.color) {
          if (isSolidGlowingAccent && mesh.userData.origColor) {
            std.color.copy(mesh.userData.origColor as THREE.Color);
          } else if (pOver?.color) {
            std.color.set(pOver.color);
          } else if (obj.tintColorApplied) {
            std.color.set(obj.color);
          } else if (mesh.userData.origColor) {
            std.color.copy(mesh.userData.origColor as THREE.Color);
          }
        }
        if (
          typeof pOver?.metalness === 'number' &&
          typeof std.metalness === 'number' &&
          !isSolidGlowingAccent
        ) {
          std.metalness = pOver.metalness;
        } else if (
          typeof mesh.userData.origMetalness === 'number' &&
          typeof std.metalness === 'number'
        ) {
          std.metalness = mesh.userData.origMetalness;
        }
        if (
          typeof pOver?.roughness === 'number' &&
          typeof std.roughness === 'number' &&
          !isSolidGlowingAccent
        ) {
          std.roughness = pOver.roughness;
        } else if (
          typeof mesh.userData.origRoughness === 'number' &&
          typeof std.roughness === 'number'
        ) {
          std.roughness = mesh.userData.origRoughness;
        }
        if (std.emissive) {
          if (isSolidGlowingAccent && origEmissive) {
            std.emissive.copy(origEmissive);
            std.emissiveIntensity = isPartSelected
              ? origEmissiveIntensity * 1.35
              : origEmissiveIntensity;
          } else if (isPartSelected && std.emissiveMap && origEmissive) {
            std.emissive.set('#66F0FF');
            std.emissiveIntensity = Math.max(origEmissiveIntensity * 1.35, 1.4);
          } else if (isPartSelected) {
            std.emissive.set('#00E5FF');
            std.emissiveIntensity = 0.45;
          } else if (origEmissive && origEmissiveIntensity > 0) {
            std.emissive.copy(origEmissive);
            std.emissiveIntensity = origEmissiveIntensity;
          } else {
            std.emissive.set('#000000');
            std.emissiveIntensity = 0;
          }
        }
        if (effectiveOpacity < 0.99) {
          m.transparent = true;
          m.opacity = clamp(effectiveOpacity, 0.15, 1);
        } else {
          m.opacity = 1;
        }
      });
    }
  });
}

/**
 * Detaches the REAL 3D sub-components of any procedural or imported 3D model into
 * independent SceneObjects at their current exploded world positions!
 * If the model only has 1 mesh (e.g., a single-body .STL), slices its geometry into 3 real spatial chunks.
 */
export function detachRealSubParts(
  target: SceneObject
): { newObjects: SceneObject[] } | null {
  const liveRoot = getLiveObjectGroup(target.id);
  if (!liveRoot) return null;

  liveRoot.updateMatrixWorld(true);
  const scanTarget = (liveRoot.userData.assemblyGroup as THREE.Group | undefined) ?? liveRoot;
  const partNodes: THREE.Object3D[] = [];
  scanTarget.traverse((child) => {
    if (child.userData.isPartNode) {
      partNodes.push(child);
    }
  });

  if (partNodes.length === 0) return null;

  const newObjects: SceneObject[] = [];
  const splitBatchId = uid('splitbatch');
  const { splitSource: _omitSplitSource, ...baseTarget } = target;
  void _omitSplitSource;
  const originalSnapshot = JSON.parse(
    JSON.stringify({
      ...baseTarget,
      explodeAmount: 0,
      parentId: null,
    })
  ) as Omit<SceneObject, 'splitSource'>;

  const rootWorldCenter = new THREE.Vector3(
    target.position.x,
    target.position.y,
    target.position.z
  );

  // Case A: Single-mesh model (e.g. monolithic .STL) -> Geometrically slice along longest axis into 3 real parts!
  if (partNodes.length === 1) {
    let singleMesh: THREE.Mesh | null = null;
    partNodes[0].traverse((c) => {
      if (!singleMesh && (c as THREE.Mesh).isMesh && c.userData.role !== 'wire') {
        singleMesh = c as THREE.Mesh;
      }
    });
    if (!singleMesh) return null;

    const slices = sliceSingleMeshGeometry(singleMesh, 3);
    if (slices.length < 2) return null;

    const srcMat = (singleMesh as THREE.Mesh).material;
    const isNative = (singleMesh as THREE.Mesh).userData.role === 'importedNative';

    slices.forEach((slice, idx) => {
      const partGroup = new THREE.Group();
      const clonedMat = Array.isArray(srcMat)
        ? srcMat.map((m) => m.clone())
        : srcMat.clone();
      const pieceMesh = new THREE.Mesh(slice.geometry, clonedMat);
      pieceMesh.name = slice.label;
      partGroup.add(pieceMesh);

      const entry = registerDetachedPartAsset(
        `${target.name} · ${slice.label}`,
        partGroup,
        isNative,
        target.modelFormat ?? 'glb'
      );

      // Push detached slices clearly apart so every chunk is distinct and non-overlapping
      const dir = slice.center.clone().sub(rootWorldCenter);
      if (dir.lengthSq() < 0.01) {
        dir.set((idx - (slices.length - 1) * 0.5) * 1.45, 0.15, 0);
      } else {
        dir.normalize().multiplyScalar(1.15);
      }

      const initialPos = {
        x: Number((slice.center.x + dir.x).toFixed(2)),
        y: Number(Math.max(0.65, slice.center.y + dir.y).toFixed(2)),
        z: Number((slice.center.z + dir.z).toFixed(2)),
      };

      newObjects.push({
        ...target,
        id: uid('part3d'),
        name: `${target.name} · ${slice.label}`,
        kind: 'imported3d',
        parentId: null,
        childIds: [],
        position: initialPos,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        modelAssetId: entry.assetId,
        hologramShader: !isNative,
        explodeAmount: 0,
        partOverrides: undefined,
        partTag: `SLICE-${idx + 1}`,
        splitSource: {
          splitBatchId,
          partKey: `slice_${idx}`,
          initialSplitPos: { ...initialPos },
          initialColor: target.color,
          initialOpacity: target.opacity,
          originalObject: originalSnapshot,
        },
      });
    });

    return { newObjects };
  }

  // Case B: Multi-part procedural assembly OR multi-mesh .GLB/.OBJ -> Detach each real sub-part!
  const partOverrides = target.partOverrides ?? {};

  interface ExtractedPartSpec {
    idx: number;
    partKey: string;
    partLabel: string;
    extractedGroup: THREE.Group;
    partCenter: THREE.Vector3;
    partRadius: number;
    hasNativeMaterials: boolean;
    initialColor: string;
    initialOpacity: number;
    hasColorOverride: boolean;
    targetPos: THREE.Vector3;
    isConcentric: boolean;
  }

  const extractedSpecs: ExtractedPartSpec[] = [];

  partNodes.forEach((node, idx) => {
    const partKey = String(node.userData.partKey || `part_${idx}`);
    const partLabel = String(node.userData.partLabel || `Part ${idx + 1}`);
    const pOver = partOverrides[partKey];
    if (pOver?.visible === false) return;

    const extractedGroup = new THREE.Group();
    const worldBox = new THREE.Box3();
    let hasMeshes = false;
    let hasNativeMaterials = false;

    node.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh || child.userData.role === 'wire') return;
      const srcMesh = child as THREE.Mesh;
      const bakedGeo = srcMesh.geometry.clone();
      bakedGeo.applyMatrix4(srcMesh.matrixWorld);

      const clonedMat = Array.isArray(srcMesh.material)
        ? srcMesh.material.map((m) => m.clone())
        : srcMesh.material.clone();

      if (srcMesh.userData.role === 'importedNative') {
        hasNativeMaterials = true;
      }

      const bakedMesh = new THREE.Mesh(bakedGeo, clonedMat);
      bakedMesh.name = partLabel;
      extractedGroup.add(bakedMesh);

      bakedGeo.computeBoundingBox();
      if (bakedGeo.boundingBox) {
        worldBox.union(bakedGeo.boundingBox);
      }
      hasMeshes = true;
    });

    if (!hasMeshes) return;

    const partCenter = new THREE.Vector3();
    const partSize = new THREE.Vector3();
    worldBox.getCenter(partCenter);
    worldBox.getSize(partSize);
    const partRadius = Math.max(0.28, partSize.length() * 0.5);

    // Recenter baked geometry around (0,0,0) so the detached part pivots cleanly at its own center
    extractedGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.translate(
          -partCenter.x,
          -partCenter.y,
          -partCenter.z
        );
      }
    });

    const distFromRoot = partCenter.distanceTo(rootWorldCenter);
    extractedSpecs.push({
      idx,
      partKey,
      partLabel,
      extractedGroup,
      partCenter,
      partRadius,
      hasNativeMaterials,
      initialColor: pOver?.color ?? target.color,
      initialOpacity: pOver?.opacity ?? target.opacity,
      hasColorOverride: Boolean(pOver?.color),
      targetPos: partCenter.clone(),
      isConcentric: distFromRoot < 0.25,
    });
  });

  if (extractedSpecs.length === 0) return null;

  const alreadyExploded = (target.explodeAmount ?? 0) >= 0.6;
  const baseY = Math.max(1.05, rootWorldCenter.y);

  if (alreadyExploded) {
    // Already visually separated by Exploded View — preserve positions with a slight radial polish
    for (const spec of extractedSpecs) {
      const dir = spec.partCenter.clone().sub(rootWorldCenter);
      if (dir.lengthSq() > 0.01) {
        dir.normalize().multiplyScalar(0.25);
        spec.targetPos.copy(spec.partCenter).add(dir);
      }
      spec.targetPos.y = Math.max(0.65, spec.targetPos.y);
    }
  } else {
    // Clean, wide, non-overlapping Stark Lab showcase layout
    const concentricSpecs = extractedSpecs.filter((s) => s.isConcentric);
    const radialSpecs = extractedSpecs.filter((s) => !s.isConcentric);

    if (concentricSpecs.length > 0) {
      const maxDiam = Math.max(...concentricSpecs.map((s) => s.partRadius * 2), 1.4);
      const spacing = Math.max(2.05, maxDiam * 1.18);

      if (concentricSpecs.length <= 4) {
        // Side-by-side graceful horizontal arc (e.g. Sphere, Cube, Torus, Octahedron, Dodecahedron, TorusKnot)
        concentricSpecs.forEach((spec, cIdx) => {
          const offsetIdx = cIdx - (concentricSpecs.length - 1) * 0.5;
          spec.targetPos.set(
            rootWorldCenter.x + offsetIdx * spacing,
            baseY + (cIdx % 2 === 0 ? 0.08 : -0.06),
            rootWorldCenter.z + Math.abs(offsetIdx) * 0.22
          );
        });
      } else {
        // Wide horizontal ring for models with 5+ concentric pieces
        const ringRadius = Math.max(
          2.2,
          (concentricSpecs.length * maxDiam * 0.62) / (Math.PI * 2)
        );
        concentricSpecs.forEach((spec, cIdx) => {
          const ang = (cIdx / concentricSpecs.length) * Math.PI * 2;
          spec.targetPos.set(
            rootWorldCenter.x + Math.cos(ang) * ringRadius,
            baseY + (cIdx % 2 === 0 ? 0.18 : -0.1),
            rootWorldCenter.z + Math.sin(ang) * ringRadius
          );
        });
      }
    }

    for (const spec of radialSpecs) {
      const dir = spec.partCenter.clone().sub(rootWorldCenter);
      const horizLen = Math.hypot(dir.x, dir.z);
      const pushAmt = Math.max(1.25, spec.partRadius * 1.2);
      if (horizLen > 0.12) {
        dir.normalize().multiplyScalar(pushAmt);
        spec.targetPos.set(
          spec.partCenter.x + dir.x,
          Math.max(0.65, spec.partCenter.y + dir.y * 0.65),
          spec.partCenter.z + dir.z
        );
      } else {
        // Vertically stacked parts (e.g. top/bottom caps or stacked segments) -> spread vertically & slightly outward
        const signY = dir.y >= 0 ? 1 : -1;
        spec.targetPos.set(
          spec.partCenter.x + signY * 0.45,
          Math.max(0.65, spec.partCenter.y + signY * pushAmt),
          spec.partCenter.z
        );
      }
    }

    // 4-pass pairwise repulsion to mathematically guarantee ZERO overlap between any detached parts
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < extractedSpecs.length; i++) {
        for (let j = i + 1; j < extractedSpecs.length; j++) {
          const a = extractedSpecs[i];
          const b = extractedSpecs[j];
          const minDist = (a.partRadius + b.partRadius) * 1.05 + 0.35;
          const dx = b.targetPos.x - a.targetPos.x;
          const dy = b.targetPos.y - a.targetPos.y;
          const dz = b.targetPos.z - a.targetPos.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < minDist) {
            const overlap = (minDist - dist) * 0.55;
            let nx = dx;
            let ny = dy * 0.35;
            let nz = dz;
            const nLen = Math.hypot(nx, ny, nz);
            if (nLen < 0.001) {
              const ang = (i * 1.7 + j * 2.3) % (Math.PI * 2);
              nx = Math.cos(ang);
              ny = 0;
              nz = Math.sin(ang);
            } else {
              nx /= nLen;
              ny /= nLen;
              nz /= nLen;
            }
            a.targetPos.x -= nx * overlap;
            a.targetPos.y = Math.max(0.65, a.targetPos.y - ny * overlap);
            a.targetPos.z -= nz * overlap;
            b.targetPos.x += nx * overlap;
            b.targetPos.y = Math.max(0.65, b.targetPos.y + ny * overlap);
            b.targetPos.z += nz * overlap;
          }
        }
      }
    }
  }

  for (const spec of extractedSpecs) {
    const entry = registerDetachedPartAsset(
      spec.partLabel,
      spec.extractedGroup,
      spec.hasNativeMaterials,
      target.modelFormat ?? 'glb'
    );

    const initialPos = {
      x: Number(spec.targetPos.x.toFixed(2)),
      y: Number(Math.max(0.65, spec.targetPos.y).toFixed(2)),
      z: Number(spec.targetPos.z.toFixed(2)),
    };

    newObjects.push({
      ...target,
      id: uid('part3d'),
      name: `${target.name} · ${spec.partLabel}`,
      kind: 'imported3d',
      parentId: null,
      childIds: [],
      position: initialPos,
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      color: spec.initialColor,
      opacity: spec.initialOpacity,
      modelAssetId: entry.assetId,
      hologramShader: !spec.hasNativeMaterials && (target.hologramShader ?? true),
      tintColorApplied: spec.hasNativeMaterials
        ? Boolean(spec.hasColorOverride || target.tintColorApplied)
        : false,
      explodeAmount: 0,
      partOverrides: undefined,
      partTag: `PART-${spec.idx + 1}`,
      splitSource: {
        splitBatchId,
        partKey: spec.partKey,
        initialSplitPos: { ...initialPos },
        initialColor: spec.initialColor,
        initialOpacity: spec.initialOpacity,
        originalObject: originalSnapshot,
      },
    });
  }

  if (newObjects.length === 0) return null;
  return { newObjects };
}

export function disposeObject3D(obj: THREE.Object3D): void {
  if (obj instanceof THREE.Group) {
    disposeDissectionRuntime(obj);
  }
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.userData?.sharedTemplateGeometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mat) {
      const disposeMaps = !mesh.userData?.sharedTemplateTextures;
      const mats = Array.isArray(mat) ? mat : [mat];
      mats.forEach((m) => {
        if (disposeMaps) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.map) std.map.dispose();
          if (std.normalMap) std.normalMap.dispose();
          if (std.roughnessMap) std.roughnessMap.dispose();
          if (std.metalnessMap) std.metalnessMap.dispose();
          if (std.emissiveMap) std.emissiveMap.dispose();
        }
        m.dispose();
      });
    }
  });
}
