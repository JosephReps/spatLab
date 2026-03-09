import type { SamplingStats, SpatialModel, Vec2 } from "./types";

type WindowBox = { xmin: number; xmax: number; ymin: number; ymax: number };

export type CoxKind = "lgcp" | "cscp" | "avcp";

export type GridCoxParams = {
  kind: CoxKind;

  // GRF parameters (for the latent Gaussian fields)
  mu: number;            // mean of Z for LGCP, mean shift for AVCP; ignored for CSCP base field
  sigma: number;         // marginal sd of Z
  lengthScale: number;   // world-units correlation length (~ "ell")

  // CSCP parameters
  df: number;            // degrees of freedom (number of squared GRFs)
  cscpScale: number;     // multiplicative scale on chi-square field

  // AVCP parameters
  avcpScale: number;     // multiplicative scale on |Z|
  base: number;          // additive base intensity (helps avoid near-zero areas)

  // intensity grid resolution (generation grid; rendering can sample at other res)
  gridNx: number;
  gridNy: number;
};

// --- Small numeric helpers ---
function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi);
}

// Box-Muller; returns N(0,1)
function randn(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function makeGaussianKernel1D(sigmaPix: number) {
  const s = Math.max(1e-6, sigmaPix);
  const r = Math.max(1, Math.ceil(3 * s));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-0.5 * (i * i) / (s * s));
    k[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return { k, r };
}

// Reflect indexing: ... 2,1,0,1,2,3,4,3,2,1 ...
function reflectIndex(i: number, n: number) {
  if (n <= 1) return 0;
  while (i < 0 || i >= n) {
    if (i < 0) i = -i - 1;
    else if (i >= n) i = 2 * n - i - 1;
  }
  return i;
}

function convolveSeparable(
  src: Float32Array,
  nx: number,
  ny: number,
  sigmaPix: number
) {
  const { k, r } = makeGaussianKernel1D(sigmaPix);

  // pass 1: x-direction
  const tmp = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    const row = y * nx;
    for (let x = 0; x < nx; x++) {
      let acc = 0;
      for (let j = -r; j <= r; j++) {
        const xx = reflectIndex(x + j, nx);
        acc += k[j + r] * src[row + xx];
      }
      tmp[row + x] = acc;
    }
  }

  // pass 2: y-direction
  const out = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let acc = 0;
      for (let j = -r; j <= r; j++) {
        const yy = reflectIndex(y + j, ny);
        acc += k[j + r] * tmp[yy * nx + x];
      }
      out[y * nx + x] = acc;
    }
  }

  return out;
}

function standardize(field: Float32Array) {
  const n = field.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += field[i];
  mean /= Math.max(1, n);

  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = field[i] - mean;
    varSum += d * d;
  }
  const sd = Math.sqrt(varSum / Math.max(1, n - 1));
  const inv = 1 / Math.max(1e-12, sd);

  for (let i = 0; i < n; i++) field[i] = (field[i] - mean) * inv;
  return field;
}

export class GridCoxProcess implements SpatialModel {
  window: WindowBox = { xmin: -1000, xmax: 1000, ymin: -1000, ymax: 1000 };

  private p: GridCoxParams;

  private lambdaGrid: Float32Array;
  private lamMax = 1;
  private lamMean = 0;

  private tNext: number | null = null;

  // --- Thinning mode ---
  private thinningMode: "global" | "piecewise" = "global";
  private pieceNx = 20;
  private pieceNy = 20;
  private tileLamMax: number[] = [];
  private tileCdf: number[] = [];
  private piecewiseDirty = true;
  private boundVersion = 0;

  // rejection sampling diagnostics
  private accepted = 0;
  private rejected = 0;
  private attemptsHistory: number[] = [];
  private historyMax = 150;

  // bump this every time we regenerate so render layers can force-refresh
  private version = 0;

  constructor(params: Partial<GridCoxParams> & { kind: CoxKind }) {
    this.p = {
      kind: params.kind,
      mu: params.mu ?? -10.5,
      sigma: params.sigma ?? 1.0,
      lengthScale: params.lengthScale ?? 250,
      df: params.df ?? 3,
      cscpScale: params.cscpScale ?? 1e-6,
      avcpScale: params.avcpScale ?? 1e-6,
      base: params.base ?? 1e-7,
      gridNx: params.gridNx ?? 128,
      gridNy: params.gridNy ?? 128,
    };

    this.lambdaGrid = new Float32Array(this.p.gridNx * this.p.gridNy);
    this.regenerateIntensity();
  }

