import { create } from 'zustand';
import {
  create2DObject,
  create3DObject,
  createDefaultLayers,
  createInitialSceneObjects,
  groupSceneObjects,
  reassembleSplitParts,
  splitSceneObject,
  ungroupOrSplitGroup,
} from '../engine/objectManipulation/SceneOperations';
import { DEFAULT_DISSECTION_STATE } from '../engine/three/dissectionEngine';
import { detachRealSubParts } from '../engine/three/hologramBuilder';
import { import3DModelFile } from '../engine/three/modelImportRegistry';
import { storageService } from '../services/storageService';
import type {
  DissectionState,
  DrawingToolState,
  HologramEffectEvent,
  Layer,
  Object2DType,
  Object3DType,
  PartOverride,
  Point2D,
  SavedProject,
  SceneObject,
  WorkspaceMode,
} from '../types/scene';
import { hologramAudio } from '../utils/hologramAudio';
import { clamp, uid } from '../utils/math';

interface HistoryEntry {
  objects: SceneObject[];
  layers: Layer[];
}

export interface Viewport2DState {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Camera3DDelta {
  orbitX: number;
  orbitY: number;
  zoomDelta: number;
  panX: number;
  panY: number;
  resetCounter: number;
}

interface WorkspaceStore {
  mode: WorkspaceMode;
  projectName: string;
  objects: SceneObject[];
  layers: Layer[];
  activeLayerId: string;
  selectedIds: string[];
  selectedPartKey: string | null;
  hoveredId: string | null;
  drawing: DrawingToolState;
  viewport2D: Viewport2DState;
  camera3DResetCounter: number;
  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  projects: SavedProject[];
  effects: HologramEffectEvent[];
  lastActionMessage: string;

  // Mode & Workspace
  setMode: (mode: WorkspaceMode) => void;
  setProjectName: (name: string) => void;
  resetViewport: () => void;
  panViewport2D: (dx: number, dy: number) => void;
  zoomViewport2D: (factor: number) => void;

  // Selection
  selectIds: (ids: string[]) => void;
  toggleSelectId: (id: string) => void;
  setSelectedPartKey: (partKey: string | null) => void;
  setHoveredId: (id: string | null) => void;
  clearSelection: () => void;

  // Object CRUD & Transforms
  add2DObject: (kind: Object2DType, overrides?: Partial<SceneObject>) => SceneObject;
  add3DObject: (kind: Object3DType, overrides?: Partial<SceneObject>) => SceneObject;
  import3DFile: (file: File) => Promise<SceneObject>;
  addFreehandStroke: (center: Point2D, localPoints: Point2D[], width: number, height: number) => SceneObject;
  updateObject: (id: string, patch: Partial<SceneObject>, pushHistory?: boolean) => void;
  setObjectDissection: (id: string, patch: Partial<DissectionState>, pushHistory?: boolean) => void;
  updatePartOverride: (id: string, partKey: string, patch: Partial<PartOverride>, pushHistory?: boolean) => void;
  resetPartOverrides: (id: string, partKey?: string) => void;
  commitHistorySnapshot: () => void;
  deleteSelected: () => void;
  deleteObjectById: (id: string) => void;
  duplicateSelected: () => void;
  clearWorkspaceSpace: () => void;

  // Group / Ungroup / Split / Merge
  groupSelected: () => boolean;
  ungroupSelected: () => boolean;
  splitSelected: (effectPos?: { x: number; y: number }) => boolean;
  mergeSelected: (effectPos?: { x: number; y: number }) => boolean;

  // Drawing
  setDrawing: (patch: Partial<DrawingToolState>) => void;
  toggleDrawingActive: () => void;

  // Layers
  addLayer: (name?: string) => void;
  toggleLayerVisible: (id: string) => void;
  toggleLayerLocked: (id: string) => void;
  setActiveLayer: (id: string) => void;
  deleteLayer: (id: string) => void;
  moveLayerOrder: (id: string, direction: 'up' | 'down') => void;

  // History
  undo: () => void;
  redo: () => void;

