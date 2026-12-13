import * as THREE from 'three';
import type {
  DissectionAxis,
  DissectionMode,
  DissectionState,
  SceneObject,
} from '../../types/scene';
import { clamp } from '../../utils/math';

export const DEFAULT_DISSECTION_STATE: DissectionState = {
  mode: 'none',
  axis: 'x',
  sliceOffset: 0,
  bisectGap: 0.48,
  peelDepth: 0.42,
  autoScan: false,
  showCallouts: true,
  xrayShellOpacity: 0.16,
};

export const DISSECTION_MODE_META: Record<
  DissectionMode,
  { label: string; shortLabel: string; description: string }
> = {
  none: {
    label: 'Nguyên khối',
    shortLabel: 'Nguyên khối',
    description: 'Hiển thị vật thể hoàn chỉnh nguyên bản.',
  },
  bisect: {
    label: 'Tách đôi Laser',
    shortLabel: 'Tách đôi',
    description: 'Cắt đôi vật thể thành 2 nửa đối xứng với khe hở và mặt phẳng tia laser ở giữa.',
  },
  section: {
    label: 'Mặt cắt Quét',
    shortLabel: 'Mặt cắt',
    description: 'Cắt mặt cắt kỹ thuật theo trục X/Y/Z để soi cấu trúc bên trong theo thời gian thực.',
  },
  layerPeel: {
    label: 'Bóc lớp Đồng tâm',
    shortLabel: 'Bóc lớp',
    description: 'Bóc dần từng tầng từ vỏ ngoài → khung kết cấu → nội thất → lõi năng lượng.',
  },
  blueprint: {
    label: 'Bản vẽ Kỹ thuật',
    shortLabel: 'Bản vẽ',
    description: 'Phân rã kèm tia dẫn hướng 3D nối từng bộ phận về vị trí lắp ráp và nhãn gọi tên.',
  },
  xray: {
    label: 'Quét X-Quang',
    shortLabel: 'X-Quang',
    description: 'Vỏ ngoài hóa hologram trong suốt, giữ nguyên động cơ & lõi bên trong cùng tia quét.',
  },
};

// Zero-GC scratch helpers
const _normalLocal = new THREE.Vector3();
const _normalWorld = new THREE.Vector3();
const _normalNegWorld = new THREE.Vector3();
const _cutLocal = new THREE.Vector3();
const _cutWorldA = new THREE.Vector3();
const _cutWorldB = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _boundsSize = new THREE.Vector3();
const _boundsCenter = new THREE.Vector3();
const _targetShift = new THREE.Vector3();
const _partPos = new THREE.Vector3();
const _peelTarget = new THREE.Vector3();

interface DissectionRuntime {
  clipPlaneA: THREE.Plane;
  clipPlaneB: THREE.Plane;
  currentGap: number;
  currentPeel: number;
  twinGroup: THREE.Group | null;
  laserGroup: THREE.Group | null;
  blueprintGroup: THREE.Group | null;
  railLines: THREE.LineSegments | null;
  calloutSprites: Array<{
    sprite: THREE.Sprite;
    partNode: THREE.Object3D;
    offsetY: number;
  }>;
  lastMode: DissectionMode;
  materialsModified: boolean;
}

let cachedLaserTex: THREE.CanvasTexture | null = null;

function getLaserGridTexture(): THREE.CanvasTexture {
  if (cachedLaserTex) return cachedLaserTex;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Translucent cyan holographic energy wash
  const rad = ctx.createRadialGradient(size / 2, size / 2, 24, size / 2, size / 2, size * 0.56);
  rad.addColorStop(0, 'rgba(0, 229, 255, 0.22)');
  rad.addColorStop(0.65, 'rgba(22, 119, 255, 0.10)');
  rad.addColorStop(1, 'rgba(0, 229, 255, 0.02)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Fine calibration grid
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.26)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let i = step; i < size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 12);
    ctx.lineTo(i, size - 12);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(12, i);
    ctx.lineTo(size - 12, i);
    ctx.stroke();
  }

  // Center crosshair & concentric scanner ring
  ctx.strokeStyle = 'rgba(230, 250, 255, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 128, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Outer perimeter frame + Stark corner brackets
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.strokeStyle = '#E6FAFF';
  ctx.lineWidth = 5;
  const b = 42;
  const corners: Array<[number, number, number, number]> = [
    [10, 10, 1, 1],
    [size - 10, 10, -1, 1],
    [10, size - 10, 1, -1],
    [size - 10, size - 10, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * b, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * b);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedLaserTex = tex;
  return tex;
}

