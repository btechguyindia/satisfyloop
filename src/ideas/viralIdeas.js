import { VIRAL_IDEA_ROWS } from './viralIdeasData.js';
import { HYPERDYNAMIC_IDEA_ROWS } from './hyperdynamicIdeasData.js';
import { BALL_BATTLE_IDEA_ROWS } from './ballBattleIdeasData.js';
import { createRng } from '../utils/rng.js';
import { IDEA_SCENE_MAP } from '../scenes/ViralScenes.js';

// Categories are ordered: the first matching rule wins.
const CATEGORY_DEFS = [
  { id: 'ball-battle', label: 'Soft Ball Battle', tags: ['soft ball battle', 'ball fight', 'team battle', '1v1', 'duo', 'tag team', 'emoji fight'], rules: [/\bball\b.*\b(?:fight|battle|brawl|smackdown|teams?|tag|duo|1\s*on\s*1|1v1)\b/i, /\b(?:fight|battle|brawl|smackdown|tag\s*team|1v1|1\s*on\s*1|duo)\b.*\bball/i, /first to \d+ points wins/i] },
  { id: 'hyperdynamic', label: 'Hyperdynamic Loops', tags: ['hyperdynamic', 'hyperdynamic loop', 'whip pan', 'zoom punch', 'fast loop', 'seamless loop'], rules: [/\bhyper(?:dynamic|-dynamic)?\b/i, /whip\s*-?\s*pan/i, /zoom\s*punch/i, /\bfast(?:er)?\s*loop\b/i, /\bspeed\s*loop\b/i, /\brapid\s*loop\b/i, /\brapid\s*fire\b/i, /\bchaos\s*loop\b/i, /\bfrantic\b/i, /\bevery loop hits harder\b/i] },
  { id: 'soft-body', label: '0% vs 100% / Soft Body', tags: ['0% vs 100%', 'soft body', 'softbody simulation', 'satisfying simulation'], rules: [/0\s*%|0,1 kg/i, /soft\s*-?\s*body|softness/i, /soft (sphere|capsule|cylinder|bar|torus|petal|spike|donut|two)/i] },
  { id: 'guessing', label: 'Guess the Song', tags: ['guess the song', 'guessthesong', 'recognize the song', 'name that tune', 'marble music'], rules: [/guess|recogni[sz]e|heard this song|name it|name that|do you know this song|which song/i] },
  { id: 'metronome', label: 'Metronome & Sync', tags: ['metronomes', 'sync', 'coupled oscillators', 'physics simulation', 'satisfying'], rules: [/metronome|sync|each one plays a note/i] },
  { id: 'race', label: 'Race & Escape', tags: ['marble race', 'square race', 'which one wins', 'satisfying race', 'oddlysatisfying'], rules: [/\brace\b|outrun|which .* (last|escape|win)|watch out for the winner|can .* escape/i] },
  { id: 'multiply', label: 'Multiply & Split', tags: ['multiplying balls', 'splits into 3', 'chain reaction', 'satisfying simulation', 'oddlysatisfying'], rules: [/split|multiply|turns? into \d|becomes \d|flips itself into|x2|takes \d+|clones? every/i] },
  { id: 'marble-music', label: 'Marble Music', tags: ['marblemusic', 'marble music', 'bouncing balls', 'piano music', 'relaxing music', 'asmr'], rules: [/marble|xylophone|piano|melod|song|notes?|ringtone|midi|instrument|music|birthday|despacito|macdonald|twinkle/i] },
  { id: 'loop', label: 'Endless Loop', tags: ['satisfying loop', 'endless loop', 'infinite loop', 'oddlysatisfying', 'asmr'], rules: [/loop|endless|infinite|infinity|again|rebuild|rewind/i] },
  { id: 'geometry', label: 'Geometry & Patterns', tags: ['satisfying pattern', 'tetris', 'rubiks cube', 'geometry', 'pixel art', 'oddlysatisfying'], rules: [/tetris|rubik|cube|triangle|square|geometry|math|algorithm|pixel|dice|pattern|hexagon|coin speed/i] },
  { id: 'drop', label: 'Drops & Destruction', tags: ['bouncing ball', 'ball drop', 'satisfying', 'physics simulation', 'glass', 'asmr'], rules: [/drop|fall|crush|smash|shatter|break|demolish|destroy|impact|hit|piano|ball|table|bowl|tower/i] },
  { id: 'sound', label: 'Sound & Resonance', tags: ['asmr', 'rolling sounds', 'resonance', 'satisfying sounds', 'relaxing'], rules: [/sound|asmr|resonance|tonal|melod|rhythm|note/i] },
];

