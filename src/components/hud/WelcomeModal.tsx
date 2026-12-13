import React from 'react';
import { Camera, Sparkles } from 'lucide-react';
import { useTrackingStore } from '../../stores/useTrackingStore';

interface WelcomeModalProps {
  onStartWebcam: () => void;
  onStartDemo: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  onStartWebcam,
  onStartDemo,
}) => {
  const showWelcome = useTrackingStore((s) => s.showWelcome);
  const cameraStatus = useTrackingStore((s) => s.cameraStatus);
  const cameraError = useTrackingStore((s) => s.cameraError);
  const setShowWelcome = useTrackingStore((s) => s.setShowWelcome);

  if (!showWelcome) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020912]/92 p-6 select-none">
      <div className="w-full max-w-md flex flex-col items-center text-center space-y-7">
        {/* Signature Minimal Stark Arc Reactor Ring Emblem */}
        <div className="relative w-32 h-32 flex items-center justify-center">
          <svg
            viewBox="0 0 160 160"
            className="absolute inset-0 w-full h-full hud-spin-slow"
            aria-hidden="true"
          >
            <circle
              cx="80"
              cy="80"
              r="72"
              fill="none"
              stroke="rgba(0, 229, 255, 0.35)"
              strokeWidth="1"
              strokeDasharray="16 10"
            />
            <circle
              cx="80"
              cy="80"
              r="58"
              fill="none"
              stroke="rgba(22, 119, 255, 0.5)"
              strokeWidth="1.5"
              strokeDasharray="36 18"
            />
          </svg>
          <svg
            viewBox="0 0 160 160"
            className="absolute inset-0 w-full h-full hud-spin-reverse"
            aria-hidden="true"
          >
            <circle
              cx="80"
              cy="80"
              r="42"
              fill="none"
              stroke="#00E5FF"
              strokeWidth="1.2"
              strokeDasharray="8 6"
            />
          </svg>
          <div className="w-10 h-10 rounded-full border border-[#00E5FF]/80 bg-[#00E5FF]/15 shadow-[0_0_28px_rgba(0,229,255,0.45)] flex items-center justify-center">
            <div className="w-3 h-3 rounded-full bg-[#E6FAFF]" />
          </div>
        </div>

        {/* Title & Single Crisp Subtitle */}
        <div className="space-y-2.5">
          <h1 className="font-[var(--font-display)] text-3xl font-bold tracking-[0.26em] text-[#E6FAFF]">
            J.A.R.V.I.S.
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Spatial 2D & 3D holographic workspace controlled directly by your hands.
          </p>
        </div>

        {cameraError && (
          <div className="w-full px-3.5 py-2.5 rounded-md bg-[#FF4D6D]/10 border border-[#FF4D6D]/35 text-xs text-[#FFC2CE]">
            {cameraError} — use Demo Mode to explore without a camera.
          </div>
        )}

        {/* Two Clean Actions */}
        <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStartWebcam}
            disabled={cameraStatus === 'requesting'}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-md text-sm font-semibold bg-[#00E5FF] text-[#020912] hover:bg-[#42ECFF] transition-colors cursor-pointer disabled:opacity-60"
          >
            <Camera className="w-4 h-4" />
            {cameraStatus === 'requesting' ? 'Connecting...' : 'Enable Camera'}
          </button>

          <button
            type="button"
            onClick={onStartDemo}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-md text-sm font-medium holo-hud holo-brackets text-[#E6FAFF] hover:border-[#00E5FF]/55 hover:text-[#00E5FF] transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#00E5FF]" />
            Demo Mode
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowWelcome(false)}
          className="text-xs text-slate-500 hover:text-[#00E5FF] transition-colors cursor-pointer"
        >
          Continue to workspace without camera
        </button>
      </div>
    </div>
  );
};
