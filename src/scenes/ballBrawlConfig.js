// Shared deterministic config + variation for the Ball Brawl series.
import { pickCompetitors } from '../ideas/competitionNames.js';
// Ported and improved from the Ball Brawl Studio reference, kept isolated from
// all other SatisfyLoop scenes so existing presets remain untouched.

export const BALL_BRAWL_TYPES = ['plain', 'smile', 'emoji', 'angry', 'cool', 'sleepy', 'ninja', 'king'];
export const BALL_BRAWL_MODES = ['1v1', 'Duo', 'Tag Team'];
export const BALL_BRAWL_ARENAS = ['ring', 'bowl', 'platforms', 'shrinking'];
export const BALL_BRAWL_STYLES = ['Glass Ball', 'Disco Ball', 'Planet Ball'];

export function makeBbRng(seed) {
  let a = (Number(seed) | 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F = (name, color, type, emoji) => ({ name, color, type, emoji, size: 1, speed: 1, power: 1, defense: 1 });

export const DEFAULT_BALL_BRAWL = {
  mode: '1v1',
  best: 1,
  arena: 'ring',
  style: 'Glass Ball',
  seed: 1234,
  speed: 1,
  gravity: 900,
  bounce: 0.9,
  wobble: 1,
  particles: 1,
  zoom: 1,
  bg: '#241b4b',
  music: 0.3,
  sfx: 0.7,
  countdown: 3,
  length: 30,
  tag: 8,
  format: '9:16',
  fps: 60,
  vary: 'on',
  events: 'on',
  endcard: 'on',
  smooth: 'on',
  hook: '',
  cta: '',
  teams: [
    { name: 'Jelly Jets', color: '#ff5d8f', f: [F('Pip', '#ff5d8f', 'smile', '🍓'), F('Mochi', '#ff9f1c', 'king', '🍑')] },
    { name: 'Gum Giants', color: '#3bceac', f: [F('Zed', '#3bceac', 'ninja', '🥝'), F('Bloop', '#4d96ff', 'cool', '🫐')] },
  ],
};

export function cloneBallBrawl(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

export function mergeBallBrawlConfig(raw = {}) {
  const base = cloneBallBrawl(DEFAULT_BALL_BRAWL);
  const merged = { ...base, ...raw };
  merged.teams = [0, 1].map(t => {
    const src = raw.teams?.[t] || base.teams[t];
    return {
      ...base.teams[t], ...src,
      f: [0, 1].map(i => ({ ...base.teams[t].f[i], ...(src.f?.[i] || {}) })),
    };
  });
  return merged;
}

const W1 = ['Jelly', 'Gum', 'Turbo', 'Fizz', 'Mango', 'Comet', 'Pickle', 'Thunder', 'Bubble', 'Waffle'];
const W2 = ['Jets', 'Giants', 'Rockets', 'Squad', 'Bandits', 'Wizards', 'Comets', 'Crew'];
const NAMES = ['Pip', 'Mochi', 'Zed', 'Bloop', 'Nix', 'Tofu', 'Bean', 'Dash', 'Pudding', 'Rex', 'Kiki', 'Momo'];
const COLORS = ['#ff5d8f', '#3bceac', '#ff9f1c', '#4d96ff', '#b76cfd', '#ffd23f', '#ff595e', '#8ac926'];
const EMOJIS = ['🍓', '🍑', '🥝', '🫐', '🍋', '🥑', '🍩', '🌶️'];

// Deterministic match variation from a single seed (same seed + settings replays the fight).
export function variantBallBrawl(cfgInput, seedOverride) {
  const c = cloneBallBrawl(cfgInput);
  const seed = seedOverride !== undefined ? Number(seedOverride) : Number(c.seed);
  c.seed = seed | 0;
  let state = Math.imul(c.seed | 0, 7919) + 17 | 0;
  const R = makeBbRng(state);
  const pick = (arr) => arr[(R() * arr.length) | 0];
  const names = [...NAMES];
  const cols = [...COLORS];
  const take = (arr) => arr.splice((R() * arr.length) | 0, 1)[0];

  const [compA, compB] = pickCompetitors(R);
  // Alternate team hues so both sides stay readable across every variant.
  c.teams = [0, 1].map(t => {
    const color = take(cols);
    return {
      name: t === 0 ? compA : compB,
      color,
      f: [0, 1].map(() => {
        const st = [pick([-0.2, 0, 0.2]), pick([-0.1, 0, 0.1])];
        return {
          name: take(names) || pick(NAMES),
          color,
          type: pick(BALL_BRAWL_TYPES),
          emoji: pick(EMOJIS),
          size: 1 + st[1],
          speed: 1 - st[0],
          power: 1 + st[0],
          defense: 1,
        };
      }),
    };
  });
  c.arena = pick(BALL_BRAWL_ARENAS);
  c.style = pick(BALL_BRAWL_STYLES);
  c.bg = pick(['#241b4b', '#0f3b57', '#4a1942', '#123c2e', '#4b2313']);
  c.gravity = pick([600, 900, 1200]);
  c.bounce = pick([0.8, 0.9, 1]);
  return c;
}

// Effective match config for a SatisfyLoop settings object.
// `settings.ballBrawl` holds all Ball Brawl Studio controls; `settings.seed`
// drives per-video variation while keeping other scenes' settings untouched.
export function ballBrawlMatchConfig(settings = {}) {
  let cfg = mergeBallBrawlConfig(settings.ballBrawl);
  const seedNum = Number.parseInt(settings.seed, 10);
  const seed = Number.isFinite(seedNum) ? seedNum : Number(cfg.seed) || 1234;
  if (cfg.vary === 'on') cfg = variantBallBrawl(cfg, seed);
  else cfg.seed = seed | 0;
  const dur = Math.max(15, Math.min(120, Number(cfg.length) || 30));
  cfg.length = dur;
  return cfg;
}

export function ballBrawlMeta(settings = {}) {
  const cfg = ballBrawlMatchConfig(settings);
  const [a, b] = cfg.teams;
  const tag = ` (Fight ${cfg.seed})`;
  const title = `${a.name} vs ${b.name}: ${cfg.mode} Ball Brawl ${cfg.arena} 🏆 #Shorts`.slice(0, 100 - tag.length) + tag;
  const hook = settings.hookText?.trim() || `WHO WINS? ${a.name} vs ${b.name} 😄🥊`;
  const description = [
    `${a.name} vs ${b.name} in a ${cfg.mode} soft-ball brawl!`,
    `Arena: ${cfg.arena} · Winner style: ${cfg.style} · Seed: ${cfg.seed}`,
    'Squishy jelly balls, emoji hits, power-ups, points and a giant winner ball transformation.',
    'Every frame is generated live in code — no AI-generated video, no copyrighted audio.',
    'Just for fun and entertainment — never intended to hurt or offend anyone.',
    '#ballbrawl #softball #satisfying #shorts',
  ].join('\n');
  return { cfg, title, hook, description };
}
