/**
 * MULTI-SAFE Cabin Active Buzzer Synthesizer (Web Audio API)
 * Muted by default to comply with browser autoplay policies; toggled by user.
 */

export class CabinBuzzer {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.lastBeepMs = 0;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled && !this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.enabled && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.enabled;
  }

  update(buzzerMode) {
    if (!this.enabled || !this.ctx || buzzerMode === 'OFF') return;
    const now = performance.now();

    let intervalMs = 1200;
    let freq = 880;
    let durSec = 0.08;

    if (buzzerMode === 'SLOW') {
      intervalMs = 1100;
      freq = 920;
      durSec = 0.09;
    } else if (buzzerMode === 'FAST') {
      intervalMs = 450;
      freq = 1320;
      durSec = 0.08;
    } else if (buzzerMode === 'URGENT') {
      intervalMs = 210;
      freq = 1850;
      durSec = 0.09;
    } else if (buzzerMode === 'FAULT') {
      intervalMs = 900;
      freq = 540;
      durSec = 0.14;
    }

    if (now - this.lastBeepMs < intervalMs) return;
    this.lastBeepMs = now;

    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = buzzerMode === 'URGENT' ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

      gain.gain.setValueAtTime(0.04, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + durSec);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + durSec);
    } catch {
      // Ignore audio errors when context is restricted
    }
  }
}
