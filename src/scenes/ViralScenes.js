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
          state.update?.(d, t, { W, H, emit, rng, cfg, palette, dir: this?._director });
          remaining -= d;
        }
      }
      function render(ctx, w, h) {
        W = w; H = h;
        if (!state) return;
        drawBackdrop(ctx, w, h, palette, tAccum);
        state.render?.(ctx, w, h, { W, H, emit, rng, cfg, palette, time: tAccum, dir: this?._director });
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
  'Rigid vs soft-body spheres drop into glowing tubes - choreographed suspense, impact, and payoff.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    const ripples = [];
    let choreo = [];
    let spawned = 0;
    let clock = 0;
    let endAt = 12;
    let round = 0;
    let cue = null;
    let cuePulse = 0;
    let banner = null;
    let focusBall = null;
    let focusPulse = 0;

    const gap = (a, b) => a + rng() * (b - a);

    function makeBall(lane, W, H, big) {
      const size = cfg.size || 1;
      const r = (big ? 36 : 21) * size * (0.9 + rng() * 0.22);
      const cx = W * (lane ? 0.75 : 0.25);
      return {
        lane, big, r,
        x: cx + (rng() - 0.5) * W * (big ? 0.02 : 0.07),
        y: -r - gap(0, H * 0.05),
        vx: (rng() - 0.5) * (big ? 9 : 34),
        vy: 10 + rng() * 26,
        color: colorOf(palette, lane ? (big ? 4 : 3) : (big ? 2 : 1)),
        squash: 1, stretch: 1, squashV: 0,
        rot: rng() * Math.PI * 2,
        vr: (rng() - 0.5) * (big ? 0.5 : 1.7),
        trail: [],
        sleep: 0,
        wob: rng() * Math.PI * 2,
        landed: false,
        life: 0,
      };
    }

    function addBeat(at, lane, big) {
      choreo.push({ at, lane, big, done: false });
    }

    function buildChoreography(W, H) {
      choreo = [];
      spawned = 0;
      clock = 0;
      cue = null;
      banner = null;
      ripples.length = 0;
      focusPulse = 0;
      focusBall = null;
      let t = 0.4 + gap(0, 0.4);
      const style = round % 4;

      if (style === 0) {
        addBeat(t, 0, false); t += gap(0.1, 0.2);
        addBeat(t, 1, false);
        t += gap(1.9, 2.6);
        addBeat(t, 0, true);
        t += gap(1.8, 2.4);
        const n = 4 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          t += gap(0.2, 0.55) + (rng() < 0.3 ? gap(0.3, 0.7) : 0);
          addBeat(t, rng() < 0.5 ? 0 : 1, rng() < 0.18);
        }
        t += gap(1.3, 1.9);
        addBeat(t, 0, true); t += gap(0.28, 0.5);
        addBeat(t, 1, true);
        endAt = t + 2.6;
      } else if (style === 1) {
        addBeat(t, 1, true);
        t += gap(0.7, 1.1);
        const n = 5 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          t += gap(0.16, 0.42);
          addBeat(t, i % 2, rng() < 0.14);
        }
        t += gap(1.6, 2.2);
        addBeat(t, 0, true); t += gap(0.3, 0.55);
        addBeat(t, 1, true);
        endAt = t + 2.4;
      } else if (style === 2) {
        addBeat(t, 0, false); t += gap(0.12, 0.22);
        addBeat(t, 1, false); t += gap(0.7, 1.2);
        addBeat(t, 0, false); t += gap(0.12, 0.22);
        addBeat(t, 1, false); t += gap(1.5, 2.1);
        addBeat(t, 1, true); t += gap(0.9, 1.3);
        addBeat(t, 0, true); t += gap(0.6, 1.0);
        addBeat(t, 0, true); t += gap(0.25, 0.45);
        addBeat(t, 1, true);
        endAt = t + 2.6;
      } else {
        addBeat(t, 1, false); t += gap(1.4, 2.0);
        addBeat(t, 0, true); t += gap(2.0, 2.6);
        addBeat(t, 1, false); t += gap(0.8, 1.3);
        addBeat(t, 0, true); t += gap(0.25, 0.45);
        addBeat(t, 1, true);
        endAt = t + 2.8;
      }
      choreo.sort((a, b) => a.at - b.at);
    }

    function spawnBeat(beat, W, H) {
      const b = makeBall(beat.lane, W, H, beat.big);
      balls.push(b);
      if (beat.big) {
        focusBall = b;
        focusPulse = 1;
      }
    }

    return {
      update(dt, time, { W, H }) {
        if (!choreo.length) buildChoreography(W, H);
        clock += dt;

        while (spawned < choreo.length && choreo[spawned].at <= clock) {
          spawnBeat(choreo[spawned], W, H);
          spawned++;
        }

        const nextBeat = spawned < choreo.length ? choreo[spawned] : null;
        if (nextBeat && nextBeat.at - clock <= 0.8) {
          cue = nextBeat;
          cuePulse = 0.5 + 0.5 * Math.sin(clock * 9);
        } else if (!cue || (cue.at - clock) > 0.9) {
          cue = null;
        }

        if (clock > endAt) {
          round++;
          buildChoreography(W, H);
        }

        const floorY = H * 0.8;
        const g = 980 * (cfg.gravity || 1);

        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.life += dt;
          b.vy += g * dt;
          b.vx *= Math.pow(0.985, dt * 60);
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.rot += b.vr * dt;
          b.vr *= Math.pow(0.96, dt * 60);
          b.wob += dt * (b.big ? 2.2 : 4.5);

          const laneX = W * (b.lane ? 0.75 : 0.25);
          const half = Math.min(W * 0.19, 190) - b.r * 0.92;
          if (b.x < laneX - half) { b.x = laneX - half; b.vx = Math.abs(b.vx) * 0.55; }
          if (b.x > laneX + half) { b.x = laneX + half; b.vx = -Math.abs(b.vx) * 0.55; }

          const pen = b.y + b.r * b.squash - floorY;
          if (pen > 0) {
            b.y = floorY - b.r * b.squash;
            const impact = Math.abs(b.vy);
            if (impact > 60) {
              const pitch = b.lane ? (b.big ? 0.18 : 0.3) : (b.big ? 0.62 : 0.78);
              emitHit(emit, {
                velocity: clamp(impact / (b.big ? 850 : 1000), 0, 1),
                value: b.lane, pitch,
                gain: b.lane ? 0.58 : 0.86,
                pan: b.lane ? 0.35 : -0.35,
              });
              if (b.big) {
                focusPulse = 1;
                focusBall = b;
                ripples.push({ x: b.x, y: floorY, r: b.r * 0.55, life: 1, color: b.color, big: true });
                banner = { text: 'PERFECT DROP', until: clock + 1.1 };
              } else if (impact > 320) {
                ripples.push({ x: b.x, y: floorY, r: b.r * 0.4, life: 0.7, color: b.color, big: false });
              }
            }
            if (!b.landed) b.landed = true;

            if (b.lane === 0) {
              b.vy = -impact * (b.big ? 0.5 : 0.62);
              b.squashV += impact * (b.big ? 0.0017 : 0.0012);
              b.vr += (rng() - 0.5) * 0.4;
              if (impact < 90) { b.vy = 0; b.sleep += dt; }
            } else {
              b.squashV += impact * (b.big ? 0.0046 : 0.0034);
              b.vy = -impact * (b.big ? 0.12 : 0.18);
              b.vx *= 0.85;
              if (impact < 55) b.vy = 0;
            }
          } else {
            b.sleep = Math.max(0, b.sleep - dt);
          }

          const stiffness = b.lane ? (b.big ? 58 : 78) : (b.big ? 112 : 150);
          const damping = b.lane ? (b.big ? 6 : 8) : (b.big ? 11 : 14);
          const target = 1 + clamp(Math.abs(b.vy) / 2200, 0, b.lane ? 0.3 : 0.14) * (pen <= 0 ? 1 : 0);
          const force = (target - b.squash) * stiffness - b.squashV * damping;
          b.squashV += force * dt;
          b.squash += b.squashV * dt;
          b.squash = clamp(b.squash, b.lane ? 0.46 : 0.76, b.lane ? 1.44 : 1.16);
          b.stretch = 1 / b.squash;
          b.squashV *= Math.pow(b.lane ? 0.35 : 0.15, dt);

          trailPush(b.trail, b.x, b.y, b.big ? 10 : 8);
          if (b.y - b.r > H + 80 || (b.sleep > 1.5 && Math.abs(b.vy) < 5)) balls.splice(i, 1);
        }

        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.life -= dt * (r.big ? 0.75 : 1.1);
          r.r += dt * (r.big ? 220 : 150);
          if (r.life <= 0) ripples.splice(i, 1);
        }

        focusPulse = damp(focusPulse, 0, 5, dt);
      },

      render(c, w, h, { time }) {
        const floorY = h * 0.8;

        for (let lane = 0; lane < 2; lane++) {
          const cx = w * (lane ? 0.75 : 0.25);
          const half = Math.min(w * 0.19, 190);
          const col = colorOf(palette, lane ? 3 : 1);
          const g = c.createLinearGradient(cx - half, 0, cx + half, 0);
          g.addColorStop(0, rgba(col, 0.04));
          g.addColorStop(0.5, rgba(col, 0.12));
          g.addColorStop(1, rgba(col, 0.04));
          drawRoundRect(c, cx - half, h * 0.1, half * 2, floorY - h * 0.1, 18, g);
          c.save();
          c.strokeStyle = rgba(col, 0.45); c.lineWidth = 3;
          c.strokeRect(cx - half, h * 0.1, half * 2, floorY - h * 0.1);
          c.restore();

          const pg = c.createLinearGradient(0, floorY, 0, floorY + 20);
          pg.addColorStop(0, rgba(col, 0.95));
          pg.addColorStop(1, rgba('#000000', 0.4));
          drawRoundRect(c, cx - half - 8, floorY, half * 2 + 16, 18, 8, pg);

          c.fillStyle = rgba('#ffffff', 0.72);
          c.font = '800 ' + Math.round(Math.min(w, h) * 0.042) + 'px system-ui, sans-serif';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(lane ? '100% SOFT' : '0% HARD', cx, h * 0.155);
        }

        // anticipation: light draws toward the next drop lane
        if (cue) {
          const lane = cue.lane ? 1 : 0;
          const cx = w * (cue.lane ? 0.75 : 0.25);
          const col = colorOf(palette, lane ? (cue.big ? 4 : 3) : (cue.big ? 2 : 1));
          const half = Math.min(w * 0.19, 190);
          const beam = c.createLinearGradient(cx, h * 0.1, cx, h * 0.62);
          beam.addColorStop(0, rgba(col, 0.0));
          beam.addColorStop(0.5, rgba(col, 0.05 + cuePulse * 0.05));
          beam.addColorStop(1, rgba(col, 0.0));
          c.fillStyle = beam;
          c.fillRect(cx - half * 0.5, h * 0.1, half, h * 0.5);
          c.save();
          c.strokeStyle = rgba(col, 0.25 + cuePulse * 0.3);
          c.lineWidth = 2.5;
          const rr = (cue.big ? 40 : 24) * (0.85 + cuePulse * 0.2);
          c.beginPath(); c.arc(cx, h * 0.235, rr, 0, Math.PI * 2); c.stroke();
          c.restore();
        }

        c.strokeStyle = rgba('#ffffff', 0.12); c.lineWidth = 2;
        c.beginPath(); c.moveTo(w / 2, h * 0.1); c.lineTo(w / 2, floorY + 24); c.stroke();

        // impact ripples on the floor
        for (const r of ripples) {
          c.save();
          c.strokeStyle = rgba(r.color, r.life * (r.big ? 0.5 : 0.35));
          c.lineWidth = r.big ? 3 : 2;
          c.beginPath();
          c.ellipse(r.x, r.y, r.r, r.r * 0.28, 0, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          const isFocus = b === focusBall;
          drawSphere(c, b.x, b.y, b.r, b.color, {
            glow: 16 + (b.big ? 10 : 0) + (isFocus ? focusPulse * 18 : 0),
            sx: b.stretch,
            sy: b.squash,
            rot: b.rot * 0.08,
            shadow: true,
            shadowY: floorY,
            shadowScale: b.lane ? 1.1 - (1 - b.squash) * 0.2 : 1,
          });
          if (isFocus && focusPulse > 0.05) {
            c.save();
            c.strokeStyle = rgba(b.color, focusPulse * 0.4);
            c.lineWidth = 2;
            c.beginPath();
            c.ellipse(b.x, floorY + 2, b.r * (1.4 + (1 - focusPulse) * 1.4), b.r * 0.4, 0, 0, Math.PI * 2);
            c.stroke();
            c.restore();
          }
        }

        // small local cue text near the drop (deliberately subtle)
        if (banner && banner.until > clock) {
          const a = clamp((banner.until - clock) / 0.5, 0, 1) * 0.55;
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '800 ' + Math.round(Math.min(w, h) * 0.026) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', a);
          c.fillText(banner.text, w / 2, h * 0.2);
          c.restore();
        }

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
// Multiplying balls — suspense hover, burst splits, mosaic payoff.
export const viralMultiply = defineScene('viralMultiply', 'Every Hit Splits Into 3',
  'Balls multiply on impact, building to a glowing mosaic wave.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    const rings = [];
    let clock = 0;
    let round = 0;
    let phase = 'intro';
    let phaseT = 0;
    let seedBall = null;
    let splits = 0;
    let shock = 0;
    let mosaic = 0;
    let banner = null;
    let releaseAt = 1;
    let settleAt = 8;
    let suckAt = 10;
    let resetAt = 11.2;
    let topDropAt = 0;
    let topDrops = 0;
    const maxBalls = 108;
    const gap = (a, b) => a + rng() * (b - a);

    function spawnBall(x, y, r, vx, vy, gen, extra = {}) {
      const b = {
        x, y, r, vx, vy, gen,
        color: colorOf(palette, gen + Math.floor(rng() * 2)),
        trail: [], pulse: 1, sq: 1, sqv: 0, rot: rng() * Math.PI * 2,
        ...extra,
      };
      balls.push(b);
      return b;
    }

    function startRound(W, H) {
      balls.length = 0;
      rings.length = 0;
      splits = 0;
      shock = 0;
      mosaic = 0;
      banner = null;
      phase = 'intro';
      phaseT = 0;
      topDrops = 0;
      releaseAt = gap(0.9, 1.5);
      settleAt = releaseAt + gap(7.2, 8.8);
      suckAt = settleAt + 1.5;
      resetAt = suckAt + 1.1;
      topDropAt = releaseAt + gap(2.2, 3.2);
      seedBall = spawnBall(
        W * 0.5 + (rng() - 0.5) * W * 0.05,
        H * 0.19,
        26 * (cfg.size || 1),
        0, 0, 0,
        { hoverY: H * (0.19 + (rng() - 0.5) * 0.03) }
      );
    }

    function splitBall(b, i, W) {
      const nr = Math.max(5, b.r * 0.62);
      for (let k = 0; k < 3; k++) {
        const ang = -Math.PI / 2 + (k - 1) * (0.42 + rng() * 0.2);
        const sp = 190 + rng() * 200 + Math.min(260, Math.abs(b.vy) * 0.18);
        spawnBall(
          clamp(b.x + (k - 1) * nr * 1.05, nr, W - nr),
          Math.max(nr, b.y - nr * 0.6),
          nr,
          Math.cos(ang) * sp * 0.55 + b.vx * 0.3,
          Math.sin(ang) * sp,
          b.gen + 1
        );
      }
      rings.push({ x: b.x, y: b.y, r: b.r * 0.5, max: b.r * 5.2, life: 1, color: b.color, floor: false });
      rings.push({ x: b.x, y: b.y, r: b.r * 0.35, max: b.r * 3.2, life: 1, color: '#ffffff', floor: false });
      balls.splice(i, 1);
      splits++;
      shock = 1;
      emitHit(emit, {
        velocity: clamp(0.5 + splits * 0.02, 0, 1),
        value: b.x / W,
        pitch: 1 - b.gen / 6,
        gain: 0.7,
      });
    }

    return {
      update(dt, time, { W, H }) {
        if (!seedBall && !balls.length) startRound(W, H);
        clock += dt;
        phaseT += dt;

        const floor = H * 0.86;
        const g = 900 * (cfg.gravity || 1);

        if (phase === 'intro') {
          if (seedBall) {
            const hov = seedBall.hoverY ?? H * 0.19;
            seedBall.y = hov + Math.sin(phaseT * 6.5) * (4 + 3 * Math.sin(phaseT * 3.1));
            seedBall.sq = 1 + Math.sin(phaseT * 8.2) * 0.05;
          }
          if (phaseT >= releaseAt) {
            phase = 'fall';
            if (seedBall) seedBall.vy = 150;
            banner = { text: 'DROP', until: clock + 0.6 };
          }
        } else if (phase === 'cascade') {
          // irregular feeder drops keep growth from feeling uniform
          if (topDrops < 5 && phaseT >= topDropAt && balls.length < maxBalls - 6) {
            spawnBall(
              W * gap(0.16, 0.84), -30,
              17 * (cfg.size || 1) * gap(0.85, 1.1),
              (rng() - 0.5) * 60, gap(60, 140), 1
            );
            topDrops++;
            topDropAt = phaseT + gap(0.7, 2.3) + (rng() < 0.28 ? gap(1.2, 2.4) : 0);
          }
          if (phaseT >= settleAt) {
            phase = 'settle';
            mosaic = 1;
            shock = 1;
            banner = { text: `${splits} SPLITS`, until: clock + 1.5 };
            rings.push({ x: W / 2, y: floor, r: 20, max: Math.max(W, H) * 0.9, life: 1, color: colorOf(palette, 2), floor: true });
            emitHit(emit, { velocity: 1, value: 0.5, pitch: 0.5, gain: 0.9 });
          }
        } else if (phase === 'settle') {
          if (phaseT >= suckAt) phase = 'suck';
        } else if (phase === 'suck') {
          for (const b of balls) {
            b.vx += ((W / 2 - b.x) * 5 - b.vx * 1.6) * dt;
            b.vy += ((H * 0.08 - b.y) * 4 - b.vy * 1.4) * dt;
            b.r = Math.max(1.5, b.r * (1 - 1.6 * dt));
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            trailPush(b.trail, b.x, b.y, 6);
          }
          if (phaseT >= resetAt) {
            round++;
            seedBall = null;
            startRound(W, H);
            return;
          }
        }

        if (phase !== 'suck') {
          for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            b.vy += g * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.vx *= Math.pow(0.996, dt * 60);
            b.pulse = damp(b.pulse, 0, 6, dt);
            b.rot += b.vx * dt * 0.01;

            const stretch = 1 + clamp(Math.abs(b.vy) / 2600, 0, 0.32);
            const targetSq = 2 - stretch;
            b.sqv += ((targetSq - b.sq) * 190 - b.sqv * 16) * dt;
            b.sq = clamp(b.sq + b.sqv * dt, 0.58, 1.34);

            if (b.x < b.r) {
              b.x = b.r; b.vx = Math.abs(b.vx) * 0.86;
              if (Math.abs(b.vx) > 80) emitHit(emit, { velocity: Math.abs(b.vx) / 900, value: b.x / W, pitch: 0.72 - b.gen * 0.05, gain: 0.1 });
            }
            if (b.x > W - b.r) {
              b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.86;
              if (Math.abs(b.vx) > 80) emitHit(emit, { velocity: Math.abs(b.vx) / 900, value: b.x / W, pitch: 0.72 - b.gen * 0.05, gain: 0.1 });
            }

            const pen = b.y + b.r * b.sq - floor;
            if (pen > 0) {
              b.y = floor - b.r * b.sq;
              const impact = Math.abs(b.vy);
              if (impact > 55) {
                b.sqv += impact * 0.0018;
                rings.push({ x: b.x, y: floor, r: b.r * 0.5, max: b.r * 2.6, life: 0.7, color: b.color, floor: true });
                if (impact > 240) {
                  emitHit(emit, { velocity: clamp(impact / 900, 0.15, 1), value: b.x / W, pitch: 1 - b.gen / 6, gain: 0.55 });
                  shock = Math.max(shock, clamp(impact / 1200, 0.2, 1));
                }
              }
              if (phase === 'fall' && b === seedBall) {
                phase = 'cascade';
                seedBall = null;
                splitBall(b, i, W);
                banner = { text: '×3', until: clock + 0.9 };
                continue;
              }
              if (phase === 'cascade' && b.gen < 4 && balls.length < maxBalls - 3 && impact > 120) {
                splitBall(b, i, W);
                if (splits === 9) banner = { text: '×9', until: clock + 0.9 };
                if (splits === 27) banner = { text: '×27', until: clock + 1.1 };
                if (splits === 81) banner = { text: '×81', until: clock + 1.3 };
                continue;
              }
              b.vy = -impact * (0.46 + rng() * 0.16);
              b.vx += (rng() - 0.5) * 180;
            }
            trailPush(b.trail, b.x, b.y, 7);
            if (b.y > H + 120 || b.r < 2.5) balls.splice(i, 1);
          }

          // gentle ball-ball separation so the swarm reads as physical
          for (let i = 0; i < balls.length; i++) {
            for (let j = i + 1; j < balls.length; j++) {
              const a = balls[i], b = balls[j];
              const dx = b.x - a.x, dy = b.y - a.y;
              const d = Math.hypot(dx, dy) || 1;
              const minD = a.r + b.r;
              if (d < minD) {
                const nx = dx / d, ny = dy / d, overlap = (minD - d) * 0.5;
                a.x -= nx * overlap; a.y -= ny * overlap;
                b.x += nx * overlap; b.y += ny * overlap;
                const dv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
                if (dv < 0) {
                  a.vx += nx * dv * 0.5; a.vy += ny * dv * 0.5;
                  b.vx -= nx * dv * 0.5; b.vy -= ny * dv * 0.5;
                }
              }
            }
          }
        }

        shock = damp(shock, 0, 5, dt);
        mosaic = damp(mosaic, 0, 2, dt);
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i];
          r.life -= dt * (r.floor ? 1.1 : 1.6);
          r.r += (r.max - r.r) * (r.floor ? 4.5 : 6) * dt;
          if (r.life <= 0) rings.splice(i, 1);
        }
      },

      render(c, w, h, { time }) {
        const floor = h * 0.86;

        // floor band
        const fg = c.createLinearGradient(0, floor, 0, h);
        fg.addColorStop(0, rgba(colorOf(palette, 0), 0.22));
        fg.addColorStop(1, rgba('#000000', 0.05));
        c.fillStyle = fg; c.fillRect(0, floor, w, h - floor);
        c.strokeStyle = rgba('#ffffff', 0.22); c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, floor); c.lineTo(w, floor); c.stroke();

        // mosaic reaction grows with the swarm
        const grid = clamp(balls.length / 90, 0, 1) * 0.12 + mosaic * 0.26;
        if (grid > 0.015) {
          const cols = 14, rows = 22;
          for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
              const shimmer = 0.5 + 0.5 * Math.sin(time * 3.2 + i * 0.7 + j * 0.9);
              const a = clamp(grid * (0.28 + shimmer * 0.72), 0, 0.3);
              c.fillStyle = rgba(colorOf(palette, i + j * 2), a);
              c.fillRect(i * w / cols, j * h / rows, w / cols - 1.5, h / rows - 1.5);
            }
          }
        }

        // anticipation: target beam + pulsing ring under the hovering ball
        if (phase === 'intro' && seedBall) {
          const sx = seedBall.x;
          const beam = c.createLinearGradient(sx, seedBall.y, sx, floor);
          beam.addColorStop(0, rgba(seedBall.color, 0));
          beam.addColorStop(0.5, rgba(seedBall.color, 0.10 + 0.05 * Math.sin(clock * 9)));
          beam.addColorStop(1, rgba(seedBall.color, 0));
          c.fillStyle = beam;
          c.fillRect(sx - 22, seedBall.y, 44, floor - seedBall.y);

          const pulse = 0.6 + 0.4 * Math.sin(clock * 9);
          c.save();
          c.strokeStyle = rgba(seedBall.color, 0.35 + pulse * 0.35);
          c.lineWidth = 2.5;
          c.beginPath();
          c.ellipse(sx, floor, seedBall.r * (1.6 + pulse * 0.5), seedBall.r * 0.4 * (1.6 + pulse * 0.5), 0, 0, Math.PI * 2);
          c.stroke();
          c.strokeStyle = rgba('#ffffff', 0.16 + pulse * 0.14);
          c.beginPath();
          c.ellipse(sx, floor, seedBall.r * (2.4 + pulse * 0.4), seedBall.r * 0.6 * (2.4 + pulse * 0.4), 0, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        // expanding rings
        for (const r of rings) {
          c.save();
          c.strokeStyle = rgba(r.color, r.life * 0.5);
          c.lineWidth = 2.5;
          c.beginPath();
          if (r.floor) c.ellipse(r.x, r.y, r.r, r.r * 0.26, 0, 0, Math.PI * 2);
          else c.arc(r.x, r.y, r.r, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          drawSphere(c, b.x, b.y, b.r, b.color, {
            glow: 14 + b.pulse * 10 + (b === seedBall ? 18 : 0),
            sx: 2 - b.sq,
            sy: b.sq,
            rot: b.rot * 0.08,
            shadow: true,
            shadowY: floor,
            shadowScale: 0.9,
          });
          if (b === seedBall) {
            c.save();
            c.strokeStyle = rgba('#ffffff', 0.22 + 0.18 * Math.sin(clock * 8));
            c.lineWidth = 2;
            c.beginPath();
            c.arc(b.x, b.y, b.r * 1.5, 0, Math.PI * 2);
            c.stroke();
            c.restore();
          }
        }

        // subtle split counter while the swarm grows
        if (phase === 'cascade' || phase === 'settle') {
          c.save();
          c.textAlign = 'left'; c.textBaseline = 'middle';
          c.font = '800 ' + Math.round(Math.min(w, h) * 0.03) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', 0.35);
          c.fillText('SPLITS ' + splits, w * 0.06, h * 0.075);
          c.restore();
        }

        // milestone banner with pop-in
        if (banner && banner.until > clock) {
          const remain = banner.until - clock;
          const a = clamp(remain / 0.4, 0, 1) * 0.9;
          const pop = 1 + Math.max(0, (remain - 0.75)) * 0.5;
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * 0.085 * pop) + 'px system-ui, sans-serif';
          c.shadowColor = rgba(colorOf(palette, 1), 0.8);
          c.shadowBlur = 26;
          c.fillStyle = rgba('#ffffff', a);
          c.fillText(banner.text, w / 2, h * 0.2);
          c.restore();
        }
      },
    };
  });
