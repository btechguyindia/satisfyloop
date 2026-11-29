// Procedural instrument presets. Each returns a stop function.
import { createNoiseBuffer } from './noise.js';

function envParam(param, now, start, peak, attack, decay, sustain, release, duration) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(Math.max(0.0001, start), now);
  param.linearRampToValueAtTime(Math.max(0.0001, peak), now + attack);
  param.exponentialRampToValueAtTime(Math.max(0.0001, sustain), now + attack + decay);
  const relStart = now + Math.max(attack + decay, duration);
  param.setValueAtTime(Math.max(0.0001, sustain), relStart);
  param.exponentialRampToValueAtTime(0.0001, relStart + release);
}

export function playNote(ctx, destination, preset, freq, velocity = 0.7, when = 0) {
  const now = Math.max(ctx.currentTime, when);
  const v = Math.max(0.02, Math.min(1, velocity));
  const out = ctx.createGain();
  out.connect(destination);

  const presets = {
    softBell: () => {
      const dur = 1.2;
      [1, 2, 2.4, 3.8].forEach((ratio, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, now);
        const gain = v * [0.5, 0.18, 0.12, 0.06][i];
        envParam(g.gain, now, 0.0001, gain, 0.005, 0.25, gain * 0.2, 1.0, dur * 0.5);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + dur + 1.1);
      });
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.1, 0.9, 0.8, dur);
    },
    marimba: () => {
      const dur = 0.5;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine'; osc2.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 4, now);
      envParam(g.gain, now, 0.0001, v * 0.9, 0.002, 0.12, v * 0.05, 0.35, dur);
      const g2 = ctx.createGain();
      envParam(g2.gain, now, 0.0001, v * 0.15, 0.001, 0.05, 0.0001, 0.1, 0.08);
      osc.connect(g); osc2.connect(g2); g.connect(out); g2.connect(out);
      osc.start(now); osc2.start(now); osc.stop(now + 1.2); osc2.stop(now + 0.3);
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.1, 0.9, 0.2, dur);
    },
    pluck: () => {
      const dur = 0.35;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(8000, freq * 8), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(200, freq * 1.5), now + 0.25);
      envParam(g.gain, now, 0.0001, v * 0.8, 0.002, 0.08, v * 0.03, 0.25, dur);
      osc.connect(filter); filter.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.8);
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.05, 0.8, 0.2, dur);
    },
    glass: () => {
      const dur = 1.5;
      [1, 2.01, 3.99, 5.7].forEach((ratio, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, now);
        const gain = v * [0.35, 0.12, 0.06, 0.03][i];
        envParam(g.gain, now, 0.0001, gain, 0.01, 0.4, gain * 0.15, 1.2, dur * 0.6);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + dur + 1.3);
      });
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.2, 0.85, 1.0, dur);
    },
    kalimba: () => {
      const dur = 0.9;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      const g2 = ctx.createGain();
      osc.type = 'sine'; osc2.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 2, now);
      envParam(g.gain, now, 0.0001, v * 0.7, 0.001, 0.2, v * 0.08, 0.7, dur);
      envParam(g2.gain, now, 0.0001, v * 0.15, 0.001, 0.08, 0.0001, 0.2, 0.15);
      osc.connect(g); osc2.connect(g2); g.connect(out); g2.connect(out);
      osc.start(now); osc2.start(now); osc.stop(now + 1.4); osc2.stop(now + 0.4);
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.1, 0.9, 0.5, dur);
    },
    pad: () => {
      const dur = 1.8;
      [1, 1.001, 2, 0.5].forEach((ratio, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const f = ctx.createBiquadFilter();
        osc.type = i < 2 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq * ratio, now);
        f.type = 'lowpass';
        f.frequency.setValueAtTime(1800, now);
        f.frequency.linearRampToValueAtTime(900, now + dur);
        const gain = v * [0.12, 0.12, 0.06, 0.08][i];
        envParam(g.gain, now, 0.0001, gain, 0.08, 0.4, gain * 0.6, 1.2, dur);
        osc.connect(f); f.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + dur + 1.4);
      });
      envParam(out.gain, now, 0.0001, 1, 0.02, 0.2, 0.9, 0.8, dur);
    },
    nostalgia: () => {
      // Warm, slightly detuned electric-piano/pluck hybrid: bright but soft,
      // inspired by nostalgic upbeat pop without using any licensed audio.
      const dur = 1.25;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(9000, freq * 7), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(700, freq * 2.2), now + 0.55);
      filter.connect(out);
      [
        { ratio: 1, type: 'triangle', gain: 0.52, decay: 0.3 },
        { ratio: 1.005, type: 'sine', gain: 0.3, decay: 0.42 },
        { ratio: 2, type: 'sine', gain: 0.14, decay: 0.22 },
        { ratio: 3.01, type: 'sine', gain: 0.06, decay: 0.14 },
      ].forEach((p, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(freq * p.ratio, now);
        const gain = v * p.gain;
        envParam(g.gain, now, 0.0001, gain, 0.004 + i * 0.002, p.decay, gain * 0.18, 0.75, dur * 0.45);
        osc.connect(g); g.connect(filter);
        osc.start(now); osc.stop(now + dur + 0.9);
      });
      envParam(out.gain, now, 0.0001, 1, 0.002, 0.12, 0.88, 0.75, dur);
    },
    sparkle: () => {
      const dur = 0.9;
      [1, 2.02, 3.01, 4.98, 6.03].forEach((ratio, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, now);
        const gain = v * [0.26, 0.16, 0.1, 0.06, 0.035][i];
        envParam(g.gain, now, 0.0001, gain, 0.002, 0.09 + i * 0.02, gain * 0.12, 0.6, dur * 0.4);
        osc.connect(g); g.connect(out);
        osc.start(now); osc.stop(now + dur + 0.8);
      });
      envParam(out.gain, now, 0.0001, 1, 0.001, 0.06, 0.8, 0.5, dur);
    },
  };

  (presets[preset] || presets.softBell)();
}

