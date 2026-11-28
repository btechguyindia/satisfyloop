import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const rotatingRings = {
  id: 'rotatingRings',
  name: 'Rotating Rings',
  description: 'Balls escape through gaps in rotating concentric rings.',
  create() {
    let rng, palette, cfg, W, H, events, rings, balls, cx, cy;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || [];
      cx = W / 2; cy = H / 2;
      const baseR = Math.min(W, H) * 0.08;
      const count = 5;
      rings = [];
      for (let i = 0; i < count; i++) {
        rings.push({
          r: baseR + i * Math.min(W, H) * 0.085,
          thickness: 8 * (cfg.size || 1),
          angle: rng() * Math.PI * 2,
          speed: (0.25 + rng() * 0.4) * (i % 2 ? 1 : -1),
          gap: 0.45 - i * 0.03,
          color: palette.colors[i % palette.colors.length],
          pulse: 0,
        });
      }
      balls = [];
      const ballCount = Math.max(4, Math.round((cfg.count || 24) / 4));
      for (let i = 0; i < ballCount; i++) {
        const a = rng() * Math.PI * 2;
        const rr = rng() * rings[0].r * 0.6;
        balls.push({
          x: cx + Math.cos(a) * rr,
          y: cy + Math.sin(a) * rr,
          vx: (rng() - 0.5) * 60,
          vy: (rng() - 0.5) * 60,
          r: (6 + rng() * 5) * (cfg.size || 1),
          color: palette.colors[i % palette.colors.length],
          ringIndex: 0,
          trail: [],
          spawn: 1,
          fade: 1,
        });
      }
    }

    function normAngle(a) { return ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); }
    function angleInGap(angle, gapCenter, gapSize) {
      let d = Math.abs(normAngle(angle - gapCenter));
      if (d > Math.PI) d = Math.PI * 2 - d;
      return d < gapSize / 2;
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      const g = 120 * (cfg.gravity || 1);
      for (const ring of rings) { ring.angle += ring.speed * sdt; ring.pulse *= 0.94; }
      for (const b of balls) {
        // gentle gravity toward center-bottom for motion
        b.vy += g * 0.15 * sdt;
        // tangential swirl
        const dx = b.x - cx, dy = b.y - cy;
        const d = Math.hypot(dx, dy) || 1;
        b.vx += (-dy / d) * 18 * sdt;
        b.vy += (dx / d) * 18 * sdt;
        b.vx *= 0.995; b.vy *= 0.995;
        b.x += b.vx * sdt; b.y += b.vy * sdt;

        // constrain to current ring or escape
        const ri = Math.min(b.ringIndex, rings.length - 1);
        const innerR = ri === 0 ? 0 : rings[ri - 1].r + rings[ri - 1].thickness / 2;
        const ring = rings[ri];
        const outerR = ring.r - ring.thickness / 2 - b.r;
        const minR = innerR + b.r;
        const ndx = b.x - cx, ndy = b.y - cy;
        const nd = Math.hypot(ndx, ndy) || 1;
        const ang = Math.atan2(ndy, ndx);

        if (nd > outerR) {
          if (angleInGap(ang, ring.angle, ring.gap)) {
            // escaped!
            ring.pulse = 1;
            emit({ type: 'collision', velocity: 0.7, value: ri / rings.length, pitch: ri / rings.length, gain: 1.1 });
            b.ringIndex = Math.min(b.ringIndex + 1, rings.length); // can go outside last ring
            // gentle nudge outward, preserving natural momentum
            b.vx += (ndx / nd) * 15;
            b.vy += (ndy / nd) * 15;
          } else {
            // bounce off ring
            const nx = ndx / nd, ny = ndy / nd;
            b.x = cx + nx * outerR;
            b.y = cy + ny * outerR;
            const vn = b.vx * nx + b.vy * ny;
            if (vn > 0) { b.vx -= 1.8 * vn * nx; b.vy -= 1.8 * vn * ny; }
            ring.pulse = Math.max(ring.pulse, 0.5);
            emit({ type: 'collision', velocity: Math.min(1, Math.abs(vn) / 250), value: (ang + Math.PI) / (Math.PI * 2), pitch: ri / rings.length });
          }
        }
        if (nd < minR && ri > 0) {
          const nx = ndx / nd, ny = ndy / nd;
          b.x = cx + nx * minR;
          b.y = cy + ny * minR;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) { b.vx -= 1.8 * vn * nx; b.vy -= 1.8 * vn * ny; }
        }

        // fade out balls that escaped all rings, then respawn smoothly
        const outerLimit = rings[rings.length - 1].r + 60;
        if (b.ringIndex >= rings.length && nd > rings[rings.length - 1].r) {
          const t = Math.min(1, (nd - rings[rings.length - 1].r) / 60);
          b.fade = 1 - t;
        }
        if (b.ringIndex >= rings.length && nd > outerLimit) {
          const a = rng() * Math.PI * 2;
          const rr = rng() * rings[0].r * 0.4;
          b.x = cx + Math.cos(a) * rr; b.y = cy + Math.sin(a) * rr;
          b.vx = (rng() - 0.5) * 30; b.vy = (rng() - 0.5) * 30;
          b.ringIndex = 0;
          b.spawn = 0;
          b.fade = 1;
          b.trail = [];
        }
        if (b.spawn < 1) b.spawn = Math.min(1, b.spawn + sdt * 1.8);
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 8) b.trail.shift();
      }
    }

    function render(ctx, w, h) {
      W = w; H = h; cx = w / 2; cy = h / 2;
      clearWithTrail(ctx, w, h, palette.bg, 0.2);
      // rings
      for (const ring of rings) {
        ctx.save();
        ctx.strokeStyle = rgba(ring.color, 0.5 + ring.pulse * 0.5);
        ctx.lineWidth = ring.thickness;
        ctx.shadowColor = ring.color;
        ctx.shadowBlur = 10 + ring.pulse * 20;
        const gapStart = ring.angle - ring.gap / 2;
        const gapEnd = ring.angle + ring.gap / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, ring.r, gapEnd, gapStart + Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // balls
      for (const b of balls) {
        const alpha = Math.max(0, Math.min(1, (b.spawn ?? 1) * (b.fade ?? 1)));
        if (alpha <= 0.01) continue;
        const r = b.r * (0.6 + 0.4 * (b.spawn ?? 1));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 15 * alpha;
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; cx = w / 2; cy = h / 2; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