  reset(seed?: number) {
    void seed;
    this.tNext = null;
    this.accepted = 0;
    this.rejected = 0;
    this.attemptsHistory = [];
    this.piecewiseDirty = true;
  }

  setParams(next: Partial<GridCoxParams>) {
    this.p = { ...this.p, ...next };
    // if grid size changes, reallocate
    if (this.lambdaGrid.length !== this.p.gridNx * this.p.gridNy) {
      this.lambdaGrid = new Float32Array(this.p.gridNx * this.p.gridNy);
    }
    this.regenerateIntensity();
  }

  /**
   * Generate a new latent field realization and rebuild lambdaGrid.
   * This is the UX hook you described.
   */
  regenerateIntensity() {
    const { gridNx: nx, gridNy: ny, lengthScale, sigma, mu, kind, df, cscpScale, avcpScale, base } = this.p;
    const w = this.window;
    const dx = (w.xmax - w.xmin) / nx;
    const dy = (w.ymax - w.ymin) / ny;
    const sigmaPix = lengthScale / Math.max(1e-6, 0.5 * (dx + dy));

    const n = nx * ny;

    const makeLatent = () => {
      const white = new Float32Array(n);
      for (let i = 0; i < n; i++) white[i] = randn();
      const smooth = convolveSeparable(white, nx, ny, sigmaPix);
      return standardize(smooth);
    };

    if (kind === "lgcp") {
      const z = makeLatent();
      let maxLam = 0;
      let sumLam = 0;
      for (let i = 0; i < n; i++) {
        const Zi = mu + sigma * z[i];
        const lam = Math.exp(Zi);
        this.lambdaGrid[i] = lam;
        if (lam > maxLam) maxLam = lam;
        sumLam += lam;
      }
      this.lamMax = Math.max(1e-12, maxLam * 1.05);
      this.lamMean = sumLam / Math.max(1, n);
    } else if (kind === "cscp") {
      const k = Math.max(1, Math.floor(df));
      // chi-square random field: sum_{j=1..k} Z_j(u)^2
      const acc = new Float32Array(n);
      for (let j = 0; j < k; j++) {
        const z = makeLatent();
        for (let i = 0; i < n; i++) acc[i] += z[i] * z[i];
      }

      let maxLam = 0;
      let sumLam = 0;
      for (let i = 0; i < n; i++) {
        const lam = base + cscpScale * acc[i];
        this.lambdaGrid[i] = lam;
        if (lam > maxLam) maxLam = lam;
        sumLam += lam;
      }
      this.lamMax = Math.max(1e-12, maxLam * 1.05);
      this.lamMean = sumLam / Math.max(1, n);
    } else {
      // AVCP: Lambda(u) = base + scale * |Z(u)|
      const z = makeLatent();
      let maxLam = 0;
      let sumLam = 0;
      for (let i = 0; i < n; i++) {
        const Zi = mu + sigma * z[i];
        const lam = base + avcpScale * Math.abs(Zi);
        this.lambdaGrid[i] = lam;
        if (lam > maxLam) maxLam = lam;
        sumLam += lam;
      }
      this.lamMax = Math.max(1e-12, maxLam * 1.05);
      this.lamMean = sumLam / Math.max(1, n);
    }

    this.version++;
    this.boundVersion++;
    this.piecewiseDirty = true;
    this.tNext = null;
  }

  getIntensityVersion() {
    return this.version;
  }

  getBoundVersion() {
    return this.boundVersion;
  }

