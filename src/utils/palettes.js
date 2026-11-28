export const PALETTES = [
  { name: 'Sunset Sorbet', bg: '#120c1f', colors: ['#ff6b6b', '#ffa94d', '#ffd43b', '#f06595', '#845ef7'] },
  { name: 'Ocean Glass', bg: '#071821', colors: ['#66d9e8', '#22b8cf', '#4dabf7', '#748ffc', '#a5d8ff'] },
  { name: 'Mint Cream', bg: '#0b1612', colors: ['#63e6be', '#38d9a9', '#20c997', '#96f2d7', '#b2f2bb'] },
  { name: 'Neon Dusk', bg: '#0d0618', colors: ['#ff2fb3', '#8a5cff', '#39d0ff', '#67ff9a', '#ffe66d'] },
  { name: 'Warm Clay', bg: '#18110d', colors: ['#e07a5f', '#f2cc8f', '#f4a261', '#d4a373', '#81b29a'] },
  { name: 'Aurora', bg: '#06131a', colors: ['#7ae7c7', '#5ec2ff', '#a78bfa', '#f9a8d4', '#fde68a'] },
  { name: 'Candy Pop', bg: '#140b1a', colors: ['#ff8fab', '#ffc2d1', '#bde0fe', '#a2d2ff', '#cdb4db'] },
  { name: 'Mono Gold', bg: '#111111', colors: ['#fff3bf', '#ffd43b', '#fab005', '#f08c00', '#ffe066'] },
];

export function getPalette(index, rng) {
  if (typeof index === 'number' && index >= 0) return PALETTES[index % PALETTES.length];
  return rng ? rng.pick(PALETTES) : PALETTES[0];
}
