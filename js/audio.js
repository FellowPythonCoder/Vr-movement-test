// Tiny synthesized sound effects (no audio files needed).
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.5; }

  _tone(freq, dur, type = 'sine', vol = 0.2, slideTo = 0, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  thump(strength = 0.5) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.15 + 0.5 * strength, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.15);
    this._tone(95, 0.1, 'sine', 0.25 * strength + 0.1, 45);
  }

  tag() { this._tone(520, 0.12, 'square', 0.15); this._tone(390, 0.2, 'square', 0.15, 0, 0.1); this._tone(200, 0.35, 'sawtooth', 0.12, 90, 0.2); }
  tagged() { this._tone(300, 0.15, 'sawtooth', 0.2, 120); this._tone(150, 0.4, 'square', 0.2, 60, 0.12); }
  tick() { this._tone(660, 0.09, 'sine', 0.18); }
  go() { this._tone(880, 0.35, 'triangle', 0.25); this._tone(1320, 0.4, 'triangle', 0.2, 0, 0.08); }
  end() { [523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.25, 'triangle', 0.18, 0, i * 0.12)); }
}