  // Projects (LocalStorage)
  saveCurrentProject: (customName?: string) => void;
  loadProject: (id: string) => void;
  deleteProject: (id: string) => void;
  createNewProject: () => void;

  // Effects
  triggerEffect: (effect: Omit<HologramEffectEvent, 'id' | 'createdAt'>) => void;
  pruneEffects: (now: number) => void;
}

const MAX_HISTORY = 40;

const initialAutosave = storageService.loadAutosave();
const initialLayers = initialAutosave?.layers?.length
  ? initialAutosave.layers
  : createDefaultLayers();
let initialObjects: SceneObject[] = initialAutosave?.objects?.length
  ? initialAutosave.objects
  : createInitialSceneObjects();
let initialMode: WorkspaceMode = initialAutosave?.mode ?? '3D';
let initialSelectedIds: string[] = [];

// One-time showcase injection so existing saved workspaces receive Iron Man Mark VII immediately
try {
  const IRONMAN_SEED_KEY = 'jarvis_ironman_seeded_v1';
  const hasSuit = initialObjects.some((o) => o.kind === 'ironManSuit');
  if (!hasSuit && !localStorage.getItem(IRONMAN_SEED_KEY)) {
    // Gently nudge any existing 3D objects right at (0, *, 0) to the side so the armor stands unobstructed
    initialObjects = initialObjects.map((o) => {
      if (o.space === '3D' && o.parentId === null && Math.hypot(o.position.x, o.position.z) < 1.35) {
        return {
          ...o,
          position: { ...o.position, x: o.position.x >= 0 ? 2.6 : -2.6 },
        };
      }
      return o;
    });
    const heroSuit = create3DObject('ironManSuit', initialLayers[0]?.id ?? 'layer_core', {
      id: 'init_3d_ironman',
      name: 'Iron Man Mark VII',
      position: { x: 0, y: 1.26, z: 0 },
      scale: { x: 1.12, y: 1.12, z: 1.12 },
      color: '#B91C1C',
      opacity: 1,
      wireframe: false,
    });
    initialObjects = [...initialObjects, heroSuit];
    initialMode = '3D';
    initialSelectedIds = [heroSuit.id];
    localStorage.setItem(IRONMAN_SEED_KEY, '1');
  }

  const TRAIN_SEED_KEY = 'jarvis_train_seeded_v1';
  const hasTrain = initialObjects.some((o) => o.kind === 'bulletTrain');
  if (!hasTrain && !localStorage.getItem(TRAIN_SEED_KEY)) {
    // Move any existing 3D objects along the central rail corridor back cleanly so the train runs unobstructed
    initialObjects = initialObjects.map((o) => {
      if (o.space === '3D' && o.parentId === null && Math.abs(o.position.z) < 1.55) {
        return {
          ...o,
          position: {
            ...o.position,
            x: o.kind === 'ironManSuit' ? -3.1 : o.position.x,
            z: o.position.z >= 0 ? -2.0 : o.position.z - 1.6,
          },
        };
      }
      return o;
    });
    const heroTrain = create3DObject('bulletTrain', initialLayers[0]?.id ?? 'layer_core', {
      id: 'init_3d_train',
      name: 'Mag-Rail E8 Train',
      position: { x: 0, y: 0.04, z: 0.25 },
      rotation: { x: 0, y: -22, z: 0 },
      scale: { x: 0.92, y: 0.92, z: 0.92 },
    });
    initialObjects = [...initialObjects, heroTrain];
    initialMode = '3D';
    initialSelectedIds = [heroTrain.id];
    localStorage.setItem(TRAIN_SEED_KEY, '1');
  }
} catch {
  // Ignore storage access issues
}

function pushSnapshot(state: WorkspaceStore): HistoryEntry[] {
  const entry: HistoryEntry = {
    objects: JSON.parse(JSON.stringify(state.objects)),
    layers: JSON.parse(JSON.stringify(state.layers)),
  };
  return [...state.historyPast.slice(-(MAX_HISTORY - 1)), entry];
}

function scheduleAutosave(state: Pick<WorkspaceStore, 'mode' | 'objects' | 'layers' | 'projectName'>) {
  storageService.saveAutosave({
    mode: state.mode,
    objects: state.objects,
    layers: state.layers,
    projectName: state.projectName,
  });
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  mode: initialMode,
  projectName: initialAutosave?.projectName ?? 'Stark Lab Schematic 01',
  objects: initialObjects,
  layers: initialLayers,
  activeLayerId: initialLayers[0]?.id ?? 'layer_core',
  selectedIds: initialSelectedIds,
  selectedPartKey: null,
  hoveredId: null,
  drawing: {
    active: false,
    tool: 'brush',
    color: '#00E5FF',
    strokeWidth: 4,
    smoothing: 0.35,
  },
  viewport2D: {
    panX: 0,
    panY: 0,
    zoom: 1,
  },
  camera3DResetCounter: 0,
  historyPast: [],
  historyFuture: [],
  projects: storageService.loadProjects(),
  effects: [],
  lastActionMessage: 'Workspace ready — pinch to grab or select a shape',

  setMode: (mode) => {
    set((s) => {
      const next = {
        mode,
        selectedIds: [],
        selectedPartKey: null,
        hoveredId: null,
        drawing: mode === '3D' ? { ...s.drawing, active: false } : s.drawing,
        lastActionMessage: `Switched to ${mode} Holographic Workspace`,
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    });
  },

  setProjectName: (projectName) => {
    set((s) => {
      scheduleAutosave({ ...s, projectName });
      return { projectName };
    });
  },

  resetViewport: () =>
    set((s) => ({
      viewport2D: { panX: 0, panY: 0, zoom: 1 },
      camera3DResetCounter: s.camera3DResetCounter + 1,
      lastActionMessage: 'Viewport centered',
    })),

  panViewport2D: (dx, dy) =>
    set((s) => ({
      viewport2D: {
        ...s.viewport2D,
        panX: clamp(s.viewport2D.panX + dx, -1800, 1800),
        panY: clamp(s.viewport2D.panY + dy, -1200, 1200),
      },
    })),

  zoomViewport2D: (factor) =>
    set((s) => ({
      viewport2D: {
        ...s.viewport2D,
        zoom: clamp(s.viewport2D.zoom * factor, 0.35, 3.2),
      },
    })),

  selectIds: (ids) => set({ selectedIds: ids, selectedPartKey: null }),

  toggleSelectId: (id) =>
    set((s) => {
      const exists = s.selectedIds.includes(id);
      return {
        selectedIds: exists
          ? s.selectedIds.filter((item) => item !== id)
          : [...s.selectedIds, id],
        selectedPartKey: null,
      };
    }),

  setSelectedPartKey: (selectedPartKey) => set({ selectedPartKey }),

  setHoveredId: (hoveredId) => set({ hoveredId }),

  clearSelection: () => set({ selectedIds: [], selectedPartKey: null }),

  add2DObject: (kind, overrides = {}) => {
    const s = get();
    const obj = create2DObject(kind, s.activeLayerId, overrides);
    const historyPast = pushSnapshot(s);
    const objects = [...s.objects, obj];
    hologramAudio.playCreate();
    set({
      mode: '2D',
      objects,
      selectedIds: [obj.id],
      historyPast,
      historyFuture: [],
      lastActionMessage: `Created ${obj.name}`,
    });
    scheduleAutosave({ ...get() });
    return obj;
  },

  add3DObject: (kind, overrides = {}) => {
    const s = get();
    const obj = create3DObject(kind, s.activeLayerId, overrides);
    const historyPast = pushSnapshot(s);
    const objects = [...s.objects, obj];
    hologramAudio.playCreate();
    set({
      mode: '3D',
      objects,
      selectedIds: [obj.id],
      historyPast,
      historyFuture: [],
      lastActionMessage: `Projected 3D ${obj.name}`,
    });
    scheduleAutosave({ ...get() });
    return obj;
  },

  import3DFile: async (file: File) => {
    const entry = await import3DModelFile(file);
    const created = get().add3DObject('imported3d', {
      name: entry.name,
      position: { x: 0, y: 1.35, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      color: '#00E5FF',
      opacity: entry.hasOriginalMaterials ? 1 : 0.88,
      wireframe: !entry.hasOriginalMaterials,
      modelAssetId: entry.assetId,
      modelFormat: entry.format,
      hologramShader: !entry.hasOriginalMaterials,
    });
    set({
      lastActionMessage: `Imported ${entry.name} (.${entry.format.toUpperCase()})`,
    });
    return created;
  },

  addFreehandStroke: (center, localPoints, width, height) => {
    const s = get();
    const obj = create2DObject('freehand', s.activeLayerId, {
      name: `Holo Trace ${s.objects.filter((o) => o.kind === 'freehand').length + 1}`,
      position: { x: center.x, y: center.y, z: 0 },
      points: localPoints,
      width,
      height,
      color: s.drawing.color,
      strokeWidth: s.drawing.strokeWidth,
      opacity: 0.95,
    });
    const historyPast = pushSnapshot(s);
    const objects = [...s.objects, obj];
    set({
      objects,
      historyPast,
      historyFuture: [],
      lastActionMessage: `Saved ${obj.name}`,
    });
    scheduleAutosave({ ...get() });
    return obj;
  },

  commitHistorySnapshot: () => {
    set((s) => ({
      historyPast: pushSnapshot(s),
      historyFuture: [],
    }));
  },

  updateObject: (id, patch, shouldPushHistory = false) => {
    set((s) => {
      const historyPast = shouldPushHistory ? pushSnapshot(s) : s.historyPast;
      const objects = s.objects.map((o) => (o.id === id ? { ...o, ...patch } : o));
      const next = {
        objects,
        historyPast,
        historyFuture: shouldPushHistory ? [] : s.historyFuture,
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    });
  },

  setObjectDissection: (id, patch, shouldPushHistory = true) => {
    set((s) => {
      const historyPast = shouldPushHistory ? pushSnapshot(s) : s.historyPast;
      const objects = s.objects.map((o) => {
        if (o.id !== id) return o;
        const prev = { ...DEFAULT_DISSECTION_STATE, ...(o.dissection ?? {}) };
        const nextDissection: DissectionState = { ...prev, ...patch };
        let nextExplode = o.explodeAmount ?? 0;

        if (patch.mode === 'blueprint') {
          nextExplode = nextExplode < 0.25 ? 0.78 : nextExplode;
        } else if (patch.mode) {
          nextExplode = 0;
        }

        return {
          ...o,
          dissection: nextDissection,
          explodeAmount: nextExplode,
        };
      });
      const next = {
        objects,
        historyPast,
        historyFuture: shouldPushHistory ? [] : s.historyFuture,
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    });
  },

  updatePartOverride: (id, partKey, patch, shouldPushHistory = false) => {
    set((s) => {
      const historyPast = shouldPushHistory ? pushSnapshot(s) : s.historyPast;
      const objects = s.objects.map((o) => {
        if (o.id !== id) return o;
        const prevOverrides = o.partOverrides ?? {};
        const prevPart = prevOverrides[partKey] ?? {};
        return {
          ...o,
          partOverrides: {
            ...prevOverrides,
            [partKey]: { ...prevPart, ...patch },
          },
        };
      });
      const next = {
        objects,
        historyPast,
        historyFuture: shouldPushHistory ? [] : s.historyFuture,
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    });
  },

  resetPartOverrides: (id, partKey) => {
    set((s) => {
      const historyPast = pushSnapshot(s);
      const objects = s.objects.map((o) => {
        if (o.id !== id) return o;
        if (!partKey) {
          return { ...o, partOverrides: undefined, tintColorApplied: false };
        }
        const nextOverrides = { ...(o.partOverrides ?? {}) };
        delete nextOverrides[partKey];
        return {
          ...o,
          partOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
        };
      });
      const next = {
        objects,
        historyPast,
        historyFuture: [],
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    });
  },

  deleteObjectById: (id) => {
    const s = get();
    const target = s.objects.find((o) => o.id === id);
    if (!target) return;
    const toRemove = new Set<string>([id, ...target.childIds]);
    const historyPast = pushSnapshot(s);
    const objects = s.objects.filter((o) => !toRemove.has(o.id));
    hologramAudio.playDelete();
    set({
      objects,
      selectedIds: s.selectedIds.filter((sid) => !toRemove.has(sid)),
      historyPast,
      historyFuture: [],
      lastActionMessage: `Removed ${target.name}`,
    });
    scheduleAutosave({ ...get() });
  },

  deleteSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const toRemove = new Set<string>();
    for (const sid of s.selectedIds) {
      toRemove.add(sid);
      const found = s.objects.find((o) => o.id === sid);
      if (found) {
        found.childIds.forEach((cid) => toRemove.add(cid));
      }
    }
    const historyPast = pushSnapshot(s);
    const objects = s.objects.filter((o) => !toRemove.has(o.id));
    hologramAudio.playDelete();
    set({
      objects,
      selectedIds: [],
      historyPast,
      historyFuture: [],
      lastActionMessage: `Deleted ${s.selectedIds.length} object(s)`,
    });
    get().triggerEffect({
      type: 'delete',
      x: 0.5,
      y: 0.5,
      color: '#FF4D6D',
      label: 'DELETED',
    });
    scheduleAutosave({ ...get() });
  },

  duplicateSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const historyPast = pushSnapshot(s);
    const created: SceneObject[] = [];
    const newSelected: string[] = [];
    const offset = s.mode === '2D' ? 36 : 0.85;

    for (const sid of s.selectedIds) {
      const orig = s.objects.find((o) => o.id === sid);
      if (!orig) continue;

      if (orig.kind === 'group') {
        const newGroupId = uid('grp');
        const clonedChildren: SceneObject[] = [];
        for (const cid of orig.childIds) {
          const child = s.objects.find((o) => o.id === cid);
          if (!child) continue;
          clonedChildren.push({
            ...JSON.parse(JSON.stringify(child)),
            id: uid('obj'),
            parentId: newGroupId,
          });
        }
        const clonedGroup: SceneObject = {
          ...JSON.parse(JSON.stringify(orig)),
          id: newGroupId,
          name: `${orig.name} Copy`,
          childIds: clonedChildren.map((c) => c.id),
          position: {
            x: orig.position.x + offset,
            y: orig.position.y + (s.mode === '2D' ? offset : 0),
            z: orig.position.z + (s.mode === '3D' ? offset * 0.5 : 0),
          },
        };
        created.push(...clonedChildren, clonedGroup);
        newSelected.push(newGroupId);
      } else {
        const clone: SceneObject = {
          ...JSON.parse(JSON.stringify(orig)),
          id: uid('obj'),
          name: `${orig.name} Copy`,
          parentId: null,
          position: {
            x: orig.position.x + offset,
            y: orig.position.y + (s.mode === '2D' ? offset : 0),
            z: orig.position.z + (s.mode === '3D' ? offset * 0.5 : 0),
          },
        };
        created.push(clone);
        newSelected.push(clone.id);
      }
    }

    hologramAudio.playCreate();
    set({
      objects: [...s.objects, ...created],
      selectedIds: newSelected,
      historyPast,
      historyFuture: [],
      lastActionMessage: `Duplicated ${newSelected.length} object(s)`,
    });
    scheduleAutosave({ ...get() });
  },

  clearWorkspaceSpace: () => {
    const s = get();
    const historyPast = pushSnapshot(s);
    const objects = s.objects.filter((o) => o.space !== s.mode);
    set({
      objects,
      selectedIds: [],
      historyPast,
      historyFuture: [],
      lastActionMessage: `Cleared ${s.mode} workspace`,
    });
    scheduleAutosave({ ...get() });
  },

  groupSelected: () => {
    const s = get();
    const res = groupSceneObjects(s.objects, s.selectedIds, s.mode, s.activeLayerId);
    if (!res) return false;
    const historyPast = pushSnapshot(s);
    hologramAudio.playMerge();
    set({
      objects: res.objects,
      selectedIds: [res.groupId],
      historyPast,
      historyFuture: [],
      lastActionMessage: 'Grouped selected objects',
    });
    scheduleAutosave({ ...get() });
    return true;
  },

  ungroupSelected: () => {
    const s = get();
    const groupId = s.selectedIds.find((id) =>
      s.objects.some((o) => o.id === id && o.kind === 'group')
    );
    if (!groupId) return false;
    const res = ungroupOrSplitGroup(s.objects, groupId, 1);
    if (!res) return false;
    const historyPast = pushSnapshot(s);
    hologramAudio.playSplit();
    set({
      objects: res.objects,
      selectedIds: res.releasedIds,
      historyPast,
      historyFuture: [],
      lastActionMessage: `Ungrouped ${res.releasedIds.length} objects`,
    });
    scheduleAutosave({ ...get() });
    return true;
  },

  splitSelected: (effectPos) => {
    const s = get();
    const targetId = s.selectedIds[0];
    if (!targetId) return false;
    const target = s.objects.find((o) => o.id === targetId);
    if (!target) return false;

    // For 3D non-group objects, detach REAL sub-meshes / real procedural parts first!
    if (target.space === '3D' && target.kind !== 'group') {
      const realDetached = detachRealSubParts(target);
      if (realDetached && realDetached.newObjects.length >= 2) {
        const historyPast = pushSnapshot(s);
        const remaining = s.objects.filter((o) => o.id !== targetId);
        const newIds = realDetached.newObjects.map((o) => o.id);
        hologramAudio.playSplit();
        set({
          objects: [...remaining, ...realDetached.newObjects],
          selectedIds: newIds,
          selectedPartKey: null,
          historyPast,
          historyFuture: [],
          lastActionMessage: `Detached ${newIds.length} real 3D components`,
        });
        get().triggerEffect({
          type: 'split',
          x: effectPos?.x ?? 0.5,
          y: effectPos?.y ?? 0.5,
          color: '#00E5FF',
          label: `DETACHED ×${newIds.length}`,
        });
        scheduleAutosave({ ...get() });
        return true;
      }
    }

    const res = splitSceneObject(s.objects, targetId);
    if (!res) return false;
    const historyPast = pushSnapshot(s);
    hologramAudio.playSplit();
    set({
      objects: res.objects,
      selectedIds: res.newIds,
      selectedPartKey: null,
      historyPast,
      historyFuture: [],
      lastActionMessage: `Split into ${res.newIds.length} independent components`,
    });
    get().triggerEffect({
      type: 'split',
      x: effectPos?.x ?? 0.5,
      y: effectPos?.y ?? 0.5,
      color: '#00E5FF',
      label: `SPLIT ×${res.newIds.length}`,
    });
    scheduleAutosave({ ...get() });
    return true;
  },

  mergeSelected: (effectPos) => {
    const s = get();
    if (s.selectedIds.length === 0) return false;

    // 1. If a single 3D object is currently dissected or in Exploded View, seal it smoothly back to intact form
    if (s.selectedIds.length === 1) {
      const single = s.objects.find((o) => o.id === s.selectedIds[0]);
      const isDissected = Boolean(single?.dissection && single.dissection.mode !== 'none');
      if (single && single.space === '3D' && (isDissected || (single.explodeAmount ?? 0) > 0.01)) {
        const historyPast = pushSnapshot(s);
        const objects = s.objects.map((o) =>
          o.id === single.id
            ? {
                ...o,
                explodeAmount: 0,
                dissection: { ...DEFAULT_DISSECTION_STATE, mode: 'none' as const },
              }
            : o
        );
        hologramAudio.playMerge();
        set({
          objects,
          selectedPartKey: null,
          historyPast,
          historyFuture: [],
          lastActionMessage: `Reassembled ${single.name}`,
        });
        get().triggerEffect({
          type: 'merge',
          x: effectPos?.x ?? 0.5,
          y: effectPos?.y ?? 0.5,
          color: '#00E5FF',
          label: 'LẮP NGUYÊN KHỐI',
        });
        scheduleAutosave({ ...get() });
        return true;
      }
    }

    // 2. If selected parts belong to a Split batch, reassemble back into the exact original object!
    const reassembled = reassembleSplitParts(s.objects, s.selectedIds, s.mode);
    if (reassembled) {
      const historyPast = pushSnapshot(s);
      hologramAudio.playMerge();
      set({
        objects: reassembled.objects,
        selectedIds: [reassembled.restoredId],
        selectedPartKey: null,
        historyPast,
        historyFuture: [],
        lastActionMessage: `Reassembled ${reassembled.restoredName}`,
      });
      get().triggerEffect({
        type: 'merge',
        x: effectPos?.x ?? 0.5,
        y: effectPos?.y ?? 0.5,
        color: '#00E5FF',
        label: 'REASSEMBLED',
      });
      scheduleAutosave({ ...get() });
      return true;
    }

    // 3. Otherwise merge 2+ distinct objects into a Group assembly
    if (s.selectedIds.length < 2) return false;
    const ok = get().groupSelected();
    if (ok) {
      get().triggerEffect({
        type: 'merge',
        x: effectPos?.x ?? 0.5,
        y: effectPos?.y ?? 0.5,
        color: '#1677FF',
        label: 'MERGED GROUP',
      });
      set({ lastActionMessage: `Merged ${s.selectedIds.length} objects into a group` });
    }
    return ok;
  },

  setDrawing: (patch) =>
    set((s) => ({
      drawing: { ...s.drawing, ...patch },
    })),

  toggleDrawingActive: () =>
    set((s) => {
      const nextActive = !s.drawing.active;
      return {
        mode: nextActive ? '2D' : s.mode,
        drawing: { ...s.drawing, active: nextActive },
        lastActionMessage: nextActive
          ? 'Drawing Mode enabled — trace with index finger or pointer'
          : 'Drawing Mode disabled',
      };
    }),

  addLayer: (name) =>
    set((s) => {
      const historyPast = pushSnapshot(s);
      const id = uid('layer');
      const newLayer: Layer = {
        id,
        name: name || `Holo Layer ${s.layers.length + 1}`,
        visible: true,
        locked: false,
        order: s.layers.length,
      };
      const layers = [...s.layers, newLayer];
      scheduleAutosave({ ...s, layers });
      return {
        layers,
        activeLayerId: id,
        historyPast,
        historyFuture: [],
        lastActionMessage: `Added layer ${newLayer.name}`,
      };
    }),

  toggleLayerVisible: (id) =>
    set((s) => {
      const layers = s.layers.map((l) =>
        l.id === id ? { ...l, visible: !l.visible } : l
      );
      scheduleAutosave({ ...s, layers });
      return { layers };
    }),

  toggleLayerLocked: (id) =>
    set((s) => {
      const layers = s.layers.map((l) =>
        l.id === id ? { ...l, locked: !l.locked } : l
      );
      scheduleAutosave({ ...s, layers });
      return { layers };
    }),

  setActiveLayer: (activeLayerId) => set({ activeLayerId }),

  deleteLayer: (id) =>
    set((s) => {
      if (s.layers.length <= 1) return s;
      const historyPast = pushSnapshot(s);
      const layers = s.layers.filter((l) => l.id !== id);
      const fallbackId = layers[0].id;
      const objects = s.objects.map((o) =>
        o.layerId === id ? { ...o, layerId: fallbackId } : o
      );
      scheduleAutosave({ ...s, layers, objects });
      return {
        layers,
        objects,
        activeLayerId: s.activeLayerId === id ? fallbackId : s.activeLayerId,
        historyPast,
        historyFuture: [],
      };
    }),

  moveLayerOrder: (id, direction) =>
    set((s) => {
      const idx = s.layers.findIndex((l) => l.id === id);
      if (idx === -1) return s;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= s.layers.length) return s;
      const copy = [...s.layers];
      [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
      const layers = copy.map((l, i) => ({ ...l, order: i }));
      scheduleAutosave({ ...s, layers });
      return { layers };
    }),

  undo: () =>
    set((s) => {
      if (s.historyPast.length === 0) return s;
      const previous = s.historyPast[s.historyPast.length - 1];
      const currentEntry: HistoryEntry = {
        objects: JSON.parse(JSON.stringify(s.objects)),
        layers: JSON.parse(JSON.stringify(s.layers)),
      };
      const next = {
        objects: previous.objects,
        layers: previous.layers,
        selectedIds: [],
        historyPast: s.historyPast.slice(0, -1),
        historyFuture: [currentEntry, ...s.historyFuture.slice(0, MAX_HISTORY - 1)],
        lastActionMessage: 'Undid last action',
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    }),

  redo: () =>
    set((s) => {
      if (s.historyFuture.length === 0) return s;
      const nextEntry = s.historyFuture[0];
      const currentEntry: HistoryEntry = {
        objects: JSON.parse(JSON.stringify(s.objects)),
        layers: JSON.parse(JSON.stringify(s.layers)),
      };
      const next = {
        objects: nextEntry.objects,
        layers: nextEntry.layers,
        selectedIds: [],
        historyPast: [...s.historyPast, currentEntry],
        historyFuture: s.historyFuture.slice(1),
        lastActionMessage: 'Redid action',
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    }),

  saveCurrentProject: (customName) =>
    set((s) => {
      const name = (customName ?? s.projectName).trim() || 'Untitled Hologram';
      const existing = s.projects.find((p) => p.name === name);
      const saved: SavedProject = {
        id: existing?.id ?? uid('proj'),
        name,
        updatedAt: Date.now(),
        mode: s.mode,
        objects: JSON.parse(JSON.stringify(s.objects)),
        layers: JSON.parse(JSON.stringify(s.layers)),
      };
      const projects = existing
        ? s.projects.map((p) => (p.id === existing.id ? saved : p))
        : [saved, ...s.projects];
      storageService.saveProjects(projects);
      return {
        projectName: name,
        projects,
        lastActionMessage: `Saved project "${name}"`,
      };
    }),

  loadProject: (id) =>
    set((s) => {
      const target = s.projects.find((p) => p.id === id);
      if (!target) return s;
      const historyPast = pushSnapshot(s);
      const next = {
        mode: target.mode,
        projectName: target.name,
        objects: JSON.parse(JSON.stringify(target.objects)) as SceneObject[],
        layers: JSON.parse(JSON.stringify(target.layers)) as Layer[],
        activeLayerId: target.layers[0]?.id ?? 'layer_core',
        selectedIds: [],
        historyPast,
        historyFuture: [],
        lastActionMessage: `Loaded project "${target.name}"`,
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    }),

  deleteProject: (id) =>
    set((s) => {
      const projects = s.projects.filter((p) => p.id !== id);
      storageService.saveProjects(projects);
      return { projects, lastActionMessage: 'Deleted saved project' };
    }),

  createNewProject: () =>
    set((s) => {
      const historyPast = pushSnapshot(s);
      const layers = createDefaultLayers();
      const objects = createInitialSceneObjects();
      const next = {
        projectName: `Stark Schematic ${s.projects.length + 1}`,
        layers,
        objects,
        activeLayerId: layers[0].id,
        selectedIds: [],
        historyPast,
        historyFuture: [],
        lastActionMessage: 'Initialized fresh holographic project',
      };
      scheduleAutosave({ ...s, ...next });
      return next;
    }),

  triggerEffect: (effect) =>
    set((s) => ({
      effects: [
        ...s.effects.slice(-8),
        { ...effect, id: uid('fx'), createdAt: performance.now() },
      ],
    })),

  pruneEffects: (now) =>
    set((s) => ({
      effects: s.effects.filter((e) => now - e.createdAt < 900),
    })),
}));
