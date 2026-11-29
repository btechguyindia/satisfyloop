import { createRng } from '../utils/rng.js';
import { clearWithTrail, vignette, drawGlowCircle, drawRoundRect } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

// Hook text is drawn by recording/overlay.js during recording, so scenes stay clean.
function defineScene(id, name, description, build) {
  return {
    id, name, description,
    create() {
      let rng, palette, cfg, state, W = 0, H = 0;
      let events = [];
      const emit = (e) => events.forEach(fn => fn(e));
      function init(seed, config) {
        cfg = { ...config };
        rng = createRng(`${seed}|${id}`);
        palette = cfg.palette;
        W = cfg.width; H = cfg.height;
        state = build({ rng, cfg, palette, W, H, emit });
      }
      function update(dt, time) {
        if (!state) return;
        state.update?.(dt * (cfg.speed || 1), time, { W, H, emit, rng, cfg, palette });
      }
      function render(ctx, w, h) {
        W = w; H = h;
        if (!state) return;
        state.render?.(ctx, w, h, { W, H, emit, rng, cfg, palette });
      }
      function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
      function resize(w, h) { W = w; H = h; }
      function reset(seed, config) { init(seed, config); }
      return { init, update, render, onEvent, resize, reset };
    },
  };
}

const colorOf = (palette, i) => palette.colors[i % palette.colors.length];

// 0% vs 100% — rigid sphere vs squishy soft body in two lanes.
export const viralSoftBody = defineScene('viralSoftBody', '0% vs 100% Soft Drop',
  'Rigid vs soft-body spheres drop into glowing tubes — every landing plays a note.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    let timer = 0;
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        timer -= dt;
        if (timer <= 0 && balls.length < 6) {
          for (let lane = 0; lane < 2; lane++) {
            balls.push({
              lane, x: W * (lane ? 0.75 : 0.25) + (rng() - 0.5) * W * 0.09,
              y: -40 - rng() * 60, vy: 40 + rng() * 60,
              r: 24 * (cfg.size || 1), squash: 0,
              color: colorOf(palette, lane * 2 + 1),
            });
          }
          timer = 1.1;
        }
        const floor = H * 0.79;
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += 680 * (cfg.gravity || 1) * dt;
          b.y += b.vy * dt;
          if (b.y + b.r >= floor) {
            if (b.vy > 60) emit({ type: 'collision', velocity: Math.min(1, b.vy / 700), value: b.lane, pitch: b.lane ? 0.25 : 0.75, gain: 0.85 });
            b.y = floor - b.r;
            if (b.lane === 0) {
              b.vy = -b.vy * 0.74;
              if (Math.abs(b.vy) < 45) b.vy = 0;
            } else {
              b.squash = Math.min(1, b.squash + 0.85);
              b.vy *= 0.2;
            }
          }
          if (b.lane === 1 && b.squash > 0.02 && Math.abs(b.vy) < 30) b.vy = -75 * b.squash;
          b.squash *= Math.pow(0.02, dt);
          if (b.y > H + 90) balls.splice(i, 1);
        }
      },
      render(c, w, h, ctx) {
        clearWithTrail(c, w, h, palette.bg, 0.26);
        const floor = h * 0.79;
        for (let lane = 0; lane < 2; lane++) {
          const cx = w * (lane ? 0.75 : 0.25);
          const half = Math.min(w * 0.19, 190);
          const g = c.createLinearGradient(cx - half, 0, cx + half, 0);
          g.addColorStop(0, rgba(colorOf(palette, lane * 2), 0.07));
          g.addColorStop(0.5, rgba(colorOf(palette, lane * 2 + 1), 0.12));
          g.addColorStop(1, rgba(colorOf(palette, lane * 2), 0.07));
          c.fillStyle = g;
          c.fillRect(cx - half, h * 0.1, half * 2, floor - h * 0.1);
          c.strokeStyle = rgba(colorOf(palette, lane * 2), 0.55);
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(cx - half, h * 0.1); c.lineTo(cx - half, floor);
          c.moveTo(cx + half, h * 0.1); c.lineTo(cx + half, floor);
          c.stroke();
          drawRoundRect(c, cx - half, floor, half * 2, 16, 6, rgba(colorOf(palette, lane * 2), 0.8));
          c.font = `800 ${Math.round(Math.min(w, h) * 0.045)}px system-ui, sans-serif`;
          c.textAlign = 'center';
          c.fillStyle = rgba('#ffffff', 0.7);
          c.fillText(lane ? '100% SOFT' : '0% HARD', cx, h * 0.16);
        }
        c.strokeStyle = rgba('#ffffff', 0.16);
        c.lineWidth = 2;
        c.beginPath(); c.moveTo(w / 2, h * 0.1); c.lineTo(w / 2, floor + 30); c.stroke();
        for (const b of balls) {
          const sx = 1 + b.squash * 0.42, sy = 1 - b.squash * 0.34;
          c.save();
          c.translate(b.x, b.y);
          c.shadowColor = b.color; c.shadowBlur = 26;
          c.fillStyle = b.color;
          c.beginPath(); c.ellipse(0, 0, b.r * sx, b.r * sy, 0, 0, Math.PI * 2); c.fill();
          c.shadowBlur = 0;
          c.fillStyle = rgba('#ffffff', 0.3);
          c.beginPath(); c.ellipse(-b.r * 0.3, -b.r * 0.3, b.r * 0.28, b.r * 0.2, 0, 0, Math.PI * 2); c.fill();
          c.restore();
        }
        vignette(c, w, h, 0.3);
      },
    };
  });

