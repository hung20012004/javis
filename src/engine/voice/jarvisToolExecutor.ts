import { useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type {
  DissectionAxis,
  DissectionMode,
  DissectionState,
  Object2DType,
  Object3DType,
} from '../../types/scene';
import { clamp } from '../../utils/math';
import {
  DEFAULT_TRAIN_STATE,
  TRAIN_SPEED_KMH,
} from '../three/bulletTrainBuilder';
import { DISSECTION_MODE_META } from '../three/dissectionEngine';

export interface IncomingToolCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

export interface OutgoingToolResponse {
  id?: string;
  name?: string;
  response: Record<string, unknown>;
}

const VALID_2D: Object2DType[] = ['rectangle', 'circle', 'triangle', 'line', 'text'];
const VALID_3D: Object3DType[] = [
  'arcReactor',
  'cube',
  'sphere',
  'cylinder',
  'torus',
  'pyramid',
  'cone',
  'prism',
  'octahedron',
  'dodecahedron',
  'torusKnot',
  'dnaHelix',
  'satellite',
  'drone',
  'text3d',
  'ironManSuit',
  'bulletTrain',
];

function isValidHex(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim());
}

export function executeJarvisToolCall(call: IncomingToolCall): {
  toolResponse: OutgoingToolResponse;
  badgeText: string;
} {
  const name = call.name ?? '';
  const args = call.args ?? {};
  const wStore = useWorkspaceStore.getState();

  const reply = (
    ok: boolean,
    summary: string,
    badgeText: string,
    extra: Record<string, unknown> = {}
  ) => ({
    toolResponse: {
      id: call.id,
      name,
      response: { ok, summary, ...extra },
    },
    badgeText,
  });

  if (name === 'switch_workspace_mode') {
    const raw = String(args.mode ?? '').toUpperCase();
    const targetMode = raw === '3D' ? '3D' : '2D';
    wStore.setMode(targetMode);
    return reply(
      true,
      `Switched workspace to ${targetMode} mode.`,
      `Mode → ${targetMode}`
    );
  }

  if (name === 'create_2d_object') {
    const rawKind = String(args.kind ?? 'circle') as Object2DType;
    const kind: Object2DType = VALID_2D.includes(rawKind) ? rawKind : 'circle';
    const overrides: Record<string, unknown> = {};
    if (isValidHex(args.color)) overrides.color = args.color.trim();
    if (typeof args.textContent === 'string' && args.textContent.trim()) {
      overrides.textContent = args.textContent.trim();
    }
    if (typeof args.name === 'string' && args.name.trim()) {
      overrides.name = args.name.trim();
    }
    const created = wStore.add2DObject(kind, overrides);
    return reply(
      true,
      `Created 2D ${created.kind} named "${created.name}".`,
      `+2D ${created.name}`,
      { id: created.id }
    );
  }

  if (name === 'create_3d_object') {
    const rawKind = String(args.kind ?? 'arcReactor') as Object3DType;
    const kind: Object3DType = VALID_3D.includes(rawKind) ? rawKind : 'arcReactor';
    const overrides: Record<string, unknown> = {};
    if (isValidHex(args.color)) overrides.color = args.color.trim();
    if (typeof args.textContent === 'string' && args.textContent.trim()) {
      overrides.textContent = args.textContent.trim();
    }
    if (typeof args.name === 'string' && args.name.trim()) {
      overrides.name = args.name.trim();
    }
    const created = wStore.add3DObject(kind, overrides);
    return reply(
      true,
      `Projected 3D ${created.kind} named "${created.name}".`,
      `+3D ${created.name}`,
      { id: created.id }
    );
  }

  if (name === 'transform_selected') {
    let targetIds = [...wStore.selectedIds];
    if (targetIds.length === 0) {
      // Fallback to most recent top-level object in active mode
      const spaceObjs = wStore.objects.filter(
        (o) => o.space === wStore.mode && o.parentId === null
      );
      if (spaceObjs.length > 0) {
        const last = spaceObjs[spaceObjs.length - 1];
        targetIds = [last.id];
        wStore.selectIds(targetIds);
      }
    }

    if (targetIds.length === 0) {
      return reply(false, 'No object available to transform in the active space.', 'No Target');
    }

    wStore.commitHistorySnapshot();
    const changes: string[] = [];

    for (const id of targetIds) {
      const obj = useWorkspaceStore.getState().objects.find((o) => o.id === id);
      if (!obj || obj.locked) continue;

      const patch: Record<string, unknown> = {};

      if (typeof args.scaleMultiplier === 'number' && Number.isFinite(args.scaleMultiplier)) {
        const m = clamp(args.scaleMultiplier, 0.25, 3.5);
        patch.scale = {
          x: Number(clamp(obj.scale.x * m, 0.2, 5).toFixed(2)),
          y: Number(clamp(obj.scale.y * m, 0.2, 5).toFixed(2)),
          z: obj.space === '3D' ? Number(clamp(obj.scale.z * m, 0.2, 5).toFixed(2)) : obj.scale.z,
        };
        changes.push(`scale ×${m.toFixed(1)}`);
      }

      if (typeof args.rotateDeltaDeg === 'number' && Number.isFinite(args.rotateDeltaDeg)) {
        const deg = args.rotateDeltaDeg;
        patch.rotation =
          obj.space === '3D'
            ? { ...obj.rotation, y: Number(((obj.rotation.y + deg) % 360).toFixed(1)) }
            : { ...obj.rotation, z: Number(((obj.rotation.z + deg) % 360).toFixed(1)) };
        changes.push(`rotate ${deg > 0 ? '+' : ''}${deg}°`);
      }

      if (isValidHex(args.color)) {
        patch.color = args.color.trim();
        if (
          obj.kind === 'imported3d' ||
          obj.kind === 'ironManSuit' ||
          obj.kind === 'bulletTrain'
        ) {
          patch.tintColorApplied = true;
        }
        changes.push(`color ${args.color.trim()}`);
      }

      if (typeof args.wireframe === 'boolean') {
        patch.wireframe = args.wireframe;
        changes.push(args.wireframe ? 'wireframe on' : 'wireframe off');
      }

      if (typeof args.opacity === 'number' && Number.isFinite(args.opacity)) {
        patch.opacity = Number(clamp(args.opacity, 0.15, 1).toFixed(2));
        changes.push(`opacity ${Math.round(Number(patch.opacity) * 100)}%`);
      }

      if (typeof args.explodeAmount === 'number' && Number.isFinite(args.explodeAmount)) {
        const exp = Number(clamp(args.explodeAmount, 0, 1).toFixed(2));
        patch.explodeAmount = exp;
        changes.push(exp > 0 ? `explode ${Math.round(exp * 100)}%` : 'reassembled');
      }

      if (Object.keys(patch).length > 0) {
        wStore.updateObject(id, patch);
      }
    }

    const label = changes.length > 0 ? changes.slice(0, 2).join(', ') : 'Transformed';
    return reply(
      true,
      `Applied ${label} to ${targetIds.length} object(s).`,
      label
    );
  }

  if (name === 'control_train') {
    if (wStore.mode !== '3D') {
      wStore.setMode('3D');
    }
    const freshStore = useWorkspaceStore.getState();
    let train =
      freshStore.objects.find(
        (o) => freshStore.selectedIds.includes(o.id) && o.kind === 'bulletTrain'
      ) ??
      freshStore.objects.find((o) => o.kind === 'bulletTrain' && o.space === '3D');

    if (!train) {
      train = freshStore.add3DObject('bulletTrain');
    } else if (!freshStore.selectedIds.includes(train.id)) {
      freshStore.selectIds([train.id]);
    }

    const cur = { ...DEFAULT_TRAIN_STATE, ...(train.trainState ?? {}) };
    const nextTrainState = { ...cur };
    const patch: Record<string, unknown> = {};
    const notes: string[] = [];

    if (typeof args.running === 'boolean') {
      nextTrainState.running = args.running;
      notes.push(args.running ? 'running' : 'stopped');
    }
    if (typeof args.speedLevel === 'number' && Number.isFinite(args.speedLevel)) {
      const clampedLvl = clamp(Math.round(args.speedLevel), 1, 3) as 1 | 2 | 3;
      nextTrainState.speedLevel = clampedLvl;
      if (args.running !== false) nextTrainState.running = true;
      notes.push(`${TRAIN_SPEED_KMH[clampedLvl]} km/h`);
    }
    if (args.direction === 1 || args.direction === -1) {
      nextTrainState.direction = args.direction;
      notes.push(args.direction === 1 ? 'forward' : 'reverse');
    }
    if (typeof args.doorsOpen === 'boolean') {
      nextTrainState.doorsOpen = args.doorsOpen;
      notes.push(args.doorsOpen ? 'doors open' : 'doors closed');
    }
    if (typeof args.pantographRaised === 'boolean') {
      nextTrainState.pantographRaised = args.pantographRaised;
      notes.push(args.pantographRaised ? 'pantograph raised' : 'pantograph lowered');
    }
    if (typeof args.headlightsOn === 'boolean') {
      nextTrainState.headlightsOn = args.headlightsOn;
      notes.push(args.headlightsOn ? 'headlights on' : 'headlights off');
    }

    patch.trainState = nextTrainState;

    const preset = typeof args.viewPreset === 'string' ? args.viewPreset.toLowerCase() : '';
    if (preset === 'cutaway') {
      patch.explodeAmount = 0;
      patch.partOverrides = {
        ...(train.partOverrides ?? {}),
        roof_fairing: { ...(train.partOverrides?.roof_fairing ?? {}), visible: false },
        coach_roof: { ...(train.partOverrides?.coach_roof ?? {}), visible: false },
        side_hull_front: { ...(train.partOverrides?.side_hull_front ?? {}), visible: false },
      };
      notes.push('interior cutaway');
    } else if (preset === 'exploded') {
      const cleaned = { ...(train.partOverrides ?? {}) };
      delete cleaned.roof_fairing;
      delete cleaned.coach_roof;
      delete cleaned.side_hull_front;
      patch.explodeAmount = 0.78;
      patch.partOverrides = Object.keys(cleaned).length > 0 ? cleaned : undefined;
      notes.push('exploded 17 layers');
    } else if (preset === 'assembled') {
      const cleaned = { ...(train.partOverrides ?? {}) };
      delete cleaned.roof_fairing;
      delete cleaned.coach_roof;
      delete cleaned.side_hull_front;
      patch.explodeAmount = 0;
      patch.partOverrides = Object.keys(cleaned).length > 0 ? cleaned : undefined;
      notes.push('assembled');
    }

    freshStore.updateObject(train.id, patch, true);
    const label = notes.length > 0 ? notes.slice(0, 2).join(', ') : 'Train Updated';
    return reply(true, `Updated Mag-Rail E8 train: ${notes.join(', ') || 'ready'}.`, label);
  }

  if (name === 'set_dissection_mode') {
    if (wStore.mode !== '3D') {
      wStore.setMode('3D');
    }
    const freshStore = useWorkspaceStore.getState();
    const space3D = freshStore.objects.filter(
      (o) => o.space === '3D' && o.parentId === null && o.kind !== 'group'
    );
    const selectedTarget =
      freshStore.selectedIds.length > 0
        ? space3D.find((o) => o.id === freshStore.selectedIds[0]) ?? null
        : null;
    const target =
      selectedTarget ??
      space3D.find((o) => o.kind === 'bulletTrain') ??
      space3D[space3D.length - 1] ??
      null;

    if (!target) {
      return reply(false, 'No 3D object available for holographic dissection.', 'No 3D Target');
    }

    if (!freshStore.selectedIds.includes(target.id)) {
      freshStore.selectIds([target.id]);
    }

    const validModes: DissectionMode[] = [
      'none',
      'bisect',
      'section',
      'layerPeel',
      'blueprint',
      'xray',
    ];
    const rawMode = String(args.mode ?? 'none') as DissectionMode;
    const mode: DissectionMode = validModes.includes(rawMode) ? rawMode : 'none';

    const patch: Partial<DissectionState> = { mode };
    if (args.axis === 'x' || args.axis === 'y' || args.axis === 'z') {
      patch.axis = args.axis as DissectionAxis;
    }
    if (typeof args.sliceOffset === 'number' && Number.isFinite(args.sliceOffset)) {
      patch.sliceOffset = Number(clamp(args.sliceOffset, -0.95, 0.95).toFixed(2));
    }
    if (typeof args.bisectGap === 'number' && Number.isFinite(args.bisectGap)) {
      patch.bisectGap = Number(clamp(args.bisectGap, 0.05, 1).toFixed(2));
    }
    if (typeof args.peelDepth === 'number' && Number.isFinite(args.peelDepth)) {
      patch.peelDepth = Number(clamp(args.peelDepth, 0, 1).toFixed(2));
    }
    if (typeof args.autoScan === 'boolean') {
      patch.autoScan = args.autoScan;
    }
    if (typeof args.showCallouts === 'boolean') {
      patch.showCallouts = args.showCallouts;
    }
    if (typeof args.xrayShellOpacity === 'number' && Number.isFinite(args.xrayShellOpacity)) {
      patch.xrayShellOpacity = Number(clamp(args.xrayShellOpacity, 0.08, 0.45).toFixed(2));
    }

    freshStore.setObjectDissection(target.id, patch, true);

    if (
      mode === 'blueprint' &&
      typeof args.explodeAmount === 'number' &&
      Number.isFinite(args.explodeAmount)
    ) {
      freshStore.updateObject(target.id, {
        explodeAmount: Number(clamp(args.explodeAmount, 0, 1).toFixed(2)),
      });
    }

    const meta = DISSECTION_MODE_META[mode];
    freshStore.triggerEffect({
      type: mode === 'none' ? 'merge' : 'split',
      x: 0.5,
      y: 0.5,
      color: mode === 'section' ? '#F59E0B' : '#00E5FF',
      label: meta.label.toUpperCase(),
    });

    return reply(
      true,
      `Applied ${meta.label} (${mode}) to ${target.name}.`,
      meta.label
    );
  }

  if (name === 'workspace_action') {
    const action = String(args.action ?? '').toLowerCase();
    switch (action) {
      case 'split': {
        if (wStore.selectedIds.length === 0) {
          const spaceObjs = wStore.objects.filter(
            (o) => o.space === wStore.mode && o.parentId === null
          );
          if (spaceObjs.length > 0) {
            wStore.selectIds([spaceObjs[spaceObjs.length - 1].id]);
          }
        }
        const ok = useWorkspaceStore.getState().splitSelected({ x: 0.5, y: 0.5 });
        return reply(
          ok,
          ok ? 'Split target into independent modules.' : 'No selected object to split.',
          ok ? 'Split Complete' : 'Nothing to Split'
        );
      }
      case 'merge':
      case 'group': {
        const spaceObjs = wStore.objects.filter(
          (o) => o.space === wStore.mode && o.parentId === null
        );
        const currentSelected = spaceObjs.filter((o) =>
          wStore.selectedIds.includes(o.id)
        );
        const selectedCanReassemble =
          action === 'merge' &&
          currentSelected.length >= 1 &&
          ((currentSelected.length === 1 &&
            ((currentSelected[0].explodeAmount ?? 0) > 0.01 ||
              Boolean(
                currentSelected[0].dissection && currentSelected[0].dissection.mode !== 'none'
              ))) ||
            Boolean(currentSelected[0].splitSource?.splitBatchId));

        if (!selectedCanReassemble && wStore.selectedIds.length < 2) {
          if (action === 'merge') {
            // Prefer reassembling the most recently split batch in full
            const lastSplitPart = [...spaceObjs]
              .reverse()
              .find((o) => Boolean(o.splitSource?.splitBatchId));
            if (lastSplitPart?.splitSource?.splitBatchId) {
              const batchId = lastSplitPart.splitSource.splitBatchId;
              const batchIds = spaceObjs
                .filter((o) => o.splitSource?.splitBatchId === batchId)
                .map((o) => o.id);
              wStore.selectIds(batchIds);
            } else {
              // Else check if there is a dissected or exploded 3D model to reassemble
              const dissectedOrExploded = [...spaceObjs]
                .reverse()
                .find(
                  (o) =>
                    (o.explodeAmount ?? 0) > 0.01 ||
                    Boolean(o.dissection && o.dissection.mode !== 'none')
                );
              if (dissectedOrExploded) {
                wStore.selectIds([dissectedOrExploded.id]);
              } else {
                const topIds = spaceObjs.slice(-3).map((o) => o.id);
                if (topIds.length >= 2) {
                  wStore.selectIds(topIds);
                }
              }
            }
          } else {
            const topIds = spaceObjs.slice(-3).map((o) => o.id);
            if (topIds.length >= 2) {
              wStore.selectIds(topIds);
            }
          }
        }

        const ok =
          action === 'group'
            ? useWorkspaceStore.getState().groupSelected()
            : useWorkspaceStore.getState().mergeSelected({ x: 0.5, y: 0.5 });
        const afterMsg = useWorkspaceStore.getState().lastActionMessage;
        const wasReassembled = afterMsg.toLowerCase().includes('reassembled');
        return reply(
          ok,
          ok
            ? wasReassembled
              ? 'Reassembled parts back into the original shape.'
              : 'Merged objects into a single holographic group.'
            : 'Need at least 2 objects (or a split object) to merge.',
          ok ? (wasReassembled ? 'Reassembled' : 'Merged Group') : 'Need 2+ Objects'
        );
      }
      case 'ungroup': {
        const ok = wStore.ungroupSelected();
        return reply(
          ok,
          ok ? 'Ungrouped assembly into individual objects.' : 'Select a group to ungroup.',
          ok ? 'Ungrouped' : 'No Group Selected'
        );
      }
      case 'duplicate': {
        if (wStore.selectedIds.length === 0) {
          const spaceObjs = wStore.objects.filter(
            (o) => o.space === wStore.mode && o.parentId === null
          );
          if (spaceObjs.length > 0) {
            wStore.selectIds([spaceObjs[spaceObjs.length - 1].id]);
          }
        }
        useWorkspaceStore.getState().duplicateSelected();
        return reply(true, 'Duplicated selected object.', 'Duplicated');
      }
      case 'delete': {
        if (wStore.selectedIds.length === 0) {
          return reply(false, 'No object selected to delete.', 'Select First');
        }
        wStore.deleteSelected();
        return reply(true, 'Deleted selected object(s).', 'Deleted');
      }
      case 'undo':
        wStore.undo();
        return reply(true, 'Undid last action.', 'Undo');
      case 'redo':
        wStore.redo();
        return reply(true, 'Redid action.', 'Redo');
      case 'reset_viewport':
        wStore.resetViewport();
        return reply(true, 'Recentered holographic viewport.', 'Recentered');
      case 'clear_space':
        wStore.clearWorkspaceSpace();
        return reply(true, `Cleared all objects in ${wStore.mode} space.`, 'Cleared');
      case 'save_project': {
        const pName = typeof args.projectName === 'string' ? args.projectName : undefined;
        wStore.saveCurrentProject(pName);
        return reply(true, 'Saved workspace to LocalStorage.', 'Saved Project');
      }
      case 'export_png':
        window.dispatchEvent(new CustomEvent('jarvis:export-png'));
        return reply(true, 'Exported holographic snapshot PNG.', 'Exported PNG');
      case 'select_all': {
        const ids = wStore.objects
          .filter((o) => o.space === wStore.mode && o.parentId === null)
          .map((o) => o.id);
        wStore.selectIds(ids);
        return reply(true, `Selected all ${ids.length} objects in ${wStore.mode}.`, `Selected ${ids.length}`);
      }
      case 'enter_fullscreen': {
        useTrackingStore.getState().setFullscreen(true);
        return reply(true, 'Entered fullscreen mode.', 'Fullscreen On');
      }
      case 'exit_fullscreen': {
        useTrackingStore.getState().setFullscreen(false);
        return reply(true, 'Exited fullscreen mode.', 'Fullscreen Off');
      }
      case 'toggle_fullscreen': {
        useTrackingStore.getState().toggleFullscreen();
        const isFs = useTrackingStore.getState().isFullscreen;
        return reply(
          true,
          isFs ? 'Entered fullscreen mode.' : 'Exited fullscreen mode.',
          isFs ? 'Fullscreen On' : 'Fullscreen Off'
        );
      }
      default:
        return reply(false, `Unknown action: ${action}`, 'Unknown Action');
    }
  }

  if (name === 'set_drawing_mode') {
    const active = Boolean(args.active);
    const patch: Record<string, unknown> = { active };
    if (args.tool === 'brush' || args.tool === 'eraser') patch.tool = args.tool;
    if (isValidHex(args.color)) patch.color = args.color.trim();
    if (typeof args.strokeWidth === 'number') {
      patch.strokeWidth = clamp(Math.round(args.strokeWidth), 1, 18);
    }
    if (active && wStore.mode !== '2D') {
      wStore.setMode('2D');
    }
    wStore.setDrawing(patch);
    return reply(
      true,
      active ? 'Drawing mode enabled on 2D canvas.' : 'Drawing mode disabled.',
      active ? 'Draw Mode On' : 'Draw Mode Off'
    );
  }

  if (name === 'get_workspace_status') {
    const spaceObjs = wStore.objects.filter(
      (o) => o.space === wStore.mode && o.parentId === null
    );
    const selectedNames = wStore.objects
      .filter((o) => wStore.selectedIds.includes(o.id))
      .map((o) => o.name);
    return reply(
      true,
      `Workspace is in ${wStore.mode} mode with ${spaceObjs.length} objects. Selected: ${
        selectedNames.length > 0 ? selectedNames.join(', ') : 'none'
      }.`,
      'Status Read',
      {
        mode: wStore.mode,
        objectCount: spaceObjs.length,
        objects: spaceObjs.map((o) => ({ name: o.name, kind: o.kind, color: o.color })),
        selected: selectedNames,
      }
    );
  }

  return reply(false, `Unsupported command "${name}".`, 'Unsupported');
}