function createCalloutTexture(label: string, index: number, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 76;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Dark Stark telemetry backing
  ctx.fillStyle = 'rgba(2, 14, 28, 0.88)';
  ctx.fillRect(6, 10, 372, 56);

  // Crisp cyan outer hairline + corner accent
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 10, 372, 56);

  ctx.fillStyle = '#00E5FF';
  ctx.fillRect(6, 10, 10, 56);

  // Index number
  const numStr = String(index + 1).padStart(2, '0');
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillStyle = '#00E5FF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(numStr, 26, 39);

  // Clean part label (strip leading "1. " if already present)
  const cleanLabel = label.replace(/^\d+\.\s*/, '').slice(0, 22);
  ctx.font = '600 21px "Oxanium", sans-serif';
  ctx.fillStyle = '#E6FAFF';
  ctx.fillText(cleanLabel, 66, 39);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createLaserPlaneGroup(): THREE.Group {
  const g = new THREE.Group();
  g.userData.isDissectionHelper = true;

  const planeMat = new THREE.MeshBasicMaterial({
    map: getLaserGridTexture(),
    color: new THREE.Color('#00E5FF'),
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), planeMat);
  sheet.userData.laserRole = 'sheet';
  sheet.renderOrder = 20;
  g.add(sheet);

  // Animated bright scan bar moving across the cut sheet
  const barMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#E6FAFF'),
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.035), barMat);
  bar.userData.laserRole = 'scanBar';
  bar.renderOrder = 21;
  g.add(bar);

  // Outer perimeter glowing frame
  const edgeGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.01, 1.01));
  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#00E5FF'),
    transparent: true,
    opacity: 0.92,
  });
  const frame = new THREE.LineSegments(edgeGeo, edgeMat);
  frame.userData.laserRole = 'frame';
  frame.renderOrder = 22;
  g.add(frame);

  return g;
}

/**
 * Classifies any 3D sub-part into 4 concentric engineering tiers for Layer Peel & X-Ray:
 *   Tier 1 = Outer shell / Roof / Fairing / Armor plates (peels first, X-Ray ghost)
 *   Tier 2 = Secondary structure / Nose / Wings / Limbs (peels second, X-Ray ghost)
 *   Tier 3 = Interior / Cockpit / Cabin / Bogies / Chassis (peels third, solid in X-Ray)
 *   Tier 4 = Core / Traction engine / Battery / Plasma core / Track (always solid anchor)
 */
export function classifyPartTier(
  partKey: string,
  partLabel: string,
  idx: number,
  totalParts: number
): 1 | 2 | 3 | 4 {
  const k = `${partKey} ${partLabel}`.toLowerCase();

  // Tier 4 — Innermost power core, engines, battery, plasma nucleus, rail track
  if (
    /traction|engine|battery|plasma|singularity|inner_core|inner_cube|inner_gem|icosa_core|arc_core|rail_track|energy_conduit|inner_rod/.test(
      k
    )
  ) {
    return 4;
  }

  // Tier 3 — Interior cabin, cockpit, chassis spine, bogies, bus, base pairs
  if (
    /cockpit|cabin|interior|chassis|bogie|sat_bus|drone_chassis|base_pair|torso|center_pivot/.test(
      k
    )
  ) {
    return 3;
  }

  // Tier 1 — Outermost roof, fairing, side hulls, outer shells, armor canopy
  if (
    /roof|fairing|side_hull|outer_|armor_canopy|poly_shell|crystal_shell|cone_hull|pyramid_body|hex_column|body_column|main_torus|knot_coil|helmet|shoulder/.test(
      k
    )
  ) {
    return 1;
  }

  // Tier 2 — Secondary wings, nose, coach body, limbs, coils, pantograph, rings
  if (
    /nose|coach_body|pantograph|wing|rotor|coil|ring|halo|gimbal|arm|leg|dish|antenna|thruster|strand|cap|collar|band/.test(
      k
    )
  ) {
    return 2;
  }

  // Fallback for arbitrary imported GLB/OBJ models: distribute evenly across tiers 1..4
  if (totalParts <= 1) return 4;
  const frac = idx / Math.max(1, totalParts - 1);
  if (frac < 0.34) return 1;
  if (frac < 0.65) return 2;
  if (frac < 0.88) return 3;
  return 4;
}

