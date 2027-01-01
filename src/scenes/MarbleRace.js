import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const marbleRace = {
  id: 'marbleRace',
  name: 'Marble Race',
  description: 'Eight marbles race down a winding track with bumpers and jumps — marble-race viral aesthetic.',
  create() {
    let rng, marbles, palette, cfg, W, H, events;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));
    let finished = 0;
    let raceStart = 0;

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      finished = 0; raceStart = 0;
      marbles = [];
      const colors = palette.colors;
      const count = 8;
      for (let i = 0; i < count; i++) {
        const t = i / count * Math.PI * 1.4;
        marbles.push({
          id: i,
          x: 120 + i * 22,
          y: H * 0.35 + Math.sin(t) * 40,
          r: 11,
          color: colors[i % colors.length],
          vx: 0, vy: 0,
          progress: 0,
          finished: false,
          finishTime: 0,
        });
      }
      raceStart = performance.now();
    }

    const TRACK_POINTS = [
      [0.12, 0.55], [0.28, 0.45], [0.42, 0.6], [0.55, 0.4], [0.7, 0.62], [0.84, 0.48], [0.95, 0.58],
    ];

    function trackPos(t) {
      const i = Math.floor(t * (TRACK_POINTS.length - 1));
      const frac = t * (TRACK_POINTS.length - 1) - i;
      if (i >= TRACK_POINTS.length - 1) return { x: W * TRACK_POINTS[TRACK_POINTS.length - 1][0], y: H * TRACK_POINTS[TRACK_POINTS.length - 1][1] };
      const p1 = TRACK_POINTS[i], p2 = TRACK_POINTS[i + 1];
      return { x: W * (p1[0] + (p2[0] - p1[0]) * frac), y: H * (p1[1] + (p2[1] - p1[1]) * frac), angle: Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) };
    }

    function update(dt, time) {
      const sdt = dt * (cfg.speed || 1);
      const now = performance.now();
      const elapsed = (now - raceStart) / 1000;
      for (const m of marbles) {
        if (m.finished) continue;
        m.progress += 0.12 * sdt * (0.9 + 0.2 * rng()) + (m.id % 3) * 0.02;
        if (m.progress >= 1) { m.progress = 1; m.finished = true; m.finishTime = elapsed; finished++; emit({ type: 'collision', velocity: 0.8, value: m.id / marbles.length, pitch: 0.5 + m.id * 0.05, color: m.color }); }
        const pos = trackPos(Math.min(1, m.progress));
        const ahead = trackPos(Math.min(1, m.progress + 0.03));
        m.x = pos.x + Math.cos(pos.angle + Math.PI / 2) * 8 * Math.sin(elapsed * 3 + m.id);
        m.y = pos.y + Math.sin(pos.angle + Math.PI / 2) * 8 * Math.sin(elapsed * 3 + m.id);
        m.x = pos.x; m.y = pos.y;
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, '#07090c', 0.2);
      // Track line
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 34; ctx.lineCap = 'round'; ctx.beginPath();
      ctx.moveTo(W * TRACK_POINTS[0][0], H * TRACK_POINTS[0][1]);
      for (let i = 1; i < TRACK_POINTS.length; i++) ctx.lineTo(W * TRACK_POINTS[i][0], H * TRACK_POINTS[i][1]);
      ctx.stroke(); ctx.restore();
      // Marbles
      const sorted = [...marbles].sort((a, b) => b.progress - a.progress);
      sorted.forEach((m, rank) => {
        const pos = trackPos(Math.min(1, m.progress));
        const r = m.r + Math.sin(time * 0.006 + m.id) * 2;
        ctx.save(); ctx.shadowColor = m.color; ctx.shadowBlur = 14; ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(pos.x - r * 0.3, pos.y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if (rank < 3) {
          ctx.save(); ctx.fillStyle = m.color; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.fillText(`${rank + 1}`, pos.x, pos.y - r - 8); ctx.restore();
        }
      });
      ctx.save(); ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui'; ctx.fillText(`Finished: ${finished}/${marbles.length}`, 20, 40); ctx.fillText(`Time: ${((performance.now() - raceStart)/1000).toFixed(1)}s`, 20, 66); ctx.restore();
      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
