// High-velocity, silky-smooth procedural animations.
// Every frame is rendered live from deterministic math with integer loop
// harmonics, so fast motion stays continuous and the 8s loop wraps seamlessly.

import { createRng } from '../utils/rng.js';
import { clearSolid, vignette } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

const LOOP_SEC = 8;
const TAU = Math.PI * 2;

function loopPhase(time, cycles = 1) {
  const u = (((Number(time) || 0) / LOOP_SEC) % 1 + 1) % 1;
  return TAU * cycles * u;
}

function orb(c, x, y, r, color, alpha = 1) {
  c.save();
  c.globalAlpha = alpha;
  c.shadowColor = color;
  c.shadowBlur = r * 0.9;
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, color);
  g.addColorStop(1, rgba(color, 0.35));
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.restore();
}

function sceneShell(def) {
  return {
    ...def,
    create() {
      let events = [];
      let cfg = {};
      let palette = null;
      let rng = null;
      let W = 1080;
      let H = 1920;
      let state = null;
      let lastEmit = -1;
      let lastTime = 0;

      const emit = (event, t) => {
        if (t - lastEmit < 0.07) return;
        lastEmit = t;
        for (const fn of events) fn(event);
      };

      function init(seed, config) {
        cfg = { ...config };
        rng = createRng(seed);
        palette = cfg.palette;
        W = cfg.width || W;
        H = cfg.height || H;
        state = def.build(rng, cfg, palette);
        state.size = cfg.size || 1;
        lastEmit = -1;
        lastTime = 0;
      }

      function update(dt, time) {
        if (!state) return;
        lastTime = Number(time) || 0;
        state.time = lastTime;
        def.step(state, { cfg, palette, W, H, time: lastTime, emit });
      }

      function render(ctx, w, h) {
        W = w; H = h;
        if (!state) return;
        def.draw(ctx, state, { cfg, palette, W, H, time: lastTime });
      }

      return {
        init,
        update,
        render,
        onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; },
        resize(w, h) { W = w; H = h; },
        reset(seed, config) { init(seed, config); },
      };
    },
  };
}