function getOrCreateRuntime(root: THREE.Group): DissectionRuntime {
  let rt = root.userData.dissectionRuntime as DissectionRuntime | undefined;
  if (!rt) {
    rt = {
      clipPlaneA: new THREE.Plane(new THREE.Vector3(1, 0, 0), 0),
      clipPlaneB: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0),
      currentGap: 0,
      currentPeel: 0,
      twinGroup: null,
      laserGroup: null,
      blueprintGroup: null,
      railLines: null,
      calloutSprites: [],
      lastMode: 'none',
      materialsModified: false,
    };
    root.userData.dissectionRuntime = rt;
  }
  return rt;
}

function getAssemblyGroup(root: THREE.Group): THREE.Group {
  return (root.userData.assemblyGroup as THREE.Group | undefined) ?? root;
}

function getLocalBounds(root: THREE.Group, assembly: THREE.Group): THREE.Box3 {
  let box = root.userData.dissectionBounds as THREE.Box3 | undefined;
  if (!box || box.isEmpty()) {
    assembly.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    box = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    assembly.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const role = child.userData.role as string | undefined;
      if (role === 'selectionCage' || role === 'wire' || child.userData.isDissectionHelper) return;
      const anim = child.userData.trainAnim as string | undefined;
      if (anim === 'headlightBeam' || anim === 'speedStreak') return;
      const m = child as THREE.Mesh;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox) {
        tmpBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        box!.union(tmpBox);
      }
    });
    if (box.isEmpty()) {
      box.set(new THREE.Vector3(-0.9, -0.9, -0.9), new THREE.Vector3(0.9, 0.9, 0.9));
    }
    root.userData.dissectionBounds = box;
  }
  return box;
}

function forEachAssemblyMaterial(
  target: THREE.Object3D,
  fn: (mat: THREE.Material, mesh: THREE.Mesh) => void
) {
  target.traverse((child) => {
    if (child.userData.isDissectionHelper) return;
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const raw = mesh.material;
    if (Array.isArray(raw)) {
      raw.forEach((m) => fn(m, mesh));
    } else if (raw) {
      fn(raw, mesh);
    }
  });
}

function snapshotMaterialDissectionDefaults(mat: THREE.Material) {
  if (mat.userData.origSide === undefined) {
    mat.userData.origSide = mat.side;
  }
  if (mat.userData.origDepthWrite === undefined) {
    mat.userData.origDepthWrite = mat.depthWrite;
  }
  if (mat.userData.origTransparent === undefined) {
    mat.userData.origTransparent = mat.transparent;
  }
}

function applyClippingToGroup(target: THREE.Object3D, planes: THREE.Plane[] | null) {
  forEachAssemblyMaterial(target, (mat) => {
    snapshotMaterialDissectionDefaults(mat);
    if (planes && planes.length > 0) {
      mat.clippingPlanes = planes;
      mat.clipShadows = true;
      mat.side = THREE.DoubleSide;
    } else {
      if (mat.clippingPlanes && mat.clippingPlanes.length > 0) {
        mat.clippingPlanes = [];
      }
      if (mat.userData.origSide !== undefined) {
        mat.side = mat.userData.origSide as THREE.Side;
      }
    }
  });
}

