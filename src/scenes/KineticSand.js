import { createRng } from '../utils/rng.js';
import { clearSolid, vignette } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const kineticSand = {
  id: 'kineticSand',
  name: 'Kinetic Sand Flow',
  description: 'Colorful particles flow and fill shapes like kinetic sand.',
  create() {
    let rng, palette, cfg, W, H, events, particles, emitAcc, shapePhase;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || [];
      particles = []; emitAcc = 0; shapePhase = 0;
    }

    function spawnParticle() {
      const x = W * (0.3 + rng() * 0.4) + Math.sin(shapePhase * 0.7) * W * 0.15;
      particles.push({
        x, y: -10,
        vx: (rng() - 0.5) * 40,
        vy: 20 + rng() * 40,
        r: (2.5 + rng() * 3.5) * (cfg.size || 1),
        color: palette.colors[Math.floor(rng() * palette.colors.length)],
        settled: 0,
      });
      if (particles.length > 900) particles.splice(0, particles.length - 900);
    }

    function shapeBounds(x, y) {
      // A container shape that changes slowly: bowl/wave
      const cx = W / 2;
      const bottom = H * 0.88;
      const bowlW = W * (0.28 + 0.06 * Math.sin(shapePhase * 0.3));
      const dx = (x - cx) / bowlW;
      const bowlY = bottom - Math.cos(dx * Math.PI) * H * 0.18 * Math.max(0, 1 - Math.abs(dx));
      const floorY = bottom + Math.sin(x * 0.01 + shapePhase) * 10;
      const left = cx - bowlW - 30;
      const right = cx + bowlW + 30;
      return { left, right, floorY: Math.min(floorY, bottom), bowlY, bottom };
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      const g = 450 * (cfg.gravity || 1);
      shapePhase += sdt * 0.25;
      emitAcc += sdt;
      const rate = Math.max(8, (cfg.count || 24) * 2.5);
      const spawnEvery = 1 / rate;
      while (emitAcc >= spawnEvery) { emitAcc -= spawnEvery; spawnParticle(); }

      // simple spatial-ish collision: coarse grid not necessary at 900 particles; do pairwise sampled
      for (const p of particles) {
        p.vy += g * sdt;
        p.vx *= 0.99;
        p.x += p.vx * sdt;
        p.y += p.vy * sdt;
        const b = shapeBounds(p.x, p.y);
        if (p.x - p.r < b.left) { p.x = b.left + p.r; p.vx *= -0.4; }
        if (p.x + p.r > b.right) { p.x = b.right - p.r; p.vx *= -0.4; }
        const floor = Math.min(b.floorY, b.bottom);
        if (p.y + p.r > floor) {
          p.y = floor - p.r;
          if (Math.abs(p.vy) > 30) emit({ type: 'click', velocity: Math.min(1, Math.abs(p.vy) / 500), value: p.x / W, pitch: 1 - p.y / H, gain: 0.15 });
          p.vy *= -0.15;
          p.vx *= 0.85;
          p.settled = Math.min(1, p.settled + sdt * 2);
        } else {
          p.settled *= 0.95;
        }
      }
      // simple particle-particle separation (sampled for perf)
      const step = particles.length > 500 ? 2 : 1;
      for (let i = 0; i < particles.length; i += step) {
        for (let j = i + 1; j < Math.min(particles.length, i + 18); j += step) {
          const a = particles[i], c = particles[j];
          const dx = c.x - a.x, dy = c.y - a.y;
          const dist2 = dx * dx + dy * dy;
          const minD = a.r + c.r;
          if (dist2 < minD * minD && dist2 > 0.001) {
            const dist = Math.sqrt(dist2);
            const nx = dx / dist, ny = dy / dist;
            const overlap = (minD - dist) * 0.5;
            a.x -= nx * overlap; a.y -= ny * overlap;
            c.x += nx * overlap; c.y += ny * overlap;
            const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
            if (vn < 0) {
              a.vx += vn * nx * 0.4; a.vy += vn * ny * 0.4;
              c.vx -= vn * nx * 0.4; c.vy -= vn * ny * 0.4;
            }
          }
        }
      }
      // remove old settled particles slowly to keep flow
      if (particles.length > 850) {
        for (let i = 0; i < particles.length && particles.length > 700; i++) {
          if (particles[i].settled > 0.98 && rng() < 0.02) { particles.splice(i, 1); i--; }
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearSolid(ctx, w, h, palette.bg);
      // draw bowl
      ctx.save();
      ctx.strokeStyle = rgba(palette.colors[0], 0.25);
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const b = shapeBounds(x, 0);
        const y = Math.min(b.floorY, b.bottom);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
      for (const p of particles) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
