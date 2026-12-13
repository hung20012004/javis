import React from 'react';
import { Eye, EyeOff, GitMerge, Hand, Scissors } from 'lucide-react';
import { liveTrackingRef, useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { GESTURE_DEFINITIONS, type GestureType } from '../../types/gesture';
import { VoiceHudOverlay } from '../hud/VoiceHudOverlay';

export const BottomPanel: React.FC = () => {
  const currentGesture = useTrackingStore((s) => s.currentGesture);
  const confidence = useTrackingStore((s) => s.confidence);
  const leftHand = useTrackingStore((s) => s.leftHandDetected);
  const rightHand = useTrackingStore((s) => s.rightHandDetected);
  const fistHoldProgress = useTrackingStore((s) => s.fistHoldProgress);
  const cameraPreviewVisible = useTrackingStore((s) => s.settings.cameraPreviewVisible);
  const toggleCameraPreview = useTrackingStore((s) => s.toggleCameraPreview);
  const demoMode = useTrackingStore((s) => s.demoMode);
  const demoPose = useTrackingStore((s) => s.demoPose);
  const setDemoPose = useTrackingStore((s) => s.setDemoPose);
  const cameraStatus = useTrackingStore((s) => s.cameraStatus);

  const selectedCount = useWorkspaceStore((s) => s.selectedIds.length);
  const splitSelected = useWorkspaceStore((s) => s.splitSelected);
  const mergeSelected = useWorkspaceStore((s) => s.mergeSelected);
  const setDrawing = useWorkspaceStore((s) => s.setDrawing);

  const activeDef = GESTURE_DEFINITIONS.find((g) => g.type === currentGesture);
  const confPct = Math.round(confidence * 100);

  const selectDemoPose = (pose: GestureType) => {
    setDemoPose(pose);
    if (pose === 'DRAW') {
      setDrawing({ active: true });
    } else if (pose === 'OPEN_PALM' || pose === 'PINCH' || pose === 'POINT') {
      setDrawing({ active: false });
    }
    if (pose === 'SPLIT' || pose === 'MERGE') {
      liveTrackingRef.demoSpread = 0.24;
    }
  };

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[min(860px,92vw)] flex flex-col items-center gap-2 select-none">
      {/* JARVIS Live Acoustic Whisper (in-flow above dock — zero overlap) */}
      <VoiceHudOverlay />

      {/* Integrated Demo Pose Strip (only visible in Demo Mode) */}
      {demoMode && (
        <div className="pointer-events-auto holo-hud rounded-md px-2 py-1.5 flex items-center gap-1 overflow-x-auto max-w-full">
          {GESTURE_DEFINITIONS.map((g) => (
            <button
              key={g.type}
              type="button"
              onClick={() => selectDemoPose(g.type)}
              className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                demoPose === g.type
                  ? 'bg-[#00E5FF]/22 text-[#E6FAFF] border border-[#00E5FF]/60'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <span className="font-[var(--font-mono)] text-[#00E5FF]/65 mr-1">
                {g.shortcut}
              </span>
              {g.shortLabel}
            </button>
          ))}

          {selectedCount >= 1 && (
            <div className="pl-1.5 ml-1 border-l border-[#00E5FF]/20 flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  splitSelected({
                    x: liveTrackingRef.demoCursorX,
                    y: liveTrackingRef.demoCursorY,
                  })
                }
                title="Trigger Split"
                className="p-1.5 rounded text-[#00E5FF] hover:bg-[#00E5FF]/15 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
              </button>
              {selectedCount >= 2 && (
                <button
                  type="button"
                  onClick={() =>
                    mergeSelected({
                      x: liveTrackingRef.demoCursorX,
                      y: liveTrackingRef.demoCursorY,
                    })
                  }
                  title="Trigger Merge"
                  className="p-1.5 rounded text-[#38BDF8] hover:bg-[#1677FF]/20 cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Minimal Floating Gesture Telemetry Bar */}
      <div className="pointer-events-auto holo-hud holo-brackets rounded-md px-4 py-2 flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <Hand className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <span className="font-[var(--font-display)] text-xs font-semibold tracking-wide text-[#E6FAFF] whitespace-nowrap">
            {activeDef ? activeDef.label : 'Awaiting Hand'}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-[var(--font-mono)] text-slate-400 tabular-nums whitespace-nowrap">
          <span className="text-[#00E5FF]/40" aria-hidden="true">|</span>
          <span>{confPct}%</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={leftHand ? 'text-[#00E5FF]' : 'text-slate-600'}>L</span>
          <span className={rightHand ? 'text-[#00E5FF]' : 'text-slate-600'}>R</span>
          {fistHoldProgress > 0 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-[#FF4D6D]">
                DEL {Math.round(fistHoldProgress * 100)}%
              </span>
            </>
          )}
        </div>

        {(cameraStatus === 'connected' || demoMode) && (
          <button
            type="button"
            onClick={toggleCameraPreview}
            title="Toggle optical preview (tracking stays active)"
            className="pl-3 border-l border-[#00E5FF]/15 text-slate-400 hover:text-[#00E5FF] transition-colors cursor-pointer flex items-center gap-1.5 text-xs whitespace-nowrap"
          >
            {cameraPreviewVisible ? (
              <Eye className="w-3.5 h-3.5 text-[#00E5FF]" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Feed</span>
          </button>
        )}
      </div>
    </div>
  );
};