const FALLBACK = { id: 'satisfying', label: 'Oddly Satisfying', tags: ['oddly satisfying', 'satisfying', 'satisfying simulation', 'asmr'], rules: [] };

function parseCount(value) {
  if (!value) return 0;
  const m = String(value).replace(/,/g, '').match(/([\d.]+)\s*([KM]?)/i);
  if (!m) return 0;
  const n = Number(m[1]) || 0;
  const mult = /k/i.test(m[2]) ? 1e3 : /m/i.test(m[2]) ? 1e6 : 1;
  return n * mult;
}

function categorize(title) {
  for (const def of CATEGORY_DEFS) {
    if (def.rules.some(re => re.test(title))) return def;
  }
  return FALLBACK;
}

function ageInDays(age) {
  const m = String(age || '').match(/(\d+)\s+(day|week|month|year)/i);
  if (!m) return 999;
  const n = Number(m[1]) || 0;
  return n * ({ day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()] || 1);
}

export const VIRAL_IDEAS = [...VIRAL_IDEA_ROWS, ...HYPERDYNAMIC_IDEA_ROWS, ...BALL_BATTLE_IDEA_ROWS].map((row, i) => {
  const cat = categorize(row.title);
  const views = parseCount(row.views);
  const subs = parseCount(row.subs);
  const mult = parseCount(row.multiplier) || 1;
  const heat = Math.round(
    Math.log10(views + 1) * 30 +
    Math.log10(mult + 1) * 30 +
    Math.log10(subs + 1) * 20 +
    Math.max(0, 12 - ageInDays(row.age) / 10)
  );
  return {
    ...row,
    rank: i + 1,
    category: cat.id,
    categoryLabel: cat.label,
    categoryTags: cat.tags,
    viewsNum: views,
    subsNum: subs,
    multNum: mult,
    ageDays: ageInDays(row.age),
    heat,
  };
});

export const VIRAL_IDEA_MAP = Object.fromEntries(VIRAL_IDEAS.map(idea => [idea.id, idea]));
export const VIRAL_CATEGORIES = [
  { id: 'All', label: 'All ideas' },
  ...CATEGORY_DEFS.map(c => ({ id: c.id, label: c.label })),
  { id: FALLBACK.id, label: FALLBACK.label },
];

// Weighted pick: sample a few candidates and keep the "hottest" one.
// Deterministic when a seeded rng is supplied.
export function pickViralIdea(rng = Math.random, category = 'All', samples = 5) {
  const pool = category === 'All' ? VIRAL_IDEAS : VIRAL_IDEAS.filter(i => i.category === category);
  if (!pool.length) return VIRAL_IDEAS[0];
  let best = null;
  const n = Math.max(1, Math.min(samples, pool.length));
  for (let i = 0; i < n; i++) {
    const candidate = pool[Math.floor(rng() * pool.length)] || pool[0];
    if (!best || candidate.heat > best.heat) best = candidate;
  }
  return best;
}

export function resolveIdea(ideaId, seed = '', category = 'All') {
  if (ideaId && ideaId !== 'auto' && VIRAL_IDEA_MAP[ideaId]) return VIRAL_IDEA_MAP[ideaId];
  return pickViralIdea(createRng(`idea|${seed}|${category}`), category);
}

// Pick an animated scene that visually matches the chosen idea's format.
// Prefer the purpose-built viral scenes so the hook and the animation agree.
export function sceneForIdea(idea, seed = '') {
  if (idea?.id === 'hyper_emoji_territory_war') return 'emojiTerritoryWar';
  const ids = IDEA_SCENE_MAP[idea.category] || IDEA_SCENE_MAP.satisfying;
  const viralIds = ids.filter(id => String(id).startsWith('viral'));
  const fastIds = ids.filter(id => ['emojiTerritoryWar', 'hyperVortex', 'turboRibbon', 'machMosaic', 'warpTunnel'].includes(id));
  const rng = createRng(`scene|${seed}|${idea.id}`);
  if (fastIds.length && rng.chance(0.7)) return rng.pick(fastIds);
  return (viralIds.length && rng.chance(0.82)) ? rng.pick(viralIds) : rng.pick(ids);
}

