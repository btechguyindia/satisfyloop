import { createReverbImpulse, createNoiseBuffer } from './noise.js';
import { playNote, playClick, playWhoosh, playMeme, MEME_SOUNDS } from './instruments.js';
import { scaleFreq, ROOT_NOTES } from '../utils/scales.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.limiter = null;
    this.reverb = null;
    this.reverbGain = null;
    this.dryGain = null;
    this.recordDest = null;
    this.ambientGain = null;
    this.ambientNodes = [];
    this.asmrGain = null;
    this.noiseBuf = null;
    this.settings = {
      scale: 'pentatonic',
      root: 'C',
      instrument: 'softBell',
      bpm: 80,
      volume: 0.8,
      ambient: 0.35,
      asmr: 0.25,
      memeSound: 'none',
      memeLevel: 0.35,
    };
    this.enabled = true;
    this.started = false;
    this.eventSeed = 1000;
  }

  async ensureRunning() {
    if (!this.ctx || this.ctx.state === 'closed') this._init();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.started = true;
    return this.ctx;
  }

  _init() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this._bus = null;
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.settings.volume;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.25;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.1;

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.92;
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = createReverbImpulse(ctx, 2.8, 2.5, 42);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.22;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = this.settings.ambient;
    this.asmrGain = ctx.createGain();
    this.asmrGain.gain.value = this.settings.asmr;

    // Routing: sources -> dryGain -> compressor -> limiter -> master -> destination
    //                  -> reverb -> reverbGain -> compressor
    this.dryGain.connect(this.compressor);
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.compressor);
    this.compressor.connect(this.limiter);
    this.limiter.connect(this.master);
    this.master.connect(ctx.destination);

    this.recordDest = ctx.createMediaStreamDestination();
    this.master.connect(this.recordDest);

    this.noiseBuf = createNoiseBuffer(ctx, 2, 'pink', 43);
    this._startAmbient();
  }

  getRecordStream() {
    if (!this.ctx) this._init();
    return this.recordDest.stream;
  }

  updateSettings(next) {
    const prev = this.settings;
    this.settings = { ...prev, ...next };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.master) this.master.gain.setTargetAtTime(this.settings.volume, now, 0.05);
    if (this.ambientGain) this.ambientGain.gain.setTargetAtTime(this.settings.ambient, now, 0.1);
    if (this.asmrGain) this.asmrGain.gain.setTargetAtTime(this.settings.asmr, now, 0.1);
    const ambientChanged =
      (next.bpm !== undefined && next.bpm !== prev.bpm) ||
      (next.root !== undefined && next.root !== prev.root) ||
      (next.scale !== undefined && next.scale !== prev.scale);
    if (ambientChanged) this._restartAmbient();
  }

  _startAmbient() {
    this._stopAmbient();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const root = ROOT_NOTES[this.settings.root] ?? 60;
    const base = scaleFreq(this.settings.scale, root - 24, 0, 0); // low pad
    const freqs = [base, base * 1.5, base * 2];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = i === 1 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      osc.detune.value = (i - 1) * 4;
      filter.type = 'lowpass';
      filter.frequency.value = 600 + i * 200;
      filter.Q.value = 0.2;
      g.gain.value = [0.08, 0.04, 0.025][i] || 0.03;
      // Slow LFO on gain
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.05 + i * 0.02;
      lfoGain.gain.value = 0.01;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      osc.connect(filter); filter.connect(g); g.connect(this.ambientGain);
      g.connect(this.reverb);
      osc.start();
      lfo.start();
      this.ambientNodes.push(osc, lfo, g, filter, lfoGain);
    });
    // Soft bass pulse
    const bass = ctx.createOscillator();
    const bg = ctx.createGain();
    const bf = ctx.createBiquadFilter();
    bass.type = 'sine';
    bass.frequency.value = base / 2;
    bf.type = 'lowpass'; bf.frequency.value = 180;
    bg.gain.value = 0.03;
    bass.connect(bf); bf.connect(bg); bg.connect(this.ambientGain);
    bass.start();
    this.ambientNodes.push(bass, bg, bf);
  }

  _stopAmbient() {
    for (const n of this.ambientNodes) {
      try { if (n.stop) n.stop(); } catch {}
      try { if (n.disconnect) n.disconnect(); } catch {}
    }
    this.ambientNodes = [];
  }

  _restartAmbient() {
    if (this.ctx) this._startAmbient();
  }

  // Map a normalized value [0,1] to a scale degree
  noteForValue(value, range = 16, octaveOffset = 0) {
    const root = ROOT_NOTES[this.settings.root] ?? 60;
    const v = Math.max(0, Math.min(0.999, value));
    const degree = Math.floor(v * range);
    return scaleFreq(this.settings.scale, root, degree, octaveOffset);
  }

  triggerCollision(event) {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const vel = Math.max(0, Math.min(1, (event.velocity ?? event.speed ?? 0.5)));
    if (vel < 0.03) return;
    const value = event.value ?? event.pitch ?? 0.5;
    const freq = event.freq || this.noteForValue(value, event.range || 14, event.octave ?? 0);
    const volume = Math.min(1, 0.15 + vel * 0.85) * (event.gain ?? 1);
    playNote(this.ctx, this._eventDest(), this.settings.instrument, freq, volume, this.ctx.currentTime + (event.delay || 0));

    // ASMR layer on stronger hits
    if (vel > 0.15 && this.settings.asmr > 0.01) {
      const seed = (this.eventSeed++ % 100000) + 1;
      if ((event.type === 'click' || vel > 0.6)) playClick(this.ctx, this.asmrGain, vel * 0.7, this.ctx.currentTime, seed);
      else if (event.type === 'whoosh') playWhoosh(this.ctx, this.asmrGain, vel * 0.5, this.ctx.currentTime, seed);
    }

    // Meme SFX (synthesized) - occasional trigger to avoid spam
    if (this.settings.memeSound && this.settings.memeSound !== 'none') {
      const chance = 0.03 + (this.settings.memeLevel || 0.35) * 0.08;
      const seed = (this.eventSeed++ % 100000) + 1;
      const roll = ((seed * 9301 + 49297) % 233280) / 233280;
      if (vel > 0.25 && roll < chance) {
        playMeme(this.ctx, this._eventDest(), this.settings.memeSound, Math.min(1, vel * 0.9), this.ctx.currentTime, seed);
      }
    }
  }

  playMemeSound(name = this.settings.memeSound, velocity = 0.8) {
    if (!this.enabled || !name || name === 'none') return;
    if (!this.ctx) this._init();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      const seed = (this.eventSeed++ % 100000) + 1;
      playMeme(this.ctx, this._eventDest(), name, velocity, this.ctx.currentTime, seed);
    } catch (e) {
      console.warn('Meme SFX failed:', e);
    }
  }

  triggerASMR(type = 'click', velocity = 0.3) {
    if (!this.ctx || !this.enabled) return;
    const seed = (this.eventSeed++ % 100000) + 1;
    if (type === 'whoosh') playWhoosh(this.ctx, this.asmrGain, velocity, this.ctx.currentTime, seed);
    else playClick(this.ctx, this.asmrGain, velocity, this.ctx.currentTime, seed);
  }

  _eventDest() {
    // Connect note to both dry and reverb
    // We create a small fan-out gain per note isn't practical; instead use a bus.
    if (!this._bus) {
      this._bus = this.ctx.createGain();
      this._bus.gain.value = 1;
      this._bus.connect(this.dryGain);
      this._bus.connect(this.reverb);
    }
    return this._bus;
  }

  suspend() { if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); }

  async close() {
    this._stopAmbient();
    if (this.ctx) {
      try { await this.ctx.close(); } catch {}
    }
    this.ctx = null;
    this._bus = null;
  }
}
