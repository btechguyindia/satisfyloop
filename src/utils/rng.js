// Deterministic seeded PRNG (Mulberry32) + helpers.
// All randomness in scenes/audio must flow through this.

export function hashSeed(input) {
  const str = String(input ?? 'satisfyloop');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let t = hashSeed(seed) >>> 0;
  const next = () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (min, max) => Math.floor(next() * (max - min + 1)) + min;
  next.float = (min, max) => next() * (max - min) + min;
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.chance = (p = 0.5) => next() < p;
  next.shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  next.seed = hashSeed(seed);
  return next;
}

export function randomSeedString() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
