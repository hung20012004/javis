import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type {
  ExtendedFingers,
  GestureType,
  HandData,
  HandLandmark,
} from '../../types/gesture';
import { dist2D } from '../../utils/math';

export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16], // Ring
  [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
  [0, 17],                               // Palm base
];

function vecDot2D(
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const lenA = Math.hypot(ax, ay);
  const lenB = Math.hypot(bx, by);
  if (lenA < 1e-5 || lenB < 1e-5) return 0;
  return (ax * bx + ay * by) / (lenA * lenB);
}

/**
 * Robust scale- and tilt-invariant finger extension detector combining joint straightening
 * (dot-product between MCP->PIP and PIP->TIP) with radial wrist-distance ratio.
 */
function computeExtendedFingers(lm: HandLandmark[]): {
  extended: ExtendedFingers;
  palmSize: number;
  thumbUp: boolean;
} {
  const wrist = lm[0];
  const palmSize = Math.max(0.045, dist2D(wrist.x, wrist.y, lm[9].x, lm[9].y));

  // Thumb: extended away from palm & pinky base
  const thumbSpread = dist2D(lm[4].x, lm[4].y, lm[5].x, lm[5].y) / palmSize;
  const thumbOut =
    dist2D(lm[4].x, lm[4].y, lm[17].x, lm[17].y) >
    dist2D(lm[3].x, lm[3].y, lm[17].x, lm[17].y) + palmSize * 0.09;
  const thumbStraight =
    vecDot2D(lm[3].x - lm[2].x, lm[3].y - lm[2].y, lm[4].x - lm[3].x, lm[4].y - lm[3].y) > 0.35;
  const thumbExtended = thumbOut && thumbSpread > 0.46 && thumbStraight;

  // Clear thumbs-up check: thumb tip distinctly above thumb MCP & index MCP
  const thumbUp =
    thumbExtended &&
    lm[4].y < lm[2].y - palmSize * 0.28 &&
    lm[4].y < lm[5].y - palmSize * 0.18;

  // Main fingers: require BOTH straight joint alignment AND tip clearly beyond PIP from wrist
  const isFingerExtended = (mcpIdx: number, pipIdx: number, dipIdx: number, tipIdx: number) => {
    const tipToWrist = dist2D(lm[tipIdx].x, lm[tipIdx].y, wrist.x, wrist.y);
    const pipToWrist = dist2D(lm[pipIdx].x, lm[pipIdx].y, wrist.x, wrist.y);
    const dipToWrist = dist2D(lm[dipIdx].x, lm[dipIdx].y, wrist.x, wrist.y);

    const align1 = vecDot2D(
      lm[pipIdx].x - lm[mcpIdx].x,
      lm[pipIdx].y - lm[mcpIdx].y,
      lm[tipIdx].x - lm[pipIdx].x,
      lm[tipIdx].y - lm[pipIdx].y
    );

    return tipToWrist > pipToWrist * 1.08 && tipToWrist >= dipToWrist * 0.96 && align1 > 0.32;
  };

  return {
    palmSize,
    thumbUp,
    extended: {
      thumb: thumbExtended,
      index: isFingerExtended(5, 6, 7, 8),
      middle: isFingerExtended(9, 10, 11, 12),
      ring: isFingerExtended(13, 14, 15, 16),
      pinky: isFingerExtended(17, 18, 19, 20),
    },
  };
}

