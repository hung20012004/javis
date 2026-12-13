import type {
  GestureActionImpulse,
  GestureFrame,
  GestureType,
  HandData,
} from '../../types/gesture';
import {
  angleBetween2D,
  clamp,
  dist2D,
  lerp,
  normalizeAngleDeltaRad,
  radToDeg,
} from '../../utils/math';

export interface RecognizerContext {
  drawingModeActive: boolean;
  selectedCount: number;
  smoothingFactor: number; // 0.15..0.85
  pinchThreshold: number; // user slider 0.04..0.11 (mapped to scale-invariant ratio)
  enableSplitMergeGestures?: boolean;
  demoOverrideGesture?: GestureType | null;
}

const ACTION_HOLD_DURATION_MS = 480;
const ACTION_COOLDOWN_MS = 1250;
const SPLIT_MERGE_COOLDOWN_MS = 1800;

const ACTION_GESTURE_META: Partial<
  Record<GestureType, { action: GestureActionImpulse; label: string }>
> = {
  VICTORY: { action: 'TOGGLE_RUN', label: 'CHẠY / DỪNG TÀU' },
  THUMBS_UP: { action: 'CYCLE_SPEED', label: 'ĐỔI TỐC ĐỘ' },
  THREE_FINGERS: { action: 'TOGGLE_DOORS', label: 'CỬA & CẦN ĐIỆN' },
  ROCK: { action: 'TOGGLE_EXPLODE', label: 'BÓC TÁCH LỚP' },
};

export class GestureRecognizer {
  private smoothPrimary: { x: number; y: number } | null = null;
  private smoothSecondary: { x: number; y: number } | null = null;

  // Schmitt-trigger hysteresis states for scale-invariant pinch
  private primaryPinching = false;
  private secondaryPinching = false;

  // Debounce buffers
  private candidateGesture: GestureType = 'NONE';
  private candidateFrames = 0;
  private stableGesture: GestureType = 'NONE';

  // Two-hand tracking baselines + dominant-intent axis lock (prevents Zoom/Rotate jitter!)
  private prevTwoHandDist: number | null = null;
  private prevTwoHandAngle: number | null = null;
  private prevTwoHandCenter: { x: number; y: number } | null = null;
  private twoHandStartDist: number | null = null;
  private twoHandCumScale = 0;
  private twoHandCumRotDeg = 0;
  private twoHandAxisLock: 'NONE' | 'ZOOM' | 'ROTATE' = 'NONE';
  private recentDistHistory: { t: number; d: number }[] = [];

  // Cooldowns, dedicated 1-hand fist-spin palm tracker & hold timers
  private smoothFistPalm: { x: number; y: number } | null = null;
  private prevFistPalm: { x: number; y: number } | null = null;
  private lastFistActiveMs = -9999;
  private actionHoldGesture: GestureType | null = null;
  private actionHoldStart: number | null = null;
  private lastActionTrigger = 0;
  private lastSplitTime = 0;
  private lastMergeTime = 0;

  public reset(): void {
    this.smoothPrimary = null;
    this.smoothSecondary = null;
    this.primaryPinching = false;
    this.secondaryPinching = false;
    this.candidateGesture = 'NONE';
    this.candidateFrames = 0;
    this.stableGesture = 'NONE';
    this.resetTwoHandBaselines();
    this.smoothFistPalm = null;
    this.prevFistPalm = null;
    this.lastFistActiveMs = -9999;
    this.actionHoldGesture = null;
    this.actionHoldStart = null;
  }

  private resetTwoHandBaselines(): void {
    this.prevTwoHandDist = null;
    this.prevTwoHandAngle = null;
    this.prevTwoHandCenter = null;
    this.twoHandStartDist = null;
    this.twoHandCumScale = 0;
    this.twoHandCumRotDeg = 0;
    this.twoHandAxisLock = 'NONE';
    this.recentDistHistory = [];
  }

