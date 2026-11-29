// On-canvas text hooks. These are drawn into the canvas before capture so the
// text is present in the recorded video, not just in the page UI.

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
      continue;
    }
    lines.push(line);
    // Break very long single words instead of letting them overflow.
    if (ctx.measureText(word).width > maxWidth) {
      let chunk = '';
      for (const char of Array.from(word)) {
        if (ctx.measureText(chunk + char).width > maxWidth && chunk) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      line = chunk;
    } else {
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function drawHookOverlay(ctx, width, height, rawText, alpha = 1) {
  const text = String(rawText || '').trim();
  if (!text || alpha <= 0 || !ctx) return;
  const shortSide = Math.min(width, height);
  const fontSize = Math.max(26, Math.round(Math.min(width * 0.082, height * 0.078)));
  const lineHeight = Math.round(fontSize * 1.12);
  const pad = Math.max(14, Math.round(shortSide * 0.035));

  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));

  const scrim = ctx.createLinearGradient(0, 0, 0, height);
  scrim.addColorStop(0, 'rgba(4, 6, 12, 0.62)');
  scrim.addColorStop(0.42, 'rgba(4, 6, 12, 0.24)');
  scrim.addColorStop(1, 'rgba(4, 6, 12, 0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);

  ctx.font = `800 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapLines(ctx, text.toUpperCase(), width * 0.82);
  const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
  const boxW = Math.min(width * 0.92, widest + pad * 2.6);
  const boxH = lines.length * lineHeight + pad * 1.7;
  const x = (width - boxW) / 2;
  const y = Math.max(pad * 1.4, height * 0.1 - boxH * 0.12);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = pad * 1.2;
  ctx.shadowOffsetY = pad * 0.3;
  ctx.fillStyle = 'rgba(8, 10, 20, 0.74)';
  roundedRectPath(ctx, x, y, boxW, boxH, pad * 0.8);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = Math.max(1, shortSide * 0.002);
  roundedRectPath(ctx, x + 0.5, y + 0.5, boxW - 1, boxH - 1, pad * 0.8);
  ctx.stroke();

  const accent = ctx.createLinearGradient(x, y, x + boxW, y);
  accent.addColorStop(0, '#7cf7d0');
  accent.addColorStop(0.5, '#7db4ff');
  accent.addColorStop(1, '#ff8fd0');
  ctx.fillStyle = accent;
  roundedRectPath(ctx, x + pad * 0.35, y + pad * 0.45, Math.max(3, shortSide * 0.006), boxH - pad * 0.9, 4);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = pad * 0.5;
  lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, y + pad * 0.85 + lineHeight * (i + 0.5));
  });

  ctx.restore();
}

export function captureHookFrameDataUrl(source, hook, type = 'image/jpeg', quality = 0.92) {
  const w = source?.naturalWidth || source?.width || 1080;
  const h = source?.naturalHeight || source?.height || 1920;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d');
  ctx.drawImage(source, 0, 0, w, h);
  drawHookOverlay(ctx, w, h, hook, 1);
  return tmp.toDataURL(type, quality);
}
