import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { uid } from '../../utils/math';

export type Supported3DFormat = 'glb' | 'gltf' | 'obj' | 'stl';

export interface ImportedModelEntry {
  assetId: string;
  name: string;
  format: Supported3DFormat;
  template: THREE.Group;
  hasOriginalMaterials: boolean;
  meshCount: number;
}

export const BUILTIN_IRONMAN_ASSET_ID = 'builtin_ironman_glb';
const BUILTIN_IRONMAN_URL = '/models/ironman.glb';

const registry = new Map<string, ImportedModelEntry>();
let sharedDracoLoader: DRACOLoader | null = null;
let builtInIronManPromise: Promise<ImportedModelEntry | null> | null = null;

function getDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('/draco/');
  }
  return sharedDracoLoader;
}

function createGLTFLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getDracoLoader());
  return loader;
}

export function getImportedModel(assetId: string): ImportedModelEntry | undefined {
  return registry.get(assetId);
}

export function isBuiltInIronManLoaded(): boolean {
  return registry.has(BUILTIN_IRONMAN_ASSET_ID);
}

export function detect3DFormat(filename: string): Supported3DFormat | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'glb' || ext === 'gltf' || ext === 'obj' || ext === 'stl') {
    return ext;
  }
  return null;
}

/**
 * Registers an already-normalized detached sub-part Group (from procedural or imported models)
 * so it can live independently in the 3D scene as a standalone interactive SceneObject.
 */
export function registerDetachedPartAsset(
  name: string,
  templateGroup: THREE.Group,
  hasOriginalMaterials: boolean,
  format: Supported3DFormat = 'glb'
): ImportedModelEntry {
  let meshCount = 0;
  templateGroup.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) meshCount += 1;
  });
  const assetId = uid('partmdl');
  const entry: ImportedModelEntry = {
    assetId,
    name,
    format,
    template: templateGroup,
    hasOriginalMaterials,
    meshCount: Math.max(1, meshCount),
  };
  registry.set(assetId, entry);
  return entry;
}

/**
 * Geometrically slices a single-mesh BufferGeometry into 3 real 3D spatial chunks
 * along its longest bounding axis (so even a single-mesh .STL can be genuinely split).
 */
export function sliceSingleMeshGeometry(
  sourceMesh: THREE.Mesh,
  sliceCount = 3
): { geometry: THREE.BufferGeometry; center: THREE.Vector3; label: string }[] {
  const worldGeo = sourceMesh.geometry.clone();
  worldGeo.applyMatrix4(sourceMesh.matrixWorld);
  const nonIndexed = worldGeo.index ? worldGeo.toNonIndexed() : worldGeo;
  const posAttr = nonIndexed.getAttribute('position');
  if (!posAttr || posAttr.count < 9) {
    worldGeo.dispose();
    return [];
  }

  nonIndexed.computeBoundingBox();
  const bbox = nonIndexed.boundingBox!;
  const size = new THREE.Vector3();
  bbox.getSize(size);

  // Pick longest axis (0 = X, 1 = Y, 2 = Z)
  const axis: 0 | 1 | 2 =
    size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const minVal = axis === 0 ? bbox.min.x : axis === 1 ? bbox.min.y : bbox.min.z;
  const span = Math.max(0.0001, axis === 0 ? size.x : axis === 1 ? size.y : size.z);

  const buckets: number[][] = Array.from({ length: sliceCount }, () => []);
  const normAttr = nonIndexed.getAttribute('normal');
  const uvAttr = nonIndexed.getAttribute('uv');
  const normBuckets: number[][] = normAttr
    ? Array.from({ length: sliceCount }, () => [])
    : [];
  const uvBuckets: number[][] = uvAttr
    ? Array.from({ length: sliceCount }, () => [])
    : [];

  for (let i = 0; i + 2 < posAttr.count; i += 3) {
    const v0 = axis === 0 ? posAttr.getX(i) : axis === 1 ? posAttr.getY(i) : posAttr.getZ(i);
    const v1 =
      axis === 0 ? posAttr.getX(i + 1) : axis === 1 ? posAttr.getY(i + 1) : posAttr.getZ(i + 1);
    const v2 =
      axis === 0 ? posAttr.getX(i + 2) : axis === 1 ? posAttr.getY(i + 2) : posAttr.getZ(i + 2);
    const centroid = (v0 + v1 + v2) / 3;
    const t = (centroid - minVal) / span;
    const bIdx = Math.min(sliceCount - 1, Math.max(0, Math.floor(t * sliceCount)));

    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      buckets[bIdx].push(posAttr.getX(idx), posAttr.getY(idx), posAttr.getZ(idx));
      if (normAttr) {
        normBuckets[bIdx].push(normAttr.getX(idx), normAttr.getY(idx), normAttr.getZ(idx));
      }
      if (uvAttr) {
        uvBuckets[bIdx].push(uvAttr.getX(idx), uvAttr.getY(idx));
      }
    }
  }

  nonIndexed.dispose();
  if (worldGeo !== nonIndexed) worldGeo.dispose();

  const axisLabels =
    axis === 1
      ? ['Lower Section', 'Middle Section', 'Upper Section']
      : ['Left Section', 'Center Section', 'Right Section'];

  const results: { geometry: THREE.BufferGeometry; center: THREE.Vector3; label: string }[] = [];

  buckets.forEach((arr, idx) => {
    if (arr.length < 9) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    if (normAttr && normBuckets[idx].length === arr.length) {
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normBuckets[idx], 3));
    } else {
      g.computeVertexNormals();
    }
    if (uvAttr && uvBuckets[idx].length === (arr.length / 3) * 2) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvBuckets[idx], 2));
    }
    g.computeBoundingBox();
    const center = new THREE.Vector3();
    g.boundingBox!.getCenter(center);
    g.translate(-center.x, -center.y, -center.z);
    g.computeBoundingSphere();

    results.push({
      geometry: g,
      center,
      label: axisLabels[idx] || `Section ${idx + 1}`,
    });
  });

  return results;
}

