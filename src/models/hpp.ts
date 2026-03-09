// src/models/hpp.ts
import type { SpatialModel, Vec2 } from "./types";

export class HPP implements SpatialModel {
  window = { xmin: -1000, xmax: 1000, ymin: -1000, ymax: 1000 };

  // rate per unit area
  // private lambda = 1e-4; // choose so total rate is reasonable given window area
  private lambda = 1;
  private tNext: number | null = null;
  private version = 0;

  reset(seed?: number) {
    // (optional) seed a RNG later; for now use Math.random
    this.tNext = null;
    console.log(seed);
  }

  setLambdaPerArea(lambda: number) {
    this.lambda = Math.max(0, lambda);
    this.tNext = null;
    this.version++;
  }

  getIntensityVersion() { return this.version; }

  intensityAt(x: number, y: number, t: number) {
    void x; void y; void t;
    return this.lambda;
  }

  private totalRate(): number {
    const w = this.window;
    const area = (w.xmax - w.xmin) * (w.ymax - w.ymin);
    return this.lambda * area;
  }

  nextEventTime(now: number): number {
    const rate = this.totalRate();
    if (rate <= 0) return Number.POSITIVE_INFINITY;

    if (this.tNext === null || this.tNext <= now) {
      // schedule from "now"
      const u = Math.random();
      const dt = -Math.log(1 - u) / rate;
      this.tNext = now + dt;
    }
    return this.tNext;
  }

  sampleLocation(t: number): Vec2 {
    void t;
    const w = this.window;
    return {
      x: w.xmin + Math.random() * (w.xmax - w.xmin),
      y: w.ymin + Math.random() * (w.ymax - w.ymin),
    };
  }

  consumeEvent() {
    // after you process an event, invalidate so it reschedules from the event time
    this.tNext = null;
  }
}