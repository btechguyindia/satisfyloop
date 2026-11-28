import { createRng } from '../utils/rng.js';
import { rgba } from '../utils/color.js';
import { clearWithTrail, vignette } from '../engine/renderer.js';
import { project, drawSphere, drawCube, drawTunnelRing, drawGridFloor } from '../engine/pseudo3d.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 1 — Glossy spheres orbiting through depth.
export const orbitSpheres = {
  id: 'orbitSpheres',
  name: '3D Orbit Spheres',
  description: 'Glossy spheres orbit in depth with sparkling chimes.',
  create() {
    let rng, cfg, palette, W, H, events, t, orbs;
    events = events || [];
    const emit = (e) => events.forEach((fn) => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      t = 0;
      orbs = [];
      const n = clamp(Math.round(cfg.count || 20), 8, 48);
      for (let i = 0; i < n; i++) {
        orbs.push({
          a: rng() * Math.PI * 2,
          rad: W * (0.12 + rng() * 0.26),
          amp: H * (0.04 + rng() * 0.16),
          spd: 0.5 + rng() * 1.3,
          size: 10 + rng() * 16,
          phase: rng() * Math.PI * 2,
          value: i / Math.max(1, n - 1),
          color: palette.colors[Math.floor(rng() * palette.colors.length)],
          depth: 0, px: 0, py: 0, ps: 1, hit: false,
        });
      }
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      t += sdt;
      for (const o of orbs) {
        o.a += sdt * o.spd;
        const x = Math.cos(o.a) * o.rad;
        const y = Math.sin(o.a * 1.7 + o.phase) * o.amp;
        const z = Math.sin(o.a) * o.rad;
        const p = project(x, y, z, W, H);
        o.px = p.x; o.py = p.y; o.ps = p.scale;
        o.depth = z;
        if (Math.abs(z) < o.rad * 0.04 && !o.hit) {
          o.hit = true;
          emit({ type: 'collision', velocity: 0.3 + o.spd * 0.16, value: o.value, pitch: o.value, gain: 0.8, instrument: 'sparkle' });
        } else if (Math.abs(z) > o.rad * 0.1) {
          o.hit = false;
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.22);
      ctx.save();
      for (let ri = 0; ri < 3; ri++) {
        ctx.beginPath();
        for (let i = 0; i <= 90; i++) {
          const a = (i / 90) * Math.PI * 2;
          const rad = W * (0.16 + ri * 0.09);
          const p = project(Math.cos(a) * rad, Math.sin(a) * H * 0.1, Math.sin(a) * rad, w, h);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = rgba(palette.colors[ri % palette.colors.length], 0.11);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      const sorted = [...orbs].sort((a, b) => b.depth - a.depth);
      for (const o of sorted) {
        const r = Math.max(2, o.size * o.ps * (cfg.size || 1));
        const fade = clamp(1 - (o.depth / Math.max(1, W * 0.45) + 1) / 2, 0.25, 1);
        drawSphere(ctx, o.px, o.py, r, o.color, 0.5 + fade * 0.5);
      }
      vignette(ctx, w, h, 0.3);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  },
};

// 2 — Rotating cubes bouncing on a perspective floor.
export const cubeCascade = {
  id: 'cubeCascade',
  name: '3D Cube Cascade',
  description: 'Neon cubes tumble and bounce on an endless floor.',
  create() {
    let rng, cfg, palette, W, H, events, t, cubes;
    events = events || [];
    const emit = (e) => events.forEach((fn) => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      t = 0;
      cubes = [];
      const floor = H * 0.28;
      const n = clamp(Math.round(cfg.count || 18), 6, 40);
      for (let i = 0; i < n; i++) {
        cubes.push({
          x: (rng() - 0.5) * W * 0.7,
          y: -H * 0.5 - rng() * H * 0.9,
          z: -80 + rng() * 980,
          vx: (rng() - 0.5) * 70,
          vy: 20 + rng() * 50,
          vz: (rng() - 0.5) * 150,
          size: (14 + rng() * 20) * (cfg.size || 1),
          rx: rng() * Math.PI, ry: rng() * Math.PI,
          rvx: (rng() - 0.5) * 2.2, rvy: (rng() - 0.5) * 2.2,
          value: i / Math.max(1, n - 1),
          color: palette.colors[Math.floor(rng() * palette.colors.length)],
        });
      }
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      const floor = H * 0.28;
      t += sdt;
      for (const c of cubes) {
        c.vy += 520 * (cfg.gravity || 1) * sdt;
        c.x += c.vx * sdt;
        c.y += c.vy * sdt;
        c.z += c.vz * sdt;
        c.rx += c.rvx * sdt;
        c.ry += c.rvy * sdt;
        if (c.y > floor) {
          c.y = floor;
          if (Math.abs(c.vy) > 55) {
            emit({ type: 'collision', velocity: Math.min(1, Math.abs(c.vy) / 420), value: c.value, pitch: c.value, gain: 0.75, instrument: 'sparkle' });
          }
          c.vy = -c.vy * 0.7;
          c.vx *= 0.96;
          c.vz *= 0.96;
        }
        if (c.z < -180 || c.z > 1050 || Math.abs(c.x) > W * 0.8) {
          c.x = (rng() - 0.5) * W * 0.6;
          c.y = -H * 0.5;
          c.z = -60 + rng() * 300;
          c.vx = (rng() - 0.5) * 70;
          c.vy = 20 + rng() * 40;
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.24);
      drawGridFloor(ctx, w, h, palette.colors[1], t);
      const sorted = [...cubes].sort((a, b) => b.z - a.z);
      for (const c of sorted) {
        drawCube(ctx, c.x, c.y, c.z, c.size, c.rx, c.ry, c.color, w, h);
      }
      vignette(ctx, w, h, 0.3);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  },
};

// 3 — Endless glowing tunnel rushing toward the viewer.
export const neonTunnel = {
  id: 'neonTunnel',
  name: '3D Neon Tunnel',
  description: 'Glowing rings rush toward you through an endless tunnel.',
  create() {
    let rng, cfg, palette, W, H, events, t, rings, motes;
    events = events || [];
    const emit = (e) => events.forEach((fn) => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      t = 0;
      rings = [];
      const n = 16;
      for (let i = 0; i < n; i++) {
        rings.push({
          z: 80 + i * (1100 / n),
          radius: W * (0.14 + rng() * 0.08),
          color: palette.colors[i % palette.colors.length],
          value: i / (n - 1),
        });
      }
      motes = Array.from({ length: clamp(Math.round(cfg.count || 24), 8, 48) }, (_, i) => ({
        a: rng() * Math.PI * 2,
        z: 100 + rng() * 1000,
        r: W * (0.16 + rng() * 0.12),
        size: 3 + rng() * 6,
        value: i / Math.max(1, clamp(Math.round(cfg.count || 24), 8, 48) - 1),
        color: palette.colors[Math.floor(rng() * palette.colors.length)],
      }));
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      t += sdt;
      for (const r of rings) {
        r.z -= sdt * 260;
        if (r.z < 45) {
          r.z += 1100;
          emit({ type: 'whoosh', velocity: 0.42, value: r.value, pitch: r.value, gain: 0.7, instrument: 'sparkle' });
        }
      }
      for (const m of motes) {
        m.z -= sdt * 340;
        if (m.z < 50) {
          m.z += 1050;
          if (rng() < 0.35) emit({ type: 'collision', velocity: 0.28, value: m.value, pitch: m.value, gain: 0.45, instrument: 'sparkle' });
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.2);

      ctx.save();
      ctx.strokeStyle = rgba(palette.colors[0], 0.1);
      ctx.lineWidth = 1;
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2 + t * 0.06;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(a) * w * 0.02, h / 2 + Math.sin(a) * h * 0.02);
        ctx.lineTo(w / 2 + Math.cos(a) * w * 0.65, h / 2 + Math.sin(a) * h * 0.65);
        ctx.stroke();
      }
      ctx.restore();

      const sorted = [...rings].sort((a, b) => b.z - a.z);
      for (const r of sorted) {
        const p = project(0, 0, r.z, w, h);
        const alpha = clamp(1 - r.z / 1200, 0.12, 0.95);
        drawTunnelRing(ctx, w / 2, h / 2, r.radius * p.scale, r.color, alpha, 1.5 + p.scale * 2);
      }
      for (const m of motes) {
        const a = m.a + t * 0.12;
        const p = project(Math.cos(a) * m.r, Math.sin(a) * m.r * 0.7, m.z, w, h);
        drawSphere(ctx, p.x, p.y, Math.max(1.5, m.size * p.scale), m.color, 0.45);
      }
      vignette(ctx, w, h, 0.32);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  },
};

export const THREE_D_SCENES = [orbitSpheres, cubeCascade, neonTunnel];
