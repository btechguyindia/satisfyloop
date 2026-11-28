// Canvas + WebAudio recording via MediaRecorder.
// Memory-safe: collects chunks via timeslice.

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
  constructor({ canvas, audioStream, fps = 60 }) {
    this.canvas = canvas;
    this.audioStream = audioStream; // MediaStream from AudioContext destination
    this.fps = fps;
    this.mediaRecorder = null;
    this.chunks = [];
    this.state = 'idle'; // idle | recording | stopped
    this.mimeType = '';
    this.startedAt = 0;
    this.durationMs = 0;
    this.onStop = null;
    this.onError = null;
  }

  start(timesliceMs = 1000) {
    if (!this.canvas) throw new Error('No canvas to record');
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder not supported in this browser');

    const videoStream = this.canvas.captureStream(this.fps);
    const tracks = [...videoStream.getVideoTracks()];
    if (this.audioStream) {
      for (const t of this.audioStream.getAudioTracks()) tracks.push(t);
    }
    const combined = new MediaStream(tracks);

    this.mimeType = pickMimeType();
    const options = this.mimeType ? { mimeType: this.mimeType, videoBitsPerSecond: 8_000_000 } : { videoBitsPerSecond: 8_000_000 };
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
    this.mediaRecorder.onstop = () => {
      this.durationMs = performance.now() - this.startedAt;
      this.state = 'stopped';
      const blob = new Blob(this.chunks, { type: this.mimeType || 'video/webm' });
      // Release chunk references for memory
      const chunks = this.chunks;
      this.chunks = [];
      this.onStop?.({ blob, mimeType: this.mimeType || blob.type || 'video/webm', durationMs: this.durationMs, chunksCount: chunks.length });
    };

    this.mediaRecorder.start(timesliceMs);
  }

  stop() {
    if (this.mediaRecorder && this.state === 'recording') {
      try { this.mediaRecorder.requestData(); } catch {}
      this.mediaRecorder.stop();
    }
  }

  isRecording() { return this.state === 'recording'; }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function extForMime(mime) {
  if (!mime) return 'webm';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('webm')) return 'webm';
  return 'webm';
}
