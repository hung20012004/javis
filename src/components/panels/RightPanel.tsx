import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Copy,
  DoorOpen,
  Eye,
  EyeOff,
  GitMerge,
  Group,
  Layers,
  Lightbulb,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  Scissors,
  TrainFront,
  Trash2,
  Ungroup,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { HOLO_COLORS } from '../../engine/objectManipulation/SceneOperations';
import {
  DEFAULT_TRAIN_STATE,
  TRAIN_SPEED_KMH,
} from '../../engine/three/bulletTrainBuilder';
import {
  DEFAULT_DISSECTION_STATE,
  DISSECTION_MODE_META,
} from '../../engine/three/dissectionEngine';
import {
  getObjectParts,
  subscribePartRegistry,
} from '../../engine/three/partRegistry';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { DissectionAxis, DissectionMode } from '../../types/scene';

/**
 * Contextual Floating Inspector — stays hidden when nothing is selected.
 * In 3D mode, exposes real Exploded View slider, sub-part picker, per-part PBR painting
 * (color, metalness, roughness, opacity, visibility), and true sub-mesh detachment.
 */
export const RightPanel: React.FC = () => {
  const [showPrecision, setShowPrecision] = useState(false);
  const [showParts, setShowParts] = useState(true);
  const [, setRegistryVersion] = useState(0);

  useEffect(() => {
    return subscribePartRegistry(() => setRegistryVersion((v) => v + 1));
  }, []);

  const mode = useWorkspaceStore((s) => s.mode);
  const objects = useWorkspaceStore((s) => s.objects);
  const layers = useWorkspaceStore((s) => s.layers);
  const selectedIds = useWorkspaceStore((s) => s.selectedIds);
  const selectedPartKey = useWorkspaceStore((s) => s.selectedPartKey);
  const setSelectedPartKey = useWorkspaceStore((s) => s.setSelectedPartKey);
  const updateObject = useWorkspaceStore((s) => s.updateObject);
  const setObjectDissection = useWorkspaceStore((s) => s.setObjectDissection);
  const updatePartOverride = useWorkspaceStore((s) => s.updatePartOverride);
  const resetPartOverrides = useWorkspaceStore((s) => s.resetPartOverrides);
  const deleteSelected = useWorkspaceStore((s) => s.deleteSelected);
  const duplicateSelected = useWorkspaceStore((s) => s.duplicateSelected);
  const groupSelected = useWorkspaceStore((s) => s.groupSelected);
  const ungroupSelected = useWorkspaceStore((s) => s.ungroupSelected);
  const splitSelected = useWorkspaceStore((s) => s.splitSelected);
  const mergeSelected = useWorkspaceStore((s) => s.mergeSelected);
  const clearSelection = useWorkspaceStore((s) => s.clearSelection);

  const selectedObjects = objects.filter((o) => selectedIds.includes(o.id));
  if (selectedObjects.length === 0) return null;

  const primary = selectedObjects.length === 1 ? selectedObjects[0] : null;
  const isGroup = primary?.kind === 'group';

  const parts =
    primary && mode === '3D' && !isGroup ? getObjectParts(primary.id) : [];
  const activePart = selectedPartKey
    ? parts.find((p) => p.key === selectedPartKey) ?? null
    : null;
  const activePartOverride =
    primary && activePart ? primary.partOverrides?.[activePart.key] : undefined;

  const activeColor = activePart
    ? activePartOverride?.color ?? activePart.defaultColor
    : primary?.color ?? '#00E5FF';
  const activeOpacity = activePart
    ? activePartOverride?.opacity ?? primary?.opacity ?? 0.9
    : primary?.opacity ?? 0.9;

  const handleApplyColor = (hex: string, pushHistory = false) => {
    if (!primary) return;
    if (activePart) {
      updatePartOverride(primary.id, activePart.key, { color: hex }, pushHistory);
    } else {
      updateObject(
        primary.id,
        {
          color: hex,
          ...(primary.kind === 'imported3d' ||
          primary.kind === 'ironManSuit' ||
          primary.kind === 'bulletTrain'
            ? { tintColorApplied: true }
            : {}),
        },
        pushHistory
      );
    }
  };

  const handleApplyOpacity = (val: number) => {
    if (!primary) return;
    if (activePart) {
      updatePartOverride(primary.id, activePart.key, { opacity: val });
    } else {
      updateObject(primary.id, { opacity: val });
    }
  };

  const updateAxis = (
    field: 'position' | 'rotation' | 'scale',
    axis: 'x' | 'y' | 'z',
    val: number
  ) => {
    if (!primary || Number.isNaN(val)) return;
    updateObject(primary.id, {
      [field]: {
        ...primary[field],
        [axis]: val,
      },
    });
  };

  const hasAnyOverride = Boolean(
    primary &&
      ((primary.partOverrides && Object.keys(primary.partOverrides).length > 0) ||
        primary.tintColorApplied)
  );

  return (
    <aside className="fixed right-4 top-20 z-30 w-[252px] max-h-[calc(100vh-205px)] holo-panel holo-brackets rounded-md flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="px-3 py-2 border-b border-[#00E5FF]/15 flex items-center justify-between gap-2">
        <span className="font-[var(--font-display)] text-xs font-semibold text-[#00E5FF] truncate">
          {primary ? primary.name : `${selectedObjects.length} Objects`}
        </span>
        <button
          type="button"
          onClick={clearSelection}
          title="Deselect"
          className="p-0.5 rounded text-slate-400 hover:text-[#E6FAFF] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Multi-Selection Actions */}
        {selectedObjects.length > 1 && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => mergeSelected()}
              className="flex items-center justify-center gap-1.5 py-2 rounded text-xs font-medium bg-[#00E5FF]/18 text-[#E6FAFF] border border-[#00E5FF]/50 hover:bg-[#00E5FF]/28 cursor-pointer"
            >
              <GitMerge className="w-3.5 h-3.5" />
              Merge
            </button>
            <button
              type="button"
              onClick={() => groupSelected()}
              className="flex items-center justify-center gap-1.5 py-2 rounded text-xs font-medium bg-[#1677FF]/18 text-[#E6FAFF] border border-[#1677FF]/50 hover:bg-[#1677FF]/28 cursor-pointer"
            >
              <Group className="w-3.5 h-3.5" />
              Group
            </button>
            <button
              type="button"
              onClick={duplicateSelected}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded text-xs text-slate-300 border border-[#00E5FF]/20 hover:border-[#00E5FF]/45 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Clone
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded text-xs text-[#FF9FB0] border border-[#FF4D6D]/35 hover:bg-[#FF4D6D]/18 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        )}

        {/* Single Object Contextual Controls */}
        {primary && (
          <>
            {primary.splitSource && (
              <button
                type="button"
                onClick={() => mergeSelected()}
                title="Gộp toàn bộ các phần đã tách trở lại thành hình khối ban đầu"
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded text-xs font-medium bg-[#00E5FF]/18 text-[#E6FAFF] border border-[#00E5FF]/50 hover:bg-[#00E5FF]/28 cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5 text-[#00E5FF]" />
                Gộp lại hình gốc
              </button>
            )}

            {/* Quick Action Icon Strip */}
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => splitSelected()}
                title="Tách rời linh kiện thành các khối độc lập"
                className="flex flex-col items-center gap-1 py-1.5 rounded bg-[#00E5FF]/10 text-[#00E5FF] border border-[#00E5FF]/30 hover:bg-[#00E5FF]/20 text-[10px] cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
                Split
              </button>
              {isGroup ? (
                <button
                  type="button"
                  onClick={() => ungroupSelected()}
                  title="Ungroup"
                  className="flex flex-col items-center gap-1 py-1.5 rounded bg-[#1677FF]/14 text-[#E6FAFF] border border-[#1677FF]/40 hover:bg-[#1677FF]/25 text-[10px] cursor-pointer"
                >
                  <Ungroup className="w-3.5 h-3.5" />
                  Ungrp
                </button>
              ) : (
                <button
                  type="button"
                  onClick={duplicateSelected}
                  title="Duplicate"
                  className="flex flex-col items-center gap-1 py-1.5 rounded text-slate-300 border border-[#00E5FF]/15 hover:border-[#00E5FF]/45 text-[10px] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Clone
                </button>
              )}
              <button
                type="button"
                onClick={() => updateObject(primary.id, { locked: !primary.locked })}
                title="Lock / Unlock"
                className="flex flex-col items-center gap-1 py-1.5 rounded text-slate-300 border border-[#00E5FF]/15 hover:border-[#00E5FF]/45 text-[10px] cursor-pointer"
              >
                {primary.locked ? (
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
                {primary.locked ? 'Locked' : 'Lock'}
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                title="Delete"
                className="flex flex-col items-center gap-1 py-1.5 rounded text-[#FF9FB0] border border-[#FF4D6D]/30 hover:bg-[#FF4D6D]/18 text-[10px] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>

            {/* Editable Text Content if Text object */}
            {(primary.kind === 'text' || primary.kind === 'text3d') && (
              <input
                type="text"
                value={primary.textContent ?? ''}
                onChange={(e) => updateObject(primary.id, { textContent: e.target.value })}
                placeholder="Hologram text..."
                className="w-full px-2.5 py-1.5 rounded bg-[#020912] border border-[#00E5FF]/25 text-xs text-[#E6FAFF] focus:outline-none focus:border-[#00E5FF]"
              />
            )}

            {/* Live Electric Bullet Train Motion & Mechanical Controls */}
            {mode === '3D' && primary.kind === 'bulletTrain' && (() => {
              const tState = { ...DEFAULT_TRAIN_STATE, ...(primary.trainState ?? {}) };
              const updateTrain = (patch: Partial<typeof tState>) =>
                updateObject(primary.id, { trainState: { ...tState, ...patch } });
              const currentKmh = tState.running ? TRAIN_SPEED_KMH[tState.speedLevel] : 0;

              const applyCutawayPreset = (preset: 'assembled' | 'cutaway' | 'exploded') => {
                if (preset === 'assembled') {
                  setObjectDissection(primary.id, { mode: 'none' }, true);
                } else if (preset === 'cutaway') {
                  setObjectDissection(
                    primary.id,
                    { mode: 'layerPeel', peelDepth: 0.42 },
                    true
                  );
                } else {
                  setObjectDissection(
                    primary.id,
                    { mode: 'blueprint', showCallouts: true },
                    true
                  );
                }
              };

              return (
                <div className="pt-2 border-t border-[#00E5FF]/15 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#E6FAFF]">
                      <TrainFront className="w-3.5 h-3.5 text-[#00E5FF]" />
                      Mô phỏng Tàu điện
                    </span>
                    <span className="font-[var(--font-mono)] text-[11px] tabular-nums text-[#00E5FF]">
                      {currentKmh} KM/H
                    </span>
                  </div>

                  {/* Run/Stop + 3 Speed Tiers */}
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      onClick={() => updateTrain({ running: !tState.running })}
                      className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium border cursor-pointer ${
                        tState.running
                          ? 'bg-[#10B981]/20 text-[#A7F3D0] border-[#10B981]/50 hover:bg-[#10B981]/30'
                          : 'bg-[#F59E0B]/18 text-[#FDE68A] border-[#F59E0B]/50 hover:bg-[#F59E0B]/28'
                      }`}
                    >
                      {tState.running ? (
                        <Pause className="w-3 h-3" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      {tState.running ? 'Dừng' : 'Chạy'}
                    </button>
                    {([1, 2, 3] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => updateTrain({ running: true, speedLevel: lvl })}
                        className={`py-1.5 rounded font-[var(--font-mono)] text-[10px] tabular-nums border cursor-pointer ${
                          tState.running && tState.speedLevel === lvl
                            ? 'bg-[#00E5FF]/22 text-[#E6FAFF] border-[#00E5FF]/60'
                            : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200 hover:border-[#00E5FF]/35'
                        }`}
                      >
                        {TRAIN_SPEED_KMH[lvl]}
                      </button>
                    ))}
                  </div>

                  {/* Mechanical Subsystems */}
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateTrain({ direction: tState.direction === 1 ? -1 : 1 })
                      }
                      className="flex items-center justify-center gap-1 py-1.5 rounded text-[10px] text-slate-200 bg-[#020912]/70 border border-[#00E5FF]/20 hover:border-[#00E5FF]/50 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3 text-[#00E5FF]" />
                      {tState.direction === 1 ? 'Chiều: Tiến →' : 'Chiều: ← Lùi'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTrain({ doorsOpen: !tState.doorsOpen })}
                      className={`flex items-center justify-center gap-1 py-1.5 rounded text-[10px] border cursor-pointer ${
                        tState.doorsOpen
                          ? 'bg-[#00E5FF]/20 text-[#E6FAFF] border-[#00E5FF]/55'
                          : 'text-slate-300 bg-[#020912]/70 border-[#00E5FF]/20 hover:border-[#00E5FF]/45'
                      }`}
                    >
                      <DoorOpen className="w-3 h-3" />
                      {tState.doorsOpen ? 'Đóng cửa' : 'Mở cửa'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateTrain({ pantographRaised: !tState.pantographRaised })
                      }
                      className={`flex items-center justify-center gap-1 py-1.5 rounded text-[10px] border cursor-pointer ${
                        tState.pantographRaised
                          ? 'bg-[#F59E0B]/16 text-[#FDE68A] border-[#F59E0B]/45'
                          : 'text-slate-400 bg-[#020912]/70 border-[#00E5FF]/20 hover:text-slate-200'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      {tState.pantographRaised ? 'Cần điện: Lên' : 'Cần điện: Hạ'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTrain({ headlightsOn: !tState.headlightsOn })}
                      className={`flex items-center justify-center gap-1 py-1.5 rounded text-[10px] border cursor-pointer ${
                        tState.headlightsOn
                          ? 'bg-[#00E5FF]/15 text-[#E6FAFF] border-[#00E5FF]/40'
                          : 'text-slate-400 bg-[#020912]/70 border-[#00E5FF]/20 hover:text-slate-200'
                      }`}
                    >
                      <Lightbulb className="w-3 h-3" />
                      {tState.headlightsOn ? 'Đèn: Bật' : 'Đèn: Tắt'}
                    </button>
                  </div>

                  {/* Quick Layer Cutaway Presets */}
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => applyCutawayPreset('assembled')}
                      className="py-1 rounded text-[10px] text-slate-300 bg-[#020912]/70 border border-[#00E5FF]/18 hover:border-[#00E5FF]/45 cursor-pointer"
                    >
                      Lắp đủ
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCutawayPreset('cutaway')}
                      className="py-1 rounded text-[10px] text-[#38BDF8] bg-[#00E5FF]/10 border border-[#00E5FF]/30 hover:bg-[#00E5FF]/20 cursor-pointer"
                    >
                      Soi nội thất
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCutawayPreset('exploded')}
                      className="py-1 rounded text-[10px] text-[#E6FAFF] bg-[#1677FF]/18 border border-[#1677FF]/45 hover:bg-[#1677FF]/28 cursor-pointer"
                    >
                      Bóc 17 lớp
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* J.A.R.V.I.S. Multi-Mode 3D Hologram Dissection & Diagnostics */}
            {mode === '3D' && !isGroup && (() => {
              const dState = { ...DEFAULT_DISSECTION_STATE, ...(primary.dissection ?? {}) };
              const modes: DissectionMode[] = [
                'none',
                'bisect',
                'section',
                'layerPeel',
                'blueprint',
                'xray',
              ];
              const axes: { id: DissectionAxis; label: string }[] = [
                { id: 'x', label: 'Trục X' },
                { id: 'y', label: 'Trục Y' },
                { id: 'z', label: 'Trục Z' },
              ];
              const peelTierLabel =
                dState.peelDepth < 0.28
                  ? 'Lớp 1 · Vỏ ngoài'
                  : dState.peelDepth < 0.62
                  ? 'Lớp 2 · Khung & Cửa'
                  : dState.peelDepth < 0.88
                  ? 'Lớp 3 · Nội thất'
                  : 'Lớp 4 · Lõi động cơ';

              return (
                <div className="pt-2 border-t border-[#00E5FF]/15 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#E6FAFF]">
                      <ScanLine className="w-3.5 h-3.5 text-[#00E5FF]" />
                      Giải phẫu J.A.R.V.I.S.
                    </span>
                    {dState.mode !== 'none' && (
                      <button
                        type="button"
                        onClick={() => setObjectDissection(primary.id, { mode: 'none' }, true)}
                        className="text-[10px] text-slate-400 hover:text-[#00E5FF] cursor-pointer"
                      >
                        Lắp lại
                      </button>
                    )}
                  </div>

                  {/* 6-Mode Stark Dissection Selector */}
                  <div className="grid grid-cols-3 gap-1">
                    {modes.map((m) => {
                      const active = dState.mode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setObjectDissection(primary.id, { mode: m }, true)}
                          title={DISSECTION_MODE_META[m].description}
                          className={`py-1.5 px-1 rounded text-[10px] font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                            active
                              ? 'bg-[#00E5FF]/22 text-[#E6FAFF] border-[#00E5FF]/65'
                              : 'text-slate-400 bg-[#020912]/70 border-[#00E5FF]/15 hover:text-slate-200 hover:border-[#00E5FF]/40'
                          }`}
                        >
                          {DISSECTION_MODE_META[m].shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  {dState.mode !== 'none' && (
                    <p className="text-[10px] text-slate-400 leading-snug">
                      {DISSECTION_MODE_META[dState.mode].description}
                    </p>
                  )}

                  {/* Mode 1: Dual-Half Laser Bisect Controls */}
                  {dState.mode === 'bisect' && (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-3 gap-1">
                        {axes.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setObjectDissection(primary.id, { axis: a.id }, false)}
                            className={`py-1 rounded text-[10px] border cursor-pointer ${
                              dState.axis === a.id
                                ? 'bg-[#00E5FF]/20 text-[#E6FAFF] border-[#00E5FF]/55'
                                : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200'
                            }`}
                          >
                            {a.label}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Khoảng tách đôi</span>
                          <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                            {Math.round(dState.bisectGap * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.02}
                          value={dState.bisectGap}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { bisectGap: Number(e.target.value) },
                              false
                            )
                          }
                          className="w-full accent-[#00E5FF] cursor-pointer"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Vị trí mặt cắt</span>
                          <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                            {Math.round(dState.sliceOffset * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-0.85}
                          max={0.85}
                          step={0.02}
                          value={dState.sliceOffset}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { sliceOffset: Number(e.target.value) },
                              false
                            )
                          }
                          className="w-full accent-[#00E5FF] cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Live Cross-Section Scanner Controls */}
                  {dState.mode === 'section' && (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-3 gap-1">
                        {axes.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setObjectDissection(primary.id, { axis: a.id }, false)}
                            className={`py-1 rounded text-[10px] border cursor-pointer ${
                              dState.axis === a.id
                                ? 'bg-[#F59E0B]/20 text-[#FEF3C7] border-[#F59E0B]/60'
                                : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200'
                            }`}
                          >
                            {a.label}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Vị trí lát cắt</span>
                          <span className="font-[var(--font-mono)] text-[#F59E0B] tabular-nums">
                            {dState.autoScan ? 'AUTO' : `${Math.round(dState.sliceOffset * 100)}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-0.95}
                          max={0.95}
                          step={0.02}
                          disabled={dState.autoScan}
                          value={dState.sliceOffset}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { sliceOffset: Number(e.target.value), autoScan: false },
                              false
                            )
                          }
                          className="w-full accent-[#F59E0B] cursor-pointer disabled:opacity-40"
                        />
                      </div>
                      <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                        <span>Tự động quét laser (Auto-Scan)</span>
                        <input
                          type="checkbox"
                          checked={dState.autoScan}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { autoScan: e.target.checked },
                              false
                            )
                          }
                          className="accent-[#F59E0B] w-3.5 h-3.5 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  {/* Mode 3: Concentric Layer Peel Controls */}
                  {dState.mode === 'layerPeel' && (
                    <div className="space-y-2 pt-0.5">
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>{peelTierLabel}</span>
                          <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                            {Math.round(dState.peelDepth * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={dState.peelDepth}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { peelDepth: Number(e.target.value) },
                              false
                            )
                          }
                          className="w-full accent-[#00E5FF] cursor-pointer"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => setObjectDissection(primary.id, { peelDepth: 0.36 }, false)}
                          className="py-1 rounded text-[10px] text-slate-300 border border-[#00E5FF]/20 hover:border-[#00E5FF]/50 cursor-pointer"
                        >
                          Bóc vỏ
                        </button>
                        <button
                          type="button"
                          onClick={() => setObjectDissection(primary.id, { peelDepth: 0.68 }, false)}
                          className="py-1 rounded text-[10px] text-[#38BDF8] border border-[#00E5FF]/30 hover:bg-[#00E5FF]/15 cursor-pointer"
                        >
                          Soi khung
                        </button>
                        <button
                          type="button"
                          onClick={() => setObjectDissection(primary.id, { peelDepth: 0.96 }, false)}
                          className="py-1 rounded text-[10px] text-[#E6FAFF] border border-[#00E5FF]/45 hover:bg-[#00E5FF]/20 cursor-pointer"
                        >
                          Giữ lõi
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mode 4: Technical Blueprint Explode + 3D Callouts */}
                  {dState.mode === 'blueprint' && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Độ phân rã bản vẽ</span>
                          <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                            {Math.round((primary.explodeAmount ?? 0) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={primary.explodeAmount ?? 0}
                          onChange={(e) =>
                            updateObject(primary.id, { explodeAmount: Number(e.target.value) })
                          }
                          className="w-full accent-[#00E5FF] cursor-pointer"
                        />
                      </div>
                      <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                        <span>Tia dẫn hướng &amp; Nhãn 3D</span>
                        <input
                          type="checkbox"
                          checked={dState.showCallouts}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { showCallouts: e.target.checked },
                              false
                            )
                          }
                          className="accent-[#00E5FF] w-3.5 h-3.5 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  {/* Mode 5: X-Ray Hologram Diagnostic Controls */}
                  {dState.mode === 'xray' && (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-3 gap-1">
                        {axes.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setObjectDissection(primary.id, { axis: a.id }, false)}
                            className={`py-1 rounded text-[10px] border cursor-pointer ${
                              dState.axis === a.id
                                ? 'bg-[#00E5FF]/20 text-[#E6FAFF] border-[#00E5FF]/55'
                                : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200'
                            }`}
                          >
                            Quét {a.id.toUpperCase()}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Độ mờ vỏ X-Quang</span>
                          <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                            {Math.round(dState.xrayShellOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.08}
                          max={0.45}
                          step={0.02}
                          value={dState.xrayShellOpacity}
                          onChange={(e) =>
                            setObjectDissection(
                              primary.id,
                              { xrayShellOpacity: Number(e.target.value) },
                              false
                            )
                          }
                          className="w-full accent-[#00E5FF] cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 3D Exploded View Slider (visible when not already in blueprint mode) */}
            {mode === '3D' &&
              !isGroup &&
              parts.length > 1 &&
              primary.dissection?.mode !== 'blueprint' && (
              <div className="space-y-1.5 pt-1 border-t border-[#00E5FF]/15">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Bóc tách (Explode)</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                      {Math.round((primary.explodeAmount ?? 0) * 100)}%
                    </span>
                    {(primary.explodeAmount ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => updateObject(primary.id, { explodeAmount: 0 })}
                        title="Lắp lại nguyên khối"
                        className="text-[10px] text-slate-400 hover:text-[#00E5FF] cursor-pointer"
                      >
                        Lắp lại
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={primary.explodeAmount ?? 0}
                  onChange={(e) =>
                    updateObject(primary.id, { explodeAmount: Number(e.target.value) })
                  }
                  className="w-full accent-[#00E5FF] cursor-pointer"
                />
              </div>
            )}

            {/* 3D Real Sub-Parts List (Click in list OR directly on 3D canvas to paint individually) */}
            {mode === '3D' && !isGroup && parts.length > 1 && (
              <div className="pt-1.5 border-t border-[#00E5FF]/15 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowParts((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] font-medium text-slate-300 hover:text-[#00E5FF] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-3 h-3 text-[#00E5FF]" />
                    Linh kiện ({parts.length})
                  </span>
                  {showParts ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>

                {showParts && (
                  <div className="space-y-0.5 max-h-32 overflow-y-auto pr-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPartKey(null)}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded text-[11px] cursor-pointer ${
                        !selectedPartKey
                          ? 'bg-[#00E5FF]/18 text-[#E6FAFF] border border-[#00E5FF]/40'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-[#00E5FF]/8 border border-transparent'
                      }`}
                    >
                      <span>Toàn khối (All)</span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: primary.color }}
                      />
                    </button>

                    {parts.map((part) => {
                      const pOver = primary.partOverrides?.[part.key];
                      const isPartSel = selectedPartKey === part.key;
                      const isHidden = pOver?.visible === false;
                      const dotColor = pOver?.color ?? part.defaultColor;

                      return (
                        <div
                          key={part.key}
                          onClick={() => setSelectedPartKey(isPartSel ? null : part.key)}
                          className={`w-full flex items-center justify-between gap-1 px-2 py-1 rounded text-[11px] cursor-pointer ${
                            isPartSel
                              ? 'bg-[#00E5FF]/18 text-[#E6FAFF] border border-[#00E5FF]/45'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-[#00E5FF]/8 border border-transparent'
                          }`}
                        >
                          <span className={`truncate ${isHidden ? 'line-through opacity-45' : ''}`}>
                            {part.label}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/20"
                              style={{ backgroundColor: dotColor }}
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updatePartOverride(primary.id, part.key, {
                                  visible: isHidden ? true : false,
                                });
                              }}
                              title={isHidden ? 'Hiện linh kiện' : 'Ẩn linh kiện'}
                              className="text-slate-500 hover:text-[#00E5FF] cursor-pointer"
                            >
                              {isHidden ? (
                                <EyeOff className="w-3 h-3" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Color Swatches & Material Painter (Whole Object OR Active Sub-Part) */}
            <div className="pt-1.5 border-t border-[#00E5FF]/15 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 truncate">
                  {activePart ? `Màu: ${activePart.label}` : 'Đổ màu toàn khối'}
                </span>
                {(activePartOverride || hasAnyOverride) && (
                  <button
                    type="button"
                    onClick={() =>
                      resetPartOverrides(primary.id, activePart ? activePart.key : undefined)
                    }
                    title="Khôi phục màu gốc"
                    className="flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-[#00E5FF] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Gốc
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 flex-wrap">
                  {HOLO_COLORS.slice(0, 7).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => handleApplyColor(hex, true)}
                      style={{ backgroundColor: hex }}
                      className={`w-5 h-5 rounded-sm cursor-pointer ${
                        activeColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-1 ring-white scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <input
                  type="color"
                  value={activeColor}
                  onChange={(e) => handleApplyColor(e.target.value)}
                  title="Chọn màu tùy chỉnh"
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer shrink-0"
                />
              </div>

              {/* Opacity */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Opacity</span>
                  <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                    {Math.round(activeOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={activeOpacity}
                  onChange={(e) => handleApplyOpacity(Number(e.target.value))}
                  className="w-full accent-[#00E5FF] cursor-pointer"
                />
              </div>

              {/* Per-part Metalness & Roughness when painting a specific 3D part */}
              {mode === '3D' && activePart && (
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Metal</span>
                      <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                        {Math.round((activePartOverride?.metalness ?? 0.65) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={activePartOverride?.metalness ?? 0.65}
                      onChange={(e) =>
                        updatePartOverride(primary.id, activePart.key, {
                          metalness: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#00E5FF] cursor-pointer"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Rough</span>
                      <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                        {Math.round((activePartOverride?.roughness ?? 0.25) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={activePartOverride?.roughness ?? 0.25}
                      onChange={(e) =>
                        updatePartOverride(primary.id, activePart.key, {
                          roughness: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#00E5FF] cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {mode === '3D' && (
              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Wireframe Shell</span>
                  <input
                    type="checkbox"
                    checked={primary.wireframe}
                    onChange={(e) => updateObject(primary.id, { wireframe: e.target.checked })}
                    className="accent-[#00E5FF] w-3.5 h-3.5 cursor-pointer"
                  />
                </label>
                {(primary.kind === 'imported3d' ||
                  primary.kind === 'ironManSuit' ||
                  primary.kind === 'bulletTrain') && (
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Hologram Shader</span>
                    <input
                      type="checkbox"
                      checked={Boolean(primary.hologramShader)}
                      onChange={(e) =>
                        updateObject(primary.id, { hologramShader: e.target.checked })
                      }
                      className="accent-[#00E5FF] w-3.5 h-3.5 cursor-pointer"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Collapsible Precision X/Y/Z Transform Section */}
            <div className="pt-2 border-t border-[#00E5FF]/15">
              <button
                type="button"
                onClick={() => setShowPrecision((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] font-medium text-slate-400 hover:text-[#00E5FF] cursor-pointer"
              >
                <span>Precision Coordinates & Layer</span>
                {showPrecision ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>

              {showPrecision && (
                <div className="mt-2.5 space-y-2.5">
                  {(['position', 'rotation', 'scale'] as const).map((field) => (
                    <div key={field} className="space-y-1">
                      <div className="text-[10px] font-[var(--font-mono)] text-slate-400 uppercase">
                        {field}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(['x', 'y', 'z'] as const).map((axis) => (
                          <input
                            key={axis}
                            type="number"
                            step={
                              field === 'scale'
                                ? 0.1
                                : field === 'rotation'
                                ? 5
                                : mode === '3D'
                                ? 0.1
                                : 5
                            }
                            disabled={
                              mode === '2D' &&
                              ((field === 'position' && axis === 'z') ||
                                (field === 'rotation' && axis !== 'z') ||
                                (field === 'scale' && axis === 'z'))
                            }
                            value={Number(primary[field][axis].toFixed(1))}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              updateAxis(
                                field,
                                axis,
                                field === 'scale' ? Math.max(0.1, raw) : raw
                              );
                            }}
                            className="w-full px-1.5 py-1 rounded bg-[#020912] border border-[#00E5FF]/20 text-[11px] font-[var(--font-mono)] tabular-nums text-[#E6FAFF] disabled:opacity-30 focus:outline-none focus:border-[#00E5FF]"
                          />
                        ))}
                      </div>
                    </div>
                  ))}

                  <select
                    value={primary.layerId}
                    onChange={(e) =>
                      updateObject(primary.id, { layerId: e.target.value }, true)
                    }
                    className="w-full px-2 py-1 rounded bg-[#020912] border border-[#00E5FF]/20 text-[11px] text-slate-200 focus:outline-none focus:border-[#00E5FF]"
                  >
                    {layers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
