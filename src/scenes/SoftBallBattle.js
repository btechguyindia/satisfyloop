// Soft Ball Battle — a distinct, bouncy team-fight animation.
// Squishy smiling ball characters compete in 1v1, Duo, or Tag Team modes with
// emoji bursts, live points, and a celebratory winner-ball animation.
import { createRng } from '../utils/rng.js';
import { vignette, drawRoundRect } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

const TAU = Math.PI * 2;
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const UI_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function damp(current, target, lambda, dt) { return lerp(current, target, 1 - Math.exp(-lambda * dt)); }

const HIT_EMOJIS = ['💥', '⚡', '🥊', '😆', '💫', '🫧', '✨'];
const POINT_EMOJIS = ['😄', '🎉', '💯', '⭐', '🥳', '😎', '👏'];
const WIN_EMOJIS = ['🏆', '🏅', '🎉', '⭐', '😄', '💯', '🥳', '✨'];

function teamColors(palette) {
  const c = palette?.colors || ['#ff8a95', '#6bd8f0', '#ffd66b', '#b69cff', '#7de2a8'];
  return [
    { main: c[0] || '#ff8a95', dark: '#d94f68', light: '#ffd2d8', name: 'CORAL', icon: '😄' },
    { main: c[1] || '#6bd8f0', dark: '#2b8fb8', light: '#d0f4ff', name: 'AQUA', icon: '😊' },
  ];
}

