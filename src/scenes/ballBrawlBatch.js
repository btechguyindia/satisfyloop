// 50 distinct Ball Brawl Studio episodes for the dedicated series batch.
// Each item carries the complete Ball Brawl Studio settings snapshot so a
// resumed batch reproduces the exact teams, arena, style, mode and seed.
import { defaultSettings } from '../utils/presets.js';
import {
  BALL_BRAWL_MODES,
  BALL_BRAWL_ARENAS,
  BALL_BRAWL_STYLES,
  BALL_BRAWL_TYPES,
  makeBbRng,
  mergeBallBrawlConfig,
} from './ballBrawlConfig.js';

const TEAM_WORDS_A = ['Jelly', 'Gum', 'Turbo', 'Fizz', 'Mango', 'Comet', 'Pickle', 'Bubble', 'Waffle', 'Soda', 'Pudding', 'Marshmallow'];
const TEAM_WORDS_B = ['Jets', 'Giants', 'Rockets', 'Squad', 'Bandits', 'Wizards', 'Comets', 'Crew', 'Bouncers', 'Smashes', 'Heroes', 'Champs'];
const FIGHTER_NAMES = ['Pip', 'Mochi', 'Zed', 'Bloop', 'Nix', 'Tofu', 'Bean', 'Dash', 'Rex', 'Kiki', 'Momo', 'Mochi', 'Sprout', 'Puff', 'Goo', 'Jellybean'];
const COLORS = ['#ff5d8f', '#3bceac', '#ff9f1c', '#4d96ff', '#b76cfd', '#ffd23f', '#ff595e', '#8ac926'];
const EMOJIS = ['🍓', '🍑', '🥝', '🫐', '🍋', '🥑', '🍩', '🌶️', '🍉', '🍒', '🥥', '🍊'];
const BACKGROUNDS = ['#241b4b', '#0f3b57', '#4a1942', '#123c2e', '#4b2313', '#1b2a5b'];
const HOOKS = ['Who will win? 👀', 'Pick your team! 😄', 'Watch to the end! 🏆', 'Smash to the finish! 🥊', 'Comment your pick! 💥'];
const CTAS = ['Who should fight next? Comment!', 'Did your pick win? Tell us!', 'More bouncy battles soon!', 'Subscribe for more brawls!'];
const STORYLINES = [
  (a, b) => ({ name: 'Rivalry Rematch', hook: `${a} vs ${b}: the rivalry is BACK! 🔥`, line: `After a heated rivalry, ${a} and ${b} collide again for bragging rights.` }),
  (a, b) => ({ name: 'Underdog Rise', hook: `Can ${b} shock ${a}? 😱`, line: `${b} enters as the underdog, but one perfect hit can flip the whole match.` }),
  (a, b) => ({ name: 'Championship Final', hook: `${a} vs ${b} — GRAND FINAL! 🏆`, line: `This is the championship final: ${a} and ${b} fight for the crown.` }),
  (a, b) => ({ name: 'Revenge Match', hook: `${b} wants REVENGE on ${a}! 💥`, line: `${b} is back for revenge after the last showdown with ${a}.` }),
  (a, b) => ({ name: 'Unbeaten Streak', hook: `Can anyone stop ${a}? 👑`, line: `${a} brings an unbeaten streak, while ${b} plans the upset of the season.` }),
  (a, b) => ({ name: 'Mystery Power-Up', hook: `Power-ups decide it! ⚡`, line: `With wild power-ups in play, ${a} and ${b} battle in a chaos-filled grudge match.` }),
  (a, b) => ({ name: 'Last Ball Standing', hook: `Only ONE team survives! 😤`, line: `No excuses, no mercy: ${a} and ${b} fight until one side owns the arena.` }),
  (a, b) => ({ name: 'Friend Turned Rival', hook: `Friends turned rivals! 😳`, line: `Former allies ${a} and ${b} finally settle the score in the brawl arena.` }),
];

export const BALL_BRAWL_EPISODE_COUNT = 400;

