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
    const tmp = document.createElement('canvas');
    tmp.width = sampleW; tmp.height = sampleH;
    const t = tmp.getContext('2d');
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
