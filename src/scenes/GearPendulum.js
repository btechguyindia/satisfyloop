import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const gearPendulum = {
  id: 'gearPendulum',
  name: 'Gear & Pendulum Waves',
  description: 'Interlocking gears and phase-aligned pendulums create hypnotic motion.',
  create() {
    let rng, palette, cfg, W, H, events, gears, pendulums, t;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || []; t = 0;
      const cx = W * 0.5, cy = H * 0.38;
      gears = [];
      const gearCount = 5;
      let x = W * 0.2;
      let dir = 1;
      for (let i = 0; i < gearCount; i++) {
        const teeth = 10 + i * 4;
        const r = teeth * 5 * (cfg.size || 1);
        if (i > 0) x += gears[i - 1].r + r + 4;
        gears.push({
          x, y: cy + (i % 2 ? 0 : -10),
          r, teeth, angle: rng() * Math.PI * 2,
          speed: dir * (0.6 / (1 + i * 0.15)),
          color: palette.colors[i % palette.colors.length],
          pulse: 0,
        });
        dir *= -1;
      }
      // center gears
      const totalW = gears[gears.length - 1].x + gears[gears.length - 1].r - (gears[0].x - gears[0].r);
      const offset = (W - totalW) / 2 - (gears[0].x - gears[0].r);
      gears.forEach(g => g.x += offset);

      pendulums = [];
      const pCount = Math.max(8, Math.round((cfg.count || 24) / 2));
      const pTop = H * 0.62;
      const spacing = (W * 0.7) / pCount;
      const startX = W * 0.15;
      for (let i = 0; i < pCount; i++) {
        // Pendulum wave: periods chosen so they realign
        const cycles = 20 + i; // cycles over a full wave period
        const wavePeriod = 30;
        const len = (9.81 / Math.pow(2 * Math.PI * cycles / wavePeriod, 2)) * 3000; // scaled for pixels
        const L = Math.max(H * 0.12, Math.min(H * 0.3, len * 0.06));
        pendulums.push({
          x: startX + i * spacing,
          topY: pTop,
          L,
          angle: Math.PI / 5,
          angVel: 0,
          color: palette.colors[i % palette.colors.length],
          prevAngle: Math.PI / 5,
        });
      }
    }

    function drawGear(ctx, g) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.shadowColor = g.color;
      ctx.shadowBlur = 10 + g.pulse * 15;
      ctx.fillStyle = rgba(g.color, 0.85);
      ctx.strokeStyle = rgba('#ffffff', 0.2);
      ctx.lineWidth = 2;
      const inner = g.r * 0.72;
      const toothH = g.r * 0.18;
      ctx.beginPath();
      for (let i = 0; i < g.teeth; i++) {
        const a0 = (i / g.teeth) * Math.PI * 2;
        const a1 = ((i + 0.35) / g.teeth) * Math.PI * 2;
        const a2 = ((i + 0.65) / g.teeth) * Math.PI * 2;
        const a3 = ((i + 1) / g.teeth) * Math.PI * 2;
        const r0 = inner, r1 = g.r + toothH;
        if (i === 0) ctx.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
        ctx.lineTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
        ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
        ctx.lineTo(Math.cos(a2) * r1, Math.sin(a2) * r1);
        ctx.lineTo(Math.cos(a3) * r0, Math.sin(a3) * r0);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // hub
      ctx.fillStyle = rgba('#fff', 0.15);
      ctx.beginPath(); ctx.arc(0, 0, g.r * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = palette.bg;
      ctx.beginPath(); ctx.arc(0, 0, g.r * 0.08, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      t += sdt;
      // gears
      const baseSpeed = 0.5 * (cfg.speed || 1);
      for (let i = 0; i < gears.length; i++) {
        const g = gears[i];
        const dir = i % 2 === 0 ? 1 : -1;
        const ratio = gears[0].teeth / g.teeth;
        g.angle += dir * baseSpeed * ratio * sdt;
        g.pulse *= 0.95;
        // emit on tooth crossing
        const toothAngle = (Math.PI * 2) / g.teeth;
        const prev = ((g.angle - dir * baseSpeed * ratio * sdt) % toothAngle + toothAngle) % toothAngle;
        const curr = ((g.angle % toothAngle) + toothAngle) % toothAngle;
        if (dir > 0 ? curr < prev : curr > prev) {
          g.pulse = 0.6;
          emit({ type: 'click', velocity: 0.25, value: i / gears.length, pitch: i / gears.length, gain: 0.4 });
        }
      }
      // pendulums
      const grav = 900 * (cfg.gravity || 1);
      for (let i = 0; i < pendulums.length; i++) {
        const p = pendulums[i];
        p.prevAngle = p.angle;
        const acc = -(grav / (p.L * 100)) * Math.sin(p.angle);
        p.angVel += acc * sdt;
        p.angVel *= 0.9995;
        p.angle += p.angVel * sdt;
        // emit when crossing center
        if ((p.prevAngle <= 0 && p.angle > 0) || (p.prevAngle >= 0 && p.angle < 0)) {
          emit({ type: 'collision', velocity: Math.min(1, Math.abs(p.angVel) * 0.8 + 0.2), value: i / pendulums.length, pitch: i / pendulums.length, gain: 0.6 });
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.2);
      // gear area
      for (const g of gears) drawGear(ctx, g);
      // pendulum bar
      ctx.strokeStyle = rgba(palette.colors[0], 0.3);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(W * 0.12, H * 0.62);
      ctx.lineTo(W * 0.88, H * 0.62);
      ctx.stroke();
      for (const p of pendulums) {
        const bx = p.x + Math.sin(p.angle) * p.L;
        const by = p.topY + Math.cos(p.angle) * p.L;
        ctx.strokeStyle = rgba(p.color, 0.5);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.topY); ctx.lineTo(bx, by); ctx.stroke();
        ctx.save();
        ctx.shadowColor = p.color; ctx.shadowBlur = 14;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(bx, by, 7 * (cfg.size || 1), 0, Math.PI * 2); ctx.fill();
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
