import { drawHookOverlay } from './overlay.js';

const scoreCanvases = new WeakMap();

export function captureThumbnail(canvas, type = 'image/png', quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function canvasToDataUrl(canvas, type = 'image/png', quality = 0.92) {
  return canvas.toDataURL(type, quality);
}

// Simple "interestingness" score: variance of luma samples.
export function frameScore(ctx, w, h) {
  try {
    const sampleW = 64, sampleH = 36;
    let sample = scoreCanvases.get(ctx);
    if (!sample) {
      const canvas = document.createElement('canvas');
      canvas.width = sampleW;
      canvas.height = sampleH;
      sample = { context: canvas.getContext('2d') };
      scoreCanvases.set(ctx, sample);
    }
    const t = sample.context;
    if (!t) return 0;
    t.drawImage(ctx.canvas, 0, 0, sampleW, sampleH);
    const data = t.getImageData(0, 0, sampleW, sampleH).data;
    let sum = 0, sum2 = 0, n = sampleW * sampleH;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum; sum2 += lum * lum;
    }
    const mean = sum / n;
    const variance = sum2 / n - mean * mean;
    return variance;
  } catch {
    return 0;
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

function drawCover(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawContain(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

// YouTube accepts custom thumbnails up to 50MB, but 1280x720 JPEG is a safe,
// universally accepted size. Vertical Shorts frames are fit over a blurred
// copy of themselves so nothing important is cropped away.
export async function makeYouTubeThumbnailDataUrl(sourceDataUrl, hook = '', width = 1280, height = 720) {
  const img = await loadImage(sourceDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#080a12';
  ctx.fillRect(0, 0, width, height);
  try {
    ctx.filter = 'blur(28px) brightness(0.55) saturate(1.15)';
    drawCover(ctx, img, 0, 0, width, height);
    ctx.filter = 'none';
  } catch {
    drawCover(ctx, img, 0, 0, width, height);
  }

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 36;
  drawContain(ctx, img, 0, 0, width, height);
  ctx.restore();

  drawHookOverlay(ctx, width, height, hook, 1);
  return canvas.toDataURL('image/jpeg', 0.9);
}

export function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;]+);base64,(.*)$/);
  if (!match) throw new Error('Invalid image data URL');
  const mime = match[1] || 'image/jpeg';
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function readImageFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });
}

export async function imageFileToThumbnailDataUrl(file, hook = '') {
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a JPG or PNG image.');
  const source = await readImageFileAsDataUrl(file);
  return makeYouTubeThumbnailDataUrl(source, hook);
}
