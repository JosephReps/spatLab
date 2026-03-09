import type { SamplingStats, SpatialModel, Vec2 } from "./types";

type WindowBox = { xmin: number; xmax: number; ymin: number; ymax: number };

export type IHPPParams = {
  base: number;
  bump: number;
  sigma: number;
  cx: number;
  cy: number;
};

export type IHPPThinningMode = "global" | "piecewise";

export class IHPP implements SpatialModel {
  window: WindowBox = { xmin: -1000, xmax: 1000, ymin: -1000, ymax: 1000 };

  private params: IHPPParams = {
    base: 1e-6,
    bump: 6e-5,
    sigma: 200,
    cx: 0,
    cy: 0,
  };

  private gx = 60;
  private gy = 60;
  private lamMaxCached = 0;
  private lamMeanCached = 0;
  private dirty = true;

  private tNext: number | null = null;

  private version = 0; // intensity surface version
  private boundVersion = 0; // thinning-bound surface version

  // --- Piecewise thinning ---
  private thinningMode: IHPPThinningMode = "global";

  private tileLamMax: number[] = [];
  private tileCdf: number[] = [];
  private tileTotalWeight = 0;
  private piecewiseDirty = true;

  // piecewise thinning config (separate from gx/gy used for stats)
  private pieceNx = 10;
  private pieceNy = 10;

  // --- Rejection sampling diagnostics ---
  private accepted = 0;
  private rejected = 0;
  private attemptsHistory: number[] = [];
  private historyMax = 150;

  reset(seed?: number) {
    void seed;
    this.tNext = null;
    this.dirty = true;

    this.accepted = 0;
    this.rejected = 0;
    this.attemptsHistory = [];

    this.piecewiseDirty = true;
  }

  setParams(p: Partial<IHPPParams>) {
    this.params = { ...this.params, ...p };
    this.dirty = true;
    this.tNext = null;
    this.piecewiseDirty = true;
    this.version++;
    this.boundVersion++;
  }

  intensityAt(x: number, y: number, t: number): number {
    void t;
    const { base, bump, sigma, cx, cy } = this.params;
    const dx = x - cx;
    const dy = y - cy;
    const r2 = dx * dx + dy * dy;
    const bumpVal = bump * Math.exp(-0.5 * r2 / (sigma * sigma));
    return Math.max(0, base + bumpVal);
  }

  private ensureGridStats(t: number) {
    if (!this.dirty) return;

    const w = this.window;
    let maxLam = 0;
    let sumLam = 0;
    let n = 0;

    for (let ix = 0; ix < this.gx; ix++) {
      const x = w.xmin + (ix + 0.5) * (w.xmax - w.xmin) / this.gx;
      for (let iy = 0; iy < this.gy; iy++) {
        const y = w.ymin + (iy + 0.5) * (w.ymax - w.ymin) / this.gy;
        const lam = this.intensityAt(x, y, t);
        if (lam > maxLam) maxLam = lam;
        sumLam += lam;
        n++;
      }
    }

    this.lamMaxCached = Math.max(maxLam, 1e-12);
    this.lamMeanCached = sumLam / Math.max(1, n);
    this.dirty = false;
  }

  private totalRate(t: number): number {
    this.ensureGridStats(t);
    const w = this.window;
    const area = (w.xmax - w.xmin) * (w.ymax - w.ymin);
    return this.lamMeanCached * area;
  }

  nextEventTime(now: number): number {
    const rate = this.totalRate(now);
    if (rate <= 0) return Number.POSITIVE_INFINITY;

    if (this.tNext === null || this.tNext <= now) {
      const u = Math.random();
      const dt = -Math.log(1 - u) / rate;
      this.tNext = now + dt;
    }
    return this.tNext;
  }

  sampleLocation(t: number): Vec2 {
    const w = this.window;

    let attemptsThis = 0;

    // ---- GLOBAL ----
    if (this.thinningMode === "global") {
      this.ensureGridStats(t);
      const lamMax = this.lamMaxCached;

      for (let k = 0; k < 10_000; k++) {
        attemptsThis++;
        const x = w.xmin + Math.random() * (w.xmax - w.xmin);
        const y = w.ymin + Math.random() * (w.ymax - w.ymin);

        const lam = this.intensityAt(x, y, t);
        if (Math.random() * lamMax <= lam) {
          this.accepted++;
          this.rejected += Math.max(0, attemptsThis - 1);
          this.attemptsHistory.push(attemptsThis);
          if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();
          return { x, y };
        }
      }

      this.accepted++;
      this.rejected += Math.max(0, attemptsThis - 1);
      this.attemptsHistory.push(Math.max(1, attemptsThis));
      if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();

      return { x: w.xmin, y: w.ymin };
    }

    // ---- PIECEWISE ----
    this.ensurePiecewiseStats(t);

    const nx = this.pieceNx;
    const ny = this.pieceNy;
    const dx = (w.xmax - w.xmin) / nx;
    const dy = (w.ymax - w.ymin) / ny;

    for (let k = 0; k < 10_000; k++) {
      attemptsThis++;

      const tile = this.sampleTileIndex();
      const i = tile % nx;
      const j = Math.floor(tile / nx);

      const x0 = w.xmin + i * dx;
      const y0 = w.ymin + j * dy;

      const x = x0 + Math.random() * dx;
      const y = y0 + Math.random() * dy;

      const lam = this.intensityAt(x, y, t);
      const lamMaxTile = this.tileLamMax[tile];

      if (lamMaxTile > 0 && Math.random() * lamMaxTile <= lam) {
        this.accepted++;
        this.rejected += Math.max(0, attemptsThis - 1);
        this.attemptsHistory.push(attemptsThis);
        if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();
        return { x, y };
      }
    }

    this.accepted++;
    this.rejected += Math.max(0, attemptsThis - 1);
    this.attemptsHistory.push(Math.max(1, attemptsThis));
    if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();

    return { x: w.xmin, y: w.ymin };
  }