function restoreMaterialsIfNeeded(assembly: THREE.Group, rt: DissectionRuntime) {
  if (!rt.materialsModified) return;
  forEachAssemblyMaterial(assembly, (mat) => {
    if (mat.clippingPlanes && mat.clippingPlanes.length > 0) {
      mat.clippingPlanes = [];
    }
    if (mat.userData.origSide !== undefined) {
      mat.side = mat.userData.origSide as THREE.Side;
    }
    if (mat.userData.origDepthWrite !== undefined) {
      mat.depthWrite = mat.userData.origDepthWrite as boolean;
    }
    if (mat.userData.origTransparent !== undefined) {
      mat.transparent = mat.userData.origTransparent as boolean;
    }
  });
  rt.materialsModified = false;
}

function disposeTwinGroup(root: THREE.Group, rt: DissectionRuntime) {
  if (!rt.twinGroup) return;
  rt.twinGroup.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.material) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => mat.dispose());
    }
  });
  root.remove(rt.twinGroup);
  rt.twinGroup = null;
}

function ensureTwinGroup(root: THREE.Group, assembly: THREE.Group, rt: DissectionRuntime): THREE.Group {
  if (rt.twinGroup) return rt.twinGroup;
  const twin = assembly.clone(true);
  twin.userData.isBisectTwin = true;
  twin.traverse((child) => {
    // Share geometries & textures so disposing twin NEVER corrupts primary assembly
    if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
      child.userData.sharedTemplateGeometry = true;
      child.userData.sharedTemplateTextures = true;
      const m = child as THREE.Mesh;
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => mat.clone());
      } else if (m.material) {
        m.material = m.material.clone();
      }
    }
  });
  root.add(twin);
  rt.twinGroup = twin;
  return twin;
}

function disposeBlueprintGroup(root: THREE.Group, rt: DissectionRuntime) {
  if (!rt.blueprintGroup) return;
  rt.blueprintGroup.traverse((child) => {
    if ((child as THREE.LineSegments).isLineSegments) {
      const l = child as THREE.LineSegments;
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    if ((child as THREE.Sprite).isSprite) {
      const sp = child as THREE.Sprite;
      sp.material.map?.dispose();
      sp.material.dispose();
    }
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  });
  root.remove(rt.blueprintGroup);
  rt.blueprintGroup = null;
  rt.railLines = null;
  rt.calloutSprites = [];
}

function ensureBlueprintGroup(
  root: THREE.Group,
  assembly: THREE.Group,
  rt: DissectionRuntime,
  maxAnisotropy: number
) {
  if (rt.blueprintGroup) return;

  const partNodes: THREE.Object3D[] = [];
  assembly.traverse((c) => {
    if (c.userData.isPartNode) partNodes.push(c);
  });

  const bpGroup = new THREE.Group();
  bpGroup.userData.isDissectionHelper = true;

  // 1. Dynamic glowing tether lines from restPos -> live exploded position
  const lineVerts = new Float32Array(Math.max(1, partNodes.length) * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(lineVerts, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#00E5FF'),
    transparent: true,
    opacity: 0.72,
  });
  const railLines = new THREE.LineSegments(lineGeo, lineMat);
  railLines.frustumCulled = false;
  bpGroup.add(railLines);

  // 2. Glowing origin anchor nodes + Floating 3D Stark Callout Sprites
  const nodeGeo = new THREE.OctahedronGeometry(0.036, 0);
  const nodeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#38EDFF'),
    transparent: true,
    opacity: 0.85,
  });

  const calloutSprites: DissectionRuntime['calloutSprites'] = [];
  // Keep callouts clean: if > 10 parts, label the most iconic 9 parts cleanly without overlap
  const step = partNodes.length > 10 ? 2 : 1;

  partNodes.forEach((node, idx) => {
    const rest = (node.userData.restPos as THREE.Vector3 | undefined) ?? new THREE.Vector3();
    const anchor = new THREE.Mesh(nodeGeo, nodeMat);
    anchor.position.copy(rest);
    anchor.userData.sharedTemplateGeometry = true;
    bpGroup.add(anchor);

    if (idx % step === 0 || idx === partNodes.length - 1) {
      const label = String(node.userData.partLabel || `Part ${idx + 1}`);
      const tex = createCalloutTexture(label, idx, maxAnisotropy);
      const spMat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spMat);
      sprite.scale.set(0.95, 0.19, 1);
      sprite.renderOrder = 30;
      bpGroup.add(sprite);

      const offsetY = 0.28 + (idx % 3) * 0.12;
      calloutSprites.push({ sprite, partNode: node, offsetY });
    }
  });

  root.add(bpGroup);
  rt.blueprintGroup = bpGroup;
  rt.railLines = railLines;
  rt.calloutSprites = calloutSprites;
}

