export const RESOLUTIONS = {
  '1080p': { label: '1080p Landscape (16:9)', width: 1920, height: 1080 },
  '4k': { label: '4K Landscape (16:9)', width: 3840, height: 2160 },
  'shorts': { label: 'Shorts Vertical (9:16)', width: 1080, height: 1920 },
};

export const DURATIONS = [
  { label: '15s', value: 15 },
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
  { label: '3 min', value: 180 },
  { label: '10 min', value: 600 },
];

export const INSTRUMENTS = ['softBell', 'marimba', 'pluck', 'glass', 'kalimba', 'pad', 'sparkle'];
export const TEMPOS = [60, 72, 80, 90, 100, 110, 120];

export function defaultSettings(seed) {
  return {
    seed: seed || 'satisfyloop',
    scene: 'bouncingBalls',
    palette: 0,
    resolution: 'shorts',
    duration: 30,
    speed: 1,
    gravity: 1,
    count: 24,
    size: 1,
    scale: 'pentatonic',
    root: 'C',
    instrument: 'softBell',
    bpm: 80,
    volume: 0.8,
    ambient: 0.35,
    asmr: 0.25,
    memeSound: 'none',
    memeLevel: 0.35,
    seamlessLoop: true,
    autoRecord: false,
  };
}
