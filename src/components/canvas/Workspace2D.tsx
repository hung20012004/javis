import React, { useEffect, useRef } from 'react';
import {
  drawSmoothPath,
  normalizeStrokeToObject,
  StrokeSmoother,
} from '../../engine/drawing/StrokeSmoother';
import {
  getWorldTransform,
  hitTest2DObjects,
} from '../../engine/objectManipulation/SceneOperations';
import { subscribeGestureFrames } from '../../hooks/useHandTrackingLoop';
import { liveTrackingRef, useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { GestureFrame } from '../../types/gesture';
import type { Point2D, SceneObject } from '../../types/scene';
import { hologramAudio } from '../../utils/hologramAudio';
import { clamp, degToRad } from '../../utils/math';

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

export const Workspace2D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Mutable interaction state (zero React re-renders during drag/draw)
  const interactionRef = useRef({
    // Hand gesture state
    handGrabbedId: null as string | null,
    handGrabOffset: { x: 0, y: 0 },
    handDrawingPoints: [] as Point2D[],
    handSmoother: new StrokeSmoother(0.35, 3.2),
    lastPointSelectId: null as string | null,
    pointHoverStart: 0,

    // Mouse interaction state
    mouseDraggingId: null as string | null,
    mouseDragOffset: { x: 0, y: 0 },
    mousePanning: false,
    mouseLastClient: { x: 0, y: 0 },
    mouseDrawing: false,
    mouseDrawPoints: [] as Point2D[],
    mouseSmoother: new StrokeSmoother(0.45, 2.5),
  });

  // Coordinate conversion helpers
  const screenToWorld = (clientX: number, clientY: number): Point2D => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const { panX, panY, zoom } = useWorkspaceStore.getState().viewport2D;
    const sx = clientX - rect.left - rect.width * 0.5;
    const sy = clientY - rect.top - rect.height * 0.5;
    return {
      x: (sx - panX) / zoom,
      y: (sy - panY) / zoom,
    };
  };

  const normalizedToWorld = (nx: number, ny: number): Point2D => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const { panX, panY, zoom } = useWorkspaceStore.getState().viewport2D;
    const sx = nx * rect.width - rect.width * 0.5;
    const sy = ny * rect.height - rect.height * 0.5;
    return {
      x: (sx - panX) / zoom,
      y: (sy - panY) / zoom,
    };
  };

  // Subscribe to real-time gesture frames for 2D manipulation
  useEffect(() => {
    const unsub = subscribeGestureFrames((frame: GestureFrame) => {
      const wStore = useWorkspaceStore.getState();
      if (wStore.mode !== '2D') return;

      const inter = interactionRef.current;
      inter.handSmoother.setSmoothing(wStore.drawing.smoothing);

      // 1. Finish any in-progress hand drawing stroke when gesture leaves DRAW
      if (frame.gesture !== 'DRAW' && inter.handDrawingPoints.length > 0) {
        if (inter.handDrawingPoints.length >= 2) {
          const norm = normalizeStrokeToObject(inter.handDrawingPoints);
          wStore.addFreehandStroke(
            norm.center,
            norm.localPoints,
            norm.width,
            norm.height
          );
        }
        inter.handDrawingPoints = [];
        inter.handSmoother.reset();
      }

      // 2. Release pinch grab when gesture leaves PINCH
      if (frame.gesture !== 'PINCH' && inter.handGrabbedId) {
        inter.handGrabbedId = null;
      }

      if (!frame.primaryCursor) {
        wStore.setHoveredId(null);
        return;
      }

      const worldPos = normalizedToWorld(
        frame.primaryCursor.x,
        frame.primaryCursor.y
      );

      // 3. DRAW gesture (brush or eraser)
      if (frame.gesture === 'DRAW' && wStore.drawing.active) {
        if (wStore.drawing.tool === 'eraser') {
          const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
          if (hit) {
            wStore.deleteObjectById(hit.id);
          }
        } else {
          const pt = inter.handSmoother.addPoint(worldPos);
          if (pt) {
            inter.handDrawingPoints.push(pt);
          }
        }
        return;
      }

      // 4. POINT gesture — hover & dwell-select
      if (frame.gesture === 'POINT') {
        const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
        wStore.setHoveredId(hit?.id ?? null);
        if (hit) {
          if (inter.lastPointSelectId !== hit.id) {
            inter.lastPointSelectId = hit.id;
            inter.pointHoverStart = frame.timestamp;
          } else if (
            frame.timestamp - inter.pointHoverStart > 420 &&
            !wStore.selectedIds.includes(hit.id)
          ) {
            wStore.selectIds([hit.id]);
            hologramAudio.playSelect();
            wStore.triggerEffect({
              type: 'select',
              x: frame.primaryCursor.x,
              y: frame.primaryCursor.y,
              color: '#00E5FF',
            });
          }
        } else {
          inter.lastPointSelectId = null;
        }
        return;
      } else {
        inter.lastPointSelectId = null;
      }

      // 5. PINCH gesture — select and drag object smoothly
      if (frame.gesture === 'PINCH') {
        if (!inter.handGrabbedId) {
          const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
          if (hit) {
            wStore.commitHistorySnapshot();
            inter.handGrabbedId = hit.id;
            inter.handGrabOffset = {
              x: hit.position.x - worldPos.x,
              y: hit.position.y - worldPos.y,
            };
            if (!wStore.selectedIds.includes(hit.id)) {
              wStore.selectIds([hit.id]);
            }
            hologramAudio.playPinch();
          }
        } else {
          const obj = wStore.objects.find((o) => o.id === inter.handGrabbedId);
          if (obj && !obj.locked) {
            wStore.updateObject(obj.id, {
              position: {
                x: Number((worldPos.x + inter.handGrabOffset.x).toFixed(1)),
                y: Number((worldPos.y + inter.handGrabOffset.y).toFixed(1)),
                z: obj.position.z,
              },
            });
          }
        }
        return;
      }

      // 5b. FIST gesture — effortless 1-hand rotation in 2D
      if (
        frame.gesture === 'FIST' &&
        Math.abs(frame.handRotateDelta.x) > 0.0004 &&
        wStore.selectedIds.length > 0
      ) {
        for (const sid of wStore.selectedIds) {
          const obj = wStore.objects.find((o) => o.id === sid);
          if (!obj || obj.locked) continue;
          wStore.updateObject(sid, {
            rotation: {
              ...obj.rotation,
              z: Number(((obj.rotation.z + frame.handRotateDelta.x * 260 + 360) % 360).toFixed(1)),
            },
          });
        }
        return;
      }

      // 6. TWO_HAND_ZOOM — scale selected object or zoom viewport
      if (frame.gesture === 'TWO_HAND_ZOOM' && Math.abs(frame.scaleFactor - 1) > 0.002) {
        if (wStore.selectedIds.length > 0) {
          for (const sid of wStore.selectedIds) {
            const obj = wStore.objects.find((o) => o.id === sid);
            if (!obj || obj.locked) continue;
            wStore.updateObject(sid, {
              scale: {
                x: Number(clamp(obj.scale.x * frame.scaleFactor, 0.2, 5).toFixed(3)),
                y: Number(clamp(obj.scale.y * frame.scaleFactor, 0.2, 5).toFixed(3)),
                z: obj.scale.z,
              },
            });
          }
        } else {
          wStore.zoomViewport2D(frame.scaleFactor);
        }
        return;
      }

      // 7. TWO_HAND_ROTATE — rotate selected object/group
      if (
        frame.gesture === 'TWO_HAND_ROTATE' &&
        Math.abs(frame.rotationDeltaDeg) > 0.05 &&
        wStore.selectedIds.length > 0
      ) {
        for (const sid of wStore.selectedIds) {
          const obj = wStore.objects.find((o) => o.id === sid);
          if (!obj || obj.locked) continue;
          wStore.updateObject(sid, {
            rotation: {
              ...obj.rotation,
              z: Number(((obj.rotation.z + frame.rotationDeltaDeg) % 360).toFixed(1)),
            },
          });
        }
        return;
      }

      // 8. TWO_HAND_MOVE — pan the entire 2D workspace
      if (frame.gesture === 'TWO_HAND_MOVE') {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect && (Math.abs(frame.panDelta.x) > 0.0005 || Math.abs(frame.panDelta.y) > 0.0005)) {
          wStore.panViewport2D(
            frame.panDelta.x * rect.width * 1.15,
            frame.panDelta.y * rect.height * 1.15
          );
        }
      }
    });

    return unsub;
  }, []);

  // PNG Export listener
  useEffect(() => {
    const onExport = () => {
      if (useWorkspaceStore.getState().mode !== '2D') return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `${useWorkspaceStore.getState().projectName.replace(/\s+/g, '_')}_2D.png`;
      link.href = url;
      link.click();
    };
    window.addEventListener('jarvis:export-png', onExport);
    return () => window.removeEventListener('jarvis:export-png', onExport);
  }, []);

  // Main 2D Holographic Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = container.clientWidth;
    let height = container.clientHeight;

    const particles: AmbientParticle[] = Array.from({ length: 34 }, () => ({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      vx: (Math.random() - 0.5) * 0.25,
      vy: -0.12 - Math.random() * 0.22,
      r: 0.8 + Math.random() * 1.5,
      alpha: 0.15 + Math.random() * 0.35,
    }));

    const resize = () => {
      if (!container || !canvas) return;
      width = container.clientWidth;
      height = container.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      liveTrackingRef.workspaceBounds = container.getBoundingClientRect();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const drawObject2D = (
      obj: SceneObject,
      allObjects: SceneObject[],
      isSelected: boolean,
      isHovered: boolean,
      time: number
    ) => {
      const world = getWorldTransform(obj, allObjects);
      ctx.save();
      ctx.translate(world.position.x, world.position.y);
      ctx.rotate(degToRad(world.rotation.z));
      ctx.scale(world.scale.x, world.scale.y);
      ctx.globalAlpha = clamp(obj.opacity, 0.08, 1);

      const strokeColor = isSelected ? '#E6FAFF' : obj.color;
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = obj.color;
      ctx.lineWidth = (obj.strokeWidth ?? 2.2) / Math.max(0.4, (world.scale.x + world.scale.y) * 0.5);
      ctx.shadowColor = obj.color;
      ctx.shadowBlur = isSelected ? 22 : isHovered ? 14 : 9;

      if (obj.kind === 'rectangle') {
        const hw = obj.width * 0.5;
        const hh = obj.height * 0.5;
        ctx.save();
        ctx.globalAlpha = obj.opacity * 0.14;
        ctx.fillRect(-hw, -hh, obj.width, obj.height);
        ctx.restore();
        ctx.strokeRect(-hw, -hh, obj.width, obj.height);

        // Holographic inner corner ticks
        const c = Math.min(14, obj.width * 0.2, obj.height * 0.2);
        ctx.beginPath();
        ctx.moveTo(-hw + c, -hh); ctx.lineTo(-hw, -hh); ctx.lineTo(-hw, -hh + c);
        ctx.moveTo(hw - c, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(hw, -hh + c);
        ctx.moveTo(-hw + c, hh); ctx.lineTo(-hw, hh); ctx.lineTo(-hw, hh - c);
        ctx.moveTo(hw - c, hh); ctx.lineTo(hw, hh); ctx.lineTo(hw, hh - c);
        ctx.stroke();
      } else if (obj.kind === 'circle') {
        const rx = obj.width * 0.5;
        const ry = obj.height * 0.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.save();
        ctx.globalAlpha = obj.opacity * 0.12;
        ctx.fill();
        ctx.restore();
        ctx.stroke();

        // Inner dashed HUD ring
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = Math.max(1, ctx.lineWidth * 0.6);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.72, ry * 0.72, time * 0.0005, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (obj.kind === 'triangle') {
        const hw = obj.width * 0.5;
        const hh = obj.height * 0.5;
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw, hh);
        ctx.lineTo(-hw, hh);
        ctx.closePath();
        ctx.save();
        ctx.globalAlpha = obj.opacity * 0.14;
        ctx.fill();
        ctx.restore();
        ctx.stroke();
      } else if (obj.kind === 'line') {
        const hw = obj.width * 0.5;
        ctx.beginPath();
        ctx.moveTo(-hw, 0);
        ctx.lineTo(hw, 0);
        ctx.stroke();
        // End nodes
        ctx.beginPath();
        ctx.arc(-hw, 0, 4, 0, Math.PI * 2);
        ctx.arc(hw, 0, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (obj.kind === 'text') {
        ctx.font = '600 22px "Oxanium", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = strokeColor;
        ctx.fillText(obj.textContent || 'HOLO TEXT', 0, 0);
        // Subtle underline rule
        ctx.beginPath();
        ctx.moveTo(-obj.width * 0.42, 18);
        ctx.lineTo(obj.width * 0.42, 18);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (obj.kind === 'freehand' && obj.points && obj.points.length > 0) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = obj.strokeWidth ?? 4;
        drawSmoothPath(ctx, obj.points);
      } else if (obj.kind === 'group') {
        // Group holographic frame around children
        const hw = obj.width * 0.55;
        const hh = obj.height * 0.55;
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = isSelected ? '#00E5FF' : 'rgba(0, 229, 255, 0.48)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
        ctx.setLineDash([]);
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#00E5FF';
        ctx.fillText(`GROUP · ${obj.childIds.length}`, -hw + 6, -hh - 8);
      }

      // Selection targeting frame
      if (isSelected && obj.kind !== 'group') {
        const pad = 12;
        const hw = obj.width * 0.5 + pad;
        const hh = obj.height * 0.5 + pad;
        ctx.shadowBlur = 12;
        ctx.shadowColor = '#00E5FF';
        ctx.strokeStyle = '#00E5FF';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
        ctx.setLineDash([]);

        // Corner targeting brackets
        const b = 10;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-hw, -hh + b); ctx.lineTo(-hw, -hh); ctx.lineTo(-hw + b, -hh);
        ctx.moveTo(hw - b, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(hw, -hh + b);
        ctx.moveTo(-hw, hh - b); ctx.lineTo(-hw, hh); ctx.lineTo(-hw + b, hh);
        ctx.moveTo(hw - b, hh); ctx.lineTo(hw, hh); ctx.lineTo(hw, hh - b);
        ctx.stroke();
      }

      ctx.restore();
    };

    const render = (time: number) => {
      rafId = requestAnimationFrame(render);
      const wStore = useWorkspaceStore.getState();
      const settings = useTrackingStore.getState().settings;
      const { panX, panY, zoom } = wStore.viewport2D;

      // 1. Deep space holographic background
      ctx.fillStyle = '#020912';
      ctx.fillRect(0, 0, width, height);

      // Subtle radial core glow
      const bgGrad = ctx.createRadialGradient(
        width * 0.5 + panX * 0.2,
        height * 0.5 + panY * 0.2,
        20,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65
      );
      bgGrad.addColorStop(0, 'rgba(22, 119, 255, 0.11)');
      bgGrad.addColorStop(0.55, 'rgba(0, 229, 255, 0.03)');
      bgGrad.addColorStop(1, 'rgba(2, 9, 18, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Tactical Grid
      const gridSpacing = 44 * zoom;
      const cx = width * 0.5 + panX;
      const cy = height * 0.5 + panY;

      ctx.save();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.065)';
      ctx.lineWidth = 1;
      const startX = ((cx % gridSpacing) + gridSpacing) % gridSpacing;
      const startY = ((cy % gridSpacing) + gridSpacing) % gridSpacing;
      ctx.beginPath();
      for (let x = startX; x < width; x += gridSpacing) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = startY; y < height; y += gridSpacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      // Primary origin axes
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.18)';
      ctx.beginPath();
      ctx.moveTo(cx, 0); ctx.lineTo(cx, height);
      ctx.moveTo(0, cy); ctx.lineTo(width, cy);
      ctx.stroke();
      ctx.restore();

      // 3. Animated Circular HUD & Radar Sweep
      if (settings.showRadar) {
        const radius = Math.min(width, height) * 0.34;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.1)';
        ctx.lineWidth = 1;
        [0.45, 0.78, 1.0].forEach((mult) => {
          ctx.beginPath();
          ctx.arc(0, 0, radius * mult, 0, Math.PI * 2);
          ctx.stroke();
        });

        const sweepAngle = (time * 0.00055) % (Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, sweepAngle - 0.32, sweepAngle);
        ctx.closePath();
        ctx.fillStyle = 'rgba(0, 229, 255, 0.045)';
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(sweepAngle) * radius, Math.sin(sweepAngle) * radius);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.26)';
        ctx.stroke();
        ctx.restore();
      }

      // 4. Floating Hologram Particles
      if (settings.showParticles) {
        ctx.save();
        ctx.fillStyle = '#00E5FF';
        for (const p of particles) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -10) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          ctx.globalAlpha = p.alpha;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 5. Scene Objects in world space
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(zoom, zoom);

      const layerOrder = new Map(wStore.layers.map((l, idx) => [l.id, { visible: l.visible, order: idx }]));
      const visible2D = wStore.objects
        .filter((o) => {
          if (o.space !== '2D' || !o.visible) return false;
          const layer = layerOrder.get(o.layerId);
          return !layer || layer.visible;
        })
        .sort((a, b) => {
          const oa = layerOrder.get(a.layerId)?.order ?? 0;
          const ob = layerOrder.get(b.layerId)?.order ?? 0;
          return oa - ob;
        });

      const selectedSet = new Set(wStore.selectedIds);

      // Draw children first, then top-level objects & group overlays
      for (const obj of visible2D) {
        if (obj.kind === 'group') continue;
        const isSel =
          selectedSet.has(obj.id) ||
          (obj.parentId !== null && selectedSet.has(obj.parentId));
        drawObject2D(obj, wStore.objects, isSel, wStore.hoveredId === obj.id, time);
      }
      for (const obj of visible2D) {
        if (obj.kind !== 'group') continue;
        drawObject2D(
          obj,
          wStore.objects,
          selectedSet.has(obj.id),
          wStore.hoveredId === obj.id,
          time
        );
      }

      // 6. Active In-Progress Freehand Strokes (hand or mouse)
      const inter = interactionRef.current;
      const activeStrokes = [inter.handDrawingPoints, inter.mouseDrawPoints];
      for (const pts of activeStrokes) {
        if (pts.length > 0) {
          ctx.save();
          ctx.strokeStyle = wStore.drawing.color;
          ctx.fillStyle = wStore.drawing.color;
          ctx.lineWidth = wStore.drawing.strokeWidth;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = wStore.drawing.color;
          ctx.shadowBlur = 16;
          drawSmoothPath(ctx, pts);
          ctx.restore();
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Mouse pointer handlers (seamless desktop control alongside hand tracking + Demo Mode cursor driver)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tStore = useTrackingStore.getState();
    const wStore = useWorkspaceStore.getState();
    const inter = interactionRef.current;

    if (tStore.demoMode) {
      liveTrackingRef.demoPointerDown = true;
      return;
    }

    const worldPos = screenToWorld(e.clientX, e.clientY);

    // Middle click or Alt+click to pan
    if (e.button === 1 || e.altKey) {
      inter.mousePanning = true;
      inter.mouseLastClient = { x: e.clientX, y: e.clientY };
      return;
    }

    // Drawing / Eraser mode
    if (wStore.drawing.active) {
      if (wStore.drawing.tool === 'eraser') {
        const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
        if (hit) wStore.deleteObjectById(hit.id);
        inter.mouseDrawing = true;
        return;
      }
      inter.mouseDrawing = true;
      inter.mouseSmoother.setSmoothing(wStore.drawing.smoothing);
      inter.mouseSmoother.reset();
      const pt = inter.mouseSmoother.addPoint(worldPos);
      inter.mouseDrawPoints = pt ? [pt] : [worldPos];
      return;
    }

    const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
    if (hit) {
      if (e.shiftKey) {
        wStore.toggleSelectId(hit.id);
      } else {
        if (!wStore.selectedIds.includes(hit.id)) {
          wStore.selectIds([hit.id]);
        }
        wStore.commitHistorySnapshot();
        inter.mouseDraggingId = hit.id;
        inter.mouseDragOffset = {
          x: hit.position.x - worldPos.x,
          y: hit.position.y - worldPos.y,
        };
      }
      hologramAudio.playSelect();
    } else {
      if (!e.shiftKey) wStore.clearSelection();
      inter.mousePanning = true;
      inter.mouseLastClient = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tStore = useTrackingStore.getState();
    const canvas = canvasRef.current;
    if (canvas && tStore.demoMode) {
      const rect = canvas.getBoundingClientRect();
      liveTrackingRef.demoCursorX = clamp((e.clientX - rect.left) / rect.width, 0.03, 0.97);
      liveTrackingRef.demoCursorY = clamp((e.clientY - rect.top) / rect.height, 0.03, 0.97);
      return;
    }

    const wStore = useWorkspaceStore.getState();
    const inter = interactionRef.current;
    const worldPos = screenToWorld(e.clientX, e.clientY);

    if (inter.mousePanning) {
      const dx = e.clientX - inter.mouseLastClient.x;
      const dy = e.clientY - inter.mouseLastClient.y;
      inter.mouseLastClient = { x: e.clientX, y: e.clientY };
      wStore.panViewport2D(dx, dy);
      return;
    }

    if (inter.mouseDrawing && wStore.drawing.active) {
      if (wStore.drawing.tool === 'eraser') {
        const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
        if (hit) wStore.deleteObjectById(hit.id);
        return;
      }
      const pt = inter.mouseSmoother.addPoint(worldPos);
      if (pt) inter.mouseDrawPoints.push(pt);
      return;
    }

    if (inter.mouseDraggingId) {
      const obj = wStore.objects.find((o) => o.id === inter.mouseDraggingId);
      if (obj && !obj.locked) {
        wStore.updateObject(obj.id, {
          position: {
            x: Number((worldPos.x + inter.mouseDragOffset.x).toFixed(1)),
            y: Number((worldPos.y + inter.mouseDragOffset.y).toFixed(1)),
            z: 0,
          },
        });
      }
      return;
    }

    const hit = hitTest2DObjects(worldPos, wStore.objects, wStore.layers);
    wStore.setHoveredId(hit?.id ?? null);
  };

  const handlePointerUp = () => {
    liveTrackingRef.demoPointerDown = false;
    const inter = interactionRef.current;
    const wStore = useWorkspaceStore.getState();

    if (inter.mouseDrawing && inter.mouseDrawPoints.length >= 2) {
      const norm = normalizeStrokeToObject(inter.mouseDrawPoints);
      wStore.addFreehandStroke(
        norm.center,
        norm.localPoints,
        norm.width,
        norm.height
      );
    }
    inter.mouseDrawing = false;
    inter.mouseDrawPoints = [];
    inter.mouseSmoother.reset();
    inter.mouseDraggingId = null;
    inter.mousePanning = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const tStore = useTrackingStore.getState();
    if (tStore.demoMode) {
      // In Demo Mode, wheel controls two-hand spread or rotation smoothly!
      if (e.shiftKey || liveTrackingRef.demoPose === 'TWO_HAND_ROTATE') {
        liveTrackingRef.demoAngleRad += e.deltaY * 0.0022;
      } else {
        liveTrackingRef.demoSpread = clamp(
          liveTrackingRef.demoSpread - e.deltaY * 0.0005,
          0.06,
          0.44
        );
      }
      return;
    }
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    useWorkspaceStore.getState().zoomViewport2D(factor);
  };

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        className="block w-full h-full cursor-crosshair"
      />
    </div>
  );
};