// Balls drop onto xylophone keys — phrased melody, anticipation, glissando finale.
export const viralXylophone = defineScene('viralXylophone', 'Xylophone ASMR Notes',
  'Balls drop onto colorful keys, sending out ripples and tuned notes.',
  ({ rng, cfg, palette, emit }) => {
    const keys = 10;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    const pulses = new Array(keys).fill(0);
    const keyYOff = new Array(keys).fill(0);
    const ripples = [];
    const glyphs = [];
    const balls = [];
    let clock = 0;
    let round = 0;
    let schedule = [];
    let nextNote = 0;
    let endAt = 12;
    let banner = null;
    const gap = (a, b) => a + rng() * (b - a);

    const melodyPatterns = [
      [0, 2, 4, 7, 9, 7, 4, 2],
      [0, 4, 7, 9, 7, 4, 2, 0],
      [0, 2, 7, 9, 4, 2, 7, 5],
      [0, 3, 5, 7, 9, 7, 5, 3],
      [9, 7, 4, 2, 0, 2, 4, 7],
    ];

    function playKey(k, velocity, gain) {
      const semi = scale[k];
      emit({
        type: 'collision',
        velocity: clamp(velocity, 0.1, 1),
        value: semi / 24,
        range: 24,
        pitch: semi / 24,
        gain,
        pan: (k / (keys - 1)) * 1.3 - 0.65,
      });
    }

    function buildPhrase() {
      schedule = [];
      nextNote = 0;
      const mel = melodyPatterns[Math.floor(rng() * melodyPatterns.length)];
      let t = 0.5 + rng() * 0.45;
      const n = 13 + Math.floor(rng() * 6);

      for (let i = 0; i < n; i++) {
        const drift = rng() < 0.16 ? (rng() < 0.5 ? -1 : 1) : 0;
        const k = clamp(mel[i % mel.length] + drift, 0, keys - 1);
        schedule.push({ at: t, key: k, power: 0.72 + rng() * 0.28, lead: gap(1.05, 1.28) });
        // swing feel: long-short-long, with occasional real rests
        const swing = i % 2 === 0 ? gap(0.38, 0.52) : gap(0.2, 0.3);
        t += swing * (rng() < 0.14 ? 2.1 + rng() : 1);
        if (rng() < 0.12) {
          schedule.push({ at: t, key: clamp(k + 2, 0, keys - 1), power: 0.6 + rng() * 0.2, lead: gap(1.05, 1.28) });
        }
      }

      // finale: rising or falling glissando, then a strummed chord
      t += gap(0.75, 1.35);
      const dir = rng() < 0.5 ? 1 : -1;
      const start = dir > 0 ? 0 : keys - 1;
      for (let i = 0; i < keys; i++) {
        schedule.push({ at: t + i * (0.075 + rng() * 0.02), key: clamp(start + dir * i, 0, keys - 1), power: 0.82 + rng() * 0.18, lead: gap(1.05, 1.22) });
      }
      const strum = t + keys * 0.09 + gap(0.3, 0.45);
      const chord = [0, 2, 4, 5, 7, 9].filter(() => rng() < 0.85);
      chord.forEach((k, i) => schedule.push({ at: strum + i * 0.075, key: k, power: 1, lead: gap(1.0, 1.16) }));

      endAt = strum + chord.length * 0.075 + gap(2.1, 2.7);
      schedule.sort((a, b) => a.at - b.at);
    }

    function spawn(note, W) {
      const keyW = W / keys;
      const kx = W * (note.key + 0.5) / keys;
      const lead = note.lead;
      const r = (8 + rng() * 1.8) * (cfg.size || 1);
      const g = 980 * (cfg.gravity || 1);
      const dist = 1500;
      // solve for an initial velocity that lands close to the scheduled beat
      const vy0 = clamp((dist - 0.5 * g * lead * lead) / lead, 80, 1400);
      balls.push({
        x: kx + (rng() - 0.5) * keyW * 0.22,
        y: -r,
        vx: (rng() - 0.5) * 10,
        vy: vy0,
        r,
        color: colorOf(palette, note.key),
        trail: [],
        key: note.key,
        power: note.power,
        hitAt: clock + lead,
        hit: false,
        wob: rng() * Math.PI * 2,
        deadAt: 0,
      });
    }

    buildPhrase();

    return {
      update(dt, time, { W, H }) {
        clock += dt;
        if (clock > endAt) {
          round++;
          buildPhrase();
          balls.length = 0;
          clock = 0;
          banner = { text: 'AGAIN', until: 1.4 };
        }

        const keyY = H * 0.74;
        const g = 980 * (cfg.gravity || 1);

        while (nextNote < schedule.length && clock >= schedule[nextNote].at - schedule[nextNote].lead) {
          spawn(schedule[nextNote], W);
          nextNote++;
        }

        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += g * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.vx *= Math.pow(0.996, dt * 60);
          b.wob += dt * 7;

          if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.7; }
          if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.7; }

          if (!b.hit && b.y + b.r >= keyY && b.vy > 0) {
            const k = clamp(Math.floor(b.x / W * keys), 0, keys - 1);
            b.y = keyY - b.r;
            const impact = clamp(b.vy / 1000, 0.12, 1);
            pulses[k] = 1;
            keyYOff[k] = 9 * impact;
            ripples.push({ x: W * (k + 0.5) / keys, y: keyY, r: 10, life: 1, color: colorOf(palette, k) });
            glyphs.push({ x: W * (k + 0.5) / keys, y: keyY - 26, vy: -70 - impact * 40, life: 1, color: colorOf(palette, k), char: '♪' });
            playKey(k, impact * b.power, 0.55 + impact * 0.35);
            b.hit = true;
            b.key = k;
            b.vy = -b.vy * (0.16 + rng() * 0.1);
            b.vx += (rng() - 0.5) * 70;
            b.deadAt = clock + 0.45;
            b.trail.length = 0;
          }

          trailPush(b.trail, b.x, b.y, 8);
          if ((b.hit && clock > b.deadAt) || b.y - b.r > H + 60) balls.splice(i, 1);
        }

        for (let i = 0; i < keys; i++) {
          pulses[i] = damp(pulses[i], 0, 8, dt);
          keyYOff[i] = damp(keyYOff[i], 0, 18, dt);
        }
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.life -= dt * 1.1;
          r.r += dt * 120;
          if (r.life <= 0) ripples.splice(i, 1);
        }
        for (let i = glyphs.length - 1; i >= 0; i--) {
          const n = glyphs[i];
          n.life -= dt * 1.1;
          n.y += n.vy * dt;
          n.vy *= Math.pow(0.94, dt * 60);
          if (n.life <= 0) glyphs.splice(i, 1);
        }
      },

      render(c, w, h, { time }) {
        const keyY = h * 0.74;
        const kw = w / keys * 0.9;
        const kh = h * 0.15;

        // back board
        c.fillStyle = rgba('#000000', 0.12);
        c.fillRect(0, keyY - 10, w, h - keyY + 10);

        // anticipation: derive the key about to be hit and glow it early
        const anticipation = new Array(keys).fill(0);
        let nearest = null;
        for (const b of balls) {
          if (b.hit) continue;
          const remain = clamp((b.hitAt - clock) / 1.15, 0, 1);
          const a = (1 - remain) * 0.55 * (b.power || 0.8);
          anticipation[b.key] = Math.max(anticipation[b.key], a);
          if (!nearest || remain < nearest.remain) nearest = { key: b.key, remain };
        }

        for (let i = 0; i < keys; i++) {
          const x = w * (i + 0.5) / keys;
          const y = keyY + keyYOff[i];
          const color = colorOf(palette, i);
          const glow = pulses[i] * 30 + anticipation[i] * 26;
          c.save();
          c.shadowColor = color;
          c.shadowBlur = 8 + glow;
          const g = c.createLinearGradient(x, y, x, y + kh);
          g.addColorStop(0, rgba('#ffffff', 0.32 + anticipation[i] * 0.3));
          g.addColorStop(0.18, color);
          g.addColorStop(1, rgba('#000000', 0.25));
          drawRoundRect(c, x - kw / 2, y, kw, kh, 6, g);
          c.restore();
          c.fillStyle = rgba('#ffffff', 0.2 + anticipation[i] * 0.3);
          c.fillRect(x - kw / 2 + 4, y + 4, kw - 8, 4);

          // impact pads
          if (pulses[i] > 0.02) {
            c.save();
            c.strokeStyle = rgba(color, pulses[i] * 0.6);
            c.lineWidth = 2;
            c.beginPath();
            c.ellipse(x, y - 2, kw * (0.4 + (1 - pulses[i]) * 0.3), 5, 0, 0, Math.PI * 2);
            c.stroke();
            c.restore();
          }
        }

        // target ring hovering above the incoming key
        if (nearest) {
          const x = w * (nearest.key + 0.5) / keys;
          const prog = 1 - nearest.remain;
          const rad = 8 + (1 - prog) * 34;
          c.save();
          c.strokeStyle = rgba(colorOf(palette, nearest.key), 0.25 + prog * 0.45);
          c.lineWidth = 2.2;
          c.beginPath();
          c.arc(x, keyY - 118, rad, 0, Math.PI * 2);
          c.stroke();
          c.strokeStyle = rgba('#ffffff', 0.12 + prog * 0.18);
          c.beginPath();
          c.arc(x, keyY - 118, rad * 0.45, 0, Math.PI * 2);
          c.stroke();
          // faint drop guide
          const beam = c.createLinearGradient(x, keyY - 118, x, keyY);
          beam.addColorStop(0, rgba(colorOf(palette, nearest.key), 0.09));
          beam.addColorStop(1, rgba(colorOf(palette, nearest.key), 0.0));
          c.fillStyle = beam;
          c.fillRect(x - 10, keyY - 118, 20, 118);
          c.restore();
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

        // floating note glyphs
        for (const n of glyphs) {
          c.font = '700 ' + Math.round(Math.min(w, h) * 0.028) + 'px system-ui, sans-serif';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillStyle = rgba(n.color, n.life * 0.85);
          c.fillText(n.char, n.x, n.y);
        }

        // balls
        for (const b of balls) {
          drawTrail(c, b.trail, b.color, b.r);
          drawSphere(c, b.x, b.y, b.r, b.color, { glow: 16, shadow: true, shadowY: keyY, shadowScale: 0.7 });
        }

        // phrase progress HUD
        const prog = clamp(clock / Math.max(0.001, endAt), 0, 1);
        c.save();
        c.fillStyle = rgba('#ffffff', 0.09);
        drawRoundRect(c, w * 0.18, h * 0.062, w * 0.64, 5, 3, rgba('#ffffff', 0.09));
        drawRoundRect(c, w * 0.18, h * 0.062, w * 0.64 * prog, 5, 3, rgba(colorOf(palette, 2), 0.55));
        c.font = '800 ' + Math.round(Math.min(w, h) * 0.024) + 'px system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = rgba('#ffffff', 0.4);
        c.fillText('PHRASE ' + (round + 1), w / 2, h * 0.095);
        c.restore();

        if (banner && banner.until > clock) {
          const a = clamp((banner.until - clock) / 0.4, 0, 1) * 0.8;
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * 0.06) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', a);
          c.fillText(banner.text, w / 2, h * 0.22);
          c.restore();
        }
      },
    };
  });
