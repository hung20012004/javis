import { create } from 'zustand';

export type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

interface VoiceStore {
  status: VoiceStatus;
  muted: boolean;
  micAvailable: boolean;
  micError: string | null;
  error: string | null;
  userTranscript: string;
  jarvisTranscript: string;
  lastToolBadge: string | null;
  voiceLevel: number; // 0..1

  setStatus: (status: VoiceStatus, error?: string | null) => void;
  setMuted: (muted: boolean) => void;
  setMicState: (available: boolean, micError?: string | null) => void;
  appendUserTranscript: (chunk: string) => void;
  appendJarvisTranscript: (chunk: string) => void;
  resetTurnTranscripts: () => void;
  setLastToolBadge: (badge: string | null) => void;
  setVoiceLevel: (level: number) => void;
  reset: () => void;
}

export const useVoiceStore = create<VoiceStore>((set) => ({
  status: 'idle',
  muted: false,
  micAvailable: false,
  micError: null,
  error: null,
  userTranscript: '',
  jarvisTranscript: '',
  lastToolBadge: null,
  voiceLevel: 0,

  setStatus: (status, error = null) => set({ status, error }),
  setMuted: (muted) => set({ muted }),
  setMicState: (micAvailable, micError = null) => set({ micAvailable, micError }),

  appendUserTranscript: (chunk) =>
    set((s) => ({
      userTranscript: (s.userTranscript + chunk).slice(-140),
    })),

  appendJarvisTranscript: (chunk) =>
    set((s) => ({
      jarvisTranscript: (s.jarvisTranscript + chunk).slice(-160),
    })),

  resetTurnTranscripts: () =>
    set({
      userTranscript: '',
      jarvisTranscript: '',
    }),

  setLastToolBadge: (lastToolBadge) => set({ lastToolBadge }),
  setVoiceLevel: (voiceLevel) => set({ voiceLevel }),

  reset: () =>
    set({
      status: 'idle',
      muted: false,
      micAvailable: false,
      micError: null,
      error: null,
      userTranscript: '',
      jarvisTranscript: '',
      lastToolBadge: null,
      voiceLevel: 0,
    }),
}));