function drawSoftBall(ctx, f, tc, t) {
  const r = f.r;
  const bounce = Math.sin(t * 9 + f.phase) * 0.02;
  const sx = f.sx * (1 + bounce);
  const sy = f.sy * (1 - bounce);
  const colors = tc[f.team];

  // Ground shadow
  ctx.save();
  const lift = clamp((f.floorY - (f.y + r * sy)) / (r * 7), 0, 1);
  ctx.fillStyle = `rgba(10,14,28,${0.18 - lift * 0.09})`;
  ctx.beginPath();
  ctx.ellipse(f.x, f.floorY + r * 0.16, r * sx * (0.9 + lift * 0.3), r * 0.22 * (0.9 + lift * 0.25), 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.rot);
  ctx.scale(sx, sy);

  // Soft glowing body
  ctx.shadowColor = colors.main;
  ctx.shadowBlur = r * 0.35;
  const g = ctx.createRadialGradient(-r * 0.32, -r * 0.38, r * 0.12, 0, 0, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.22, colors.light);
  g.addColorStop(0.62, colors.main);
  g.addColorStop(1, colors.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1.5, r * 0.045);
  ctx.stroke();

  // Glossy highlight
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.32, -r * 0.42, r * 0.28, r * 0.16, -0.5, 0, TAU);
  ctx.fill();

  // Team band / headband
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.98, Math.PI * 1.08, Math.PI * 1.92);
  ctx.strokeStyle = colors.dark;
  ctx.lineWidth = r * 0.14;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Eyes look toward the opponent
  const look = clamp(f.lookDir || 0, -1, 1) * r * 0.06;
  const eyeY = -r * 0.10;
  const eyeX = r * 0.28;
  for (const side of [-1, 1]) {
    const ex = side * eyeX + look;
    if (f.mood === 'hit') {
      ctx.strokeStyle = '#25243b';
      ctx.lineWidth = Math.max(2, r * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.08, eyeY - r * 0.06);
      ctx.lineTo(ex + r * 0.08, eyeY + r * 0.06);
      ctx.moveTo(ex + r * 0.08, eyeY - r * 0.06);
      ctx.lineTo(ex - r * 0.08, eyeY + r * 0.06);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, r * 0.16, r * 0.19, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#22233a';
      ctx.beginPath();
      ctx.arc(ex + look * 0.35, eyeY + r * 0.02, r * 0.085, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + look * 0.35 - r * 0.03, eyeY - r * 0.02, r * 0.03, 0, TAU);
      ctx.fill();
    }
  }

  // Blush cheeks
  ctx.fillStyle = 'rgba(255,105,135,0.28)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * r * 0.48, r * 0.14, r * 0.12, r * 0.07, 0, 0, TAU);
    ctx.fill();
  }

  // Mouth: big smile / cheer / hit "O" / determined
  ctx.strokeStyle = '#25243b';
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.lineCap = 'round';
  if (f.mood === 'hit') {
    ctx.fillStyle = '#25243b';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.30, r * 0.10, r * 0.13, 0, 0, TAU);
    ctx.fill();
  } else if (f.mood === 'win' || f.mood === 'cheer') {
    ctx.fillStyle = '#25243b';
    ctx.beginPath();
    ctx.arc(0, r * 0.22, r * 0.24, 0.05, Math.PI - 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff8da8';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.39, r * 0.11, r * 0.06, 0, 0, TAU);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, r * 0.18, r * 0.21, 0.18 * Math.PI, 0.82 * Math.PI);
    ctx.stroke();
  }

  // Mini boxing mittens on active fighters
  if (f.active) {
    const punch = Math.sin(t * 11 + f.phase) * r * 0.05 + (f.dashTimer > 0 ? r * 0.18 : 0);
    for (const side of [-1, 1]) {
      ctx.fillStyle = colors.dark;
      ctx.beginPath();
      ctx.arc(side * (r * 0.94 + punch), r * 0.12, r * 0.18, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(side * (r * 0.94 + punch) - r * 0.05, r * 0.06, r * 0.06, 0, TAU);
      ctx.fill();
    }
  }

  // Tag / mode badge under each ball
  if (f.modeBadge) {
    ctx.font = `700 ${Math.round(r * 0.30)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.modeBadge, 0, r * 1.12);
  }
  ctx.restore();
}

function drawEmoji(ctx, p) {
  ctx.save();
  ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  const scale = 0.75 + 0.35 * Math.sin(clamp(1 - p.life / p.maxLife, 0, 1) * Math.PI);
  ctx.scale(scale, scale);
  ctx.font = `${Math.round(p.size)}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.char, 0, 0);
  ctx.restore();
}

export const softBallBattle = {
  id: 'softBallBattle',
  name: 'Soft Ball Battle',
  description: '1v1, Duo & Tag Team · smiling balls, emoji hits, points & trophy win',
  create() {
    let rng, palette, cfg, state, W = 0, H = 0;
    let events = [];
    const emit = (e) => events.forEach(fn => fn(e));

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(`${seed}|softBallBattle`);
      palette = cfg.palette;
      W = cfg.width || 1080;
      H = cfg.height || 1920;
      state = build();
    }

    function build() {
      const requested = String(cfg.battleMode || 'auto').toLowerCase();
      const modes = ['1v1', 'duo', 'tag'];
      const mode = modes.includes(requested) ? requested : rng.pick(modes);
      const tc = teamColors(palette);
      const floorY = H * 0.79;
      const left = W * 0.08;
      const right = W * 0.92;
      const target = 5;

      const s = {
        mode, modeLabel: mode === '1v1' ? '1 ON 1' : mode === 'duo' ? 'DUO BATTLE' : 'TAG TEAM',
        tc, floorY, left, right, target,
        scores: [0, 0],
        fighters: [],
        particles: [],
        popups: [],
        timer: 0,
        tagTimer: 0,
        pointCooldown: 0,
        winner: -1,
        winTimer: 0,
        banner: '',
        bannerTimer: 0,
        hitFlash: 0,
        round: 1,
      };
      spawnFighters(s);
      return s;
    }

    function spawnFighters(s) {
      const count = s.mode === '1v1' ? 1 : 2;
      const baseR = s.mode === '1v1' ? W * 0.118 : W * 0.088;
      s.fighters = [];
      for (let team = 0; team < 2; team++) {
        for (let slot = 0; slot < count; slot++) {
          const inRing = s.mode !== 'tag' || slot === 0;
          const x = inRing
            ? (team === 0 ? W * (0.28 + slot * 0.06) : W * (0.72 - slot * 0.06))
            : (team === 0 ? W * 0.03 : W * 0.97);
          const y = s.floorY - baseR * (inRing ? 1.05 : 0.65);
          s.fighters.push({
            team, slot, x, y, vx: 0, vy: 0,
            r: inRing ? baseR : baseR * 0.72,
            sx: 1, sy: 1, rot: 0,
            phase: rng.float(0, TAU),
            active: inRing,
            inRing,
            dashTimer: 0, dashCd: rng.float(0.4, 1.2),
            stun: 0, mood: 'smile', moodTimer: 0,
            floorY: s.floorY,
            lookDir: team === 0 ? 1 : -1,
            modeBadge: s.mode === 'tag' && !inRing ? '🔄' : '',
          });
        }
      }
    }

    function addBurst(s, x, y, list, count, sizeBase) {
      for (let i = 0; i < count; i++) {
        const a = rng.float(0, TAU);
        const sp = rng.float(W * 0.10, W * 0.35);
        s.particles.push({
          char: rng.pick(list),
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - H * 0.06,
          size: rng.float(sizeBase * 0.75, sizeBase * 1.35),
          rot: rng.float(-0.6, 0.6),
          vrot: rng.float(-2.5, 2.5),
          life: rng.float(0.65, 1.35),
          maxLife: 1.35,
        });
      }
      if (s.particles.length > 70) s.particles.splice(0, s.particles.length - 70);
    }

    function addPopup(s, x, y, text, color, size) {
      s.popups.push({ x, y, text, color, size, life: 0.95, maxLife: 0.95 });
    }

    function awardPoint(s, team, x, y) {
      if (s.pointCooldown > 0 || s.winner >= 0) return;
      s.pointCooldown = 0.55;
      s.scores[team] += 1;
      s.banner = `POINT! ${s.tc[team].icon}`;
      s.bannerTimer = 0.75;
      s.hitFlash = 0.35;
      addBurst(s, x, y, POINT_EMOJIS, 7, W * 0.062);
      addPopup(s, x, y - H * 0.03, '+1', s.tc[team].main, W * 0.11);
      emit({ velocity: 0.9, value: 0.65 + team * 0.2, gain: 1.1 });
      if (s.scores[team] >= s.target) {
        s.winner = team;
        s.winTimer = 4.6;
        s.banner = `${s.tc[team].name} WINS! ${s.tc[team].icon}`;
        s.bannerTimer = 4.6;
        for (const f of s.fighters) {
          if (f.team === team) { f.mood = 'win'; f.moodTimer = 4.6; }
          else { f.mood = 'hit'; f.moodTimer = 1.2; }
        }
        addBurst(s, W * 0.5, H * 0.42, WIN_EMOJIS, 26, W * 0.085);
        emit({ velocity: 1, value: 0.95, gain: 1.3 });
      }
    }

    function tagSwap(s, team) {
      const mates = s.fighters.filter(f => f.team === team);
      const active = mates.find(f => f.inRing);
      const bench = mates.find(f => !f.inRing);
      if (!active || !bench) return;
      active.inRing = false;
      active.active = false;
      active.modeBadge = '🔄';
      active.vx = team === 0 ? -W * 0.35 : W * 0.35;
      bench.inRing = true;
      bench.active = true;
      bench.modeBadge = '';
      bench.x = team === 0 ? W * 0.12 : W * 0.88;
      bench.y = s.floorY - bench.r * 1.2;
      bench.vy = -H * 0.18;
      bench.mood = 'cheer';
      bench.moodTimer = 0.8;
      s.banner = `TAG! ${s.tc[team].icon}`;
      s.bannerTimer = 0.7;
      addBurst(s, bench.x, bench.y, ['🔄', '⚡', '😄', '✨'], 5, W * 0.055);
      emit({ velocity: 0.6, value: 0.35 + team * 0.2 });
    }

    function update(dt, time, ctxObj) {
      if (!s || !W || !H) return;
      s.timer += dt;
      s.pointCooldown = Math.max(0, s.pointCooldown - dt);
      s.bannerTimer = Math.max(0, s.bannerTimer - dt);
      s.hitFlash = Math.max(0, s.hitFlash - dt * 2.2);

      // Periodic confetti during win celebration
      if (s.winner >= 0) {
        s.winTimer -= dt;
        if (rng.chance(dt * 10)) {
          const wc = s.tc[s.winner];
          s.particles.push({
            char: rng.pick(WIN_EMOJIS),
            x: rng.float(W * 0.1, W * 0.9),
            y: -H * 0.04,
            vx: rng.float(-W * 0.05, W * 0.05),
            vy: rng.float(H * 0.12, H * 0.26),
            size: rng.float(W * 0.055, W * 0.095),
            rot: rng.float(-0.5, 0.5),
            vrot: rng.float(-2, 2),
            life: 2.2, maxLife: 2.2,
          });
        }
        if (s.winTimer <= 0) {
          // New round; rotate mode on auto so every round stays different.
          s.winner = -1;
          s.scores = [0, 0];
          s.round += 1;
          if (!['1v1', 'duo', 'tag'].includes(String(cfg.battleMode || '').toLowerCase())) {
            const modes = ['1v1', 'duo', 'tag'].filter(m => m !== s.mode);
            s.mode = rng.pick(modes);
            s.modeLabel = s.mode === '1v1' ? '1 ON 1' : s.mode === 'duo' ? 'DUO BATTLE' : 'TAG TEAM';
          }
          spawnFighters(s);
        }
      }

      // Tag team swaps active fighter periodically
      if (s.mode === 'tag' && s.winner < 0) {
        s.tagTimer += dt;
        if (s.tagTimer > 3.2) {
          s.tagTimer = 0;
          tagSwap(s, rng.chance(0.5) ? 0 : 1);
        }
      }

      // Fighter physics + AI
      for (const f of s.fighters) {
        f.moodTimer = Math.max(0, f.moodTimer - dt);
        if (f.moodTimer <= 0) f.mood = f.active ? 'smile' : 'cheer';
        f.dashCd = Math.max(0, f.dashCd - dt);
        f.dashTimer = Math.max(0, f.dashTimer - dt);
        f.stun = Math.max(0, f.stun - dt);

        if (s.winner >= 0) {
          // Winner celebration jump in center
          if (f.team === s.winner && f.inRing) {
            const targetX = W * 0.5;
            const targetY = s.floorY - f.r * 1.25 - Math.abs(Math.sin(s.timer * 5.5)) * H * 0.08;
            f.x = damp(f.x, targetX, 5, dt);
            f.y = damp(f.y, targetY, 7, dt);
            f.sx = damp(f.sx, 1 + Math.sin(s.timer * 11) * 0.10, 12, dt);
            f.sy = damp(f.sy, 1 - Math.sin(s.timer * 11) * 0.10, 12, dt);
            f.rot = damp(f.rot, Math.sin(s.timer * 3) * 0.12, 6, dt);
          } else if (!f.inRing) {
            f.y = damp(f.y, s.floorY - f.r * 0.65, 8, dt);
          }
          continue;
        }

        if (!f.inRing) {
          f.x = damp(f.x, f.team === 0 ? W * 0.035 : W * 0.965, 5, dt);
          f.y = damp(f.y, s.floorY - f.r * 0.65 - Math.abs(Math.sin(s.timer * 6 + f.phase)) * H * 0.01, 6, dt);
          f.sx = damp(f.sx, 1, 8, dt);
          f.sy = damp(f.sy, 1, 8, dt);
          continue;
        }

        const foes = s.fighters.filter(o => o.team !== f.team && o.inRing);
        const foe = foes.sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0];
        if (foe) {
          const dir = Math.sign(foe.x - f.x) || (f.team === 0 ? 1 : -1);
          f.lookDir = dir;
          if (f.stun <= 0) {
            const dist = Math.abs(foe.x - f.x);
            const desired = dist > f.r * 2.1 ? dir * W * 0.30 : (dist < f.r * 1.55 ? -dir * W * 0.12 : 0);
            f.vx = damp(f.vx, desired + rng.float(-1, 1) * W * 0.02, 4.5, dt);
            if (dist < f.r * 3.0 && f.dashCd <= 0 && foe.y > s.floorY - foe.r * 2.2) {
              f.vx = dir * W * 0.95;
              f.vy = -H * 0.12;
              f.dashTimer = 0.24;
              f.dashCd = rng.float(0.85, 1.45);
              f.sx = 1.28; f.sy = 0.78;
              emit({ velocity: 0.35, value: 0.25 + f.team * 0.25, gain: 0.55 });
            }
          }
        }

        // Gravity, floor bounces, walls
        f.vy += H * 1.12 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;

        const minX = s.left + f.r * 0.4;
        const maxX = s.right - f.r * 0.4;
        if (f.x < minX) { f.x = minX; f.vx = Math.abs(f.vx) * 0.62; f.sx = 0.82; f.sy = 1.18; }
        if (f.x > maxX) { f.x = maxX; f.vx = -Math.abs(f.vx) * 0.62; f.sx = 0.82; f.sy = 1.18; }

        const floorLimit = s.floorY - f.r;
        if (f.y > floorLimit) {
          const impact = f.vy;
          f.y = floorLimit;
          f.vy = -Math.abs(f.vy) * 0.68;
          if (Math.abs(impact) > H * 0.14) {
            f.sx = 1.18; f.sy = 0.82;
            emit({ velocity: clamp(Math.abs(impact) / (H * 0.65), 0.05, 0.7), value: 0.2 + f.team * 0.2, gain: 0.5 });
          }
        }
        // Squish spring recovery
        f.sx = damp(f.sx, f.dashTimer > 0 ? 1.18 : 1, 9, dt);
        f.sy = damp(f.sy, f.dashTimer > 0 ? 0.86 : 1, 9, dt);
        f.rot = damp(f.rot, clamp(f.vx / (W * 2.2), -0.22, 0.22), 7, dt);
      }

      // Collisions between active opposing fighters
      for (let i = 0; i < s.fighters.length; i++) {
        for (let j = i + 1; j < s.fighters.length; j++) {
          const a = s.fighters[i], b = s.fighters[j];
          if (!a.inRing || !b.inRing || a.team === b.team) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const minDist = (a.r + b.r) * 0.92;
          if (dist >= minDist) continue;
          const nx = dx / dist, ny = dy / dist;
          const push = (minDist - dist) * 0.55;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          const power = Math.abs(rel);
          const attacker = a.dashTimer > 0 ? a : b.dashTimer > 0 ? b : (rel > 0 ? a : b);
          const victim = attacker === a ? b : a;
          const impulse = Math.max(W * 0.28, power * 0.75);
          a.vx -= nx * impulse * (a === attacker ? 0.25 : 0.9);
          b.vx += nx * impulse * (b === attacker ? 0.25 : 0.9);
          victim.vy = -H * 0.14;
          victim.stun = 0.32;
          victim.mood = 'hit';
          victim.moodTimer = 0.45;
          victim.sx = 0.80; victim.sy = 1.20;
          attacker.sx = 1.25; attacker.sy = 0.82;
          if (power > W * 0.25) {
            const cx = (a.x + b.x) * 0.5, cy = (a.y + b.y) * 0.5;
            addBurst(s, cx, cy, HIT_EMOJIS, 5, W * 0.058);
            addPopup(s, cx, cy - H * 0.02, rng.pick(['POW!', 'BOOP!', 'BONK!', '😆']), s.tc[attacker.team].dark, W * 0.075);
            s.hitFlash = Math.max(s.hitFlash, 0.18);
            emit({ velocity: clamp(power / (W * 1.3), 0.2, 1), value: 0.4 + attacker.team * 0.25, gain: 0.9 });
            if (attacker.dashTimer > 0 || power > W * 0.55) awardPoint(s, attacker.team, cx, cy);
          }
        }
      }

      // Particles & popups
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life -= dt;
        if (p.life <= 0) { s.particles.splice(i, 1); continue; }
        p.vy += H * 0.18 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
      }
      for (let i = s.popups.length - 1; i >= 0; i--) {
        const p = s.popups[i];
        p.life -= dt;
        p.y -= H * 0.045 * dt;
        if (p.life <= 0) s.popups.splice(i, 1);
      }
    }

    function render(ctx, w, h) {
      W = w; H = h;
      if (!s) return;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(palette.bg, 1));
      g.addColorStop(0.55, '#1a1b33');
      g.addColorStop(1, '#101225');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // Soft arena glow behind the ring
      const rg = ctx.createRadialGradient(w * 0.5, h * 0.54, w * 0.05, w * 0.5, h * 0.54, h * 0.48);
      rg.addColorStop(0, rgba(s.tc[0].main, 0.18));
      rg.addColorStop(0.5, rgba(s.tc[1].main, 0.12));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);

      // HUD scoreboard
      const pad = w * 0.045;
      const cardY = h * 0.055;
      const cardH = h * 0.105;
      const cardW = w * 0.44;
      drawRoundRect(ctx, pad, cardY, cardW, cardH, cardH * 0.28, rgba(s.tc[0].main, 0.22));
      drawRoundRect(ctx, w - pad - cardW, cardY, cardW, cardH, cardH * 0.28, rgba(s.tc[1].main, 0.22));
      ctx.strokeStyle = rgba(s.tc[0].main, 0.7);
      ctx.lineWidth = Math.max(2, w * 0.005);
      ctx.beginPath(); ctx.roundRect?.(pad, cardY, cardW, cardH, cardH * 0.28); ctx.stroke();
      ctx.strokeStyle = rgba(s.tc[1].main, 0.7);
      ctx.beginPath(); ctx.roundRect?.(w - pad - cardW, cardY, cardW, cardH, cardH * 0.28); ctx.stroke();

      for (let team = 0; team < 2; team++) {
        const cx = team === 0 ? pad + cardW * 0.5 : w - pad - cardW * 0.5;
        ctx.font = `${Math.round(cardH * 0.42)}px ${EMOJI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.tc[team].icon, cx - cardW * 0.25, cardY + cardH * 0.52);
        ctx.font = `900 ${Math.round(cardH * 0.58)}px ${UI_FONT}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(s.scores[team]), cx + cardW * 0.14, cardY + cardH * 0.50);
      }
      ctx.font = `800 ${Math.round(w * 0.042)}px ${UI_FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.textAlign = 'center';
      ctx.fillText(`${s.modeLabel}  ·  FIRST TO ${s.target}  ·  ROUND ${s.round}`, w * 0.5, cardY + cardH + h * 0.028);

      // Arena floor & team corners
      const floorY = s.floorY;
      drawRoundRect(ctx, s.left * 0.72, floorY - h * 0.008, (s.right - s.left) * 1.28, h * 0.085, h * 0.03, 'rgba(255,255,255,0.10)');
      ctx.strokeStyle = 'rgba(255,255,255,0.30)';
      ctx.lineWidth = Math.max(2, w * 0.004);
      ctx.beginPath();
      ctx.moveTo(s.left * 0.85, floorY);
      ctx.lineTo(s.right * 1.15, floorY);
      ctx.stroke();
      // Center line
      ctx.save();
      ctx.setLineDash([w * 0.022, w * 0.022]);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(w * 0.5, h * 0.25);
      ctx.lineTo(w * 0.5, floorY);
      ctx.stroke();
      ctx.restore();
      // Corner pillows
      drawRoundRect(ctx, s.left * 0.42, floorY - h * 0.045, w * 0.07, h * 0.055, w * 0.03, rgba(s.tc[0].main, 0.6));
      drawRoundRect(ctx, s.right * 1.14 - w * 0.07, floorY - h * 0.045, w * 0.07, h * 0.055, w * 0.03, rgba(s.tc[1].main, 0.6));

      // Bench / tag apron markers
      if (s.mode === 'tag') {
        for (const side of [0, 1]) {
          const x = side === 0 ? w * 0.035 : w * 0.965;
          ctx.font = `${Math.round(w * 0.075)}px ${EMOJI_FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText('🔄', x, floorY - h * 0.10);
        }
      }

      // Fighters (back row first)
      const ordered = [...s.fighters].sort((a, b) => (a.inRing ? 0 : 1) - (b.inRing ? 0 : 1));
      for (const f of ordered) drawSoftBall(ctx, f, s.tc, s.timer);

      // Winner crown & spotlight
      if (s.winner >= 0) {
        const champ = s.fighters.find(f => f.team === s.winner && f.inRing);
        if (champ) {
          ctx.font = `${Math.round(champ.r * 0.75)}px ${EMOJI_FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🏆', champ.x + Math.sin(s.timer * 4) * champ.r * 0.08, champ.y - champ.r * 1.45);
        }
        const bandY = h * 0.30;
        drawRoundRect(ctx, w * 0.10, bandY, w * 0.80, h * 0.085, h * 0.035, rgba(s.tc[s.winner].dark, 0.88));
        ctx.font = `900 ${Math.round(w * 0.085)}px ${UI_FONT}`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`WINNER! ${s.tc[s.winner].icon}`, w * 0.5, bandY + h * 0.043);
      } else if (s.bannerTimer > 0) {
        const alpha = clamp(s.bannerTimer / 0.35, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${Math.round(w * 0.075)}px ${UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(3, w * 0.010);
        ctx.strokeStyle = 'rgba(12,14,30,0.75)';
        ctx.strokeText(s.banner, w * 0.5, h * 0.245);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(s.banner, w * 0.5, h * 0.245);
        ctx.restore();
      }

      // Emoji bursts & popups
      for (const p of s.particles) drawEmoji(ctx, p);
      for (const p of s.popups) {
        ctx.save();
        ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.font = `900 ${Math.round(p.size)}px ${UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, p.size * 0.12);
        ctx.strokeStyle = 'rgba(10,12,24,0.65)';
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      }

      if (s.hitFlash > 0.01) {
        ctx.fillStyle = `rgba(255,255,255,${s.hitFlash * 0.18})`;
        ctx.fillRect(0, 0, w, h);
      }
      vignette(ctx, w, h, 0.3);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  },
};
