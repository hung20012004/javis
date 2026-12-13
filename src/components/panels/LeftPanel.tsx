import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  Circle,
  Cone,
  Cpu,
  Cylinder,
  Diamond,
  Dna,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FolderOpen,
  Hexagon,
  Infinity as InfinityIcon,
  Layers,
  Lock,
  Minus,
  Orbit,
  PenTool,
  Plus,
  Pyramid,
  Radar,
  Redo2,
  RotateCcw,
  Save,
  Shapes,
  Shield,
  Sparkles,
  Square,
  TrainFront,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { HOLO_COLORS } from '../../engine/objectManipulation/SceneOperations';
import { useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Object2DType, Object3DType } from '../../types/scene';

type DrawerTab = 'draw' | 'shapes' | 'objects3d' | 'layers' | 'projects';

export const LeftPanel: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing3D, setImporting3D] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const activeDrawer = useTrackingStore((s) => s.activeDrawer);
  const toggleDrawer = useTrackingStore((s) => s.toggleDrawer);
  const setActiveDrawer = useTrackingStore((s) => s.setActiveDrawer);

  const mode = useWorkspaceStore((s) => s.mode);
  const objects = useWorkspaceStore((s) => s.objects);
  const layers = useWorkspaceStore((s) => s.layers);
  const activeLayerId = useWorkspaceStore((s) => s.activeLayerId);
  const selectedIds = useWorkspaceStore((s) => s.selectedIds);
  const drawing = useWorkspaceStore((s) => s.drawing);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const projects = useWorkspaceStore((s) => s.projects);
  const canUndo = useWorkspaceStore((s) => s.historyPast.length > 0);
  const canRedo = useWorkspaceStore((s) => s.historyFuture.length > 0);

  const add2DObject = useWorkspaceStore((s) => s.add2DObject);
  const add3DObject = useWorkspaceStore((s) => s.add3DObject);
  const import3DFile = useWorkspaceStore((s) => s.import3DFile);
  const setDrawing = useWorkspaceStore((s) => s.setDrawing);
  const toggleDrawingActive = useWorkspaceStore((s) => s.toggleDrawingActive);
  const clearWorkspaceSpace = useWorkspaceStore((s) => s.clearWorkspaceSpace);
  const addLayer = useWorkspaceStore((s) => s.addLayer);
  const toggleLayerVisible = useWorkspaceStore((s) => s.toggleLayerVisible);
  const toggleLayerLocked = useWorkspaceStore((s) => s.toggleLayerLocked);
  const setActiveLayer = useWorkspaceStore((s) => s.setActiveLayer);
  const deleteLayer = useWorkspaceStore((s) => s.deleteLayer);
  const moveLayerOrder = useWorkspaceStore((s) => s.moveLayerOrder);
  const selectIds = useWorkspaceStore((s) => s.selectIds);
  const toggleSelectId = useWorkspaceStore((s) => s.toggleSelectId);
  const setProjectName = useWorkspaceStore((s) => s.setProjectName);
  const saveCurrentProject = useWorkspaceStore((s) => s.saveCurrentProject);
  const loadProject = useWorkspaceStore((s) => s.loadProject);
  const deleteProject = useWorkspaceStore((s) => s.deleteProject);
  const createNewProject = useWorkspaceStore((s) => s.createNewProject);
  const undo = useWorkspaceStore((s) => s.undo);
  const redo = useWorkspaceStore((s) => s.redo);
  const resetViewport = useWorkspaceStore((s) => s.resetViewport);

  const railItems: { id: DrawerTab; label: string; icon: React.ReactNode; activeDot?: boolean }[] = [
    { id: 'draw', label: 'Draw', icon: <PenTool className="w-4 h-4" />, activeDot: drawing.active },
    { id: 'shapes', label: '2D Shapes', icon: <Shapes className="w-4 h-4" /> },
    { id: 'objects3d', label: '3D Holograms', icon: <Box className="w-4 h-4" /> },
    { id: 'layers', label: 'Layers', icon: <Layers className="w-4 h-4" /> },
    { id: 'projects', label: 'Projects', icon: <FolderOpen className="w-4 h-4" /> },
  ];

  const shapes2D: { kind: Object2DType; label: string; icon: React.ReactNode }[] = [
    { kind: 'rectangle', label: 'Rectangle', icon: <Square className="w-4 h-4" /> },
    { kind: 'circle', label: 'Circle', icon: <Circle className="w-4 h-4" /> },
    { kind: 'triangle', label: 'Triangle', icon: <Triangle className="w-4 h-4" /> },
    { kind: 'line', label: 'Line', icon: <Minus className="w-4 h-4" /> },
    { kind: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
  ];

  const objects3D: { kind: Object3DType; label: string; icon: React.ReactNode }[] = [
    { kind: 'arcReactor', label: 'Arc Reactor', icon: <Cpu className="w-4 h-4" /> },
    { kind: 'drone', label: 'Stark Drone', icon: <Radar className="w-4 h-4" /> },
    { kind: 'dnaHelix', label: 'DNA Helix', icon: <Dna className="w-4 h-4" /> },
    { kind: 'satellite', label: 'Satellite', icon: <Orbit className="w-4 h-4" /> },
    { kind: 'torusKnot', label: 'Quantum Knot', icon: <InfinityIcon className="w-4 h-4" /> },
    { kind: 'octahedron', label: 'Crystal', icon: <Diamond className="w-4 h-4" /> },
    { kind: 'dodecahedron', label: 'Poly Core', icon: <Sparkles className="w-4 h-4" /> },
    { kind: 'cube', label: 'Cube', icon: <Box className="w-4 h-4" /> },
    { kind: 'sphere', label: 'Sphere', icon: <Circle className="w-4 h-4" /> },
    { kind: 'cylinder', label: 'Cylinder', icon: <Cylinder className="w-4 h-4" /> },
    { kind: 'torus', label: 'Torus', icon: <Circle className="w-4 h-4 stroke-[2.5]" /> },
    { kind: 'pyramid', label: 'Pyramid', icon: <Pyramid className="w-4 h-4" /> },
    { kind: 'cone', label: 'Cone', icon: <Cone className="w-4 h-4" /> },
    { kind: 'prism', label: 'Hex Prism', icon: <Hexagon className="w-4 h-4" /> },
    { kind: 'text3d', label: '3D Text', icon: <Type className="w-4 h-4" /> },
  ];

  const handleImport3DChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting3D(true);
    setImportError(null);
    try {
      await import3DFile(file);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Không thể đọc file 3D.');
    } finally {
      setImporting3D(false);
    }
  };

  const currentSpaceObjects = objects.filter(
    (o) => o.space === mode && o.parentId === null
  );

  const handleExportPNG = () => {
    window.dispatchEvent(new CustomEvent('jarvis:export-png'));
  };

  return (
    <div className="pointer-events-none fixed left-4 top-1/2 -translate-y-1/2 z-30 flex items-start gap-2.5 select-none">
      {/* Slim 44px Floating Stark Tool Rail */}
      <nav
        aria-label="Workspace Tools"
        className="pointer-events-auto holo-hud holo-brackets rounded-md p-1.5 flex flex-col items-center gap-1"
      >
        {railItems.map((item) => {
          const isOpen = activeDrawer === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => toggleDrawer(item.id)}
              title={item.label}
              className={`relative w-9 h-9 rounded flex items-center justify-center transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-[#00E5FF]/20 text-[#E6FAFF] border border-[#00E5FF]/55'
                  : item.activeDot
                  ? 'text-[#00E5FF] bg-[#00E5FF]/10 border border-[#00E5FF]/30'
                  : 'text-slate-400 hover:text-[#00E5FF] hover:bg-[#00E5FF]/10 border border-transparent'
              }`}
            >
              {item.icon}
            </button>
          );
        })}

        <div className="w-5 h-px bg-[#00E5FF]/18 my-1" />

        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="w-9 h-8 rounded flex items-center justify-center text-slate-400 hover:text-[#00E5FF] hover:bg-[#00E5FF]/10 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          className="w-9 h-8 rounded flex items-center justify-center text-slate-400 hover:text-[#00E5FF] hover:bg-[#00E5FF]/10 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={resetViewport}
          title="Recenter View"
          className="w-9 h-8 rounded flex items-center justify-center text-slate-400 hover:text-[#00E5FF] hover:bg-[#00E5FF]/10 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </nav>

      {/* Compact On-Demand Floating Popover Drawer */}
      {activeDrawer && (
        <aside className="pointer-events-auto w-[236px] max-h-[70vh] holo-panel holo-brackets rounded-md flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#00E5FF]/15 flex items-center justify-between">
            <span className="font-[var(--font-display)] text-xs font-semibold tracking-wider text-[#00E5FF]">
              {railItems.find((r) => r.id === activeDrawer)?.label}
            </span>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              className="p-0.5 rounded text-slate-400 hover:text-[#E6FAFF] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
            {/* DRAW */}
            {activeDrawer === 'draw' && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDrawing({ tool: 'brush', active: true })}
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                      drawing.active && drawing.tool === 'brush'
                        ? 'bg-[#00E5FF]/20 text-[#E6FAFF] border-[#00E5FF]/55'
                        : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    Pen
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawing({ tool: 'eraser', active: true })}
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium border cursor-pointer ${
                      drawing.active && drawing.tool === 'eraser'
                        ? 'bg-[#FF4D6D]/20 text-[#FFD6DE] border-[#FF4D6D]/55'
                        : 'text-slate-400 border-[#00E5FF]/15 hover:text-slate-200'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Eraser
                  </button>
                </div>

                {drawing.active && (
                  <button
                    type="button"
                    onClick={toggleDrawingActive}
                    className="w-full py-1 rounded text-[11px] text-slate-400 border border-[#00E5FF]/15 hover:text-[#E6FAFF] cursor-pointer"
                  >
                    Exit Drawing Mode
                  </button>
                )}

                <div className="grid grid-cols-5 gap-1.5">
                  {HOLO_COLORS.slice(0, 5).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setDrawing({ color: hex })}
                      style={{ backgroundColor: hex }}
                      className={`h-6 rounded cursor-pointer ${
                        drawing.color === hex ? 'ring-1 ring-white' : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Stroke</span>
                    <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                      {drawing.strokeWidth}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    value={drawing.strokeWidth}
                    onChange={(e) => setDrawing({ strokeWidth: Number(e.target.value) })}
                    className="w-full accent-[#00E5FF] cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Smoothing</span>
                    <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                      {Math.round((1 - drawing.smoothing) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={0.75}
                    step={0.05}
                    value={drawing.smoothing}
                    onChange={(e) => setDrawing({ smoothing: Number(e.target.value) })}
                    className="w-full accent-[#00E5FF] cursor-pointer"
                  />
                </div>

                <div className="pt-2 border-t border-[#00E5FF]/15 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportPNG}
                    className="flex items-center justify-center gap-1 py-1.5 rounded text-xs text-[#E6FAFF] bg-[#00E5FF]/12 border border-[#00E5FF]/35 hover:bg-[#00E5FF]/22 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={clearWorkspaceSpace}
                    className="flex items-center justify-center gap-1 py-1.5 rounded text-xs text-[#FF9FB0] bg-[#FF4D6D]/10 border border-[#FF4D6D]/30 hover:bg-[#FF4D6D]/20 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </>
            )}

            {/* 2D SHAPES */}
            {activeDrawer === 'shapes' && (
              <div className="grid grid-cols-2 gap-1.5">
                {shapes2D.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => add2DObject(item.kind)}
                    className="flex flex-col items-center justify-center gap-1.5 py-3 rounded bg-[#020912]/70 border border-[#00E5FF]/15 hover:border-[#00E5FF]/55 hover:bg-[#00E5FF]/10 text-slate-200 transition-colors cursor-pointer"
                  >
                    <span className="text-[#00E5FF]">{item.icon}</span>
                    <span className="text-[11px] font-medium">{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* 3D OBJECTS & MODEL IMPORT */}
            {activeDrawer === 'objects3d' && (
              <div className="space-y-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".glb,.gltf,.obj,.stl"
                  onChange={handleImport3DChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importing3D}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded bg-[#00E5FF]/14 border border-[#00E5FF]/45 hover:bg-[#00E5FF]/24 text-[#E6FAFF] text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>{importing3D ? 'Đang nạp 3D...' : 'Import 3D (.GLB / .OBJ / .STL)'}</span>
                </button>
                {importError && (
                  <p className="text-[11px] text-[#FFB3C1] leading-snug">{importError}</p>
                )}

                <button
                  type="button"
                  onClick={() => add3DObject('bulletTrain')}
                  className="w-full flex items-center justify-between gap-2 py-2.5 px-3 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/55 hover:bg-[#00E5FF]/25 hover:border-[#00E5FF] text-[#E6FAFF] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <TrainFront className="w-4 h-4 text-[#00E5FF] shrink-0" />
                    <span className="text-left">
                      <span className="block text-xs font-semibold tracking-wide text-[#E6FAFF]">
                        Tàu điện Mag-Rail E8
                      </span>
                      <span className="block text-[10px] text-[#7DD3FC]/85">
                        17 lớp · Chạy thật, cửa trượt, cần điện
                      </span>
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => add3DObject('ironManSuit')}
                  className="w-full flex items-center justify-between gap-2 py-2.5 px-3 rounded bg-[#B91C1C]/22 border border-[#F59E0B]/55 hover:bg-[#B91C1C]/35 hover:border-[#F59E0B] text-[#FEF3C7] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#F59E0B] shrink-0" />
                    <span className="text-left">
                      <span className="block text-xs font-semibold tracking-wide text-[#FFFBEB]">
                        Iron Man Mark VII
                      </span>
                      <span className="block text-[10px] text-[#FDE68A]/80">
                        12 phần giáp bóc tách &amp; đổi màu
                      </span>
                    </span>
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  {objects3D.map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      onClick={() => add3DObject(item.kind)}
                      className="flex flex-col items-center justify-center gap-1 py-2.5 rounded bg-[#020912]/70 border border-[#00E5FF]/15 hover:border-[#00E5FF]/55 hover:bg-[#00E5FF]/10 text-slate-200 transition-colors cursor-pointer"
                    >
                      <span className="text-[#00E5FF]">{item.icon}</span>
                      <span className="text-[11px] font-medium">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* LAYERS & SCENE OBJECTS */}
            {activeDrawer === 'layers' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">Layers</span>
                  <button
                    type="button"
                    onClick={() => addLayer()}
                    className="flex items-center gap-1 text-[11px] text-[#00E5FF] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    New
                  </button>
                </div>

                <div className="space-y-1">
                  {layers.map((layer, idx) => (
                    <div
                      key={layer.id}
                      onClick={() => setActiveLayer(layer.id)}
                      className={`px-2 py-1.5 rounded border flex items-center justify-between gap-1 cursor-pointer ${
                        layer.id === activeLayerId
                          ? 'bg-[#00E5FF]/14 border-[#00E5FF]/45'
                          : 'bg-[#020912]/60 border-transparent hover:border-[#00E5FF]/20'
                      }`}
                    >
                      <span className="text-xs text-[#E6FAFF] truncate">{layer.name}</span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLayerVisible(layer.id);
                          }}
                          className="p-0.5 text-slate-400 hover:text-[#00E5FF] cursor-pointer"
                        >
                          {layer.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLayerLocked(layer.id);
                          }}
                          className="p-0.5 text-slate-400 hover:text-[#00E5FF] cursor-pointer"
                        >
                          {layer.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayerOrder(layer.id, 'up');
                          }}
                          className="p-0.5 text-slate-500 hover:text-[#00E5FF] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === layers.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayerOrder(layer.id, 'down');
                          }}
                          className="p-0.5 text-slate-500 hover:text-[#00E5FF] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {layers.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteLayer(layer.id);
                            }}
                            className="p-0.5 text-slate-500 hover:text-[#FF4D6D] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#00E5FF]/15 space-y-1">
                  <div className="text-[11px] text-slate-400">
                    {mode} Objects ({currentSpaceObjects.length})
                  </div>
                  <div className="space-y-0.5 max-h-40 overflow-y-auto">
                    {currentSpaceObjects.map((obj) => (
                      <button
                        key={obj.id}
                        type="button"
                        onClick={(e) =>
                          e.shiftKey ? toggleSelectId(obj.id) : selectIds([obj.id])
                        }
                        className={`w-full flex items-center justify-between px-2 py-1 rounded text-xs cursor-pointer ${
                          selectedIds.includes(obj.id)
                            ? 'bg-[#00E5FF]/18 text-[#E6FAFF]'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-[#00E5FF]/8'
                        }`}
                      >
                        <span className="truncate">{obj.name}</span>
                        <span
                          className="w-2 h-2 rounded-full shrink-0 ml-2"
                          style={{ backgroundColor: obj.color }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* PROJECTS */}
            {activeDrawer === 'projects' && (
              <div className="space-y-3">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#020912] border border-[#00E5FF]/25 text-xs text-[#E6FAFF] focus:outline-none focus:border-[#00E5FF]"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => saveCurrentProject()}
                    className="flex items-center justify-center gap-1 py-1.5 rounded text-xs bg-[#00E5FF]/18 text-[#E6FAFF] border border-[#00E5FF]/45 hover:bg-[#00E5FF]/28 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={createNewProject}
                    className="flex items-center justify-center gap-1 py-1.5 rounded text-xs text-slate-300 border border-[#00E5FF]/20 hover:border-[#00E5FF]/45 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleExportPNG}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded text-xs text-[#00E5FF] border border-[#00E5FF]/25 hover:bg-[#00E5FF]/10 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export PNG
                </button>

                {projects.length > 0 && (
                  <div className="pt-2 border-t border-[#00E5FF]/15 space-y-1 max-h-40 overflow-y-auto">
                    {projects.map((p) => (
                      <div
                        key={p.id}
                        className="px-2 py-1.5 rounded bg-[#020912]/70 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => loadProject(p.id)}
                          className="text-left text-slate-200 hover:text-[#00E5FF] truncate flex-1 cursor-pointer"
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteProject(p.id)}
                          className="text-slate-500 hover:text-[#FF4D6D] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
