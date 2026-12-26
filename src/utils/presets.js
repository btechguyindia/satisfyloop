export const RESOLUTIONS = {
  '1080p': { label: '1080p Landscape (16:9)', width: 1920, height: 1080 },
  '4k': { label: '4K Landscape (16:9)', width: 3840, height: 2160 },
  'shorts': { label: 'Shorts Vertical (9:16)', width: 1080, height: 1920 },
};

export const DURATIONS = [
  { label: '15s', value: 15 },
  { label: '20s', value: 20 },
  { label: '25s', value: 25 },
  { label: '30s', value: 30 },
  { label: '45s', value: 45 },
  { label: '60s', value: 60 },
  { label: '3 min', value: 180 },
  { label: '10 min', value: 600 },
];

export const INSTRUMENTS = ['softBell', 'marimba', 'pluck', 'glass', 'kalimba', 'nostalgia', 'pad', 'sparkle'];

export const AUDIO_PRESETS = {
  nostalgia: {
    scale: 'major',
    root: 'F',
    instrument: 'nostalgia',
    bpm: 100,
    ambient: 0.42,
    asmr: 0.18,
    memeSound: 'none',
  },
};

export const TEMPOS = [60, 72, 80, 90, 100, 110, 120];

export function defaultSettings(seed) {
  return {
    seed: seed || 'satisfyloop',
    scene: 'waterCascade',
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
    backingLevel: 0.35,
    seamlessLoop: true,
    battleMode: 'auto',
    autoRecord: false,
    hookEnabled: true,
    hookText: '',
    frequencyEnabled: true,
    frequencyIndex: 9,
    frequencyAutoCycle: true,
    frequencyCycleSec: 15,
    frequencyOverlay: true,
  };
}
