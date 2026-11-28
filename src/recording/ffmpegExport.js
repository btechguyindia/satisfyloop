// Optional in-browser MP4 conversion using ffmpeg.wasm.
// Loaded on demand from CDN. If unavailable, caller should fall back to WebM.

let ffmpegInstance = null;
let loadPromise = null;

export async function loadFfmpeg(onProgress) {
  if (ffmpegInstance) return ffmpegInstance;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    // Dynamic import from CDN. Requires internet on first use.
    const baseURL = 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm';
    const utilBase = 'https://unpkg.com/@ffmpeg/util@0.12.1/dist/esm';
    const { FFmpeg } = await import(/* @vite-ignore */ `${baseURL}/ffmpeg.js`);
    const { toBlobURL } = await import(/* @vite-ignore */ `${utilBase}/index.js`);
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress }) => onProgress?.(Math.max(0, Math.min(1, progress || 0))));
    const coreURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    await ffmpeg.load({
      coreURL: await toBlobURL(`${coreURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${coreURL}/ffmpeg-core.wasm`, 'application/wasm'),
    });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();
  try {
    return await loadPromise;
  } catch (e) {
    loadPromise = null;
    throw e;
  }
}

export async function convertToMp4(webmBlob, onProgress) {
  const ffmpeg = await loadFfmpeg(onProgress);
  const inputName = 'input.webm';
  const outputName = 'output.mp4';
  const data = new Uint8Array(await webmBlob.arrayBuffer());
  await ffmpeg.writeFile(inputName, data);
  // Fast transcode; if codec incompatible this may fail, caller handles it.
  await ffmpeg.exec(['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k', '-movflags', 'faststart', outputName]);
  const out = await ffmpeg.readFile(outputName);
  try { await ffmpeg.deleteFile(inputName); } catch {}
  try { await ffmpeg.deleteFile(outputName); } catch {}
  return new Blob([out.buffer], { type: 'video/mp4' });
}
