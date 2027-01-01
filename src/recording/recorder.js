// Canvas + WebAudio recording via MediaRecorder.
// Memory-safe: collects chunks via timeslice.

import { fixWebmDuration } from './webmDuration.js';

export function pickMimeType() {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return ''; // let browser choose
}

export class Recorder {
  constructor({ canvas, audioStream, fps = 60, videoBitsPerSecond }) {
    this.canvas = canvas;
    this.audioStream = audioStream; // MediaStream from AudioContext destination
    this.fps = fps;
    this.videoBitsPerSecond = videoBitsPerSecond;
    this.mediaRecorder = null;
    this.chunks = [];
    this.state = 'idle'; // idle | recording | stopped
    this.mimeType = '';
    this.startedAt = 0;
    this.durationMs = 0;
    this.videoWidth = 0;
    this.videoHeight = 0;
    this.onStop = null;
    this.onError = null;
  }

  start(timesliceMs = 1000) {
    if (!this.canvas) throw new Error('No canvas to record');
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder not supported in this browser');

    // Manual frame capture (0 fps) with explicit requestFrame() from the fixed
    // loop keeps exports smooth even when Chromium throttles requestAnimationFrame.
    const videoStream = this.canvas.captureStream(0);
    const videoTracks = videoStream.getVideoTracks();
    this.videoTrack = videoTracks[0] || null;
    const videoSettings = videoTracks[0]?.getSettings?.() || {};
    this.videoWidth = videoSettings.width || this.canvas.width;
    this.videoHeight = videoSettings.height || this.canvas.height;
    const tracks = [...videoTracks];
    if (this.audioStream) {
      for (const t of this.audioStream.getAudioTracks()) tracks.push(t);
    }
    const combined = new MediaStream(tracks);

    this.mimeType = pickMimeType();
    const pixels = (this.videoWidth || this.canvas.width || 1920) * (this.videoHeight || this.canvas.height || 1080);
    // High-quality defaults tuned for smooth 60fps exports (Shorts/1080p/4K).
    // 6 Mbps at 1080x1920 keeps a 60s Short around ~45MB so 50-video batches
    // stay within the browser's renderer memory limit.
    const videoBitsPerSecond =
      this.videoBitsPerSecond ??
      (pixels >= 3840 * 2160 ? 18_000_000 : pixels >= 1920 * 1080 ? 6_000_000 : 4_000_000);
    const audioBitsPerSecond = 192_000;
    const options = this.mimeType
      ? { mimeType: this.mimeType, videoBitsPerSecond, audioBitsPerSecond }
      : { videoBitsPerSecond, audioBitsPerSecond };
    try {
      this.mediaRecorder = new MediaRecorder(combined, options);
    } catch (e) {
      // fallback without options
      this.mediaRecorder = new MediaRecorder(combined);
      this.mimeType = this.mediaRecorder.mimeType || 'video/webm';
    }

    this.chunks = [];
    this.state = 'recording';
    this.startedAt = performance.now();

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.mediaRecorder.onerror = (e) => {
      this.state = 'idle';
      this.onError?.(e.error || e);
    };
    this.mediaRecorder.onstop = async () => {
      this.durationMs = performance.now() - this.startedAt;
      this.state = 'stopped';
      const rawBlob = new Blob(this.chunks, { type: this.mimeType || 'video/webm' });
      // Release chunk references for memory
      const chunks = this.chunks;
      this.chunks = [];
      let blob = rawBlob;
      try {
        if (blob.type.includes('webm')) blob = await fixWebmDuration(blob, this.durationMs);
      } catch (e) {
        console.warn('Could not patch WebM duration; uploading original blob.', e);
      }
      this.onStop?.({
        blob,
        rawBlob,
        mimeType: blob.type || this.mimeType || 'video/webm',
        durationMs: this.durationMs,
        videoWidth: this.videoWidth,
        videoHeight: this.videoHeight,
        chunksCount: chunks.length,
      });
    };

    this.mediaRecorder.start(timesliceMs);
  }

  stop() {
    if (this.mediaRecorder && this.state === 'recording') {
      try { this.mediaRecorder.requestData(); } catch {}
      this.mediaRecorder.stop();
    }
  }

  requestFrame() {
    if (this.state !== 'recording') return;
    try { this.videoTrack?.requestFrame?.(); } catch {}
  }

  isRecording() { return this.state === 'recording'; }
}

export async function pickSaveDirectory() {
  if (!window.showDirectoryPicker) throw new Error('Directory picker not supported in this browser. Use Chrome/Edge.');
  return await window.showDirectoryPicker({ mode: 'readwrite' });
}

export async function saveBlob(blob, filename, dirHandle = null) {
  // Dev/local server save (reliable in automated environments)
  try {
    const res = await fetch(`/__save?name=${encodeURIComponent(filename)}`, {
      method: 'POST',
      body: blob,
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { saved: true, method: 'local-server', filename, path: data.path };
    }
  } catch {}

  if (dirHandle) {
    try {
      const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { saved: true, method: 'dir', filename };
    } catch (e) {
      console.warn('Directory save failed, falling back to download', e);
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { saved: true, method: 'download', filename };
}

// Back-compat name used by existing imports
export const downloadBlob = saveBlob;

export function extForMime(mime) {
  if (!mime) return 'webm';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('webm')) return 'webm';
  return 'webm';
}
