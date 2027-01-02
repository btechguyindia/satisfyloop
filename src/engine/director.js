// Cinematic director shared by every scene.
// It builds a seeded, deliberately irregular beat track: tease -> hold -> payoff -> settle.
// No fixed tempo, no evenly spaced events. Every pass through a scene feels different.
// The optional "hyperdynamic" profile is faster, punchier and loop-synchronised.

export function createDirector(seed = 'director', options = {}) {
  const opts = typeof options === 'string' ? { profile: options } : (options || {});
  const rush = opts.profile === 'hyper-rush';
  const smooth = opts.profile === 'hyper-smooth' || rush;
  const hyper = !smooth && (opts.profile === 'hyperdynamic' || opts.category === 'hyperdynamic');
  const periodic = smooth || hyper;
  const loopSec = periodic ? Math.max(4, Number(opts.loopSec) || 8) : 0;

  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const rand = () => {
    h ^= h << 13; h >>>= 0;
    h ^= h >>> 17; h >>>= 0;
    h ^= h << 5; h >>>= 0;
    return (h >>> 0) / 4294967296;
  };
  const range = (a, b) => a + (b - a) * rand();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a || 1), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);

  const beats = [];
  let t = periodic
    ? (smooth ? 0.35 + range(0, 0.5) : 0.18 + range(0, 0.35))
    : 0.8 + range(0, 1.6);
  const limit = periodic ? loopSec - 0.12 : Infinity;
  for (let i = 0; i < (periodic ? 400 : 200) && t < limit; i++) {
    const roll = rand();
    const kind = smooth
      ? roll < 0.28 ? 'swell'
        : roll < 0.62 ? 'glide'
          : roll < 0.88 ? 'release' : 'tease'
      : hyper
        ? roll < 0.10 ? 'freeze'
          : roll < 0.26 ? 'slowmo'
            : roll < 0.60 ? 'drop'
              : roll < 0.86 ? 'rush'
                : roll < 0.95 ? 'tease' : 'drift'
        : roll < 0.14 ? 'freeze'
          : roll < 0.34 ? 'slowmo'
            : roll < 0.6 ? 'drop'
              : roll < 0.8 ? 'rush'
                : roll < 0.92 ? 'tease' : 'drift';
    const pre = smooth ? range(0.30, 0.75)
      : hyper
        ? kind === 'freeze' ? range(0.10, 0.24) : range(0.08, 0.22)
        : kind === 'drop' ? range(0.45, 1.05)
          : kind === 'freeze' ? range(0.3, 0.7)
            : range(0.18, 0.6);
    const hold = smooth ? range(0.55, 1.25)
      : hyper
        ? kind === 'freeze' ? range(0.10, 0.22)
          : kind === 'slowmo' ? range(0.22, 0.45)
            : kind === 'drop' ? range(0.16, 0.32)
              : kind === 'rush' ? range(0.24, 0.50)
                : range(0.25, 0.55)
        : kind === 'freeze' ? range(0.3, 0.65)
          : kind === 'slowmo' ? range(0.75, 1.55)
            : kind === 'drop' ? range(0.4, 0.95)
              : kind === 'rush' ? range(0.55, 1.3)
                : range(0.8, 1.8);
    if (periodic && t + pre + hold > loopSec - 0.06) break;
    // Irregular gaps, with rare long breaths so nothing becomes predictable.
    const gap = smooth ? range(0.35, 1.15)
      : hyper
        ? range(0.16, 0.65) * (rand() < 0.12 ? 1.8 : 1)
        : range(1.5, 4.8) * (rand() < 0.18 ? 1.9 : 1);
    beats.push({
      at: t, kind, pre, hold, gap,
      power: range(smooth ? 0.75 : hyper ? 0.7 : 0.55, 1),
      dir: rand() < 0.5 ? -1 : 1,
    });
    t += pre + hold + gap;
  }

  function sample(timeSec) {
    const wall = Number.isFinite(timeSec) ? timeSec : 0;
    // Periodic modes wrap cleanly so the last frame matches the first frame.
    const t = periodic && loopSec ? ((wall % loopSec) + loopSec) % loopSec : wall;
    const phase = periodic ? (Math.PI * 2) / loopSec : 0;

    let speedMul;
    let zoom;
    let panX;
    let panY;
    let shake = 0;
    let flash = 0;
    let anticipation = 0;
    let payoff = 0;
    let energy = 1;
    let kind = '';

    if (smooth) {
      // Silky, continuous easings with integer harmonics so the loop never hiccups.
      // hyper-rush keeps that same smooth curve while holding a faster baseline.
      speedMul = (rush ? 1.32 : 1.06)
        + (rush ? 0.08 : 0.055) * Math.sin(t * phase * 2)
        + (rush ? 0.04 : 0.03) * Math.sin(t * phase * 3 + 0.6);
      zoom = (rush ? 1.06 : 1.055)
        + (rush ? 0.018 : 0.014) * Math.sin(t * phase + 0.3)
        + 0.007 * Math.sin(t * phase * 3 + 1.2);
      panX = (rush ? 0.009 : 0.007) * Math.sin(t * phase * 2) + 0.003 * Math.sin(t * phase * 3 + 0.5);
      panY = (rush ? 0.007 : 0.005) * Math.cos(t * phase) + 0.002 * Math.sin(t * phase * 4);
    } else if (hyper) {
      // Integer harmonics over the loop keep the baseline seamless at the wrap point.
      speedMul = 1.18 + 0.10 * Math.sin(t * phase * 2) + 0.06 * Math.sin(t * phase * 5 + 0.7);
      zoom = 1.055 + 0.012 * Math.sin(t * phase * 3 + 0.4) + 0.008 * Math.sin(t * phase * 7);
      panX = 0.010 * Math.sin(t * phase * 2) + 0.005 * Math.sin(t * phase * 5 + 1.1);
      panY = 0.007 * Math.cos(t * phase * 3) + 0.004 * Math.sin(t * phase * 6);
    } else {
      // Layered irrational oscillators keep the baseline alive but smooth.
      const breathe = 1
        + 0.038 * Math.sin(t * 0.73)
        + 0.022 * Math.sin(t * 1.37 + 0.8)
        + 0.012 * Math.sin(t * 2.11 + 2.3);
      speedMul = breathe;
      zoom = 1.01 + 0.012 * Math.sin(t * 0.41 + 0.3);
      panX = 0.005 * Math.sin(t * 0.33);
      panY = 0.0035 * Math.sin(t * 0.27 + 1.1);
    }

    for (const b of beats) {
      const preStart = b.at - b.pre;
      const holdEnd = b.at + b.hold;
      const tailEnd = periodic ? holdEnd : holdEnd + (b.kind === 'drop' ? 1.0 : 0.55);

      if (t >= preStart && t < b.at) {
        const p = smoothstep(preStart, b.at, t);
        kind = b.kind;
        if (smooth) {
          const lift = rush ? 0.25 : 0;
          speedMul = Math.min(speedMul, (1 + lift) - (rush ? 0.05 : 0.08) * easeOut(p) * b.power);
          zoom += 0.010 * easeOut(p) * b.power;
          panX += 0.002 * b.dir * p * b.power;
          anticipation = Math.max(anticipation, 0.35 * easeOut(p) * b.power);
        } else if (hyper) {
          const floor = b.kind === 'drop' ? 0.5
            : b.kind === 'freeze' ? 0.1
              : b.kind === 'rush' ? 0.78 : 0.6;
          speedMul = Math.min(speedMul, 1 - (1 - floor) * easeOut(p) * b.power);
          zoom += 0.025 * easeOut(p) * b.power;
          panX += 0.006 * b.dir * p * b.power;
          panY -= 0.006 * p * b.power;
          anticipation = Math.max(anticipation, easeOut(p) * b.power);
        } else {
          const floor = b.kind === 'drop' ? 0.3 : b.kind === 'freeze' ? 0.16 : 0.55;
          anticipation = Math.max(anticipation, easeOut(p) * b.power);
          speedMul = Math.min(speedMul, 1 - (1 - floor) * easeOut(p) * b.power);
          zoom += 0.05 * easeOut(p) * b.power;
          panY -= 0.003 * p * b.power;
        }
      } else if (t >= b.at && t < holdEnd) {
        const p = (t - b.at) / Math.max(0.001, b.hold);
        kind = b.kind;
        if (smooth) {
          const boost = rush ? 0.3 : 0;
          if (b.kind === 'swell') {
            speedMul = Math.max(speedMul * 0.94, 1.12 + boost);
            zoom += 0.014 * Math.sin(p * Math.PI) * b.power;
            anticipation = Math.max(anticipation, 0.42 * Math.sin(p * Math.PI) * b.power);
          } else if (b.kind === 'glide') {
            speedMul = Math.max(speedMul, 1.13 + boost + 0.05 * Math.sin(p * Math.PI) * b.power);
            zoom += 0.008 * Math.sin(p * Math.PI);
            panX += 0.004 * b.dir * Math.sin(p * Math.PI) * b.power;
            payoff = Math.max(payoff, 0.25 * Math.sin(p * Math.PI) * b.power);
          } else if (b.kind === 'release') {
            speedMul = Math.max(speedMul, 1.20 + boost + 0.07 * (1 - p) * b.power);
            zoom += 0.012 * (1 - p) * b.power;
            flash = Math.max(flash, 0.012 * (1 - p) * b.power);
            payoff = Math.max(payoff, 0.45 * Math.sin(p * Math.PI) * b.power);
          } else { // tease
            speedMul = Math.max(speedMul * 0.92, 1.1 + boost);
            zoom += 0.009 * Math.sin(p * Math.PI) * b.power;
            anticipation = Math.max(anticipation, 0.3 * Math.sin(p * Math.PI) * b.power);
          }
        } else if (hyper) {
          if (b.kind === 'freeze') {
            speedMul = Math.min(speedMul, 0.10 + 0.05 * (1 - p));
            zoom += 0.035 * b.power;
            anticipation = Math.max(anticipation, 0.95 * b.power);
            shake = Math.max(shake, 0.6 * (1 - p) * b.power);
          } else if (b.kind === 'slowmo') {
            speedMul = Math.min(speedMul, 0.38 + 0.12 * Math.sin(p * Math.PI));
            zoom += 0.022 * Math.sin(p * Math.PI) * b.power;
            anticipation = Math.max(anticipation, 0.55 * b.power);
            payoff = Math.max(payoff, 0.25 * p * b.power);
          } else if (b.kind === 'drop') {
            speedMul = Math.max(speedMul, 2.0 + 0.5 * (1 - p) * b.power);
            zoom += 0.055 * (1 - p) * b.power;
            panX += 0.012 * b.dir * (1 - p) * b.power;
            shake = Math.max(shake, 6.2 * (1 - p) * b.power);
            flash = Math.max(flash, 0.11 * (1 - p) * b.power);
            payoff = Math.max(payoff, easeOut(1 - p) * b.power);
          } else if (b.kind === 'rush') {
            speedMul = Math.max(speedMul, 1.55 + 0.35 * Math.sin(p * Math.PI) * b.power);
            zoom += 0.03 * Math.sin(p * Math.PI) * b.power;
            panX += 0.016 * b.dir * Math.sin(p * Math.PI) * b.power;
            payoff = Math.max(payoff, 0.6 * Math.sin(p * Math.PI) * b.power);
          } else if (b.kind === 'tease') {
            speedMul *= 0.85;
            zoom += 0.025 * Math.sin(p * Math.PI) * b.power;
            anticipation = Math.max(anticipation, 0.65 * Math.sin(p * Math.PI) * b.power);
          } else { // drift
            speedMul = 1.05 + 0.2 * Math.sin(p * Math.PI * 2);
            panX += 0.01 * Math.sin(p * Math.PI) * b.power * b.dir;
          }
        } else if (b.kind === 'freeze') {
          speedMul = Math.min(speedMul, 0.07 + 0.06 * (1 - p));
          zoom += 0.055 * b.power;
          anticipation = Math.max(anticipation, 0.85 * b.power);
        } else if (b.kind === 'slowmo') {
          speedMul = Math.min(speedMul, 0.3 + 0.12 * Math.sin(p * Math.PI));
          zoom += 0.035 * Math.sin(p * Math.PI) * b.power;
          anticipation = Math.max(anticipation, 0.5 * b.power);
          payoff = Math.max(payoff, 0.2 * p * b.power);
        } else if (b.kind === 'drop') {
          speedMul = Math.max(speedMul, 1.55 + 0.55 * (1 - p) * b.power);
          zoom += 0.022 * (1 - p);
          shake = Math.max(shake, (1 - p) * 2.6 * b.power);
          flash = Math.max(flash, (1 - p) * 0.075 * b.power);
          payoff = Math.max(payoff, easeOut(1 - p) * b.power);
        } else if (b.kind === 'rush') {
          speedMul = Math.max(speedMul, 1.25 + 0.3 * Math.sin(p * Math.PI) * b.power);
          zoom += 0.014 * Math.sin(p * Math.PI);
          payoff = Math.max(payoff, 0.45 * Math.sin(p * Math.PI) * b.power);
        } else if (b.kind === 'tease') {
          speedMul *= 0.78;
          zoom += 0.035 * Math.sin(p * Math.PI) * b.power;
          anticipation = Math.max(anticipation, 0.55 * Math.sin(p * Math.PI) * b.power);
        } else { // drift
          speedMul = speedMul * 0.92 + 0.08 * Math.sin(p * Math.PI * 2);
          panX += 0.006 * Math.sin(p * Math.PI) * b.power;
        }
      } else if (!periodic && t >= holdEnd && t < tailEnd) {
        const p = smoothstep(holdEnd, tailEnd, t);
        if (b.kind === 'drop' || b.kind === 'rush') {
          speedMul = speedMul * (1 - p) + 0.92 * p;
          shake = Math.max(shake, (1 - p) * 0.8);
          payoff = Math.max(payoff, (1 - p) * 0.4);
        } else {
          speedMul = speedMul * (1 - p) + 1.0 * p;
          zoom += 0.02 * (1 - p) * b.power;
        }
      }
    }

    const micro = smooth
      ? 0
      : hyper
        ? Math.sin(t * phase * 12) * Math.sin(t * phase * 7 + 0.5)
        : Math.sin(t * 5.3) * Math.sin(t * 2.1 + 0.7);
    if (micro > (hyper ? 0.94 : 0.93)) {
      zoom += hyper ? 0.008 : 0.006;
      speedMul *= hyper ? 0.94 : 0.965;
    }

    speedMul = clamp(speedMul, rush ? 1.1 : smooth ? 0.85 : hyper ? 0.08 : 0.06, rush ? 1.85 : smooth ? 1.35 : hyper ? 2.6 : 2.2);
    zoom = clamp(zoom, smooth ? 1.04 : 1.03, smooth ? 1.11 : 1.14);
    // Keep camera drift inside the safe area even at minimum zoom.
    panX = clamp(panX, -0.012, 0.012);
    panY = clamp(panY, -0.012, 0.012);
    const profile = rush ? 'hyper-rush' : smooth ? 'hyper-smooth' : hyper ? 'hyperdynamic' : 'cinematic';
    return {
      speedMul,
      zoom,
      panX,
      panY,
      shake,
      flash,
      anticipation: clamp(anticipation, 0, 1),
      payoff: clamp(payoff, 0, 1),
      energy: clamp(0.75 + speedMul * 0.3 + payoff * 0.2, 0.55, rush ? 1.5 : smooth ? 1.25 : hyper ? 1.6 : 1.35),
      kind,
      profile,
      loopSec,
    };
  }

  return { sample, profile: rush ? 'hyper-rush' : smooth ? 'hyper-smooth' : hyper ? 'hyperdynamic' : 'cinematic', loopSec };
}

// Screen-space accents drawn over any scene so the beat track reads everywhere.
export function drawDirectorOverlay(c, w, h, dir) {
  if (!dir) return;
  const soft = dir.profile === 'hyper-smooth' || dir.profile === 'hyper-rush' ? 0.45 : 1;
  if (dir.anticipation > 0.02) {
    const a = dir.anticipation * 0.16 * soft;
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${a})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.save();
    c.globalCompositeOperation = 'screen';
    c.strokeStyle = `rgba(190,220,255,${dir.anticipation * 0.08 * soft})`;
    c.lineWidth = Math.max(2, w * 0.004);
    c.strokeRect(c.lineWidth, c.lineWidth, w - c.lineWidth * 2, h - c.lineWidth * 2);
    c.restore();
  }
  if (dir.payoff > 0.02) {
    c.save();
    c.globalCompositeOperation = 'screen';
    const a = dir.payoff * 0.06 * soft;
    const g = c.createLinearGradient(0, h, 0, h * 0.45);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, h * 0.45, w, h * 0.55);
    c.restore();
  }
}