/**
 * Seamlessly segments a normalized single-mesh standing Iron Man suit into 6 anatomical armor
 * zones (Helmet, Chest & Arc Reactor, Left/Right Arms, Left/Right Legs) while preserving exact
 * vertex positions, normals, tangents, UVs, and PBR textures. Zero gap at rest (explodeAmount = 0).
 */
function segmentIronManSuitIntoZones(normalizedGroup: THREE.Group): THREE.Group | null {
  normalizedGroup.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  normalizedGroup.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      meshes.push(child as THREE.Mesh);
    }
  });
  if (meshes.length !== 1) return null;

  const srcMesh = meshes[0];
  const baked = srcMesh.geometry.clone();
  baked.applyMatrix4(srcMesh.matrixWorld);
  baked.computeBoundingBox();
  const bbox = baked.boundingBox;
  if (!bbox) {
    baked.dispose();
    return null;
  }

  const posAttr = baked.getAttribute('position');
  const normAttr = baked.getAttribute('normal');
  const uvAttr = baked.getAttribute('uv');
  const tanAttr = baked.getAttribute('tangent');
  const indexAttr = baked.index;
  if (!posAttr || posAttr.count < 30) {
    baked.dispose();
    return null;
  }

  const minY = bbox.min.y;
  const height = Math.max(0.001, bbox.max.y - bbox.min.y);
  const halfWidth = Math.max(0.001, (bbox.max.x - bbox.min.x) * 0.5);
  const midX = (bbox.min.x + bbox.max.x) * 0.5;

  interface ZoneDef {
    key: string;
    label: string;
    explodeVec: [number, number, number];
    remap: Map<number, number>;
    positions: number[];
    normals: number[];
    uvs: number[];
    tangents: number[];
    indices: number[];
  }

  const zones: ZoneDef[] = [
    { key: 'helmet', label: 'Helmet & Visor', explodeVec: [0, 0.92, 0.14], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
    { key: 'chest', label: 'Chest & Arc Reactor', explodeVec: [0, 0.12, 0.58], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
    { key: 'left_arm', label: 'Left Arm & Gauntlet', explodeVec: [1.05, 0.14, 0.08], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
    { key: 'right_arm', label: 'Right Arm & Gauntlet', explodeVec: [-1.05, 0.14, 0.08], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
    { key: 'left_leg', label: 'Left Leg & Boot', explodeVec: [0.48, -0.76, 0.08], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
    { key: 'right_leg', label: 'Right Leg & Boot', explodeVec: [-0.48, -0.76, 0.08], remap: new Map(), positions: [], normals: [], uvs: [], tangents: [], indices: [] },
  ];

  const pushVertex = (zone: ZoneDef, oldIdx: number): number => {
    const existing = zone.remap.get(oldIdx);
    if (existing !== undefined) return existing;
    const nextIdx = zone.positions.length / 3;
    zone.remap.set(oldIdx, nextIdx);
    zone.positions.push(posAttr.getX(oldIdx), posAttr.getY(oldIdx), posAttr.getZ(oldIdx));
    if (normAttr) {
      zone.normals.push(normAttr.getX(oldIdx), normAttr.getY(oldIdx), normAttr.getZ(oldIdx));
    }
    if (uvAttr) {
      zone.uvs.push(uvAttr.getX(oldIdx), uvAttr.getY(oldIdx));
    }
    if (tanAttr) {
      zone.tangents.push(
        tanAttr.getX(oldIdx),
        tanAttr.getY(oldIdx),
        tanAttr.getZ(oldIdx),
        tanAttr.getW(oldIdx)
      );
    }
    return nextIdx;
  };

  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    const cx = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3;
    const cy = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;
    const yNorm = (cy - minY) / height;
    const xNorm = (cx - midX) / halfWidth;

    let zIdx: number;
    if (yNorm > 0.83) {
      zIdx = 0; // Helmet & Visor
    } else if (yNorm < 0.48) {
      // Legs & Boots (check if outer forearms dip slightly below 0.48 at extreme X)
      if (Math.abs(xNorm) > 0.54 && yNorm > 0.34) {
        zIdx = xNorm >= 0 ? 2 : 3;
      } else {
        zIdx = cx >= midX ? 4 : 5;
      }
    } else {
      // Upper body: distinguish Arms from Torso
      const armThreshold = yNorm > 0.72 ? 0.37 : 0.33;
      if (Math.abs(xNorm) > armThreshold) {
        zIdx = xNorm >= 0 ? 2 : 3;
      } else {
        zIdx = 1; // Chest & Arc Reactor
      }
    }

    const zone = zones[zIdx];
    const n0 = pushVertex(zone, i0);
    const n1 = pushVertex(zone, i1);
    const n2 = pushVertex(zone, i2);
    zone.indices.push(n0, n1, n2);
  }

  baked.dispose();

  const segmentedRoot = new THREE.Group();
  let builtCount = 0;

  for (const zone of zones) {
    if (zone.indices.length < 9) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(zone.positions, 3));
    if (zone.normals.length === zone.positions.length) {
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(zone.normals, 3));
    } else {
      geo.computeVertexNormals();
    }
    if (uvAttr && zone.uvs.length === (zone.positions.length / 3) * 2) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(zone.uvs, 2));
    }
    if (tanAttr && zone.tangents.length === (zone.positions.length / 3) * 4) {
      geo.setAttribute('tangent', new THREE.Float32BufferAttribute(zone.tangents, 4));
    }
    geo.setIndex(zone.indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mat = Array.isArray(srcMesh.material)
      ? srcMesh.material.map((m) => m.clone())
      : srcMesh.material.clone();
    const zoneMesh = new THREE.Mesh(geo, mat);
    zoneMesh.name = zone.label;
    zoneMesh.userData.customPartKey = zone.key;
    zoneMesh.userData.customExplodeVec = new THREE.Vector3(
      zone.explodeVec[0],
      zone.explodeVec[1],
      zone.explodeVec[2]
    );
    segmentedRoot.add(zoneMesh);
    builtCount += 1;
  }

  return builtCount >= 2 ? segmentedRoot : null;
}

