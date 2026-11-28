import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette } from '../engine/renderer.js';
import { rgba, lerpColor } from '../utils/color.js';

export const morphingShapes = {
  id: 'morphingShapes',
  name: 'Morphing Shapes',
  description: 'Color-gradient shapes smoothly morph and pulse in satisfying patterns.',
  create() {
    let rng, palette, cfg, W, H, events, shapes, t;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config }; rng = createRng(seed); palette = cfg.palette;
      W = cfg.width; H = cfg.height; events = events || []; t = 0;
      shapes = [];
      const count = Math.max(3, Math.round((cfg.count || 24) / 5));
      for (let i = 0; i < count; i++) {
        shapes.push(makeShape(i, count));
      }
    }

    function makeShape(i, count) {
      const sidesA = 3 + Math.floor(rng() * 5);
      const sidesB = 3 + Math.floor(rng() * 5);
      return {
        x: W * (0.2 + rng() * 0.6),
        y: H * (0.2 + rng() * 0.6),
        baseR: (Math.min(W, H) * (0.06 + rng() * 0.1)) * (cfg.size || 1),
        sidesA, sidesB,
        rot: rng() * Math.PI * 2,
        rotSpeed: (rng() - 0.5) * 0.6,
        phase: rng() * Math.PI * 2,
        morphSpeed: 0.2 + rng() * 0.4,
        colorA: palette.colors[i % palette.colors.length],
        colorB: palette.colors[(i + 2) % palette.colors.length],
        orbitR: Math.min(W, H) * (0.05 + rng() * 0.12),
        orbitSpeed: (rng() - 0.5) * 0.3,
        orbitPhase: rng() * Math.PI * 2,
        lastMorph: 0,
      };
    }

    function shapePoints(sides, r, rot, morph) {
      // morph between polygon and circle by rounding corners
      const pts = [];
      const n = Math.max(3, Math.round(sides));
      for (let i = 0; i < n; i++) {
        const a = rot + (i / n) * Math.PI * 2;
        const rr = r * (1 + 0.08 * Math.sin(a * 3 + morph));
        pts.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr });
      }
      return pts;
    }

    function drawMorphShape(ctx, x, y, pts, color, glow) {
      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = color;
      ctx.shadowBlur = glow;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const n = pts[(i + 1) % pts.length];
        const mx = (p.x + n.x) / 2, my = (p.y + n.y) / 2;
        if (i === 0) ctx.moveTo(mx, my);
        ctx.quadraticCurveTo(p.x, p.y, mx, my);
      }
      ctx.closePath();
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 120);
      grad.addColorStop(0, rgba('#ffffff', 0.25));
      grad.addColorStop(0.3, rgba(color, 0.7));
      grad.addColorStop(1, rgba(color, 0.05));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = rgba(color, 0.9);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    function update(dt) {
      const sdt = dt * (cfg.speed || 1);
      t += sdt;
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        s.rot += s.rotSpeed * sdt;
        s.phase += s.morphSpeed * sdt;
        s.orbitPhase += s.orbitSpeed * sdt;
        s.x = W * 0.5 + Math.cos(s.orbitPhase + i) * (W * 0.15 + s.orbitR);
        s.y = H * 0.5 + Math.sin(s.orbitPhase * 0.8 + i * 1.3) * (H * 0.12 + s.orbitR * 0.6);
        // emit on morph cycle
        const cycle = Math.floor(s.phase / Math.PI);
        if (cycle !== s.lastMorph) {
          s.lastMorph = cycle;
          emit({ type: 'collision', velocity: 0.35, value: (i / shapes.length), pitch: (Math.sin(s.phase) * 0.5 + 0.5), gain: 0.5 });
        }
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      clearWithTrail(ctx, w, h, palette.bg, 0.12);
      // background soft blobs
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        const morph = (Math.sin(s.phase) * 0.5 + 0.5);
        const sides = s.sidesA + (s.sidesB - s.sidesA) * morph;
        const r = s.baseR * (0.85 + 0.2 * Math.sin(s.phase * 1.7));
        const color = lerpColor(s.colorA, s.colorB, morph);
        const pts = shapePoints(sides, r, s.rot, s.phase);
        drawMorphShape(ctx, s.x, s.y, pts, color, 20);
        // inner ring
        const pts2 = shapePoints(sides + 1, r * 0.55, -s.rot * 1.3, s.phase + 1);
        drawMorphShape(ctx, s.x, s.y, pts2, lerpColor(s.colorB, s.colorA, morph), 10);
      }
      vignette(ctx, w, h, 0.3);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  }
};
