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
    const { FFmpeg } = await import(/* @vite-ignore */ `${baseURL}/index.js`);
    const { toBlobURL } = await import(/* @vite-ignore */ `${utilBase}/index.js`);
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress }) => onProgress?.(Math.max(0, Math.min(1, progress || 0))));
    const coreURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    await ffmpeg.load({
      classWorkerURL: new URL('/ffmpeg-worker.js', location.href).href,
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

// Hard reset for a wedged/out-of-memory ffmpeg.wasm worker.
export function killFfmpeg() {
  try { ffmpegInstance?.terminate?.(); } catch {}
  try { ffmpegInstance?.worker?.terminate?.(); } catch {}
  ffmpegInstance = null;
  loadPromise = null;
}

export async function convertToMp4(webmBlob, onProgress) {
  const ffmpeg = await loadFfmpeg(onProgress);
  const inputName = 'input.webm';
  const outputName = 'output.mp4';
  let data = new Uint8Array(await webmBlob.arrayBuffer());
  await ffmpeg.writeFile(inputName, data);
  data = null;
  // Fast transcode; if codec incompatible this may fail, caller handles it.
  await ffmpeg.exec(['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k', '-movflags', 'faststart', outputName]);
  const out = await ffmpeg.readFile(outputName);
  try { await ffmpeg.deleteFile(inputName); } catch {}
  try { await ffmpeg.deleteFile(outputName); } catch {}
  return new Blob([out.buffer], { type: 'video/mp4' });
}

// Repairs WebM captured in a throttled/background tab by resampling it to a
// constant-frame-rate MP4. YouTube accepts this even when the source had
// only a handful of frames.
export async function repairToMp4(webmBlob, durationMs, onProgress) {
  const ffmpeg = await loadFfmpeg(onProgress);
  const inputName = 'sparse-input.webm';
  const outputName = 'repaired.mp4';
  const seconds = Math.max(1, Math.round((Number(durationMs) || 30_000) / 100) / 10);
  let data = new Uint8Array(await webmBlob.arrayBuffer());
  // Clear any leftover MEMFS files so a previous failed repair cannot exhaust
  // ffmpeg.wasm's in-memory filesystem (ErrnoError: FS error).
  try {
    const files = await ffmpeg.listDir('/');
    for (const f of files) {
      if (f?.name && f.name !== '.' && f.name !== '..') {
        try { await ffmpeg.deleteFile(f.name); } catch {}
      }
    }
  } catch {}
  await ffmpeg.writeFile(inputName, data);
  data = null;

  const run = async (vf) => {
    try { await ffmpeg.deleteFile(outputName); } catch {}
    await ffmpeg.exec([
      '-y', '-threads', '1', '-fflags', '+genpts',
      '-i', inputName,
      '-vf', vf,
      '-af', `apad,atrim=0:${seconds}`,
      '-t', String(seconds),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k',
      '-movflags', '+faststart',
      outputName,
    ]);
    const out = await ffmpeg.readFile(outputName);
    return new Blob([out.buffer], { type: 'video/mp4' });
  };

  try {
    try {
      // Decode/resample at 540x960 then upscale to 1080x1920: keeps ffmpeg.wasm
      // memory low enough for full 60s repairs without exhausting the tab.
      return await run(`fps=24,scale=540:960:force_original_aspect_ratio=decrease,pad=540:960:(ow-iw)/2:(oh-ih)/2,scale=1080:1920`);
    } catch (firstError) {
      // Lower-memory fallback if the primary MEMFS transcode failed.
      onProgress?.(0.1);
      return await run(`fps=15,scale=360:640:force_original_aspect_ratio=decrease,pad=360:640:(ow-iw)/2:(oh-ih)/2,scale=1080:1920`);
    }
  } finally {
    try { await ffmpeg.deleteFile(inputName); } catch {}
    try { await ffmpeg.deleteFile(outputName); } catch {}
  }
}