/**
 * Centers a parsed 3D model at the origin and normalizes its largest bounding dimension
 * so CAD/Blender/Sketchfab assets appear cleanly in the hologram bay.
 */
function normalizeModelGroup(
  rawObject: THREE.Object3D,
  targetMaxDim = 2.1
): {
  group: THREE.Group;
  meshCount: number;
} {
  const wrapper = new THREE.Group();
  wrapper.add(rawObject);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(rawObject);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z);
  const scaleFactor = maxDim > 0.00001 ? targetMaxDim / maxDim : 1;

  rawObject.position.sub(center);
  rawObject.scale.multiplyScalar(scaleFactor);
  rawObject.position.multiplyScalar(scaleFactor);

  let meshCount = 0;
  wrapper.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      meshCount += 1;
      const mesh = child as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.attributes.normal) {
        mesh.geometry.computeVertexNormals();
      }
    }
  });

  return { group: wrapper, meshCount };
}

/**
 * Loads the locally saved real Iron Man 3D .GLB asset (/models/ironman.glb) once,
 * decodes Draco geometry offline via /draco/, normalizes scale, and segments into
 * 6 seamless anatomical armor zones for Exploded View, painting, and Split/Merge.
 */
export function ensureBuiltInIronManLoaded(): Promise<ImportedModelEntry | null> {
  const existing = registry.get(BUILTIN_IRONMAN_ASSET_ID);
  if (existing) return Promise.resolve(existing);
  if (builtInIronManPromise) return builtInIronManPromise;

  builtInIronManPromise = (async () => {
    try {
      const resp = await fetch(BUILTIN_IRONMAN_URL);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} while loading ${BUILTIN_IRONMAN_URL}`);
      }
      const buffer = await resp.arrayBuffer();
      const loader = createGLTFLoader();
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(
          buffer,
          '',
          (result) => resolve(result),
          (err) => reject(err instanceof Error ? err : new Error('Failed to parse ironman.glb'))
        );
      });

      const { group, meshCount } = normalizeModelGroup(gltf.scene, 2.4);
      if (meshCount === 0) return null;

      const segmented = segmentIronManSuitIntoZones(group);
      const finalTemplate = segmented ?? group;
      const finalMeshCount = segmented ? segmented.children.length : meshCount;

      const entry: ImportedModelEntry = {
        assetId: BUILTIN_IRONMAN_ASSET_ID,
        name: 'Iron Man Suit',
        format: 'glb',
        template: finalTemplate,
        hasOriginalMaterials: true,
        meshCount: finalMeshCount,
      };
      registry.set(BUILTIN_IRONMAN_ASSET_ID, entry);
      return entry;
    } catch (err) {
      console.warn('[JARVIS] Built-in Iron Man GLB load failed, using fallback:', err);
      builtInIronManPromise = null;
      return null;
    }
  })();

  return builtInIronManPromise;
}

/**
 * Parses a user-selected .glb, .gltf, .obj, or .stl File entirely client-side
 * and registers a normalized template THREE.Group for instant rendering & cloning.
 */
export async function import3DModelFile(file: File): Promise<ImportedModelEntry> {
  const format = detect3DFormat(file.name);
  if (!format) {
    throw new Error(
      'Định dạng chưa hỗ trợ. Hãy chọn file 3D định dạng .GLB, .GLTF, .OBJ hoặc .STL.'
    );
  }

  const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Imported 3D';
  let parsedRoot: THREE.Object3D;
  let hasOriginalMaterials = false;

  if (format === 'glb' || format === 'gltf') {
    const buffer = await file.arrayBuffer();
    const loader = createGLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (result) => resolve(result),
        (err) => reject(err instanceof Error ? err : new Error('Không thể đọc file GLB/GLTF.'))
      );
    });
    parsedRoot = gltf.scene;
    hasOriginalMaterials = true;
  } else if (format === 'obj') {
    const text = await file.text();
    const loader = new OBJLoader();
    parsedRoot = loader.parse(text);
    hasOriginalMaterials = false;
  } else {
    const buffer = await file.arrayBuffer();
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: 0x00e5ff, metalness: 0.6, roughness: 0.25 })
    );
    parsedRoot = mesh;
    hasOriginalMaterials = false;
  }

  const { group, meshCount } = normalizeModelGroup(parsedRoot);
  if (meshCount === 0) {
    throw new Error('File 3D không chứa lưới hình học (mesh) nào.');
  }

  const assetId = uid('mdl');
  const entry: ImportedModelEntry = {
    assetId,
    name: baseName,
    format,
    template: group,
    hasOriginalMaterials,
    meshCount,
  };
  registry.set(assetId, entry);
  return entry;
}
