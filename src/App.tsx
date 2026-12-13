import { useEffect, useRef } from 'react';
import { Minimize2 } from 'lucide-react';
import { HandOverlayCanvas } from './components/canvas/HandOverlayCanvas';
import { Workspace2D } from './components/canvas/Workspace2D';
import { Workspace3D } from './components/canvas/Workspace3D';
import { CameraPreviewPip } from './components/hud/CameraPreviewPip';
import { GestureTutorialModal } from './components/hud/GestureTutorialModal';
import { SettingsModal } from './components/hud/SettingsModal';
import { WelcomeModal } from './components/hud/WelcomeModal';
import { jarvisVoiceClient } from './engine/voice/JarvisVoiceClient';
import { TopBar } from './components/layout/TopBar';
import { BottomPanel } from './components/panels/BottomPanel';
import { LeftPanel } from './components/panels/LeftPanel';
import { RightPanel } from './components/panels/RightPanel';
import { useHandTrackingLoop } from './hooks/useHandTrackingLoop';
import { useTrackingStore } from './stores/useTrackingStore';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { GESTURE_DEFINITIONS } from './types/gesture';

export default function App() {
  const { startWebcam, stopWebcam, startDemoMode } = useHandTrackingLoop();

  const mode = useWorkspaceStore((s) => s.mode);
  const showScanlines = useTrackingStore((s) => s.settings.showScanlines);
  const isFullscreen = useTrackingStore((s) => s.isFullscreen);
  const setFullscreen = useTrackingStore((s) => s.setFullscreen);
  const wasNativeFullscreenRef = useRef(false);

  useEffect(() => {
    return () => {
      jarvisVoiceClient.disconnect();
    };
  }, []);

  // Sync browser native fullscreen exits (e.g. pressing Esc) back to app state
  useEffect(() => {
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (nativeActive) {
        wasNativeFullscreenRef.current = true;
        if (!useTrackingStore.getState().isFullscreen) {
          useTrackingStore.setState({ isFullscreen: true, activeDrawer: null });
        }
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        useTrackingStore.setState({ isFullscreen: false });
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  // Global keyboard shortcuts (Fullscreen F, Undo/Redo, Delete, Escape, Demo keys 1-0)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const wStore = useWorkspaceStore.getState();
      const tStore = useTrackingStore.getState();

      if (e.key === 'Escape') {
        if (tStore.isFullscreen) {
          tStore.setFullscreen(false);
        } else if (tStore.activeDrawer) {
          tStore.setActiveDrawer(null);
        } else if (wStore.selectedIds.length > 0) {
          wStore.clearSelection();
        }
        return;
      }

      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f' &&
        !tStore.showWelcome &&
        !tStore.showSettings &&
        !tStore.showTutorial
      ) {
        e.preventDefault();
        tStore.toggleFullscreen();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) wStore.redo();
        else wStore.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        wStore.redo();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (wStore.selectedIds.length > 0) {
          e.preventDefault();
          wStore.deleteSelected();
        }
        return;
      }

      if (tStore.demoMode) {
        const match = GESTURE_DEFINITIONS.find(
          (g) => g.shortcut.toLowerCase() === e.key.toLowerCase()
        );
        if (match) {
          tStore.setDemoPose(match.type);
          if (match.type === 'DRAW') {
            wStore.setDrawing({ active: true });
          } else if (
            match.type === 'OPEN_PALM' ||
            match.type === 'PINCH' ||
            match.type === 'POINT'
          ) {
            wStore.setDrawing({ active: false });
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="relative w-screen h-screen bg-[#020912] text-[#E6FAFF] overflow-hidden">
      {/* 100% Full-Bleed Edge-to-Edge Holographic Spatial Stage */}
      <main className="relative w-full h-full overflow-hidden">
        {mode === '2D' ? <Workspace2D /> : <Workspace3D />}

        {/* Real-time 60 FPS Hand Cursor, Tether & Split/Merge Burst Overlay */}
        <HandOverlayCanvas />

        {/* Subtle Optical Scanline Pass */}
        {showScanlines && (
          <div className="pointer-events-none absolute inset-0 z-10 holo-scanlines overflow-hidden">
            <div className="w-full h-14 bg-gradient-to-b from-transparent via-[#00E5FF]/[0.04] to-transparent holo-scan-beam" />
          </div>
        )}

        {/* Signature Minimal Viewport Corner Optical Reticles */}
        <div className="pointer-events-none fixed inset-3 z-10 opacity-35" aria-hidden="true">
          <div className="absolute top-0 left-0 w-4 h-4 border-t border-l border-[#00E5FF]" />
          <div className="absolute top-0 right-0 w-4 h-4 border-t border-r border-[#00E5FF]" />
          <div className="absolute bottom-0 left-0 w-4 h-4 border-b border-l border-[#00E5FF]" />
          <div className="absolute bottom-0 right-0 w-4 h-4 border-b border-r border-[#00E5FF]" />
        </div>
      </main>

      {/* Minimal Floating Stark HUD Overlays (hidden during Fullscreen for pure edge-to-edge canvas) */}
      {!isFullscreen ? (
        <>
          <TopBar
            onStartWebcam={startWebcam}
            onStopWebcam={stopWebcam}
            onStartDemo={startDemoMode}
          />
          <LeftPanel />
          <RightPanel />
          <BottomPanel />
        </>
      ) : (
        <button
          type="button"
          onClick={() => setFullscreen(false)}
          title="Thoát toàn màn hình (Esc / F)"
          className="fixed top-4 right-4 z-40 holo-hud holo-brackets flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[#E6FAFF] opacity-65 hover:opacity-100 hover:text-[#00E5FF] hover:border-[#00E5FF]/60 transition-opacity cursor-pointer select-none"
        >
          <Minimize2 className="w-3.5 h-3.5 text-[#00E5FF]" />
          <span>Thoát toàn màn hình</span>
        </button>
      )}
      <CameraPreviewPip />

      {/* Modals */}
      <WelcomeModal onStartWebcam={startWebcam} onStartDemo={startDemoMode} />
      <GestureTutorialModal />
      <SettingsModal />
    </div>
  );
}