function buildHandData(
  rawLandmarks: HandLandmark[],
  handedness: 'Left' | 'Right',
  score: number,
  mirror: boolean
): HandData {
  const landmarks: HandLandmark[] = rawLandmarks.map((pt) => ({
    x: mirror ? 1 - pt.x : pt.x,
    y: pt.y,
    z: pt.z,
  }));

  const indexTip = landmarks[8];
  const thumbTip = landmarks[4];
  const palmCenter: HandLandmark = {
    x: (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5,
    y: (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5,
    z: (landmarks[0].z + landmarks[9].z) / 2,
  };
  const pinchDistance = dist2D(thumbTip.x, thumbTip.y, indexTip.x, indexTip.y);
  const { extended, palmSize, thumbUp } = computeExtendedFingers(landmarks);
  const pinchRatio = pinchDistance / palmSize;

  return {
    handedness,
    score,
    landmarks,
    indexTip,
    thumbTip,
    palmCenter,
    palmSize,
    pinchDistance,
    pinchRatio,
    thumbUp,
    extendedFingers: extended,
  };
}

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private initializing = false;
  private lastVideoTime = -1;
  private consecutiveEmptyFrames = 0;

  public async initialize(): Promise<void> {
    if (this.landmarker || this.initializing) return;
    this.initializing = true;
    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
      );
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.55,
      });
    } catch {
      // Fallback to CPU delegate if GPU delegate fails
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
      );
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
    } finally {
      this.initializing = false;
    }
  }

  public isReady(): boolean {
    return this.landmarker !== null;
  }

  public detect(
    video: HTMLVideoElement,
    timestampMs: number,
    mirror: boolean
  ): { hands: HandData[]; trackingLost: boolean } {
    if (!this.landmarker || video.readyState < 2 || video.videoWidth === 0) {
      return { hands: [], trackingLost: false };
    }

    if (video.currentTime === this.lastVideoTime) {
      return { hands: [], trackingLost: false };
    }
    this.lastVideoTime = video.currentTime;

    try {
      const result = this.landmarker.detectForVideo(video, timestampMs);
      if (!result.landmarks || result.landmarks.length === 0) {
        this.consecutiveEmptyFrames++;
        return {
          hands: [],
          trackingLost: this.consecutiveEmptyFrames > 25,
        };
      }

      this.consecutiveEmptyFrames = 0;
      const hands: HandData[] = result.landmarks.map((lmList, idx) => {
        const cat = result.handednesses?.[idx]?.[0];
        const rawLabel = cat?.categoryName === 'Left' ? 'Left' : 'Right';
        // When mirrored, flip handedness label so user's physical right hand reports Right
        const handedness: 'Left' | 'Right' = mirror
          ? rawLabel === 'Left'
            ? 'Right'
            : 'Left'
          : rawLabel;
        const score = cat?.score ?? 0.9;
        return buildHandData(lmList, handedness, score, mirror);
      });

      return { hands, trackingLost: false };
    } catch {
      return { hands: [], trackingLost: true };
    }
  }

  public dispose(): void {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
  }
}

/**
 * Generates realistic 21-landmark virtual hand(s) for Demo Mode when no webcam is connected.
 * Allows testing every single gesture (single-hand & two-hand) through the exact same pipeline.
 */
export interface DemoInputState {
  cursorX: number; // 0..1
  cursorY: number; // 0..1
  pose: GestureType;
  spread: number; // 0.08..0.42 half-distance between dual hands
  angleRad: number; // rotation angle between dual hands
  pointerDown: boolean;
}

