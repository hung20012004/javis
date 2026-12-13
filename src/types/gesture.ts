export type GestureType =
  | 'NONE'
  | 'OPEN_PALM'
  | 'PINCH'
  | 'DRAW'
  | 'TWO_HAND_ZOOM'
  | 'TWO_HAND_ROTATE'
  | 'SPLIT'
  | 'MERGE'
  | 'FIST'
  | 'POINT'
  | 'TWO_HAND_MOVE'
  | 'VICTORY'
  | 'THUMBS_UP'
  | 'THREE_FINGERS'
  | 'ROCK';

export type GestureActionImpulse =
  | 'TOGGLE_RUN'
  | 'CYCLE_SPEED'
  | 'TOGGLE_DOORS'
  | 'TOGGLE_EXPLODE';

export interface HandLandmark {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  z: number;
}

export interface ExtendedFingers {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export interface HandData {
  handedness: 'Left' | 'Right';
  score: number;
  landmarks: HandLandmark[];
  indexTip: HandLandmark;
  thumbTip: HandLandmark;
  palmCenter: HandLandmark;
  palmSize: number; // scale-invariant wrist -> middle MCP distance
  pinchDistance: number; // raw normalized screen distance
  pinchRatio: number; // pinchDistance / palmSize (distance-independent!)
  thumbUp: boolean; // thumb clearly pointing upward above wrist
  extendedFingers: ExtendedFingers;
}

export interface GestureFrame {
  gesture: GestureType;
  confidence: number;
  primaryCursor: { x: number; y: number } | null;
  secondaryCursor: { x: number; y: number } | null;
  hands: HandData[];
  twoHandDistance: number | null;
  twoHandAngle: number | null; // radians
  twoHandCenter: { x: number; y: number } | null;
  scaleFactor: number; // relative per-frame scale multiplier (1 = no change)
  rotationDeltaDeg: number; // per-frame delta in degrees
  panDelta: { x: number; y: number }; // normalized delta
  handRotateDelta: { x: number; y: number }; // normalized 1-hand FIST drag delta for 360° rotation
  fistHoldProgress: number; // 0..1
  fistConfirmed: boolean;
  actionHoldProgress: number; // 0..1 visual confirmation arc for action gestures
  actionHoldLabel: string | null;
  triggeredAction: GestureActionImpulse | null;
  splitTriggered: boolean;
  mergeTriggered: boolean;
  timestamp: number;
}

export type CameraStatus = 'idle' | 'requesting' | 'connected' | 'denied' | 'error';
export type TrackingStatus = 'standby' | 'initializing' | 'active' | 'lost' | 'demo';

export interface GestureDefinition {
  type: GestureType;
  label: string;
  shortLabel: string;
  handsRequired: 1 | 2;
  description: string;
  action: string;
  shortcut: string;
}

export const GESTURE_DEFINITIONS: GestureDefinition[] = [
  {
    type: 'OPEN_PALM',
    label: 'Xòe bàn tay (Nghỉ / Thả)',
    shortLabel: 'Thả tay',
    handsRequired: 1,
    description: 'Xòe 4–5 ngón tay thoải mái hướng về camera.',
    action: 'Trạng thái nghỉ an toàn — để tay trong khung hình mà không kéo, xoay hay zoom nhầm.',
    shortcut: '1',
  },
  {
    type: 'POINT',
    label: 'Chỉ 1 ngón trỏ',
    shortLabel: 'Chọn',
    handsRequired: 1,
    description: 'Giơ thẳng duy nhất ngón trỏ, gập 3 ngón còn lại.',
    action: 'Di chuyển con trỏ ngắm vào vật thể 3D và giữ 0.4s để chọn.',
    shortcut: '2',
  },
  {
    type: 'PINCH',
    label: 'Chụm ngón Cái + Trỏ',
    shortLabel: 'Kéo thả',
    handsRequired: 1,
    description: 'Chạm đầu ngón cái và ngón trỏ (tự động nhận theo cỡ bàn tay, xa hay gần đều chính xác).',
    action: 'Nắm giữ và kéo di chuyển vật thể mượt mà, không bị giật nhả.',
    shortcut: '3',
  },
  {
    type: 'VICTORY',
    label: 'Chữ V — 2 ngón (Giữ 0.5s)',
    shortLabel: 'Chạy/Dừng',
    handsRequired: 1,
    description: 'Giơ 2 ngón Trỏ + Giữa thành chữ V và giữ nửa giây đến khi đầy vòng sáng.',
    action: 'Bật / Dừng chạy mô phỏng Tàu điện cao tốc (hoặc xoay trưng bày vật thể khác).',
    shortcut: 'v',
  },
  {
    type: 'THUMBS_UP',
    label: 'Giơ ngón Cái 👍 (Giữ 0.5s)',
    shortLabel: 'Tốc độ',
    handsRequired: 1,
    description: 'Nắm 4 ngón và dựng thẳng ngón cái lên trên, giữ nửa giây.',
    action: 'Chuyển cấp tốc độ tàu: 80 km/h → 180 km/h → 320 km/h (Siêu tốc).',
    shortcut: 't',
  },
  {
    type: 'THREE_FINGERS',
    label: 'Giơ 3 ngón (Giữ 0.5s)',
    shortLabel: 'Cửa tàu',
    handsRequired: 1,
    description: 'Giơ thẳng 3 ngón Trỏ + Giữa + Áp út, gập ngón út và ngón cái, giữ nửa giây.',
    action: 'Mở / Đóng toàn bộ cửa trượt 2 toa tàu theo thời gian thực.',
    shortcut: 'd',
  },
  {
    type: 'ROCK',
    label: 'Cử chỉ Rock 🤘 (Giữ 0.5s)',
    shortLabel: 'Giải phẫu',
    handsRequired: 1,
    description: 'Giơ ngón Trỏ + ngón Út, gập ngón Giữa & Áp út, giữ nửa giây.',
    action: 'Chuyển lần lượt các chế độ J.A.R.V.I.S.: Tách đôi Laser → Bóc lớp → Bản vẽ 3D → X-Quang → Lắp lại.',
    shortcut: 'e',
  },
  {
    type: 'DRAW',
    label: 'Vẽ nét Hologram (2D)',
    shortLabel: 'Vẽ',
    handsRequired: 1,
    description: 'Bật chế độ Draw ở bảng trái rồi chỉ ngón trỏ để vẽ.',
    action: 'Vẽ nét phát sáng trực tiếp lên bảng 2D.',
    shortcut: '4',
  },
  {
    type: 'FIST',
    label: 'Nắm 1 tay — Xoay 360°',
    shortLabel: 'Xoay 1 tay',
    handsRequired: 1,
    description: 'Nắm chặt 1 bàn tay (không giơ ngón cái) rồi đưa sang Trái/Phải/Lên/Xuống.',
    action: 'Xoay vật thể 3D 360° siêu mượt bằng 1 tay (hoặc xoay góc camera nếu chưa chọn vật). Xòe tay để dừng.',
    shortcut: '5',
  },
  {
    type: 'TWO_HAND_ZOOM',
    label: '2 Tay Chụm — Phóng to / Thu nhỏ',
    shortLabel: 'Zoom',
    handsRequired: 2,
    description: 'Chụm CẢ HAI tay rồi kéo ra xa hoặc khép lại gần. Tự khóa trục chống rung xoay.',
    action: 'Phóng to / Thu nhỏ vật thể đang chọn hoặc thu phóng camera.',
    shortcut: '6',
  },
  {
    type: 'TWO_HAND_ROTATE',
    label: '2 Tay Chụm — Xoay vô lăng',
    shortLabel: 'Xoay',
    handsRequired: 2,
    description: 'Chụm CẢ HAI tay và xoay nghiêng như vặn vô lăng. Xòe tay để thả ra.',
    action: 'Xoay góc nhìn vật thể 3D mượt mà không bị lẫn sang Zoom.',
    shortcut: '7',
  },
  {
    type: 'TWO_HAND_MOVE',
    label: '2 Tay Nắm Đấm — Xoay Camera',
    shortLabel: 'Xoay cảnh',
    handsRequired: 2,
    description: 'Nắm chặt CẢ HAI tay rồi di chuyển để xoay toàn bộ không gian 3D.',
    action: 'Xoay góc camera 360° hoặc trượt toàn cảnh 2D. Xòe tay để dừng.',
    shortcut: '0',
  },
  {
    type: 'SPLIT',
    label: '2 Tay Giật Tách Nhanh',
    shortLabel: 'Tách đôi',
    handsRequired: 2,
    description: 'Chụm 2 tay gần nhau rồi giật mạnh dứt khoát ra rộng (có thể tắt trong Cài đặt).',
    action: 'Tách đôi laser vật thể 3D (giật lần 2 để chuyển sang Bản vẽ kỹ thuật 3D).',
    shortcut: '8',
  },
  {
    type: 'MERGE',
    label: '2 Tay Khép Gộp Nhanh',
    shortLabel: 'Lắp lại',
    handsRequired: 2,
    description: 'Chụm 2 tay rộng rồi kéo nhanh chụm vào giữa.',
    action: 'Đóng mặt cắt / Lắp lại nguyên khối hoặc gộp các khối đã tháo rời.',
    shortcut: '9',
  },
];