// Multiplying balls — every hit splits into smaller balls until the screen is a mosaic.
export const viralMultiply = defineScene('viralMultiply', 'Every Hit Splits Into 3',
  'Balls multiply on impact, building to a glowing mosaic wave.',
  ({ rng, cfg, palette, emit }) => {
    const balls = [];
    let wave = 0;
    balls.push({ x: 0, y: 0, vx: 0, vy: 0, r: 0, gen: 0, color: palette.colors[0] });
    let resetAt = 0;
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        if (!balls.length || (time > resetAt && balls.length < 3)) {
          balls.length = 0;
          balls.push({ x: W / 2, y: H * 0.12, vx: (rng() - 0.5) * 60, vy: 20, r: 20 * (cfg.size || 1), gen: 0, color: palette.colors[0] });
          resetAt = time + 14;
        }
        const floor = H * 0.86;
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += 620 * (cfg.gravity || 1) * dt;
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.x < b.r) { b.x = b.r; b.vx *= -0.9; }
          if (b.x > W - b.r) { b.x = W - b.r; b.vx *= -0.9; }
          if (b.y + b.r >= floor && b.vy > 40) {
            emit({ type: 'collision', velocity: Math.min(1, b.vy / 620), value: b.x / W, pitch: 1 - b.gen / 5, gain: 0.7 });
            wave = 1;
            b.y = floor - b.r;
            b.vy *= -0.62;
            b.vx = (rng() - 0.5) * 260;
            if (b.gen < 4 && balls.length < 110) {
              for (let k = 0; k < 3; k++) {
                const nb = {
                  x: b.x + (k - 1) * b.r * 0.8, y: b.y - b.r,
                  vx: b.vx + (k - 1) * 130 + (rng() - 0.5) * 60,
                  vy: -b.vy * (0.7 + rng() * 0.5),
                  r: Math.max(4, b.r * 0.66), gen: b.gen + 1,
                  color: colorOf(palette, b.gen + k + 1),
                };
                balls.push(nb);
              }
            }
            b.gen++;
            b.color = colorOf(palette, b.gen);
          }
        }
        wave *= Math.pow(0.08, dt);
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.2);
        const floor = h * 0.86;
        c.fillStyle = rgba(colorOf(palette, 0), 0.16);
        c.fillRect(0, floor, w, h - floor);
        c.strokeStyle = rgba('#ffffff', 0.22); c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, floor); c.lineTo(w, floor); c.stroke();
        for (const b of balls) drawGlowCircle(c, b.x, b.y, Math.max(2, b.r), b.color, 14);
        if (wave > 0.02) {
          const cols = 16, rows = 9;
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            const a = wave * (0.25 + 0.75 * ((i + j) % 3 === 0 ? 1 : 0.2));
            c.fillStyle = rgba(colorOf(palette, i + j), a * 0.25);
            c.fillRect(i * w / cols + 2, j * h / rows + 2, w / cols - 4, h / rows - 4);
          }
        }
        vignette(c, w, h, 0.3);
      },
    };
  });

