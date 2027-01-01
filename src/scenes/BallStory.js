import { createRng } from '../utils/rng.js';
import { createBall, integrateBall, resolveCircleStaticCircle, resolveCircleBounds, resolveCircleLine } from '../engine/physics.js';
import { clearWithTrail, vignette, drawGlowCircle, drawRoundRect, drawCircle } from '../engine/renderer.js';
import { rgba } from '../utils/color.js';

export const ballStory = {
  id: 'ballStory',
  name: 'Ball Story',
  description: 'A glowing ball rolls through story chapters, collecting orbs and dodging barriers — viral material game aesthetic.',
  create() {
    let rng, balls, orbs, barriers, chapters, palette, cfg, W, H, events;
    events = events || [];
    const emit = (e) => events.forEach(fn => fn(e));

    let chapterIndex = 0;
    let score = 0;
    let combo = 0;
    let comboTimer = 0;
    let player;
    let cameraShake = 0;

    const CHAPTERS = [
      { name: 'Prologue', color: '#ffd23f', bg: '#0f172a' },
      { name: 'Rise', color: '#8ef0c0', bg: '#0b1f1a' },
      { name: 'Clash', color: '#ff5ec4', bg: '#1a0a1a' },
      { name: 'Peak', color: '#48e5ff', bg: '#0a1a1f' },
      { name: 'Finale', color: '#ff8061', bg: '#1a0a0a' },
    ];

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      palette = cfg.palette;
      W = cfg.width; H = cfg.height;
      events = events || [];
      chapterIndex = 0;
      score = 0;
      combo = 0;
      comboTimer = 0;
      cameraShake = 0;
      player = createBall({ x: W * 0.2, y: H * 0.5, vx: 0, vy: 0, r: 16, mass: 40, restitution: 0.6, color: palette.colors[0] || '#fff', fixed: false });
      buildChapter(chapterIndex);
    }

    function buildChapter(idx) {
      const ch = CHAPTERS[idx % CHAPTERS.length];
      orbs = [];
      barriers = [];
      const cx = W * 0.5;
      const cy = H * 0.5;
      const orbitR = Math.min(W, H) * 0.34;
      const count = 8 + idx * 3;

      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2 + idx * 0.7;
        const r = orbitR * (0.6 + 0.4 * (i % 3) / 2);
        orbs.push({
          x: cx + Math.cos(t) * r,
          y: cy + Math.sin(t) * r,
          r: 10 + (i % 3) * 4,
          color: ch.color,
          collected: false,
          pulse: 0,
          angle: t,
          radius: r,
          speed: 0.05 + (i % 4) * 0.02,
        });
      }

      const bCount = 4 + idx * 2;
      for (let i = 0; i < bCount; i++) {
        const t = (i / bCount) * Math.PI * 2 + idx * 1.1 + 0.8;
        const r = orbitR * (0.45 + 0.35 * rng());
        barriers.push({
          x: cx + Math.cos(t) * r,
          y: cy + Math.sin(t) * r,
          r: 14 + rng() * 10,
          color: '#111827',
          pulse: 0,
          angle: t,
          radius: r,
          speed: -(0.03 + rng() * 0.03),
        });
      }
    }

    function nextChapter() {
      chapterIndex = (chapterIndex + 1) % CHAPTERS.length;
      buildChapter(chapterIndex);
      cameraShake = 12;
      emit({ type: 'collision', velocity: 1, value: 0.5, pitch: 0.5, color: CHAPTERS[chapterIndex].color });
    }

    function update(dt, time) {
      const g = 200 * (cfg.gravity || 1) * (cfg.speed || 1);
      const sdt = dt * (cfg.speed || 1);
      const ch = CHAPTERS[chapterIndex % CHAPTERS.length];
      const cx = W * 0.5;
      const cy = H * 0.5;

      // Player auto-rolls forward with gentle gravity pull toward center path
      player.vy += g * sdt * 0.15;
      player.vx *= 0.994;
      player.vy *= 0.994;
      player.x += player.vx * sdt;
      player.y += player.vy * sdt;

      // Gentle steering toward chapter center swirl
      const dx = cx - player.x;
      const dy = cy - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0) {
        player.vx += (dx / dist) * 40 * sdt;
        player.vy += (dy / dist) * 40 * sdt;
      }

      // Bounds
      const wallHits = resolveCircleBounds(player, { left: player.r, right: W - player.r, top: player.r, bottom: H - player.r }, 0.5);
      for (const hit of wallHits) {
        if (hit.speed > 40) emit({ type: 'collision', velocity: Math.min(1, hit.speed / 400), value: player.y / H, pitch: player.x / W, color: player.color });
        cameraShake = Math.max(cameraShake, 4);
      }

      // Orbs update & collect
      for (const o of orbs) {
        o.angle += o.speed * sdt;
        o.x = cx + Math.cos(o.angle) * o.radius;
        o.y = cy + Math.sin(o.angle) * o.radius;
        o.pulse = Math.min(1, o.pulse + sdt * 3);
        if (!o.collected) {
          const d = Math.hypot(player.x - o.x, player.y - o.y);
          if (d < player.r + o.r) {
            o.collected = true;
            score += 10 + combo;
            combo += 1;
            comboTimer = 1.5;
            cameraShake = Math.max(cameraShake, 6);
            emit({ type: 'collision', velocity: 0.7, value: o.x / W, pitch: o.y / H, color: o.color });
          }
        }
      }

      // Barriers update & collide
      for (const b of barriers) {
        b.angle += b.speed * sdt;
        b.x = cx + Math.cos(b.angle) * b.radius;
        b.y = cy + Math.sin(b.angle) * b.radius;
        b.pulse = Math.min(1, b.pulse + sdt * 2);
        const hit = resolveCircleStaticCircle(player, b);
        if (hit && hit.speed > 25) {
          player.vx *= 0.4;
          player.vy *= 0.4;
          combo = Math.max(0, combo - 1);
          cameraShake = Math.max(cameraShake, 8);
          emit({ type: 'collision', velocity: Math.min(1, hit.speed / 350), value: b.x / W, pitch: b.y / H, color: '#ff5ec4' });
        }
      }

      // Chapter complete when all orbs collected
      if (orbs.length > 0 && orbs.every(o => o.collected)) {
        nextChapter();
      }

      // Combo decay
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) { combo = 0; comboTimer = 0; }
      }
      cameraShake = Math.max(0, cameraShake - dt * 8);
    }

    function render(ctx, w, h) {
      W = w; H = h;
      const ch = CHAPTERS[chapterIndex % CHAPTERS.length];
      clearWithTrail(ctx, w, h, ch.bg, 0.15);

      // Chapter label
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = ch.color;
      ctx.shadowBlur = 12;
      ctx.fillText(ch.name, w / 2, 42);
      ctx.restore();

      // Score HUD
      ctx.save();
      ctx.fillStyle = ch.color;
      ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 8;
      ctx.fillText(`Score: ${score}`, 20, 42);
      if (combo > 1) {
        ctx.fillStyle = '#ffd23f';
        ctx.fillText(`x${combo} COMBO`, 20, 76);
      }
      ctx.restore();

      // Barriers
      for (const b of barriers) {
        const r = b.r + b.pulse * 6;
        ctx.save();
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 8 + b.pulse * 16;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Orbs
      for (const o of orbs) {
        if (o.collected) continue;
        const r = o.r + Math.sin(o.pulse * 10) * 4;
        ctx.save();
        ctx.shadowColor = o.color;
        ctx.shadowBlur = 14 + Math.sin(o.pulse * 10) * 10;
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
        ctx.fill();
        // inner ring
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(o.x, o.y, r * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Player ball
      const shakeX = (Math.random() - 0.5) * cameraShake;
      const shakeY = (Math.random() - 0.5) * cameraShake;
      drawGlowCircle(ctx, player.x + shakeX, player.y + shakeY, player.r, player.color, 22);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(player.x + shakeX - player.r * 0.3, player.y + shakeY - player.r * 0.3, player.r * 0.4, 0, Math.PI * 2);
      ctx.fill();

      // Progress ring around center
      const progress = orbs.length > 0 ? orbs.filter(o => o.collected).length / orbs.length : 0;
      ctx.save();
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.42, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      vignette(ctx, w, h, 0.35);
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }

    return { init, update, render, onEvent, resize, reset };
  }
};
