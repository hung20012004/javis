import { create } from 'zustand';
import { storageService } from '../services/storageService';
import type {
  CameraStatus,
  GestureFrame,
  GestureType,
  TrackingStatus,
} from '../types/gesture';
import type { AppSettings } from '../types/settings';
import { hologramAudio } from '../utils/hologramAudio';

/**
 * High-frequency mutable state updated inside requestAnimationFrame at 60 FPS
 * without triggering React component re-renders on every frame.
 */
export interface LiveTrackingRef {
  latestFrame: GestureFrame | null;
  videoElement: HTMLVideoElement | null;
  demoCursorX: number;
  demoCursorY: number;
  demoSpread: number;
  demoAngleRad: number;
  demoPointerDown: boolean;
  demoActive: boolean;
  demoPose: GestureType;
  workspaceBounds: DOMRect | null;
}

export const liveTrackingRef: LiveTrackingRef = {
  latestFrame: null,
  videoElement: null,
  demoCursorX: 0.5,
  demoCursorY: 0.5,
  demoSpread: 0.18,
  demoAngleRad: 0,
  demoPointerDown: false,
  demoActive: false,
  demoPose: 'OPEN_PALM',
  workspaceBounds: null,
};

interface TrackingStore {
  systemStarted: boolean;
  cameraStatus: CameraStatus;
  cameraError: string | null;
  trackingStatus: TrackingStatus;
  demoMode: boolean;
  demoPose: GestureType;
  fps: number;
  currentGesture: GestureType;
  confidence: number;
  leftHandDetected: boolean;
  rightHandDetected: boolean;
  fistHoldProgress: number;
  cursorNormalized: { x: number; y: number } | null;
  settings: AppSettings;

  // Modals & Floating Drawers
  showWelcome: boolean;
  showSettings: boolean;
  showTutorial: boolean;
  isFullscreen: boolean;
  activeDrawer: 'draw' | 'shapes' | 'objects3d' | 'layers' | 'projects' | null;

  // Actions
  setSystemStarted: (started: boolean) => void;
  setCameraStatus: (status: CameraStatus, error?: string | null) => void;
  setTrackingStatus: (status: TrackingStatus) => void;
  setDemoMode: (enabled: boolean) => void;
  setDemoPose: (pose: GestureType) => void;
  updateTelemetry: (payload: {
    fps: number;
    gesture: GestureType;
    confidence: number;
    leftHand: boolean;
    rightHand: boolean;
    fistHoldProgress: number;
    cursor: { x: number; y: number } | null;
  }) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  toggleCameraPreview: () => void;
  setShowWelcome: (show: boolean) => void;
  setShowSettings: (show: boolean) => void;
  setShowTutorial: (show: boolean) => void;
  setFullscreen: (enabled: boolean) => void;
  toggleFullscreen: () => void;
  setActiveDrawer: (
    drawer: 'draw' | 'shapes' | 'objects3d' | 'layers' | 'projects' | null
  ) => void;
  toggleDrawer: (
    drawer: 'draw' | 'shapes' | 'objects3d' | 'layers' | 'projects'
  ) => void;
}

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function requestNativeFullscreen(): void {
  try {
    const doc = document as FullscreenDoc;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const el = document.documentElement as FullscreenEl;
    if (typeof el.requestFullscreen === 'function') {
      const p = el.requestFullscreen();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      el.webkitRequestFullscreen();
    }
  } catch {
    // Gracefully stay in immersive edge-to-edge mode if iframe blocks native Fullscreen API
  }
}

function exitNativeFullscreen(): void {
  try {
    const doc = document as FullscreenDoc;
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      const p = doc.exitFullscreen();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore exit errors
  }
}

const initialSettings = storageService.loadSettings();
hologramAudio.setEnabled(initialSettings.audioFeedback);

export const useTrackingStore = create<TrackingStore>((set) => ({
  systemStarted: false,
  cameraStatus: 'idle',
  cameraError: null,
  trackingStatus: 'standby',
  demoMode: false,
  demoPose: 'OPEN_PALM',
  fps: 0,
  currentGesture: 'NONE',
  confidence: 0,
  leftHandDetected: false,
  rightHandDetected: false,
  fistHoldProgress: 0,
  cursorNormalized: null,
  settings: initialSettings,

  showWelcome: true,
  showSettings: false,
  showTutorial: false,
  isFullscreen: false,
  activeDrawer: null,

  setSystemStarted: (systemStarted) => set({ systemStarted }),

  setCameraStatus: (cameraStatus, error = null) =>
    set({ cameraStatus, cameraError: error }),

  setTrackingStatus: (trackingStatus) => set({ trackingStatus }),

  setDemoMode: (demoMode) => {
    liveTrackingRef.demoActive = demoMode;
    set({
      demoMode,
      trackingStatus: demoMode ? 'demo' : 'standby',
    });
  },

  setDemoPose: (demoPose) => {
    liveTrackingRef.demoPose = demoPose;
    set({ demoPose });
  },

  updateTelemetry: ({
    fps,
    gesture,
    confidence,
    leftHand,
    rightHand,
    fistHoldProgress,
    cursor,
  }) =>
    set({
      fps,
      currentGesture: gesture,
      confidence,
      leftHandDetected: leftHand,
      rightHandDetected: rightHand,
      fistHoldProgress,
      cursorNormalized: cursor,
    }),

  updateSettings: (patch) =>
    set((s) => {
      const settings = { ...s.settings, ...patch };
      storageService.saveSettings(settings);
      if (patch.audioFeedback !== undefined) {
        hologramAudio.setEnabled(patch.audioFeedback);
      }
      return { settings };
    }),

  toggleCameraPreview: () =>
    set((s) => {
      const settings = {
        ...s.settings,
        cameraPreviewVisible: !s.settings.cameraPreviewVisible,
      };
      storageService.saveSettings(settings);
      return { settings };
    }),

  setShowWelcome: (showWelcome) => set({ showWelcome }),
  setShowSettings: (showSettings) => set({ showSettings }),
  setShowTutorial: (showTutorial) => set({ showTutorial }),
  setFullscreen: (enabled) => {
    if (enabled) {
      requestNativeFullscreen();
      set({ isFullscreen: true, activeDrawer: null });
    } else {
      exitNativeFullscreen();
      set({ isFullscreen: false });
    }
  },
  toggleFullscreen: () =>
    set((s) => {
      const next = !s.isFullscreen;
      if (next) {
        requestNativeFullscreen();
        return { isFullscreen: true, activeDrawer: null };
      }
      exitNativeFullscreen();
      return { isFullscreen: false };
    }),
  setActiveDrawer: (activeDrawer) => set({ activeDrawer }),
  toggleDrawer: (drawer) =>
    set((s) => ({
      activeDrawer: s.activeDrawer === drawer ? null : drawer,
    })),
}));