export function playClick(ctx, destination, velocity = 0.5, when = 0, seed = 100) {
  const now = Math.max(ctx.currentTime, when);
  const v = Math.max(0.01, Math.min(1, velocity));
  const buf = createNoiseBuffer(ctx, 0.05, 'white', seed);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(2500 + v * 2000, now);
  filter.Q.setValueAtTime(1.5, now);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(v * 0.25, now + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
  src.connect(filter); filter.connect(g); g.connect(destination);
  src.start(now); src.stop(now + 0.05);
}

export function playWhoosh(ctx, destination, velocity = 0.3, when = 0, seed = 200) {
  const now = Math.max(ctx.currentTime, when);
  const v = Math.max(0.01, Math.min(1, velocity));
  const buf = createNoiseBuffer(ctx, 0.4, 'pink', seed);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(400, now);
  filter.frequency.exponentialRampToValueAtTime(2200, now + 0.15);
  filter.frequency.exponentialRampToValueAtTime(300, now + 0.35);
  filter.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(v * 0.12, now + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
  src.connect(filter); filter.connect(g); g.connect(destination);
  src.start(now); src.stop(now + 0.4);
}

export const MEME_SOUNDS = ['none', 'faahhh', 'meow', 'meowMeow', 'bark', 'vineBoom', 'bruh', 'airhorn', 'bonk', 'popCat', 'sadTrombone'];

export function playMeme(ctx, destination, name = 'faahhh', velocity = 0.7, when = 0, seed = 300) {
  const now = Math.max(ctx.currentTime, when);
  const v = Math.max(0.05, Math.min(1, velocity));
  const out = ctx.createGain();
  out.connect(destination);

  const noise = (dur, type = 'white', freq = 800, q = 1, gain = 0.2) => {
    const buf = createNoiseBuffer(ctx, dur, type, seed);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain * v;
    src.connect(f); f.connect(g); g.connect(out);
    src.start(now); src.stop(now + dur);
    return { src, f, g };
  };

  const tone = (freq, type = 'sine', dur = 0.3, gain = 0.2) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain * v, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(out);
    o.start(now); o.stop(now + dur + 0.05);
    return { o, g };
  };

  switch (name) {
    case 'faahhh': {
      // descending "faaaah" synthesized vocal-ish slide
      const o = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o2.type = 'square';
      o.frequency.setValueAtTime(520, now);
      o.frequency.exponentialRampToValueAtTime(120, now + 0.9);
      o2.frequency.setValueAtTime(1040, now);
      o2.frequency.exponentialRampToValueAtTime(240, now + 0.9);
      f.type = 'lowpass'; f.frequency.setValueAtTime(1800, now); f.frequency.exponentialRampToValueAtTime(500, now + 0.9);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.22 * v, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(out);
      o.start(now); o2.start(now); o.stop(now + 1.1); o2.stop(now + 1.1);
      noise(0.9, 'pink', 700, 0.7, 0.08);
      break;
    }
    case 'meow': {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(450, now);
      o.frequency.exponentialRampToValueAtTime(720, now + 0.12);
      o.frequency.exponentialRampToValueAtTime(380, now + 0.35);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.2 * v, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      o.connect(g); g.connect(out);
      o.start(now); o.stop(now + 0.45);
      break;
    }
    case 'meowMeow': {
      [0, 0.22].forEach((off, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(420 + i * 40, now + off);
        o.frequency.exponentialRampToValueAtTime(760, now + off + 0.1);
        o.frequency.exponentialRampToValueAtTime(360, now + off + 0.28);
        g.gain.setValueAtTime(0.0001, now + off);
        g.gain.linearRampToValueAtTime(0.18 * v, now + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.32);
        o.connect(g); g.connect(out);
        o.start(now + off); o.stop(now + off + 0.35);
      });
      break;
    }
    case 'bark': {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      o.type = 'square';
      o.frequency.setValueAtTime(180, now);
      o.frequency.exponentialRampToValueAtTime(90, now + 0.12);
      f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 1.2;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.25 * v, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      o.connect(f); f.connect(g); g.connect(out);
      o.start(now); o.stop(now + 0.2);
      noise(0.12, 'white', 900, 0.8, 0.12);
      break;
    }
    case 'vineBoom': {
      tone(55, 'sine', 1.2, 0.5);
      tone(58, 'sine', 1.2, 0.3);
      noise(0.5, 'brown', 120, 0.5, 0.15);
      break;
    }
    case 'bruh': {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, now);
      o.frequency.exponentialRampToValueAtTime(70, now + 0.35);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.2 * v, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      o.connect(g); g.connect(out);
      o.start(now); o.stop(now + 0.5);
      break;
    }
    case 'airhorn': {
      [440, 554, 659].forEach(freq => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.12 * v, now + 0.01);
        g.gain.setValueAtTime(0.12 * v, now + 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
        o.connect(g); g.connect(out);
        o.start(now); o.stop(now + 0.6);
      });
      break;
    }
    case 'bonk': {
      tone(600, 'triangle', 0.08, 0.25);
      tone(180, 'sine', 0.15, 0.2);
      noise(0.05, 'white', 1200, 1, 0.08);
      break;
    }
    case 'popCat': {
      tone(900, 'square', 0.04, 0.15);
      tone(500, 'triangle', 0.06, 0.12);
      noise(0.03, 'white', 2000, 1.2, 0.1);
      break;
    }
    case 'sadTrombone': {
      [220, 207, 196, 185].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        const t0 = now + i * 0.22;
        o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.12 * v, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
        o.connect(g); g.connect(out);
        o.start(t0); o.stop(t0 + 0.3);
      });
      break;
    }
    default:
      break;
  }
}