// Coupled metronomes - long drift, held almost-sync, sudden lock, shared chord.
export const viralMetronome = defineScene('viralMetronome', 'Metronomes Sync Themselves',
  'Dozens of pendulums drift into perfect sync, then strike together.',
  ({ rng, cfg, palette, emit }) => {
    const n = Math.max(7, Math.min(24, Math.round((cfg.count || 16) * 0.6)));
    const gap = (a, b) => a + rng() * (b - a);
    let ps = [];
    let clock = 0;
    let round = 0;
    let phase = 'drift';
    let phaseT = 0;
    let snapAt = 6;
    let chordAt = 7;
    let endAt = 10;
    let order = 0;
    let flash = 0;
    let ring = 0;
    let banner = null;
    let lastStrike = -1;

    function startRound() {
      ps = Array.from({ length: n }, (_, i) => ({
        phase: rng() * Math.PI * 2,
        vel: 2.1 * (0.94 + rng() * 0.12),
        prev: 0,
        pulse: 0,
        drift: 0.4 + rng() * 1.3,
        offset: rng() * Math.PI * 2,
      }));
      ps.forEach((p) => { p.prev = Math.sin(p.phase); });
      phase = 'drift';
      phaseT = 0;
      snapAt = gap(5.2, 7.0);
      chordAt = snapAt + gap(0.65, 1.0);
      endAt = chordAt + gap(2.5, 3.2);
      order = 0;
      flash = 0;
      ring = 0;
      banner = null;
      lastStrike = -1;
      round++;
    }

    startRound();

    return {
      update(dt) {
        clock += dt;
        phaseT += dt;

        if (phase === 'drift' && phaseT >= snapAt - 1.15) {
          phase = 'almost';
          banner = { text: 'ALMOST...', until: clock + 1.4 };
        }
        if (phase === 'almost' && phaseT >= snapAt) phase = 'snap';
        if (phase === 'snap' && phaseT >= chordAt) {
          phase = 'chord';
          flash = 1;
          ring = 1;
          banner = { text: 'IN SYNC', until: clock + 1.7 };
          emit({ type: 'collision', velocity: 1, value: 0.5, pitch: 0.85, gain: 0.95 });
          // small staggered after-notes make the shared strike feel like a chord
          for (let i = 0; i < 3; i++) {
            emit({
              type: 'collision', velocity: 0.5, value: 0.35 + i * 0.15,
              pitch: 0.55 + i * 0.12, gain: 0.4,
              pan: (i - 1) * 0.45,
            });
          }
        }
        if (phase === 'chord' && phaseT >= endAt) startRound();

        let sx = 0, sy = 0;
        for (const p of ps) { sx += Math.cos(p.phase); sy += Math.sin(p.phase); }
        order = Math.hypot(sx, sy) / n;
        const mean = Math.atan2(sy, sx);
        const coupling = phase === 'drift' ? 0.05 : phase === 'almost' ? 0.3 : phase === 'snap' ? 4.2 : 0;

        let struck = false;
        for (let i = 0; i < n; i++) {
          const p = ps[i];
          let d = mean - p.phase;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          p.vel = damp(p.vel, 2.1, 0.45, dt);
          p.phase += (p.vel + d * coupling + Math.sin(clock * p.drift + p.offset) * 0.045) * dt;
          const s = Math.sin(p.phase);
          if (p.prev < 0.985 && s >= 0.985) {
            p.pulse = 1;
            if (!struck && clock - lastStrike > 0.09) {
              struck = true;
              lastStrike = clock;
              const vel = phase === 'chord' ? 0.85 : 0.18 + order * 0.42;
              emitHit(emit, {
                velocity: vel,
                value: i / n,
                pitch: i / (n - 1 || 1),
                gain: phase === 'chord' ? 0.55 : 0.38,
                pan: (i / (n - 1 || 1)) * 1.6 - 0.8,
              });
            }
          }
          p.prev = s;
          p.pulse = damp(p.pulse, 0, 8, dt);
        }

        flash = damp(flash, 0, 3.2, dt);
        ring = damp(ring, 0, 2.4, dt);
      },

      render(c, w, h) {
        const baseY = h * 0.78;
        const L = Math.min(h * 0.44, 290);
        c.fillStyle = rgba('#ffffff', 0.1);
        drawRoundRect(c, w * 0.06, baseY, w * 0.88, 20, 8, rgba('#ffffff', 0.1));

        for (let i = 0; i < n; i++) {
          const p = ps[i];
          const x = w * (i + 0.5) / n;
          const ang = Math.sin(p.phase) * 0.52;
          const tipX = x + Math.sin(ang) * L;
          const tipY = baseY - Math.cos(ang) * L;
          const col = colorOf(palette, i);
          c.strokeStyle = rgba(col, 0.72);
          c.lineWidth = 3.5;
          c.beginPath(); c.moveTo(x, baseY); c.lineTo(tipX, tipY); c.stroke();
          if (p.pulse > 0.02) {
            c.strokeStyle = rgba(col, p.pulse * 0.35);
            c.lineWidth = 2;
            c.beginPath(); c.arc(tipX, tipY, 12 + (1 - p.pulse) * 22, 0, Math.PI * 2); c.stroke();
          }
          drawSphere(c, tipX, tipY, 7 + p.pulse * 3.5, col, { glow: 14 + p.pulse * 20, shadow: false });
          c.fillStyle = rgba('#ffffff', 0.75);
          c.beginPath(); c.arc(x, baseY, 3, 0, Math.PI * 2); c.fill();
        }

        // sync meter - pulses during the held "almost" moment
        const barW = w * 0.36, bx = w / 2 - barW / 2, by = h * 0.1;
        const almost = phase === 'almost' ? 0.5 + 0.5 * Math.sin(clock * 11) : 0;
        c.save();
        c.shadowColor = colorOf(palette, 2);
        c.shadowBlur = 8 + almost * 22;
        drawRoundRect(c, bx, by, barW, 10, 5, rgba('#ffffff', 0.1));
        drawRoundRect(c, bx, by, barW * clamp(order + almost * 0.04, 0, 1), 10, 5, colorOf(palette, 2));
        c.restore();
        c.fillStyle = rgba('#ffffff', 0.72);
        c.font = '700 ' + Math.round(Math.min(w, h) * 0.024) + 'px system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(`SYNC ${Math.round(order * 100)}%`, w / 2, by - 12);

        if (ring > 0.02) {
          c.save();
          c.strokeStyle = rgba(colorOf(palette, 4), ring * 0.5);
          c.lineWidth = 4;
          c.beginPath();
          c.ellipse(w / 2, baseY, w * (0.2 + (1 - ring) * 0.5), h * (0.05 + (1 - ring) * 0.12), 0, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }
        if (flash > 0.01) {
          c.fillStyle = rgba(colorOf(palette, 4), flash * 0.18);
          c.fillRect(0, 0, w, h);
        }
        if (banner && banner.until > clock) {
          const a = clamp((banner.until - clock) / 0.4, 0, 1);
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * 0.055) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', a * 0.85);
          c.fillText(banner.text, w / 2, h * 0.2);
          c.restore();
        }
      },
    };
  });

