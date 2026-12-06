import { createRng } from '../utils/rng.js';

export const waterCascade = {
  id: 'waterCascade',
  name: 'Waterfall & Pool',
  description: 'Clear water tumbles over dark stone shelves into a rippling pool.',
  create() {
    let rng;
    let cfg;
    let W;
    let H;
    let clock;
    let spawnAcc;
    let drops;
    let spray;
    let ripples;
    let events = [];
    let lastSoundAt;

    const emit = (event) => events.forEach(fn => fn(event));
    const sourceX = () => W * (0.48 + Math.sin(clock * 0.42) * 0.035);
    const tiers = () => [
      { y: H * 0.29, x0: W * 0.31, x1: W * 0.68, flow: 1 },
      { y: H * 0.48, x0: W * 0.32, x1: W * 0.69, flow: -1 },
      { y: H * 0.67, x0: W * 0.30, x1: W * 0.67, flow: 1 },
    ];

    function poolSurfaceY(x) {
      return H * 0.835
        + Math.sin(x / W * 11 - clock * 1.8) * H * 0.003
        + Math.sin(x / W * 5 + clock * 0.8) * H * 0.002;
    }

    function addRipple(x, y, strength = 1) {
      ripples.push({ x, y, radius: 5, strength, life: 1.2 });
      if (ripples.length > 36) ripples.shift();
    }

    function addSpray(x, y, impact) {
      const count = 2 + Math.floor(rng() * 4);
      for (let i = 0; i < count; i++) {
        spray.push({
          x,
          y,
          vx: (rng() - 0.5) * 320 * impact,
          vy: -(50 + rng() * 250) * impact,
          r: 1.5 + rng() * 3.5,
          life: 0.45 + rng() * 0.55,
          age: 0,
        });
      }
      if (spray.length > 220) spray.splice(0, spray.length - 220);
    }

    function impact(x, y, speed) {
      const strength = Math.min(1, Math.max(0.25, speed / 700));
      addSpray(x, y, strength);
      if (x > W * 0.08 && x < W * 0.92 && y > H * 0.78) {
        addRipple(x, y, strength);
      }
      if (clock - lastSoundAt > 0.09 && speed > 120) {
        lastSoundAt = clock;
        emit({
          type: 'collision',
          velocity: Math.min(0.72, speed / 900),
          value: x / W,
          pitch: 1 - y / H,
          gain: 0.24,
        });
      }
    }

    function spawnDrop() {
      const x = sourceX() + (rng() - 0.5) * W * 0.045;
      drops.push({
        x,
        y: H * 0.09,
        prevX: x,
        prevY: H * 0.09,
        vx: (rng() - 0.5) * 28,
        vy: 150 + rng() * 60,
        r: (2.4 + rng() * 2.8) * (cfg.size || 1),
        tier: 0,
        mode: 'fall',
      });
    }

    function init(seed, config) {
      cfg = { ...config };
      rng = createRng(seed);
      W = cfg.width;
      H = cfg.height;
      clock = 0;
      spawnAcc = 0;
      drops = [];
      spray = [];
      ripples = [];
      lastSoundAt = -1;
    }

    function update(dt) {
      const speed = Math.max(0.1, Number(cfg.speed) || 1);
      const sdt = Math.min(0.05, dt * speed);
      const gravity = 900 * Math.max(0.1, Number(cfg.gravity) || 1);
      const ledges = tiers();
      clock += sdt;
      spawnAcc += sdt * Math.max(18, Math.min(72, (Number(cfg.count) || 24) * 1.7));

      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        spawnDrop();
      }

      for (let i = drops.length - 1; i >= 0; i--) {
        const drop = drops[i];
        drop.prevX = drop.x;
        drop.prevY = drop.y;

        if (drop.mode === 'run') {
          const ledge = ledges[drop.tier];
          drop.x += drop.vx * sdt;
          drop.y = ledge.y + Math.sin(drop.x * 0.018 + clock * 2.4) * 1.4;
          const atEnd = ledge.flow > 0 ? drop.x >= ledge.x1 : drop.x <= ledge.x0;
          if (atEnd) {
            drop.x = ledge.flow > 0 ? ledge.x1 : ledge.x0;
            drop.y = ledge.y;
            drop.tier++;
            drop.mode = 'fall';
            drop.vx = ledge.flow * (22 + rng() * 35);
            drop.vy = 120 + rng() * 70;
          }
        } else {
          drop.vy += gravity * sdt;
          drop.x += drop.vx * sdt;
          drop.y += drop.vy * sdt;

          while (drop.tier < ledges.length && drop.y >= ledges[drop.tier].y) {
            const ledge = ledges[drop.tier];
            if (drop.x >= ledge.x0 && drop.x <= ledge.x1) {
              const impactSpeed = Math.max(100, drop.vy);
              drop.y = ledge.y;
              drop.mode = 'run';
              drop.vx = ledge.flow * (165 + rng() * 90);
              drop.vy = 0;
              if (rng() < 0.34) impact(drop.x, drop.y, impactSpeed);
              break;
            }
            drop.tier++;
          }

          if (drop.tier >= ledges.length && drop.y >= poolSurfaceY(drop.x)) {
            impact(drop.x, poolSurfaceY(drop.x), drop.vy);
            drops.splice(i, 1);
            continue;
          }
        }

        if (drop.y > H || drop.x < -W * 0.1 || drop.x > W * 1.1) drops.splice(i, 1);
      }

      for (let i = spray.length - 1; i >= 0; i--) {
        const drop = spray[i];
        drop.age += sdt;
        drop.vy += gravity * 0.7 * sdt;
        drop.x += drop.vx * sdt;
        drop.y += drop.vy * sdt;
        if (drop.age >= drop.life || drop.y > H) spray.splice(i, 1);
      }

      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i];
        ripple.life -= sdt;
        ripple.radius += (90 + ripple.strength * 120) * sdt;
        if (ripple.life <= 0) ripples.splice(i, 1);
      }
    }

    function drawBackground(ctx) {
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#09151b');
      bg.addColorStop(0.48, '#13262d');
      bg.addColorStop(1, '#071116');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const light = ctx.createRadialGradient(W * 0.48, H * 0.32, W * 0.03, W * 0.48, H * 0.4, W * 0.75);
      light.addColorStop(0, 'rgba(116, 190, 202, 0.17)');
      light.addColorStop(1, 'rgba(10, 20, 25, 0)');
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.globalAlpha = 0.045;
      ctx.strokeStyle = '#c5e1df';
      ctx.lineWidth = W * 0.12;
      ctx.beginPath();
      ctx.moveTo(W * 0.16, H * 0.06);
      ctx.lineTo(W * 0.42, H * 0.83);
      ctx.stroke();
      ctx.restore();
    }

    function drawShelf(ctx, ledge, index) {
      const depth = Math.max(16, H * 0.016);
      const middle = (ledge.x0 + ledge.x1) / 2;
      const gradient = ctx.createLinearGradient(0, ledge.y - 14, 0, ledge.y + depth);
      gradient.addColorStop(0, '#78827c');
      gradient.addColorStop(0.24, '#4b5a56');
      gradient.addColorStop(1, '#202d2d');

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
      ctx.shadowBlur = W * 0.035;
      ctx.shadowOffsetY = H * 0.01;
      ctx.beginPath();
      ctx.moveTo(ledge.x0 - W * 0.025, ledge.y + 7);
      ctx.bezierCurveTo(ledge.x0 - W * 0.02, ledge.y - 11, ledge.x0 + W * 0.08, ledge.y - 13, middle - W * 0.04, ledge.y - 7);
      ctx.bezierCurveTo(middle + W * 0.06, ledge.y - 15, ledge.x1 + W * 0.035, ledge.y - 7, ledge.x1 + W * 0.02, ledge.y + 8);
      ctx.bezierCurveTo(ledge.x1 - W * 0.04, ledge.y + depth, ledge.x0 + W * 0.1, ledge.y + depth * 1.1, ledge.x0 - W * 0.025, ledge.y + 7);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(207, 220, 207, 0.22)';
      ctx.lineWidth = Math.max(2, W * 0.0016);
      ctx.beginPath();
      ctx.moveTo(ledge.x0 + W * 0.02, ledge.y + 1);
      ctx.bezierCurveTo(ledge.x0 + W * 0.14, ledge.y - 4, middle, ledge.y + 2, ledge.x1 - W * 0.025, ledge.y - 1);
      ctx.stroke();
      const wet = ctx.createRadialGradient(middle, ledge.y, 0, middle, ledge.y, W * 0.2);
      wet.addColorStop(0, `rgba(140, 202, 198, ${0.08 + 0.03 * Math.sin(clock + index)})`);
      wet.addColorStop(1, 'rgba(140, 202, 198, 0)');
      ctx.fillStyle = wet;
      ctx.fillRect(ledge.x0, ledge.y - 10, ledge.x1 - ledge.x0, depth + 12);
      ctx.restore();
    }

    function drawFall(ctx, x, y0, y1, width, phase) {
      const steps = 28;
      const centerAt = (p) => x
      + Math.sin(clock * 1.2 + p * 5 + phase) * width * 0.12
      + Math.sin(clock * 0.7 + p * 11 + phase) * width * 0.035;
      const halfAt = (p) => width * (0.32 + p * 0.2 + Math.sin(p * 7 + phase) * 0.035);
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const y = y0 + (y1 - y0) * p;
      const edge = centerAt(p) - halfAt(p);
      if (i === 0) ctx.moveTo(edge, y);
      else ctx.lineTo(edge, y);
      }
      for (let i = steps; i >= 0; i--) {
      const p = i / steps;
      const y = y0 + (y1 - y0) * p;
      ctx.lineTo(centerAt(p) + halfAt(p), y);
      }
      ctx.closePath();
      const water = ctx.createLinearGradient(x - width, 0, x + width, 0);
      water.addColorStop(0, 'rgba(25, 88, 104, 0.38)');
      water.addColorStop(0.3, 'rgba(84, 157, 166, 0.68)');
      water.addColorStop(0.52, 'rgba(164, 209, 207, 0.82)');
      water.addColorStop(0.73, 'rgba(68, 139, 151, 0.64)');
      water.addColorStop(1, 'rgba(20, 70, 88, 0.32)');
      ctx.fillStyle = water;
      ctx.fill();

      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
      const offset = (i - 1.5) * width * 0.17;
      const shimmer = Math.sin(clock * 1.4 + phase + i * 2) * width * 0.035;
      ctx.globalAlpha = 0.16 + (i % 2) * 0.08;
      ctx.strokeStyle = i === 1 ? 'rgba(225, 249, 243, 0.8)' : 'rgba(200, 237, 232, 0.65)';
      ctx.lineWidth = Math.max(1.5, width * (i === 1 ? 0.025 : 0.012));
      ctx.beginPath();
      for (let j = 0; j <= steps; j++) {
        const p = j / steps;
        const yy = y0 + (y1 - y0) * p;
        const xx = centerAt(p) + offset + Math.sin(clock * 1.9 + p * 9 + i) * width * 0.035 + shimmer;
        if (j === 0) ctx.moveTo(xx, yy);
        else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
      }
      ctx.restore();
    }

    function drawFlow(ctx, ledge, fromX, toX, phase, width) {
      const y = ledge.y + 1;
      const direction = Math.sign(toX - fromX);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(111, 187, 190, 0.42)';
      ctx.lineWidth = Math.max(2, width * 0.18);
      ctx.beginPath();
      ctx.moveTo(fromX, y);
      ctx.bezierCurveTo(
      fromX + direction * W * 0.07, y - 4,
      toX - direction * W * 0.08, y + 3,
      toX, y - 2
      );
      ctx.stroke();

      ctx.strokeStyle = 'rgba(218, 244, 233, 0.34)';
      ctx.lineWidth = Math.max(1.5, width * 0.075);
      for (let i = 0; i < 3; i++) {
      const progress = (clock * 0.18 + i * 0.39 + phase) % 1;
        const x = fromX + (toX - fromX) * progress;
        ctx.beginPath();
      ctx.moveTo(x, y - 2);
      ctx.lineTo(x + direction * width * (0.35 + progress * 0.2), y - 1);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawPool(ctx) {
      const left = W * 0.08;
      const right = W * 0.92;
      const bottom = H * 0.975;
      const top = poolSurfaceY(left);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, top);
      for (let i = 1; i <= 48; i++) {
        const x = left + (right - left) * i / 48;
        ctx.lineTo(x, poolSurfaceY(x));
      }
      ctx.quadraticCurveTo(right, bottom, W * 0.5, bottom);
      ctx.quadraticCurveTo(left, bottom, left, top);
      ctx.closePath();
      const water = ctx.createLinearGradient(0, top, 0, bottom);
      water.addColorStop(0, 'rgba(38, 139, 158, 0.76)');
      water.addColorStop(0.22, 'rgba(13, 94, 117, 0.86)');
      water.addColorStop(1, 'rgba(5, 37, 52, 0.98)');
      ctx.fillStyle = water;
      ctx.fill();

      ctx.save();
      ctx.clip();
      for (let i = 0; i < 8; i++) {
        const y = top + H * (0.025 + i * 0.014);
        const phase = clock * (0.8 + i * 0.07) + i * 1.4;
        ctx.beginPath();
        for (let j = 0; j <= 40; j++) {
          const x = left + (right - left) * j / 40;
          const waveY = y + Math.sin(x / W * 16 + phase) * H * 0.0025;
          if (j === 0) ctx.moveTo(x, waveY);
          else ctx.lineTo(x, waveY);
        }
        ctx.strokeStyle = `rgba(166, 232, 235, ${0.1 - i * 0.008})`;
        ctx.lineWidth = Math.max(1, W * 0.0015);
        ctx.stroke();
      }
      ctx.restore();

      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const x = left + (right - left) * i / 48;
        if (i === 0) ctx.moveTo(x, poolSurfaceY(x));
        else ctx.lineTo(x, poolSurfaceY(x));
      }
      ctx.strokeStyle = 'rgba(198, 246, 245, 0.68)';
      ctx.lineWidth = Math.max(2, W * 0.003);
      ctx.stroke();

      for (const ripple of ripples) {
        const alpha = Math.max(0, ripple.life / 1.2) * 0.55;
        ctx.beginPath();
        ctx.ellipse(ripple.x, ripple.y, ripple.radius, ripple.radius * 0.22, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(208, 250, 249, ${alpha})`;
        ctx.lineWidth = Math.max(1, W * 0.0018);
        ctx.stroke();
      }
      ctx.restore();
    }

    function render(ctx, w, h) {
      W = w;
      H = h;
      const ledges = tiers();
      const waterWidth = W * (0.052 + Math.min(0.018, (Number(cfg.size) || 1) * 0.006));
      drawBackground(ctx);

      const poolRim = ctx.createRadialGradient(W * 0.5, H * 0.86, W * 0.1, W * 0.5, H * 0.89, W * 0.52);
      poolRim.addColorStop(0, 'rgba(71, 108, 108, 0.3)');
      poolRim.addColorStop(1, 'rgba(11, 24, 29, 0)');
      ctx.fillStyle = poolRim;
      ctx.fillRect(0, H * 0.77, W, H * 0.23);

      drawPool(ctx);
      const falls = [
        { x: sourceX(), y0: H * 0.09, y1: ledges[0].y, phase: 0 },
        { x: ledges[0].x1, y0: ledges[0].y, y1: ledges[1].y, phase: 1.4 },
        { x: ledges[1].x0, y0: ledges[1].y, y1: ledges[2].y, phase: 2.8 },
        { x: ledges[2].x1, y0: ledges[2].y, y1: H * 0.835, phase: 4.2 },
      ];
      for (const fall of falls) drawFall(ctx, fall.x, fall.y0, fall.y1, waterWidth, fall.phase);

      for (let i = 0; i < ledges.length; i++) {
        const ledge = ledges[i];
        drawShelf(ctx, ledge, i);
        const fromX = ledge.flow > 0 ? (i === 0 ? sourceX() : ledge.x0) : ledge.x1;
        const toX = ledge.flow > 0 ? ledge.x1 : ledge.x0;
        drawFlow(ctx, ledge, fromX, toX, i * 1.7, waterWidth);
      }

      for (const drop of drops) {
        const vx = drop.x - drop.prevX;
        const vy = drop.y - drop.prevY;
        const length = Math.max(4, Math.min(W * 0.025, Math.hypot(vx, vy) * 0.7));
        const angle = Math.atan2(vy, vx) + Math.PI / 2;
        ctx.save();
        ctx.translate(drop.x, drop.y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.ellipse(0, 0, drop.r * 0.7, Math.max(drop.r, length), 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(155, 232, 240, 0.72)';
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(-drop.r * 0.18, -length * 0.24, drop.r * 0.2, Math.max(1, length * 0.18), 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 255, 255, 0.82)';
        ctx.fill();
        ctx.restore();
      }

      for (const drop of spray) {
        const alpha = Math.max(0, 1 - drop.age / drop.life);
        ctx.beginPath();
        ctx.ellipse(drop.x, drop.y, drop.r * 0.72, drop.r * 1.35, Math.atan2(drop.vy, drop.vx), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(202, 249, 250, ${alpha * 0.82})`;
        ctx.fill();
      }

      const sourceGlow = ctx.createRadialGradient(sourceX(), H * 0.1, 0, sourceX(), H * 0.1, W * 0.18);
      sourceGlow.addColorStop(0, 'rgba(145, 221, 228, 0.12)');
      sourceGlow.addColorStop(1, 'rgba(145, 221, 228, 0)');
      ctx.fillStyle = sourceGlow;
      ctx.fillRect(0, 0, W, H * 0.32);
    }

    function onEvent(fn) {
      events.push(fn);
      return () => { events = events.filter(listener => listener !== fn); };
    }

    function resize(w, h) {
      W = w;
      H = h;
    }

    function reset(seed, config) {
      init(seed, config);
    }

    return { init, update, render, onEvent, resize, reset, hideFrequencyOverlay: true };
  },
};
