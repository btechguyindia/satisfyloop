import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleBounds, resolveCircleLine, resolveCircleCircle } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const marbleRun = {
  id: 'marbleRun',
  name: 'Marble Run',
  description: 'Marbles roll down ramps and bumpers with satisfying collisions.',
  create() {
    let rng, palette, cfg, W, H, events, marbles, segments, bumpers, spawnAcc;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || [];
      marbles = []; segments = []; bumpers = []; spawnAcc = 0;
      buildCourse();
    }

    function buildCourse() {
      segments = []; bumpers = [];
      const pad = W * 0.08;
      const rows = 5;
      for (let i = 0; i < rows; i++) {
        const y = H * (0.18 + i * 0.15);
        const dir = i % 2 === 0 ? 1 : -1;
        const x0 = dir > 0 ? pad : W - pad;
        const x1 = dir > 0 ? W - pad * 1.8 : pad * 1.8;
        segments.push({ x1: x0, y1: y, x2: x1, y2: y + H * 0.04, color: palette.colors[i % palette.colors.length] });
        // add a few bumpers along ramp
        for (let j = 0; j < 3; j++) {
          const t = 0.2 + j * 0.3;
          const bx = x0 + (x1 - x0) * t;
          const by = y + (H * 0.04) * t - 10;
          bumpers.push({ x: bx, y: by, r: 7 * (cfg.size || 1), color: palette.colors[(i + j) % palette.colors.length], pulse: 0, restitution: 0.95 });
        }
      }
      // walls / funnels at bottom
      segments.push({ x1: W * 0.2, y1: H * 0.88, x2: W * 0.45, y2: H * 0.95, color: palette.colors[0] });
      segments.push({ x1: W * 0.8, y1: H * 0.88, x2: W * 0.55, y2: H * 0.95, color: palette.colors[1] });
    }

    function spawnMarble() {
      const r = (6 + rng() * 5) * (cfg.size || 1);
      marbles.push(createBall({
        x: W * (0.15 + rng() * 0.2),
        y: -20,
        vx: 40 + rng() * 40,
        vy: 10,
        r,
        restitution: 0.85,
        color: palette.colors[Math.floor(rng() * palette.colors.length)],
      }));
      if (marbles.length > 60) marbles.shift();
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      const g = 650 * (cfg.gravity || 1);
      spawnAcc += sdt;
      const spawnEvery = Math.max(0.2, 0.8 - (cfg.count || 24) / 60);
      while (spawnAcc >= spawnEvery) { spawnAcc -= spawnEvery; spawnMarble(); }

      for (let i = marbles.length - 1; i >= 0; i--) {
        const m = marbles[i];
        integrateBall(m, g, sdt, 0.998);
        resolveCircleBounds(m, { left: m.r, right: W - m.r, top: -200, bottom: H + 100 }, 0.8);
        for (const seg of segments) {
          const hit = resolveCircleLine(m, { x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }, 0.75);
          if (hit && hit.speed > 25) {
            emit({ type: 'collision', velocity: Math.min(1, hit.speed / 500), value: (seg.x1 + seg.x2) / (2 * W), pitch: 1 - (seg.y1 + seg.y2) / (2 * H), gain: 0.7 });
          }
        }
        for (const b of bumpers) {
          const dx = m.x - b.x, dy = m.y - b.y;
          const dist = Math.hypot(dx, dy);
          const minD = m.r + b.r;
          if (dist < minD && dist > 0) {
            const nx = dx / dist, ny = dy / dist;
            m.x = b.x + nx * minD; m.y = b.y + ny * minD;
            const vn = m.vx * nx + m.vy * ny;
            if (vn < 0) {
              m.vx -= (1 + b.restitution) * vn * nx;
              m.vy -= (1 + b.restitution) * vn * ny;
              b.pulse = 1;
              emit({ type: 'collision', velocity: Math.min(1, Math.abs(vn) / 450), value: b.x / W, pitch: 1 - b.y / H });
            }
          }
        }
        if (m.y > H + 40) marbles.splice(i, 1);
      }
      // marble-marble collisions (limited)
      for (let i = 0; i < marbles.length; i++) {
        for (let j = i + 1; j < marbles.length; j++) {
          const hit = resolveCircleCircle(marbles[i], marbles[j]);
          if (hit && hit.speed > 40) {
            emit({ type: 'click', velocity: Math.min(1, hit.speed / 600), value: (marbles[i].x / W), pitch: 1 - marbles[i].y / H, gain: 0.4 });
          }
        }
      }
      for (const b of bumpers) b.pulse *= 0.92;
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.22);
      // segments
      ctx.lineCap = 'round';
      for (const s of segments) {
        ctx.save();
        ctx.strokeStyle = rgba(s.color, 0.7);
        ctx.lineWidth = 6;
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
        ctx.restore();
      }
      for (const b of bumpers) {
        ctx.save();
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 10 + b.pulse * 20;
        ctx.fillStyle = rgba(b.color, 0.8 + b.pulse * 0.2);
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + b.pulse * 3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      for (const m of marbles) drawGlowCircle(ctx, m.x, m.y, m.r, m.color, 14);
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