// Eight marbles, eight tuned bars - a phrased melody with a golden finale.
export const viralMarbleMusic = defineScene('viralMarbleMusic', '8 Marbles Playing a Song',
  'Eight marbles tumble onto tuned bars; the last one is golden.',
  ({ rng, cfg, palette, emit }) => {
    const lanes = Math.max(6, Math.min(10, Math.round(cfg.count || 8)));
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    const golden = lanes - 1;
    const gap = (a, b) => a + rng() * (b - a);
    const pulse = new Array(lanes).fill(0);
    const ripples = [];
    const glyphs = [];
    const marbles = Array.from({ length: lanes }, (_, i) => ({
      i, x: 0, y: -80, vy: 0, r: 10 * (cfg.size || 1),
      color: i === golden ? '#ffd43b' : colorOf(palette, i),
      trail: [], active: false, hitAt: 0, lead: 1.1, power: 0.8,
    }));
    let schedule = [];
    let nextNote = 0;
    let clock = 0;
    let round = 0;
    let endAt = 11;
    let banner = null;

    const patterns = [
      [0, 2, 4, 7, 5, 4, 2, 0],
      [0, 4, 7, 5, 4, 2, 0, 2],
      [7, 5, 4, 2, 0, 2, 4, 5],
      [0, 3, 5, 7, 5, 3, 2, 0],
    ];

    function playLane(k, velocity, gain) {
      const semi = scale[k % scale.length];
      emit({
        type: 'collision',
        velocity: clamp(velocity, 0.12, 1),
        value: semi / 24,
        range: 24,
        pitch: semi / 24,
        gain,
        pan: (k / (lanes - 1)) * 1.3 - 0.65,
      });
    }

    function buildSong() {
      schedule = [];
      nextNote = 0;
      const mel = patterns[Math.floor(rng() * patterns.length)];
      let t = 0.5 + rng() * 0.4;
      const n = 12 + Math.floor(rng() * 5);
      for (let i = 0; i < n; i++) {
        const k = clamp(mel[i % mel.length] % lanes, 0, lanes - 1);
        schedule.push({ at: t, lane: k, power: gap(0.72, 1), lead: gap(1.05, 1.25) });
        const swing = i % 2 === 0 ? gap(0.36, 0.5) : gap(0.2, 0.3);
        t += swing * (rng() < 0.13 ? 2.1 + rng() : 1);
        if (rng() < 0.1) schedule.push({ at: t, lane: clamp(k + 2, 0, lanes - 1), power: 0.6, lead: gap(1.05, 1.2) });
      }
      t += gap(0.8, 1.3);
      // golden marble takes the spotlight
      schedule.push({ at: t, lane: golden, power: 1, lead: 1.1 });
      schedule.push({ at: t + gap(0.35, 0.5), lane: golden, power: 1, lead: 1.1 });
      schedule.push({ at: t + gap(0.8, 1.05), lane: golden, power: 1, lead: 1.1 });
      const chord = t + 1.55;
      for (let i = 0; i < lanes; i += 2) schedule.push({ at: chord + (i / 2) * 0.075, lane: i, power: 0.95, lead: gap(1.0, 1.15) });
      endAt = chord + (lanes / 2) * 0.075 + gap(2.2, 2.8);
      schedule.sort((a, b) => a.at - b.at);
    }

    function drop(note, H) {
      const m = marbles[note.lane];
      const barY = H * 0.78;
      const g = 980 * (cfg.gravity || 1);
      const dist = barY + m.r;
      m.x = (note.lane + 0.5) / lanes * 1080 + gap(-6, 6);
      m.y = -m.r;
      m.vy = clamp((dist - 0.5 * g * note.lead * note.lead) / note.lead, 80, 1400);
      m.active = true;
      m.hitAt = clock + note.lead;
      m.lead = note.lead;
      m.power = note.power;
      m.trail.length = 0;
    }

    buildSong();

    return {
      update(dt, time, { W, H }) {
        clock += dt;
        if (clock > endAt) {
          round++;
          buildSong();
          clock = 0;
          marbles.forEach((m) => { m.active = false; m.trail.length = 0; });
          banner = { text: 'ENCORE', until: 1.3 };
        }
        const barY = H * 0.78;
        const g = 980 * (cfg.gravity || 1);

        while (nextNote < schedule.length && clock >= schedule[nextNote].at - schedule[nextNote].lead) {
          const note = schedule[nextNote];
          const m = marbles[note.lane];
          m.x = W * (note.lane + 0.5) / lanes + gap(-W / lanes * 0.08, W / lanes * 0.08);
          m.y = -m.r;
          m.vy = clamp(((barY + m.r) - 0.5 * g * note.lead * note.lead) / note.lead, 80, 1400);
          m.active = true;
          m.hitAt = clock + note.lead;
          m.lead = note.lead;
          m.power = note.power;
          m.trail.length = 0;
          nextNote++;
        }

        for (const m of marbles) {
          if (!m.active) continue;
          m.vy += g * dt;
          m.y += m.vy * dt;
          if (m.y + m.r >= barY) {
            m.y = barY - m.r;
            const k = m.i;
            const impact = clamp(m.vy / 1100, 0.14, 1);
            pulse[k] = 1;
            const isGold = k === golden;
            ripples.push({ x: m.x, y: barY, r: 8, life: 1, color: m.color, gold: isGold });
            glyphs.push({ x: m.x, y: barY - 24, vy: -70 - impact * 45, life: 1, color: m.color, char: isGold ? '★' : '♪' });
            playLane(k, impact * m.power, isGold ? 0.85 : 0.55 + impact * 0.3);
            if (isGold) {
              for (let j = 0; j < 10; j++) {
                const a = j / 10 * Math.PI * 2;
                ripples.push({ x: m.x, y: barY, r: 5, life: 0.8, color: m.color, gold: true, dx: Math.cos(a) * 120, dy: Math.sin(a) * 60 });
              }
            }
            m.active = false;
            m.trail.length = 0;
            continue;
          }
          trailPush(m.trail, m.x, m.y, 8);
        }

        for (let i = 0; i < lanes; i++) pulse[i] = damp(pulse[i], 0, 8, dt);
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.life -= dt * 1.2;
          r.r += dt * (r.gold ? 170 : 120);
          if (r.dx) { r.x += r.dx * dt; r.y += r.dy * dt; }
          if (r.life <= 0) ripples.splice(i, 1);
        }
        for (let i = glyphs.length - 1; i >= 0; i--) {
          const n = glyphs[i];
          n.life -= dt * 1.05;
          n.y += n.vy * dt;
          n.vy *= Math.pow(0.94, dt * 60);
          if (n.life <= 0) glyphs.splice(i, 1);
        }
      },

      render(c, w, h) {
        const barY = h * 0.78;
        const bw = w / lanes * 0.78;
        const kh = h * 0.15;
        const anticipation = new Array(lanes).fill(0);
        let nearest = null;
        for (const m of marbles) {
          if (!m.active) continue;
          const remain = clamp((m.hitAt - clock) / Math.max(0.3, m.lead), 0, 1);
          anticipation[m.i] = Math.max(anticipation[m.i], (1 - remain) * 0.5 * m.power);
          if (!nearest || remain < nearest.remain) nearest = { lane: m.i, remain };
        }

        c.fillStyle = rgba('#000000', 0.12);
        c.fillRect(0, barY - 10, w, h - barY + 10);
        for (let i = 0; i < lanes; i++) {
          const x = w * (i + 0.5) / lanes;
          const gold = i === golden;
          const col = gold ? '#ffd43b' : colorOf(palette, i);
          c.save();
          c.shadowColor = col;
          c.shadowBlur = 8 + pulse[i] * 30 + anticipation[i] * 28;
          const g = c.createLinearGradient(x, barY, x, barY + kh);
          g.addColorStop(0, rgba('#ffffff', 0.3 + anticipation[i] * 0.3));
          g.addColorStop(0.2, col);
          g.addColorStop(1, rgba('#000000', 0.25));
          drawRoundRect(c, x - bw / 2, barY, bw, kh, 6, g);
          c.restore();
          c.fillStyle = rgba('#ffffff', 0.2 + anticipation[i] * 0.3);
          c.fillRect(x - bw / 2 + 4, barY + 4, bw - 8, 4);
        }

        if (nearest) {
          const x = w * (nearest.lane + 0.5) / lanes;
          const col = nearest.lane === golden ? '#ffd43b' : colorOf(palette, nearest.lane);
          const prog = 1 - nearest.remain;
          c.save();
          c.strokeStyle = rgba(col, 0.25 + prog * 0.45);
          c.lineWidth = 2.2;
          c.beginPath(); c.arc(x, barY - 112, 8 + (1 - prog) * 32, 0, Math.PI * 2); c.stroke();
          const beam = c.createLinearGradient(x, barY - 112, x, barY);
          beam.addColorStop(0, rgba(col, 0.08));
          beam.addColorStop(1, rgba(col, 0));
          c.fillStyle = beam;
          c.fillRect(x - 9, barY - 112, 18, 112);
          c.restore();
        }

        for (const r of ripples) {
          c.strokeStyle = rgba(r.color, r.life * (r.gold ? 0.65 : 0.45));
          c.lineWidth = r.gold ? 3 : 2;
          c.beginPath(); c.arc(r.x, r.y, r.r, Math.PI, Math.PI * 2); c.stroke();
        }
        for (const n of glyphs) {
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '800 ' + Math.round(Math.min(w, h) * (n.char === '★' ? 0.038 : 0.028)) + 'px system-ui, sans-serif';
          c.fillStyle = rgba(n.color, n.life * 0.9);
          c.fillText(n.char, n.x, n.y);
        }
        for (const m of marbles) {
          if (!m.active) continue;
          drawTrail(c, m.trail, m.color, m.r);
          drawSphere(c, m.x, m.y, m.r, m.color, { glow: 16, shadow: true, shadowY: barY, shadowScale: 0.8 });
        }

        const prog = clamp(clock / Math.max(0.001, endAt), 0, 1);
        c.save();
        drawRoundRect(c, w * 0.2, h * 0.062, w * 0.6, 5, 3, rgba('#ffffff', 0.09));
        drawRoundRect(c, w * 0.2, h * 0.062, w * 0.6 * prog, 5, 3, rgba(colorOf(palette, 3), 0.55));
        c.font = '800 ' + Math.round(Math.min(w, h) * 0.024) + 'px system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = rgba('#ffffff', 0.4);
        c.fillText('VERSE ' + (round + 1), w / 2, h * 0.095);
        c.restore();
        if (banner && banner.until > clock) {
          const a = clamp((banner.until - clock) / 0.4, 0, 1) * 0.8;
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * 0.06) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', a);
          c.fillText(banner.text, w / 2, h * 0.22);
          c.restore();
        }
      },
    };
  });

