import type {
  Layer,
  Object2DType,
  Object3DType,
  Point2D,
  SceneObject,
  WorkspaceMode,
} from '../../types/scene';
import { degToRad, uid } from '../../utils/math';
import { DEFAULT_TRAIN_STATE } from '../three/bulletTrainBuilder';

export const HOLO_COLORS = [
  '#00E5FF', // Cyan Primary
  '#1677FF', // Electric Blue
  '#38BDF8', // Sky Ice
  '#E6FAFF', // Pure Hologram White
  '#22D3EE', // Aqua
  '#6366F1', // Indigo Flux
  '#F59E0B', // Stark Amber
  '#FF4D6D', // Alert Crimson
  '#10B981', // Bio Emerald
];

const LABELS: Record<string, string> = {
  rectangle: 'Holo Frame',
  circle: 'Energy Ring',
  triangle: 'Delta Node',
  line: 'Vector Axis',
  text: 'Holo Label',
  freehand: 'Freehand Trace',
  cube: 'Holo Cube',
  sphere: 'Plasma Sphere',
  cylinder: 'Core Cylinder',
  torus: 'Orbital Torus',
  pyramid: 'Prism Pyramid',
  cone: 'Holo Cone',
  prism: 'Hex Prism',
  octahedron: 'Crystal Core',
  dodecahedron: 'Poly Core',
  torusKnot: 'Quantum Knot',
  dnaHelix: 'DNA Helix',
  satellite: 'Orbital Sat',
  drone: 'Stark Drone',
  text3d: '3D Projection',
  arcReactor: 'Arc Reactor Core',
  ironManSuit: 'Iron Man Mark VII',
  bulletTrain: 'Mag-Rail E8 Train',
  imported3d: 'Imported 3D Model',
  group: 'Holo Assembly',
};

export function createDefaultLayers(): Layer[] {
  return [
    { id: 'layer_core', name: 'Primary Hologram', visible: true, locked: false, order: 0 },
    { id: 'layer_draw', name: 'Annotations & Sketches', visible: true, locked: false, order: 1 },
  ];
}

