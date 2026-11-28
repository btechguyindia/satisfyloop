import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette, drawRoundRect } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const dominoChain = {
  id: 'dominoChain',
  name: 'Domino Chain',
  description: 'A perfectly timed domino chain reaction with satisfying clicks.',
  create() {
    let rng, palette, cfg, W, H, events, dominoes, balls, timer;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || [];
      dominoes = []; balls = []; timer = 0;
      buildChain();
    }

    function buildChain() {
      dominoes = [];
      const count = Math.max(12, Math.round((cfg.count || 24) * 1.2));
      const margin = W * 0.08;
      const usable = W - margin * 2;
      const spacing = usable / count;
      const baseY = H * 0.75;
      const h = H * 0.18 * (cfg.size || 1);
      const w = Math.max(6, spacing * 0.28);
      for (let i = 0; i < count; i++) {
        const x = margin + i * spacing;
        dominoes.push({
          x, baseY, w, h,
          angle: 0, // 0 upright, positive = falling right
          angVel: 0,
          fallen: false,
          triggered: false,
          color: palette.colors[i % palette.colors.length],
          value: i / Math.max(1, count - 1),
        });
      }
    }

    function triggerBall() {
      balls.push({
        x: W * 0.04, y: H * 0.75 - 20,
        vx: 280 * (cfg.speed || 1), vy: 0,
        r: 10 * (cfg.size || 1),
        color: palette.colors[0],
        life: 5,
      });
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      timer += sdt;
      if (timer < 0.5 && balls.length === 0) triggerBall();
      // Reset after all fallen and some time
      const allFallen = dominoes.length > 0 && dominoes.every(d => d.fallen);
      if (allFallen) {
        if (!update._resetTimer) update._resetTimer = 0;
        update._resetTimer += sdt;
        if (update._resetTimer > 2.5) {
          update._resetTimer = 0;
          buildChain();
          timer = 0;
          balls = [];
          triggerBall();
        }
      } else {
        update._resetTimer = 0;
      }

      // balls
      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i];
        b.vy += 500 * (cfg.gravity || 1) * sdt;
        b.x += b.vx * sdt; b.y += b.vy * sdt;
        if (b.y + b.r > H * 0.78) { b.y = H * 0.78 - b.r; b.vy *= -0.3; b.vx *= 0.98; }
        b.life -= sdt;
        // hit first standing domino
        for (const d of dominoes) {
          if (d.fallen || d.triggered) continue;
          if (b.x + b.r > d.x - d.w / 2 && b.x - b.r < d.x + d.w / 2 && b.y > d.baseY - d.h) {
            d.triggered = true;
            d.angVel = 2.5;
            emit({ type: 'collision', velocity: 0.7, value: d.value, pitch: d.value });
            b.vx *= 0.5;
          }
        }
        if (b.life <= 0 || b.x > W + 50) balls.splice(i, 1);
      }

      // domino physics - simple angular fall
      for (let i = 0; i < dominoes.length; i++) {
        const d = dominoes[i];
        if (d.fallen) continue;
        if (d.triggered) {
          const gravityTorque = 8.5 * (cfg.gravity || 1);
          d.angVel += gravityTorque * Math.sin(Math.max(0.001, d.angle)) * sdt;
          d.angVel *= 0.998;
          d.angle += d.angVel * sdt;
          const maxAngle = Math.PI / 2 - 0.05;
          if (d.angle >= maxAngle) {
            d.angle = maxAngle;
            if (!d.fallen) {
              d.fallen = true;
              d.angVel = 0;
              emit({ type: 'collision', velocity: Math.min(1, 0.4 + Math.abs(d.angVel) * 0.1), value: d.value, pitch: d.value, gain: 0.9 });
            }
          }
          // push next domino
          const tipX = d.x + Math.sin(d.angle) * d.h;
          const next = dominoes[i + 1];
          if (next && !next.triggered && !next.fallen) {
            if (tipX >= next.x - next.w / 2) {
              next.triggered = true;
              next.angVel = Math.max(next.angVel, d.angVel * 0.95 + 0.8);
              emit({ type: 'click', velocity: 0.5, value: next.value, pitch: next.value });
            }
          }
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.3);
      // floor
      ctx.fillStyle = rgba(palette.colors[0], 0.15);
      ctx.fillRect(0, h * 0.78, w, h * 0.22);
      // dominoes
      for (const d of dominoes) {
        ctx.save();
        ctx.translate(d.x, d.baseY);
        ctx.rotate(d.angle);
        ctx.shadowColor = d.color;
        ctx.shadowBlur = d.fallen ? 4 : 12;
        ctx.fillStyle = d.fallen ? rgba(d.color, 0.7) : d.color;
        ctx.fillRect(-d.w / 2, -d.h, d.w, d.h);
        ctx.fillStyle = rgba('#ffffff', 0.2);
        ctx.fillRect(-d.w / 2 + 1, -d.h + 2, d.w - 2, d.h * 0.2);
        ctx.restore();
      }
      for (const b of balls) {
        ctx.save();
        ctx.shadowColor = b.color; ctx.shadowBlur = 15;
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
