import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const bouncingBalls = {
  id: 'bouncingBalls',
  name: 'Bouncing Balls & Pegs',
  description: 'Balls bounce through colorful pegs, each hit plays a musical note.',
  create() {
    let rng, balls, pegs, palette, cfg, W, H, events;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      const count = Math.max(3, Math.round((cfg.count || 20) * 0.6));
      balls = [];
      for (let i = 0; i < count; i++) {
        const r = (8 + rng() * 10) * (cfg.size || 1);
        balls.push(createBall({
          x: W * 0.15 + rng() * W * 0.7,
          y: H * 0.08 + rng() * H * 0.25,
          vx: (rng() - 0.5) * 120,
          vy: rng() * 30,
          r,
          restitution: 0.92,
          color: palette.colors[i % palette.colors.length],
        }));
      }
      pegs = [];
      const rows = 7;
      const cols = 9;
      const xPad = W * 0.1;
      const yPad = H * 0.2;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const offset = row % 2 ? 0.5 : 0;
          const x = xPad + ((col + offset) / cols) * (W - xPad * 2);
          const y = yPad + (row / (rows - 1)) * (H - yPad * 1.5);
          if (x < 30 || x > W - 30) continue;
          pegs.push({
            x, y,
            r: 6 * (cfg.size || 1),
            color: palette.colors[(row + col) % palette.colors.length],
            pulse: 0,
            restitution: 0.98,
          });
        }
      }
    }

    function update(dt, time) {
      const g = 520 * (cfg.gravity || 1) * (cfg.speed || 1);
      const sdt = dt * (cfg.speed || 1);
      for (const b of balls) {
        integrateBall(b, g, sdt, 0.998);
        // walls
        const bounds = { left: b.r, right: W - b.r, top: b.r, bottom: H - b.r };
        const wallHits = resolveCircleBounds(b, bounds, 0.92);
        for (const hit of wallHits) {
          if (hit.speed > 30) emit({ type: 'collision', velocity: Math.min(1, hit.speed / 600), value: b.y / H, pitch: b.y / H });
        }
        for (const p of pegs) {
          const hit = resolveCircleStaticCircle(b, p);
          if (hit && hit.speed > 15) {
            p.pulse = 1;
            emit({
              type: 'collision',
              velocity: Math.min(1, hit.speed / 500),
              value: p.x / W,
              pitch: 1 - p.y / H,
              color: p.color,
            });
          }
        }
        // Keep balls in play - recycle from bottom
        if (b.y > H + 50) {
          b.y = -20;
          b.x = W * 0.2 + rng() * W * 0.6;
          b.vy = rng() * 40;
          b.vx = (rng() - 0.5) * 100;
        }
      }
      for (const p of pegs) p.pulse *= 0.92;
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.22);
      for (const p of pegs) {
        const r = p.r + p.pulse * 4;
        ctx.save();
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8 + p.pulse * 20;
        ctx.fillStyle = p.pulse > 0.05 ? p.color : rgba(p.color, 0.75);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (const b of balls) {
        drawGlowCircle(ctx, b.x, b.y, b.r, b.color, 16);
        ctx.fillStyle = rgba('#ffffff', 0.25);
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.35, 0, Math.PI * 2);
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