// Coupled metronomes that fall into sync.
export const viralMetronome = defineScene('viralMetronome', 'Metronomes Sync Themselves',
  'Dozens of pendulums drift into perfect sync, then strike together.',
  ({ rng, cfg, palette, emit }) => {
    const n = Math.max(8, Math.min(28, Math.round((cfg.count || 16) * 0.7)));
    const ps = [];
    for (let i = 0; i < n; i++) ps.push({ phase: rng() * Math.PI * 2, freq: 1.5 + (i / n) * 0.45, prev: -1, pulse: 0 });
    let order = 0, flash = 0, lastChord = -99;
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        let sx = 0, sy = 0;
        for (const p of ps) { sx += Math.cos(p.phase); sy += Math.sin(p.phase); }
        sx /= n; sy /= n;
        order = Math.hypot(sx, sy);
        const mean = Math.atan2(sy, sx);
        for (let i = 0; i < n; i++) {
          const p = ps[i];
          let d = mean - p.phase;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          p.phase += p.freq * dt + d * 0.85 * dt;
          const s = Math.sin(p.phase);
          if (p.prev < 0.94 && s >= 0.94) {
            p.pulse = 1;
            emit({ type: 'collision', velocity: 0.22 + order * 0.3, value: i / n, pitch: i / n, gain: 0.55 });
          }
          p.prev = s;
          p.pulse *= Math.pow(0.02, dt);
          if (W && H) p.x = W * (i + 0.5) / n;
        }
        if (order > 0.97 && time - lastChord > 2.4) {
          flash = 1; lastChord = time;
          emit({ type: 'collision', velocity: 0.9, value: 0.5, pitch: 0.5, gain: 1 });
        }
        flash *= Math.pow(0.01, dt);
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.25);
        const baseY = h * 0.76;
        const L = Math.min(h * 0.42, 260);
        c.strokeStyle = rgba('#ffffff', 0.12); c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, baseY + 18); c.lineTo(w, baseY + 18); c.stroke();
        for (let i = 0; i < ps.length; i++) {
          const p = ps[i];
          const x = w * (i + 0.5) / ps.length;
          const tipX = x + Math.sin(p.phase) * L * 0.42;
          const tipY = baseY - Math.cos(p.phase) * L;
          c.strokeStyle = rgba(colorOf(palette, i), 0.55); c.lineWidth = 3;
          c.beginPath(); c.moveTo(x, baseY); c.lineTo(tipX, tipY); c.stroke();
          drawGlowCircle(c, tipX, tipY, 4 + p.pulse * 5, colorOf(palette, i), 12 + p.pulse * 22);
          drawGlowCircle(c, x, baseY, 3, rgba('#ffffff', 0.7), 6);
        }
        const barW = w * 0.34;
        c.fillStyle = rgba('#ffffff', 0.12);
        drawRoundRect(c, w / 2 - barW / 2, h * 0.1, barW, 8, 4, rgba('#ffffff', 0.12));
        drawRoundRect(c, w / 2 - barW / 2, h * 0.1, barW * Math.max(0.02, order), 8, 4, colorOf(palette, 2));
        if (flash > 0.02) {
          c.fillStyle = rgba(colorOf(palette, 4), flash * 0.16);
          c.fillRect(0, 0, w, h);
        }
        vignette(c, w, h, 0.32);
      },
    };
  });