export function buildBallBrawlEpisode(index) {
  const i = Math.max(0, index | 0);
  // Fresh seed range for the corrected 50s fight + 10s winner format.
  const seed = 110000 + i * 17;
  const R = makeBbRng(seed * 31 + 7);
  const pick = arr => arr[(R() * arr.length) | 0];
  const take = arr => arr.splice((R() * arr.length) | 0, 1)[0];
  const names = [...FIGHTER_NAMES];
  const colors = [...COLORS];
  const teamHues = [take(colors), take(colors)];

  const teamA = `${TEAM_WORDS_A[(i + 5) % TEAM_WORDS_A.length]} ${TEAM_WORDS_B[(i * 3) % TEAM_WORDS_B.length]}`;
  const teamB = `${TEAM_WORDS_A[(i + 9) % TEAM_WORDS_A.length]} ${TEAM_WORDS_B[(i * 3 + 4) % TEAM_WORDS_B.length]}`;
  const story = STORYLINES[i % STORYLINES.length](teamA, teamB);
  const mode = BALL_BRAWL_MODES[i % BALL_BRAWL_MODES.length];
  const arena = BALL_BRAWL_ARENAS[(R() * BALL_BRAWL_ARENAS.length) | 0];
  const style = BALL_BRAWL_STYLES[(R() * BALL_BRAWL_STYLES.length) | 0];

  const cfg = mergeBallBrawlConfig({
    mode,
    best: i % 7 === 0 ? 2 : 1,
    // Fully randomized style, arena, palette and physics from each episode's seed.
    arena,
    style,
    seed,
    speed: +(0.85 + R() * 0.45).toFixed(2),
    gravity: [600, 750, 900, 1050, 1200][(R() * 5) | 0],
    bounce: [0.8, 0.88, 0.95, 1][(R() * 4) | 0],
    wobble: +(0.7 + R() * 0.9).toFixed(2),
    particles: +(0.7 + R() * 0.9).toFixed(2),
    zoom: +(0.94 + R() * 0.16).toFixed(2),
    bg: BACKGROUNDS[(R() * BACKGROUNDS.length) | 0],
    music: +(0.15 + R() * 0.4).toFixed(2),
    sfx: +(0.45 + R() * 0.5).toFixed(2),
    countdown: 2,
    length: 12,
    tag: 5 + ((R() * 5) | 0),
    format: '9:16',
    fps: 60,
    vary: 'off',
    events: 'on',
    endcard: R() < 0.75 ? 'on' : 'off',
    smooth: 'on',
    hook: story.hook,
    cta: CTAS[i % CTAS.length],
    teams: [0, 1].map(t => ({
      name: t === 0 ? teamA : teamB,
      color: teamHues[t],
      f: [0, 1].map(k => ({
        name: take(names) || pick(FIGHTER_NAMES),
        color: teamHues[t],
        type: BALL_BRAWL_TYPES[(i + t * 3 + k * 2) % BALL_BRAWL_TYPES.length],
        emoji: pick(EMOJIS),
        size: +(0.9 + R() * 0.25).toFixed(2),
        speed: +(0.9 + R() * 0.3).toFixed(2),
        power: +(0.9 + R() * 0.3).toFixed(2),
        defense: +(0.9 + R() * 0.2).toFixed(2),
      })),
    })),
  });

  return {
    ...defaultSettings(String(seed)),
    scene: 'ballBrawl',
    ballBrawlSeries: true,
    ballBrawlEpisode: i + 1,
    presetId: `ballBrawlFinal-ep-${String(i + 1).padStart(2, '0')}`,
    presetName: `Ball Brawl Story #${i + 1}: ${story.name} — ${cfg.mode} ${cfg.arena}`,
    storyline: story.line,
    ballBrawl: cfg,
    resolution: 'shorts',
    duration: 60,
    motionProfile: '',
    hookText: cfg.hook,
  };
}

export const BALL_BRAWL_BATCH_ITEMS = Array.from({ length: BALL_BRAWL_EPISODE_COUNT }, (_, i) => buildBallBrawlEpisode(i));

export function ballBrawlBatchItemKey(item) {
  if (item?.ballBrawlSeries || item?.scene === 'ballBrawl') return `ballBrawl|${item.seed}`;
  return `${item.scene}|${item.palette}|${item.seed}`;
}

export function batchBallBrawlSettings(item) {
  return item?.ballBrawl ? { ...item } : {};
}