  /**
   * Distance-independent pinch evaluation with Schmitt-trigger hysteresis so pinching
   * works reliably whether your hand is close or far from the webcam with zero flicker.
   */
  private evalPinchState(
    hand: HandData,
    wasPinching: boolean,
    pinchThresholdSetting: number,
    timestampMs: number,
    isPrimary: boolean
  ): boolean {
    // Map legacy threshold (~0.065) to normalized pinchRatio (~0.36 enter, ~0.50 exit)
    const enterRatio = clamp(pinchThresholdSetting * 5.6, 0.26, 0.48);
    const exitRatio = enterRatio * 1.42;

    // Grace period after releasing a FIST so uncurling fingers NEVER accidentally grabs/flings via PINCH!
    if (isPrimary && !wasPinching && timestampMs - this.lastFistActiveMs < 340) {
      return false;
    }

    const f = hand.extendedFingers;
    const otherExtended = [f.middle, f.ring, f.pinky].filter(Boolean).length;

    // A tight fist (all 4 fingers curled) should NEVER accidentally trigger pinch
    const indexToPalmRatio =
      dist2D(hand.indexTip.x, hand.indexTip.y, hand.palmCenter.x, hand.palmCenter.y) /
      Math.max(0.03, hand.palmSize);
    const looksLikeFist = !f.index && !f.middle && !f.ring && !f.pinky && !hand.thumbUp;
    if (looksLikeFist && !wasPinching && (indexToPalmRatio < 0.78 || hand.pinchRatio > enterRatio * 0.58)) {
      return false;
    }

    // If holding a clear 2-finger / 3-finger / Rock sign, do not accidentally enter pinch
    if (!wasPinching && f.index && otherExtended >= 1 && hand.pinchRatio > enterRatio * 0.85) {
      return false;
    }

    return wasPinching ? hand.pinchRatio < exitRatio : hand.pinchRatio < enterRatio;
  }

  /**
   * Adaptive One-Euro-style velocity smoothing: steady micro-damping when aiming slowly,
   * crisp zero-lag responsiveness when moving quickly.
   */
  private smoothPoint(
    prev: { x: number; y: number } | null,
    rawX: number,
    rawY: number,
    baseAlpha: number
  ): { x: number; y: number } {
    if (!prev) return { x: rawX, y: rawY };
    const speed = dist2D(prev.x, prev.y, rawX, rawY);
    const adaptiveAlpha = clamp(
      baseAlpha * (0.42 + clamp(speed * 14, 0, 1.15)),
      0.12,
      0.92
    );
    return {
      x: lerp(prev.x, rawX, adaptiveAlpha),
      y: lerp(prev.y, rawY, adaptiveAlpha),
    };
  }

  private classifySingleHand(
    hand: HandData,
    isPinch: boolean,
    ctx: RecognizerContext
  ): GestureType {
    const f = hand.extendedFingers;
    const extendedCount = [f.index, f.middle, f.ring, f.pinky].filter(Boolean).length;

    if (ctx.drawingModeActive) {
      if (isPinch || (f.index && !f.middle && !f.ring && !f.pinky)) {
        return 'DRAW';
      }
      if (extendedCount >= 4) return 'OPEN_PALM';
    }

    if (isPinch) return 'PINCH';

    // 1. Thumbs Up (👍): thumb pointing up, all 4 main fingers curled -> Cycle speed
    if (hand.thumbUp && extendedCount === 0) {
      return 'THUMBS_UP';
    }

    // 2. Tight Fist (✊): all 4 main fingers curled, thumb NOT raised -> Hold to delete
    if (extendedCount === 0 && !hand.thumbUp) {
      return 'FIST';
    }

    // 3. Rock Sign (🤘): Index + Pinky up, Middle + Ring curled -> Toggle Exploded View
    if (f.index && !f.middle && !f.ring && f.pinky) {
      return 'ROCK';
    }

    // 4. Victory / Peace (✌️): Index + Middle up, Ring + Pinky curled -> Start / Stop Train
    if (f.index && f.middle && !f.ring && !f.pinky) {
      return 'VICTORY';
    }

    // 5. Three Fingers (3️⃣): Index + Middle + Ring up, Pinky curled -> Toggle Doors & Pantograph
    if (f.index && f.middle && f.ring && !f.pinky) {
      return 'THREE_FINGERS';
    }

    // 6. Point (☝️): Index only extended -> Target / Hover select
    if (f.index && !f.middle && !f.ring && !f.pinky) {
      return 'POINT';
    }

    // 7. Open Palm (🖐️): 4 fingers open -> Neutral safe release
    return 'OPEN_PALM';
  }

