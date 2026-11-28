// Lightweight pseudo-3D helpers for the canvas renderer. No WebGL required.

export function project(x, y, z, w, h, focal = 820) {
  const f = focal / Math.max(120, focal + z);
  return {
    x: w * 0.5 + x * f,
    y: h * 0.5 + y * f,
    scale: f,
    visible: f > 0.02,
  };
}

export function drawSphere(ctx, x, y, r, color, alpha = 1) {
  if (r <= 0.2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, color);
  g.addColorStop(1, 'rgba(0,0,0,0.88)');
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 1.1;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const CUBE_VERTS = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];
const CUBE_FACES = [
  [0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4],
  [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
];

export function drawCube(ctx, cx, cy, cz, size, rx, ry, color, w, h, alpha = 1) {
  const cosX = Math.cos(rx), sinX = Math.sin(rx);
  const cosY = Math.cos(ry), sinY = Math.sin(ry);
  const pts = CUBE_VERTS.map(([vx, vy, vz]) => {
    let y1 = vy * cosX - vz * sinX;
    let z1 = vy * sinX + vz * cosX;
    let x2 = vx * cosY + z1 * sinY;
    let z2 = -vx * sinY + z1 * cosY;
    return project(cx + x2 * size, cy + y1 * size, cz + z2 * size, w, h);
  });

  const faces = CUBE_FACES.map((idx, i) => ({
    idx,
    i,
    depth: idx.reduce((s, j) => s + (cz + CUBE_VERTS[j][2] * size), 0) / 4,
  })).sort((a, b) => b.depth - a.depth);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';
  for (const face of faces) {
    const shade = 0.16 + (face.i % 3) * 0.07;
    ctx.beginPath();
    face.idx.forEach((j, k) => {
      const p = pts[j];
      if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = typeof color === 'string' ? color : '#ffffff';
    ctx.globalAlpha = alpha * shade;
    ctx.fill();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawTunnelRing(ctx, cx, cy, radius, color, alpha = 1, width = 2) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius, radius * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawGridFloor(ctx, w, h, color, t = 0) {
  const horizon = h * 0.6;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1;

  const scroll = (t * 0.35) % 1;
  for (let i = 0; i < 16; i++) {
    const p = (i + scroll) / 16;
    const eased = p * p;
    const y = horizon + eased * (h - horizon);
    ctx.globalAlpha = 0.05 + eased * 0.2;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  ctx.globalAlpha = 0.16;
  for (let i = -10; i <= 10; i++) {
    const xBottom = w * 0.5 + i * (w / 10);
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 8, horizon);
    ctx.lineTo(xBottom, h);
    ctx.stroke();
  }
  ctx.restore();
}