export function create2DObject(
  kind: Object2DType,
  layerId: string,
  overrides: Partial<SceneObject> = {}
): SceneObject {
  const jitterX = (Math.random() - 0.5) * 140;
  const jitterY = (Math.random() - 0.5) * 100;

  return {
    id: uid('obj2d'),
    name: LABELS[kind] || 'Object 2D',
    kind,
    space: '2D',
    layerId,
    parentId: null,
    childIds: [],
    position: { x: jitterX, y: jitterY, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    color: '#00E5FF',
    opacity: 0.88,
    wireframe: false,
    visible: true,
    locked: false,
    width: kind === 'line' ? 160 : kind === 'text' ? 180 : 120,
    height: kind === 'line' ? 8 : kind === 'text' ? 44 : 120,
    depth: 0,
    textContent: kind === 'text' ? 'MARK VII' : undefined,
    strokeWidth: kind === 'line' ? 3 : 2.5,
    ...overrides,
  };
}

export function create3DObject(
  kind: Object3DType,
  layerId: string,
  overrides: Partial<SceneObject> = {}
): SceneObject {
  const isHeroSuit = kind === 'ironManSuit';
  const isBulletTrain = kind === 'bulletTrain';
  const jitterX = isHeroSuit || isBulletTrain ? 0 : (Math.random() - 0.5) * 3.2;
  const jitterY = isBulletTrain ? 0.04 : isHeroSuit ? 1.26 : 0.8 + Math.random() * 1.1;
  const jitterZ = isHeroSuit || isBulletTrain ? 0 : (Math.random() - 0.5) * 2.0;

  return {
    id: uid('obj3d'),
    name: LABELS[kind] || 'Object 3D',
    kind,
    space: '3D',
    layerId,
    parentId: null,
    childIds: [],
    position: { x: Number(jitterX.toFixed(2)), y: Number(jitterY.toFixed(2)), z: Number(jitterZ.toFixed(2)) },
    rotation: isBulletTrain ? { x: 0, y: -22, z: 0 } : { x: 0, y: 0, z: 0 },
    scale: isBulletTrain
      ? { x: 0.92, y: 0.92, z: 0.92 }
      : isHeroSuit
      ? { x: 1.12, y: 1.12, z: 1.12 }
      : { x: 1, y: 1, z: 1 },
    color: isHeroSuit ? '#B91C1C' : '#00E5FF',
    opacity: isHeroSuit || isBulletTrain ? 1 : 0.86,
    wireframe: isHeroSuit || isBulletTrain ? false : true,
    visible: true,
    locked: false,
    width: isBulletTrain ? 6.8 : 1.4,
    height: isBulletTrain ? 1.8 : isHeroSuit ? 2.4 : 1.4,
    depth: 1.4,
    textContent: kind === 'text3d' ? 'JARVIS' : undefined,
    trainState: isBulletTrain ? { ...DEFAULT_TRAIN_STATE } : undefined,
    ...overrides,
  };
}

export function createInitialSceneObjects(): SceneObject[] {
  const coreLayer = 'layer_core';
  return [
    // Initial 2D Workspace holographic schematic objects
    create2DObject('circle', coreLayer, {
      id: 'init_2d_ring',
      name: 'Arc Core Ring',
      position: { x: -120, y: -20, z: 0 },
      width: 136,
      height: 136,
      color: '#00E5FF',
    }),
    create2DObject('rectangle', coreLayer, {
      id: 'init_2d_frame',
      name: 'Telemetry Plate',
      position: { x: 135, y: -35, z: 0 },
      width: 154,
      height: 108,
      color: '#1677FF',
    }),
    create2DObject('triangle', coreLayer, {
      id: 'init_2d_delta',
      name: 'Vector Prism',
      position: { x: 10, y: 118, z: 0 },
      width: 112,
      height: 104,
      color: '#38BDF8',
    }),
    create2DObject('text', coreLayer, {
      id: 'init_2d_label',
      name: 'Mark VII Callout',
      position: { x: 0, y: -150, z: 0 },
      textContent: 'STARK HOLO-GRID',
      color: '#E6FAFF',
      width: 220,
      height: 44,
    }),

    // Initial 3D Workspace holographic objects — Stark Mag-Rail E8 Train + Iron Man Mark VII
    create3DObject('bulletTrain', coreLayer, {
      id: 'init_3d_train',
      name: 'Mag-Rail E8 Train',
      position: { x: 0, y: 0.04, z: 0.25 },
      rotation: { x: 0, y: -22, z: 0 },
      scale: { x: 0.92, y: 0.92, z: 0.92 },
    }),
    create3DObject('ironManSuit', coreLayer, {
      id: 'init_3d_ironman',
      name: 'Iron Man Mark VII',
      position: { x: -3.2, y: 1.26, z: -1.8 },
      rotation: { x: 0, y: 24, z: 0 },
      scale: { x: 1.12, y: 1.12, z: 1.12 },
      color: '#B91C1C',
      opacity: 1,
      wireframe: false,
    }),
    create3DObject('arcReactor', coreLayer, {
      id: 'init_3d_reactor',
      name: 'Arc Reactor Mark VII',
      position: { x: 3.2, y: 1.35, z: -1.7 },
      scale: { x: 0.92, y: 0.92, z: 0.92 },
      color: '#00E5FF',
      wireframe: true,
    }),
  ];
}

/**
 * Resolves the effective world transform of a SceneObject (accounting for parent group).
 */
export function getWorldTransform(
  obj: SceneObject,
  allObjects: SceneObject[]
): {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
} {
  if (!obj.parentId) {
    return {
      position: { ...obj.position },
      rotation: { ...obj.rotation },
      scale: { ...obj.scale },
    };
  }
  const parent = allObjects.find((o) => o.id === obj.parentId);
  if (!parent) {
    return {
      position: { ...obj.position },
      rotation: { ...obj.rotation },
      scale: { ...obj.scale },
    };
  }

  const pWorld = getWorldTransform(parent, allObjects);
  const radZ = degToRad(pWorld.rotation.z);
  const radY = degToRad(pWorld.rotation.y);
  const sx = obj.position.x * pWorld.scale.x;
  const sy = obj.position.y * pWorld.scale.y;
  const sz = obj.position.z * pWorld.scale.z;

  if (obj.space === '2D') {
    const rx = sx * Math.cos(radZ) - sy * Math.sin(radZ);
    const ry = sx * Math.sin(radZ) + sy * Math.cos(radZ);
    return {
      position: {
        x: pWorld.position.x + rx,
        y: pWorld.position.y + ry,
        z: 0,
      },
      rotation: {
        x: pWorld.rotation.x + obj.rotation.x,
        y: pWorld.rotation.y + obj.rotation.y,
        z: pWorld.rotation.z + obj.rotation.z,
      },
      scale: {
        x: pWorld.scale.x * obj.scale.x,
        y: pWorld.scale.y * obj.scale.y,
        z: pWorld.scale.z * obj.scale.z,
      },
    };
  }

  // 3D Y-axis + Z-axis simplified hierarchical transform
  const rx = sx * Math.cos(radY) + sz * Math.sin(radY);
  const rz = -sx * Math.sin(radY) + sz * Math.cos(radY);
  return {
    position: {
      x: pWorld.position.x + rx,
      y: pWorld.position.y + sy,
      z: pWorld.position.z + rz,
    },
    rotation: {
      x: pWorld.rotation.x + obj.rotation.x,
      y: pWorld.rotation.y + obj.rotation.y,
      z: pWorld.rotation.z + obj.rotation.z,
    },
    scale: {
      x: pWorld.scale.x * obj.scale.x,
      y: pWorld.scale.y * obj.scale.y,
      z: pWorld.scale.z * obj.scale.z,
    },
  };
}

/**
 * Merges / Groups 2+ top-level objects into a single Group SceneObject at their centroid.
 */
export function groupSceneObjects(
  objects: SceneObject[],
  selectedIds: string[],
  space: WorkspaceMode,
  layerId: string
): { objects: SceneObject[]; groupId: string } | null {
  const candidates = objects.filter(
    (o) => selectedIds.includes(o.id) && o.space === space && o.parentId === null
  );
  if (candidates.length < 2) return null;

  const centroid = candidates.reduce(
    (acc, o) => ({
      x: acc.x + o.position.x / candidates.length,
      y: acc.y + o.position.y / candidates.length,
      z: acc.z + o.position.z / candidates.length,
    }),
    { x: 0, y: 0, z: 0 }
  );

  const groupId = uid('grp');
  const groupObj: SceneObject = {
    id: groupId,
    name: `Holo Group (${candidates.length})`,
    kind: 'group',
    space,
    layerId,
    parentId: null,
    childIds: candidates.map((c) => c.id),
    position: centroid,
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    color: '#00E5FF',
    opacity: 0.9,
    wireframe: true,
    visible: true,
    locked: false,
    width: space === '2D' ? 180 : 2.2,
    height: space === '2D' ? 180 : 2.2,
    depth: space === '2D' ? 0 : 2.2,
  };

  const candidateIdSet = new Set(candidates.map((c) => c.id));
  const updated = objects.map((obj) => {
    if (!candidateIdSet.has(obj.id)) return obj;
    return {
      ...obj,
      parentId: groupId,
      position: {
        x: obj.position.x - centroid.x,
        y: obj.position.y - centroid.y,
        z: obj.position.z - centroid.z,
      },
    };
  });

  return { objects: [...updated, groupObj], groupId };
}

/**
 * Ungroups a Group SceneObject back into independent top-level objects.
 * If spreadFactor > 1, pushes children outward radially (used by SPLIT gesture).
 */
export function ungroupOrSplitGroup(
  objects: SceneObject[],
  groupId: string,
  spreadFactor = 1
): { objects: SceneObject[]; releasedIds: string[] } | null {
  const group = objects.find((o) => o.id === groupId && o.kind === 'group');
  if (!group) return null;

  const childSet = new Set(group.childIds);
  const releasedIds: string[] = [];

  const updated = objects
    .filter((o) => o.id !== groupId)
    .map((obj) => {
      if (!childSet.has(obj.id)) return obj;
      releasedIds.push(obj.id);
      const world = getWorldTransform(obj, objects);
      // Preserve relative direction from group centroid while expanding outward on Split
      const relX = world.position.x - group.position.x;
      const relY = world.position.y - group.position.y;
      const relZ = world.position.z - group.position.z;
      return {
        ...obj,
        parentId: null,
        position: {
          x: group.position.x + relX * spreadFactor,
          y: group.position.y + relY * spreadFactor,
          z: group.position.z + relZ * spreadFactor,
        },
        rotation: world.rotation,
        scale: world.scale,
      };
    });

  return { objects: updated, releasedIds };
}

/**
 * Splits either a Group (separating children while preserving relative layout)
 * OR a single 2D/3D object into independent modular sub-components.
 */
export function splitSceneObject(
  objects: SceneObject[],
  targetId: string
): { objects: SceneObject[]; newIds: string[] } | null {
  const target = objects.find((o) => o.id === targetId);
  if (!target) return null;

  if (target.kind === 'group') {
    const res = ungroupOrSplitGroup(objects, targetId, 1.48);
    if (!res) return null;
    return { objects: res.objects, newIds: res.releasedIds };
  }

  // Split a single 2D or 3D object into 3 independent modular components preserving relative geometry
  const offset = target.space === '2D' ? Math.max(76, target.width * 0.65) : 1.45;
  const subParts: SceneObject[] = [];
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

  if (target.space === '2D') {
    const angles = [-Math.PI * 0.75, 0, Math.PI * 0.75];
    const partNames = ['Core Segment', 'Primary Wing', 'Secondary Node'];
    const subKinds: Object2DType[] =
      target.kind === 'circle'
        ? ['circle', 'circle', 'triangle']
        : target.kind === 'rectangle'
        ? ['rectangle', 'rectangle', 'line']
        : ['triangle', 'circle', 'rectangle'];

    angles.forEach((ang, idx) => {
      const initialPos = {
        x: target.position.x + Math.cos(ang) * offset,
        y: target.position.y + Math.sin(ang) * offset * 0.75,
        z: 0,
      };
      subParts.push({
        ...target,
        id: uid('part2d'),
        name: `${target.name} · ${partNames[idx]}`,
        kind: target.kind === 'freehand' ? 'freehand' : subKinds[idx],
        parentId: null,
        childIds: [],
        position: initialPos,
        scale: {
          x: Math.max(0.55, target.scale.x * 0.72),
          y: Math.max(0.55, target.scale.y * 0.72),
          z: 1,
        },
        partTag: `PART-${idx + 1}`,
        splitSource: {
          splitBatchId,
          partKey: `part2d_${idx}`,
          initialSplitPos: { ...initialPos },
          initialColor: target.color,
          initialOpacity: target.opacity,
          originalObject: originalSnapshot,
        },
      });
    });
  } else {
    const offsets3D = [
      { x: -offset, y: 0.25, z: 0.2, kind: (target.kind === 'arcReactor' ? 'torus' : target.kind) as Object3DType, label: 'Outer Ring' },
      { x: 0, y: 0.55, z: -0.25, kind: (target.kind === 'arcReactor' ? 'sphere' : 'cylinder') as Object3DType, label: 'Inner Core' },
      { x: offset, y: 0.25, z: 0.2, kind: (target.kind === 'arcReactor' ? 'cylinder' : 'pyramid') as Object3DType, label: 'Module Unit' },
    ];
    offsets3D.forEach((spec, idx) => {
      const initialPos = {
        x: Number((target.position.x + spec.x).toFixed(2)),
        y: Number(Math.max(0.5, target.position.y + spec.y).toFixed(2)),
        z: Number((target.position.z + spec.z).toFixed(2)),
      };
      subParts.push({
        ...target,
        id: uid('part3d'),
        name: `${target.name} · ${spec.label}`,
        kind: spec.kind,
        parentId: null,
        childIds: [],
        position: initialPos,
        scale: {
          x: Number(Math.max(0.55, target.scale.x * 0.74).toFixed(2)),
          y: Number(Math.max(0.55, target.scale.y * 0.74).toFixed(2)),
          z: Number(Math.max(0.55, target.scale.z * 0.74).toFixed(2)),
        },
        partTag: `MOD-${idx + 1}`,
        splitSource: {
          splitBatchId,
          partKey: `mod_${idx}`,
          initialSplitPos: { ...initialPos },
          initialColor: target.color,
          initialOpacity: target.opacity,
          originalObject: originalSnapshot,
        },
      });
    });
  }

  const remaining = objects.filter((o) => o.id !== targetId);
  return {
    objects: [...remaining, ...subParts],
    newIds: subParts.map((p) => p.id),
  };
}

/**
 * If selected objects come from the same Split batch, reassembles them back into
 * the exact original 2D/3D object (preserving any user drag shift & newly painted per-part colors!).
 */
export function reassembleSplitParts(
  objects: SceneObject[],
  selectedIds: string[],
  space: WorkspaceMode
): { objects: SceneObject[]; restoredId: string; restoredName: string; partCount: number } | null {
  const selected = objects.filter(
    (o) => selectedIds.includes(o.id) && o.space === space && o.parentId === null
  );
  if (selected.length === 0) return null;

  // All selected items must belong to the same splitBatchId
  const firstBatchId = selected[0].splitSource?.splitBatchId;
  if (!firstBatchId) return null;
  if (!selected.every((o) => o.splitSource?.splitBatchId === firstBatchId)) {
    return null;
  }

  // Gather all remaining parts from this split batch in the active space
  const batchParts = objects.filter(
    (o) =>
      o.space === space &&
      o.parentId === null &&
      o.splitSource?.splitBatchId === firstBatchId
  );
  if (batchParts.length === 0) return null;

  const sourceMeta = batchParts[0].splitSource!;
  const restored: SceneObject = JSON.parse(JSON.stringify(sourceMeta.originalObject));
  restored.explodeAmount = 0;
  restored.parentId = null;

  // Compute average user drag displacement across the detached parts
  let dx = 0;
  let dy = 0;
  let dz = 0;
  for (const part of batchParts) {
    const init = part.splitSource?.initialSplitPos ?? part.position;
    dx += (part.position.x - init.x) / batchParts.length;
    dy += (part.position.y - init.y) / batchParts.length;
    dz += (part.position.z - init.z) / batchParts.length;
  }

  const dragDist = Math.hypot(dx, dy, dz);
  const snapThreshold = space === '3D' ? 0.15 : 8;
  if (dragDist >= snapThreshold) {
    restored.position = {
      x: Number((restored.position.x + dx).toFixed(2)),
      y:
        space === '3D'
          ? Number(Math.max(0.45, restored.position.y + dy).toFixed(2))
          : Number((restored.position.y + dy).toFixed(2)),
      z: space === '3D' ? Number((restored.position.z + dz).toFixed(2)) : 0,
    };
  }

  // Carry over any per-part color or opacity edits painted while detached!
  const mergedOverrides = { ...(restored.partOverrides ?? {}) };
  let overridesChanged = false;
  for (const part of batchParts) {
    const meta = part.splitSource;
    if (!meta?.partKey) continue;
    const colorChanged = part.color.toLowerCase() !== meta.initialColor.toLowerCase();
    const opacityChanged = Math.abs(part.opacity - meta.initialOpacity) > 0.02;
    if (colorChanged || opacityChanged) {
      mergedOverrides[meta.partKey] = {
        ...(mergedOverrides[meta.partKey] ?? {}),
        ...(colorChanged ? { color: part.color } : {}),
        ...(opacityChanged ? { opacity: part.opacity } : {}),
      };
      overridesChanged = true;
    }
  }
  if (overridesChanged) {
    restored.partOverrides = mergedOverrides;
  }

  // Ensure unique ID in case a copy already exists with original ID
  const batchIdSet = new Set(batchParts.map((p) => p.id));
  const remaining = objects.filter((o) => !batchIdSet.has(o.id));
  if (remaining.some((o) => o.id === restored.id)) {
    restored.id = uid(space === '3D' ? 'obj3d' : 'obj2d');
  }

  return {
    objects: [...remaining, restored],
    restoredId: restored.id,
    restoredName: restored.name,
    partCount: batchParts.length,
  };
}

/**
 * Hit tests a world-space 2D point against visible unlocked 2D objects (top-most first).
 */
export function hitTest2DObjects(
  worldPoint: Point2D,
  objects: SceneObject[],
  layers: Layer[]
): SceneObject | null {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const visible2D = objects.filter((o) => {
    if (o.space !== '2D' || !o.visible || o.locked) return false;
    const layer = layerMap.get(o.layerId);
    if (layer && (!layer.visible || layer.locked)) return false;
    return o.parentId === null;
  });

  // Search in reverse render order (top-most first)
  for (let i = visible2D.length - 1; i >= 0; i--) {
    const obj = visible2D[i];

    if (obj.kind === 'group') {
      const children = objects.filter((c) => c.parentId === obj.id);
      for (const child of children) {
        if (hitTestSingle2D(worldPoint, child, objects)) {
          return obj; // select parent group
        }
      }
      // Also check group center radius
      const dx = worldPoint.x - obj.position.x;
      const dy = worldPoint.y - obj.position.y;
      if (Math.hypot(dx, dy) <= 68) return obj;
      continue;
    }

    if (hitTestSingle2D(worldPoint, obj, objects)) {
      return obj;
    }
  }

  return null;
}

function hitTestSingle2D(
  worldPoint: Point2D,
  obj: SceneObject,
  allObjects: SceneObject[]
): boolean {
  const world = getWorldTransform(obj, allObjects);
  const dx = worldPoint.x - world.position.x;
  const dy = worldPoint.y - world.position.y;
  const rad = -degToRad(world.rotation.z);
  const localX = (dx * Math.cos(rad) - dy * Math.sin(rad)) / Math.max(0.15, world.scale.x);
  const localY = (dx * Math.sin(rad) + dy * Math.cos(rad)) / Math.max(0.15, world.scale.y);

  const pad = 16;
  const hw = obj.width * 0.5 + pad;
  const hh = obj.height * 0.5 + pad;

  if (obj.kind === 'circle') {
    const r = Math.max(obj.width, obj.height) * 0.5 + pad;
    return Math.hypot(localX, localY) <= r;
  }

  if (obj.kind === 'freehand' && obj.points && obj.points.length > 0) {
    const threshold = Math.max(18, (obj.strokeWidth ?? 3) * 2.5);
    for (let k = 0; k < obj.points.length; k += 2) {
      const p = obj.points[k];
      if (Math.hypot(localX - p.x, localY - p.y) <= threshold) {
        return true;
      }
    }
    return false;
  }

  return Math.abs(localX) <= hw && Math.abs(localY) <= hh;
}
