import { bouncingBalls } from './BouncingBalls.js';
import { plinko } from './Plinko.js';
import { rotatingRings } from './RotatingRings.js';
import { dominoChain } from './DominoChain.js';
import { kineticSand } from './KineticSand.js';
import { gearPendulum } from './GearPendulum.js';
import { morphingShapes } from './MorphingShapes.js';
import { marbleRun } from './MarbleRun.js';
import { waterCascade } from './WaterCascade.js';
import { softBallBattle } from './SoftBallBattle.js';
import { ballBrawl } from './BallBrawl.js';
import { ballStory } from './BallStory.js';
import { ballRush } from './BallRush.js';
import { marbleRace } from './MarbleRace.js';
import { gravityWell } from './GravityWell.js';
import { TREND_VARIANTS } from './trendCatalog.js';
import { createTrendScene } from './TrendScene.js';
import { THREE_D_SCENES } from './ThreeDScenes.js';
import { VIRAL_SCENES } from './ViralScenes.js';
import { HYPER_SCENES } from './HyperScenes.js';
import { emojiTerritoryWar } from './EmojiTerritoryWar.js';

export const BASE_SCENES = [
  bouncingBalls,
  plinko,
  rotatingRings,
  dominoChain,
  kineticSand,
  gearPendulum,
  morphingShapes,
  marbleRun,
  waterCascade,
  softBallBattle,
  ballBrawl,
  ballStory,
  ballRush,
  marbleRace,
  gravityWell,
];

export const TREND_SCENES = TREND_VARIANTS.map(v => createTrendScene(v));

export const HYPER_SCENES_WITH_BATTLE = [...HYPER_SCENES, emojiTerritoryWar];

export const SCENES = [...BASE_SCENES, ...HYPER_SCENES_WITH_BATTLE, ...VIRAL_SCENES, ...THREE_D_SCENES, ...TREND_SCENES];
export { THREE_D_SCENES, VIRAL_SCENES, HYPER_SCENES_WITH_BATTLE as HYPER_SCENES };

export const SCENE_MAP = Object.fromEntries(SCENES.map(s => [s.id, s]));

export function getScene(id) {
  return SCENE_MAP[id] || SCENES[0];
}