export const hyperVortex = sceneShell({
  id: 'hyperVortex',
  name: 'Hyper Vortex',
  description: 'Orbiting glossy orbs whip around nested harmonic rings with silky motion-blur trails.',
  build(rng, cfg, palette) {
    const ringCount = 3;
    const perRing = Math.max(8, Math.min(24, Math.round((cfg.count || 18) * 0.85)));
    const rings = [];
    for (let r = 0; r < ringCount; r++) {
      const orbs = [];
      for (let i = 0; i < perRing; i++) {
        orbs.push({
          offset: (i / perRing) * TAU + rng.float(-0.05, 0.05),
          color: palette.colors[(i + r) % palette.colors.length],
          size: rng.float(0.75, 1.35),
          wobble: rng.float(0.04, 0.16),
        });
      }
      rings.push({ radius: 0.18 + r * 0.13, dir: r % 2 ? -1 : 1, cycles: 2 + r, orbs });
    }
    return { rings, cycles: Math.max(2, Math.round(2 * (cfg.speed || 1))), prevGates: new Array(ringCount).fill(0) };
  },
  step(state, { cfg, time, emit }) {
    const phase = loopPhase(time, state.cycles);
    for (let r = 0; r < state.rings.length; r++) {
      const ring = state.rings[r];
      const gate = Math.floor((phase * ring.cycles * ring.dir) / TAU);
      if (gate !== state.prevGates[r] && (cfg.speed || 1) > 0) {
        state.prevGates[r] = gate;
        emit({ type: 'collision', velocity: 0.35 + r * 0.12, value: (r + 0.5) / state.rings.length, pitch: 0.25 + r * 0.2 }, time);
      }
    }
  },
  draw(ctx, state, { palette, W, H }) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const base = Math.min(W, H);
    const bg = ctx.createRadialGradient(cx, cy, base * 0.04, cx, cy, base * 0.85);
    bg.addColorStop(0, rgba(palette.colors[0], 0.18));
    bg.addColorStop(0.55, palette.bg);
    bg.addColorStop(1, '#03040a');
    clearSolid(ctx, W, H, bg);

    // Guide rings
    ctx.save();
    for (const ring of state.rings) {
      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      ctx.lineWidth = Math.max(1, base * 0.0018);
      ctx.beginPath();
      ctx.arc(cx, cy, base * ring.radius, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    const phase = loopPhase(state.time || 0, state.cycles);
    orb(ctx, cx, cy, base * 0.048, palette.colors[0], 0.92);

    for (let ri = 0; ri < state.rings.length; ri++) {
      const ring = state.rings[ri];
      for (const o of ring.orbs) {
        const trailSteps = 7;
        for (let s = trailSteps; s >= 0; s--) {
          const tp = phase - (s / trailSteps) * 0.32 * ring.dir;
          const a = tp * ring.cycles * ring.dir + o.offset + o.wobble * Math.sin(tp * 2 + o.offset);
          const rad = base * ring.radius * (1 + 0.045 * Math.sin(tp * 3 + ri));
          const x = cx + Math.cos(a) * rad;
          const y = cy + Math.sin(a) * rad * 1.22;
          const r = base * 0.014 * o.size * (state.size || 1) * (1 - s * 0.085);
          orb(ctx, x, y, Math.max(1, r), o.color, s === 0 ? 1 : 0.075 * (1 - s / (trailSteps + 1)));
        }
      }
    }
    vignette(ctx, W, H, 0.32);
  },
});

export const turboRibbon = sceneShell({
  id: 'turboRibbon',
  name: 'Turbo Ribbon',
  description: 'Fast silk ribbons surge through smooth harmonic waves with sparkling crests.',
  build(rng, cfg, palette) {
    const bands = Math.max(5, Math.min(14, Math.round((cfg.count || 22) * 0.4)));
    const list = [];
    for (let i = 0; i < bands; i++) {
      list.push({
        y: (i + 0.5) / bands,
        amp: rng.float(0.035, 0.075),
        thickness: rng.float(0.035, 0.075) * (cfg.size || 1),
        freq: rng.pick([1, 2, 3]),
        dir: rng.chance() ? 1 : -1,
        offset: rng.float(0, TAU),
        color: palette.colors[i % palette.colors.length],
      });
    }
    return { bands: list, cycles: Math.max(2, Math.round(2 * (cfg.speed || 1))), prevCrest: 0 };
  },
  step(state, { cfg, time, emit }) {
    const phase = loopPhase(time, state.cycles);
    const crest = Math.floor((phase * 2) / TAU);
    if (crest !== state.prevCrest) {
      state.prevCrest = crest;
      emit({ type: 'whoosh', velocity: 0.42 * (cfg.speed || 1), value: 0.35 + (crest % 5) * 0.12, pitch: 0.4 }, time);
    }
  },
  draw(ctx, state, { palette, W, H }) {
    clearSolid(ctx, W, H, palette.bg);
    const phase = loopPhase(state.time || 0, state.cycles);
    for (const b of state.bands) {
      const baseY = b.y * H;
      const amp = b.amp * H;
      const th = b.thickness * H;
      const wave = (x, shift) => {
        const u = x / W;
        return baseY
          + amp * Math.sin(TAU * b.freq * u + phase * 2 * b.dir + b.offset + shift)
          + amp * 0.28 * Math.sin(TAU * (b.freq * 2) * u - phase * 4 * b.dir + b.offset);
      };

      ctx.save();
      ctx.beginPath();
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        const y = wave(x, 0) - th * 0.5;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = steps; i >= 0; i--) {
        const x = (i / steps) * W;
        ctx.lineTo(x, wave(x, 0) + th * 0.5);
      }
      ctx.closePath();
      const g = ctx.createLinearGradient(0, baseY - amp - th, 0, baseY + amp + th);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, b.color);
      g.addColorStop(1, rgba(b.color, 0.35));
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = g;
      ctx.fill();

      // Silky specular line riding the crest
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        const y = wave(x, -th * 0.22);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = Math.max(1.5, W * 0.002);
      ctx.stroke();
      ctx.restore();

      // Sparkle beads gliding along the wave
      for (let k = 0; k < 3; k++) {
        const u = (((k / 3) + (phase / TAU) * 0.5 * b.dir) % 1 + 1) % 1;
        const x = u * W;
        const y = wave(x, 0);
        orb(ctx, x, y, W * 0.011 * (state.size || 1), palette.colors[(k + 2) % palette.colors.length], 0.95);
      }
    }
    vignette(ctx, W, H, 0.3);
  },
});

