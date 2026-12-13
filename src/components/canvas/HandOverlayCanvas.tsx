import React, { useEffect, useRef } from 'react';
import { HAND_CONNECTIONS } from '../../engine/handTracking/HandTracker';
import { liveTrackingRef, useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { radToDeg } from '../../utils/math';

/**
 * Zero-re-render transparent HUD overlay canvas drawn at 60 FPS directly from liveTrackingRef.
 * Visualizes hand cursors, pinch rings, two-hand zoom/rotate energy tethers,
 * fist hold-to-delete confirmation arc, and split/merge impulse bursts.
 */
export const HandOverlayCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let rafId = 0;

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, width, height);

      const frame = liveTrackingRef.latestFrame;
      const settings = useTrackingStore.getState().settings;
      const effects = useWorkspaceStore.getState().effects;

      // 1. Render transient Split / Merge / Delete / Select energy bursts
      for (const fx of effects) {
        const age = (now - fx.createdAt) / 850;
        if (age < 0 || age > 1) continue;
        const cx = fx.x * width;
        const cy = fx.y * height;

        ctx.save();
        ctx.strokeStyle = fx.color;
        ctx.fillStyle = fx.color;
        ctx.shadowColor = fx.color;
        ctx.shadowBlur = 18;

        if (fx.type === 'split') {
          // Expanding rings + outward shards
          const r = 24 + age * 140;
          ctx.globalAlpha = 1 - age;
          ctx.lineWidth = 2.5 * (1 - age * 0.5);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();

          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + age * 0.5;
            const d1 = 20 + age * 90;
            const d2 = d1 + 22;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * d1, cy + Math.sin(ang) * d1);
            ctx.lineTo(cx + Math.cos(ang) * d2, cy + Math.sin(ang) * d2);
            ctx.stroke();
          }
        } else if (fx.type === 'merge') {
          // Converging inward rings
          const r = Math.max(6, (1 - age) * 145);
          ctx.globalAlpha = Math.sin(age * Math.PI);
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const r = 14 + age * 82;
          ctx.globalAlpha = 1 - age;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (fx.label) {
          ctx.globalAlpha = Math.max(0, 1 - age * 1.15);
          ctx.font = '600 12px "Oxanium", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(fx.label, cx, cy - 26 - age * 22);
        }
        ctx.restore();
      }

      if (!frame || frame.hands.length === 0) return;

      // 2. Subtle holographic ghost skeleton on workspace when showSkeleton is enabled
      if (settings.showSkeleton) {
        ctx.save();
        for (const hand of frame.hands) {
          ctx.strokeStyle =
            hand.handedness === 'Right'
              ? 'rgba(0, 229, 255, 0.34)'
              : 'rgba(56, 189, 248, 0.36)';
          ctx.lineWidth = 1.6;
          for (const [a, b] of HAND_CONNECTIONS) {
            const pA = hand.landmarks[a];
            const pB = hand.landmarks[b];
            ctx.beginPath();
            ctx.moveTo(pA.x * width, pA.y * height);
            ctx.lineTo(pB.x * width, pB.y * height);
            ctx.stroke();
          }
          if (settings.showLandmarks) {
            for (let i = 0; i < hand.landmarks.length; i++) {
              const lm = hand.landmarks[i];
              const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
              ctx.fillStyle = isTip ? '#E6FAFF' : 'rgba(0, 229, 255, 0.78)';
              ctx.beginPath();
              ctx.arc(lm.x * width, lm.y * height, isTip ? 3 : 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }

      // 3. Two-Hand Energy Tether (only shown when a 2-hand clutch gesture is actively engaged)
      const isTwoHandEngaged =
        frame.gesture === 'TWO_HAND_ZOOM' ||
        frame.gesture === 'TWO_HAND_ROTATE' ||
        frame.gesture === 'TWO_HAND_MOVE' ||
        frame.gesture === 'SPLIT' ||
        frame.gesture === 'MERGE';
      if (isTwoHandEngaged && frame.primaryCursor && frame.secondaryCursor) {
        const x1 = frame.primaryCursor.x * width;
        const y1 = frame.primaryCursor.y * height;
        const x2 = frame.secondaryCursor.x * width;
        const y2 = frame.secondaryCursor.y * height;
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;

        ctx.save();
        ctx.strokeStyle =
          frame.gesture === 'SPLIT'
            ? '#F59E0B'
            : frame.gesture === 'MERGE'
            ? '#1677FF'
            : '#00E5FF';
        ctx.lineWidth = 2;
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 14;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Center dial
        ctx.beginPath();
        ctx.arc(mx, my, 18, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.6)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Live metric readout (scale distance or angle)
        const angleDeg = frame.twoHandAngle !== null ? Math.round(radToDeg(frame.twoHandAngle)) : 0;
        const distPct = frame.twoHandDistance !== null ? Math.round(frame.twoHandDistance * 100) : 0;
        const tag =
          frame.gesture === 'TWO_HAND_ROTATE'
            ? `ROT ${angleDeg}°`
            : frame.gesture === 'SPLIT'
            ? `SPLIT SPREAD ${distPct}%`
            : frame.gesture === 'MERGE'
            ? `MERGE ${distPct}%`
            : frame.gesture === 'TWO_HAND_MOVE'
            ? 'PAN WORKSPACE'
            : `SCALE ${distPct}%`;

        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#E6FAFF';
        ctx.textAlign = 'center';
        ctx.fillText(tag, mx, my - 26);
        ctx.restore();
      }

      // 4. Primary & Secondary Hand Cursors
      const cursors: { pt: { x: number; y: number }; primary: boolean }[] = [];
      if (frame.primaryCursor) cursors.push({ pt: frame.primaryCursor, primary: true });
      if (frame.secondaryCursor) cursors.push({ pt: frame.secondaryCursor, primary: false });

      for (const { pt, primary } of cursors) {
        const cx = pt.x * width;
        const cy = pt.y * height;

        ctx.save();
        const isPinch = frame.gesture === 'PINCH';
        const isDraw = frame.gesture === 'DRAW';
        const isFist = frame.gesture === 'FIST';
        const isActionGesture =
          frame.gesture === 'VICTORY' ||
          frame.gesture === 'THUMBS_UP' ||
          frame.gesture === 'THREE_FINGERS' ||
          frame.gesture === 'ROCK';

        const ringColor = isFist
          ? '#F59E0B'
          : isDraw
          ? useWorkspaceStore.getState().drawing.color
          : isActionGesture
          ? '#10B981'
          : isPinch
          ? '#E6FAFF'
          : primary
          ? '#00E5FF'
          : '#1677FF';

        ctx.strokeStyle = ringColor;
        ctx.fillStyle = ringColor;
        ctx.shadowColor = ringColor;
        ctx.shadowBlur = isPinch || isDraw || isFist ? 18 : 10;

        // Outer rotating segmented reticle
        const outerR = isPinch || isFist ? 22 : isDraw ? 12 : 16;
        ctx.lineWidth = isPinch || isFist ? 2.4 : 1.6;
        const spin = now * (isFist ? 0.0045 : 0.002);
        for (let seg = 0; seg < 4; seg++) {
          const start = spin + seg * (Math.PI * 0.5) + 0.2;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, start, start + 0.9);
          ctx.stroke();
        }

        // Pinch active lock halo
        if (isPinch) {
          ctx.beginPath();
          ctx.arc(cx, cy, 30, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Core center dot
        ctx.beginPath();
        ctx.arc(cx, cy, isDraw ? 4 : 3.2, 0, Math.PI * 2);
        ctx.fill();

        // 1-Hand FIST 360° Gyro Spin Reticle + Directional Guide
        if (primary && isFist) {
          ctx.beginPath();
          ctx.arc(cx, cy, 32, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);

          // 4 directional orbit chevron ticks (Left / Right / Up / Down)
          const rTick = 38;
          ctx.strokeStyle = '#FCD34D';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - rTick + 5, cy - 4); ctx.lineTo(cx - rTick, cy); ctx.lineTo(cx - rTick + 5, cy + 4);
          ctx.moveTo(cx + rTick - 5, cy - 4); ctx.lineTo(cx + rTick, cy); ctx.lineTo(cx + rTick - 5, cy + 4);
          ctx.moveTo(cx - 4, cy - rTick + 5); ctx.lineTo(cx, cy - rTick); ctx.lineTo(cx + 4, cy - rTick + 5);
          ctx.moveTo(cx - 4, cy + rTick - 5); ctx.lineTo(cx, cy + rTick); ctx.lineTo(cx + 4, cy + rTick - 5);
          ctx.stroke();

          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#FDE68A';
          ctx.textAlign = 'center';
          ctx.fillText('XOAY 1 TAY 360°', cx, cy - 46);
        }

        // Action gesture hold-to-confirm circular progress arc (VICTORY / THUMBS_UP / THREE_FINGERS / ROCK)
        if (primary && !isFist && frame.actionHoldProgress > 0 && frame.actionHoldLabel) {
          ctx.beginPath();
          ctx.arc(cx, cy, 32, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.22)';
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            32,
            -Math.PI * 0.5,
            -Math.PI * 0.5 + frame.actionHoldProgress * Math.PI * 2
          );
          ctx.strokeStyle = '#10B981';
          ctx.lineWidth = 3.5;
          ctx.stroke();

          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#A7F3D0';
          ctx.textAlign = 'center';
          ctx.fillText(
            `${frame.actionHoldLabel} · ${Math.round(frame.actionHoldProgress * 100)}%`,
            cx,
            cy - 42
          );
        }

        // Digital coordinates beside primary cursor
        if (primary && settings.showCoordinates) {
          ctx.shadowBlur = 0;
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillStyle = 'rgba(230, 250, 255, 0.8)';
          ctx.textAlign = 'left';
          ctx.fillText(
            `X:${Math.round(cx)} Y:${Math.round(cy)}`,
            cx + 24,
            cy - 8
          );
        }

        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
};