const TITLE_TEMPLATES = {
  'ball-battle': [
    'Soft Ball Battle: 1v1 → Duo → Tag Team 😄🥊 #Shorts',
    'Smiling Ball Teams Fight for 5 Points 🏆 | Oddly Satisfying',
    'Emoji Brawl: Soft Balls vs Soft Balls 💥😆 #Shorts',
    'Tag Team Ball Fight & Trophy Win Animation 🏅✨',
  ],
  hyperdynamic: [
    'HYPERDYNAMIC LOOP — Whip Pan, Freeze, Payoff 🔥 #Shorts',
    'A {scene} Loop That Never Sits Still ⚡ #Satisfying',
    'Fast Loop. Hard Hits. Clean Repeat. 🌀 #Shorts',
    'Zoom Punch Chain Reaction — Watch It Reset 🎯',
  ],
  'soft-body': [
    '0% vs 100% Soft Body Sphere Drop 😳 #Satisfying #Shorts',
    '0% → 100% Softness: Which Shape Survives? 👀',
    'Soft vs Hard: The Most Satisfying Drop You’ll See 🫧',
    '0% vs 100% {scene} Soft Body Simulation',
  ],
  guessing: [
    'Guess the Song Before the Last Ball Drops 🎵 #Shorts',
    'Can You Name This Melody? {count} Balls Play It 🎶',
    'You’ll Recognize This Melody in 3 Seconds 🎵 #Shorts',
    'Which Song Are the Balls Playing? 🎧 #Shorts',
  ],
  metronome: [
    'I Kicked {count} Synced Metronomes. Then This Happened 🤯',
    'One Leader, 99 Followers: Watch Them Lock In ⏱️',
    'Do These Clocks Fall Into Sync? ⏱️ #Shorts',
    '{count} Metronomes, Each One Plays a Note 🎶',
  ],
  race: [
    'Which Ball Will Escape? 😱 #Satisfying #Shorts',
    'Square Race 🟥🟦🟨🟩 — Only One Survives',
    'Watch Out for the Winner 🏆 #OddlySatisfying',
    'Can They All Reach the Centre? 🤯 #Shorts',
  ],
  multiply: [
    'Every Ball It Hits Splits Into 3 🔨 #Satisfying',
    'Watch the Mosaic Wave Take Over 🤯 #Simulation',
    'It Splits Into 4 Every Time It Fills 🟠',
    'Balls Multiply Until the Screen Is Full 🌈 #Shorts',
  ],
  'marble-music': [
    '{count} Marbles Playing a Melody 🎵 #MarbleMusic',
    'Wait for the Last Marble… 🎶 #OddlySatisfying',
    'Every Impact Plays the Next Note 🎹 #Shorts',
    'The Most Soothing Marble Music You’ll Hear Today 🟡',
  ],
  loop: [
    'The Most Satisfying Loop You’ll See Today ♾️ #Shorts',
    '{scene} — Oddly Satisfying ✨',
    'A Loop So Smooth It Feels Illegal 😍 #Shorts',
    'Perfect Loop, Zero Glitches 🌀 #Satisfying',
  ],
  geometry: [
    'Will the Cubes Reach the Centre? 🧊 #Shorts',
    'Tetris Trick You Have to See to Believe 🟩🟦',
    'Pattern Filling Chaos — Wait for the Final Tile 🤯',
    'Satisfying Geometry You Can’t Stop Watching 🟥',
  ],
  drop: [
    'The Most Satisfying {palette} Sphere Drop 💥 #Shorts',
    'Will the Ball Break Through? 😱 #PhysicsSimulation',
    'Ball Drops Through {count} Layers — Wait for It 🟠',
    'Thick Glass vs Steel Ball 💎 #OddlySatisfying',
  ],
  sound: [
    'Tiny Collisions, Big Sound 🎶 #RollingSounds',
    'These Sounds Are Oddly Satisfying 🎧 #ASMR',
    'Every Hit Plays a Different Note 🪵 #Shorts',
    'The Sound of Perfect Timing ✨ #Satisfying',
  ],
  satisfying: [
    'Tiny Motions, Giant Satisfaction 🧠 #Shorts',
    'Keep Your Eyes on the Ball 👀 #Shorts',
    'I Could Watch This All Day 😍 #Satisfying',
    'Your Brain Will Not Let You Look Away 👀 #Shorts',
  ],
};

