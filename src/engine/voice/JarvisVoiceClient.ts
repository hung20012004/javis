import { useVoiceStore } from '../../stores/useVoiceStore';
import {
  executeJarvisToolCall,
  type IncomingToolCall,
} from './jarvisToolExecutor';

const INPUT_TARGET_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const TOOL_DEDUP_WINDOW_MS = 2600;
const ECHO_TAIL_GUARD_MS = 280;
const BARGE_IN_RMS_THRESHOLD = 0.068;

function stableArgsKey(args: Record<string, unknown> | undefined): string {
  if (!args || typeof args !== 'object') return '{}';
  const sortedKeys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    normalized[k] = args[k];
  }
  return JSON.stringify(normalized);
}

function downsampleFloat32ToInt16(
  input: Float32Array,
  inputSampleRate: number,
  targetRate: number
): Int16Array {
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32PCM(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(byteLen / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

/**
 * Real-time client audio bridge for Gemini Live API over /api/live WebSocket.
 * Uses native-rate AudioContext for mic capture (prevents 48kHz mismatch on macOS/Safari)
 * and resamples cleanly to 16kHz Int16 PCM, plus gapless 24kHz PCM playback scheduling.
 */
export class JarvisVoiceClient {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private silentGain: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private muted = false;
  private micAvailable = false;
  private lastLevelSync = 0;
  private clearTurnOnNextUserInput = false;
  private clearTurnOnNextJarvisOutput = false;
  private connectGen = 0;
  private lastPlaybackEndMs = 0;
  private seenToolCallIds = new Set<string>();
  private recentToolTimestamps = new Map<string, number>();

  public async connect(): Promise<void> {
    this.disconnect();
    const myGen = ++this.connectGen;
    const store = useVoiceStore.getState();
    store.setStatus('connecting', null);

    try {
      // 1. Create AudioContexts synchronously inside the user gesture tick
      // Use native hardware sample rate for inputCtx so 48kHz Mac/AirPods mics never fail!
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      this.inputCtx = new AudioCtx();
      try {
        this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
      } catch {
        this.outputCtx = new AudioCtx();
      }

      // 2. Request microphone permission immediately on user click (with safe fallback)
      await this.acquireMicrophone();
      if (myGen !== this.connectGen) {
        this.cleanupAudioOnly();
        return;
      }

      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume().catch(() => {});
      }
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume().catch(() => {});
      }
      if (myGen !== this.connectGen) {
        this.cleanupAudioOnly();
        return;
      }

      // 3. Open WebSocket to our Express server Gemini Live bridge
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/live`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
            functionCalls?: IncomingToolCall[];
          };

          if (msg.type === 'ready') {
            useVoiceStore.getState().setStatus('listening', null);
            if (this.micAvailable) {
              this.startMicCapture();
            }
          } else if (msg.type === 'audio' && msg.data) {
            if (useVoiceStore.getState().status !== 'speaking') {
              useVoiceStore.getState().setStatus('speaking', null);
            }
            this.scheduleAudioChunk(msg.data);
          } else if (msg.type === 'interrupted') {
            this.flushPlayback();
            useVoiceStore.getState().setStatus('listening', null);
          } else if (msg.type === 'inputTranscript' && msg.text) {
            if (this.clearTurnOnNextUserInput) {
              useVoiceStore.getState().resetTurnTranscripts();
              this.clearTurnOnNextUserInput = false;
            }
            useVoiceStore.getState().appendUserTranscript(msg.text);
            this.clearTurnOnNextJarvisOutput = true;
          } else if (msg.type === 'outputTranscript' && msg.text) {
            if (this.clearTurnOnNextJarvisOutput) {
              useVoiceStore.setState({ jarvisTranscript: '' });
              this.clearTurnOnNextJarvisOutput = false;
            }
            useVoiceStore.getState().appendJarvisTranscript(msg.text);
          } else if (msg.type === 'turnComplete') {
            this.clearTurnOnNextUserInput = true;
            if (this.activeSources.size === 0) {
              useVoiceStore.getState().setStatus('listening', null);
            }
          } else if (msg.type === 'toolCall' && msg.functionCalls?.length) {
            this.handleToolCalls(msg.functionCalls);
          } else if (msg.type === 'error') {
            useVoiceStore
              .getState()
              .setStatus('error', msg.message || 'Voice link error');
            this.cleanupAudioOnly();
          } else if (msg.type === 'closed') {
            if (useVoiceStore.getState().status !== 'error') {
              this.disconnect();
            }
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      ws.onerror = () => {
        useVoiceStore
          .getState()
          .setStatus('error', 'Unable to connect to JARVIS Voice server.');
        this.cleanupAudioOnly();
      };

      ws.onclose = () => {
        if (useVoiceStore.getState().status !== 'error') {
          this.cleanupAudioOnly();
          useVoiceStore.getState().setStatus('idle', null);
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to start JARVIS Voice session.';
      useVoiceStore.getState().setStatus('error', msg);
      this.cleanupAudioOnly();
    }
  }

  private async acquireMicrophone(): Promise<boolean> {
    const store = useVoiceStore.getState();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micStream = null;
      this.micAvailable = false;
      this.muted = true;
      store.setMuted(true);
      store.setMicState(
        false,
        'Trình duyệt không hỗ trợ API Micro trong khung này — mở app ở tab mới để dùng giọng nói.'
      );
      return false;
    }

    let stream: MediaStream | null = null;
    let lastError: unknown = null;

    // Attempt 1: Standard voice-optimized constraints (no strict channelCount)
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      lastError = err;
      const errName = err instanceof Error ? err.name : '';
      // If constraints caused rejection, retry with minimal { audio: true }
      if (
        errName === 'OverconstrainedError' ||
        errName === 'TypeError' ||
        errName === 'AbortError'
      ) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          lastError = null;
        } catch (fallbackErr) {
          lastError = fallbackErr;
        }
      }
    }

    if (stream) {
      this.micStream = stream;
      this.micAvailable = true;
      this.muted = false;
      store.setMuted(false);
      store.setMicState(true, null);

      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          this.micAvailable = false;
          this.muted = true;
          useVoiceStore.getState().setMuted(true);
          useVoiceStore
            .getState()
            .setMicState(false, 'Micro đã bị ngắt kết nối — bấm biểu tượng Mic để bật lại.');
        };
      }
      return true;
    }

    this.micStream = null;
    this.micAvailable = false;
    this.muted = true;
    store.setMuted(true);

    const errName = lastError instanceof Error ? lastError.name : '';
    const errMsg = lastError instanceof Error ? lastError.message : '';
    const lowerMsg = errMsg.toLowerCase();

    const docWithPolicy = document as Document & {
      featurePolicy?: { allowsFeature?: (feature: string) => boolean };
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
    };
    const policyAllowsMic =
      docWithPolicy.permissionsPolicy?.allowsFeature?.('microphone') ??
      docWithPolicy.featurePolicy?.allowsFeature?.('microphone') ??
      true;

    let reason: string;
    if (!policyAllowsMic || lowerMsg.includes('permissions policy') || lowerMsg.includes('feature policy')) {
      reason =
        'Khung xem trước chưa bật quyền Micro — hãy bấm mở ở tab mới (biểu tượng ↗ góc phải) hoặc tải lại trang.';
    } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
      if (lowerMsg.includes('system')) {
        reason =
          'macOS đang chặn quyền Micro cho trình duyệt — bật trong System Settings > Privacy & Security > Microphone.';
      } else {
        reason =
          'Quyền Micro đang bị chặn bởi trình duyệt/iframe — mở app ở tab mới hoặc bấm ổ khóa cạnh URL để Cho phép Micro.';
      }
    } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
      reason = 'Không tìm thấy micro nào đang kết nối với máy.';
    } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
      reason = 'Micro đang được ứng dụng khác sử dụng — hãy đóng ứng dụng đó rồi thử lại.';
    } else {
      reason = `Không mở được Micro (${errName || 'Blocked'}) — hãy mở app ở tab mới hoặc gõ lệnh bên dưới.`;
    }

    store.setMicState(false, reason);
    return false;
  }

  public async enableMicrophone(): Promise<void> {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;

    if (!this.inputCtx) {
      this.inputCtx = new AudioCtx();
    }
    if (this.inputCtx.state === 'suspended') {
      await this.inputCtx.resume().catch(() => {});
    }

    const ok = await this.acquireMicrophone();
    if (ok && this.ws && this.ws.readyState === WebSocket.OPEN && !this.processor) {
      this.startMicCapture();
    }
  }

  public setMuted(muted: boolean): void {
    if (!muted && !this.micAvailable) {
      void this.enableMicrophone();
      return;
    }
    this.muted = muted;
    useVoiceStore.getState().setMuted(muted);
    if (muted) {
      useVoiceStore.getState().setVoiceLevel(0);
    }
  }

  public sendTextCommand(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !text.trim()) return;
    if (this.outputCtx && this.outputCtx.state === 'suspended') {
      this.outputCtx.resume().catch(() => {});
    }
    this.clearTurnOnNextUserInput = false;
    this.clearTurnOnNextJarvisOutput = true;
    useVoiceStore.getState().resetTurnTranscripts();
    useVoiceStore.getState().appendUserTranscript(text.trim());
    this.ws.send(JSON.stringify({ type: 'text', text: text.trim() }));
  }

  public disconnect(): void {
    this.connectGen++;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.cleanupAudioOnly();
    this.muted = false;
    this.micAvailable = false;
    this.seenToolCallIds.clear();
    this.recentToolTimestamps.clear();
    this.lastPlaybackEndMs = 0;
    useVoiceStore.getState().reset();
  }

  private startMicCapture(): void {
    if (!this.inputCtx || !this.micStream) return;

    this.sourceNode = this.inputCtx.createMediaStreamSource(this.micStream);
    // 4096 samples @ 48kHz = ~85ms chunks for smooth real-time streaming
    this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);

    this.silentGain = this.inputCtx.createGain();
    this.silentGain.gain.value = 0;

    this.sourceNode.connect(this.processor);
    this.processor.connect(this.silentGain);
    this.silentGain.connect(this.inputCtx.destination);

    const actualRate = this.inputCtx.sampleRate;

    this.processor.onaudioprocess = (event) => {
      if (this.muted || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const channelData = event.inputBuffer.getChannelData(0);

      let sumSq = 0;
      for (let i = 0; i < channelData.length; i += 4) {
        sumSq += channelData[i] * channelData[i];
      }
      const rms = Math.sqrt(sumSq / (channelData.length / 4));
      const now = performance.now();

      // Suppress low-level speaker echo while the assistant is speaking (still allows clear user barge-in)
      const inPlaybackEchoWindow =
        this.activeSources.size > 0 || now - this.lastPlaybackEndMs < ECHO_TAIL_GUARD_MS;
      if (inPlaybackEchoWindow && rms < BARGE_IN_RMS_THRESHOLD) {
        if (now - this.lastLevelSync >= 75) {
          this.lastLevelSync = now;
          useVoiceStore.getState().setVoiceLevel(0);
        }
        return;
      }

      if (now - this.lastLevelSync >= 75) {
        this.lastLevelSync = now;
        const normalized = Math.min(1, rms * 5.2);
        useVoiceStore.getState().setVoiceLevel(normalized);
      }

      const pcm16 = downsampleFloat32ToInt16(
        channelData,
        actualRate,
        INPUT_TARGET_RATE
      );
      const base64 = int16ToBase64(pcm16);
      this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
    };
  }

  private scheduleAudioChunk(base64Pcm24k: string): void {
    const ctx = this.outputCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const float32 = base64ToFloat32PCM(base64Pcm24k);
    if (float32.length === 0) return;

    // Web Audio resamples a 24kHz AudioBuffer cleanly to any hardware output rate
    const audioBuffer = ctx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(new Float32Array(float32), 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.lastPlaybackEndMs = performance.now();
        if (useVoiceStore.getState().status === 'speaking') {
          useVoiceStore.getState().setStatus('listening', null);
        }
      }
    };
    source.start(startAt);
  }

  private flushPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.lastPlaybackEndMs = performance.now();
  }

  private handleToolCalls(calls: IncomingToolCall[]): void {
    const now = performance.now();
    // Prune stale deduplication fingerprints
    for (const [key, ts] of this.recentToolTimestamps.entries()) {
      if (now - ts > TOOL_DEDUP_WINDOW_MS) {
        this.recentToolTimestamps.delete(key);
      }
    }

    const responses = calls.map((call) => {
      const name = call.name ?? '';
      const fingerprint = `${name}:${stableArgsKey(call.args)}`;
      const isReadOnly = name === 'get_workspace_status';

      // 1. Deduplicate identical toolCall IDs
      if (call.id && this.seenToolCallIds.has(call.id)) {
        return {
          id: call.id,
          name,
          response: { ok: true, deduplicated: true, summary: 'Command already applied.' },
        };
      }
      if (call.id) {
        this.seenToolCallIds.add(call.id);
        if (this.seenToolCallIds.size > 200) {
          const oldest = this.seenToolCallIds.values().next().value;
          if (oldest) this.seenToolCallIds.delete(oldest);
        }
      }

      // 2. Deduplicate identical mutating commands emitted within TOOL_DEDUP_WINDOW_MS
      const lastExec = this.recentToolTimestamps.get(fingerprint);
      if (!isReadOnly && lastExec !== undefined && now - lastExec < TOOL_DEDUP_WINDOW_MS) {
        return {
          id: call.id,
          name,
          response: { ok: true, deduplicated: true, summary: 'Command already executed a moment ago.' },
        };
      }
      if (!isReadOnly) {
        this.recentToolTimestamps.set(fingerprint, now);
      }

      const { toolResponse, badgeText } = executeJarvisToolCall(call);
      useVoiceStore.getState().setLastToolBadge(badgeText);
      return toolResponse;
    });

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'toolResponse',
          functionResponses: responses,
        })
      );
    }
  }

  private cleanupAudioOnly(): void {
    this.flushPlayback();
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
  }
}

export const jarvisVoiceClient = new JarvisVoiceClient();
