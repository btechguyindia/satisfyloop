// Lightweight deterministic 2D physics helpers.
// Not a full engine - scenes use these primitives with fixed dt.

export const Vec = {
  add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
  sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
  mul: (a, s) => ({ x: a.x * s, y: a.y * s }),
  len: (a) => Math.hypot(a.x, a.y),
  norm: (a) => {
    const l = Math.hypot(a.x, a.y) || 1;
    return { x: a.x / l, y: a.y / l };
  },
  dot: (a, b) => a.x * b.x + a.y * b.y,
  dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
};

export function createBall({ x, y, vx = 0, vy = 0, r = 10, mass, restitution = 0.92, color = '#fff', fixed = false }) {
  const m = mass ?? r * r * 0.05;
  return { x, y, vx, vy, r, mass: m, invMass: fixed ? 0 : 1 / m, restitution, color, fixed, trail: [] };
}

export function integrateBall(b, gravity, dt, damping = 0.999) {
  if (b.fixed) return;
  b.vy += gravity * dt;
  b.vx *= damping;
  b.vy *= damping;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

export function resolveCircleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let dist = Math.hypot(dx, dy);
  const minDist = a.r + b.r;
  if (dist >= minDist || dist === 0) return null;
  if (dist === 0) dist = 0.001;
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;
  const invSum = a.invMass + b.invMass;
  if (invSum === 0) return null;
  a.x -= nx * overlap * (a.invMass / invSum);
  a.y -= ny * overlap * (a.invMass / invSum);
  b.x += nx * overlap * (b.invMass / invSum);
  b.y += ny * overlap * (b.invMass / invSum);
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) return { nx, ny, impulse: 0, speed: 0 };
  const e = Math.min(a.restitution, b.restitution);
  let j = -(1 + e) * velAlongNormal;
  j /= invSum;
  const ix = j * nx;
  const iy = j * ny;
  a.vx -= ix * a.invMass;
  a.vy -= iy * a.invMass;
  b.vx += ix * b.invMass;
  b.vy += iy * b.invMass;
  return { nx, ny, impulse: Math.abs(j), speed: Math.abs(velAlongNormal) };
}

export function resolveCircleBounds(b, bounds, restitution = b.restitution) {
  const events = [];
  if (b.x - b.r < bounds.left) {
    b.x = bounds.left + b.r;
    if (b.vx < 0) { b.vx = -b.vx * restitution; events.push({ speed: Math.abs(b.vx), nx: 1, ny: 0 }); }
  }
  if (b.x + b.r > bounds.right) {
    b.x = bounds.right - b.r;
    if (b.vx > 0) { b.vx = -b.vx * restitution; events.push({ speed: Math.abs(b.vx), nx: -1, ny: 0 }); }
  }
  if (b.y - b.r < bounds.top) {
    b.y = bounds.top + b.r;
    if (b.vy < 0) { b.vy = -b.vy * restitution; events.push({ speed: Math.abs(b.vy), nx: 0, ny: 1 }); }
  }
  if (b.y + b.r > bounds.bottom) {
    b.y = bounds.bottom - b.r;
    if (b.vy > 0) { b.vy = -b.vy * restitution; events.push({ speed: Math.abs(b.vy), nx: 0, ny: -1 }); }
  }
  return events;
}

export function resolveCircleStaticCircle(ball, peg) {
  const dx = ball.x - peg.x;
  const dy = ball.y - peg.y;
  const dist = Math.hypot(dx, dy);
  const minDist = ball.r + peg.r;
  if (dist >= minDist || dist === 0) return null;
  const nx = dx / (dist || 1);
  const ny = dy / (dist || 1);
  ball.x = peg.x + nx * minDist;
  ball.y = peg.y + ny * minDist;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const e = Math.min(ball.restitution, peg.restitution ?? 0.9);
    ball.vx -= (1 + e) * vn * nx;
    ball.vy -= (1 + e) * vn * ny;
    return { speed: Math.abs(vn), nx, ny };
  }
  return { speed: 0, nx, ny };
}

export function resolveCircleLine(ball, p1, p2, restitution = 0.9) {
  // Closest point on segment
  const vx = p2.x - p1.x, vy = p2.y - p1.y;
  const wx = ball.x - p1.x, wy = ball.y - p1.y;
  const len2 = vx * vx + vy * vy || 1;
  let t = (wx * vx + wy * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = p1.x + vx * t;
  const cy = p1.y + vy * t;
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist >= ball.r || dist === 0) return null;
  const nx = dx / (dist || 1);
  const ny = dy / (dist || 1);
  ball.x = cx + nx * ball.r;
  ball.y = cy + ny * ball.r;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + restitution) * vn * nx;
    ball.vy -= (1 + restitution) * vn * ny;
    return { speed: Math.abs(vn), nx, ny, t };
  }
  return null;
}
