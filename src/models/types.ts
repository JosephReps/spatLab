export type Vec2 = { x: number; y: number };

export interface SpatialModel {
  reset(seed?: number): void;

  // Called repeatedly by the clock:
  nextEventTime(now: number): number; // schedule next arrival
  sampleLocation(t: number): Vec2;    // sample location at that time

  // For rendering / intensity surfaces
  intensityAt(x: number, y: number, t: number): number;

  // Window bounds for sampling / rendering
  window: { xmin: number; xmax: number; ymin: number; ymax: number };

  // Optional diagnostics for rejection/thinning samplers.
  // Models that don't use rejection sampling can omit this.
  getSamplingStats?: () => SamplingStats;

  // Optional: versioning hook for time-invariant intensity surfaces.
  // If present, the renderer will only recompute the mesh when this value changes.
  getIntensityVersion?: () => number;

  // Optional: versioning hook for the *thinning bound* surface (piecewise/global).
  // Increment when thinning mode or grid changes.
  getBoundVersion?: () => number;
}

export type SamplingStats = {
  accepted: number;
  rejected: number;
  attempts: number; // accepted + rejected

  // Per accepted event: how many proposals were needed (>= 1).
  // Enough to compute:
  // - per-event acceptance: 1 / attempts
  // - rolling-window acceptance: n / sum(attempts)
  attemptsHistory: number[];
};