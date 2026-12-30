import type { CaptureVfxStyle } from './types';

/**
 * 100% Procedural Web Audio synthesizer for tactile tabletop sounds:
 * - Wooden/acrylic dice rattle & bounce
 * - Glass marble clink-clack hops on wood
 * - Signature per-color elemental capture effects (lightning, flame, tidal, frost, void, etc.)
 * - Center shortcut crystalline chime
 * - Meta arrival chord & Victory fanfare
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    peakGain: number,
  ): void {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      startTime + duration,
    );

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  public playDiceRoll(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const knocks = [0, 0.08, 0.17, 0.28, 0.41, 0.56];
    knocks.forEach((offset, idx) => {
      const t = now + offset;
      const gain = ctx.createGain();
      const osc = ctx.createOscillator();
      const pitch = 290 + (idx % 3) * 75 + (Math.random() - 0.5) * 35;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitch, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.045);

      const amp = 0.14 * (1 - idx * 0.11);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(amp, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    });
  }

  public playMarbleHop(stepIndex = 0): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Glass harmonic ping
    const glassOsc = ctx.createOscillator();
    const glassGain = ctx.createGain();
    const baseFreq = 920 + Math.min(stepIndex, 8) * 65 + (Math.random() - 0.5) * 24;
    glassOsc.type = 'sine';
    glassOsc.frequency.setValueAtTime(baseFreq, now);
    glassOsc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + 0.04);

    glassGain.gain.setValueAtTime(0.0001, now);
    glassGain.gain.linearRampToValueAtTime(0.085, now + 0.004);
    glassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    glassOsc.connect(glassGain);
    glassGain.connect(ctx.destination);
    glassOsc.start(now);
    glassOsc.stop(now + 0.095);

    // Subtle wooden dimple thud
    const woodOsc = ctx.createOscillator();
    const woodGain = ctx.createGain();
    woodOsc.type = 'triangle';
    woodOsc.frequency.setValueAtTime(210, now);
    woodOsc.frequency.exponentialRampToValueAtTime(95, now + 0.045);

    woodGain.gain.setValueAtTime(0.0001, now);
    woodGain.gain.linearRampToValueAtTime(0.09, now + 0.003);
    woodGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    woodOsc.connect(woodGain);
    woodGain.connect(ctx.destination);
    woodOsc.start(now);
    woodOsc.stop(now + 0.055);
  }

  public playCapture(style: CaptureVfxStyle = 'lightning'): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp marble impact snap shared across all captures
    const clack = ctx.createOscillator();
    const clackGain = ctx.createGain();
    clack.type = 'sine';
    clack.frequency.setValueAtTime(1750, now);
    clack.frequency.exponentialRampToValueAtTime(380, now + 0.12);
    clackGain.gain.setValueAtTime(0.001, now);
    clackGain.gain.linearRampToValueAtTime(0.15, now + 0.004);
    clackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    clack.connect(clackGain);
    clackGain.connect(ctx.destination);
    clack.start(now);
    clack.stop(now + 0.15);

    // Signature elemental layer per color
    if (style === 'lightning') {
      // Electric crackle + deep thunder punch
      this.playNoiseBurst(ctx, now, 0.24, 'bandpass', 3200, 480, 0.18);
      const zap = ctx.createOscillator();
      const zapGain = ctx.createGain();
      zap.type = 'sawtooth';
      zap.frequency.setValueAtTime(1400, now);
      zap.frequency.exponentialRampToValueAtTime(95, now + 0.22);
      zapGain.gain.setValueAtTime(0.001, now);
      zapGain.gain.linearRampToValueAtTime(0.12, now + 0.008);
      zapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      zap.connect(zapGain);
      zapGain.connect(ctx.destination);
      zap.start(now);
      zap.stop(now + 0.26);
    } else if (style === 'flame' || style === 'solar') {
      // Fiery roaring burst + warm low slam
      this.playNoiseBurst(ctx, now, 0.32, 'lowpass', 1900, 260, 0.2);
      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = 'triangle';
      boom.frequency.setValueAtTime(style === 'solar' ? 320 : 210, now);
      boom.frequency.exponentialRampToValueAtTime(58, now + 0.28);
      boomGain.gain.setValueAtTime(0.001, now);
      boomGain.gain.linearRampToValueAtTime(0.16, now + 0.01);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      boom.connect(boomGain);
      boomGain.connect(ctx.destination);
      boom.start(now);
      boom.stop(now + 0.32);
    } else if (style === 'tidal') {
      // Swirling splash noise + buoyant rising bubble glide
      this.playNoiseBurst(ctx, now, 0.3, 'bandpass', 650, 2200, 0.16);
      const splash = ctx.createOscillator();
      const splashGain = ctx.createGain();
      splash.type = 'sine';
      splash.frequency.setValueAtTime(280, now + 0.02);
      splash.frequency.exponentialRampToValueAtTime(740, now + 0.24);
      splashGain.gain.setValueAtTime(0.001, now + 0.02);
      splashGain.gain.linearRampToValueAtTime(0.11, now + 0.05);
      splashGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      splash.connect(splashGain);
      splashGain.connect(ctx.destination);
      splash.start(now + 0.02);
      splash.stop(now + 0.3);
    } else if (style === 'frost') {
      // Crystalline shattering high chimes
      [1567.98, 2093.0, 2637.02].forEach((freq, i) => {
        const t = now + i * 0.04;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.095, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.28);
      });
    } else if (style === 'void' || style === 'eclipse') {
      // Mystical downward-then-upward arcane warp
      const warp = ctx.createOscillator();
      const warpGain = ctx.createGain();
      warp.type = style === 'void' ? 'sine' : 'sawtooth';
      warp.frequency.setValueAtTime(520, now);
      warp.frequency.exponentialRampToValueAtTime(115, now + 0.14);
      warp.frequency.exponentialRampToValueAtTime(640, now + 0.34);
      warpGain.gain.setValueAtTime(0.001, now);
      warpGain.gain.linearRampToValueAtTime(0.11, now + 0.02);
      warpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
      warp.connect(warpGain);
      warpGain.connect(ctx.destination);
      warp.start(now);
      warp.stop(now + 0.38);
    } else {
      // Vine / Nova / Celestial: sparkling ascending arpeggio
      const chord =
        style === 'celestial'
          ? [659.25, 987.77, 1318.51, 1975.53]
          : style === 'nova'
            ? [587.33, 880, 1174.66]
            : [440, 554.37, 659.25, 880];
      chord.forEach((freq, i) => {
        const t = now + 0.03 + i * 0.05;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = style === 'celestial' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.1, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    }
  }

  public playCenterShortcut(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [659.25, 987.77, 1318.51];
    chord.forEach((freq, i) => {
      const t = now + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playMetaGoal(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  public playVictory(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const melody = [
      { f: 523.25, t: 0, d: 0.16 },
      { f: 659.25, t: 0.14, d: 0.16 },
      { f: 783.99, t: 0.28, d: 0.16 },
      { f: 1046.5, t: 0.44, d: 0.55 },
    ];
    for (const n of melody) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.f, now + n.t);
      gain.gain.setValueAtTime(0.001, now + n.t);
      gain.gain.linearRampToValueAtTime(0.14, now + n.t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.02);
    }
  }
}

export const soundEngine = new SoundEngine();
