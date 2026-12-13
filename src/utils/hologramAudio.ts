class HologramAudio {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playPinch() {
    this.tone(880, 1220, 0.06, 0.035, 'sine');
  }

  public playSelect() {
    this.tone(540, 820, 0.08, 0.04, 'triangle');
  }

  public playSplit() {
    this.tone(420, 960, 0.18, 0.055, 'sawtooth');
    setTimeout(() => this.tone(760, 1340, 0.14, 0.04, 'sine'), 65);
  }

  public playMerge() {
    this.tone(980, 460, 0.2, 0.055, 'sine');
    setTimeout(() => this.tone(640, 320, 0.16, 0.045, 'triangle'), 70);
  }

  public playDelete() {
    this.tone(360, 130, 0.22, 0.06, 'sawtooth');
  }

  public playCreate() {
    this.tone(620, 980, 0.1, 0.035, 'sine');
  }

  private tone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType
  ) {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        now + durationSec
      );
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore audio errors if blocked before user gesture
    }
  }
}

export const hologramAudio = new HologramAudio();