  setThinningMode(mode: IHPPThinningMode) {
    this.thinningMode = mode;
    this.boundVersion++;
  }

  setPiecewiseGrid(nx: number, ny: number) {
    this.pieceNx = Math.max(1, Math.floor(nx));
    this.pieceNy = Math.max(1, Math.floor(ny));
    this.piecewiseDirty = true;
    this.boundVersion++;
  }

  getIntensityVersion() { return this.version; }
  getBoundVersion() { return this.boundVersion; }

  getSamplingStats(): SamplingStats {
    const attempts = this.accepted + this.rejected;
    return {
      accepted: this.accepted,
      rejected: this.rejected,
      attempts,
      attemptsHistory: this.attemptsHistory.slice(),
    };
  }

  private clamp(v: number, lo: number, hi: number) {
    return Math.min(Math.max(v, lo), hi);
  }

  private closestPointInRect(
    px: number,
    py: number,
    xmin: number,
    xmax: number,
    ymin: number,
    ymax: number
  ) {
    const x = Math.min(Math.max(px, xmin), xmax);
    const y = Math.min(Math.max(py, ymin), ymax);
    return { x, y };
  }

  private ensurePiecewiseStats(t: number) {
    if (!this.piecewiseDirty && this.tileLamMax.length === this.pieceNx * this.pieceNy) return;

    const w = this.window;
    const nx = this.pieceNx;
    const ny = this.pieceNy;
    const dx = (w.xmax - w.xmin) / nx;
    const dy = (w.ymax - w.ymin) / ny;

    this.tileLamMax = new Array(nx * ny);
    this.tileCdf = new Array(nx * ny);

    const { cx, cy } = this.params;

    let total = 0;

    for (let j = 0; j < ny; j++) {
      const y0 = w.ymin + j * dy;
      const y1 = y0 + dy;

      for (let i = 0; i < nx; i++) {
        const x0 = w.xmin + i * dx;
        const x1 = x0 + dx;

        // exact max for your base + radial Gaussian bump:
        // max over a tile occurs at the point closest to (cx, cy).
        const p = this.closestPointInRect(cx, cy, x0, x1, y0, y1);
        const lamMaxTile = this.intensityAt(p.x, p.y, t);

        const idx = j * nx + i;
        this.tileLamMax[idx] = lamMaxTile;

        total += lamMaxTile;
        this.tileCdf[idx] = total;
      }
    }

    this.tileTotalWeight = total;

    if (total > 0) {
      for (let k = 0; k < this.tileCdf.length; k++) this.tileCdf[k] /= total;
    } else {
      for (let k = 0; k < this.tileCdf.length; k++) this.tileCdf[k] = (k + 1) / this.tileCdf.length;
    }

    this.piecewiseDirty = false;
  }

  private sampleTileIndex(): number {
    const u = Math.random();
    for (let i = 0; i < this.tileCdf.length; i++) {
      if (u <= this.tileCdf[i]) return i;
    }
    return this.tileCdf.length - 1;
  }

  // THIS is what we’ll use for the bound mesh:
  thinningBoundAt(x: number, y: number, t: number): number {
    if (this.thinningMode === "global") {
      this.ensureGridStats(t);
      return this.lamMaxCached;
    }

    this.ensurePiecewiseStats(t);

    const w = this.window;
    const nx = this.pieceNx;
    const ny = this.pieceNy;

    const fx = (x - w.xmin) / (w.xmax - w.xmin);
    const fy = (y - w.ymin) / (w.ymax - w.ymin);

    const i = this.clamp(Math.floor(fx * nx), 0, nx - 1);
    const j = this.clamp(Math.floor(fy * ny), 0, ny - 1);

    return this.tileLamMax[j * nx + i] ?? 0;
  }

  consumeEvent() {
    this.tNext = null;
  }
}