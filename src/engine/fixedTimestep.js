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
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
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