// Eight marbles, eight tuned bars, one golden finale.
export const viralMarbleMusic = defineScene('viralMarbleMusic', '8 Marbles Playing a Song',
  'Eight marbles tumble onto tuned bars; the last one is golden.',
  ({ rng, cfg, palette, emit }) => {
    const lanes = Math.max(4, Math.min(12, Math.round((cfg.count || 8) * 0.4) + 4));
    const bars = [], marbles = [], notes = [];
    for (let i = 0; i < lanes; i++) {
      bars.push({ pulse: 0, color: i === lanes - 1 ? '#ffd43b' : colorOf(palette, i) });
      marbles.push({ lane: i, y: -rng() * h0(), speed: 150 + rng() * 120, delay: rng() * 2 });
    }
    function h0() { return 300; }
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        const barY = H * 0.78;
        for (let i = 0; i < lanes; i++) {
          const m = marbles[i];
          if (m.delay > 0) { m.delay -= dt; continue; }
          m.y += m.speed * (cfg.gravity || 1) * dt;
          m.x = W * (i + 0.5) / lanes + Math.sin(time * 2 + i) * W * 0.012;
          if (m.y >= barY) {
            bars[i].pulse = 1;
            notes.push({ x: m.x, y: barY - 30, life: 1, color: bars[i].color });
            emit({ type: 'collision', velocity: 0.42 + (i / lanes) * 0.25, value: i / lanes, pitch: 1 - i / lanes, gain: 0.72 });
            m.y = -30 - rng() * H * 0.35;
            m.speed = 150 + rng() * 140;
            m.delay = 0.25 + rng() * 0.9;
          }
        }
        for (const b of bars) b.pulse *= Math.pow(0.03, dt);
        for (let i = notes.length - 1; i >= 0; i--) {
          notes[i].life -= dt * 0.8;
          notes[i].y -= dt * 45;
          if (notes[i].life <= 0) notes.splice(i, 1);
        }
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.18);
        const barY = h * 0.78;
        c.fillStyle = rgba(colorOf(palette, 0), 0.08);
        c.fillRect(0, barY - 12, w, h - barY + 12);
        const bw = w / lanes * 0.78;
        for (let i = 0; i < lanes; i++) {
          const x = w * (i + 0.5) / lanes;
          const bh = h * 0.13 + bars[i].pulse * h * 0.03;
          c.save();
          c.shadowColor = bars[i].color; c.shadowBlur = 8 + bars[i].pulse * 26;
          drawRoundRect(c, x - bw / 2, barY, bw, bh, 5, bars[i].color);
          c.restore();
        }
        for (let i = 0; i < lanes; i++) {
          const m = marbles[i];
          if (m.delay > 0 || m.y == null) continue;
          drawGlowCircle(c, m.x, m.y, 9 * (cfg.size || 1), bars[i].color, 16);
        }
        c.font = `700 ${Math.round(Math.min(w, h) * 0.035)}px system-ui, sans-serif`;
        c.textAlign = 'center';
        for (const n of notes) {
          c.fillStyle = rgba(n.color, Math.max(0, n.life));
          c.fillText('♪', n.x, n.y);
        }
        vignette(c, w, h, 0.3);
      },
    };
  });

// Five colored squares race to the finish line.
export const viralRace = defineScene('viralRace', 'Square Race — Who Wins?',
  'Five squares race through a glowing track — only one reaches the finish.',
  ({ rng, cfg, palette, emit }) => {
    const lanes = 5;
    let racers = [], winner = -1, settle = 0;
    function reset(W, H) {
      winner = -1; settle = 0;
      racers = Array.from({ length: lanes }, (_, i) => ({
        i, y: -rng() * H * 0.25, speed: 170 + rng() * 150,
        x: W * (i + 0.5) / lanes, pulse: 0,
        color: colorOf(palette, i),
      }));
    }
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        if (!racers.length) reset(W, H);
        const finish = H * 0.84;
        for (const r of racers) {
          if (winner >= 0) break;
          r.speed += (rng() - 0.48) * 90 * dt;
          r.speed = Math.max(120, Math.min(430, r.speed));
          r.y += r.speed * dt;
          r.pulse *= Math.pow(0.05, dt);
          if (r.y >= finish) {
            r.y = finish; winner = r.i; r.pulse = 1;
            emit({ type: 'collision', velocity: 0.85, value: 1, pitch: 1 - r.i / lanes, gain: 0.9 });
          }
        }
        if (winner >= 0) {
          settle += dt;
          if (settle > 2.6) reset(W, H);
        }
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.23);
        const finish = h * 0.84;
        for (let i = 0; i < lanes; i++) {
          const x = w * (i + 0.5) / lanes;
          c.fillStyle = rgba(colorOf(palette, i), 0.055);
          c.fillRect(x - w / lanes / 2 + 3, 0, w / lanes - 6, h);
          c.strokeStyle = rgba('#ffffff', 0.08);
          c.strokeRect(x - w / lanes / 2 + 3, 0, w / lanes - 6, h);
        }
        c.strokeStyle = rgba('#ffffff', 0.5); c.lineWidth = 3;
        c.setLineDash([14, 12]);
        c.beginPath(); c.moveTo(0, finish); c.lineTo(w, finish); c.stroke();
        c.setLineDash([]);
        for (const r of racers) {
          const s = Math.min(w / lanes * 0.44, 62) * (1 + r.pulse * 0.2);
          c.save();
          c.translate(r.x, r.y);
          c.shadowColor = r.color; c.shadowBlur = 14 + r.pulse * 30;
          c.fillStyle = r.color;
          c.fillRect(-s / 2, -s / 2, s, s);
          c.restore();
        }
        if (winner >= 0) {
          c.font = `800 ${Math.round(Math.min(w, h) * 0.075)}px system-ui, sans-serif`;
          c.textAlign = 'center';
          c.fillStyle = rgba(colorOf(palette, winner), 0.95);
          c.fillText('WINNER', w / 2, h * 0.93);
        }
        vignette(c, w, h, 0.3);
      },
    };
  });

