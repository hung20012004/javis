import React, { useState } from 'react';
import { Keyboard, Mic, MicOff, Send, X } from 'lucide-react';
import { jarvisVoiceClient } from '../../engine/voice/JarvisVoiceClient';
import { useVoiceStore } from '../../stores/useVoiceStore';

/**
 * Minimalist Stark acoustic whisper card rendered in-flow inside BottomPanel's
 * vertical flex stack so it NEVER overlaps the Demo strip or Gesture dock.
 */
export const VoiceHudOverlay: React.FC = () => {
  const [showTextInput, setShowTextInput] = useState(false);
  const [commandText, setCommandText] = useState('');

  const status = useVoiceStore((s) => s.status);
  const muted = useVoiceStore((s) => s.muted);
  const micAvailable = useVoiceStore((s) => s.micAvailable);
  const micError = useVoiceStore((s) => s.micError);
  const error = useVoiceStore((s) => s.error);
  const userTranscript = useVoiceStore((s) => s.userTranscript);
  const jarvisTranscript = useVoiceStore((s) => s.jarvisTranscript);
  const lastToolBadge = useVoiceStore((s) => s.lastToolBadge);
  const voiceLevel = useVoiceStore((s) => s.voiceLevel);

  if (status === 'idle') return null;

  const isSpeaking = status === 'speaking';
  const isError = status === 'error';
  const isMicBlocked = !micAvailable && Boolean(micError) && status !== 'connecting';

  const barMultipliers = [0.45, 0.85, 1.0, 0.78, 0.48];
  const baseEnergy = muted
    ? 0.08
    : isSpeaking
    ? 0.72
    : Math.max(0.14, voiceLevel);

  const displayLine = isError
    ? error || 'Voice connection error'
    : jarvisTranscript
    ? jarvisTranscript
    : userTranscript
    ? `"${userTranscript}"`
    : status === 'connecting'
    ? 'Đang xin quyền Micro & kết nối JARVIS Live...'
    : isMicBlocked
    ? micError
    : muted
    ? 'Mic đang tắt — bấm biểu tượng Micro để nói tiếp'
    : 'Nói lệnh (vd: "Tạo Arc Reactor màu vàng", "Chuyển 3D")';

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commandText.trim()) return;
    jarvisVoiceClient.sendTextCommand(commandText);
    setCommandText('');
  };

  const textBarOpen = showTextInput || (isMicBlocked && !isError);

  return (
    <div className="pointer-events-auto w-full max-w-[540px] holo-hud holo-brackets rounded-md px-3.5 py-2 flex flex-col gap-2 select-none">
      <div className="flex items-center gap-3">
        {/* Minimal 5-bar acoustic wave visualizer */}
        <div className="flex items-center gap-[3px] h-5 shrink-0" aria-hidden="true">
          {barMultipliers.map((mult, idx) => {
            const pct = Math.max(
              18,
              Math.min(100, Math.round(baseEnergy * mult * 100))
            );
            return (
              <span
                key={idx}
                className={`w-[2.5px] rounded-full transition-[height] duration-75 ${
                  isError || isMicBlocked
                    ? 'bg-[#FF4D6D]'
                    : isSpeaking
                    ? 'bg-[#E6FAFF]'
                    : 'bg-[#00E5FF]'
                }`}
                style={{ height: `${pct}%` }}
              />
            );
          })}
        </div>

        {/* Live status + transcript */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10px] font-[var(--font-mono)] tracking-wider uppercase">
            <span
              className={
                isError || isMicBlocked
                  ? 'text-[#FF4D6D]'
                  : isSpeaking
                  ? 'text-[#E6FAFF]'
                  : 'text-[#00E5FF]'
              }
            >
              {status === 'connecting'
                ? 'JARVIS · LINKING'
                : status === 'speaking'
                ? 'JARVIS · SPEAKING'
                : status === 'error'
                ? 'JARVIS · ERROR'
                : isMicBlocked
                ? 'JARVIS · MIC BLOCKED'
                : muted
                ? 'JARVIS · MUTED'
                : 'JARVIS · LISTENING'}
            </span>
            {lastToolBadge && !isError && (
              <>
                <span className="text-slate-600" aria-hidden="true">/</span>
                <span className="text-[#38BDF8] truncate">{lastToolBadge}</span>
              </>
            )}
          </div>
          <div
            title={displayLine || undefined}
            className={`text-xs mt-0.5 leading-snug ${
              isMicBlocked ? 'text-[#FFB3C1] line-clamp-2' : 'text-slate-200 truncate'
            }`}
          >
            {displayLine}
          </div>
        </div>

        {/* Quick controls */}
        <div className="flex items-center gap-1 pl-2 border-l border-[#00E5FF]/15 shrink-0">
          {!isError && (
            <>
              <button
                type="button"
                onClick={() => setShowTextInput((v) => !v)}
                title="Nhập lệnh bằng bàn phím cho JARVIS"
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  textBarOpen
                    ? 'text-[#00E5FF] bg-[#00E5FF]/14'
                    : 'text-slate-400 hover:text-[#00E5FF]'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => jarvisVoiceClient.setMuted(!muted)}
                title={
                  isMicBlocked
                    ? 'Xin lại quyền Micro'
                    : muted
                    ? 'Bật Micro'
                    : 'Tắt Micro'
                }
                className={`px-1.5 py-1.5 rounded transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-medium ${
                  muted
                    ? 'text-[#FF4D6D] hover:bg-[#FF4D6D]/15'
                    : 'text-[#00E5FF] hover:bg-[#00E5FF]/12'
                }`}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {isMicBlocked && <span className="whitespace-nowrap">Cấp quyền</span>}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => jarvisVoiceClient.disconnect()}
            title="End JARVIS Voice Session"
            className="p-1.5 rounded text-slate-400 hover:text-[#E6FAFF] hover:bg-[#00E5FF]/10 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Optional inline text command bar for quiet rooms / mic fallback */}
      {textBarOpen && !isError && (
        <form
          onSubmit={handleSubmitText}
          className="flex items-center gap-1.5 pt-1.5 border-t border-[#00E5FF]/15"
        >
          <input
            type="text"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            placeholder="Nhập lệnh cho JARVIS (vd: Tạo khối cầu màu đỏ)..."
            className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#020912]/90 border border-[#00E5FF]/25 text-xs text-[#E6FAFF] placeholder:text-slate-500 focus:outline-none focus:border-[#00E5FF]"
          />
          <button
            type="submit"
            className="p-1.5 rounded bg-[#00E5FF]/18 text-[#00E5FF] border border-[#00E5FF]/40 hover:bg-[#00E5FF]/28 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      )}
    </div>
  );
};
