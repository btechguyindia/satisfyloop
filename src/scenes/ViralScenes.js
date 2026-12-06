import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette, drawGlowCircle, drawRoundRect } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';
import { resolveCircleCircle } from '../engine/physics.js';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function damp(current, target, lambda, dt) { return lerp(current, target, 1 - Math.exp(-lambda * dt)); }
function easeOutCubic(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }

function drawBackdrop(ctx, w, h, palette, t = 0) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, rgba(palette.bg, 1));
  g.addColorStop(0.55, rgba(palette.colors[0], 0.10));
  g.addColorStop(1, rgba('#000000', 0.12));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const r = Math.max(w, h) * 0.38;
  const x = w * (0.3 + 0.08 * Math.sin(t * 0.18));
  const y = h * (0.24 + 0.06 * Math.cos(t * 0.14));
  const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
  rg.addColorStop(0, rgba(palette.colors[1] || palette.colors[0], 0.11));
  rg.addColorStop(1, rgba(palette.colors[1] || palette.colors[0], 0));
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawShadow(ctx, x, y, rx, ry, alpha = 0.22) {
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(1, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSphere(ctx, x, y, r, color, opts = {}) {
  const { glow = 14, sx = 1, sy = 1, rot = 0, highlight = true, shadow = false, shadowY = null, shadowScale = 1 } = opts;
  if (shadow) {
    const lift = shadowY == null ? 0 : clamp((shadowY - (y + r * sy)) / Math.max(1, r * 10), 0, 1);
    drawShadow(ctx, x, (shadowY ?? y + r * 1.15), r * sx * (0.95 + lift * 0.45) * shadowScale, r * 0.28 * (0.8 + lift * 0.45), 0.16 + lift * 0.10);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.15, 0, 0, r);
  g.addColorStop(0, rgba('#ffffff', 0.96));
  g.addColorStop(0.18, color);
  g.addColorStop(1, rgba('#000000', 0.30));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  // subtle rim
  ctx.strokeStyle = rgba('#ffffff', 0.10);
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.stroke();
  if (highlight) {
    ctx.fillStyle = rgba('#ffffff', 0.30);
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.34, r * 0.28, r * 0.18, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function emitHit(emit, { velocity = 0.5, value = 0.5, pitch = 0.5, gain = 0.7, pan = 0 }) {
  emit({ type: 'collision', velocity: clamp(velocity, 0, 1), value: clamp(value, 0, 1), pitch: clamp(pitch, 0, 1), gain: clamp(gain, 0, 1), pan });
}

function trailPush(trail, x, y, max = 10) {
  trail.push({ x, y });
  if (trail.length > max) trail.shift();
}
function drawTrail(ctx, trail, color, r) {
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const a = (i + 1) / trail.length;
    ctx.fillStyle = rgba(color, a * 0.12);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * (0.55 + a * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
}

// Hook text is drawn by recording/overlay.js during recording, so scenes stay clean.
function defineScene(id, name, description, build) {
  return {
    id, name, description,
    create() {
      let rng, palette, cfg, state, W = 0, H = 0, tAccum = 0;
      let events = [];
      const emit = (e) => events.forEach(fn => fn(e));
      function init(seed, config) {
        cfg = { ...config };
        rng = createRng(`${seed}|${id}`);
        palette = cfg.palette;
        W = cfg.width; H = cfg.height;
        tAccum = 0;
        state = build({ rng, cfg, palette, W, H, emit });
      }
      function update(dt, time) {
        if (!state) return;
        const speed = cfg.speed || 1;
        const total = Math.min(0.05, dt * speed);
        const step = 1 / 120;
        let remaining = total;
        let t = (typeof time === 'number' ? time : tAccum);
        while (remaining > 1e-6) {
          const d = Math.min(step, remaining);
          tAccum += d;
          t += d;
          state.update?.(d, t, { W, H, emit, rng, cfg, palette });
          remaining -= d;
        }
      }
      function render(ctx, w, h) {
        W = w; H = h;
        if (!state) return;
        drawBackdrop(ctx, w, h, palette, tAccum);
        state.render?.(ctx, w, h, { W, H, emit, rng, cfg, palette, time: tAccum });
        vignette(ctx, w, h, 0.34);
      }
      function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
      function resize(w, h) { W = w; H = h; state?.resize?.(w, h); }
      function reset(seed, config) { init(seed, config); }
      return { init, update, render, onEvent, resize, reset };
    },
  };
}

const colorOf = (palette, i) => palette.colors[((i % palette.colors.length) + palette.colors.length) % palette.colors.length];
// 0% vs 100% — rigid sphere vs squishy soft body in two lanes.
export const viralSoftBody = defineScene('viralSoftBody', '0% vs 100% Soft Drop',
  'Rigid vs soft-body spheres drop into glowing tubes — every landing plays a note.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    let spawn = 0;
    function makeBall(lane, W, H) {
      const r = 24 * (cfg.size || 1) * (0.9 + rng() * 0.25);
      const cx = W * (lane ? 0.75 : 0.25);
      return {
        lane,
        x: cx + (rng() - 0.5) * W * 0.06,
        y: -r - rng() * H * 0.12,
        vx: (rng() - 0.5) * 18,
        vy: 20 + rng() * 50,
        r,
        color: colorOf(palette, lane ? 3 : 1),
        // soft body
        squash: 1, stretch: 1, squashV: 0,
        rot: rng() * Math.PI * 2,
        vr: (rng() - 0.5) * 1.5,
        trail: [],
        sleep: 0,
      };
    }
    return {
      update(dt, time, { W, H }) {
        spawn -= dt;
        if (spawn <= 0 && balls.length < 8) {
          balls.push(makeBall(0, W, H));
          balls.push(makeBall(1, W, H));
          spawn = 1.15;
        }
        const floorY = H * 0.8;
        const g = 980 * (cfg.gravity || 1);
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += g * dt;
          b.vx *= Math.pow(0.985, dt * 60);
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.rot += b.vr * dt;
          b.vr *= Math.pow(0.96, dt * 60);

          const laneX = W * (b.lane ? 0.75 : 0.25);
          const half = Math.min(W * 0.19, 190) - b.r * 0.92;
          if (b.x < laneX - half) { b.x = laneX - half; b.vx = Math.abs(b.vx) * 0.55; }
          if (b.x > laneX + half) { b.x = laneX + half; b.vx = -Math.abs(b.vx) * 0.55; }

          // floor collision
          const pen = b.y + b.r * b.squash - floorY;
          if (pen > 0) {
            b.y = floorY - b.r * b.squash;
            const impact = Math.abs(b.vy);
            if (impact > 70) emitHit(emit, { velocity: impact / 1000, value: b.lane, pitch: b.lane ? 0.28 : 0.78, gain: b.lane ? 0.6 : 0.85, pan: b.lane ? 0.35 : -0.35 });
            if (b.lane === 0) {
              // rigid: crisp bounce, tiny deformation
              b.vy = -impact * 0.62;
              b.squashV += impact * 0.0012;
              b.vr += (rng() - 0.5) * 0.4;
              if (impact < 90) { b.vy = 0; b.sleep += dt; }
            } else {
              // soft: deep squash, slow jelly rebound
              b.squashV += impact * 0.0035;
              b.vy = -impact * 0.18;
              b.vx *= 0.85;
              if (impact < 60) b.vy = 0;
            }
          } else {
            b.sleep = Math.max(0, b.sleep - dt);
          }

          // soft-body spring (squash/stretch) for both, stronger on soft lane
          const stiffness = b.lane ? 75 : 150;
          const damping = b.lane ? 8 : 14;
          const target = 1 + clamp(Math.abs(b.vy) / 2200, 0, b.lane ? 0.25 : 0.12) * (pen <= 0 ? 1 : 0);
          const force = (target - b.squash) * stiffness - b.squashV * damping;
          b.squashV += force * dt;
          b.squash += b.squashV * dt;
          b.squash = clamp(b.squash, b.lane ? 0.52 : 0.78, b.lane ? 1.35 : 1.15);
          b.stretch = 1 / b.squash;
          // extra wobble decay
          b.squashV *= Math.pow(b.lane ? 0.35 : 0.15, dt);

          trailPush(b.trail, b.x, b.y, 8);
          if (b.y - b.r > H + 80 || (b.sleep > 1.2 && Math.abs(b.vy) < 5)) balls.splice(i, 1);
        }
      },
      render(c, w, h, { time }) {
        const floorY = h * 0.8;
        // lanes / tubes
        for (let lane = 0; lane < 2; lane++) {
          const cx = w * (lane ? 0.75 : 0.25);
          const half = Math.min(w * 0.19, 190);
          const col = colorOf(palette, lane ? 3 : 1);
          const g = c.createLinearGradient(cx - half, 0, cx + half, 0);
          g.addColorStop(0, rgba(col, 0.04));
          g.addColorStop(0.5, rgba(col, 0.12));
          g.addColorStop(1, rgba(col, 0.04));
          c.fillStyle = g;
          drawRoundRect(c, cx - half, h * 0.1, half * 2, floorY - h * 0.1, 18, g);
          c.save();
          c.strokeStyle = rgba(col, 0.45); c.lineWidth = 3;
          c.strokeRect(cx - half, h * 0.1, half * 2, floorY - h * 0.1);
          c.restore();
          // floor plate
          const pg = c.createLinearGradient(0, floorY, 0, floorY + 20);
          pg.addColorStop(0, rgba(col, 0.95));
          pg.addColorStop(1, rgba('#000000', 0.4));
          c.fillStyle = pg;
          drawRoundRect(c, cx - half - 8, floorY, half * 2 + 16, 18, 8, pg);
          c.fillStyle = rgba('#ffffff', 0.72);
          c.font = `800 ${Math.round(Math.min(w, h) * 0.042)}px system-ui, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(lane ? '100% SOFT' : '0% HARD', cx, h * 0.155);
        }
        c.strokeStyle = rgba('#ffffff', 0.12); c.lineWidth = 2;
        c.beginPath(); c.moveTo(w / 2, h * 0.1); c.lineTo(w / 2, floorY + 24); c.stroke();

        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          drawSphere(c, b.x, b.y, b.r, b.color, {
            glow: 18,
            sx: b.stretch,
            sy: b.squash,
            rot: b.rot * 0.08,
            shadow: true,
            shadowY: floorY,
            shadowScale: b.lane ? (1.1 - (1 - b.squash) * 0.2) : 1,
          });
        }
        // glass highlight
        c.save();
        c.globalAlpha = 0.06;
        c.fillStyle = '#ffffff';
        for (let lane = 0; lane < 2; lane++) {
          const cx = w * (lane ? 0.75 : 0.25);
          const half = Math.min(w * 0.19, 190);
          c.fillRect(cx - half + 8, h * 0.12, 10, floorY - h * 0.14);
        }
        c.restore();
      },
    };
  });
// Multiplying balls — every hit splits into smaller balls until the screen is a mosaic.
export const viralMultiply = defineScene('viralMultiply', 'Every Hit Splits Into 3',
  'Balls multiply on impact, building to a glowing mosaic wave.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    let shock = 0;
    let resetAt = 0;
    function spawnBall(x, y, r, vx, vy, gen) {
      balls.push({ x, y, r, vx, vy, gen, color: colorOf(palette, gen + Math.floor(rng() * 2)), trail: [], pulse: 1 });
    }
    function seed(W, H) {
      balls.length = 0;
      spawnBall(W / 2, H * 0.14, 22 * (cfg.size || 1), (rng() - 0.5) * 40, 10, 0);
      resetAt = 9999;
    }
    return {
      update(dt, time, { W, H }) {
        if (!balls.length) seed(W, H);
        if (time > resetAt && balls.length < 5) seed(W, H);
        const floor = H * 0.86;
        const g = 900 * (cfg.gravity || 1);
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += g * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.vx *= Math.pow(0.995, dt * 60);
          b.pulse = damp(b.pulse, 0, 6, dt);

          if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.9; emitHit(emit,{velocity:Math.abs(b.vx)/600,value:b.x/W,pitch:0.8-b.gen*0.1,gain:0.15}); }
          if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.9; emitHit(emit,{velocity:Math.abs(b.vx)/600,value:b.x/W,pitch:0.8-b.gen*0.1,gain:0.15}); }

          if (b.y + b.r >= floor) {
            b.y = floor - b.r;
            if (b.vy > 40) {
              const impact = b.vy;
              emitHit(emit, { velocity: impact / 900, value: b.x / W, pitch: 1 - b.gen / 5, gain: 0.6 + Math.min(0.2, impact / 4000) });
              shock = 1;
              b.vy = -impact * 0.58;
              b.vx += (rng() - 0.5) * 220;
              if (b.gen < 4 && balls.length < 120) {
                // split into 3
                const nr = Math.max(4.5, b.r * 0.62);
                for (let k = 0; k < 3; k++) {
                  const ang = -Math.PI / 2 + (k - 1) * 0.55 + (rng() - 0.5) * 0.25;
                  const sp = 160 + rng() * 180 + impact * 0.15;
                  spawnBall(
                    clamp(b.x + (k - 1) * nr * 1.2, nr, W - nr),
                    b.y - nr * 0.5,
                    nr,
                    Math.cos(ang) * sp * 0.55 + b.vx * 0.25,
                    Math.sin(ang) * sp,
                    b.gen + 1
                  );
                }
                // remove parent after splitting to keep it readable
                balls.splice(i, 1);
                continue;
              } else {
                b.gen = Math.min(6, b.gen + 1);
                b.color = colorOf(palette, b.gen);
              }
            } else {
              b.vy *= -0.35;
              b.vx *= 0.96;
            }
          }
          trailPush(b.trail, b.x, b.y, 7);
          if (b.y > H + 120 || b.r < 3.5) { balls.splice(i, 1); }
        }
        // gentle ball-ball separation so they feel physical
        for (let i = 0; i < balls.length; i++) {
          for (let j = i + 1; j < balls.length; j++) {
            const a = balls[i], b = balls[j];
            const dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1;
            const minD = a.r + b.r;
            if (d < minD) {
              const nx = dx / d, ny = dy / d, overlap = (minD - d) * 0.5;
              a.x -= nx * overlap; a.y -= ny * overlap;
              b.x += nx * overlap; b.y += ny * overlap;
              const dv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
              if (dv < 0) { a.vx += nx * dv * 0.5; a.vy += ny * dv * 0.5; b.vx -= nx * dv * 0.5; b.vy -= ny * dv * 0.5; }
            }
          }
        }
        shock = damp(shock, 0, 6, dt);
        if (time > 13 && balls.length > 90) { resetAt = Math.min(resetAt, time + 0.6); }
        if (resetAt === 9999 && time > 14) resetAt = time + 1.5;
      },
      render(c, w, h, { time }) {
        const floor = h * 0.86;
        // floor
        const fg = c.createLinearGradient(0, floor, 0, h);
        fg.addColorStop(0, rgba(colorOf(palette, 0), 0.22));
        fg.addColorStop(1, rgba('#000000', 0.05));
        c.fillStyle = fg; c.fillRect(0, floor, w, h - floor);
        c.strokeStyle = rgba('#ffffff', 0.22); c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, floor); c.lineTo(w, floor); c.stroke();

        // mosaic reaction
        if (shock > 0.02) {
          const cols = 16, rows = 10;
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            const a = shock * (0.18 + 0.25 * Math.sin(time * 8 + i * 0.7 + j * 0.9));
            c.fillStyle = rgba(colorOf(palette, i + j), clamp(a, 0, 0.25));
            c.fillRect(i * w / cols + 2, j * h / rows + 2, w / cols - 4, h / rows - 4);
          }
        }

        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          drawSphere(c, b.x, b.y, b.r, b.color, { glow: 14 + b.pulse * 10, shadow: true, shadowY: floor, shadowScale: 0.9 });
        }
      },
    };
  });
// Balls drop onto xylophone keys; ripples spread from each hit.
export const viralXylophone = defineScene('viralXylophone', 'Xylophone ASMR Notes',
  'Balls drop onto colorful keys, sending out ripples and tuned notes.',
  ({ rng, cfg, palette, emit }) => {
    const keys = 10;
    const pulses = new Array(keys).fill(0);
    const keyYOff = new Array(keys).fill(0);
    const ripples = [];
    const balls = [];
    let timer = 0;
    function spawn(W) {
      const k = Math.floor(rng() * keys);
      const x = W * (k + 0.5) / keys + (rng() - 0.5) * (W / keys) * 0.35;
      balls.push({
        x, y: -20 - rng() * 40,
        vx: (rng() - 0.5) * 25,
        vy: 40 + rng() * 30,
        r: 9 * (cfg.size || 1),
        color: colorOf(palette, k),
        trail: [],
        alive: true,
      });
    }
    return {
      update(dt, time, { W, H }) {
        timer -= dt;
        const want = Math.max(10, Math.round((cfg.count || 18) * 0.6));
        if (timer <= 0 && balls.length < want) {
          spawn(W);
          timer = 0.28 + rng() * 0.38;
        }
        const keyY = H * 0.74;
        const g = 980 * (cfg.gravity || 1);
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += g * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.vx *= Math.pow(0.995, dt * 60);

          // side walls
          if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.7; }
          if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.7; }

          if (b.y + b.r >= keyY && b.vy > 0) {
            const k = clamp(Math.floor(b.x / W * keys), 0, keys - 1);
            const kx = W * (k + 0.5) / keys;
            const kw = W / keys * 0.9;
            // hit if within key width
            if (Math.abs(b.x - kx) <= kw * 0.55) {
              b.y = keyY - b.r;
              const impact = clamp(b.vy / 1100, 0.1, 1);
              pulses[k] = 1;
              keyYOff[k] = 6 * impact;
              ripples.push({ x: kx, y: keyY, r: 8, life: 1, color: colorOf(palette, k) });
              emitHit(emit, { velocity: impact, value: k / keys, pitch: 1 - k / (keys - 1 || 1), gain: 0.55 + impact * 0.35, pan: (k / (keys - 1 || 1)) * 2 - 1 });
              // realistic rebound with slight sideways drift
              b.vy = -b.vy * (0.22 + rng() * 0.12);
              b.vx += (rng() - 0.5) * 80;
              b.trail.length = 0;
              // remove after a tiny bounce to keep focus on next notes
              if (b.vy > -120) { balls.splice(i, 1); continue; }
            }
          }
          trailPush(b.trail, b.x, b.y, 8);
          if (b.y - b.r > H + 60) balls.splice(i, 1);
        }
        for (let i = 0; i < keys; i++) { pulses[i] = damp(pulses[i], 0, 8, dt); keyYOff[i] = damp(keyYOff[i], 0, 18, dt); }
        for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.life -= dt * 1.1; r.r += dt * 110; if (r.life <= 0) ripples.splice(i, 1); }
      },
      render(c, w, h, { time }) {
        const keyY = h * 0.74;
        const kw = w / keys * 0.9;
        const kh = h * 0.15;

        // back board
        c.fillStyle = rgba('#000000', 0.12);
        c.fillRect(0, keyY - 10, w, h - keyY + 10);

        // keys
        for (let i = 0; i < keys; i++) {
          const x = w * (i + 0.5) / keys;
          const y = keyY + keyYOff[i];
          const color = colorOf(palette, i);
          c.save();
          c.shadowColor = color;
          c.shadowBlur = 8 + pulses[i] * 30;
          const g = c.createLinearGradient(x, y, x, y + kh);
          g.addColorStop(0, rgba('#ffffff', 0.32));
          g.addColorStop(0.18, color);
          g.addColorStop(1, rgba('#000000', 0.25));
          drawRoundRect(c, x - kw / 2, y, kw, kh, 6, g);
          c.restore();
          // top edge
          c.fillStyle = rgba('#ffffff', 0.20);
          c.fillRect(x - kw / 2 + 4, y + 4, kw - 8, 4);
        }

        // ripples
        for (const r of ripples) {
          c.strokeStyle = rgba(r.color, r.life * 0.55);
          c.lineWidth = 2.5;
          c.beginPath(); c.arc(r.x, r.y, r.r, Math.PI, Math.PI * 2); c.stroke();
          c.strokeStyle = rgba(r.color, r.life * 0.18);
          c.lineWidth = 1.5;
          c.beginPath(); c.arc(r.x, r.y, r.r * 0.6, Math.PI, Math.PI * 2); c.stroke();
        }

        // balls
        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          drawSphere(c, b.x, b.y, b.r, b.color, { glow: 16, shadow: true, shadowY: keyY, shadowScale: 0.7 });
        }
      },
    };
  });

// Coupled metronomes that fall into sync.
export const viralMetronome = defineScene('viralMetronome', 'Metronomes Sync Themselves',
  'Dozens of pendulums drift into perfect sync, then strike together.',
  ({ rng, cfg, palette, emit }) => {
    const n = Math.max(7, Math.min(24, Math.round((cfg.count || 16) * 0.6)));
    const ps = Array.from({ length: n }, (_, i) => ({ phase: rng() * Math.PI * 2, vel: 2.1 * (0.96 + (i / n) * 0.08), prev: 0, pulse: 0 }));
    let flash = 0, lastChord = -99, order = 0;
    return { update(dt,time){ let sx=0,sy=0; for(const p of ps){ sx+=Math.cos(p.phase); sy+=Math.sin(p.phase);} order=Math.hypot(sx/n,sy/n); const mean=Math.atan2(sy/n,sx/n);
        for(let i=0;i<n;i++){ const p=ps[i]; let d=mean-p.phase; while(d>Math.PI)d-=Math.PI*2; while(d<-Math.PI)d+=Math.PI*2; p.vel=damp(p.vel,2.1,0.4,dt); p.phase += (p.vel + d*0.9)*dt; const s=Math.sin(p.phase); if(p.prev<0.985 && s>=0.985){ p.pulse=1; emitHit(emit,{velocity:0.2+order*0.35,value:i/n,pitch:i/(n-1||1),gain:0.45,pan:(i/(n-1||1))*2-1}); } p.prev=s; p.pulse=damp(p.pulse,0,8,dt); }
        if(order>0.975 && time-lastChord>2.6){ flash=1; lastChord=time; emitHit(emit,{velocity:0.9,value:0.5,pitch:0.55,gain:0.9}); } flash=damp(flash,0,3,dt); },
      render(c,w,h){ const baseY=h*0.78, L=Math.min(h*0.44,290); c.fillStyle=rgba('#fff',0.1); drawRoundRect(c,w*0.06,baseY,w*0.88,20,8,rgba('#fff',0.1));
        for(let i=0;i<n;i++){ const p=ps[i], x=w*(i+0.5)/n, ang=Math.sin(p.phase)*0.52, tipX=x+Math.sin(ang)*L, tipY=baseY-Math.cos(ang)*L, col=colorOf(palette,i); c.strokeStyle=rgba(col,0.75); c.lineWidth=3.5; c.beginPath(); c.moveTo(x,baseY); c.lineTo(tipX,tipY); c.stroke(); drawSphere(c,tipX,tipY,7+p.pulse*3,col,{glow:14+p.pulse*18,shadow:false}); c.fillStyle=rgba('#fff',0.75); c.beginPath(); c.arc(x,baseY,3,0,Math.PI*2); c.fill(); }
        const barW=w*0.36,bx=w/2-barW/2,by=h*0.1; c.fillStyle=rgba('#fff',0.1); drawRoundRect(c,bx,by,barW,10,5,rgba('#fff',0.1)); c.fillStyle=colorOf(palette,2); drawRoundRect(c,bx,by,barW*clamp(order,0,1),10,5,colorOf(palette,2)); c.fillStyle=rgba('#fff',0.72); c.font='700 18px system-ui'; c.textAlign='center'; c.fillText(`SYNC ${Math.round(order*100)}%`,w/2,by-8); if(flash>0.01){ c.fillStyle=rgba(colorOf(palette,4),flash*0.18); c.fillRect(0,0,w,h);} } };
  });

// Eight marbles, eight tuned bars.
export const viralMarbleMusic = defineScene('viralMarbleMusic', '8 Marbles Playing a Song',
  'Eight marbles tumble onto tuned bars; the last one is golden.',
  ({ rng, cfg, palette, emit }) => {
    const lanes=Math.max(4,Math.min(12,Math.round((cfg.count||8)*0.4)+4));
    const marbles=Array.from({length:lanes},(_,i)=>({x:0,y:-rng()*700,vy:120+rng()*120,delay:rng()*1.5,r:10*(cfg.size||1),trail:[]}));
    const pulses=new Array(lanes).fill(0), ripples=[], notes=[];
    return { update(dt,time,{W,H}){ const barY=H*0.78; for(let i=0;i<lanes;i++){ const m=marbles[i]; if(m.delay>0){m.delay-=dt; continue;} m.vy=Math.min(1400,m.vy+920*(cfg.gravity||1)*dt); m.y+=m.vy*dt; m.x=W*(i+0.5)/lanes+Math.sin(time*1.8+i*0.7)*W*0.012; if(m.y+m.r>=barY){ m.y=barY-m.r; const impact=clamp(m.vy/1200,0.2,1); pulses[i]=1; const col=i===lanes-1?'#ffd43b':colorOf(palette,i); ripples.push({x:m.x,y:barY,r:6,life:1,color:col}); notes.push({x:m.x,y:barY-18,vy:-80,life:1,color:col,char:i===lanes-1?'★':'♪'}); emitHit(emit,{velocity:impact,value:i/lanes,pitch:1-i/(lanes-1||1),gain:0.7,pan:(i/(lanes-1||1))*2-1}); m.y=-30-rng()*H*0.25; m.vy=140+rng()*140; m.delay=0.2+rng()*0.6; m.trail.length=0;} trailPush(m.trail,m.x,m.y,8);} for(let i=0;i<lanes;i++) pulses[i]=damp(pulses[i],0,8,dt); for(let i=notes.length-1;i>=0;i--){const n=notes[i]; n.life-=dt*0.9; n.y+=n.vy*dt; n.vy*=Math.pow(0.96,dt*60); if(n.life<=0) notes.splice(i,1);} for(let i=ripples.length-1;i>=0;i--){const r=ripples[i]; r.life-=dt*1.4; r.r+=dt*120; if(r.life<=0) ripples.splice(i,1);} },
      render(c,w,h){ const barY=h*0.78,bw=w/lanes*0.78; for(let i=0;i<lanes;i++){ const x=w*(i+0.5)/lanes,y=barY,kh=h*0.15,col=i===lanes-1?'#ffd43b':colorOf(palette,i); c.save(); c.shadowColor=col; c.shadowBlur=8+pulses[i]*28; const g=c.createLinearGradient(x,y,x,y+kh); g.addColorStop(0,rgba('#fff',0.3)); g.addColorStop(0.2,col); g.addColorStop(1,rgba('#000',0.25)); drawRoundRect(c,x-bw/2,y,bw,kh,6,g); c.restore(); }
        for(const r of ripples){ c.strokeStyle=rgba(r.color,r.life*0.45); c.lineWidth=2; c.beginPath(); c.arc(r.x,r.y,r.r,0,Math.PI*2); c.stroke(); }
        for(let i=0;i<lanes;i++){ const m=marbles[i]; if(m.delay>0) continue; const col=i===lanes-1?'#ffd43b':colorOf(palette,i); drawTrail(c,m.trail,col,m.r); drawSphere(c,m.x,m.y,m.r,col,{glow:16,shadow:true,shadowY:barY,shadowScale:0.8}); }
        c.textAlign='center'; c.textBaseline='middle'; for(const n of notes){ c.font='700 22px system-ui'; c.fillStyle=rgba(n.color,n.life*0.9); c.fillText(n.char,n.x,n.y);} } };
  });

// Five colored squares race to the finish line.
export const viralRace = defineScene('viralRace', 'Square Race — Who Wins?',
  'Five squares race through a glowing track — only one reaches the finish.',
  ({ rng, cfg, palette, emit }) => {
    const lanes=5; let racers=[], winner=-1, settle=0;
    function reset(W,H){ winner=-1; settle=0; racers=Array.from({length:lanes},(_,i)=>({i,x:W*(i+0.5)/lanes,y:-rng()*H*0.3,vy:150+rng()*120,target:180+rng()*140,wob:rng()*6,color:colorOf(palette,i),trail:[],scale:1})); }
    return { update(dt,time,{W,H}){ if(!racers.length) reset(W,H); const finish=H*0.84; if(winner<0){ for(const r of racers){ r.wob+=dt; if(Math.floor(time*2+r.i)!==Math.floor((time-dt)*2+r.i)) r.target=150+rng()*240+(rng()<0.12?120:0); r.vy=clamp(r.vy+clamp((r.target-r.vy)*2.2,-180,220)*dt,110,430); r.y+=r.vy*dt; r.x=W*(r.i+0.5)/lanes+Math.sin(r.wob)*4; r.scale=damp(r.scale,1+(r.vy-220)/900,6,dt); trailPush(r.trail,r.x,r.y,10); if(r.y>=finish){ r.y=finish; winner=r.i; r.scale=1.25; emitHit(emit,{velocity:0.9,value:1,pitch:1-r.i/lanes,gain:0.9,pan:(r.i/(lanes-1))*2-1}); for(const o of racers) if(o!==r) o.vy*=0.4; } } } else { settle+=dt; const wr=racers[winner]; wr.scale=damp(wr.scale,1.12,5,dt); for(const r of racers){ if(r.i===winner) continue; r.vy=damp(r.vy,40,2.5,dt); r.y=Math.min(finish,r.y+r.vy*dt);} if(settle>2.4) reset(W,H);} },
      render(c,w,h){ const finish=h*0.84; for(let i=0;i<lanes;i++){ const x0=w*i/lanes; c.fillStyle=i%2?rgba('#fff',0.015):rgba(colorOf(palette,i),0.05); c.fillRect(x0+2,0,w/lanes-4,h); c.strokeStyle=rgba('#fff',0.07); c.strokeRect(x0+2,0,w/lanes-4,h);} for(let x=0;x<w;x+=14){ for(let row=0;row<2;row++){ c.fillStyle=((Math.floor(x/14)+row)%2===0)?rgba('#fff',0.55):rgba('#000',0.25); c.fillRect(x,finish+row*14,14,14);} } c.strokeStyle=rgba('#fff',0.55); c.lineWidth=2; c.beginPath(); c.moveTo(0,finish); c.lineTo(w,finish); c.stroke();
        for(const r of racers){ drawTrail(c,r.trail,r.color,12); const s=Math.min(w/lanes*0.42,62)*r.scale; drawShadow(c,r.x,finish+30,s*0.62,s*0.18,0.22); c.save(); c.translate(r.x,r.y-s*0.1); c.rotate(clamp((r.vy-220)/900,-0.08,0.12)); c.shadowColor=r.color; c.shadowBlur=16+(winner===r.i?26:0); const g=c.createLinearGradient(-s/2,-s/2,s/2,s/2); g.addColorStop(0,rgba('#fff',0.35)); g.addColorStop(0.25,r.color); g.addColorStop(1,rgba('#000',0.28)); drawRoundRect(c,-s/2,-s/2,s,s,10,g); c.restore(); }
        if(winner>=0){ c.font='800 64px system-ui'; c.textAlign='center'; c.fillStyle=rgba(colorOf(palette,winner),0.96); c.fillText('WINNER',w/2,h*0.93);} } };
  });

// Guess-the-song: a playhead taps glowing orbs around a mystery ring.
export const viralGuessSong = defineScene('viralGuessSong', 'Guess the Song?',
  'A rotating playhead taps tuning orbs around a glowing question mark.',
  ({ rng, cfg, palette, emit }) => {
    const n=10; const orbs=Array.from({length:n},(_,i)=>({phase:(i/n)*Math.PI*2-Math.PI/2,pulse:0,hit:0,color:colorOf(palette,i)})); let angle=-Math.PI/2,last=-1; const pattern=[0,2,4,7,9,7,4,2,5,7];
    return { update(dt){ const prev=angle; angle+=1.0*(cfg.speed||1)*dt; for(let i=0;i<n;i++){ const a=orbs[i].phase; const crossed=(prev<=a && angle>a) || (prev<=a+Math.PI*2 && angle>a+Math.PI*2); if(crossed && last!==i){ last=i; orbs[i].pulse=1; orbs[i].hit=1; emitHit(emit,{velocity:0.42,value:i/n,pitch:pattern[i%pattern.length]/9,gain:0.7,pan:Math.cos(a)*0.4}); } } if(angle>Math.PI*1.5) angle-=Math.PI*2; for(const o of orbs){ o.pulse=damp(o.pulse,0,5.5,dt); o.hit=damp(o.hit,0,10,dt);} },
      render(c,w,h){ const cx=w/2,cy=h*0.54,R=Math.min(w,h)*0.3; c.strokeStyle=rgba('#fff',0.1); c.lineWidth=2; c.beginPath(); c.arc(cx,cy,R,0,Math.PI*2); c.stroke(); c.beginPath(); c.arc(cx,cy,R*0.58,0,Math.PI*2); c.stroke();
        for(const o of orbs){ const x=cx+Math.cos(o.phase)*R,y=cy+Math.sin(o.phase)*R; drawSphere(c,x,y,8+o.pulse*6,o.color,{glow:14+o.pulse*24,shadow:false}); if(o.hit>0.02){ c.strokeStyle=rgba(o.color,o.hit*0.45); c.lineWidth=2; c.beginPath(); c.arc(x,y,14+(1-o.hit)*20,0,Math.PI*2); c.stroke(); } }
        const px=cx+Math.cos(angle)*R,py=cy+Math.sin(angle)*R; c.strokeStyle=rgba('#fff',0.75); c.lineWidth=3; c.beginPath(); c.moveTo(cx,cy); c.lineTo(px,py); c.stroke(); drawSphere(c,px,py,5.5,'#fff',{glow:18,shadow:false}); c.font='800 64px system-ui'; c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=rgba('#fff',0.86); c.fillText('?',cx,cy+R*0.02); } };
  });

// Endless drop through scrolling layers with gaps.
export const viralEndlessDrop = defineScene('viralEndlessDrop', 'Endless Drop Loop',
  'Balls fall through scrolling layers and gaps in a seamless satisfying loop.',
  ({ rng, cfg, palette, emit }) => {
    const layers=[], balls=[];
    return { update(dt,time,{W,H}){ if(!layers.length){ for(let i=0;i<7;i++) layers.push({y:H*(i+0.5)/7,gap:0.2+rng()*0.6,gapW:0.18+rng()*0.12,color:colorOf(palette,Math.floor(rng()*palette.colors.length)),thickness:12}); }
        const scroll=78*(cfg.speed||1); for(const l of layers){ l.y-=scroll*dt; if(l.y<-30){ l.y+=H+70; l.gap=0.2+rng()*0.6; l.gapW=0.17+rng()*0.12; l.color=colorOf(palette,Math.floor(rng()*palette.colors.length)); } }
        const want=Math.max(6,Math.round((cfg.count||18)*0.45)); if(balls.length<want && (balls.length===0 || balls[balls.length-1].y>40)) balls.push({x:W*(0.18+rng()*0.64),y:-20-rng()*30,vx:(rng()-0.5)*30,vy:20+rng()*40,r:(7.5+rng()*2.5)*(cfg.size||1),color:colorOf(palette,Math.floor(rng()*palette.colors.length)),trail:[]});
        const g=760*(cfg.gravity||1); for(let i=balls.length-1;i>=0;i--){ const b=balls[i]; b.vy+=g*dt; b.x+=b.vx*dt; b.y+=b.vy*dt; b.vx*=Math.pow(0.992,dt*60); if(b.x<b.r){b.x=b.r;b.vx=Math.abs(b.vx)*0.6;} if(b.x>W-b.r){b.x=W-b.r;b.vx=-Math.abs(b.vx)*0.6;}
          for(const l of layers){ const top=l.y-l.thickness/2; if(b.vy>0 && b.y+b.r>=top && b.y+b.r<=top+l.thickness+Math.max(6,b.vy*dt+2)){ const gapL=(l.gap-l.gapW/2)*W,gapR=(l.gap+l.gapW/2)*W; const inGap=b.x>gapL+b.r*0.5 && b.x<gapR-b.r*0.5; if(!inGap){ b.y=top-b.r; const impact=b.vy; b.vy=-impact*0.35; b.vx+=clamp(((gapL+gapR)/2-b.x)*0.02,-2.5,2.5); if(impact>120) emitHit(emit,{velocity:impact/900,value:b.x/W,pitch:1-l.y/H,gain:0.42,pan:(b.x/W)*2-1}); } } }
          trailPush(b.trail,b.x,b.y,8); if(b.y-b.r>H+60) balls.splice(i,1); } },
      render(c,w,h){ for(const l of layers){ const gapL=(l.gap-l.gapW/2)*w,gapR=(l.gap+l.gapW/2)*w,t=l.thickness; const grad=c.createLinearGradient(0,l.y-t,0,l.y+t); grad.addColorStop(0,rgba('#fff',0.12)); grad.addColorStop(0.2,l.color); grad.addColorStop(1,rgba('#000',0.35)); c.save(); c.shadowColor=l.color; c.shadowBlur=14; drawRoundRect(c,10,l.y-t/2,Math.max(0,gapL-10),t,6,grad); drawRoundRect(c,gapR,l.y-t/2,Math.max(0,w-gapR-10),t,6,grad); c.restore(); }
        for(const b of balls){ let shadowY=h*0.95; for(const l of layers){ if(l.y>b.y && l.y<shadowY) shadowY=l.y-l.thickness/2; } drawTrail(c,b.trail,b.color,b.r); drawSphere(c,b.x,b.y,b.r,b.color,{glow:14,shadow:true,shadowY,shadowScale:0.7}); } } };
  });

export const VIRAL_SCENES = [
  viralSoftBody, viralMultiply, viralMetronome, viralMarbleMusic,
  viralRace, viralGuessSong, viralEndlessDrop, viralXylophone,
];

export const IDEA_SCENE_MAP = {
  'soft-body': ['viralSoftBody', 'viralEndlessDrop'],
  guessing: ['viralGuessSong', 'viralMarbleMusic', 'viralXylophone'],
  metronome: ['viralMetronome', 'viralMarbleMusic'],
  race: ['viralRace', 'viralEndlessDrop'],
  multiply: ['viralMultiply', 'bouncingBalls'],
  'marble-music': ['viralMarbleMusic', 'viralXylophone', 'marbleRun', 'plinko'],
  loop: ['viralEndlessDrop', 'rotatingRings'],
  geometry: ['morphingShapes', 'trend_0004', 'viralRace'],
  drop: ['viralSoftBody', 'viralEndlessDrop', 'bouncingBalls', 'viralXylophone'],
  sound: ['viralXylophone', 'plinko', 'viralMetronome'],
  satisfying: ['bouncingBalls', 'plinko', 'viralMultiply', 'viralGuessSong'],
};