// Five colored squares race to the finish — lead changes, stalls, photo finish.
export const viralRace = defineScene('viralRace', 'Square Race — Who Wins?',
  'Five squares race through a glowing track — only one reaches the finish.',
  ({ rng, cfg, palette, emit }) => {
    const lanes = 5;
    const confetti = [];
    let racers = [];
    let winner = -1;
    let clock = 0;
    let raceEnd = 9;
    let phase = 'race';
    let banner = null;
    let finishAt = 0;
    let resultUntil = 0;
    let cues = [];
    const gap = (a, b) => a + rng() * (b - a);
    const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

    function progressAt(kfs, t) {
      if (t <= 0) return 0;
      if (t >= raceEnd) return kfs[kfs.length - 1].p;
      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i], b = kfs[i + 1];
        if (t >= a.t && t < b.t) {
          const u = (t - a.t) / Math.max(0.001, b.t - a.t);
          // fast segments feel punchy, slow ones feel like a stall
          const eased = (b.p - a.p) > 0.12 ? easeOutCubic(u) : smooth(u);
          return a.p + (b.p - a.p) * eased;
        }
      }
      return kfs[kfs.length - 1].p;
    }

    function buildRace() {
      clock = 0;
      winner = -1;
      phase = 'race';
      confetti.length = 0;
      cues = [];
      banner = null;
      raceEnd = gap(8.8, 10.8);
      const win = Math.floor(rng() * lanes);
      banner = { text: 'WHO WINS?', until: 1.7 };

      // shared irregular checkpoint times (never uniform, always ordered)
      const times = [0];
      const stops = 6 + Math.floor(rng() * 3);
      const rawGaps = [];
      let rawSum = 0;
      for (let i = 0; i < stops; i++) {
        const g = gap(0.75, 1.6) * (rng() < 0.25 ? 1.8 : 1);
        rawGaps.push(g);
        rawSum += g;
      }
      let t = 0.35;
      const span = Math.max(1.5, raceEnd - 1.1);
      for (const g of rawGaps) {
        t += (g / rawSum) * span;
        times.push(t);
      }
      times.push(raceEnd);

      // targets: winner crosses first, runner-up is a photo finish behind
      const others = [];
      for (let i = 0; i < lanes; i++) if (i !== win) others.push(i);
      others.sort(() => rng() - 0.5);
      const targets = new Array(lanes).fill(0);
      targets[win] = 1;
      others.forEach((i, idx) => { targets[i] = clamp(0.992 - idx * 0.012 - rng() * 0.004, 0.9, 0.995); });

      racers = Array.from({ length: lanes }, (_, i) => {
        const raw = [];
        let p = 0;
        for (const tm of times) {
          if (tm === 0) { raw.push({ t: 0, p: 0 }); continue; }
          const surge = rng() < 0.22 ? gap(0.05, 0.13) : 0;
          const stall = rng() < 0.2 ? gap(0.02, 0.08) : 0;
          p = Math.min(0.98, p + gap(0.09, 0.3) + surge - stall);
          raw.push({ t: tm, p });
        }
        // normalize intermediate progress to the final target
        const total = raw[raw.length - 1].p || 1;
        const kfs = raw.map((k, idx) => ({
          t: idx === raw.length - 1 ? raceEnd : Math.min(raceEnd - 0.25, k.t),
          p: idx === raw.length - 1 ? targets[i] : clamp((k.p / total) * Math.max(0.9, targets[i]) * 0.99, 0, 0.975),
        }));
        // make the final stretch a real overtake: winner sits just behind late
        if (i === win && kfs.length > 2) {
          kfs[kfs.length - 2].p = Math.min(kfs[kfs.length - 2].p, 0.955);
        }
        kfs.sort((a, b) => a.t - b.t);
        for (let idx = 1; idx < kfs.length; idx++) kfs[idx].p = Math.max(kfs[idx].p, kfs[idx - 1].p);
        if (i === win && kfs.length > 2) {
          const j = kfs.length - 2;
          kfs[j].p = Math.max(kfs[j - 1].p, Math.min(kfs[j].p, 0.955));
        }
        return {
          i,
          kfs,
          p: 0,
          prev: 0,
          speed: 0,
          wob: rng() * Math.PI * 2,
          color: colorOf(palette, i),
          spin: 0,
          tick: 0,
          finished: false,
        };
      });

      // dramatic beats (irregular): stall callout, photo finish
      cues = [
        { at: raceEnd * gap(0.42, 0.55), text: 'LEAD CHANGE' },
        { at: raceEnd * gap(0.62, 0.72), text: 'FINAL STRETCH' },
        { at: raceEnd - 0.9, text: 'PHOTO FINISH' },
      ];
      cues.sort((a, b) => a.at - b.at);
    }

    buildRace();

    return {
      update(dt, time, { W, H }) {
        clock += dt;
        if (phase === 'race') {
          for (const r of racers) {
            r.prev = r.p;
            r.p = progressAt(r.kfs, clock);
            const v = (r.p - r.prev) / Math.max(0.001, dt);
            r.speed = damp(r.speed, v, 8, dt);
            r.wob += dt * (3 + v * 14);
            r.spin = damp(r.spin, clamp(v * 2.2, -0.25, 0.25), 7, dt);
            const marks = [0.33, 0.66, 0.9];
            if (r.tick < marks.length && r.p >= marks[r.tick]) {
              r.tick++;
              emit({
                type: 'collision',
                velocity: 0.22,
                value: r.i / lanes,
                pitch: 0.5 + r.i * 0.04,
                gain: 0.2,
                pan: (r.i / (lanes - 1)) * 1.3 - 0.65,
              });
            }
          }
          for (const c of cues) {
            if (!c.done && clock >= c.at) {
              c.done = true;
              banner = { text: c.text, until: clock + 1.15 };
              if (c.text === 'PHOTO FINISH') {
                emit({ type: 'collision', velocity: 0.7, value: 0.5, pitch: 0.9, gain: 0.5 });
              }
            }
          }
          if (clock >= raceEnd) {
            phase = 'finish';
            finishAt = clock;
            const order = racers.slice().sort((a, b) => b.p - a.p);
            winner = order[0].i;
            resultUntil = clock + gap(3.2, 3.9);
            banner = { text: 'WINNER', until: resultUntil };
            emit({ type: 'collision', velocity: 1, value: 0.5, pitch: 1, gain: 0.95 });
            for (let i = 0; i < 70; i++) {
              const ang = rng() * Math.PI * 2;
              const sp = 120 + rng() * 420;
              confetti.push({
                x: W * (winner + 0.5) / lanes,
                y: H * 0.84,
                vx: Math.cos(ang) * sp,
                vy: Math.sin(ang) * sp - 220,
                rot: rng() * Math.PI * 2,
                vr: (rng() - 0.5) * 12,
                life: 0.9 + rng() * 0.8,
                color: colorOf(palette, Math.floor(rng() * 5)),
                size: 4 + rng() * 7,
              });
            }
          }
        } else if (phase === 'finish') {
          for (const r of racers) {
            if (r.i === winner) {
              r.speed = damp(r.speed, 0, 5, dt);
              r.spin = damp(r.spin, 0, 4, dt);
            } else {
              r.p = Math.min(1, r.p + dt * 0.02);
              r.speed = damp(r.speed, 0, 6, dt);
              r.wob += dt * 2;
            }
          }
          if (clock > resultUntil) buildRace();
        }

        for (let i = confetti.length - 1; i >= 0; i--) {
          const p = confetti[i];
          p.vy += 700 * dt;
          p.vx *= Math.pow(0.99, dt * 60);
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
          p.life -= dt * 0.55;
          if (p.life <= 0 || p.y > H + 40) confetti.splice(i, 1);
        }
      },

      render(c, w, h, { time }) {
        const finish = h * 0.84;
        const start = h * 0.06;

        for (let i = 0; i < lanes; i++) {
          const x0 = w * i / lanes;
          c.fillStyle = i % 2 ? rgba('#ffffff', 0.015) : rgba(colorOf(palette, i), 0.05);
          c.fillRect(x0 + 2, 0, w / lanes - 4, h);
          c.strokeStyle = rgba('#ffffff', 0.07);
          c.strokeRect(x0 + 2, 0, w / lanes - 4, h);
          // lane tag
          c.font = '800 ' + Math.round(Math.min(w, h) * 0.022) + 'px system-ui, sans-serif';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillStyle = rgba(colorOf(palette, i), 0.5);
          c.fillText('0' + (i + 1), x0 + w / lanes / 2, h * 0.035);
        }

        // checkpoints
        for (const cp of [0.33, 0.66]) {
          const y = start + (finish - start) * cp;
          c.save();
          c.setLineDash([10, 10]);
          c.strokeStyle = rgba('#ffffff', 0.13);
          c.lineWidth = 2;
          c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
          c.restore();
          c.font = '700 ' + Math.round(Math.min(w, h) * 0.017) + 'px system-ui, sans-serif';
          c.textAlign = 'left'; c.textBaseline = 'bottom';
          c.fillStyle = rgba('#ffffff', 0.2);
          c.fillText(Math.round(cp * 100) + '%', 10, y - 3);
        }

        // finish checker
        for (let x = 0; x < w; x += 14) {
          for (let row = 0; row < 2; row++) {
            c.fillStyle = ((Math.floor(x / 14) + row) % 2 === 0) ? rgba('#ffffff', 0.55) : rgba('#000000', 0.25);
            c.fillRect(x, finish + row * 14, 14, 14);
          }
        }
        c.strokeStyle = rgba('#ffffff', 0.55); c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, finish); c.lineTo(w, finish); c.stroke();

        // winner lane glow
        if (winner >= 0) {
          const gx = w * (winner + 0.5) / lanes;
          const g = c.createLinearGradient(gx, start, gx, finish);
          g.addColorStop(0, rgba(colorOf(palette, winner), 0));
          g.addColorStop(1, rgba(colorOf(palette, winner), 0.16));
          c.fillStyle = g;
          c.fillRect(w * winner / lanes + 3, start, w / lanes - 6, finish - start);
        }

        for (const r of racers) {
          const x = w * (r.i + 0.5) / lanes + Math.sin(r.wob) * 4;
          const y = start + (finish - start) * clamp(r.p, 0, 1);
          const s = Math.min(w / lanes * 0.42, 62) * (1 + clamp(r.speed * 0.5, 0, 0.16));
          const isWin = r.i === winner;

          // speed streak
          if (r.speed > 0.04) {
            const a = clamp(r.speed * 0.9, 0, 0.35);
            const streak = c.createLinearGradient(x, y - s * 2.4, x, y - s * 0.4);
            streak.addColorStop(0, rgba(r.color, 0));
            streak.addColorStop(1, rgba(r.color, a));
            c.fillStyle = streak;
            c.fillRect(x - s * 0.18, y - s * 2.2, s * 0.36, s * 1.8);
          }

          drawShadow(c, x, y + s * 0.62, s * 0.62, s * 0.16, 0.2);
          c.save();
          c.translate(x, y);
          c.rotate(clamp((r.speed - 0.1) * 0.5, -0.1, 0.14) + r.spin);
          if (isWin && phase === 'finish') {
            const k = clamp((clock - finishAt) / 0.4, 0, 1);
            c.scale(1 + Math.sin(k * Math.PI) * 0.18, 1 + Math.sin(k * Math.PI) * 0.18);
          }
          c.shadowColor = r.color;
          c.shadowBlur = 16 + (isWin ? 26 : 0);
          const g = c.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
          g.addColorStop(0, rgba('#ffffff', 0.35));
          g.addColorStop(0.25, r.color);
          g.addColorStop(1, rgba('#000000', 0.28));
          drawRoundRect(c, -s / 2, -s / 2, s, s, 10, g);
          c.restore();
        }

        // confetti
        for (const p of confetti) {
          c.save();
          c.translate(p.x, p.y);
          c.rotate(p.rot);
          c.fillStyle = rgba(p.color, clamp(p.life, 0, 1));
          c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          c.restore();
        }

        if (banner && banner.until > clock) {
          const remain = banner.until - clock;
          const a = clamp(remain / 0.4, 0, 1);
          const isWinner = banner.text === 'WINNER';
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * (isWinner ? 0.075 : 0.045)) + 'px system-ui, sans-serif';
          c.shadowColor = rgba(isWinner && winner >= 0 ? colorOf(palette, winner) : '#ffffff', 0.7);
          c.shadowBlur = isWinner ? 30 : 14;
          c.fillStyle = rgba('#ffffff', a * (isWinner ? 1 : 0.72));
          c.fillText(banner.text, w / 2, isWinner ? h * 0.72 : h * 0.16);
          c.restore();
        }
      },
    };
  });