function positionLaserPlane(
  laserGroup: THREE.Group,
  axis: DissectionAxis,
  cutCoord: number,
  bounds: THREE.Box3,
  elapsed: number,
  colorHex: string
) {
  bounds.getSize(_boundsSize);
  bounds.getCenter(_boundsCenter);

  const margin = 0.32;
  const sx = Math.max(1.2, _boundsSize.x + margin);
  const sy = Math.max(1.2, _boundsSize.y + margin);
  const sz = Math.max(1.2, _boundsSize.z + margin);

  laserGroup.rotation.set(0, 0, 0);
  if (axis === 'x') {
    laserGroup.position.set(cutCoord, _boundsCenter.y, _boundsCenter.z);
    laserGroup.rotation.y = Math.PI * 0.5;
    laserGroup.scale.set(sz, sy, 1);
  } else if (axis === 'y') {
    laserGroup.position.set(_boundsCenter.x, cutCoord, _boundsCenter.z);
    laserGroup.rotation.x = Math.PI * 0.5;
    laserGroup.scale.set(sx, sz, 1);
  } else {
    laserGroup.position.set(_boundsCenter.x, _boundsCenter.y, cutCoord);
    laserGroup.scale.set(sx, sy, 1);
  }

  laserGroup.traverse((c) => {
    const role = c.userData.laserRole as string | undefined;
    if (role === 'sheet') {
      const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.color.set(colorHex);
      m.opacity = 0.62 + Math.sin(elapsed * 4.5) * 0.1;
    } else if (role === 'frame') {
      const m = (c as THREE.LineSegments).material as THREE.LineBasicMaterial;
      m.color.set(colorHex);
    } else if (role === 'scanBar') {
      c.position.y = Math.sin(elapsed * 2.8) * 0.44;
    }
  });
}

function getAxisNormal(axis: DissectionAxis, out: THREE.Vector3): THREE.Vector3 {
  if (axis === 'x') return out.set(1, 0, 0);
  if (axis === 'y') return out.set(0, 1, 0);
  return out.set(0, 0, 1);
}

/**
 * Master per-frame J.A.R.V.I.S. 3D Dissection & Diagnostic Engine.
 * Runs right after applyObjectVisualState & animateBulletTrainGroup in Workspace3D.tsx.
 */