function synthesizeSingleHand(
  cx: number,
  cy: number,
  handedness: 'Left' | 'Right',
  pose: GestureType,
  isPrimary: boolean
): HandData {
  const dir = handedness === 'Right' ? 1 : -1;
  const s = 0.085; // anatomical hand scale

  const isPinch =
    pose === 'PINCH' ||
    pose === 'TWO_HAND_ZOOM' ||
    pose === 'TWO_HAND_ROTATE' ||
    pose === 'SPLIT' ||
    pose === 'MERGE';
  const isFist = pose === 'FIST' || pose === 'TWO_HAND_MOVE';
  const isPoint = pose === 'POINT' || pose === 'DRAW';
  const isVictory = pose === 'VICTORY';
  const isThumbsUp = pose === 'THUMBS_UP';
  const isThree = pose === 'THREE_FINGERS';
  const isRock = pose === 'ROCK';

  // Anchor index tip directly at (cx, cy) for accurate cursor alignment
  const wrist = { x: cx + dir * 0.015, y: cy + s * 1.45, z: 0 };

  const fingerPos = (
    mcpOffsetX: number,
    mcpOffsetY: number,
    extended: boolean,
    lengthScale: number,
    overrideTip?: { x: number; y: number }
  ): [HandLandmark, HandLandmark, HandLandmark, HandLandmark] => {
    const mcp = { x: wrist.x + mcpOffsetX * dir, y: wrist.y + mcpOffsetY, z: 0 };
    const pip = extended
      ? { x: mcp.x + mcpOffsetX * 0.16 * dir, y: mcp.y - s * 0.48 * lengthScale, z: -0.01 }
      : { x: mcp.x + mcpOffsetX * 0.06 * dir, y: mcp.y - s * 0.12, z: -0.02 };
    const dip = extended
      ? { x: pip.x + mcpOffsetX * 0.1 * dir, y: pip.y - s * 0.34 * lengthScale, z: -0.015 }
      : { x: pip.x, y: pip.y + s * 0.14, z: -0.025 };
    const tip = overrideTip
      ? { x: overrideTip.x, y: overrideTip.y, z: -0.02 }
      : extended
      ? { x: dip.x + mcpOffsetX * 0.06 * dir, y: dip.y - s * 0.28 * lengthScale, z: -0.02 }
      : { x: dip.x, y: dip.y + s * 0.16, z: -0.02 };
    return [mcp, pip, dip, tip];
  };

  // Thumb
  const thumbCmc = { x: wrist.x - dir * s * 0.32, y: wrist.y - s * 0.22, z: -0.01 };
  const thumbMcp = { x: wrist.x - dir * s * 0.52, y: wrist.y - s * 0.52, z: -0.015 };
  const thumbIp = isPinch
    ? { x: cx - dir * 0.018, y: cy + 0.028, z: -0.02 }
    : isThumbsUp
    ? { x: wrist.x - dir * s * 0.55, y: wrist.y - s * 1.05, z: -0.02 }
    : isFist
    ? { x: wrist.x - dir * s * 0.25, y: wrist.y - s * 0.65, z: -0.02 }
    : { x: wrist.x - dir * s * 0.72, y: wrist.y - s * 0.8, z: -0.02 };
  const thumbTip = isPinch
    ? { x: cx - dir * 0.008, y: cy + 0.006, z: -0.025 }
    : isThumbsUp
    ? { x: wrist.x - dir * s * 0.58, y: wrist.y - s * 1.48, z: -0.025 }
    : isFist
    ? { x: wrist.x - dir * s * 0.05, y: wrist.y - s * 0.62, z: -0.025 }
    : isPoint
    ? { x: wrist.x - dir * s * 0.42, y: wrist.y - s * 0.85, z: -0.02 }
    : { x: wrist.x - dir * s * 0.9, y: wrist.y - s * 1.05, z: -0.025 };

  const indexExt = !isFist && !isThumbsUp;
  const middleExt =
    isVictory || isThree || (!isFist && !isThumbsUp && !isPoint && !isRock && !(isPinch && isPrimary));
  const ringExt =
    isThree || (!isFist && !isThumbsUp && !isPoint && !isVictory && !isRock && !(isPinch && isPrimary));
  const pinkyExt =
    isRock || (!isFist && !isThumbsUp && !isPoint && !isVictory && !isThree && !(isPinch && isPrimary));

  const indexTipOverride = isFist || isThumbsUp ? undefined : { x: cx, y: cy };
  const index = fingerPos(-s * 0.24, -s * 0.72, indexExt, 1.0, indexTipOverride);
  const middle = fingerPos(0, -s * 0.78, middleExt, 1.12);
  const ring = fingerPos(s * 0.24, -s * 0.72, ringExt, 1.02);
  const pinky = fingerPos(s * 0.46, -s * 0.58, pinkyExt, 0.84);

  const landmarks: HandLandmark[] = [
    wrist,
    thumbCmc,
    thumbMcp,
    thumbIp,
    thumbTip,
    ...index,
    ...middle,
    ...ring,
    ...pinky,
  ];

  const palmCenter: HandLandmark = {
    x: (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5,
    y: (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5,
    z: 0,
  };

  const palmSize = Math.max(0.045, dist2D(wrist.x, wrist.y, landmarks[9].x, landmarks[9].y));
  const pinchDistance = dist2D(thumbTip.x, thumbTip.y, landmarks[8].x, landmarks[8].y);
  const pinchRatio = pinchDistance / palmSize;

  return {
    handedness,
    score: 0.97,
    landmarks,
    indexTip: landmarks[8],
    thumbTip,
    palmCenter,
    palmSize,
    pinchDistance,
    pinchRatio,
    thumbUp: isThumbsUp,
    extendedFingers: {
      thumb: isThumbsUp || (!isFist && !isPoint && !isVictory && !isThree && !isRock),
      index: indexExt,
      middle: middleExt,
      ring: ringExt,
      pinky: pinkyExt,
    },
  };
}

export function synthesizeDemoHands(input: DemoInputState): HandData[] {
  const twoHandGestures: GestureType[] = [
    'TWO_HAND_ZOOM',
    'TWO_HAND_ROTATE',
    'SPLIT',
    'MERGE',
    'TWO_HAND_MOVE',
  ];

  if (twoHandGestures.includes(input.pose)) {
    const dx = Math.cos(input.angleRad) * input.spread;
    const dy = Math.sin(input.angleRad) * input.spread;
    const leftHand = synthesizeSingleHand(
      Math.max(0.06, Math.min(0.94, input.cursorX - dx)),
      Math.max(0.08, Math.min(0.92, input.cursorY - dy)),
      'Left',
      input.pose,
      false
    );
    const rightHand = synthesizeSingleHand(
      Math.max(0.06, Math.min(0.94, input.cursorX + dx)),
      Math.max(0.08, Math.min(0.92, input.cursorY + dy)),
      'Right',
      input.pose,
      true
    );
    return [leftHand, rightHand];
  }

  return [
    synthesizeSingleHand(
      input.cursorX,
      input.cursorY,
      'Right',
      input.pose,
      true
    ),
  ];
}