// Guess the song - irregular playhead, held listens, then the reveal.
export const viralGuessSong = defineScene('viralGuessSong', 'Guess the Song?',
  'A rotating playhead taps tuning orbs around a glowing question mark.',
  ({ rng, cfg, palette, emit }) => {
    const n = 10;
    const gap = (a, b) => a + rng() * (b - a);
    const pattern = [0, 2, 4, 7, 9, 7, 4, 2, 5, 7];
    let orbs = [];
    let angle = -Math.PI / 2;
    let last = -1;
    let clock = 0;
    let round = 0;
    let holdUntil = 0;
    let nextHold = gap(2.5, 4.5);
    let revealAt = gap(10.5, 12.5);
    let endAt = 0;
    let revealed = false;
    let banner = null;
    let ring = 0;
    let flourish = [];

    function startRound() {
      orbs = Array.from({ length: n }, (_, i) => ({
        phase: (i / n) * Math.PI * 2 - Math.PI / 2,
        pulse: 0, hit: 0, color: colorOf(palette, i),
      }));
      angle = -Math.PI / 2;
      last = -1;
      clock = 0;
      holdUntil = 0;
      nextHold = gap(2.3, 4.4);
      revealAt = gap(9.8, 12);
      endAt = revealAt + gap(2.6, 3.4);
      revealed = false;
      banner = { text: 'LISTEN...', until: 1.5 };
      ring = 0;
      flourish = [];
      round++;
    }

    startRound();

    return {
      update(dt, time, { dir }) {
        clock += dt;

        // global director drives speed changes on top of the scene's own held listens
        const energy = dir?.energy ?? 1;
        const anticipation = dir?.anticipation ?? 0;
        const payoff = dir?.payoff ?? 0;
        let speed = 1.05 * (0.55 + energy * 0.7) * (1 - anticipation * 0.6) * (1 + payoff * 0.5);
        if (clock < holdUntil) speed *= 0.2;
        if (clock >= nextHold && !revealed) {
          holdUntil = clock + gap(0.35, 0.8);
          nextHold = clock + gap(2.6, 5.2);
        }

        const prev = angle;
        angle += speed * (cfg.speed || 1) * dt;

        for (let i = 0; i < n; i++) {
          const a = orbs[i].phase;
          const crossed = (prev <= a && angle > a) || (prev <= a + Math.PI * 2 && angle > a + Math.PI * 2);
          if (crossed && last !== i) {
            last = i;
            orbs[i].pulse = 1;
            orbs[i].hit = 1;
            emit({
              type: 'collision',
              velocity: 0.42,
              value: pattern[i % pattern.length] / 12,
              range: 24,
              pitch: pattern[i % pattern.length] / 12,
              gain: 0.65,
              pan: Math.cos(a) * 0.4,
            });
          }
        }
        if (angle > Math.PI * 1.5) angle -= Math.PI * 2;

        if (!revealed && clock >= revealAt) {
          revealed = true;
          ring = 1;
          banner = { text: 'GOT IT?', until: clock + 2 };
          flourish = [0, 0.11, 0.24, 0.42];
        }
        for (let i = flourish.length - 1; i >= 0; i--) {
          flourish[i] -= dt;
          if (flourish[i] <= 0) {
            flourish.splice(i, 1);
            const semi = [0, 4, 7, 12][i % 4];
            emit({ type: 'collision', velocity: 0.85, value: semi / 24, range: 24, pitch: semi / 24, gain: 0.75, pan: (i - 1.5) * 0.3 });
          }
        }
        ring = damp(ring, 0, 2, dt);
        for (const o of orbs) {
          o.pulse = damp(o.pulse, 0, 5.5, dt);
          o.hit = damp(o.hit, 0, 10, dt);
        }
        if (clock >= endAt) startRound();
      },

      render(c, w, h) {
        const cx = w / 2, cy = h * 0.54, R = Math.min(w, h) * 0.3;
        const tone = colorOf(palette, revealed ? 3 : 1);

        // target orb glows before the playhead reaches it
        let target = null;
        let best = Infinity;
        for (const o of orbs) {
          let d = o.phase - angle;
          while (d < 0) d += Math.PI * 2;
          if (d < best) { best = d; target = o; }
        }

        c.save();
        c.strokeStyle = rgba(tone, 0.12);
        c.lineWidth = 2;
        c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.arc(cx, cy, R * 0.58, 0, Math.PI * 2); c.stroke();
        c.restore();

        for (const o of orbs) {
          const x = cx + Math.cos(o.phase) * R;
          const y = cy + Math.sin(o.phase) * R;
          const focus = o === target ? 0.35 + 0.25 * Math.sin(clock * 8) : 0;
          drawSphere(c, x, y, 8 + o.pulse * 6, o.color, { glow: 14 + o.pulse * 24 + focus * 18, shadow: false });
          if (focus > 0 || o.hit > 0.02) {
            c.save();
            c.strokeStyle = rgba(o.color, Math.max(focus * 0.4, o.hit * 0.45));
            c.lineWidth = 2;
            c.beginPath(); c.arc(x, y, 14 + (1 - o.hit) * 20, 0, Math.PI * 2); c.stroke();
            c.restore();
          }
        }

        if (ring > 0.02) {
          c.save();
          c.strokeStyle = rgba(colorOf(palette, 3), ring * 0.5);
          c.lineWidth = 3;
          c.beginPath(); c.arc(cx, cy, R * (0.3 + (1 - ring) * 1.3), 0, Math.PI * 2); c.stroke();
          c.restore();
        }

        const px = cx + Math.cos(angle) * R;
        const py = cy + Math.sin(angle) * R;
        c.strokeStyle = rgba('#ffffff', 0.75);
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
        drawSphere(c, px, py, 5.5, '#ffffff', { glow: 18, shadow: false });

        c.save();
        c.textAlign = 'center'; c.textBaseline = 'middle';
        const pop = revealed ? 1 + Math.sin(clamp((clock - revealAt) / 0.5, 0, 1) * Math.PI) * 0.25 : 1;
        c.font = '900 ' + Math.round(Math.min(w, h) * 0.075 * pop) + 'px system-ui, sans-serif';
        c.shadowColor = rgba(tone, 0.7);
        c.shadowBlur = revealed ? 28 : 0;
        c.fillStyle = rgba('#ffffff', 0.88);
        c.fillText(revealed ? '♪' : '?', cx, cy + R * 0.02);
        c.restore();

        if (banner && banner.until > clock) {
          const a = clamp((banner.until - clock) / 0.45, 0, 1) * 0.85;
          c.save();
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = '900 ' + Math.round(Math.min(w, h) * 0.045) + 'px system-ui, sans-serif';
          c.fillStyle = rgba('#ffffff', a);
          c.fillText(banner.text, w / 2, h * 0.16);
          c.restore();
        }
      },
    };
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

// Hyperdynamic loops — a seamless figure-eight orbit with stutter beats and whip-pan accents.
export const viralHyperLoop = defineScene('viralHyperLoop', 'Hyperdynamic Loop',
  'A seamless high-speed orbit with micro-freezes, whip pans and hard payoffs.',
  ({ rng, cfg, palette, emit }) => {
    const LOOP = 8;
    const laps = 2;
    const gates = 4;
    const TAU = Math.PI * 2;
    const n = clamp(Math.round((cfg.count || 16) * 0.7), 8, 18);
    const nodes = Array.from({ length: n }, (_, i) => ({
      phase: i / n,
      color: colorOf(palette, i),
      r: (7 + rng() * 5) * (cfg.size || 1),
      wobble: 0.05 + rng() * 0.04,
      wobblePhase: rng() * TAU,
    }));
    const gatePulse = new Array(gates).fill(0);
    const hitKeys = new Set();
    let lastLoop = -1;
    let centerPulse = 0;

    function position(i, phase, w, h, t) {
      const node = nodes[i % n];
      const base = phase * TAU + (t / LOOP) * laps * TAU;
      const a = base + node.wobble * Math.sin(base * 3 + node.wobblePhase);
      const rx = w * 0.30 * (0.9 + 0.08 * Math.cos(a * 2));
      const ry = h * 0.24;
      return { x: w * 0.5 + Math.sin(a) * rx, y: h * 0.5 + Math.sin(a * 2) * ry, a };
    }

    return {
      update(dt, time, { dir = {} } = {}) {
        const cycles = time / LOOP;
        const loopIndex = Math.floor(cycles);
        if (loopIndex !== lastLoop) {
          lastLoop = loopIndex;
          hitKeys.clear();
          gatePulse.fill(0);
          centerPulse = 0;
        }
        centerPulse = damp(centerPulse, 0, 9, dt);
        for (let g = 0; g < gates; g++) gatePulse[g] = damp(gatePulse[g], 0, 10, dt);
        for (let i = 0; i < n; i++) {
          const gateFloat = (cycles * laps + nodes[i].phase) * gates;
          const step = Math.floor(gateFloat);
          const key = `${i}|${step}`;
          if (hitKeys.has(key)) continue;
          hitKeys.add(key);
          const gate = ((step % gates) + gates) % gates;
          gatePulse[gate] = 1;
          centerPulse = Math.max(centerPulse, 0.55 + (dir.payoff || 0) * 0.35);
          emitHit(emit, {
            velocity: clamp(0.35 + (dir.payoff || 0) * 0.4 + (dir.energy || 1) * 0.12, 0, 1),
            value: i / n,
            pitch: (gate + 2) / gates,
            gain: 0.55,
            pan: (gate / (gates - 1)) * 2 - 1,
          });
        }
      },
      render(c, w, h, { time = 0, dir = {} } = {}) {
        const cycles = time / LOOP;
        const energy = dir.energy || 1;
        const payoff = dir.payoff || 0;
        const anticipation = dir.anticipation || 0;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const dash = Math.max(18, w * 0.02);

        c.save();
        c.globalCompositeOperation = 'screen';
        for (let r = 0; r < 3; r++) {
          c.save();
          c.setLineDash([dash, dash * 0.8]);
          c.lineDashOffset = -((cycles % 1) * laps * 3) * dash;
          c.strokeStyle = rgba(colorOf(palette, r + 1), 0.07 + payoff * 0.06 + r * 0.015);
          c.lineWidth = Math.max(2, w * (0.002 + r * 0.001));
          c.beginPath();
          c.ellipse(cx, cy, w * (0.20 + r * 0.055), h * (0.16 + r * 0.045), 0, 0, TAU);
          c.stroke();
          c.restore();
        }
        const streaks = 14;
        for (let i = 0; i < streaks; i++) {
          const a = (i / streaks) * TAU + cycles * laps * TAU;
          const inner = Math.min(w, h) * (0.22 + 0.02 * Math.sin(i * 1.7));
          const len = Math.min(w, h) * (0.035 + energy * 0.025 + payoff * 0.04);
          c.strokeStyle = rgba(colorOf(palette, i), 0.10 + payoff * 0.10);
          c.lineWidth = Math.max(1, w * 0.0015);
          c.beginPath();
          c.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner * 0.85);
          c.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len) * 0.85);
          c.stroke();
        }
        c.restore();

        for (let g = 0; g < gates; g++) {
          const a = (g / gates) * TAU;
          const gx = cx + Math.sin(a) * w * 0.30 * (0.9 + 0.08 * Math.cos(a * 2));
          const gy = cy + Math.sin(a * 2) * h * 0.24;
          const pulse = gatePulse[g];
          c.save();
          c.globalCompositeOperation = 'screen';
          c.shadowColor = colorOf(palette, g + 2);
          c.shadowBlur = 18 + pulse * 40;
          c.strokeStyle = rgba(colorOf(palette, g + 2), 0.25 + pulse * 0.55);
          c.lineWidth = Math.max(2, w * 0.003) + pulse * w * 0.004;
          c.beginPath();
          c.arc(gx, gy, 14 + pulse * 20 + payoff * 6, 0, TAU);
          c.stroke();
          c.restore();
        }

        for (let i = 0; i < n; i++) {
          const node = nodes[i];
          for (let j = 8; j >= 1; j--) {
            const p = position(i, node.phase - j * 0.012, w, h, time);
            const a = (1 - j / 9) * (0.10 + payoff * 0.06);
            c.fillStyle = rgba(node.color, a);
            c.beginPath();
            c.arc(p.x, p.y, node.r * (0.35 + (1 - j / 9) * 0.35), 0, TAU);
            c.fill();
          }
          const p = position(i, node.phase, w, h, time);
          drawSphere(c, p.x, p.y, node.r, node.color, {
            glow: 12 + payoff * 22 + anticipation * 8,
            shadow: false,
          });
        }

        c.save();
        c.globalCompositeOperation = 'screen';
        const core = colorOf(palette, 3);
        const rg = c.createRadialGradient(cx, cy, 0, cx, cy, w * (0.07 + centerPulse * 0.05));
        rg.addColorStop(0, rgba('#ffffff', 0.35 + centerPulse * 0.35));
        rg.addColorStop(0.35, rgba(core, 0.22 + centerPulse * 0.25));
        rg.addColorStop(1, rgba(core, 0));
        c.fillStyle = rg;
        c.beginPath();
        c.arc(cx, cy, w * (0.07 + centerPulse * 0.05), 0, TAU);
        c.fill();
        c.restore();
      },
    };
  });

export const VIRAL_SCENES = [
  viralSoftBody, viralMultiply, viralMetronome, viralMarbleMusic,
  viralRace, viralGuessSong, viralEndlessDrop, viralXylophone,
  viralHyperLoop,
];

export const IDEA_SCENE_MAP = {
  'ball-battle': ['softBallBattle'],
  hyperdynamic: ['viralHyperLoop', 'emojiTerritoryWar', 'hyperVortex', 'turboRibbon', 'machMosaic', 'warpTunnel', 'viralEndlessDrop', 'viralRace'],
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