export function ideaTitle(idea, settings = {}, num = 1, rng) {
  const r = typeof rng === 'function'
    ? rng
    : createRng(`${idea.id}|${settings.seed || ''}|${num}`);
  const templates = TITLE_TEMPLATES[idea.category] || TITLE_TEMPLATES.satisfying;
  let title = r.pick(templates);
  const map = {
    count: Math.max(6, Math.round(settings.count || 24)),
    scene: settings.sceneName || 'Simulation',
    scale: settings.scaleName || 'pentatonic',
    palette: settings.paletteName || 'Rainbow',
    num: Math.max(1, Number(num) || 1),
  };
  for (const [key, value] of Object.entries(map)) {
    title = title.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value));
  }
  if (settings.isShort && !/#shorts/i.test(title)) title += ' #Shorts';
  return title.slice(0, 100);
}

const HOOK_TEMPLATES = {
  'ball-battle': ['POINT RACE! 😄🥊', 'WHO GETS THE TROPHY? 🏆', 'TAG TEAM SWAP 🔄', 'FIRST TO 5 WINS 💯'],
  hyperdynamic: ['HYPER LOOP ⚡', 'DON’T BLINK 👀', 'WHIP. FREEZE. HIT.', 'WATCH IT RESET 🔁'],
  'soft-body': ['WAIT FOR 100%…', '0% VS 100% 👀', 'WHICH ONE SURVIVES?'],
  guessing: ['GUESS THE SONG 🎵', 'NAME THAT MELODY', 'YOU’LL KNOW IT IN 3 SECONDS'],
  metronome: ['WATCH THEM SYNC ⏱️', 'ONE BEAT. THEN CHAOS.', 'CAN THEY LOCK IN?'],
  race: ['WHICH ONE WINS? 🏁', 'ONLY ONE ESCAPES', 'DON’T BLINK 👀'],
  multiply: ['EVERY HIT MULTIPLIES', 'WATCH IT SPREAD 🌱', 'IT KEEPS GOING…'],
  'marble-music': ['WAIT FOR THE LAST NOTE 🎶', 'EVERY HIT = A NOTE', 'LISTEN TO THE LOOP 🎵'],
  loop: ['PERFECT LOOP ♾️', 'WATCH IT TWICE…', 'NO CUTS. NO GLITCHES.'],
  geometry: ['WAIT FOR THE LAST TILE', 'PATTERN INCOMING 🧩', 'WATCH IT FILL 🟦'],
  drop: ['WAIT FOR THE IMPACT 💥', 'WILL IT BREAK?', 'THE LAST DROP…'],
  sound: ['SOUND ON 🎧', 'THESE HITS ARE SATISFYING', 'LISTEN CLOSELY…'],
  satisfying: ['WAIT FOR THE ENDING…', 'YOU WON’T LOOK AWAY 👀', 'ODDLY SATISFYING ✨'],
};

export function ideaHook(idea, settings = {}, num = 1) {
  const custom = String(settings.hookText || '').trim();
  if (custom) return custom.slice(0, 90);
  if (settings.hookEnabled === false) return '';
  const r = createRng(`${idea?.id || 'satisfying'}|hook|${settings.seed || ''}|${num}`);
  const templates = HOOK_TEMPLATES[idea?.category] || HOOK_TEMPLATES.satisfying;
  return r.pick(templates);
}

export function ideaTags(idea, baseTags = []) {
  const extra = [
    ...(idea.categoryTags || []),
    ...((idea.title.match(/#[\w]+/g) || []).map(t => t.replace('#', '').toLowerCase())),
  ];
  return Array.from(new Set([...baseTags, ...extra].filter(Boolean))).slice(0, 25);
}

export function ideaDescription(idea, settings = {}) {
  const lines = [
    `A fresh take on the trending ${idea.categoryLabel.toLowerCase()} format.`,
    '',
    'Every frame is generated live in code — no AI-generated video, no copyrighted audio.',
    '',
    `Scene: ${settings.sceneName || settings.scene || 'Simulation'}`,
    `Palette: ${settings.paletteName || 'Rainbow'}`,
    `Scale: ${settings.scaleName || 'pentatonic'}`,
    `Instrument: ${settings.instrument || 'softBell'}`,
    `BPM: ${settings.bpm || 90}`,
    `Seed: ${settings.seed || ''}`,
    '',
    'Made with SatisfyLoop.',
    settings.isShort ? '#Shorts #OddlySatisfying #Satisfying' : '#OddlySatisfying #Satisfying #ASMR',
  ];
  return lines.join('\n').slice(0, 5000);
}