  intensityAt(x: number, y: number, t: number): number {
    void t;
    const w = this.window;
    const nx = this.p.gridNx;
    const ny = this.p.gridNy;

    const fx = (x - w.xmin) / (w.xmax - w.xmin);
    const fy = (y - w.ymin) / (w.ymax - w.ymin);

    // clamp to grid
    const gx = clamp(fx * (nx - 1), 0, nx - 1);
    const gy = clamp(fy * (ny - 1), 0, ny - 1);

    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(nx - 1, x0 + 1);
    const y1 = Math.min(ny - 1, y0 + 1);

    const tx = gx - x0;
    const ty = gy - y0;

    const i00 = y0 * nx + x0;
    const i10 = y0 * nx + x1;
    const i01 = y1 * nx + x0;
    const i11 = y1 * nx + x1;

    const a = this.lambdaGrid[i00] * (1 - tx) + this.lambdaGrid[i10] * tx;
    const b = this.lambdaGrid[i01] * (1 - tx) + this.lambdaGrid[i11] * tx;
    return a * (1 - ty) + b * ty;
  }

  
setThinningMode(mode: "global" | "piecewise") {
  this.thinningMode = mode;
  this.boundVersion++;
  this.piecewiseDirty = true;
}

setPiecewiseGrid(nx: number, ny: number) {
  this.pieceNx = Math.max(1, Math.floor(nx));
  this.pieceNy = Math.max(1, Math.floor(ny));
  this.piecewiseDirty = true;
  this.boundVersion++;
}

private ensurePiecewiseStats() {
  const nxT = this.pieceNx;
  const nyT = this.pieceNy;
  if (!this.piecewiseDirty && this.tileLamMax.length === nxT * nyT) return;

  // Compute per-tile maxima from the intensity grid in O(gridNx*gridNy)
  const gx = this.p.gridNx;
  const gy = this.p.gridNy;

  this.tileLamMax = new Array(nxT * nyT).fill(0);
  for (let yy = 0; yy < gy; yy++) {
    const tj = Math.min(nyT - 1, Math.floor((yy * nyT) / gy));
    const row = yy * gx;
    for (let xx = 0; xx < gx; xx++) {
      const ti = Math.min(nxT - 1, Math.floor((xx * nxT) / gx));
      const idx = tj * nxT + ti;
      const lam = this.lambdaGrid[row + xx];
      if (lam > this.tileLamMax[idx]) this.tileLamMax[idx] = lam;
    }
  }

  // Build CDF over tiles proportional to tile maxima (tile areas are equal)
  this.tileCdf = new Array(nxT * nyT);
  let total = 0;
  for (let i = 0; i < this.tileLamMax.length; i++) {
    total += this.tileLamMax[i];
    this.tileCdf[i] = total;
  }
  if (total > 0) {
    for (let i = 0; i < this.tileCdf.length; i++) this.tileCdf[i] /= total;
  } else {
    for (let i = 0; i < this.tileCdf.length; i++) this.tileCdf[i] = (i + 1) / this.tileCdf.length;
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

thinningBoundAt(x: number, y: number, t: number): number {
  void t;
  if (this.thinningMode === "global") return this.lamMax;

  this.ensurePiecewiseStats();
  const w = this.window;
  const nxT = this.pieceNx;
  const nyT = this.pieceNy;

  const fx = (x - w.xmin) / (w.xmax - w.xmin);
  const fy = (y - w.ymin) / (w.ymax - w.ymin);

  const i = clamp(Math.floor(fx * nxT), 0, nxT - 1);
  const j = clamp(Math.floor(fy * nyT), 0, nyT - 1);
  return this.tileLamMax[j * nxT + i] ?? 0;
}

private totalRate(): number {
    const w = this.window;
    const area = (w.xmax - w.xmin) * (w.ymax - w.ymin);
    return this.lamMean * area;
  }

  nextEventTime(now: number): number {
    const rate = this.totalRate();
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
      const lamMax = this.lamMax;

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

      // fallback
      this.accepted++;
      this.rejected += Math.max(0, attemptsThis - 1);
      this.attemptsHistory.push(Math.max(1, attemptsThis));
      if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();
      return { x: w.xmin, y: w.ymin };
    }

    // ---- PIECEWISE ----
    this.ensurePiecewiseStats();

    const nxT = this.pieceNx;
    const nyT = this.pieceNy;
    const dx = (w.xmax - w.xmin) / nxT;
    const dy = (w.ymax - w.ymin) / nyT;

    for (let k = 0; k < 10_000; k++) {
      attemptsThis++;

      const tile = this.sampleTileIndex();
      const i = tile % nxT;
      const j = Math.floor(tile / nxT);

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

    // fallback
    this.accepted++;
    this.rejected += Math.max(0, attemptsThis - 1);
    this.attemptsHistory.push(Math.max(1, attemptsThis));
    if (this.attemptsHistory.length > this.historyMax) this.attemptsHistory.shift();
    return { x: w.xmin, y: w.ymin };
  }

  getSamplingStats(): SamplingStats {
    const attempts = this.accepted + this.rejected;
    return {
      accepted: this.accepted,
      rejected: this.rejected,
      attempts,
      attemptsHistory: this.attemptsHistory.slice(),
    };
  }

  consumeEvent() {
    this.tNext = null;
  }
}
