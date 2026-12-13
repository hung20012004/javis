import React from 'react';
import { X } from 'lucide-react';
import { useTrackingStore } from '../../stores/useTrackingStore';

export const SettingsModal: React.FC = () => {
  const showSettings = useTrackingStore((s) => s.showSettings);
  const setShowSettings = useTrackingStore((s) => s.setShowSettings);
  const settings = useTrackingStore((s) => s.settings);
  const updateSettings = useTrackingStore((s) => s.updateSettings);

  if (!showSettings) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020912]/88 p-4">
      <div className="w-full max-w-lg holo-panel holo-border-glow rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#00E5FF]/25 flex items-center justify-between">
          <h2 className="font-[var(--font-display)] text-lg font-bold text-[#E6FAFF]">
            System Settings
          </h2>
          <button
            type="button"
            onClick={() => setShowSettings(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#E6FAFF] hover:bg-[#00E5FF]/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-xs">
          {/* Camera & Tracking Section */}
          <div className="space-y-3">
            <h3 className="font-[var(--font-display)] text-xs font-semibold tracking-wider text-[#00E5FF]">
              Optical Sensor & Hand Tracking
            </h3>

            <div className="flex items-center justify-between">
              <span className="text-slate-200">Webcam Resolution</span>
              <select
                value={settings.resolution}
                onChange={(e) =>
                  updateSettings({
                    resolution: e.target.value as '640x480' | '1280x720',
                  })
                }
                className="px-2.5 py-1.5 rounded-md bg-[#020912] border border-[#00E5FF]/35 text-[#E6FAFF] font-[var(--font-mono)]"
              >
                <option value="640x480">640 × 480 (High FPS)</option>
                <option value="1280x720">1280 × 720 (HD)</option>
              </select>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Mirror Camera Horizontal</span>
              <input
                type="checkbox"
                checked={settings.mirrorCamera}
                onChange={(e) => updateSettings({ mirrorCamera: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Show Hand Skeleton</span>
              <input
                type="checkbox"
                checked={settings.showSkeleton}
                onChange={(e) => updateSettings({ showSkeleton: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Show 21 Landmark Nodes</span>
              <input
                type="checkbox"
                checked={settings.showLandmarks}
                onChange={(e) => updateSettings({ showLandmarks: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-slate-200 block">Cử chỉ Tách / Gộp bằng tay (Split / Merge)</span>
                <span className="text-[11px] text-slate-400">
                  Tắt nếu bạn chỉ muốn Zoom/Xoay bằng 2 tay và Tách/Gộp bằng nút hoặc giọng nói
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.enableSplitMergeGestures ?? true}
                onChange={(e) =>
                  updateSettings({ enableSplitMergeGestures: e.target.checked })
                }
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer shrink-0 ml-3"
              />
            </label>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-200">
                <span>Cursor Responsiveness / Smoothing</span>
                <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                  {Math.round(settings.smoothingFactor * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={settings.smoothingFactor}
                onChange={(e) =>
                  updateSettings({ smoothingFactor: Number(e.target.value) })
                }
                className="w-full accent-[#00E5FF] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-200">
                <span>Pinch Detection Threshold</span>
                <span className="font-[var(--font-mono)] text-[#00E5FF] tabular-nums">
                  {settings.pinchThreshold.toFixed(3)}
                </span>
              </div>
              <input
                type="range"
                min={0.035}
                max={0.105}
                step={0.005}
                value={settings.pinchThreshold}
                onChange={(e) =>
                  updateSettings({ pinchThreshold: Number(e.target.value) })
                }
                className="w-full accent-[#00E5FF] cursor-pointer"
              />
            </div>
          </div>

          {/* Holographic Visuals & Audio */}
          <div className="pt-4 border-t border-[#00E5FF]/20 space-y-3">
            <h3 className="font-[var(--font-display)] text-xs font-semibold tracking-wider text-[#00E5FF]">
              Holographic Effects & Audio
            </h3>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Scanning Lines Overlay</span>
              <input
                type="checkbox"
                checked={settings.showScanlines}
                onChange={(e) => updateSettings({ showScanlines: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Circular Radar HUD</span>
              <input
                type="checkbox"
                checked={settings.showRadar}
                onChange={(e) => updateSettings({ showRadar: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Ambient Hologram Particles</span>
              <input
                type="checkbox"
                checked={settings.showParticles}
                onChange={(e) => updateSettings({ showParticles: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Digital Cursor Coordinates</span>
              <input
                type="checkbox"
                checked={settings.showCoordinates}
                onChange={(e) => updateSettings({ showCoordinates: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">Synthesized Audio Feedback</span>
              <input
                type="checkbox"
                checked={settings.audioFeedback}
                onChange={(e) => updateSettings({ audioFeedback: e.target.checked })}
                className="accent-[#00E5FF] w-4 h-4 cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-[#00E5FF]/20 flex justify-end">
          <button
            type="button"
            onClick={() => setShowSettings(false)}
            className="px-4 py-1.5 rounded-lg bg-[#00E5FF] text-[#020912] text-xs font-semibold hover:bg-[#38EDFF] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
