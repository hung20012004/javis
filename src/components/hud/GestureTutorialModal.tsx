import React from 'react';
import { Hand, X } from 'lucide-react';
import { useTrackingStore } from '../../stores/useTrackingStore';
import { GESTURE_DEFINITIONS } from '../../types/gesture';

export const GestureTutorialModal: React.FC = () => {
  const showTutorial = useTrackingStore((s) => s.showTutorial);
  const setShowTutorial = useTrackingStore((s) => s.setShowTutorial);

  if (!showTutorial) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020912]/88 p-4">
      <div className="w-full max-w-3xl max-h-[86vh] holo-panel holo-border-glow rounded-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#00E5FF]/25 flex items-center justify-between">
          <div>
            <h2 className="font-[var(--font-display)] text-lg font-bold text-[#E6FAFF]">
              Hướng dẫn Cử chỉ Thông minh
            </h2>
            <p className="text-xs text-slate-400">
              14 cử chỉ 1 tay &amp; 2 tay tự động chuẩn hóa theo cỡ bàn tay, chống rung và chống nhầm lẫn.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTutorial(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#E6FAFF] hover:bg-[#00E5FF]/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-3">
          {GESTURE_DEFINITIONS.map((g) => (
            <div
              key={g.type}
              className="p-4 rounded-xl bg-[#020912]/80 border border-[#00E5FF]/20 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Hand className="w-4 h-4 text-[#00E5FF] shrink-0" />
                  <h3 className="font-[var(--font-display)] text-sm font-semibold text-[#E6FAFF]">
                    {g.label}
                  </h3>
                </div>
                <span className="text-[11px] font-[var(--font-mono)] text-[#00E5FF] shrink-0">
                  {g.handsRequired === 2 ? '2 Tay' : '1 Tay'} · Phím {g.shortcut.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{g.description}</p>
              <p className="text-xs text-[#38BDF8] leading-relaxed">{g.action}</p>
            </div>
          ))}
        </div>

        <div className="px-6 py-3.5 border-t border-[#00E5FF]/20 flex items-center justify-between gap-4 text-xs text-slate-400">
          <span>
            Mẹo: Nắm 1 tay đưa trái/phải/lên/xuống để xoay 360° cực dễ — xòe tay để dừng. Với tàu điện: ✌️ chạy/dừng, 👍 đổi tốc độ, 3 ngón mở cửa, 🤘 giải phẫu 5 chế độ.
          </span>
          <button
            type="button"
            onClick={() => setShowTutorial(false)}
            className="px-4 py-1.5 rounded-lg bg-[#00E5FF] text-[#020912] font-semibold hover:bg-[#38EDFF] cursor-pointer shrink-0"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
};