  public recognize(
    hands: HandData[],
    ctx: RecognizerContext,
    timestampMs: number
  ): GestureFrame {
    const baseAlpha = clamp(ctx.smoothingFactor, 0.15, 0.85);

    if (hands.length === 0) {
      this.resetTwoHandBaselines();
      this.primaryPinching = false;
      this.secondaryPinching = false;
      this.smoothFistPalm = null;
      this.prevFistPalm = null;
      this.actionHoldGesture = null;
      this.actionHoldStart = null;
      this.stableGesture = 'NONE';
      return {
        gesture: 'NONE',
        confidence: 0,
        primaryCursor: null,
        secondaryCursor: null,
        hands: [],
        twoHandDistance: null,
        twoHandAngle: null,
        twoHandCenter: null,
        scaleFactor: 1,
        rotationDeltaDeg: 0,
        panDelta: { x: 0, y: 0 },
        handRotateDelta: { x: 0, y: 0 },
        fistHoldProgress: 0,
        fistConfirmed: false,
        actionHoldProgress: 0,
        actionHoldLabel: null,
        triggeredAction: null,
        splitTriggered: false,
        mergeTriggered: false,
        timestamp: timestampMs,
      };
    }

    // Prefer Right hand as primary cursor when 2 hands exist
    const sorted = [...hands].sort((a, b) =>
      a.handedness === 'Right' ? -1 : b.handedness === 'Right' ? 1 : 0
    );
    const primary = sorted[0];
    const secondary = sorted[1] ?? null;

    this.primaryPinching = this.evalPinchState(
      primary,
      this.primaryPinching,
      ctx.pinchThreshold,
      timestampMs,
      true
    );
    this.secondaryPinching = secondary
      ? this.evalPinchState(secondary, this.secondaryPinching, ctx.pinchThreshold, timestampMs, false)
      : false;

    // Anchor cursor at thumb-index midpoint during pinch, palmCenter during fist (rock-steady 1-hand spin!), or index tip otherwise
    const primaryIsClosedFist =
      !this.primaryPinching &&
      !primary.extendedFingers.index &&
      !primary.extendedFingers.middle &&
      !primary.extendedFingers.ring &&
      !primary.extendedFingers.pinky &&
      !primary.thumbUp;

    const rawPrimaryX = this.primaryPinching
      ? (primary.indexTip.x + primary.thumbTip.x) * 0.5
      : primaryIsClosedFist
      ? primary.palmCenter.x
      : primary.indexTip.x;
    const rawPrimaryY = this.primaryPinching
      ? (primary.indexTip.y + primary.thumbTip.y) * 0.5
      : primaryIsClosedFist
      ? primary.palmCenter.y
      : primary.indexTip.y;
    this.smoothPrimary = this.smoothPoint(
      this.smoothPrimary,
      rawPrimaryX,
      rawPrimaryY,
      baseAlpha
    );

    if (secondary) {
      const rawSecX = this.secondaryPinching
        ? (secondary.indexTip.x + secondary.thumbTip.x) * 0.5
        : secondary.indexTip.x;
      const rawSecY = this.secondaryPinching
        ? (secondary.indexTip.y + secondary.thumbTip.y) * 0.5
        : secondary.indexTip.y;
      this.smoothSecondary = this.smoothPoint(
        this.smoothSecondary,
        rawSecX,
        rawSecY,
        baseAlpha
      );
    } else {
      this.smoothSecondary = null;
    }

    let rawGesture: GestureType = 'NONE';
    let twoHandDistance: number | null = null;
    let twoHandAngle: number | null = null;
    let twoHandCenter: { x: number; y: number } | null = null;
    let scaleFactor = 1;
    let rotationDeltaDeg = 0;
    let panDelta = { x: 0, y: 0 };
    let splitTriggered = false;
    let mergeTriggered = false;

    const avgConfidence =
      hands.reduce((acc, h) => acc + h.score, 0) / hands.length;

    // Two-hand gesture processing
    if (secondary && this.smoothPrimary && this.smoothSecondary) {
      twoHandDistance = dist2D(
        this.smoothPrimary.x,
        this.smoothPrimary.y,
        this.smoothSecondary.x,
        this.smoothSecondary.y
      );
      twoHandAngle = angleBetween2D(
        this.smoothSecondary.x,
        this.smoothSecondary.y,
        this.smoothPrimary.x,
        this.smoothPrimary.y
      );
      twoHandCenter = {
        x: (this.smoothPrimary.x + this.smoothSecondary.x) * 0.5,
        y: (this.smoothPrimary.y + this.smoothSecondary.y) * 0.5,
      };

      if (this.twoHandStartDist === null) {
        this.twoHandStartDist = twoHandDistance;
      }

      const pPinch = this.primaryPinching;
      const sPinch = this.secondaryPinching;
      const pExtCount = [
        primary.extendedFingers.index,
        primary.extendedFingers.middle,
        primary.extendedFingers.ring,
        primary.extendedFingers.pinky,
      ].filter(Boolean).length;
      const sExtCount = [
        secondary.extendedFingers.index,
        secondary.extendedFingers.middle,
        secondary.extendedFingers.ring,
        secondary.extendedFingers.pinky,
      ].filter(Boolean).length;

      const pFist = !pPinch && pExtCount === 0 && !primary.thumbUp;
      const sFist = !sPinch && sExtCount === 0 && !secondary.thumbUp;
      const bothPinch = pPinch && sPinch;
      const bothFist = pFist && sFist;

      if (ctx.demoOverrideGesture) {
        this.recentDistHistory.push({ t: timestampMs, d: twoHandDistance });
        this.recentDistHistory = this.recentDistHistory.filter(
          (entry) => timestampMs - entry.t <= 360
        );
        const demoDistVelocity =
          this.recentDistHistory.length >= 2
            ? (twoHandDistance - this.recentDistHistory[0].d) /
              Math.max(0.05, (timestampMs - this.recentDistHistory[0].t) / 1000)
            : 0;

        if (this.prevTwoHandDist !== null && this.prevTwoHandDist > 0.02) {
          const rawScale = twoHandDistance / this.prevTwoHandDist;
          if (Math.abs(rawScale - 1) > 0.004) {
            scaleFactor = clamp(rawScale, 0.88, 1.14);
          }
        }
        if (this.prevTwoHandAngle !== null) {
          const dRad = normalizeAngleDeltaRad(twoHandAngle - this.prevTwoHandAngle);
          if (Math.abs(dRad) > 0.006) {
            rotationDeltaDeg = clamp(radToDeg(dRad), -15, 15);
          }
        }
        if (this.prevTwoHandCenter !== null) {
          panDelta = {
            x: twoHandCenter.x - this.prevTwoHandCenter.x,
            y: twoHandCenter.y - this.prevTwoHandCenter.y,
          };
        }

        rawGesture = ctx.demoOverrideGesture;
        if (
          rawGesture === 'SPLIT' &&
          ctx.selectedCount >= 1 &&
          twoHandDistance > 0.34 &&
          demoDistVelocity > 0.25 &&
          timestampMs - this.lastSplitTime > SPLIT_MERGE_COOLDOWN_MS
        ) {
          splitTriggered = true;
          this.lastSplitTime = timestampMs;
          this.recentDistHistory = [];
        } else if (
          rawGesture === 'MERGE' &&
          ctx.selectedCount >= 2 &&
          twoHandDistance < 0.17 &&
          demoDistVelocity < -0.2 &&
          timestampMs - this.lastMergeTime > SPLIT_MERGE_COOLDOWN_MS
        ) {
          mergeTriggered = true;
          this.lastMergeTime = timestampMs;
          this.recentDistHistory = [];
        }

        this.prevTwoHandDist = twoHandDistance;
        this.prevTwoHandAngle = twoHandAngle;
        this.prevTwoHandCenter = twoHandCenter;
      } else if (bothFist) {
        // Both fists -> Smooth workspace pan / 3D camera orbit
        if (this.prevTwoHandCenter !== null) {
          const dx = twoHandCenter.x - this.prevTwoHandCenter.x;
          const dy = twoHandCenter.y - this.prevTwoHandCenter.y;
          // Deadzone against micro-jitter
          panDelta = {
            x: Math.abs(dx) > 0.0012 ? dx : 0,
            y: Math.abs(dy) > 0.0012 ? dy : 0,
          };
        }
        rawGesture = 'TWO_HAND_MOVE';
        this.prevTwoHandCenter = twoHandCenter;
        this.prevTwoHandDist = null;
        this.prevTwoHandAngle = null;
        this.twoHandAxisLock = 'NONE';
        this.recentDistHistory = [];
      } else if (bothPinch) {
        // Both hands pinching -> Dominant-intent locked Zoom OR Rotate (plus strict Split/Merge)
        this.recentDistHistory.push({ t: timestampMs, d: twoHandDistance });
        this.recentDistHistory = this.recentDistHistory.filter(
          (entry) => timestampMs - entry.t <= 420
        );

        let frameScale = 1;
        let frameRotDeg = 0;

        if (this.prevTwoHandDist !== null && this.prevTwoHandDist > 0.025) {
          const rawScale = twoHandDistance / this.prevTwoHandDist;
          if (Math.abs(rawScale - 1) > 0.005) {
            frameScale = clamp(rawScale, 0.9, 1.12);
            this.twoHandCumScale += Math.abs(Math.log(frameScale));
          }
        }
        if (this.prevTwoHandAngle !== null) {
          const dRad = normalizeAngleDeltaRad(twoHandAngle - this.prevTwoHandAngle);
          const deg = radToDeg(dRad);
          if (Math.abs(deg) > 0.45) {
            frameRotDeg = clamp(deg, -12, 12);
            this.twoHandCumRotDeg += Math.abs(frameRotDeg);
          }
        }

        // Lock dominant intent smoothly once user moves clearly along Zoom or Rotate
        if (this.twoHandAxisLock === 'NONE') {
          if (this.twoHandCumRotDeg > 7.5 && this.twoHandCumScale < 0.06) {
            this.twoHandAxisLock = 'ROTATE';
          } else if (this.twoHandCumScale > 0.055 && this.twoHandCumRotDeg < 9) {
            this.twoHandAxisLock = 'ZOOM';
          }
        }

        // Strict intentional-snap Split / Merge detection
        const oldest = this.recentDistHistory[0];
        const historySpanSec = oldest ? (timestampMs - oldest.t) / 1000 : 0;
        const startDist = oldest ? oldest.d : twoHandDistance;
        const netDelta = twoHandDistance - startDist;
        const distVelocity = historySpanSec >= 0.11 ? netDelta / historySpanSec : 0;
        const splitMergeAllowed =
          ctx.enableSplitMergeGestures !== false &&
          this.recentDistHistory.length >= 4 &&
          historySpanSec >= 0.11;

        if (
          splitMergeAllowed &&
          ctx.selectedCount >= 1 &&
          startDist < 0.34 &&
          twoHandDistance >= 0.54 &&
          netDelta >= 0.28 &&
          distVelocity >= 1.25 &&
          timestampMs - this.lastSplitTime > SPLIT_MERGE_COOLDOWN_MS
        ) {
          rawGesture = 'SPLIT';
          splitTriggered = true;
          this.lastSplitTime = timestampMs;
          this.recentDistHistory = [];
        } else if (
          splitMergeAllowed &&
          ctx.selectedCount >= 2 &&
          startDist > 0.30 &&
          twoHandDistance <= 0.11 &&
          netDelta <= -0.26 &&
          distVelocity <= -1.1
          && timestampMs - this.lastMergeTime > SPLIT_MERGE_COOLDOWN_MS
        ) {
          rawGesture = 'MERGE';
          mergeTriggered = true;
          this.lastMergeTime = timestampMs;
          this.recentDistHistory = [];
        } else if (
          this.twoHandAxisLock === 'ROTATE' ||
          (this.twoHandAxisLock === 'NONE' && Math.abs(frameRotDeg) > 1.5 && Math.abs(frameScale - 1) < 0.025)
        ) {
          rawGesture = 'TWO_HAND_ROTATE';
          rotationDeltaDeg = frameRotDeg;
          scaleFactor = 1; // Suppress zoom jitter while rotating!
        } else {
          rawGesture = 'TWO_HAND_ZOOM';
          scaleFactor = frameScale;
          rotationDeltaDeg = 0; // Suppress rotation jitter while zooming!
        }

        this.prevTwoHandDist = twoHandDistance;
        this.prevTwoHandAngle = twoHandAngle;
        this.prevTwoHandCenter = null;
      } else {
        // Clutch released -> allow clean single-hand gesture on primary hand while secondary hand rests open!
        this.resetTwoHandBaselines();
        if (sExtCount >= 3 || !sPinch) {
          rawGesture = this.classifySingleHand(primary, pPinch, ctx);
        } else {
          rawGesture = 'OPEN_PALM';
        }
      }

    } else {
      // Single-hand mode
      this.resetTwoHandBaselines();
      rawGesture = ctx.demoOverrideGesture
        ? ctx.demoOverrideGesture
        : this.classifySingleHand(primary, this.primaryPinching, ctx);
    }

    // Instant clutch release when opening palm from FIST/PINCH (zero post-release drift/fling!)
    const isInstantRelease =
      (this.stableGesture === 'FIST' || this.stableGesture === 'PINCH') &&
      rawGesture === 'OPEN_PALM';
    const requiredFrames =
      ctx.demoOverrideGesture || splitTriggered || mergeTriggered || isInstantRelease
        ? 1
        : rawGesture === 'FIST'
        ? 3
        : 4;

    if (rawGesture === this.candidateGesture) {
      this.candidateFrames++;
    } else {
      this.candidateGesture = rawGesture;
      this.candidateFrames = 1;
    }

    if (this.candidateFrames >= requiredFrames) {
      this.stableGesture = this.candidateGesture;
    }

    // Track dedicated palmCenter for 1-hand FIST rotation (completely decoupled from indexTip so releasing NEVER teleports!)
    this.smoothFistPalm = this.smoothPoint(
      this.smoothFistPalm,
      primary.palmCenter.x,
      primary.palmCenter.y,
      baseAlpha
    );

    // Effortless 1-Hand FIST Drag -> ONLY rotate while BOTH stableGesture AND rawGesture are FIST!
    // The exact millisecond ANY finger begins to open, rotation freezes cleanly to 0 (zero fling!).
    let handRotateDelta = { x: 0, y: 0 };
    if (this.stableGesture === 'FIST') {
      this.lastFistActiveMs = timestampMs;
    }
    if (this.stableGesture === 'FIST' && rawGesture === 'FIST' && this.smoothFistPalm) {
      if (this.prevFistPalm !== null) {
        const dx = this.smoothFistPalm.x - this.prevFistPalm.x;
        const dy = this.smoothFistPalm.y - this.prevFistPalm.y;
        // Reject impossible single-frame teleport spikes (> 0.11)
        const jumpMag = Math.hypot(dx, dy);
        if (jumpMag < 0.11) {
          handRotateDelta = {
            x: Math.abs(dx) > 0.0014 ? clamp(dx, -0.055, 0.055) : 0,
            y: Math.abs(dy) > 0.0014 ? clamp(dy, -0.055, 0.055) : 0,
          };
        }
      }
      this.prevFistPalm = { ...this.smoothFistPalm };
    } else {
      this.prevFistPalm = null;
    }

    const fistHoldProgress = 0;
    const fistConfirmed = false;

    // Action gesture hold-to-confirm (VICTORY / THUMBS_UP / THREE_FINGERS / ROCK)
    let actionHoldProgress = 0;
    let actionHoldLabel: string | null = null;
    let triggeredAction: GestureActionImpulse | null = null;

    const actionMeta = ACTION_GESTURE_META[this.stableGesture];
    if (actionMeta && timestampMs - this.lastActionTrigger > ACTION_COOLDOWN_MS) {
      if (this.actionHoldGesture !== this.stableGesture || this.actionHoldStart === null) {
        this.actionHoldGesture = this.stableGesture;
        this.actionHoldStart = timestampMs;
      }
      const elapsed = timestampMs - this.actionHoldStart;
      actionHoldProgress = clamp(elapsed / ACTION_HOLD_DURATION_MS, 0, 1);
      actionHoldLabel = actionMeta.label;
      if (actionHoldProgress >= 1) {
        triggeredAction = actionMeta.action;
        this.lastActionTrigger = timestampMs;
        this.actionHoldGesture = null;
        this.actionHoldStart = null;
        actionHoldProgress = 0;
      }
    } else if (!actionMeta) {
      this.actionHoldGesture = null;
      this.actionHoldStart = null;
    }

    return {
      gesture: this.stableGesture,
      confidence: avgConfidence,
      primaryCursor: this.smoothPrimary ? { ...this.smoothPrimary } : null,
      secondaryCursor: this.smoothSecondary ? { ...this.smoothSecondary } : null,
      hands: sorted,
      twoHandDistance,
      twoHandAngle,
      twoHandCenter,
      scaleFactor,
      rotationDeltaDeg,
      panDelta,
      handRotateDelta,
      fistHoldProgress,
      fistConfirmed,
      actionHoldProgress,
      actionHoldLabel,
      triggeredAction,
      splitTriggered,
      mergeTriggered,
      timestamp: timestampMs,
    };
  }
}
