// Ball Brawl Studio scene — ported and improved from the reference animation.
// Jelly-wobble soft balls, 1v1 / Duo / Tag Team, 4 arenas, power-ups,
// emoji faces, HUD points, and a giant winner-ball transformation.
import { ballBrawlMatchConfig, makeBbRng } from './ballBrawlConfig.js';
import { vignette } from '../engine/renderer.js';

const TAU = Math.PI * 2;
const C = (v, a, b) => Math.max(a, Math.min(b, v));
const E = k => { k = C(k, 0, 1); return k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; };
const back = k => { k = C(k, 0, 1) - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
const bounceE = k => { k = C(k, 0, 1); const n = 7.5625; if (k < 1 / 2.75) return n * k * k; if (k < 2 / 2.75) return n * (k -= 1.5 / 2.75) * k + .75; if (k < 2.5 / 2.75) return n * (k -= 2.25 / 2.75) * k + .9375; return n * (k -= 2.625 / 2.75) * k + .984375; };
const LEDGES = [[-270, 90, 190], [270, 90, 190], [0, -120, 220]];
const FONT = '"Fredoka", system-ui, -apple-system, sans-serif';

export const ballBrawl = {
  id: 'ballBrawl',
  name: 'Ball Brawl Studio',
  description: '1v1, Duo & Tag Team · jelly balls, emoji faces, power-ups, points & giant winner ball',
  create() {
    let cfg, G, R, x, W = 1080, H = 1920, dtFrame = 1 / 60;
    let events = [];
    const emit = (e) => events.forEach(fn => fn(e));
    const sprites = new Map();

    function sprite(key, make) {
      let c = sprites.get(key);
      if (!c) { c = document.createElement('canvas'); c.width = c.height = 160; make(c.getContext('2d')); sprites.set(key, c); }
      return c;
    }
    function circle(X, Y, r, fill, stroke, w = 6) {
      x.beginPath(); x.arc(X, Y, r, 0, TAU);
      if (fill) { x.fillStyle = fill; x.fill(); }
      if (stroke) { x.strokeStyle = stroke; x.lineWidth = w; x.stroke(); }
    }
    function text(s, X, Y, size = 40, col = '#fff', al = 'center', max) {
      const str = String(s);
      if (al === 'center' && str.length < 4 && /\p{Extended_Pictographic}/u.test(str)) {
        const i = sprite('em' + str, g => { g.font = '110px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(str, 80, 86); });
        const w = size * 1.45;
        return x.drawImage(i, X - w / 2, Y - w / 2, w, w);
      }
      x.font = `600 ${size}px ${FONT}`;
      x.textAlign = al; x.textBaseline = 'middle'; x.fillStyle = col;
      x.fillText(str, X, Y, max);
    }
    function glow(X, Y, r, col) {
      x.drawImage(sprite('glow' + col, g => {
        const q = g.createRadialGradient(80, 80, 0, 80, 80, 80);
        q.addColorStop(0, col); q.addColorStop(1, 'transparent');
        g.fillStyle = q; g.fillRect(0, 0, 160, 160);
      }), X - r, Y - r, r * 2, r * 2);
    }

    function init(seed, config = {}) {
      cfg = ballBrawlMatchConfig(config);
      // Ball Brawl always uses the full 1-minute format: 50s of fighting +
      // 10s for the round-end hold, points, giant winner ball and endcard.
      const totalSec = 60;
      cfg.totalSec = totalSec;
      cfg.total = totalSec;
      const fullMinute = true;
      cfg.fullMinute = fullMinute;
      cfg.countdown = 0;
      cfg.best = 1;
      // Full 1-minute format: exactly 50s fight, 1s round banner,
      // 9s winner ball / points / scoreboard / endcard (total 60s).
      cfg.overHold = 1;
      cfg.length = 50;
      const smooth = cfg.smooth !== 'off';
      R = makeBbRng(cfg.seed);
      G = {
        c: cfg, smooth, wins: [0, 0], round: 0, fx: [], rings: [], t: 0, wallTime: 0, fightTime: 0,
        phase: 'intro', pt: 0, shake: 0, slow: 0, acc: 0, beat: 0, nextBeat: 0,
        fighters: cfg.teams.flatMap((T, ti) => T.f.slice(0, cfg.mode === '1v1' ? 1 : 2)
          .map((f, i) => ({ ...f, ti, i, hits: 0, kos: 0, dmg: 0, best: 0, pts: 0 }))),
      };
      const k = Math.abs(cfg.seed | 0);
      G.hook = cfg.hook || ['Who will win? 👀', 'Pick your team! 😄', 'Watch to the end! 🏆'][k % 3];
      G.cta = cfg.cta || ['Who should fight next? Comment!', 'Did your pick win? Tell us!', 'More bouncy battles soon!'][k % 3];
      round();
    }

    function round() {
      G.items = []; G.drop = 4; G.round++; G.time = 0; G.fightTime = 0; G.phase = 'intro'; G.pt = 0; G.tagT = [0, 0];
      for (const f of G.fighters) {
        const s = f.ti ? 1 : -1;
        Object.assign(f, {
          r: 55 * f.size, x: s * (230 + f.i * 110), y: -60 - f.i * 140,
          px: s * (230 + f.i * 110), py: -60 - f.i * 140,
          j: null, tr: [], vx: -s * 200, vy: 0, hp: 100, en: 0,
          cd: 1 + R(), inv: 0, sh: 0, spin: 0, rot: 0, sq: 0, sqv: 0, ang: 0,
          combo: 0, ct: 0, hurt: 0, slam: 0,
          on: !(G.c.mode === 'Tag Team' && f.i),
        });
      }
    }
    const live = t => G.fighters.filter(f => f.on && f.hp > 0 && f.ti === t);
    function squash(f, a, v) { f.kick = { a, v }; f.ang = a; f.sqv += C(v / 220, 0, 4) * G.c.wobble; }
    function burst(fx, x, y, ch, n, col) {
      for (let i = 0; i < n * G.c.particles; i++) {
        const a = R() * TAU, v = 100 + R() * 450;
        fx.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 150, ch: ch && ch[i % ch.length], col, life: 1, s: 24 + R() * 22 });
      }
      if (fx.length > 110) fx.splice(0, fx.length - 110);
    }
    function hit(a, b, raw) {
      if (b.inv > 0 || b.hp <= 0) return;
      const d = Math.round(C(raw * a.power / b.defense * (a.spin > 0 ? 1.5 : 1) * (b.sh > 0 ? .25 : 1), 1, 35));
      // In the 1-minute format nobody is knocked out permanently: fighters
      // stay at 8+ HP for the entire 50s fight, so the match never ends early.
      const keepAlive = G.c.fullMinute || G.fightTime < G.c.length * .75;
      b.hp = Math.max(keepAlive ? 8 : 0, b.hp - d);
      b.inv = .45; b.hurt = .4; a.hits++; a.dmg += d;
      a.combo = a.ct > 0 ? a.combo + 1 : 1; a.ct = 2.5; a.best = Math.max(a.best, a.combo); b.combo = 0;
      a.en = Math.min(100, a.en + d * 2.2); b.en = Math.min(100, b.en + d);
      G.shake = Math.max(G.shake, G.smooth ? d * 0.22 : d);
      G.rings.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: 0, c: a.color, big: d / 12 });
      G.punch = Math.min(G.smooth ? .05 : .12, d / 250); G.focus = { x: b.x, y: b.y };
      burst(G.fx, b.x, b.y, ['💥', '⭐', '💫'], 3 + d / 6);
      G.fx.push({ x: b.x, y: b.y - b.r, vx: 0, vy: -120, ch: '-' + d + (a.combo > 1 ? ' x' + a.combo : ''), col: '#fff', life: 1, s: 44, txt: 1 });
      emit({ velocity: C(d / 30, .2, 1), value: C(.3 + d / 80, 0, 1), gain: .9 });
      if (!b.hp) {
        a.kos++; burst(G.fx, b.x, b.y, ['💀', '✨', '🏆'], 14);
        if (!G.fighters.some(f => f.ti === b.ti && f.hp > 0)) { G.slow = G.smooth ? 0.35 : 1.6; emit({ velocity: 1, value: .95, gain: 1.2 }); }
      }
    }
    function tagIn(t) {
      const cur = live(t)[0], next = G.fighters.find(f => f.ti === t && !f.on && f.hp > 0);
      G.tagT[t] = 0; if (!next) return;
      if (cur) cur.on = false;
      Object.assign(next, { on: true, x: t ? 300 : -300, y: -200, px: t ? 300 : -300, py: -200, tr: [], vx: t ? -300 : 300, vy: 0, inv: 1 });
      burst(G.fx, next.x, next.y, ['🔁', '⚡'], 3);
      emit({ velocity: .5, value: .4 + t * .2, gain: .7 });
    }

    function step(dt) {
      const c = G.c; G.pt += dt;
      if (G.phase === 'intro') { if (G.pt >= c.countdown) { G.phase = 'fight'; emit({ velocity: .85, value: .9, gain: 1 }); } return; }
      if (G.phase === 'over') { if (G.pt > (c.overHold ?? 2.5)) { const w = G.wins.findIndex(v => v > c.best / 2); if (w < 0) round(); else finish(w); } return; }
      G.time += dt;
      const shrink = c.arena === 'shrinking' ? Math.max(230, 450 - G.time * 220 / Math.max(1, c.length)) : 450;
      G.rad = shrink;
      if (c.mode === 'Tag Team') for (const t of [0, 1]) {
        G.tagT[t] += dt;
        const a = live(t)[0], res = G.fighters.find(f => f.ti === t && !f.on && f.hp > 0);
        if (res) res.hp = Math.min(100, res.hp + 2 * dt);
        if (!a || G.tagT[t] > c.tag || (a.hp < 30 && res && res.hp > a.hp && G.tagT[t] > 2)) tagIn(t);
      }
      const A = G.fighters.filter(f => f.on && f.hp > 0);
      if (c.events === 'on') {
        if ((G.drop -= dt) < 0 && G.items.length < 2) {
          G.drop = 5 + R() * 4;
          G.items.push({ x: (R() - .5) * 500, y: (R() - .5) * 350, ch: R() < .5 ? '❤️' : '⚡' });
        }
        G.items = G.items.filter(it => {
          const f = A.find(f => Math.hypot(f.x - it.x, f.y - it.y) < f.r + 28);
          if (!f) return true;
          if (it.ch === '⚡') f.en = 100; else f.hp = Math.min(100, f.hp + 20);
          burst(G.fx, it.x, it.y, [it.ch, '✨'], 8);
          emit({ velocity: .6, value: .75, gain: .8 });
          return false;
        });
      }
      for (const f of A) {
        for (const k of ['inv', 'sh', 'spin', 'ct', 'hurt', 'cd']) f[k] -= dt;
        f.en = Math.min(100, f.en + 4 * dt);
        const e = live(1 - f.ti).sort((p, q) => Math.hypot(p.x - f.x, p.y - f.y) - Math.hypot(q.x - f.x, q.y - f.y))[0];
        if (e && f.cd <= 0) {
          const dx = e.x - f.x, dy = e.y - f.y, l = Math.hypot(dx, dy) || 1;
          if (f.en >= 100) {
            f.en = 0; f.spin = 1; burst(G.fx, f.x, f.y, ['🌟', '⚡'], 30);
            emit({ velocity: 1, value: .95, gain: 1.2 });
            for (const o of live(1 - f.ti)) if (Math.hypot(o.x - f.x, o.y - f.y) < 420) {
              hit(f, o, 22); o.vx += Math.sign(o.x - f.x) * 800; o.vy -= 600;
            }
          } else {
            const m = R();
            if (m < .45) { f.vx = dx / l * 850 * f.speed; f.vy = dy / l * 850 * f.speed - 150; emit({ velocity: .25, value: .25, gain: .5 }); }
            else if (m < .65) { f.vy = -850; f.vx = dx * 1.4; f.slam = 1; }
            else if (m < .85) { f.spin = 1.2; f.vx = dx / l * 600 * f.speed; f.vy = -300; }
            else f.sh = 1.4;
          }
          f.cd = .7 + R() * 1.1 / f.speed;
        }
        if (f.slam && f.vy > 0) f.vy += 2200 * dt;
        f.px = f.x; f.py = f.y; f.vy += c.gravity * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        f.rot += (f.spin > 0 ? 18 : f.vx / 300) * dt;
        const wall = (nx, ny, depth) => {
          f.x -= nx * depth; f.y -= ny * depth;
          const v = f.vx * nx + f.vy * ny;
          if (v > 0) {
            f.vx -= (1 + c.bounce) * v * nx; f.vy -= (1 + c.bounce) * v * ny;
            squash(f, Math.atan2(ny, nx), v);
            if (ny > .7) { f.slam = 0; f.vy = Math.min(f.vy, -220); f.vx += (R() - .5) * 250; }
            if (v > 500) emit({ velocity: C(v / 1400, .1, .5), value: .2 + f.ti * .2, gain: .4 });
          }
        };
        if (c.arena === 'bowl' || c.arena === 'shrinking') {
          const d = Math.hypot(f.x, f.y) || 1;
          if (d + f.r > shrink) wall(f.x / d, f.y / d, d + f.r - shrink);
        } else {
          if (f.x + f.r > 450) wall(1, 0, f.x + f.r - 450);
          if (f.x - f.r < -450) wall(-1, 0, -450 - f.x + f.r);
          if (f.y + f.r > 400) wall(0, 1, f.y + f.r - 400);
          if (f.y - f.r < -450) wall(0, -1, -450 - f.y + f.r);
        }
        if (c.arena === 'platforms') for (const [px, py, w] of LEDGES)
          if (f.vy > 0 && Math.abs(f.x - px) < w / 2 && f.y + f.r > py && f.y + f.r - f.vy * dt <= py + 2) wall(0, 1, f.y + f.r - py);
        f.sqv += (-220 * f.sq - 9 * f.sqv) * dt;
        f.sq = C(f.sq + f.sqv * dt, -.35, .35);
      }
      for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
        const a = A[i], b = A[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, o = a.r + b.r - d;
        if (o <= 0) continue;
        const nx = dx / d, ny = dy / d, va = a.vx * nx + a.vy * ny, vb = -(b.vx * nx + b.vy * ny), rel = va + vb;
        a.x -= nx * o / 2; a.y -= ny * o / 2; b.x += nx * o / 2; b.y += ny * o / 2;
        if (rel <= 0) continue;
        const k = (1 + c.bounce) * rel / 2;
        a.vx -= nx * k; a.vy -= ny * k; b.vx += nx * k; b.vy += ny * k;
        squash(a, Math.atan2(ny, nx), rel); squash(b, Math.atan2(-ny, -nx), rel);
        if (a.ti !== b.ti && rel > 100) { if (va >= vb) hit(a, b, rel / 75); else hit(b, a, rel / 75); }
      }
      const hp = [0, 1].map(t => G.fighters.filter(f => f.ti === t).reduce((s, f) => s + f.hp, 0));
      const earlyOut = !c.fullMinute && (!hp[0] || !hp[1]);
      if (G.fightTime >= c.length || earlyOut) {
        const w = hp[0] !== hp[1] ? +(hp[1] > hp[0]) : (R() < .5 ? 0 : 1);
        G.wins[w]++; G.phase = 'over'; G.pt = 0; G.last = w;
      }
      // Light rhythmic pulse if music volume is enabled.
      if (c.music > 0.01) {
        G.beat += dt;
        if (G.beat >= .26) { G.beat = 0; emit({ velocity: .08 * c.music, value: (G.beat + G.round * .13) % 1, gain: .18 * c.music }); }
      }
    }

    function finish(w) {
      const all = G.fighters;
      all.forEach(f => { f.pts = f.dmg + f.kos * 50 + f.best * 5; });
      G.win = w;
      G.mvp = all.filter(f => f.ti === w).sort((a, b) => b.pts - a.pts)[0] || all[0];
      G.phase = 'win'; G.pt = 0; G.fx = []; G.rings = []; G.popped = false;
      // Fit the full winner sequence (fold → party → spin → scoreboard → endcard)
      // inside the remaining recording time.
      const full = G.c.endcard === 'on' ? 21 : 17;
      // Fit the full winner sequence (points + trophy ball + scoreboard +
      // endcard) into the remaining ~10s of the 60s video. Never clamp to a
      // slow minimum rate: that was stretching the payoff across ~50s.
      const remain = Math.max(2, (G.c.totalSec || 60) - (G.wallTime || 0));
      G.rate = Math.max(1, Math.min(8, full / remain));
    }

    function jelly(f, dt) {
      const N = 28;
      if (!f.j) { f.j = Array(N).fill(0); f.jv = Array(N).fill(0); }
      if (f.kick) {
        const k = C(f.kick.v / 450, 0, 2.2) * G.c.wobble;
        for (let i = 0; i < N; i++) {
          const d = Math.cos(i / N * TAU - f.kick.a);
          f.jv[i] += k * (d > 0 ? -3.2 * d ** 3 : 1.2 * -d);
        }
        f.kick = null;
      }
      for (let t = dt; t > 0; t -= 1 / 120) {
        const h = Math.min(t, 1 / 120);
        for (let i = 0; i < N; i++) f.jv[i] += (-240 * f.j[i] - 7 * f.jv[i] + 800 * (f.j[(i + 1) % N] + f.j[(i + N - 1) % N] - 2 * f.j[i])) * h;
        for (let i = 0; i < N; i++) f.j[i] = C(f.j[i] + f.jv[i] * h, -.28, .28);
      }
    }

    function ball(f, X, Y, r, mood, look) {
      const c = G.c;
      jelly(f, dtFrame);
      x.save(); x.translate(X, Y); x.rotate(f.ang); x.scale(1 - f.sq * .8, 1 + f.sq * .8); x.rotate(-f.ang);
      const P = f.j.map((j, i) => {
        const a = i / 28 * TAU, q = r * (1 + j + Math.sin(a * 3 + G.t * 5 + f.i * 2) * .012 * c.wobble);
        return [Math.cos(a) * q, Math.sin(a) * q];
      });
      const mid = i => { const a = P[i % 28], b = P[(i + 1) % 28]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
      x.beginPath(); x.moveTo(...mid(0));
      for (let i = 1; i <= 28; i++) x.quadraticCurveTo(...P[i % 28], ...mid(i));
      x.fillStyle = f.color; x.fill();
      const g = x.createRadialGradient(-r * .4, -r * .45, r * .05, 0, 0, r * 1.15);
      g.addColorStop(0, '#ffffff99'); g.addColorStop(.45, '#ffffff00'); g.addColorStop(1, '#00000077');
      x.fillStyle = g; x.fill();
      x.lineWidth = r / 10; x.strokeStyle = c.teams[f.ti].color; x.stroke();
      x.beginPath(); x.ellipse(-r * .38, -r * .52, r * .24, r * .13, -.65, 0, TAU); x.fillStyle = '#ffffffaa'; x.fill();
      const ink = '#201530', m = mood || (f.hurt > 0 ? 'hurt' : ''), [lx, ly] = look || [0, 0];
      const blink = (G.t + f.ti * 1.3 + f.i * .7) % 3.2 < .12;
      x.lineCap = 'round';
      if (f.type === 'emoji') text(m === 'hurt' ? '😵' : m === 'lose' ? '😭' : m === 'win' ? '🤩' : f.emoji, lx * r * .12, r * .08 + ly * r * .1, r * 1.15);
      else if (f.type !== 'plain') {
        for (const s of [-1, 1]) {
          const ex = s * r * .33 + lx * r * .08, ey = -r * .12 + ly * r * .08;
          x.strokeStyle = ink; x.lineWidth = r * .09; x.beginPath();
          if (m === 'hurt') { x.moveTo(ex - s * r * .12, ey - r * .12); x.lineTo(ex + s * r * .08, ey); x.lineTo(ex - s * r * .12, ey + r * .12); x.stroke(); }
          else if (m === 'win') { x.arc(ex, ey + r * .05, r * .14, 3.4, 6); x.stroke(); }
          else if (f.type === 'sleepy' || blink) { x.moveTo(ex - r * .14, ey); x.lineTo(ex + r * .14, ey); x.stroke(); }
          else { circle(ex, ey, r * .19, '#fff'); circle(ex + lx * r * .07, ey + ly * r * .07, r * .11, ink); circle(ex + lx * r * .07 - r * .04, ey + ly * r * .07 - r * .04, r * .035, '#fff'); }
          if (f.type === 'angry') { x.beginPath(); x.moveTo(ex + s * r * .2, ey - r * .34); x.lineTo(ex - s * r * .16, ey - r * .2); x.stroke(); }
        }
        if (f.type === 'cool') { x.fillStyle = ink; x.fillRect(-r * .62, -r * .32, r * 1.24, r * .32); }
        if (f.type === 'ninja') { x.fillStyle = ink; x.fillRect(-r * .93, -r * .6, r * 1.86, r * .24); }
        if (f.type === 'king') text('👑', 0, -r * .95, r * .7);
        x.beginPath(); x.strokeStyle = x.fillStyle = ink; x.lineWidth = r * .09;
        if (m === 'lose') x.arc(0, r * .55, r * .25, 3.5, 5.9);
        else if (m === 'hurt') x.arc(0, r * .42, r * .13, 0, TAU);
        else if (m === 'win') { x.arc(0, r * .22, r * .3, 0, Math.PI); x.fill(); }
        else x.arc(0, r * .16, r * .3, .4, 2.74);
        x.stroke();
      }
      x.restore();
      if (f.sh > 0) { glow(X, Y, r * 1.7, '#88ffff'); circle(X, Y, r * (1.3 + Math.sin(G.t * 12) * .04), null, '#ccffff', 5); }
      if (f.spin > 0) for (let i = 0; i < 3; i++) {
        x.beginPath(); x.arc(X, Y, r * (1.18 + i * .12), f.rot + i * 2, f.rot + i * 2 + 2.2);
        x.strokeStyle = ['#fff', '#ffd23f', '#ffffff88'][i]; x.lineWidth = 8 - i * 2; x.stroke();
      }
    }

    function particles(dt, g) {
      if (G.fx.length > 110) G.fx.splice(0, G.fx.length - 110);
      for (const p of G.fx) {
        p.life -= dt * (p.txt ? 1 : .7);
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (!p.txt) { p.vy += g * dt; p.vx *= Math.exp(-dt); }
        p.a = (p.a ?? R() * TAU) + dt * 7;
        x.save(); x.globalAlpha = C(p.life * 1.5, 0, 1); x.translate(p.x, p.y);
        if (p.txt) { const k = back((1 - p.life) * 5); x.scale(k, k); text(p.ch, 3, 4, p.s, '#000a'); text(p.ch, 0, 0, p.s, '#ffe066'); }
        else if (p.ch) { x.rotate(Math.sin(p.a) * .5); text(p.ch, 0, 0, p.s, p.col); }
        else { x.rotate(p.a * .6); x.scale(1, Math.sin(p.a)); x.fillStyle = p.col || '#fff'; x.fillRect(-p.s / 4, -p.s / 8, p.s / 2, p.s / 4); }
        x.restore();
      }
      G.fx = G.fx.filter(p => p.life > 0);
    }
    function rings(dt) {
      for (const q of G.rings) {
        q.t += dt * 2.6; const k = 1 - (1 - C(q.t, 0, 1)) ** 3;
        x.globalAlpha = C(1 - q.t, 0, 1);
        if (q.t < .35) glow(q.x, q.y, 70 + q.big * 60, '#ffffff');
        circle(q.x, q.y, 30 + k * (100 + q.big * 90), null, q.c, 14 * (1 - k) + 2);
      }
      x.globalAlpha = 1; G.rings = G.rings.filter(q => q.t < 1);
    }
    function pill(t, X, Y, max, col = '#ffd23f') {
      x.font = `600 48px ${FONT}`;
      const w = Math.min(max, x.measureText(String(t)).width + 70);
      x.beginPath(); x.roundRect(X - w / 2, Y - 45, w, 90, 45); x.fillStyle = col; x.fill();
      text(t, X, Y, 48, '#201530', 'center', w - 50);
    }
    function backdrop(W, H) {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, G.c.bg); g.addColorStop(1, '#07040f');
      x.fillStyle = G.c.bg; x.fillRect(0, 0, W, H);
      x.fillStyle = g; x.globalAlpha = .8; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
      G.c.teams.forEach((T, i) => glow(i * W + Math.sin(G.t * .5 + i * 3) * 150, H * (.35 + i * .3), Math.max(W, H) * .45, T.color + '44'));
      for (let i = 0; i < 45; i++) {
        const d = 1 + i % 3;
        circle((i * 397 + Math.sin(G.t * .4 + i) * 40) % W, H - (i * 211 + G.t * 18 * d) % H, d * 3 + i % 4, '#ffffff1c');
      }
    }
    function hud(W, H) {
      const tall = H > W, w = tall ? W / 2 - 30 : 430;
      [0, 1].forEach(t => {
        const T = G.c.teams[t], X = t ? W - w - 20 : 20, L = G.fighters.filter(f => f.ti == t);
        let y = tall ? 170 : 50;
        x.beginPath(); x.roundRect(X, y - 35, w, 55 + L.length * 125, 24); x.fillStyle = '#0008'; x.fill();
        text(`${T.name}  ${G.wins[t]}`, X + 18, y, 40, T.color, 'left', w - 36);
        for (const f of L) {
          f.show ??= 100; f.lag ??= 100;
          f.show += (f.hp - f.show) * (1 - Math.exp(-14 * dtFrame));
          f.lag = Math.max(f.show, f.lag - 25 * dtFrame);
          y += 45;
          text(f.name + (f.on ? '' : ' (bench)'), X + 18, y, 28, '#fff', 'left');
          const bar = (v, yy, h, col) => { x.beginPath(); x.roundRect(X + 18, yy, Math.max(1, (w - 36) * v / 100), h, h / 2); x.fillStyle = col; x.fill(); };
          bar(100, y + 18, 18, '#fff2'); bar(f.lag, y + 18, 18, '#fff'); bar(f.show, y + 18, 18, T.color);
          bar(f.en, y + 40, 7, f.en > 99 && G.t % .3 < .15 ? '#fff' : '#ffd23f');
          y += 65;
          text(`Hits ${f.hits}  Combo ${f.ct > 0 ? f.combo : 0}  KO ${f.kos}  Pts ${f.dmg + f.kos * 50 + f.best * 5}`, X + 18, y, 23, '#ddd', 'left', w - 36);
          y += 15;
        }
      });
    }

    function surface(cx, cy, r, rot) {
      const st = G.c.style;
      const at = (la, lo, fn) => { const d = Math.cos(lo + rot); if (d > .08) fn(cx + r * Math.cos(la) * Math.sin(lo + rot), cy + r * Math.sin(la), d); };
      x.save(); x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.clip();
      const g = x.createRadialGradient(cx - r * .35, cy - r * .4, r * .1, cx, cy, r);
      const col = st === 'Planet Ball' ? ['#59c3ff', '#0b2a66'] : st === 'Disco Ball' ? ['#8890b0', '#171a2c'] : ['#bfefff55', '#2a5a9055'];
      g.addColorStop(0, col[0]); g.addColorStop(1, col[1]); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
      if (st === 'Disco Ball') for (let i = -6; i <= 6; i++) for (let j = 0; j < 30; j++) {
        const la = i * .22, lo = j * .2094;
        at(la, lo, (X, Y, d) => {
          const sp = Math.max(0, Math.sin(i * 5 + j * 3 + G.t * 5)) ** 8;
          x.fillStyle = `hsl(${(j * 12 + G.t * 50) % 360},${40 + sp * 50}%,${18 + d * 30 + sp * 45}%)`;
          const ww = r * .19 * Math.cos(la) * d;
          x.fillRect(X - ww / 2, Y - r * .095, ww, r * .19);
        });
      }
      if (st === 'Planet Ball') for (let i = 0; i < 22; i++) at(Math.sin(i * 2.4) * 1.1, i * 1.93, (X, Y, d) => {
        x.fillStyle = i % 5 ? '#54c26a' : '#e8f6ff';
        x.beginPath(); x.ellipse(X, Y, r * (.08 + i % 4 * .045) * d, r * (.06 + i % 3 * .04), i, 0, TAU); x.fill();
      });
      if (st === 'Glass Ball') for (let i = 0; i < 8; i++) {
        x.beginPath(); x.ellipse(cx, cy, Math.abs(Math.sin(rot + i * .393)) * r, r, 0, 0, TAU);
        x.strokeStyle = '#ffffff22'; x.lineWidth = 3; x.stroke();
      }
      x.restore();
    }

    function winDraw(dt, W, H) {
      const c = G.c, p = G.pt, cx = W / 2, cy = H / 2, Rr = Math.min(W, H) * .44, T = c.teams[G.win];
      const team = G.fighters.filter(f => f.ti == G.win);
      if (p < 12) {
        const fold = E(p / 1.8), spinT = Math.max(0, p - 10), sp = C(spinT / 2, 0, 1);
        const bob = Math.sin(G.t * 2) * 12 * fold;
        const r = Rr * (1 - .18 * Math.sin(sp * Math.PI) * (sp < .5 ? 1 : 0) + .08 * sp * sp);
        const Y0 = cy + bob, rot = G.t * .5 + spinT ** 3 * 2.5;
        for (let i = 0; i < 10; i++) {
          x.save(); x.translate(cx, cy); x.rotate(G.t * .25 + i * .628 + spinT * spinT);
          x.globalAlpha = .12 * fold + sp * .2; x.fillStyle = c.style === 'Disco Ball' ? `hsl(${i * 36},95%,65%)` : T.color;
          x.beginPath(); x.moveTo(0, 0); x.lineTo(2200, -170); x.lineTo(2200, 170); x.fill(); x.restore();
        }
        x.globalAlpha = 1;
        x.save(); x.translate(Math.sin(G.t * 67) * sp * sp * 22, Math.cos(G.t * 59) * sp * sp * 22);
        glow(cx, Y0, r * (1.45 + sp * .5), T.color + (sp > .5 ? 'cc' : '77'));
        const shape = () => {
          x.beginPath();
          for (let i = 0; i <= 72; i++) {
            const a = i / 72 * TAU, u = Math.cos(a), v = Math.sin(a);
            const sq = Math.min(W, H) * .49 / Math.max(Math.abs(u), Math.abs(v)), q = sq + (r - sq) * fold;
            x.lineTo(cx + u * q, Y0 + v * q);
          }
        };
        if (c.style === 'Planet Ball') { x.beginPath(); x.ellipse(cx, Y0, r * 1.35 * fold, r * .32 * fold, -.3, Math.PI, TAU); x.strokeStyle = T.color; x.lineWidth = 24; x.stroke(); }
        if (fold > .98) surface(cx, Y0, r, rot);
        else { shape(); x.fillStyle = '#1c3a6688'; x.fill(); }
        shape(); x.strokeStyle = '#ddffff'; x.lineWidth = 12; x.stroke();
        for (let i = 0; i < 4; i++) {
          const h = Math.min(W, H) * .49, q = 1 - E(p / 1.3 - i * .12);
          if (q > 0 && p < 2) {
            x.save(); x.translate(cx, cy); x.rotate(i * 1.571 + (1 - q) * .5); x.globalAlpha = q;
            x.fillStyle = i % 2 ? T.color : '#ffd23f';
            x.beginPath(); x.moveTo(-h, -h); x.lineTo(h, -h); x.lineTo(h * q * .6, -h + h * (1 - q)); x.lineTo(-h * q * .6, -h + h * (1 - q)); x.fill(); x.restore();
          }
        }
        x.globalAlpha = 1;
        x.save(); x.beginPath(); x.arc(cx, Y0, r * .99, 0, TAU);
        if (p > 2) x.clip();
        glow(cx, Y0, r * .8, '#0008');
        team.forEach((f, i) => {
          const in_ = E((p - .5) / 1.6), tx = cx + (i - (team.length - 1) / 2) * r * .62, beat = G.t * 7 + i * 1.6;
          const hop = p > 2.3 ? Math.abs(Math.sin(beat * .5)) : 0;
          const fx0 = cx + f.x * .8, fy0 = cy + f.y * .8;
          const X = fx0 + (tx - fx0) * in_, Y = fy0 + (Y0 + r * .24 - fy0) * in_ - Math.sin(in_ * Math.PI) * r * .5 - hop * r * .2;
          f.sq = p > 2.3 ? (.35 - hop) * .22 : 0; f.ang = 1.571; f.sh = f.spin = 0;
          if (p > 2.3 && hop < .08 && !f.land) { f.kick = { a: 1.571, v: 420 }; f.land = 1; }
          if (hop > .5) f.land = 0;
          x.beginPath(); x.ellipse(X, Y0 + r * .43, r * .15 * (1 - hop * .4), r * .03, 0, 0, TAU); x.fillStyle = '#0006'; x.fill();
          const flip = p > 5 && (p + i * .5) % 3 < .6 ? E(((p + i * .5) % 3) / .6) * TAU : Math.sin(beat * .5) * .22;
          x.save(); x.translate(X, Y); x.rotate(flip); ball(f, 0, 0, r * .17, 'win'); x.restore();
          if (f == G.mvp && p > 3.3) {
            const d = bounceE((p - 3.3) / 1.3), ty = Y - r * .25;
            glow(X, ty, r * .2 * d, '#ffd23faa'); text('👑', X, Y0 - r * 1.1 + (ty - Y0 + r * 1.1) * d, r * .19);
          }
        });
        if (p > 2.2) {
          if (R() < dt * 45) G.fx.push({ x: cx + (R() - .5) * r * 1.8, y: Y0 - r, vx: (R() - .5) * 90, vy: 60, col: `hsl(${R() * 360},95%,65%)`, life: 2.2, s: 40 });
          if (R() < dt * 2.2) {
            const X = cx + (R() - .5) * r * 1.3, Y = Y0 - r * (.1 + R() * .55);
            const ch = ['🎆', '✨', '💖', '🎉', '⭐'][(R() * 5) | 0];
            for (let i = 0; i < 14; i++) G.fx.push({ x: X, y: Y, vx: Math.cos(i * .449) * 330, vy: Math.sin(i * .449) * 330, ch, life: 1, s: 34 });
            G.rings.push({ x: X, y: Y, t: 0, c: T.color, big: .5 });
            emit({ velocity: .6, value: .8, gain: .8 });
          }
        }
        rings(dt); particles(dt, 160); x.restore();
        x.beginPath(); x.arc(cx, Y0, r * .87, 3.45, 4.5); x.strokeStyle = '#ffffff88'; x.lineWidth = 26; x.lineCap = 'round'; x.stroke();
        if (c.style === 'Planet Ball') { x.beginPath(); x.ellipse(cx, Y0, r * 1.35 * fold, r * .32 * fold, -.3, 0, Math.PI); x.strokeStyle = T.color; x.lineWidth = 24; x.stroke(); }
        if (p > 2.4) {
          const q = back((p - 2.4) * 2); x.save(); x.translate(cx, Y0 - r * .6); x.scale(q, q);
          text(`${T.name} win!`, 3, 5, 70, '#000a', 'center', r * 1.3);
          text(`${T.name} win!`, 0, 0, 70, '#ffd23f', 'center', r * 1.3); x.restore();
        }
        if (p > 4.5) text(`MVP ${G.mvp.name}, ${Math.round(G.mvp.pts * E((p - 4.5) / 1.5))} pts`, cx, Y0 + r * (.64 + (1 - back((p - 4.5) * 1.5)) * .7), 48, '#fff', 'center', r * 1.3);
      } else {
        const q = p - 12;
        if (!G.popped) {
          G.popped = true; G.fx = []; G.rings = [];
          for (let i = 0; i < 170; i++) {
            const a = R() * TAU, v = 250 + R() * 1300;
            G.fx.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, col: i % 2 ? T.color : '#dff', ch: i % 9 ? null : ['🎊', '⭐', '🫧'][i % 3], life: 1.6 + R(), s: 30 + R() * 60 });
          }
          for (let i = 0; i < 3; i++) G.rings.push({ x: cx, y: cy, t: -i * .25, c: i % 2 ? T.color : '#fff', big: 8 });
          emit({ velocity: 1, value: 1, gain: 1.3 });
        }
        rings(dt * .6); particles(dt, 350);
        x.fillStyle = `rgba(0,0,0,${.45 * E(q)})`; x.fillRect(0, 0, W, H);
        text('Final scoreboard', cx, cy - 330 - (1 - back(q * 2)) * 600, 70, '#ffd23f');
        text(`${c.teams[0].name} ${G.wins[0]} - ${G.wins[1]} ${c.teams[1].name}`, cx, cy - 230, 54, '#fff', 'center', W - 60);
        G.fighters.forEach((f, i) => {
          const k = back((q - .4 - i * .2) * 1.8), X = cx + (1 - k) * (i % 2 ? W : -W), y = cy - 110 + i * 105;
          x.beginPath(); x.roundRect(X - 440, y - 35, 880, 96, 30); x.fillStyle = f == G.mvp ? '#ffd23f44' : '#ffffff11'; x.fill();
          text(`${f == G.mvp ? '👑 ' : ''}${f.name}`, X, y - 4, 42, c.teams[f.ti].color);
          text(`${Math.round(f.pts * E((q - .6 - i * .2) / 1.5))} pts, ${f.hits} hits, best combo ${f.best}, ${f.kos} KO`, X, y + 36, 28, '#fff', 'center', 800);
        });
        if (q < .5) { x.fillStyle = `rgba(255,255,255,${1 - q * 2})`; x.fillRect(0, 0, W, H); }
      }
      if (c.endcard === 'on' && p > 17) {
        const k = back((p - 17) * 2);
        x.fillStyle = `rgba(12,6,30,${.94 * E((p - 17) * 2)})`; x.fillRect(0, 0, W, H);
        x.save(); x.translate(cx, cy); x.scale(k, k);
        text(G.cta, 0, -170, 62, '#fff', 'center', W - 100);
        pill('Subscribe for more brawls', 0, Math.sin(G.t * 6) * 8, W - 100, '#ff5d8f');
        team.forEach((f, i) => ball(f, (i - (team.length - 1) / 2) * 220, 210 - Math.abs(Math.sin(G.t * 5 + i)) * 50, 70, 'win'));
        x.restore();
      }
    }

    function render(ctx, w, h) {
      x = ctx; W = w; H = h;
      if (!G) return;
      const c = G.c, tall = H > W;
      x.setTransform(1, 0, 0, 1, 0, 0);
      backdrop(W, H);
      if (G.phase === 'win') { winDraw(dtFrame, W, H); vignette(ctx, w, h, 0.18); return; }

      const al = C(G.acc * 120, 0, 1), A = G.fighters.filter(f => f.on && f.hp > 0);
      const pos = f => [f.px + (f.x - f.px) * al, f.py + (f.y - f.py) * al];
      const ko = G.slow > 0 && G.focus;
      let tx = 0, ty = 0, spread = 0;
      for (const f of A) { tx += f.x / Math.max(1, A.length); ty += f.y / Math.max(1, A.length); }
      for (const f of A) spread = Math.max(spread, Math.hypot(f.x - tx, f.y - ty));
      const cam = G.cam ||= { x: 0, y: 0, z: 1 }, k = 1 - Math.exp(-(G.smooth ? 5.5 : 3.5) * dtFrame);
      cam.x += ((ko ? G.focus.x * .7 : tx * .25) - cam.x) * k;
      cam.y += ((ko ? G.focus.y * .7 : ty * .2) - cam.y) * k;
      cam.z += ((ko ? 1.35 : C(1.14 - spread / 2200, .97, 1.12)) - cam.z) * k;
      G.punch = (G.punch || 0) * Math.exp(-(G.smooth ? 10 : 7) * dtFrame);
      G.shake *= Math.exp(-(G.smooth ? 13 : 9) * dtFrame);
      const sc = (tall ? W / 960 : H / 960) * c.zoom * cam.z * (1 + G.punch);
      x.save();
      x.translate(W / 2 + Math.sin(G.t * 71) * G.shake, H / 2 + (tall ? 100 : 30) + Math.cos(G.t * 53) * G.shake);
      x.scale(sc, sc); x.translate(-cam.x, -cam.y);
      const edge = `hsl(${45 + Math.sin(G.t * 2) * 10},100%,${62 + G.punch * 250}%)`;
      const frame = () => {
        x.beginPath();
        if (c.arena === 'bowl' || c.arena === 'shrinking') x.arc(0, 0, G.rad || 450, 0, TAU);
        else x.roundRect(-456, -456, 912, 862, 40);
      };
      frame(); x.fillStyle = '#0004'; x.fill();
      for (const [ww, col] of [[34, '#ffd23f22'], [20, '#ffd23f44'], [9, edge]]) { x.lineWidth = ww; x.strokeStyle = col; x.stroke(); }
      if (c.arena === 'ring') {
        x.strokeStyle = '#ffffff33'; x.lineWidth = 5;
        for (const y of [180, 260, 340]) { x.beginPath(); x.moveTo(-450, y); x.quadraticCurveTo(Math.sin(G.t * 20) * 30, y + G.shake * Math.sin(G.t * 40), 450, y); x.stroke(); }
      }
      if (c.arena === 'platforms') for (const [px, py, ww] of LEDGES) { x.beginPath(); x.roundRect(px - ww / 2, py, ww, 22, 11); x.fillStyle = '#ffd23f'; x.fill(); }
      const intro = G.phase === 'intro', ik = intro ? G.pt / Math.max(.1, c.countdown) : 1;
      for (const f of A) {
        const [X, Yr] = pos(f), Y = Yr - (1 - bounceE(ik * 1.2)) * 800, v = Math.hypot(f.vx, f.vy), floor = 400;
        x.beginPath(); x.ellipse(X, floor, f.r * C(1 - (floor - Y) / 1100, .3, 1), f.r * .18, 0, 0, TAU); x.fillStyle = '#0005'; x.fill();
        f.tr.push([X, Y]); if (f.tr.length > 12) f.tr.shift();
        if (!intro && (v > 650 || f.spin > 0)) f.tr.forEach(([a, b], i) => { x.globalAlpha = i / 40; circle(a, b, f.r * (.35 + i / 20), f.color); });
        x.globalAlpha = 1;
        if (f.en > 99) glow(X, Y, f.r * (2 + Math.sin(G.t * 10) * .2), '#ffd23f99');
        const e = A.filter(o => o.ti != f.ti)[0];
        let look = [0, 0];
        if (e) { const l = Math.hypot(e.x - X, e.y - Y) || 1; look = [(e.x - X) / l, (e.y - Y) / l]; }
        ball(f, X, Y, f.r, '', look); text(f.name, X, Y - f.r - 30, 28);
      }
      for (const it of G.items) { const p = 1 + Math.sin(G.t * 6) * .12; glow(it.x, it.y, 60 * p, '#ffffff99'); text(it.ch, it.x, it.y, 48 * p); }
      rings(dtFrame); particles(dtFrame, 700); x.restore();
      hud(W, H);
      if (c.endcard === 'on' && (intro || (G.round == 1 && G.time < 4 && G.time > 1))) pill(G.hook, W / 2, H * .82, W - 100);
      if (intro) {
        const i = back(G.pt * 1.6), left = c.countdown - G.pt, fr = 1 - (left % 1);
        c.teams.forEach((T, n) => text(T.name, W / 2 + (n ? 1 : -1) * (1 - i) * W, H / 2 - 190 + n * 140, 90, T.color, 'center', W - 80));
        text('vs', W / 2, H / 2 - 120, 50 * i + 1);
        if (left > 0) { x.save(); x.translate(W / 2, H / 2 + 110); const q = 2 - back(fr * 3); x.scale(q, q); text(Math.ceil(left), 0, 0, 200, '#ffd23f'); x.restore(); }
      } else if (G.phase === 'fight' && G.time < .8) {
        x.globalAlpha = C((.8 - G.time) * 3, 0, 1);
        text('Fight!', W / 2, H / 2, 120 + back(G.time * 4) * 100, '#ffd23f'); x.globalAlpha = 1;
      }
      if (G.phase === 'over') {
        const q = back(G.pt * 2.5);
        x.fillStyle = '#000a'; x.fillRect(0, H / 2 - 90 * q, W, 180 * q);
        text(`${c.teams[G.last].name} takes round ${G.round}`, W / 2, H / 2, 70, c.teams[G.last].color, 'center', W - 60);
      }
      vignette(ctx, w, h, 0.18);
    }

    function update(dt, time, info = {}) {
      if (!G) return;
      dtFrame = C(Number(dt) || 1 / 60, 1 / 240, .05);
      G.t += dtFrame;
      G.wallTime += dtFrame;
      if (G.phase === 'win') {
        G.pt += dtFrame * (G.rate || 1);
        return;
      }
      // Real-time 50s fight clock, independent of physics speed/slow-mo.
      if (G.phase === 'fight') G.fightTime += dtFrame;
      const slow = G.slow > 0 ? (G.smooth ? .55 : .25) : 1;
      G.slow = Math.max(0, G.slow - dtFrame);
      G.acc += dtFrame * G.c.speed * slow;
      let guard = 0;
      while (G.acc >= 1 / 120 && G.phase !== 'win' && guard++ < 12) {
        step(1 / 120);
        G.acc -= 1 / 120;
      }
    }

    function onEvent(fn) { events.push(fn); return () => { events = events.filter(f => f !== fn); }; }
    function resize(w, h) { W = w; H = h; }
    function reset(seed, config) { init(seed, config); }
    return { init, update, render, onEvent, resize, reset };
  },
};
