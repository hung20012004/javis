import React, { useEffect, useRef, useState } from 'react';
import {
  FlipHorizontal2,
  Hand,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { HAND_CONNECTIONS } from '../../engine/handTracking/HandTracker';
import { liveTrackingRef, useTrackingStore } from '../../stores/useTrackingStore';

/**
 * Crisp HiDPI live camera + 21-point hand skeleton inspector monitor.
 * Supports Compact (280x188) and Expanded (460x310) views so users can inspect
 * finger landmarks, bone alignment, pinch distance, and real-time gesture status.
 */
export const CameraPreviewPip: React.FC = () => {
  const [expanded, setExpanded] = useState(false);

  const visible = useTrackingStore((s) => s.settings.cameraPreviewVisible);
  const cameraStatus = useTrackingStore((s) => s.cameraStatus);
  const demoMode = useTrackingStore((s) => s.demoMode);
  const mirrorCamera = useTrackingStore((s) => s.settings.mirrorCamera);
  const showSkeleton = useTrackingStore((s) => s.settings.showSkeleton);
  const currentGesture = useTrackingStore((s) => s.currentGesture);
  const leftHand = useTrackingStore((s) => s.leftHandDetected);
  const rightHand = useTrackingStore((s) => s.rightHandDetected);
  const updateSettings = useTrackingStore((s) => s.updateSettings);
  const toggleCameraPreview = useTrackingStore((s) => s.toggleCameraPreview);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const displayW = expanded ? 460 : 280;
  const displayH = expanded ? 310 : 188;

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(displayW * dpr);
    canvas.height = Math.round(displayH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;

    const render = () => {
      rafId = requestAnimationFrame(render);
      const tState = useTrackingStore.getState();
      const video = liveTrackingRef.videoElement;
      const frame = liveTrackingRef.latestFrame;
      const W = displayW;
      const H = displayH;

      ctx.fillStyle = '#020912';
      ctx.fillRect(0, 0, W, H);

      if (
        !tState.demoMode &&
        tState.cameraStatus === 'connected' &&
        video &&
        video.readyState >= 2
      ) {
        ctx.save();
        if (tState.settings.mirrorCamera) {
          ctx.translate(W, 0);
          ctx.scale(-1, 1);
        }
        ctx.globalAlpha = 0.94;
        ctx.drawImage(video, 0, 0, W, H);
        ctx.restore();

        // Subtle Stark optical blue vignette so cyan skeleton pops cleanly
        ctx.fillStyle = 'rgba(2, 16, 32, 0.14)';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.09)';
        ctx.lineWidth = 1;
        const step = expanded ? 32 : 24;
        for (let x = step; x < W; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }
        for (let y = step; y < H; y += step) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
        }
      }

      // Draw crisp 21-point hand skeletons + fingertips + pinch tether
      if (frame && frame.hands.length > 0) {
        for (const hand of frame.hands) {
          const isRight = hand.handedness === 'Right';
          const boneColor = isRight ? '#00E5FF' : '#38BDF8';
          const glowColor = isRight ? 'rgba(0, 229, 255, 0.7)' : 'rgba(56, 189, 248, 0.7)';

          if (tState.settings.showSkeleton) {
            ctx.save();
            ctx.strokeStyle = boneColor;
            ctx.shadowColor = glowColor;
            ctx.shadowBlur = expanded ? 8 : 5;
            ctx.lineWidth = expanded ? 2.2 : 1.7;
            ctx.lineCap = 'round';
            for (const [a, b] of HAND_CONNECTIONS) {
              const pA = hand.landmarks[a];
              const pB = hand.landmarks[b];
              ctx.beginPath();
              ctx.moveTo(pA.x * W, pA.y * H);
              ctx.lineTo(pB.x * W, pB.y * H);
              ctx.stroke();
            }

            // Pinch indicator line between Thumb tip (4) and Index tip (8)
            const thumb = hand.landmarks[4];
            const index = hand.landmarks[8];
            const pinchDist = Math.hypot(thumb.x - index.x, thumb.y - index.y);
            if (pinchDist < 0.12) {
              ctx.strokeStyle = pinchDist < tState.settings.pinchThreshold ? '#F59E0B' : '#E6FAFF';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.moveTo(thumb.x * W, thumb.y * H);
              ctx.lineTo(index.x * W, index.y * H);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            ctx.restore();
          }

          if (tState.settings.showLandmarks) {
            for (let i = 0; i < hand.landmarks.length; i++) {
              const lm = hand.landmarks[i];
              const x = lm.x * W;
              const y = lm.y * H;
              const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
              const isWrist = i === 0;

              ctx.fillStyle = isTip ? '#E6FAFF' : isWrist ? '#F59E0B' : boneColor;
              ctx.beginPath();
              ctx.arc(
                x,
                y,
                isTip ? (expanded ? 4 : 3) : expanded ? 2.4 : 1.8,
                0,
                Math.PI * 2
              );
              ctx.fill();

              if (isTip) {
                ctx.strokeStyle = boneColor;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(x, y, expanded ? 6.5 : 5, 0, Math.PI * 2);
                ctx.stroke();
              }
            }
          }
        }
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [visible, displayW, displayH, expanded]);

  if (!visible || (cameraStatus !== 'connected' && !demoMode)) {
    return null;
  }

  const handCount = (leftHand ? 1 : 0) + (rightHand ? 1 : 0);

  return (
    <div
      className="group fixed bottom-4 right-4 z-30 rounded-md overflow-hidden holo-hud holo-brackets select-none transition-[width] duration-150"
      style={{ width: displayW + 2 }}
    >
      <canvas
        ref={canvasRef}
        className="block"
        style={{ width: displayW, height: displayH }}
      />

      {/* Top optical HUD controls */}
      <div className="absolute top-1.5 inset-x-2 flex items-center justify-between opacity-85 group-hover:opacity-100 transition-opacity">
        <span className="text-[10px] font-[var(--font-mono)] tracking-wider text-[#00E5FF] bg-[#020912]/80 px-1.5 py-0.5 rounded">
          {demoMode ? 'DEMO' : 'CAM'} · {handCount > 0 ? `${handCount}H · 21PT` : 'SEARCHING'}
        </span>

        <div className="flex items-center gap-0.5 bg-[#020912]/85 rounded p-0.5 border border-[#00E5FF]/15">
          <button
            type="button"
            onClick={() => updateSettings({ showSkeleton: !showSkeleton })}
            title={showSkeleton ? 'Ẩn Skeleton ngón tay' : 'Hiện Skeleton ngón tay'}
            className={`p-1 rounded cursor-pointer ${
              showSkeleton ? 'text-[#00E5FF]' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Hand className="w-3 h-3" />
          </button>
          {!demoMode && (
            <button
              type="button"
              onClick={() => updateSettings({ mirrorCamera: !mirrorCamera })}
              title="Lật gương Camera"
              className={`p-1 rounded cursor-pointer ${
                mirrorCamera ? 'text-[#00E5FF]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FlipHorizontal2 className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Thu nhỏ khung Camera' : 'Phóng to kiểm tra Skeleton'}
            className="p-1 rounded text-slate-300 hover:text-[#00E5FF] cursor-pointer"
          >
            {expanded ? (
              <Minimize2 className="w-3 h-3" />
            ) : (
              <Maximize2 className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={toggleCameraPreview}
            title="Ẩn khung Camera"
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Bottom gesture diagnostic strip */}
      <div className="absolute bottom-1.5 inset-x-2 flex items-center justify-between pointer-events-none">
        <span className="text-[10px] font-[var(--font-mono)] tracking-wider text-[#E6FAFF] bg-[#020912]/80 px-1.5 py-0.5 rounded">
          {currentGesture === 'NONE' ? 'NO GESTURE' : currentGesture.replace(/_/g, ' ')}
        </span>
        <div className="flex items-center gap-1 text-[10px] font-[var(--font-mono)]">
          <span
            className={`px-1 py-0.5 rounded bg-[#020912]/80 ${
              leftHand ? 'text-[#38BDF8]' : 'text-slate-600'
            }`}
          >
            L
          </span>
          <span
            className={`px-1 py-0.5 rounded bg-[#020912]/80 ${
              rightHand ? 'text-[#00E5FF]' : 'text-slate-600'
            }`}
          >
            R
          </span>
        </div>
      </div>
    </div>
  );
};
