export type WorkspaceMode = '2D' | '3D';

export type Object2DType =
  | 'rectangle'
  | 'circle'
  | 'triangle'
  | 'line'
  | 'text'
  | 'freehand';

export type Object3DType =
  | 'cube'
  | 'sphere'
  | 'cylinder'
  | 'torus'
  | 'pyramid'
  | 'cone'
  | 'prism'
  | 'octahedron'
  | 'dodecahedron'
  | 'torusKnot'
  | 'dnaHelix'
  | 'satellite'
  | 'drone'
  | 'text3d'
  | 'arcReactor'
  | 'ironManSuit'
  | 'bulletTrain'
  | 'imported3d';

export type ObjectKind = Object2DType | Object3DType | 'group';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface PartOverride {
  color?: string;
  opacity?: number;
  metalness?: number;
  roughness?: number;
  visible?: boolean;
}

export interface SplitSourceMeta {
  splitBatchId: string;
  partKey?: string;
  initialSplitPos: Vec3;
  initialColor: string;
  initialOpacity: number;
  originalObject: Omit<SceneObject, 'splitSource'>;
}

export interface TrainSimulationState {
  running: boolean;
  speedLevel: 1 | 2 | 3; // 1 = 80 km/h, 2 = 180 km/h, 3 = 320 km/h
  direction: 1 | -1; // 1 = forward (+X), -1 = reverse (-X)
  doorsOpen: boolean;
  pantographRaised: boolean;
  headlightsOn: boolean;
}

export type DissectionMode =
  | 'none'
  | 'bisect'
  | 'section'
  | 'layerPeel'
  | 'blueprint'
  | 'xray';

export type DissectionAxis = 'x' | 'y' | 'z';

export interface DissectionState {
  mode: DissectionMode;
  axis: DissectionAxis;
  sliceOffset: number; // -1..1 along chosen local axis
  bisectGap: number; // 0..1 separation gap between the two laser-cut halves
  peelDepth: number; // 0..1 concentric layer peel depth (outer shell -> interior -> core)
  autoScan: boolean; // sweeps laser plane continuously in section / xray mode
  showCallouts: boolean; // shows 3D glowing blueprint tether rails & floating labels
  xrayShellOpacity: number; // 0.08..0.45 outer shell transparency in xray mode
}

export interface SceneObject {
  id: string;
  name: string;
  kind: ObjectKind;
  space: WorkspaceMode;
  layerId: string;
  parentId: string | null;
  childIds: string[];
  position: Vec3;
  rotation: Vec3; // degrees
  scale: Vec3;
  color: string;
  opacity: number;
  wireframe: boolean;
  visible: boolean;
  locked: boolean;
  width: number;
  height: number;
  depth: number;
  textContent?: string;
  strokeWidth?: number;
  points?: Point2D[]; // relative to object position for freehand strokes
  partTag?: string; // optional sub-component tag created by Split
  modelAssetId?: string; // in-memory registry key for imported 3D files
  modelFormat?: 'glb' | 'gltf' | 'obj' | 'stl';
  hologramShader?: boolean; // when true on imported3d, renders in translucent Stark hologram tint
  tintColorApplied?: boolean; // when true on imported3d native PBR, applies obj.color tint
  explodeAmount?: number; // 0 (assembled) .. 1 (fully exploded)
  partOverrides?: Record<string, PartOverride>; // per-subpart color/finish/visibility
  splitSource?: SplitSourceMeta; // enables Merge to reassemble split parts back into the exact original object
  trainState?: TrainSimulationState; // live simulation state for bulletTrain
  dissection?: DissectionState; // J.A.R.V.I.S. multi-mode holographic dissection state
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  order: number;
}

export interface DrawingToolState {
  active: boolean;
  tool: 'brush' | 'eraser';
  color: string;
  strokeWidth: number;
  smoothing: number;
}

export interface SavedProject {
  id: string;
  name: string;
  updatedAt: number;
  mode: WorkspaceMode;
  objects: SceneObject[];
  layers: Layer[];
}

export interface HologramEffectEvent {
  id: string;
  type: 'split' | 'merge' | 'delete' | 'select' | 'zoom';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  color: string;
  label?: string;
  createdAt: number;
}
