import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle, drawRoundRect } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const ballRush = {
  id: 'ballRush',
  name: 'Ball Rush',
  description: 'High-speed ball rush through neon gates — collect speed boosts, avoid red walls.',
  create() {
    let rng, player, gates, walls, boosts, palette, cfg, W, H, events;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));
    let score = 0;
    let speed = 1;
    let trail = [];

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      score = 0; speed = 1; trail = [];
      player = createBall({ x: W * 0.15, y: H * 0.5, vx: 300, vy: 0, r: 12, mass: 20, restitution: 0.8, color: palette.colors[0] || '#fff' });
      spawnWave();
    }

    function spawnWave() {
      gates = [];
      walls = [];
      boosts = [];
      const count = 6 + Math.floor(score / 50);
      for (let i = 0; i < count; i++) {
        const x = W * 0.3 + i * (W * 0.6 / count);
        gates.push({ x, y: H * 0.25 + rng() * H * 0.5, r: 22, color: palette.colors[i % palette.colors.length], passed: false });
      }
      for (let i = 0; i < 3; i++) {
        walls.push({ x: W * 0.5 + i * 120, y: H * 0.3 + rng() * H * 0.4, r: 16, color: '#ff5ec4' });
      }
      for (let i = 0; i < 2; i++) {
        boosts.push({ x: W * 0.4 + i * 200, y: H * 0.2 + rng() * H * 0.6, r: 14, color: '#ffd23f', taken: false });
      }
    }

    function update(dt, time) {
      const sdt = dt * (cfg.speed || 1) * speed;
      const g = 300 * (cfg.gravity || 1);
      player.vy += g * sdt * 0.1;
      player.vx *= 0.998;
      player.vy *= 0.998;
      player.x += player.vx * sdt;
      player.y += player.vy * sdt;

      trail.push({ x: player.x, y: player.y, life: 1 });
      if (trail.length > 14) trail.shift();

      const wallHits = resolveCircleBounds(player, { left: player.r, right: W - player.r, top: player.r, bottom: H - player.r }, 0.6);
      for (const hit of wallHits) {
        if (hit.speed > 50) { speed = Math.max(0.6, speed - 0.15); emit({ type: 'collision', velocity: 0.8, value: player.y / H, pitch: 0.3, color: '#ff5ec4' }); }
      }

      for (const w of walls) {
        const hit = resolveCircleStaticCircle(player, w);
        if (hit && hit.speed > 40) { speed = Math.max(0.5, speed - 0.2); emit({ type: 'collision', velocity: 1, value: w.y / H, pitch: 0.2, color: w.color }); }
      }

      for (const g of gates) {
        if (!g.passed) {
          const d = Math.hypot(player.x - g.x, player.y - g.y);
          if (d < player.r + g.r) { g.passed = true; score += 100; speed = Math.min(3, speed + 0.1); emit({ type: 'collision', velocity: 0.9, value: g.x / W, pitch: 0.8, color: g.color }); }
        }
      }

      for (const b of boosts) {
        if (!b.taken) {
          const d = Math.hypot(player.x - b.x, player.y - b.y);
          if (d < player.r + b.r) { b.taken = true; score += 250; speed = Math.min(3.5, speed + 0.3); emit({ type: 'collision', velocity: 1, value: b.x / W, pitch: 1, color: b.color }); }
        }
      }

      if (player.x > W + 100) { score += 500; player.x = -50; player.y = H * 0.2 + rng() * H * 0.6; spawnWave(); }
      if (player.y < -100 || player.y > H + 100) { player.y = H * 0.5; player.vy = 0; speed = Math.max(0.8, speed - 0.2); }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, '#05070a', 0.25);
      for (const t of trail) {
        ctx.globalAlpha = t.life * 0.5;
        ctx.fillStyle = player.color;
        ctx.beginPath(); ctx.arc(t.x, t.y, 4 * t.life, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      for (const g of gates) {
        const r = g.r + Math.sin(time * 0.005 + g.x) * 3;
        ctx.save(); ctx.shadowColor = g.color; ctx.shadowBlur = 12; ctx.strokeStyle = g.color; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(g.x, g.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      for (const w of walls) {
        ctx.save(); ctx.shadowColor = w.color; ctx.shadowBlur = 14; ctx.fillStyle = w.color; ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      for (const b of boosts) {
        if (b.taken) continue;
        const r = b.r + Math.sin(time * 0.008) * 4;
        ctx.save(); ctx.shadowColor = b.color; ctx.shadowBlur = 16; ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      drawGlowCircle(ctx, player.x, player.y, player.r, player.color, 20);
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(player.x - 4, player.y - 4, 5, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 6; ctx.fillText(`Score ${score}`, 20, 40); ctx.restore();
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
