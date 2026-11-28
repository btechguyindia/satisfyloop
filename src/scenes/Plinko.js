import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const plinko = {
  id: 'plinko',
  name: 'Plinko Chimes',
  description: 'Balls fall through a Plinko board into pitch-mapped bins.',
  create() {
    let rng, balls, pegs, bins, palette, cfg, W, H, events, spawnAcc;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      balls = [];
      pegs = [];
      bins = [];
      spawnAcc = 0;
      const rows = 12;
      const cols = 13;
      const xPad = W * 0.08;
      const top = H * 0.12;
      const bottom = H * 0.82;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col <= cols; col++) {
          const offset = row % 2 ? 0.5 : 0;
          const x = xPad + ((col + offset) / (cols + 1)) * (W - xPad * 2);
          const y = top + (row / (rows - 1)) * (bottom - top);
          if (x < 20 || x > W - 20) continue;
          pegs.push({ x, y, r: 4.5 * (cfg.size || 1), pulse: 0, color: palette.colors[row % palette.colors.length], restitution: 0.85 });
        }
      }
      const binCount = 12;
      for (let i = 0; i < binCount; i++) {
        const x0 = xPad + (i / binCount) * (W - xPad * 2);
        const x1 = xPad + ((i + 1) / binCount) * (W - xPad * 2);
        bins.push({ x0, x1, color: palette.colors[i % palette.colors.length], flash: 0, value: i / (binCount - 1) });
      }
    }

    function spawnBall() {
      const r = 7 * (cfg.size || 1);
      balls.push(createBall({
        x: W * 0.5 + (rng() - 0.5) * W * 0.15,
        y: -10,
        vx: (rng() - 0.5) * 30,
        vy: 20 + rng() * 20,
        r,
        restitution: 0.8,
        color: palette.colors[Math.floor(rng() * palette.colors.length)],
      }));
      if (balls.length > 80) balls.shift();
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      const g = 700 * (cfg.gravity || 1);
      spawnAcc += sdt;
      const spawnEvery = Math.max(0.12, 0.45 - (cfg.count || 24) / 120);
      while (spawnAcc >= spawnEvery) { spawnAcc -= spawnEvery; spawnBall(); }

      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i];
        integrateBall(b, g, sdt, 0.998);
        resolveCircleBounds(b, { left: b.r, right: W - b.r, top: -100, bottom: H + 100 }, 0.7);
        for (const p of pegs) {
          const hit = resolveCircleStaticCircle(b, p);
          if (hit && hit.speed > 20) {
            p.pulse = 1;
            emit({ type: 'collision', velocity: Math.min(1, hit.speed / 450), value: p.x / W, pitch: 1 - p.y / H });
          }
        }
        if (b.y > H * 0.86) {
          const bin = bins.find(bn => b.x >= bn.x0 && b.x < bn.x1) || bins[Math.floor(bins.length / 2)];
          bin.flash = 1;
          emit({ type: 'collision', velocity: Math.min(1, Math.abs(b.vy) / 600 + 0.3), value: bin.value, pitch: bin.value, gain: 1.1 });
          balls.splice(i, 1);
        }
      }
      for (const p of pegs) p.pulse *= 0.9;
      for (const b of bins) b.flash *= 0.93;
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.25);
      // bins
      const binH = h * 0.14;
      for (const b of bins) {
        ctx.fillStyle = rgba(b.color, 0.12 + b.flash * 0.35);
        ctx.fillRect(b.x0 + 1, h - binH, b.x1 - b.x0 - 2, binH);
        ctx.fillStyle = rgba(b.color, 0.5 + b.flash * 0.5);
        ctx.fillRect(b.x0 + 1, h - binH, b.x1 - b.x0 - 2, 3);
      }
      for (const p of pegs) {
        ctx.save();
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6 + p.pulse * 16;
        ctx.fillStyle = rgba(p.color, 0.6 + p.pulse * 0.4);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r + p.pulse * 2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      for (const b of balls) {
        drawGlowCircle(ctx, b.x, b.y, b.r, b.color, 12);
      }
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