export function updateObjectDissection(
  root: THREE.Group,
  obj: SceneObject,
  delta: number,
  elapsed: number,
  maxAnisotropy: number
): void {
  if (obj.kind === 'group') return;

  const state: DissectionState = {
    ...DEFAULT_DISSECTION_STATE,
    ...(obj.dissection ?? {}),
  };
  const mode = state.mode;
  const rt = getOrCreateRuntime(root);
  const assembly = getAssemblyGroup(root);
  const bounds = getLocalBounds(root, assembly);
  const dampAlpha = 1 - Math.exp(-10 * delta);

  // Clean up twin if not bisecting
  if (mode !== 'bisect' && rt.twinGroup) {
    disposeTwinGroup(root, rt);
  }

  // Clean up blueprint overlay if not in blueprint mode (or if exploded is 0 & mode !== blueprint)
  const wantBlueprint = mode === 'blueprint' && state.showCallouts;
  if (!wantBlueprint && rt.blueprintGroup) {
    disposeBlueprintGroup(root, rt);
  }

  // Mode: NONE — restore intact geometry cleanly
  if (mode === 'none') {
    rt.currentGap = THREE.MathUtils.damp(rt.currentGap, 0, 10, delta);
    rt.currentPeel = THREE.MathUtils.damp(rt.currentPeel, 0, 10, delta);
    assembly.position.lerp(_targetShift.set(0, 0, 0), dampAlpha);
    if (rt.laserGroup) rt.laserGroup.visible = false;
    restoreMaterialsIfNeeded(assembly, rt);
    rt.lastMode = 'none';
    return;
  }

  bounds.getSize(_boundsSize);
  bounds.getCenter(_boundsCenter);

  // Ensure laser plane helper exists for bisect, section, or xray
  const needsLaser = mode === 'bisect' || mode === 'section' || mode === 'xray';
  if (needsLaser) {
    if (!rt.laserGroup) {
      rt.laserGroup = createLaserPlaneGroup();
      root.add(rt.laserGroup);
    }
    rt.laserGroup.visible = true;
  } else if (rt.laserGroup) {
    rt.laserGroup.visible = false;
  }

  // ------------------------------------------------------------------
  // 1. BISECT — True Dual-Half Laser Split with Animated Chasm
  // ------------------------------------------------------------------
  if (mode === 'bisect') {
    const twin = ensureTwinGroup(root, assembly, rt);
    const axis = state.axis;
    const minVal = bounds.min[axis];
    const maxVal = bounds.max[axis];
    const axisSpan = Math.max(0.8, maxVal - minVal);
    const cutCoord = THREE.MathUtils.lerp(
      minVal + axisSpan * 0.14,
      maxVal - axisSpan * 0.14,
      clamp(state.sliceOffset, -1, 1) * 0.5 + 0.5
    );

    const targetGap = clamp(state.bisectGap, 0.05, 1) * Math.max(1.2, axisSpan * 0.42);
    rt.currentGap = THREE.MathUtils.damp(rt.currentGap, targetGap, 8.5, delta);

    // Slide Half A (+axis) and Half B (-axis) smoothly apart
    getAxisNormal(axis, _normalLocal);
    assembly.position.copy(_normalLocal).multiplyScalar(rt.currentGap * 0.5);
    twin.position.copy(_normalLocal).multiplyScalar(-rt.currentGap * 0.5);

    root.updateMatrixWorld(true);
    assembly.updateMatrixWorld(true);
    twin.updateMatrixWorld(true);

    // Transform local axis normal & cut point into each half's exact world space
    _normalMatrix.getNormalMatrix(root.matrixWorld);
    _normalWorld.copy(_normalLocal).applyMatrix3(_normalMatrix).normalize();
    _normalNegWorld.copy(_normalWorld).negate();

    _cutLocal.copy(_boundsCenter);
    _cutLocal[axis] = cutCoord;

    _cutWorldA.copy(_cutLocal).applyMatrix4(assembly.matrixWorld);
    _cutWorldB.copy(_cutLocal).applyMatrix4(twin.matrixWorld);

    rt.clipPlaneA.setFromNormalAndCoplanarPoint(_normalWorld, _cutWorldA);
    rt.clipPlaneB.setFromNormalAndCoplanarPoint(_normalNegWorld, _cutWorldB);

    applyClippingToGroup(assembly, [rt.clipPlaneA]);
    applyClippingToGroup(twin, [rt.clipPlaneB]);
    rt.materialsModified = true;

    if (rt.laserGroup) {
      positionLaserPlane(rt.laserGroup, axis, cutCoord, bounds, elapsed, '#00E5FF');
    }
    rt.lastMode = mode;
    return;
  }

  // All remaining modes keep assembly centered at (0,0,0)
  assembly.position.lerp(_targetShift.set(0, 0, 0), dampAlpha);

  // ------------------------------------------------------------------
  // 2. SECTION — Live Hardware Cross-Section Laser Scanner
  // ------------------------------------------------------------------
  if (mode === 'section') {
    const axis = state.axis;
    const minVal = bounds.min[axis];
    const maxVal = bounds.max[axis];
    const axisSpan = Math.max(0.8, maxVal - minVal);
    const effectiveOffset = state.autoScan
      ? Math.sin(elapsed * 0.85) * 0.82
      : clamp(state.sliceOffset, -1, 1);

    const cutCoord = THREE.MathUtils.lerp(
      minVal + axisSpan * 0.08,
      maxVal - axisSpan * 0.08,
      effectiveOffset * 0.5 + 0.5
    );

    root.updateMatrixWorld(true);
    assembly.updateMatrixWorld(true);

    getAxisNormal(axis, _normalLocal);
    _normalMatrix.getNormalMatrix(root.matrixWorld);
    // Keep the negative side so user peers directly into the cut face
    _normalNegWorld.copy(_normalLocal).applyMatrix3(_normalMatrix).normalize().negate();

    _cutLocal.copy(_boundsCenter);
    _cutLocal[axis] = cutCoord;
    _cutWorldA.copy(_cutLocal).applyMatrix4(assembly.matrixWorld);

    rt.clipPlaneA.setFromNormalAndCoplanarPoint(_normalNegWorld, _cutWorldA);
    applyClippingToGroup(assembly, [rt.clipPlaneA]);
    rt.materialsModified = true;

    if (rt.laserGroup) {
      positionLaserPlane(rt.laserGroup, axis, cutCoord, bounds, elapsed, '#F59E0B');
    }
    rt.lastMode = mode;
    return;
  }

  // Clear clipping for non-clipped modes
  if (rt.materialsModified && (mode === 'blueprint' || mode === 'layerPeel' || mode === 'xray')) {
    applyClippingToGroup(assembly, null);
  }

  // ------------------------------------------------------------------
  // 3. LAYER PEEL — Concentric Outer-to-Core Holographic Shell Dissolve
  // ------------------------------------------------------------------
  if (mode === 'layerPeel') {
    rt.currentPeel = THREE.MathUtils.damp(rt.currentPeel, clamp(state.peelDepth, 0, 1), 8, delta);
    const partNodes: THREE.Object3D[] = [];
    assembly.traverse((c) => {
      if (c.userData.isPartNode) partNodes.push(c);
    });

    const total = partNodes.length;
    partNodes.forEach((node, idx) => {
      const pKey = String(node.userData.partKey || '');
      const pLabel = String(node.userData.partLabel || '');
      const tier = classifyPartTier(pKey, pLabel, idx, total);

      // Map peelDepth [0..1] onto tier dissolve progress [0..1]
      let peelProgress = 0;
      if (tier === 1) {
        peelProgress = clamp((rt.currentPeel - 0.02) / 0.34, 0, 1);
      } else if (tier === 2) {
        peelProgress = clamp((rt.currentPeel - 0.34) / 0.34, 0, 1);
      } else if (tier === 3) {
        peelProgress = clamp((rt.currentPeel - 0.66) / 0.32, 0, 0.86);
      } else {
        peelProgress = 0; // Core stays solid & proud!
      }

      if (peelProgress >= 0.96) {
        node.visible = false;
        return;
      }

      // Lift peeling shell smoothly outward while dissolving into cyan wireframe mist
      const rest = node.userData.restPos as THREE.Vector3 | undefined;
      const eVec = node.userData.explodeVec as THREE.Vector3 | undefined;
      if (rest && eVec && peelProgress > 0.005) {
        _peelTarget.copy(rest).addScaledVector(eVec, peelProgress * 0.72);
        node.position.lerp(_peelTarget, 0.45);
      }

      node.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((mat) => {
          snapshotMaterialDissectionDefaults(mat);
          const std = mat as THREE.MeshStandardMaterial;
          if (peelProgress > 0.02) {
            const fade = clamp(1 - peelProgress * 1.05, 0.04, 1);
            mat.transparent = true;
            mat.opacity = fade;
            mat.depthWrite = fade > 0.55;
            if (std.emissive) {
              std.emissive.set('#00E5FF');
              std.emissiveIntensity = Math.max(std.emissiveIntensity, peelProgress * 0.95);
            }
          } else if (tier === 4 && rt.currentPeel > 0.25 && std.emissive) {
            // Gently energize the exposed inner core
            std.emissiveIntensity = Math.max(std.emissiveIntensity, 0.38);
          }
        });
      });
    });

    rt.materialsModified = true;
    rt.lastMode = mode;
    return;
  }

  // ------------------------------------------------------------------
  // 4. BLUEPRINT — Exploded View + 3D Glowing Tether Rails & Callouts
  // ------------------------------------------------------------------
  if (mode === 'blueprint') {
    restoreMaterialsIfNeeded(assembly, rt);
    if (state.showCallouts) {
      ensureBlueprintGroup(root, assembly, rt, maxAnisotropy);
      if (rt.railLines) {
        const posAttr = rt.railLines.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        let ptr = 0;
        assembly.traverse((node) => {
          if (!node.userData.isPartNode) return;
          const rest = (node.userData.restPos as THREE.Vector3 | undefined) ?? _partPos.set(0, 0, 0);
          arr[ptr++] = rest.x;
          arr[ptr++] = rest.y;
          arr[ptr++] = rest.z;
          arr[ptr++] = node.position.x;
          arr[ptr++] = node.position.y;
          arr[ptr++] = node.position.z;
        });
        posAttr.needsUpdate = true;
      }

      for (const item of rt.calloutSprites) {
        const pn = item.partNode;
        item.sprite.visible = pn.visible;
        item.sprite.position.set(
          pn.position.x,
          pn.position.y + item.offsetY,
          pn.position.z
        );
      }
    }
    rt.lastMode = mode;
    return;
  }

  // ------------------------------------------------------------------
  // 5. X-RAY DIAGNOSTIC — Translucent Hologram Shell + Solid Inner Core + Scan Beam
  // ------------------------------------------------------------------
  if (mode === 'xray') {
    const shellOp = clamp(state.xrayShellOpacity, 0.08, 0.45);
    const partNodes: THREE.Object3D[] = [];
    assembly.traverse((c) => {
      if (c.userData.isPartNode) partNodes.push(c);
    });
    const total = partNodes.length;

    partNodes.forEach((node, idx) => {
      const pKey = String(node.userData.partKey || '');
      const pLabel = String(node.userData.partLabel || '');
      const tier = classifyPartTier(pKey, pLabel, idx, total);
      const isOuterShell = tier <= 2;

      node.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const anim = child.userData.trainAnim as string | undefined;
        if (anim === 'headlightBeam' || anim === 'speedStreak' || anim === 'pantoSpark') return;

        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((mat) => {
          snapshotMaterialDissectionDefaults(mat);
          const std = mat as THREE.MeshStandardMaterial;
          if (isOuterShell) {
            mat.transparent = true;
            mat.opacity = shellOp;
            mat.depthWrite = false;
            if (std.color) std.color.set('#083358');
            if (std.emissive) {
              std.emissive.set('#00E5FF');
              std.emissiveIntensity = 0.58;
            }
          } else {
            mat.transparent = false;
            mat.opacity = 1;
            mat.depthWrite = true;
            if (std.emissive && tier === 4) {
              std.emissiveIntensity = Math.max(std.emissiveIntensity, 0.45);
            }
          }
        });
      });
    });

    rt.materialsModified = true;

    // Sweeping vertical/longitudinal diagnostic laser plane
    if (rt.laserGroup) {
      const scanAxis = state.axis;
      const minVal = bounds.min[scanAxis];
      const maxVal = bounds.max[scanAxis];
      const scanCoord = THREE.MathUtils.lerp(
        minVal,
        maxVal,
        Math.sin(elapsed * 0.95) * 0.44 + 0.5
      );
      positionLaserPlane(rt.laserGroup, scanAxis, scanCoord, bounds, elapsed, '#00E5FF');
    }

    rt.lastMode = mode;
  }
}

/**
 * Cleans up any helper meshes/materials created by dissectionEngine before root disposal.
 */
export function disposeDissectionRuntime(root: THREE.Group): void {
  const rt = root.userData.dissectionRuntime as DissectionRuntime | undefined;
  if (!rt) return;
  disposeTwinGroup(root, rt);
  disposeBlueprintGroup(root, rt);
  if (rt.laserGroup) {
    rt.laserGroup.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const m = c as THREE.Mesh;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      } else if ((c as THREE.LineSegments).isLineSegments) {
        const l = c as THREE.LineSegments;
        l.geometry.dispose();
        (l.material as THREE.Material).dispose();
      }
    });
    root.remove(rt.laserGroup);
    rt.laserGroup = null;
  }
  delete root.userData.dissectionRuntime;
}
