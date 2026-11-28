const fs = require('fs');
const path = 'src/scenes/trendCatalog.js';

const archetypes = [
  { id:'neonPulse', name:'Neon Pulse', family:'Neon', motion:'pulse', shape:'circle', vibe:'club glow' },
  { id:'glassRain', name:'Glass Rain', family:'Zen', motion:'fall', shape:'drop', vibe:'calm rain' },
  { id:'orbitBloom', name:'Orbit Bloom', family:'Cosmic', motion:'orbit', shape:'ring', vibe:'cosmic bloom' },
  { id:'cubeWave', name:'Cube Wave', family:'Geometric', motion:'wave', shape:'cube', vibe:'isometric wave' },
  { id:'ribbonFlow', name:'Ribbon Flow', family:'Fluid', motion:'flow', shape:'ribbon', vibe:'silky flow' },
  { id:'sparkBurst', name:'Spark Burst', family:'Hype', motion:'burst', shape:'spark', vibe:'firework pop' },
  { id:'gravityGrid', name:'Gravity Grid', family:'Tech', motion:'grid', shape:'dot', vibe:'digital gravity' },
  { id:'bubbleDrift', name:'Bubble Drift', family:'Soft', motion:'float', shape:'bubble', vibe:'floating bubbles' },
  { id:'laserSweep', name:'Laser Sweep', family:'Neon', motion:'sweep', shape:'line', vibe:'laser sweep' },
  { id:'petalSpin', name:'Petal Spin', family:'Organic', motion:'spin', shape:'petal', vibe:'floral spin' },
  { id:'pixelCascade', name:'Pixel Cascade', family:'Retro', motion:'cascade', shape:'pixel', vibe:'retro cascade' },
  { id:'magnetDance', name:'Magnet Dance', family:'Physics', motion:'attract', shape:'orb', vibe:'magnetic dance' },
];
const moods = ['Chill','Hype','Dreamy','Dark','Candy','Minimal','Retro','Futuristic','Luxury','ASMR'];
const modifiers = ['Mirror','Echo','Bloom','Glitch','Velvet','Crystal','Turbo','Slowmo','Prism','Aurora'];
const palettes = [0,1,2,3,4,5,6,7];
const tempos = [72,80,90,100,110,120];
const scales = ['pentatonic','major','minor','dorian','lydian'];
const instruments = ['softBell','marimba','pluck','glass','kalimba','pad'];

const variants = [];
for (let i = 0; i < 1000; i++) {
  const a = archetypes[i % archetypes.length];
  const mood = moods[Math.floor(i / archetypes.length) % moods.length];
  const mod = modifiers[Math.floor(i / (archetypes.length * moods.length)) % modifiers.length];
  const pal = palettes[i % palettes.length];
  const bpm = tempos[i % tempos.length];
  const scale = scales[i % scales.length];
  const inst = instruments[i % instruments.length];
  const id = `trend_${String(i+1).padStart(4,'0')}`;
  const name = `${a.name} ${mod} ${mood} #${i+1}`;
  variants.push({ id, name, archetype:a.id, family:a.family, motion:a.motion, shape:a.shape, vibe:a.vibe, mood, modifier:mod, palette:pal, bpm, scale, instrument:inst });
}
const header = `// Auto-compatible trend catalog: 1000 generated unique scene variants.\n// Each variant is a parameterized config consumed by TrendScene.\nexport const TREND_VARIANTS = ${JSON.stringify(variants)};\n\nexport const TREND_VARIANT_MAP = Object.fromEntries(TREND_VARIANTS.map(v => [v.id, v]));\n`;
fs.mkdirSync('src/scenes', { recursive: true });
fs.writeFileSync(path, header, 'utf8');
console.log('ok', variants.length);
