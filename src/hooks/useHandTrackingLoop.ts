import { useCallback, useEffect, useRef } from 'react';
import { CameraManager } from '../engine/camera/CameraManager';
import { GestureRecognizer } from '../engine/gestureRecognition/GestureRecognizer';
import {
  HandTracker,
  synthesizeDemoHands,
} from '../engine/handTracking/HandTracker';
import {
  DEFAULT_TRAIN_STATE,
  TRAIN_SPEED_KMH,
} from '../engine/three/bulletTrainBuilder';
import {
  DEFAULT_DISSECTION_STATE,
  DISSECTION_MODE_META,
} from '../engine/three/dissectionEngine';
import { liveTrackingRef, useTrackingStore } from '../stores/useTrackingStore';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import type { GestureFrame } from '../types/gesture';
import type { DissectionMode } from '../types/scene';
import { hologramAudio } from '../utils/hologramAudio';

type FrameListener = (frame: GestureFrame) => void;
const frameListeners = new Set<FrameListener>();

export function subscribeGestureFrames(listener: FrameListener): () => void {
  frameListeners.add(listener);
  return () => {
    frameListeners.delete(listener);
  };
}

export function useHandTrackingLoop() {
  const cameraRef = useRef<CameraManager | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const recognizerRef = useRef<GestureRecognizer | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number>(0);
  const fpsCounterRef = useRef({ frames: 0, lastCheck: performance.now(), fps: 0 });
  const lastTelemetrySyncRef = useRef(0);

  // Ensure singleton engine instances & hidden persistent video element
  useEffect(() => {
    cameraRef.current = new CameraManager();
    trackerRef.current = new HandTracker();
    recognizerRef.current = new GestureRecognizer();

    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.autoplay = true;
    video.style.position = 'fixed';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    video.style.width = '1px';
    video.style.height = '1px';
    document.body.appendChild(video);
    hiddenVideoRef.current = video;
    liveTrackingRef.videoElement = video;

    return () => {
      cancelAnimationFrame(rafRef.current);
      cameraRef.current?.stop();
      trackerRef.current?.dispose();
      liveTrackingRef.videoElement = null;
      if (video.parentNode) {
        video.parentNode.removeChild(video);
      }
    };
  }, []);

  const stopWebcam = useCallback(() => {
    cameraRef.current?.stop();
    recognizerRef.current?.reset();
    useTrackingStore.getState().setCameraStatus('idle', null);
    if (!useTrackingStore.getState().demoMode) {
      useTrackingStore.getState().setTrackingStatus('standby');
    }
  }, []);

  const startWebcam = useCallback(async () => {
    const trackingStore = useTrackingStore.getState();
    const video = hiddenVideoRef.current;
    if (!video || !cameraRef.current || !trackerRef.current) return false;

    trackingStore.setDemoMode(false);
    trackingStore.setCameraStatus('requesting', null);
    trackingStore.setTrackingStatus('initializing');

    try {
      await cameraRef.current.start(video, trackingStore.settings.resolution);
      trackingStore.setCameraStatus('connected', null);

      if (!trackerRef.current.isReady()) {
        await trackerRef.current.initialize();
      }

      trackingStore.setTrackingStatus('active');
      trackingStore.setSystemStarted(true);
      trackingStore.setShowWelcome(false);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to access webcam.';
      const isDenied =
        msg.toLowerCase().includes('denied') ||
        msg.toLowerCase().includes('permission') ||
        msg.toLowerCase().includes('notallowed');
      trackingStore.setCameraStatus(isDenied ? 'denied' : 'error', msg);
      trackingStore.setTrackingStatus('standby');
      return false;
    }
  }, []);

  const startDemoMode = useCallback(() => {
    cameraRef.current?.stop();
    recognizerRef.current?.reset();
    const store = useTrackingStore.getState();
    store.setCameraStatus('idle', null);
    store.setDemoMode(true);
    store.setSystemStarted(true);
    store.setShowWelcome(false);
  }, []);

  // Restart webcam automatically if resolution changes while connected
  const resolution = useTrackingStore((s) => s.settings.resolution);
  useEffect(() => {
    if (useTrackingStore.getState().cameraStatus === 'connected') {
      startWebcam();
    }
  }, [resolution, startWebcam]);

  // Master rAF loop (zero React re-renders per frame)
  useEffect(() => {
    let mounted = true;

    const loop = (now: number) => {
      if (!mounted) return;
      rafRef.current = requestAnimationFrame(loop);

      const tState = useTrackingStore.getState();
      const wState = useWorkspaceStore.getState();
      const recognizer = recognizerRef.current;
      const tracker = trackerRef.current;
      const video = hiddenVideoRef.current;

      // FPS counter
      fpsCounterRef.current.frames++;
      const dtFps = now - fpsCounterRef.current.lastCheck;
      if (dtFps >= 450) {
        fpsCounterRef.current.fps = Math.round(
          (fpsCounterRef.current.frames * 1000) / dtFps
        );
        fpsCounterRef.current.frames = 0;
        fpsCounterRef.current.lastCheck = now;
      }

      if (!recognizer) return;

      let hands = [] as ReturnType<typeof synthesizeDemoHands>;
      let demoOverride = null;

      if (tState.demoMode) {
        hands = synthesizeDemoHands({
          cursorX: liveTrackingRef.demoCursorX,
          cursorY: liveTrackingRef.demoCursorY,
          pose: liveTrackingRef.demoPose,
          spread: liveTrackingRef.demoSpread,
          angleRad: liveTrackingRef.demoAngleRad,
          pointerDown: liveTrackingRef.demoPointerDown,
        });
        demoOverride = liveTrackingRef.demoPose;
      } else if (
        tState.cameraStatus === 'connected' &&
        tracker?.isReady() &&
        video &&
        video.readyState >= 2
      ) {
        const res = tracker.detect(video, now, tState.settings.mirrorCamera);
        hands = res.hands;
        if (res.trackingLost && tState.trackingStatus === 'active') {
          tState.setTrackingStatus('lost');
        } else if (!res.trackingLost && hands.length > 0 && tState.trackingStatus === 'lost') {
          tState.setTrackingStatus('active');
        }
      } else {
        liveTrackingRef.latestFrame = null;
        return;
      }

      const frame = recognizer.recognize(
        hands,
        {
          drawingModeActive: wState.drawing.active,
          selectedCount: wState.selectedIds.length,
          smoothingFactor: tState.settings.smoothingFactor,
          pinchThreshold: tState.settings.pinchThreshold,
          enableSplitMergeGestures: tState.settings.enableSplitMergeGestures ?? true,
          demoOverrideGesture: demoOverride,
        },
        now
      );

      liveTrackingRef.latestFrame = frame;

      // Dispatch impulse actions immediately
      if (frame.fistConfirmed && wState.selectedIds.length > 0) {
        wState.deleteSelected();
      }
      if (frame.splitTriggered && wState.selectedIds.length > 0) {
        const fxPos = frame.twoHandCenter ?? { x: 0.5, y: 0.5 };
        const primary =
          wState.selectedIds.length === 1
            ? wState.objects.find((o) => o.id === wState.selectedIds[0])
            : null;
        if (primary && primary.space === '3D' && primary.kind !== 'group') {
          const curMode = primary.dissection?.mode ?? 'none';
          const nextMode: DissectionMode =
            curMode === 'none' ? 'bisect' : curMode === 'bisect' ? 'blueprint' : 'layerPeel';
          wState.setObjectDissection(primary.id, { mode: nextMode }, true);
          hologramAudio.playSplit();
          wState.triggerEffect({
            type: 'split',
            x: fxPos.x,
            y: fxPos.y,
            color: '#00E5FF',
            label: DISSECTION_MODE_META[nextMode].label.toUpperCase(),
          });
        } else {
          wState.splitSelected(fxPos);
        }
      }
      if (frame.mergeTriggered && wState.selectedIds.length >= 1) {
        wState.mergeSelected(frame.twoHandCenter ?? { x: 0.5, y: 0.5 });
      }
      if (frame.triggeredAction) {
        const fxPos = frame.primaryCursor ?? { x: 0.5, y: 0.5 };
        const objects3D = wState.objects.filter((o) => o.space === '3D' && o.parentId === null);
        const primarySelected =
          wState.selectedIds.length > 0
            ? wState.objects.find((o) => o.id === wState.selectedIds[0]) ?? null
            : null;
        const trainTarget =
          (primarySelected?.kind === 'bulletTrain' ? primarySelected : null) ??
          objects3D.find((o) => o.kind === 'bulletTrain') ??
          null;

        if (frame.triggeredAction === 'TOGGLE_RUN') {
          if (trainTarget) {
            const cur = { ...DEFAULT_TRAIN_STATE, ...(trainTarget.trainState ?? {}) };
            const nextRunning = !cur.running;
            wState.updateObject(trainTarget.id, {
              trainState: { ...cur, running: nextRunning },
            });
            if (!wState.selectedIds.includes(trainTarget.id)) {
              wState.selectIds([trainTarget.id]);
            }
            hologramAudio.playSelect();
            wState.triggerEffect({
              type: 'select',
              x: fxPos.x,
              y: fxPos.y,
              color: nextRunning ? '#10B981' : '#F59E0B',
              label: nextRunning ? 'TÀU CHẠY' : 'DỪNG TÀU',
            });
          } else {
            const fallback = primarySelected ?? objects3D[objects3D.length - 1] ?? null;
            if (fallback && !fallback.locked) {
              wState.updateObject(fallback.id, {
                rotation: {
                  ...fallback.rotation,
                  y: Number(((fallback.rotation.y + 45) % 360).toFixed(1)),
                },
              });
              hologramAudio.playSelect();
              wState.triggerEffect({
                type: 'select',
                x: fxPos.x,
                y: fxPos.y,
                color: '#00E5FF',
                label: 'XOAY +45°',
              });
            }
          }
        } else if (frame.triggeredAction === 'CYCLE_SPEED') {
          if (trainTarget) {
            const cur = { ...DEFAULT_TRAIN_STATE, ...(trainTarget.trainState ?? {}) };
            const nextSpeed = (cur.speedLevel === 1 ? 2 : cur.speedLevel === 2 ? 3 : 1) as 1 | 2 | 3;
            wState.updateObject(trainTarget.id, {
              trainState: { ...cur, running: true, speedLevel: nextSpeed },
            });
            if (!wState.selectedIds.includes(trainTarget.id)) {
              wState.selectIds([trainTarget.id]);
            }
            hologramAudio.playCreate();
            wState.triggerEffect({
              type: 'select',
              x: fxPos.x,
              y: fxPos.y,
              color: '#00E5FF',
              label: `${TRAIN_SPEED_KMH[nextSpeed]} KM/H`,
            });
          }
        } else if (frame.triggeredAction === 'TOGGLE_DOORS') {
          if (trainTarget) {
            const cur = { ...DEFAULT_TRAIN_STATE, ...(trainTarget.trainState ?? {}) };
            const nextDoors = !cur.doorsOpen;
            wState.updateObject(trainTarget.id, {
              trainState: { ...cur, doorsOpen: nextDoors },
            });
            if (!wState.selectedIds.includes(trainTarget.id)) {
              wState.selectIds([trainTarget.id]);
            }
            hologramAudio.playPinch();
            wState.triggerEffect({
              type: 'select',
              x: fxPos.x,
              y: fxPos.y,
              color: '#38BDF8',
              label: nextDoors ? 'MỞ CỬA TÀU' : 'ĐÓNG CỬA TÀU',
            });
          }
        } else if (frame.triggeredAction === 'TOGGLE_EXPLODE') {
          const target =
            (primarySelected && primarySelected.space === '3D' && primarySelected.kind !== 'group'
              ? primarySelected
              : null) ??
            trainTarget ??
            objects3D.find((o) => o.kind !== 'group') ??
            null;
          if (target) {
            const cycle: DissectionMode[] = [
              'none',
              'bisect',
              'layerPeel',
              'blueprint',
              'xray',
            ];
            const curMode = target.dissection?.mode ?? DEFAULT_DISSECTION_STATE.mode;
            const nextIdx = (cycle.indexOf(curMode) + 1) % cycle.length;
            const nextMode = cycle[nextIdx];
            wState.setObjectDissection(target.id, { mode: nextMode }, true);
            if (!wState.selectedIds.includes(target.id)) {
              wState.selectIds([target.id]);
            }
            if (nextMode === 'none') {
              hologramAudio.playMerge();
            } else {
              hologramAudio.playSplit();
            }
            wState.triggerEffect({
              type: nextMode === 'none' ? 'merge' : 'split',
              x: fxPos.x,
              y: fxPos.y,
              color: nextMode === 'xray' ? '#38BDF8' : '#00E5FF',
              label: DISSECTION_MODE_META[nextMode].label.toUpperCase(),
            });
          }
        }
      }

      // Broadcast frame to active 2D/3D canvas subscribers
      frameListeners.forEach((fn) => fn(frame));

      // Throttle HUD telemetry store updates to ~12Hz to keep React crisp
      if (now - lastTelemetrySyncRef.current >= 80) {
        lastTelemetrySyncRef.current = now;
        const leftHand = hands.some((h) => h.handedness === 'Left');
        const rightHand = hands.some((h) => h.handedness === 'Right');
        tState.updateTelemetry({
          fps: fpsCounterRef.current.fps,
          gesture: frame.gesture,
          confidence: frame.confidence,
          leftHand,
          rightHand,
          fistHoldProgress: frame.fistHoldProgress,
          cursor: frame.primaryCursor,
        });
        if (wState.effects.length > 0) {
          wState.pruneEffects(now);
        }
      }
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      mounted = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return {
    startWebcam,
    stopWebcam,
    startDemoMode,
  };
}
