// Emoji Territory War Battle Royale — Who's the best?!
// Emoji factions race across a vertical grid, capturing territory in a fast,
// silky-smooth, deterministic 8-second loop. All visuals are drawn live from
// code (canvas shapes + system emoji glyphs); all audio is procedural.

import { createRng } from '../utils/rng.js';
import { clearSolid, vignette } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

const LOOP_SEC = 8;
const TAU = Math.PI * 2;
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const FACTIONS = [
  { emoji: '🔥', name: 'INFERNO', color: '#ff6b4a' },
  { emoji: '❄️', name: 'FROST', color: '#5ad2ff' },
  { emoji: '⚡', name: 'VOLT', color: '#ffd43b' },
  { emoji: '💎', name: 'PRISM', color: '#b197fc' },
  { emoji: '🌸', name: 'BLOOM', color: '#ff8fab' },
];

function mod(a, n) {
  return ((a % n) + n) % n;
}

function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function drawEmoji(ctx, emoji, x, y, size, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(size)}px ${EMOJI_FONT}`;
  ctx.fillText(emoji, x, y);
  ctx.restore();
}

function cellCenter(col, row, cellW, cellH, ox, oy) {
  return { x: ox + (col + 0.5) * cellW, y: oy + (row + 0.5) * cellH };
}

export const emojiTerritoryWar = {
  id: 'emojiTerritoryWar',
  name: 'Emoji Territory War',
  description: 'Emoji factions battle for territory in a fast, smooth battle royale — who is the best?!',
  create() {
    let events = [];
    let cfg = {};
    let palette = null;
    let rng = null;
    let state = null;
    let lastTime = 0;
    let lastEmit = -1;

    const emit = (event, t) => {
      if (t - lastEmit < 0.085) return;
      lastEmit = t;
      for (const fn of events) fn(event);
    };

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      const cols = 7;
      const rows = 12;
      const total = cols * rows;
      const initial = new Array(total);
      for (let i = 0; i < total; i++) initial[i] = Math.floor(rng() * FACTIONS.length);

      // Give each faction a guaranteed home corner.
      const corners = [0, cols - 1, rows * cols - cols, total - 1, Math.floor(total / 2)];
      corners.forEach((idx, f) => { initial[idx] = f; });

      const count = Math.max(18, Math.min(48, Math.round((cfg.count || 24) * 1.25)));
      const battleEvents = [];
      for (let i = 0; i < count; i++) {
        const t = ((i + rng.float(0.05, 0.95)) / count) * LOOP_SEC;
        let col = rng.int(0, cols - 1);
        let row = rng.int(0, rows - 1);
        // Bias toward neighboring captures so territory visibly spreads.
        if (i > 4 && rng.chance(0.75)) {
          const base = battleEvents.length ? battleEvents[battleEvents.length - 1].to : corners[i % corners.length];
          const bc = base % cols;
          const br = Math.floor(base / cols);
          const d = rng.pick([[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1]]);
          col = Math.max(0, Math.min(cols - 1, bc + d[0]));
          row = Math.max(0, Math.min(rows - 1, br + d[1]));
        }
        const to = row * cols + col;
        const faction = rng.int(0, FACTIONS.length - 1);
        const fromPool = [];
        for (let k = 0; k < total; k++) if (initial[k] === faction) fromPool.push(k);
        const from = fromPool.length ? rng.pick(fromPool) : corners[faction];
        battleEvents.push({
          t: mod(t, LOOP_SEC),
          from,
          to,
          faction,
          flight: rng.float(0.42, 0.78),
        });
      }
      battleEvents.sort((a, b) => a.t - b.t);
      state = { cols, rows, initial, battleEvents, prevTime: 0 };
      lastEmit = -1;
      lastTime = 0;
    }

    function ownerAt(state, idx, t) {
      let bestDt = Infinity;
      let owner = state.initial[idx];
      for (const ev of state.battleEvents) {
        if (ev.to !== idx) continue;
        const dt = mod(t - ev.t, LOOP_SEC);
        if (dt < bestDt) {
          bestDt = dt;
          owner = ev.faction;
        }
      }
      return { owner, since: bestDt };
    }

    function step(dt, time) {
      if (!state) return;
      const t = mod(Number(time) || 0, LOOP_SEC);
      const prev = state.prevTime;
      for (const ev of state.battleEvents) {
        const crossed = prev <= t ? (ev.t > prev && ev.t <= t) : (ev.t > prev || ev.t <= t);
        if (crossed) {
          emit({
            type: 'collision',
            velocity: 0.38 + (ev.faction % 3) * 0.14,
            value: (ev.to % state.cols) / state.cols,
            pitch: Math.floor(ev.to / state.cols) / state.rows,
          }, t);
        }
      }
      state.prevTime = t;
      lastTime = t;
    }

    function render(ctx, w, h) {
      if (!state) return;
      const t = lastTime;
      const { cols, rows, initial, battleEvents } = state;
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, palette.bg);
      bg.addColorStop(1, '#05060d');
      clearSolid(ctx, w, h, bg);

      const padX = w * 0.045;
      const top = h * 0.175;
      const bottom = h * 0.945;
      const cellW = (w - padX * 2) / cols;
      const cellH = (bottom - top) / rows;
      const radius = Math.min(cellW, cellH) * 0.2;

      const counts = new Array(FACTIONS.length).fill(0);

      // Draw claimed territory cells
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const idx = row * cols + col;
          const { owner, since } = ownerAt(state, idx, t);
          counts[owner]++;
          const f = FACTIONS[owner];
          const x = padX + col * cellW + cellW * 0.04;
          const y = top + row * cellH + cellH * 0.04;
          const cw = cellW * 0.92;
          const ch = cellH * 0.92;
          const fresh = since < 0.65 ? 1 - since / 0.65 : 0;

          ctx.save();
          ctx.fillStyle = rgba(f.color, 0.14 + 0.26 * fresh);
          ctx.strokeStyle = rgba(f.color, 0.55 + 0.45 * fresh);
          ctx.lineWidth = Math.max(1.5, w * 0.002 * (1 + fresh));
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 16 * fresh;
          ctx.beginPath();
          ctx.roundRect(x, y, cw, ch, radius);
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          const center = cellCenter(col, row, cellW, cellH, padX, top);
          drawEmoji(ctx, f.emoji, center.x, center.y, Math.min(cellW, cellH) * (0.48 + 0.08 * fresh), 0.72 + 0.28 * fresh);
        }
      }

      // Draw units gliding between cells with smooth trails
      const speed = Math.max(1, cfg.speed || 1);
      for (const ev of battleEvents) {
        const ago = mod(t - ev.t, LOOP_SEC);
        if (ago > ev.flight) continue;
        const p = smoothstep(1 - ago / ev.flight);
        const from = cellCenter(ev.from % cols, Math.floor(ev.from / cols), cellW, cellH, padX, top);
        const to = cellCenter(ev.to % cols, Math.floor(ev.to / cols), cellW, cellH, padX, top);
        const f = FACTIONS[ev.faction];
        const steps = 6;
        for (let s = steps; s >= 0; s--) {
          const sp = smoothstep(Math.max(0, 1 - ago / ev.flight - s * 0.055));
          // Gentle arc keeps every traversal smooth and readable.
          const arc = Math.sin(sp * Math.PI) * cellH * 0.18 * (ev.faction % 2 ? 1 : -1);
          const x = from.x + (to.x - from.x) * sp + Math.sin(sp * Math.PI) * cellW * 0.12;
          const y = from.y + (to.y - from.y) * sp + arc;
          const alpha = s === 0 ? 1 : 0.18 * (1 - s / (steps + 1));
          if (s === 0) {
            ctx.save();
            ctx.shadowColor = f.color;
            ctx.shadowBlur = 22;
            ctx.fillStyle = rgba(f.color, 0.28);
            ctx.beginPath();
            ctx.arc(x, y, Math.min(cellW, cellH) * 0.36, 0, TAU);
            ctx.fill();
            ctx.restore();
          }
          drawEmoji(ctx, f.emoji, x, y, Math.min(cellW, cellH) * (s === 0 ? 0.68 : 0.5), alpha);
        }
      }

      // Header: battle title + live scoreboard
      const leader = counts.indexOf(Math.max(...counts));
      ctx.save();
      ctx.fillStyle = 'rgba(4,6,14,0.78)';
      ctx.beginPath();
      ctx.roundRect(padX * 0.6, h * 0.03, w - padX * 1.2, h * 0.125, w * 0.03);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(w * 0.056)}px system-ui, sans-serif`;
      ctx.fillText('EMOJI TERRITORY WAR', w * 0.5, h * 0.056);
      ctx.fillStyle = FACTIONS[leader].color;
      ctx.font = `800 ${Math.round(w * 0.034)}px system-ui, sans-serif`;
      ctx.fillText("WHO'S THE BEST?!", w * 0.5, h * 0.097);
      ctx.restore();

      const barY = h * 0.145;
      const slotW = (w - padX * 2) / FACTIONS.length;
      FACTIONS.forEach((f, i) => {
        const x = padX + i * slotW + slotW * 0.5;
        const isLeader = i === leader;
        ctx.save();
        if (isLeader) {
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 14 + 8 * Math.sin(t * TAU / LOOP_SEC * 2);
        }
        ctx.fillStyle = rgba(f.color, isLeader ? 0.24 : 0.1);
        ctx.strokeStyle = rgba(f.color, isLeader ? 0.95 : 0.35);
        ctx.lineWidth = Math.max(1.5, w * 0.002);
        ctx.beginPath();
        ctx.roundRect(padX + i * slotW + slotW * 0.04, barY - slotW * 0.32, slotW * 0.92, slotW * 0.64, slotW * 0.16);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        drawEmoji(ctx, f.emoji, x - slotW * 0.14, barY, slotW * 0.34);
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${Math.round(slotW * 0.24)}px system-ui, sans-serif`;
        ctx.fillText(String(counts[i]), x + slotW * 0.06, barY);
        ctx.restore();
        if (isLeader) drawEmoji(ctx, '👑', x + slotW * 0.32, barY - slotW * 0.22, slotW * 0.25);
      });

      // Bottom banner
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = `700 ${Math.round(w * 0.026)}px system-ui, sans-serif`;
      ctx.fillText(`${FACTIONS[leader].emoji} ${FACTIONS[leader].name} LEADS THE BATTLE ROYALE`, w * 0.5, h * 0.968);
      ctx.restore();

      vignette(ctx, w, h, 0.26);
    }

    return {
      init,
      update: step,
      render,
      onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; },
      resize() {},
      reset(seed, config) { init(seed, config); },
    };
  },
};