export const machMosaic = sceneShell({
  id: 'machMosaic',
  name: 'Mach Mosaic',
  description: 'A high-speed tile wave flips in perfect sync with a liquid-smooth rolling sheen.',
  build(rng, cfg, palette) {
    const cols = Math.max(5, Math.min(11, Math.round(5 + (cfg.count || 18) * 0.14)));
    const rows = Math.round(cols * ((cfg.height || 1920) / (cfg.width || 1080)));
    const tiles = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        tiles.push({
          r, c,
          color: palette.colors[(r + c) % palette.colors.length],
          phase: rng.float(-0.18, 0.18),
        });
      }
    }
    return { cols, rows, tiles, cycles: Math.max(2, Math.round(2.5 * (cfg.speed || 1))), prevWave: 0 };
  },
  step(state, { cfg, time, emit }) {
    const phase = loopPhase(time, state.cycles);
    const wave = Math.floor((phase * 2) / TAU);
    if (wave !== state.prevWave) {
      state.prevWave = wave;
      emit({ type: 'click', velocity: 0.48 * (cfg.speed || 1), value: (wave % 8) / 8, pitch: 0.5 }, time);
    }
  },
  draw(ctx, state, { palette, W, H }) {
    clearSolid(ctx, W, H, palette.bg);
    const phase = loopPhase(state.time || 0, state.cycles);
    const cell = W / state.cols;
    const gap = cell * 0.075;
    const radius = cell * 0.18;
    for (const t of state.tiles) {
      // Integer-harmonic traveling flip: C1 continuous, never snaps.
      const a = phase * 2 - (t.c / state.cols) * TAU - (t.r / state.rows) * TAU * 0.65 + t.phase;
      const flip = Math.cos(a);
      const width = Math.max(cell * 0.04, (cell - gap) * (0.12 + 0.88 * Math.abs(flip)));
      const shade = 0.42 + 0.58 * (0.5 + 0.5 * flip);
      const x = (t.c + 0.5) * cell - width * 0.5;
      const y = (t.r + 0.5) * cell - (cell - gap) * 0.5;
      ctx.save();
      ctx.globalAlpha = shade;
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 14 * Math.abs(flip);
      ctx.fillStyle = flip >= 0 ? t.color : '#ffffff';
      ctx.beginPath();
      ctx.roundRect(x, y, width, cell - gap, radius);
      ctx.fill();
      ctx.restore();
    }
    vignette(ctx, W, H, 0.28);
  },
});

export const warpTunnel = sceneShell({
  id: 'warpTunnel',
  name: 'Warp Tunnel',
  description: 'Glowing rings accelerate out of a portal in a seamless hyper-speed rush.',
  build(rng, cfg, palette) {
    const rings = Math.max(16, Math.min(42, Math.round((cfg.count || 24) * 1.2)));
    return {
      count: rings,
      cycles: Math.max(2, Math.round(2 * (cfg.speed || 1))),
      twist: rng.float(0.6, 1.4) * (rng.chance() ? 1 : -1),
      streaks: Array.from({ length: 36 }, (_, i) => ({
        angle: (i / 36) * TAU + rng.float(-0.06, 0.06),
        offset: rng(),
        color: palette.colors[i % palette.colors.length],
      })),
      prevPulse: 0,
    };
  },
  step(state, { cfg, time, emit }) {
    const phase = loopPhase(time, state.cycles);
    const pulse = Math.floor((phase * state.cycles) / TAU) % state.count;
    if (pulse !== state.prevPulse) {
      state.prevPulse = pulse;
      emit({ type: 'collision', velocity: 0.3 + (pulse % 4) * 0.1, value: (pulse % 10) / 10, pitch: 0.55 }, time);
    }
  },
  draw(ctx, state, { palette, W, H }) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const maxR = Math.hypot(W, H) * 0.62;
    clearSolid(ctx, W, H, palette.bg);
    const phase = loopPhase(state.time || 0, state.cycles);
    const uBase = (phase / TAU) * state.cycles;

    // Radial speed lines
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const s of state.streaks) {
      const u = ((s.offset + uBase) % 1 + 1) % 1;
      const r0 = maxR * Math.pow(u, 1.7);
      const r1 = r0 + maxR * (0.04 + 0.12 * u);
      ctx.strokeStyle = rgba(s.color, 0.12 + 0.45 * u);
      ctx.lineWidth = Math.max(1.5, W * 0.002 * (0.5 + u));
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(s.angle) * r0, cy + Math.sin(s.angle) * r0);
      ctx.lineTo(cx + Math.cos(s.angle) * r1, cy + Math.sin(s.angle) * r1);
      ctx.stroke();
    }
    ctx.restore();

    for (let i = 0; i < state.count; i++) {
      const u = ((i / state.count + uBase) % 1 + 1) % 1;
      const r = maxR * Math.pow(u, 1.65);
      const color = palette.colors[i % palette.colors.length];
      const alpha = 0.08 + 0.8 * Math.pow(u, 0.7) * (1 - Math.pow(u, 6));
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.shadowColor = color;
      ctx.shadowBlur = 12 + 26 * u;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, W * (0.002 + 0.009 * u) * (state.size || 1));
      const start = phase * state.twist + i * 0.35;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, start + TAU * (0.58 + 0.35 * u));
      ctx.stroke();
      ctx.restore();
    }

    orb(ctx, cx, cy, W * 0.045 * (state.size || 1), palette.colors[0], 0.95);
    vignette(ctx, W, H, 0.35);
  },
});

export const HYPER_SCENES = [hyperVortex, turboRibbon, machMosaic, warpTunnel];