// Guess-the-song: a playhead taps glowing orbs around a mystery ring.
export const viralGuessSong = defineScene('viralGuessSong', 'Guess the Song?',
  'A rotating playhead taps tuning orbs around a glowing question mark.',
  ({ rng, cfg, palette, emit }) => {
    const n = 10;
    const orbs = Array.from({ length: n }, (_, i) => ({ phase: i * Math.PI * 2 / n, pulse: 0, color: colorOf(palette, i) }));
    let angle = -Math.PI / 2, last = -1, cycle = 0;
    return {
      update(dt, time, ctx) {
        const speed = 1.05 * (cfg.speed || 1);
        angle += speed * dt;
        const idx = Math.floor(((angle + Math.PI / 2) % (Math.PI * 2)) / (Math.PI * 2) * n) % n;
        if (idx !== last) {
          last = idx;
          orbs[idx].pulse = 1;
          cycle++;
          const pattern = [0, 4, 2, 7, 1, 5, 3, 8, 2, 6][idx % 10];
          emit({ type: 'collision', velocity: 0.35 + (idx % 3) * 0.12, value: idx / n, pitch: pattern / 9, gain: 0.75 });
        }
        for (const o of orbs) o.pulse *= Math.pow(0.06, dt);
      },
      render(c, w, h, ctx) {
        clearWithTrail(c, w, h, palette.bg, 0.22);
        const cx = w / 2, cy = h * 0.54;
        const R = Math.min(w, h) * 0.28;
        c.strokeStyle = rgba('#ffffff', 0.12); c.lineWidth = 2;
        c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.arc(cx, cy, R * 0.55, 0, Math.PI * 2); c.stroke();
        for (const o of orbs) {
          const x = cx + Math.cos(o.phase) * R, y = cy + Math.sin(o.phase) * R;
          drawGlowCircle(c, x, y, 8 + o.pulse * 7, o.color, 12 + o.pulse * 26);
        }
        const px = cx + Math.cos(angle) * R, py = cy + Math.sin(angle) * R;
        c.strokeStyle = rgba('#ffffff', 0.6); c.lineWidth = 3;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
        drawGlowCircle(c, px, py, 5, '#ffffff', 20);
        c.font = `800 ${Math.round(R * 0.7)}px system-ui, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = rgba('#ffffff', 0.85);
        c.fillText('?', cx, cy);
        vignette(c, w, h, 0.32);
      },
    };
  });

// Endless drop through scrolling layers with gaps.
export const viralEndlessDrop = defineScene('viralEndlessDrop', 'Endless Drop Loop',
  'Balls fall through scrolling layers and gaps in a seamless satisfying loop.',
  ({ rng, cfg, palette, emit }) => {
    const layers = [], balls = [];
    for (let i = 0; i < 6; i++) layers.push({ y: 0, gap: rng(), gapW: 0.22 + rng() * 0.12, color: colorOf(palette, i) });
    let seedY = 0;
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        if (!layers[0].y) for (let i = 0; i < layers.length; i++) layers[i].y = H * (i + 1) / (layers.length + 1);
        const scroll = 95 * (cfg.speed || 1);
        for (const l of layers) {
          l.y -= scroll * dt;
          if (l.y < -12) {
            l.y += H + 12;
            l.gap = rng(); l.gapW = 0.2 + rng() * 0.14;
            l.color = colorOf(palette, Math.floor(rng() * palette.colors.length));
          }
        }
        if (balls.length < Math.max(6, Math.round((cfg.count || 18) * 0.5))) {
          balls.push({ x: W * (0.2 + rng() * 0.6), y: -20, vy: 30 + rng() * 80, r: 8 * (cfg.size || 1), color: colorOf(palette, Math.floor(rng() * palette.colors.length)) });
        }
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += 480 * (cfg.gravity || 1) * dt;
          b.y += b.vy * dt;
          for (const l of layers) {
            if (Math.abs(b.y - l.y) < b.r + 7) {
              const gapL = (l.gap - l.gapW / 2) * W, gapR = (l.gap + l.gapW / 2) * W;
              if (b.x < gapL || b.x > gapR) {
                b.y = l.y - b.r - 7;
                if (b.vy > 80) emit({ type: 'collision', velocity: Math.min(1, b.vy / 600), value: b.x / W, pitch: 1 - l.y / H, gain: 0.55 });
                b.vy *= -0.55;
                b.x += (b.x < gapL ? -1 : 1) * 18;
              }
            }
          }
          if (b.y > H + 30) balls.splice(i, 1);
        }
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.19);
        for (const l of layers) {
          const gapL = (l.gap - l.gapW / 2) * w, gapR = (l.gap + l.gapW / 2) * w;
          c.save();
          c.shadowColor = l.color; c.shadowBlur = 12;
          c.fillStyle = rgba(l.color, 0.85);
          c.fillRect(0, l.y, gapL, 9);
          c.fillRect(gapR, l.y, w - gapR, 9);
          c.restore();
        }
        for (const b of balls) drawGlowCircle(c, b.x, b.y, b.r, b.color, 14);
        vignette(c, w, h, 0.28);
      },
    };
  });

// Balls drop onto xylophone keys; ripples spread from each hit.
export const viralXylophone = defineScene('viralXylophone', 'Xylophone ASMR Notes',
  'Balls drop onto colorful keys, sending out ripples and tuned notes.',
  ({ rng, cfg, palette, emit }) => {
    const keys = 10;
    const pulses = new Array(keys).fill(0), ripples = [], balls = [];
    let timer = 0;
    return {
      update(dt, time, ctx) {
        const { W, H } = ctx;
        timer -= dt;
        if (timer <= 0 && balls.length < 16) {
          balls.push({ x: W * (0.1 + rng() * 0.8), y: -20, vy: 50 + rng() * 60, r: 9 * (cfg.size || 1), color: colorOf(palette, Math.floor(rng() * keys)) });
          timer = 0.35 + rng() * 0.5;
        }
        const keyY = H * 0.72;
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.vy += 600 * (cfg.gravity || 1) * dt;
          b.y += b.vy * dt;
          if (b.y >= keyY - 10 && b.vy > 30) {
            const k = Math.max(0, Math.min(keys - 1, Math.floor(b.x / W * keys)));
            pulses[k] = 1;
            ripples.push({ x: W * (k + 0.5) / keys, y: keyY - 10, life: 1, color: colorOf(palette, k) });
            emit({ type: 'collision', velocity: Math.min(1, b.vy / 650), value: k / keys, pitch: 1 - k / keys, gain: 0.8 });
            balls.splice(i, 1);
          }
        }
        for (let i = 0; i < keys; i++) pulses[i] *= Math.pow(0.02, dt);
        for (let i = ripples.length - 1; i >= 0; i--) {
          ripples[i].life -= dt * 0.9;
          if (ripples[i].life <= 0) ripples.splice(i, 1);
        }
      },
      render(c, w, h) {
        clearWithTrail(c, w, h, palette.bg, 0.21);
        const keyY = h * 0.72;
        const kw = w / keys * 0.9;
        for (let i = 0; i < keys; i++) {
          const x = w * (i + 0.5) / keys;
          const kh = h * 0.15;
          c.save();
          c.shadowColor = colorOf(palette, i); c.shadowBlur = 6 + pulses[i] * 26;
          drawRoundRect(c, x - kw / 2, keyY, kw, kh, 4, colorOf(palette, i));
          c.restore();
        }
        for (const r of ripples) {
          c.strokeStyle = rgba(r.color, r.life * 0.6); c.lineWidth = 3;
          c.beginPath(); c.arc(r.x, r.y, (1 - r.life) * 90 + 10, 0, Math.PI * 2); c.stroke();
        }
        for (const b of balls) drawGlowCircle(c, b.x, b.y, b.r, b.color, 16);
        vignette(c, w, h, 0.3);
      },
    };
  });

export const VIRAL_SCENES = [
  viralSoftBody, viralMultiply, viralMetronome, viralMarbleMusic,
  viralRace, viralGuessSong, viralEndlessDrop, viralXylophone,
];

// Which viral scenes fit each idea category (first entry is the default).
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
