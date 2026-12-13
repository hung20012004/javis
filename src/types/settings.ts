export interface AppSettings {
  mirrorCamera: boolean;
  showSkeleton: boolean;
  showLandmarks: boolean;
  smoothingFactor: number; // 0.1 (heavy smoothing) to 0.85 (snappy)
  pinchThreshold: number; // 0.03 to 0.11 normalized distance
  resolution: '640x480' | '1280x720';
  showScanlines: boolean;
  showRadar: boolean;
  showParticles: boolean;
  showCoordinates: boolean;
  audioFeedback: boolean;
  cameraPreviewVisible: boolean;
  enableSplitMergeGestures: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  mirrorCamera: true,
  showSkeleton: true,
  showLandmarks: true,
  smoothingFactor: 0.42,
  pinchThreshold: 0.065,
  resolution: '640x480',
  showScanlines: true,
  showRadar: true,
  showParticles: true,
  showCoordinates: true,
  audioFeedback: true,
  cameraPreviewVisible: true,
  enableSplitMergeGestures: true,
};
