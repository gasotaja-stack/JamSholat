class SoundEngine {
  private ctx: AudioContext | null = null;
  private customAudio: HTMLAudioElement | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public stopCustomAudio() {
    if (this.customAudio) {
      this.customAudio.pause();
      this.customAudio.currentTime = 0;
      this.customAudio = null;
    }
  }

  public playAdzanAlert(customDataUrl?: string | null) {
    this.stopCustomAudio();
    if (customDataUrl) {
      try {
        const audio = new Audio(customDataUrl);
        this.customAudio = audio;
        audio.play().catch(() => {
          this.playSynthesizedChime('adzan');
        });
        return;
      } catch {
        // Fallback to synthesized chime
      }
    }
    this.playSynthesizedChime('adzan');
  }

  public playIqomahTick() {
    this.playTone(880, 0.12, 'sine', 0.18);
  }

  public playIqomahFinal() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNote(ctx, 523.25, now, 0.35, 0.25);
    this.scheduleNote(ctx, 659.25, now + 0.3, 0.35, 0.25);
    this.scheduleNote(ctx, 783.99, now + 0.6, 0.9, 0.28);
  }

  public playSynthesizedChime(type: 'adzan' | 'test' = 'test') {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dignified mosque bell harmonic sequence (C5 - E5 - G5 - C6)
    const notes =
      type === 'adzan'
        ? [
            { freq: 523.25, start: 0, dur: 0.7 },
            { freq: 659.25, start: 0.45, dur: 0.7 },
            { freq: 783.99, start: 0.9, dur: 0.8 },
            { freq: 1046.5, start: 1.4, dur: 1.4 },
          ]
        : [
            { freq: 587.33, start: 0, dur: 0.45 },
            { freq: 880, start: 0.35, dur: 0.85 },
          ];

    for (const n of notes) {
      this.scheduleNote(ctx, n.freq, now + n.start, n.dur, 0.22);
    }
  }

  private playTone(freq: number, duration: number, type: OscillatorType, gainPeak: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private scheduleNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ) {
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.18, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.05);
    overtone.stop(startTime + duration + 0.05);
  }
}

export const soundEngine = new SoundEngine();
