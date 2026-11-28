import { createRng } from '../utils/rng.js';
import { clearWithTrail, clearSolid, vignette, drawGlowCircle } from '../engine/renderer.js';
import { rgba, lerpColor } from '../utils/color.js';

function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

export function createTrendScene(variant) {
  return {
    id: variant.id,
    name: variant.name,
    description: `${variant.family} · ${variant.vibe} · ${variant.mood} ${variant.modifier}`,
    trend: true,
    variant,
    create() {
      let rng, palette, cfg, W, H, events = [], t, items, bgMode;
      const emit = (e) => (events || []).forEach(fn => fn(e));

      function init(seed, config) {
        cfg = { ...config };
        rng = createRng(seed + '|' + variant.id);
        palette = cfg.palette;
        W = cfg.width; H = cfg.height;
        events = events || [];
        t = 0;
        bgMode = variant.modifier === 'Velvet' || variant.modifier === 'Aurora' ? 'trail' : 'trail';
        items = buildItems();
      }

      function buildItems() {
        const count = Math.max(12, Math.round((cfg.count || 24) * (variant.motion === 'grid' ? 2 : 1)));
        const arr = [];
        for (let i = 0; i < count; i++) {
          const base = {
            i,
            x: rng() * W,
            y: rng() * H,
            vx: (rng() - 0.5) * 120,
            vy: (rng() - 0.5) * 120,
            r: (6 + rng() * 18) * (cfg.size || 1),
            a: rng() * Math.PI * 2,
            phase: rng() * Math.PI * 2,
            speed: 0.5 + rng() * 1.5,
            color: palette.colors[i % palette.colors.length],
            color2: palette.colors[(i + 2) % palette.colors.length],
            life: rng(),
          };
          if (variant.shape === 'cube' || variant.shape === 'pixel') { base.w = base.r * 1.8; base.h = base.r * 1.8; }
          if (variant.motion === 'orbit') { base.orbitR = 40 + rng() * Math.min(W, H) * 0.3; base.cx = W / 2; base.cy = H / 2; }
          if (variant.motion === 'grid') { base.gx = i % 12; base.gy = Math.floor(i / 12); }
          arr.push(base);
        }
        return arr;
      }

      function modSpeed() {
        let s = (cfg.speed || 1);
        if (variant.modifier === 'Turbo') s *= 1.6;
        if (variant.modifier === 'Slowmo') s *= 0.55;
        return s;
      }

      function update(dt) {
        const sdt = dt * modSpeed();
        t += sdt;
        const g = 300 * (cfg.gravity || 1);
        const cx = W / 2, cy = H / 2;
        for (let i = 0; i < items.length; i++) {
          const p = items[i];
          p.phase += sdt * p.speed;
          switch (variant.motion) {
            case 'fall':
              p.vy += g * 0.4 * sdt;
              p.x += Math.sin(p.phase) * 20 * sdt;
              p.y += p.vy * sdt;
              if (p.y > H + 30) { p.y = -20; p.x = rng() * W; p.vy = 30 + rng() * 80; emitHit(p, 0.4); }
              if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20;
              break;
            case 'orbit':
              p.a += sdt * p.speed * 0.8;
              p.x = (p.cx || cx) + Math.cos(p.a) * p.orbitR * (1 + 0.08 * Math.sin(t + p.phase));
              p.y = (p.cy || cy) + Math.sin(p.a) * p.orbitR * (1 + 0.08 * Math.cos(t * 0.9 + p.phase));
              if (Math.sin(p.phase + t * 2) > 0.995) emitHit(p, 0.3);
              break;
            case 'wave':
              p.x = (i / items.length) * W;
              p.y = cy + Math.sin(t * 1.6 + i * 0.45) * H * 0.22 + Math.cos(t * 0.7 + i * 0.2) * H * 0.08;
              if (Math.sin(t * 1.6 + i * 0.45) > 0.998) emitHit(p, 0.25);
              break;
            case 'flow':
              p.x += Math.cos(p.phase + t * 0.4) * 60 * sdt + p.vx * 0.2 * sdt;
              p.y += Math.sin(p.phase * 1.2 + t * 0.5) * 50 * sdt + 20 * sdt;
              wrap(p);
              if (rng() < 0.002) emitHit(p, 0.2);
              break;
            case 'burst':
              p.x += p.vx * sdt; p.y += p.vy * sdt; p.vy += g * 0.15 * sdt; p.life -= sdt * 0.3;
              if (p.life <= 0 || p.y > H + 40 || p.x < -40 || p.x > W + 40) { resetBurst(p); emitHit(p, 0.5); }
              break;
            case 'grid': {
              const cols = 12; const rows = Math.ceil(items.length / cols);
              const cellW = W / cols; const cellH = H / rows;
              p.x = (p.gx + 0.5) * cellW;
              p.y = (p.gy + 0.5) * cellH + Math.sin(t * 2 + p.gx * 0.5 + p.gy * 0.3) * 18;
              p.r = (Math.min(cellW, cellH) * 0.22) * (0.7 + 0.4 * (Math.sin(t * 2.2 + p.gx + p.gy) * 0.5 + 0.5));
              if (Math.sin(t * 2.2 + p.gx + p.gy) > 0.997) emitHit(p, 0.15);
              break;
            }
            case 'float':
              p.vy += Math.sin(t * 0.5 + p.phase) * 10 * sdt;
              p.vx += Math.cos(t * 0.4 + p.phase) * 10 * sdt;
              p.vx *= 0.99; p.vy *= 0.99;
              p.x += p.vx * sdt; p.y += p.vy * sdt - 15 * sdt;
              wrap(p);
              break;
            case 'sweep':
              p.x += p.speed * 140 * sdt;
              p.y = cy + Math.sin(t * 1.2 + p.phase) * H * 0.3;
              if (p.x > W + 40) { p.x = -40; emitHit(p, 0.35); }
              break;
            case 'spin':
              p.a += sdt * p.speed;
              p.x = cx + Math.cos(p.a + p.phase) * (60 + (i % 8) * 28);
              p.y = cy + Math.sin(p.a + p.phase) * (60 + (i % 8) * 28);
              if (Math.sin(p.a + p.phase) > 0.998) emitHit(p, 0.25);
              break;
            case 'cascade':
              p.y += (80 + p.speed * 80) * sdt;
              p.x += Math.sin(t + p.phase) * 10 * sdt;
              if (p.y > H + 20) { p.y = -20; p.x = Math.floor(rng() * 20) * (W / 20); emitHit(p, 0.2); }
              break;
            case 'attract': {
              const dx = cx - p.x, dy = cy - p.y;
              const d = Math.hypot(dx, dy) || 1;
              p.vx += (dx / d) * 60 * sdt;
              p.vy += (dy / d) * 60 * sdt;
              p.vx += -dy / d * 30 * sdt;
              p.vy += dx / d * 30 * sdt;
              p.vx *= 0.985; p.vy *= 0.985;
              p.x += p.vx * sdt; p.y += p.vy * sdt;
              if (d < 40) { p.vx = (rng() - 0.5) * 220; p.vy = (rng() - 0.5) * 220; emitHit(p, 0.45); }
              break;
            }
            default: // pulse
              p.r = (8 + (i % 10) * 2) * (cfg.size || 1) * (0.7 + 0.5 * (Math.sin(t * 2 + p.phase) * 0.5 + 0.5));
              p.x = cx + Math.cos(p.phase + i * 0.4) * (W * 0.2 + Math.sin(t + i) * 40);
              p.y = cy + Math.sin(p.phase + i * 0.4) * (H * 0.2 + Math.cos(t + i) * 40);
              if (Math.sin(t * 2 + p.phase) > 0.995) emitHit(p, 0.3);
          }
        }
      }

      function wrap(p) {
        if (p.x < -40) p.x = W + 40; if (p.x > W + 40) p.x = -40;
        if (p.y < -40) p.y = H + 40; if (p.y > H + 40) p.y = -40;
      }
      function resetBurst(p) {
        p.x = W * 0.2 + rng() * W * 0.6; p.y = H * 0.8 + rng() * H * 0.2;
        p.vx = (rng() - 0.5) * 220; p.vy = -220 - rng() * 260; p.life = 0.6 + rng() * 0.8;
      }
      function emitHit(p, vel) {
        emit({ type: 'collision', velocity: vel, value: (p.x || 0) / Math.max(1, W), pitch: 1 - (p.y || 0) / Math.max(1, H), gain: 0.6 });
      }

      function drawShape(ctx, p) {
        const color = lerpColor(p.color, p.color2, (Math.sin(t + p.phase) * 0.5 + 0.5));
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = variant.modifier === 'Bloom' || variant.modifier === 'Neon' ? 24 : 12;
        ctx.fillStyle = rgba(color, variant.modifier === 'Velvet' ? 0.7 : 0.9);
        ctx.strokeStyle = rgba('#ffffff', 0.15);
        switch (variant.shape) {
          case 'cube':
          case 'pixel': {
            const s = p.w || p.r * 2;
            ctx.translate(p.x, p.y);
            ctx.rotate(p.a + t * 0.2);
            ctx.fillRect(-s/2, -s/2, s, s);
            ctx.strokeRect(-s/2, -s/2, s, s);
            break;
          }
          case 'ring':
            ctx.lineWidth = 3;
            ctx.strokeStyle = color;
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
            break;
          case 'line':
            ctx.strokeStyle = color; ctx.lineWidth = 2 + (p.r * 0.1);
            ctx.beginPath(); ctx.moveTo(p.x - p.r * 2, p.y); ctx.lineTo(p.x + p.r * 2, p.y); ctx.stroke();
            break;
          case 'ribbon':
            ctx.strokeStyle = color; ctx.lineWidth = 4;
            ctx.beginPath();
            for (let k = 0; k < 12; k++) {
              const xx = p.x - 60 + k * 10;
              const yy = p.y + Math.sin(t * 2 + p.phase + k * 0.4) * 12;
              if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
            }
            ctx.stroke();
            break;
          case 'drop':
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - p.r);
            ctx.quadraticCurveTo(p.x + p.r, p.y, p.x, p.y + p.r);
            ctx.quadraticCurveTo(p.x - p.r, p.y, p.x, p.y - p.r);
            ctx.fill();
            break;
          case 'petal':
            ctx.translate(p.x, p.y); ctx.rotate(p.a);
            for (let k = 0; k < 5; k++) {
              ctx.rotate(Math.PI * 2 / 5);
              ctx.beginPath(); ctx.ellipse(0, -p.r * 0.6, p.r * 0.35, p.r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
            }
            break;
          case 'spark':
            ctx.strokeStyle = color; ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(p.x - p.r, p.y); ctx.lineTo(p.x + p.r, p.y);
            ctx.moveTo(p.x, p.y - p.r); ctx.lineTo(p.x, p.y + p.r);
            ctx.stroke();
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.3, 0, Math.PI * 2); ctx.fill();
            break;
          default:
            drawGlowCircle(ctx, p.x, p.y, Math.max(2, p.r), color, 14);
            ctx.restore();
            return;
        }
        ctx.restore();
      }

      function render(ctx, w, h) {
        W = w; H = h;
        if (variant.modifier === 'Prism') clearWithTrail(ctx, w, h, palette.bg, 0.12);
        else clearWithTrail(ctx, w, h, palette.bg, 0.2);

        // mood overlay
        if (variant.mood === 'Dark') { ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(0,0,w,h); }
        if (variant.modifier === 'Aurora') {
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, rgba(palette.colors[0], 0.05));
          g.addColorStop(1, rgba(palette.colors[2] || palette.colors[0], 0.05));
          ctx.fillStyle = g; ctx.fillRect(0,0,w,h);
        }

        for (let i = 0; i < items.length; i++) {
          const p = items[i];
          drawShape(ctx, p);
          if (variant.modifier === 'Mirror') {
            ctx.save(); ctx.globalAlpha = 0.25; ctx.translate(w, 0); ctx.scale(-1, 1);
            drawShape(ctx, p);
            ctx.restore();
          }
          if (variant.modifier === 'Echo') {
            ctx.save(); ctx.globalAlpha = 0.2;
            drawShape(ctx, { ...p, x: p.x - 10, y: p.y + 10, r: p.r * 0.8 });
            ctx.restore();
          }
        }
        vignette(ctx, w, h, variant.mood === 'Dark' ? 0.5 : 0.32);
      }

      function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
      function resize(w, h) { W = w; H = h; }
      function reset(seed, config) { init(seed, config); }
      return { init, update, render, onEvent, resize, reset };
    }
  };
}
