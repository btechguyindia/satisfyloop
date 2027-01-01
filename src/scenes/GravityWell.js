import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const gravityWell = {
  id: 'gravityWell',
  name: 'Gravity Well',
  description: 'Balls spiral into a pulsing gravity well, colliding and merging into bigger orbs.',
  create() {
    let rng, balls, palette, cfg, W, H, events;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));
    let centerX, centerY;

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      centerX = W * 0.5; centerY = H * 0.5;
      balls = [];
      const count = 12 + Math.floor(rng() * 8);
      for (let i = 0; i < count; i++) {
        const angle = rng() * Math.PI * 2;
        const dist = W * 0.25 + rng() * W * 0.35;
        balls.push({
          x: centerX + Math.cos(angle) * dist,
          y: centerY + Math.sin(angle) * dist,
          vx: 0, vy: 0,
          r: 6 + rng() * 14,
          mass: 10 + rng() * 30,
          color: palette.colors[i % palette.colors.length],
          merged: false,
        });
      }
    }

    function update(dt, time) {
      const sdt = dt * (cfg.speed || 1);
      const pulse = Math.sin(time * 0.003) * 0.3 + 1;
      const g = 450 * (cfg.gravity || 1) * pulse;
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (b.merged) continue;
        const dx = centerX - b.x;
        const dy = centerY - b.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = dx / dist; const ny = dy / dist;
        const force = g / (dist * dist) * b.mass;
        b.vx += nx * force * sdt * 0.001;
        b.vy += ny * force * sdt * 0.001;
        b.vx *= 0.996; b.vy *= 0.996;
        b.x += b.vx * sdt; b.y += b.vy * sdt;

        const wallHits = resolveCircleBounds(b, { left: b.r, right: W - b.r, top: b.r, bottom: H - b.r }, 0.7);
        for (const hit of wallHits) {
          if (hit.speed > 60) emit({ type: 'collision', velocity: Math.min(1, hit.speed / 500), value: b.y / H, pitch: b.x / W, color: b.color });
        }

        for (let j = i + 1; j < balls.length; j++) {
          const c = balls[j];
          if (c.merged) continue;
          const hit = resolveCircleStaticCircle(b, c);
          if (hit && hit.speed > 30) {
            if (b.r > c.r * 1.3) { c.merged = true; b.r += c.r * 0.5; b.mass += c.mass * 0.5; emit({ type: 'collision', velocity: 1, value: b.x / W, pitch: b.y / H, color: b.color }); }
            else if (c.r > b.r * 1.3) { b.merged = true; c.r += b.r * 0.5; c.mass += b.mass * 0.5; emit({ type: 'collision', velocity: 1, value: c.x / W, pitch: c.y / H, color: c.color }); }
          }
        }
        if (dist < b.r + 40) { b.merged = true; emit({ type: 'collision', velocity: 1, value: 0.5, pitch: 0.5, color: b.color }); }
      }
      balls = balls.filter(b => !b.merged);
      if (balls.length === 0) init(cfg.seed || 'gravityWell', cfg);
    }

    function render(ctx, w, h) {
      W = w; H = h;
      centerX = W * 0.5; centerY = H * 0.5;
      clearWithTrail(ctx, w, h, '#040609', 0.18);
      const pulse = Math.sin(time * 0.003) * 0.4 + 1;
      ctx.save(); ctx.shadowColor = '#8ef0c0'; ctx.shadowBlur = 20 * pulse; ctx.fillStyle = 'rgba(142,240,192,0.15)'; ctx.beginPath(); ctx.arc(centerX, centerY, 90 * pulse, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      for (const b of balls) {
        ctx.save(); ctx.shadowColor = b.color; ctx.shadowBlur = 12; ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.35, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      ctx.save(); ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui'; ctx.fillText(`Orbs: ${balls.length}`, 20, 40); ctx.restore();
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
