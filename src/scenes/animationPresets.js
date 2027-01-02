import { BASE_SCENES, VIRAL_SCENES, THREE_D_SCENES, HYPER_SCENES } from './index.js';

const TREATMENTS = [
  { id: 'warm-studio', name: 'Warm Studio', palette: 4, speed: 0.82, gravity: 0.92, count: 18, size: 0.9 },
  { id: 'ocean-light', name: 'Ocean Light', palette: 1, speed: 0.74, gravity: 0.82, count: 22, size: 1.05 },
  { id: 'soft-sunrise', name: 'Soft Sunrise', palette: 0, speed: 0.9, gravity: 0.88, count: 16, size: 1.1 },
  { id: 'misty-morning', name: 'Misty Morning', palette: 5, speed: 0.68, gravity: 0.78, count: 20, size: 0.82 },
  { id: 'deep-dusk', name: 'Deep Dusk', palette: 3, speed: 0.96, gravity: 1.06, count: 26, size: 0.92 },
  { id: 'golden-hour', name: 'Golden Hour', palette: 7, speed: 0.8, gravity: 0.96, count: 24, size: 1.08 },
  { id: 'fresh-spring', name: 'Fresh Spring', palette: 2, speed: 1.02, gravity: 0.86, count: 28, size: 0.88 },
  { id: 'quiet-night', name: 'Quiet Night', palette: 1, speed: 0.62, gravity: 0.72, count: 14, size: 1.18 },
  { id: 'crystal-clear', name: 'Crystal Clear', palette: 5, speed: 1.08, gravity: 1.02, count: 32, size: 0.76 },
  { id: 'autumn-glow', name: 'Autumn Glow', palette: 4, speed: 0.88, gravity: 1.12, count: 30, size: 1.22 },
  { id: 'monochrome', name: 'Monochrome', palette: 7, speed: 0.72, gravity: 1.18, count: 12, size: 1.3 },
  { id: 'tropical-current', name: 'Tropical Current', palette: 2, speed: 1.18, gravity: 0.94, count: 36, size: 0.84 },
  { id: 'storm-light', name: 'Storm Light', palette: 3, speed: 1.28, gravity: 1.24, count: 34, size: 0.95 },
  { id: 'calm-tide', name: 'Calm Tide', palette: 1, speed: 0.7, gravity: 0.9, count: 20, size: 1.25 },
  { id: 'dream-haze', name: 'Dream Haze', palette: 6, speed: 0.76, gravity: 0.8, count: 26, size: 1.12 },
  { id: 'natural-contrast', name: 'Natural Contrast', palette: 4, speed: 1.12, gravity: 1.08, count: 22, size: 0.78 },
  { id: 'clear-daylight', name: 'Clear Daylight', palette: 1, speed: 1.04, gravity: 1.16, count: 30, size: 1.02 },
  { id: 'velvet-evening', name: 'Velvet Evening', palette: 0, speed: 0.66, gravity: 0.84, count: 16, size: 1.34 },
  { id: 'silver-rain', name: 'Silver Rain', palette: 5, speed: 1.22, gravity: 1.28, count: 38, size: 0.72 },
  { id: 'color-study', name: 'Color Study', palette: 6, speed: 1.16, gravity: 0.98, count: 32, size: 1.16 },
];

// High-speed, always-smooth treatments for the new hyper animation family.
const HYPER_TREATMENTS = [
  { id: 'hyper-velocity', name: 'Hyper Velocity', palette: 3, speed: 2.1, gravity: 1.0, count: 22, size: 0.92 },
  { id: 'turbo-silk', name: 'Turbo Silk', palette: 5, speed: 2.5, gravity: 0.9, count: 26, size: 1.05 },
  { id: 'mach-gloss', name: 'Mach Gloss', palette: 1, speed: 2.8, gravity: 1.1, count: 30, size: 0.85 },
  { id: 'warp-glide', name: 'Warp Glide', palette: 6, speed: 3.2, gravity: 1.0, count: 34, size: 1.0 },
  { id: 'liquid-lightning', name: 'Liquid Lightning', palette: 0, speed: 3.6, gravity: 1.05, count: 38, size: 0.9 },
  { id: 'sonic-bloom', name: 'Sonic Bloom', palette: 7, speed: 4.0, gravity: 0.95, count: 42, size: 1.12 },
];

const SUBJECT_SCENES = [...BASE_SCENES, ...VIRAL_SCENES, ...THREE_D_SCENES, ...HYPER_SCENES];

export const ANIMATION_SUBJECTS = SUBJECT_SCENES.map(scene => scene.name);
export const ANIMATION_SCENE_IDS = SUBJECT_SCENES.map(scene => scene.id);

function makePreset(scene, treatment, motionProfile = '') {
  return {
    id: `${scene.id}-${treatment.id}`,
    name: `${scene.name} — ${treatment.name}`,
    subject: scene.name,
    description: scene.description,
    settings: {
      scene: scene.id,
      seed: `animation-${scene.id}-${treatment.id}`,
      palette: treatment.palette,
      speed: treatment.speed,
      gravity: treatment.gravity,
      count: treatment.count,
      size: treatment.size,
      motionProfile,
    },
  };
}

export const ANIMATION_PRESETS = [
  ...SUBJECT_SCENES.flatMap(scene => TREATMENTS.map(t => makePreset(scene, t))),
  ...HYPER_SCENES.flatMap(scene => HYPER_TREATMENTS.map(t => makePreset(scene, t, 'hyper-rush'))),
];

export function findAnimationPreset(settings) {
  if (!settings) return null;
  return ANIMATION_PRESETS.find(preset =>
    preset.settings.scene === settings.scene
    && preset.settings.seed === settings.seed
  ) || null;
}
