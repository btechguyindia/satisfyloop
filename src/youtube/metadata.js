import { SCENE_MAP } from '../scenes/index.js';
import { PALETTES } from '../utils/palettes.js';
import { SCALES } from '../utils/scales.js';
import { ideaTitle, ideaTags, ideaDescription, ideaHook } from '../ideas/viralIdeas.js';

export function generateMetadata(settings, videoNumber = 1, idea = null) {
  const scene = SCENE_MAP[settings.scene];
  const palette = PALETTES[settings.palette % PALETTES.length];
  const scale = SCALES[settings.scale]?.name || settings.scale;
  const isShort = settings.resolution === 'shorts';
  const durationLabel = settings.duration >= 60 ? `${Math.round(settings.duration / 60)} min` : `${settings.duration}s`;
  const num = Math.max(1, Number(videoNumber) || 1);

  const ideaContext = {
    ...settings,
    sceneName: scene?.name || 'Simulation',
    paletteName: palette?.name || 'Rainbow',
    scaleName: scale,
    isShort,
    durationLabel,
  };
  if (idea) {
    const allTags = ideaTags(idea, [
      'oddly satisfying', 'satisfying video', 'physics simulation', 'asmr',
      'procedural animation', (scene?.name || 'satisfying').toLowerCase(),
      'no ai video', 'web audio', isShort ? 'shorts' : '',
    ]);
    const tags = [];
    let length = 0;
    for (const tag of allTags) {
      const add = tag.length + (tags.length ? 1 : 0);
      if (length + add > 480) break;
      tags.push(tag);
      length += add;
    }
    return {
      title: ideaTitle(idea, ideaContext, num),
      description: ideaDescription(idea, ideaContext),
      tags,
      hook: ideaHook(idea, ideaContext, num),
    };
  }

  const baseTitle = `${scene?.name || 'Satisfying'} #${num} - ${palette.name} ${scale} | Oddly Satisfying`;
  const title = isShort ? `${baseTitle} #Shorts` : baseTitle;

  const tags = [
    'oddly satisfying',
    'satisfying video',
    'satisfying loop',
    'asmr',
    'relaxing',
    'procedural animation',
    'physics simulation',
    'generative art',
    (scene?.name || 'satisfying').toLowerCase(),
    palette.name.toLowerCase(),
    `${scale.toLowerCase()} scale`,
    'no ai video',
    'web audio',
  ];
  if (isShort) tags.push('shorts', 'youtube shorts');

  const description = [
    `${scene?.name || 'Satisfying scene'} generated in real time with code — no AI-generated video, no copyrighted audio.`,
    '',
    `Scene: ${scene?.name || settings.scene}`,
    `Palette: ${palette.name}`,
    `Scale: ${scale} (${settings.root})`,
    `Instrument: ${settings.instrument}`,
    `BPM: ${settings.bpm}`,
    `Duration: ${durationLabel}`,
    `Seed: ${settings.seed}`,
    `Resolution: ${settings.resolution}`,
    '',
    'Every frame is rendered live from physics and procedural graphics. All audio is synthesized with the Web Audio API.',
    '',
    'Made with SatisfyLoop.',
    isShort ? '#Shorts #OddlySatisfying #Satisfying' : '#OddlySatisfying #Satisfying #ASMR'
  ].join('\n');

  return {
    title: title.slice(0, 100),
    description: description.slice(0, 5000),
    tags: tags.slice(0, 30),
    hook: ideaHook(null, ideaContext, num),
  };
}
