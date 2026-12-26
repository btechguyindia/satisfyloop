// Fixed timestep accumulator. Deterministic updates at 60Hz.
export class FixedLoop {
  constructor({ fps = 60, update, render, onFrame }) {
    this.dt = 1 / fps;
    this.fps = fps;
    this.update = update;
    this.render = render;
    this.onFrame = onFrame;
    this.acc = 0;
    this.last = null;
    this.running = false;
    this.raf = null;
    this.worker = null;
    this.workerUrl = null;
    this.frame = 0;
    this.time = 0;
    this.maxSubSteps = 5;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = null;
    const tick = (now) => {
      if (!this.running) return;
      if (this.last == null) this.last = now;
      let delta = (now - this.last) / 1000;
      // Ignore near-duplicate ticks when both rAF and the worker are active.
      if (delta < 0.008) return;
      this.last = now;
      // Clamp to avoid spiral of death after tab switch
      delta = Math.min(delta, 0.25);
      this.acc += delta;
      let steps = 0;
      while (this.acc >= this.dt && steps < this.maxSubSteps) {
        this.update(this.dt, this.time, this.frame);
        this.time += this.dt;
        this.frame += 1;
        this.acc -= this.dt;
        steps++;
      }
      this.render(this.acc / this.dt);
      this.onFrame?.(this.time, this.frame);
    };
    this.tick = tick;
    const rafTick = (now) => {
      if (!this.running) return;
      tick(now);
      this.raf = requestAnimationFrame(rafTick);
    };
    this.raf = requestAnimationFrame(rafTick);
  }

  // A Web Worker timer keeps capture frames dense when Chromium throttles
  // requestAnimationFrame in background/occluded tabs. rAF remains as fallback.
  setFastTick(enabled) {
    if (enabled) {
      if (this.worker || typeof Worker === 'undefined') return;
      try {
        const src = `
          let id = null;
          let next = performance.now();
          function loop() {
            const now = performance.now();
            postMessage(now);
            next += 16;
            id = setTimeout(loop, Math.max(0, next - now));
          }
          loop();
          self.onmessage = (e) => { if (e.data === 'stop') { clearTimeout(id); id = null; } };
        `;
        this.workerUrl = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
        this.worker = new Worker(this.workerUrl);
        this.worker.onmessage = (e) => {
          if (this.running && typeof e.data === 'number') {
            // Use wall-clock time so the fixed timestep stays stable.
            this.tick?.(performance.now());
          }
        };
      } catch {
        this.worker = null;
      }
    } else {
      const worker = this.worker;
      this.worker = null;
      if (worker) {
        try { worker.postMessage('stop'); } catch {}
        try { worker.terminate(); } catch {}
      }
      if (this.workerUrl) {
        URL.revokeObjectURL(this.workerUrl);
        this.workerUrl = null;
      }
    }
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.setFastTick(false);
    this.tick = null;
  }

  reset() {
    this.stop();
    this.acc = 0;
    this.last = null;
    this.frame = 0;
    this.time = 0;
  }

  // Step deterministically without RAF (used for recording/seeking)
  step(steps = 1) {
    for (let i = 0; i < steps; i++) {
      this.update(this.dt, this.time, this.frame);
      this.time += this.dt;
      this.frame += 1;
    }
  }
}
