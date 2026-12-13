import React from 'react';
import {
  Camera,
  CameraOff,
  HelpCircle,
  Maximize2,
  Mic,
  MicOff,
  ScanEye,
  Settings,
  Sparkles,
} from 'lucide-react';
import { jarvisVoiceClient } from '../../engine/voice/JarvisVoiceClient';
import { useTrackingStore } from '../../stores/useTrackingStore';
import { useVoiceStore } from '../../stores/useVoiceStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

interface TopBarProps {
  onStartWebcam: () => void;
  onStopWebcam: () => void;
  onStartDemo: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onStartWebcam,
  onStopWebcam,
  onStartDemo,
}) => {
  const cameraStatus = useTrackingStore((s) => s.cameraStatus);
  const trackingStatus = useTrackingStore((s) => s.trackingStatus);
  const demoMode = useTrackingStore((s) => s.demoMode);
  const fps = useTrackingStore((s) => s.fps);
  const cameraPreviewVisible = useTrackingStore(
    (s) => s.settings.cameraPreviewVisible
  );
  const toggleCameraPreview = useTrackingStore((s) => s.toggleCameraPreview);
  const updateSettings = useTrackingStore((s) => s.updateSettings);
  const setShowSettings = useTrackingStore((s) => s.setShowSettings);
  const setShowTutorial = useTrackingStore((s) => s.setShowTutorial);
  const toggleFullscreen = useTrackingStore((s) => s.toggleFullscreen);

  const voiceStatus = useVoiceStore((s) => s.status);
  const voiceActive = voiceStatus !== 'idle' && voiceStatus !== 'error';

  const mode = useWorkspaceStore((s) => s.mode);
  const setMode = useWorkspaceStore((s) => s.setMode);

  const sensorLabel =
    trackingStatus === 'active'
      ? 'Optical Live'
      : trackingStatus === 'demo'
      ? 'Virtual Demo'
      : trackingStatus === 'initializing'
      ? 'Calibrating'
      : trackingStatus === 'lost'
      ? 'Searching'
      : 'Standby';

  const handleToggleVoice = () => {
    if (voiceActive) {
      jarvisVoiceClient.disconnect();
    } else {
      jarvisVoiceClient.connect();
    }
  };

  const handleToggleCamView = () => {
    if (cameraStatus !== 'connected' && !demoMode) {
      updateSettings({ cameraPreviewVisible: true, showSkeleton: true });
      onStartWebcam();
      return;
    }
    toggleCameraPreview();
  };

  const camViewOn =
    cameraPreviewVisible && (cameraStatus === 'connected' || demoMode);

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-30 px-5 pt-4 flex items-center justify-between gap-6 select-none">
      {/* Zone 1: Signature Stark Wordmark + Quiet Inline Telemetry */}
      <div className="pointer-events-auto flex items-center gap-3.5 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <svg
            width="22"
            height="22"
            viewBox="0 0 28 28"
            fill="none"
            className="shrink-0"
            aria-hidden="true"
          >
            <circle
              cx="14"
              cy="14"
              r="12"
              stroke="#00E5FF"
              strokeWidth="1.2"
              strokeDasharray="6 4"
            />
            <circle cx="14" cy="14" r="6.5" stroke="#1677FF" strokeWidth="1.4" />
            <circle cx="14" cy="14" r="2.2" fill="#E6FAFF" />
          </svg>
          <span className="font-[var(--font-display)] text-sm font-bold tracking-[0.22em] text-[#E6FAFF] whitespace-nowrap">
            J.A.R.V.I.S.
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[11px] font-[var(--font-mono)] text-slate-400 tabular-nums whitespace-nowrap">
          <span className="text-[#00E5FF]/50" aria-hidden="true">/</span>
          <span className={trackingStatus === 'active' || demoMode ? 'text-[#00E5FF]' : 'text-slate-400'}>
            {sensorLabel}
          </span>
          {fps > 0 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>{fps} FPS</span>
            </>
          )}
        </div>
      </div>

      {/* Zone 2: Floating Spatial Mode Switcher */}
      <div className="pointer-events-auto holo-hud holo-brackets rounded-md p-0.5 flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setMode('2D')}
          className={`px-3.5 py-1 rounded text-xs font-[var(--font-display)] font-semibold tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === '2D'
              ? 'bg-[#00E5FF]/18 text-[#E6FAFF]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          2D
        </button>
        <button
          type="button"
          onClick={() => setMode('3D')}
          className={`px-3.5 py-1 rounded text-xs font-[var(--font-display)] font-semibold tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === '3D'
              ? 'bg-[#00E5FF]/18 text-[#E6FAFF]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          3D
        </button>
      </div>

      {/* Zone 3: Minimal Primary Controls */}
      <div className="pointer-events-auto flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleToggleVoice}
          title="JARVIS Voice Control (Gemini Live)"
          className={`holo-hud flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            voiceActive
              ? 'text-[#00E5FF] border-[#00E5FF]/55 bg-[#00E5FF]/14'
              : 'text-[#E6FAFF] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]'
          }`}
        >
          {voiceActive ? (
            <Mic className="w-3.5 h-3.5 text-[#00E5FF]" />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-slate-400" />
          )}
          <span>
            {voiceStatus === 'connecting'
              ? 'Linking'
              : voiceActive
              ? 'Voice On'
              : 'Voice'}
          </span>
        </button>

        {cameraStatus === 'connected' ? (
          <button
            type="button"
            onClick={onStopWebcam}
            title="Tắt Webcam"
            className="holo-hud flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[#00E5FF] border-[#00E5FF]/40 hover:bg-[#00E5FF]/12 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Live</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartWebcam}
            title="Bật Webcam nhận diện tay"
            className="holo-hud flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[#E6FAFF] hover:border-[#00E5FF]/50 hover:text-[#00E5FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CameraOff className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span className="hidden sm:inline">
              {cameraStatus === 'requesting' ? 'Connecting' : 'Camera'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleCamView}
          title="Hiện/Ẩn khung hình Camera & Skeleton ngón tay"
          className={`holo-hud flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            camViewOn
              ? 'text-[#00E5FF] border-[#00E5FF]/50 bg-[#00E5FF]/14'
              : 'text-slate-400 hover:text-[#E6FAFF]'
          }`}
        >
          <ScanEye className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Cam View</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (demoMode) {
              useTrackingStore.getState().setDemoMode(false);
            } else {
              onStartDemo();
            }
          }}
          title="Toggle Virtual Hand Demo Mode"
          className={`holo-hud flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            demoMode
              ? 'text-[#00E5FF] border-[#00E5FF]/50 bg-[#00E5FF]/14'
              : 'text-slate-400 hover:text-[#E6FAFF]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Demo</span>
        </button>

        <button
          type="button"
          onClick={() => setShowTutorial(true)}
          title="Gesture Guide"
          className="holo-hud p-1.5 rounded-md text-slate-400 hover:text-[#00E5FF] transition-colors cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title="Toàn màn hình (F)"
          aria-label="Toàn màn hình"
          className="holo-hud p-1.5 rounded-md text-slate-400 hover:text-[#00E5FF] transition-colors cursor-pointer"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setShowSettings(true)}
          title="Settings"
          className="holo-hud p-1.5 rounded-md text-slate-400 hover:text-[#00E5FF] transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
