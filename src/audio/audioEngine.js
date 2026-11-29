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
      backingLevel: 0.35,
    };
    this.enabled = true;
    this.started = false;
    this.eventSeed = 1000;
    this.memeBuffers = new Map();
    this.memeLoading = new Map();
    this.activeMemeSources = [];
    this.lastMemeAt = 0;
    this.lastCollisionAt = 0;
    this.backingBuffer = null;
    this.backingSource = null;
    this.backingGain = null;
    this.freqOsc = null;
    this.freqGain = null;
    this.freqStopTimer = null;
    this.memeFiles = {
      faahhh: '/meme-sounds/faahhh.mp3',
      meow: '/meme-sounds/meow.mp3',
      meowMeow: '/meme-sounds/meow.mp3',
      bark: '/meme-sounds/bark.mp3',
      vineBoom: '/meme-sounds/vine-boom.mp3',
      bruh: '/meme-sounds/bruh.mp3',
      airhorn: '/meme-sounds/airhorn.mp3',
      bonk: '/meme-sounds/bonk.mp3',
      popCat: '/meme-sounds/pop-cat.mp3',
      sadTrombone: '/meme-sounds/sad-trombone.mp3',
    };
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
    this.master.gain.value = this.enabled ? this.settings.volume : 0;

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
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? this.settings.volume : 0, now, 0.05);
    if (this.ambientGain) this.ambientGain.gain.setTargetAtTime(this.settings.ambient, now, 0.1);
    if (this.asmrGain) this.asmrGain.gain.setTargetAtTime(this.settings.asmr, now, 0.1);
    if (this.backingGain) this.backingGain.gain.setTargetAtTime(this.settings.backingLevel ?? 0.35, now, 0.05);
    const ambientChanged =
      (next.bpm !== undefined && next.bpm !== prev.bpm) ||
      (next.root !== undefined && next.root !== prev.root) ||
      (next.scale !== undefined && next.scale !== prev.scale);
    if (ambientChanged) this._restartAmbient();
    if (next.memeSound !== undefined && next.memeSound !== 'none') {
      this.loadMeme(next.memeSound === 'meowMeow' ? 'meow' : next.memeSound);
    }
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

    // If a meme sound is selected, use it for interactions instead of the normal note.
    if (this.settings.memeSound && this.settings.memeSound !== 'none') {
      const nowMs = performance.now();
      const cooldown = 180; // ms, prevents overlap/flutter
      if (nowMs - this.lastMemeAt >= cooldown && vel > 0.08) {
        this.lastMemeAt = nowMs;
        this.playMemeSound(this.settings.memeSound, Math.min(0.85, 0.35 + vel * 0.45));
      }
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastCollisionAt < 35) return; // global throttle to prevent crackle/overload
    this.lastCollisionAt = nowMs;

    try {
      const value = event.value ?? event.pitch ?? 0.5;
      const freq = event.freq || this.noteForValue(value, event.range || 14, event.octave ?? 0);
      const volume = Math.min(0.85, (0.12 + vel * 0.7) * (event.gain ?? 1));
      playNote(this.ctx, this._eventDest(), event.instrument || this.settings.instrument, freq, volume, this.ctx.currentTime + (event.delay || 0));

      // ASMR layer on stronger hits
      if (vel > 0.2 && this.settings.asmr > 0.01) {
        const seed = (this.eventSeed++ % 100000) + 1;
        if ((event.type === 'click' || vel > 0.75)) playClick(this.ctx, this.asmrGain, vel * 0.45, this.ctx.currentTime, seed);
        else if (event.type === 'whoosh') playWhoosh(this.ctx, this.asmrGain, vel * 0.35, this.ctx.currentTime, seed);
      }
    } catch (e) {
      console.warn('Collision audio failed:', e);
    }
  }

  async loadMeme(name) {
    if (!name || name === 'none') return null;
    const file = this.memeFiles[name];
    if (!file) return null;
    if (this.memeBuffers.has(name)) return this.memeBuffers.get(name);
    if (this.memeLoading.has(name)) return this.memeLoading.get(name);
    if (!this.ctx) this._init();
    const p = (async () => {
      try {
        const res = await fetch(file);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr.slice(0));
        this.memeBuffers.set(name, buf);
        return buf;
      } catch (e) {
        console.warn('Failed to load meme sound', name, e);
        this.memeBuffers.set(name, null);
        return null;
      } finally {
        this.memeLoading.delete(name);
      }
    })();
    this.memeLoading.set(name, p);
    return p;
  }

  _playMemeBuffer(name, velocity = 0.8, when = null) {
    const buf = this.memeBuffers.get(name);
    if (!buf || !this.ctx) return false;
    const t = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);

    // Prevent speaker flutter/clipping from too many overlapping loud samples.
    this.activeMemeSources = this.activeMemeSources.filter(s => {
      try { return s.playing; } catch { return false; }
    });
    while (this.activeMemeSources.length >= 2) {
      const old = this.activeMemeSources.shift();
      try { old.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.015); old.src.stop(this.ctx.currentTime + 0.06); } catch {}
      try { old.playing = false; } catch {}
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    const gainMul = { vineBoom: 0.45, airhorn: 0.35, bruh: 0.5, bonk: 0.55, sadTrombone: 0.55, faahhh: 0.5, meow: 0.55, bark: 0.55, popCat: 0.6 }[name] ?? 0.5;
    const v = Math.max(0.03, Math.min(0.6, velocity * gainMul));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.005);
    const dur = Math.max(0.05, buf.duration);
    const stopAt = t + dur;
    g.gain.setValueAtTime(v, Math.max(t + 0.005, stopAt - 0.03));
    g.gain.linearRampToValueAtTime(0.0001, stopAt);
    src.connect(g);
    g.connect(this._eventDest());
    const entry = { src, gain: g, playing: true };
    src.onended = () => { entry.playing = false; };
    this.activeMemeSources.push(entry);
    try { src.start(t); src.stop(stopAt + 0.02); } catch { entry.playing = false; return false; }
    return true;
  }

  async loadBackingTrack(file) {
    if (!file) throw new Error('No audio file selected');
    await this.ensureRunning();
    const arr = await file.arrayBuffer();
    const buf = await this.ctx.decodeAudioData(arr.slice(0));
    this.stopBackingTrack();
    this.backingBuffer = buf;
    return buf.duration;
  }

  startBackingTrack({ loop = true, offset = 0 } = {}) {
    if (!this.ctx || !this.backingBuffer) return false;
    this.stopBackingTrack();
    const src = this.ctx.createBufferSource();
    src.buffer = this.backingBuffer;
    src.loop = loop;
    const gain = this.ctx.createGain();
    gain.gain.value = this.settings.backingLevel ?? 0.35;
    src.connect(gain);
    gain.connect(this.dryGain);
    src.start(this.ctx.currentTime + 0.02, offset);
    this.backingSource = src;
    this.backingGain = gain;
    return true;
  }

  stopBackingTrack() {
    if (this.backingSource) {
      try { this.backingSource.stop(); } catch {}
      try { this.backingSource.disconnect(); } catch {}
    }
    if (this.backingGain) {
      try { this.backingGain.disconnect(); } catch {}
    }
    this.backingSource = null;
    this.backingGain = null;
  }

  playMemeSound(name = this.settings.memeSound, velocity = 0.8) {
    if (!this.enabled || !name || name === 'none') return;
    if (!this.ctx) this._init();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      // Special case: meowMeow plays twice
      if (name === 'meowMeow') {
        if (this._playMemeBuffer('meow', velocity, this.ctx.currentTime)) {
          this._playMemeBuffer('meow', velocity * 0.95, this.ctx.currentTime + 0.22);
          return;
        }
      } else if (this._playMemeBuffer(name, velocity)) {
        return;
      }
      // If not loaded yet, kick off load and fallback to synth for immediate feedback
      this.loadMeme(name === 'meowMeow' ? 'meow' : name);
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

  startFrequencyTone(hz = 432, { durationSec = 60, gain = 0.12 } = {}) {
    if (!this.ctx) this._init();
    this.stopFrequencyTone();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(20, Math.min(20000, Number(hz) || 432)), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.01, Math.min(0.3, gain)), t + 0.4);
    osc.connect(g);
    g.connect(this._eventDest());
    osc.start(t);
    this.freqOsc = osc;
    this.freqGain = g;
    if (this.freqStopTimer) { clearTimeout(this.freqStopTimer); this.freqStopTimer = null; }
    if (durationSec > 0) {
      const ms = Math.max(1, durationSec) * 1000;
      this.freqStopTimer = setTimeout(() => { this.stopFrequencyTone(); }, ms);
    }
    return true;
  }

  stopFrequencyTone() {
    if (this.freqStopTimer) { clearTimeout(this.freqStopTimer); this.freqStopTimer = null; }
    if (this.freqOsc && this.ctx) {
      const t = this.ctx.currentTime;
      try { this.freqGain?.gain.setTargetAtTime(0.0001, t, 0.05); } catch {}
      try { this.freqOsc.stop(t + 0.2); } catch {}
    }
    this.freqOsc = null;
    this.freqGain = null;
  }

  suspend() { if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); }

  async close() {
    this.stopFrequencyTone();
    this.stopBackingTrack();
    this._stopAmbient();
    if (this.ctx) {
      try { await this.ctx.close(); } catch {}
    }
    this.ctx = null;
    this._bus = null;
  }
}
