// src/layers/intensitySurface.ts
import * as THREE from "three";
import type { SpatialModel } from "../models/types";
import { SCENE_CONST } from "../core/scene";

export type IntensitySurfaceOpts = {
  nx?: number;          // grid resolution in x
  ny?: number;          // grid resolution in y (model y -> world z)
  heightScale?: number; // how tall per unit intensity (only used if no target* is set)
  yOffset?: number;     // lift surface above floor a bit
  opacity?: number;

  /**
   * How to shade the surface.
   * - "basic": unlit (recommended for scalar fields; avoids lighting artifacts)
   * - "standard": lit (needs scene lights)
   */
  material?: "basic" | "standard";

  /** Optional wireframe overlay to improve readability. */
  wireframe?: boolean;

  /** Initial visibility. */
  visible?: boolean;

  // If provided, we override heightScale each update so that max intensity maps to this height (world units)
  targetMaxHeightWorld?: number;

  // Optional: if you want the *range* (max-min) to map to a fixed span
  targetHeightSpanWorld?: number;

  wireframeColor?: number;
};

export type IntensityDisplayMode = "none" | "solid" | "wireframe";

export class IntensitySurface {
  public mesh: THREE.Mesh;
  private wire?: THREE.Mesh;

  private geo: THREE.PlaneGeometry;
  private mat: THREE.Material;

  private displayMode: IntensityDisplayMode = "solid";

  private nx: number;
  private ny: number;
  private heightScale: number;
  private yOffset: number;

  private targetMaxHeightWorld?: number;
  private targetHeightSpanWorld?: number;

  private lastKey: string | null = null;

  constructor(scene: THREE.Scene, model: SpatialModel, opts: IntensitySurfaceOpts = {}) {
    this.nx = opts.nx ?? 80;
    this.ny = opts.ny ?? 80;
    this.yOffset = opts.yOffset ?? 2;

    this.targetMaxHeightWorld = opts.targetMaxHeightWorld;
    this.targetHeightSpanWorld = opts.targetHeightSpanWorld;

    // Manual scale (used only if no target* option is supplied)
    // NOTE: Your previous file overwrote this to 1 — this fixes that.
    this.heightScale = opts.heightScale ?? 2e5;

    const w = model.window;
    const width = w.xmax - w.xmin;
    const height = w.ymax - w.ymin;

    // PlaneGeometry is in XY by default; rotate so it lies on XZ.
    this.geo = new THREE.PlaneGeometry(width, height, this.nx - 1, this.ny - 1);
    this.geo.rotateX(-Math.PI / 2);

    // Put plane centered on the model window
    const cx = (w.xmin + w.xmax) / 2;
    const cy = (w.ymin + w.ymax) / 2;

    const opacity = opts.opacity ?? 0.75;
    const materialMode = opts.material ?? "basic";

    this.mat = materialMode === "standard"
      ? new THREE.MeshStandardMaterial({
          metalness: 0.0,
          roughness: 0.95,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          vertexColors: true,
          // Helps keep vertex colors visible even under strong/odd lighting
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.25
        })
      : new THREE.MeshBasicMaterial({
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          vertexColors: true,
        });

    // Add vertex color attribute (RGB per vertex)
    const nVerts = (this.geo.attributes.position as THREE.BufferAttribute).count;
    const colors = new Float32Array(nVerts * 3);
    this.geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.receiveShadow = true;
    this.mesh.position.set(cx, SCENE_CONST.floor.y + this.yOffset, cy);

    scene.add(this.mesh);

    // Optional wireframe overlay
    if (opts.wireframe) {
      const wfMat = new THREE.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: Math.min(1, opacity + 0.15),
        depthTest: true,
        color: opts.wireframeColor ?? 0xf59fa6,
      });

      this.wire = new THREE.Mesh(this.geo, wfMat);
      this.wire.position.copy(this.mesh.position);

      // helps avoid z-fighting with the filled mesh
      (this.wire.material as THREE.MeshBasicMaterial).polygonOffset = true;
      (this.wire.material as THREE.MeshBasicMaterial).polygonOffsetFactor = -1;
      (this.wire.material as THREE.MeshBasicMaterial).polygonOffsetUnits = -1;

      scene.add(this.wire);
    }

    const initiallyVisible = opts.visible ?? true;

    if (!initiallyVisible) this.displayMode = "none";
    else this.displayMode = (opts.wireframe ? "wireframe" : "solid");

    this.applyVisibility();
    // Build initial surface
    this.update(model, 0, true);
  }

  setDisplayMode(mode: IntensityDisplayMode) {
    this.displayMode = mode;
    this.applyVisibility();
  }

  getDisplayMode(): IntensityDisplayMode {
    return this.displayMode;
  }

  getWorldHeightForLambda(lam: number) {
    return this.heightScale * lam;
  }

  private applyVisibility() {
    if (this.displayMode === "none") {
      this.mesh.visible = false;
      if (this.wire) this.wire.visible = false;
      return;
    }
    if (this.displayMode === "solid") {
      this.mesh.visible = true;
      if (this.wire) this.wire.visible = false;
      return;
    }
    // wireframe
    this.mesh.visible = false;
    if (this.wire) this.wire.visible = true;
  }

  update(model: SpatialModel, t: number, force = false) {
    const w = model.window;

    // cache key:
    // - if the model exposes getIntensityVersion(), assume the intensity is time-invariant
    //   between version bumps (so we don't recompute every frame).
    // - otherwise fall back to time-based caching.
    const mv = (model as any).getIntensityVersion?.();
    const key = (mv != null)
      ? `${w.xmin},${w.xmax},${w.ymin},${w.ymax}|${this.nx}x${this.ny}|v=${mv}`
      : `${w.xmin},${w.xmax},${w.ymin},${w.ymax}|${this.nx}x${this.ny}|t=${t.toFixed(3)}`;
    if (!force && this.lastKey === key) return;
    this.lastKey = key;

    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const col = this.geo.attributes.color as THREE.BufferAttribute;

    const width = w.xmax - w.xmin;
    const height = w.ymax - w.ymin;

    // Pass 1: sample intensities + find max/min
    const lambdaVals = new Float32Array(pos.count);
    let lamMax = 0;
    let lamMin = Infinity;

    for (let i = 0; i < pos.count; i++) {
      const localX = pos.getX(i);
      const localZ = pos.getZ(i);

      const x = w.xmin + ((localX + width / 2) / width) * width;
      const y = w.ymin + ((localZ + height / 2) / height) * height;

      const lam = model.intensityAt(x, y, t);
      lambdaVals[i] = lam;
      if (lam > lamMax) lamMax = lam;
      if (lam < lamMin) lamMin = lam;
    }

    if (!isFinite(lamMin)) lamMin = 0;
    if (lamMax <= 0) lamMax = 1;

    // Auto-scale: either map max to a target, or map (max-min) to a target span
    if (this.targetMaxHeightWorld != null) {
      this.heightScale = this.targetMaxHeightWorld / lamMax;
    } else if (this.targetHeightSpanWorld != null) {
      const denom = Math.max(1e-12, lamMax - lamMin);
      this.heightScale = this.targetHeightSpanWorld / denom;
    }

    // Pass 2: write heights + grayscale vertex colors
    for (let i = 0; i < pos.count; i++) {
      const lam = lambdaVals[i];

      // Max mapping (flat HPP is a flat plane at some height)
      const h = this.heightScale * lam;
      pos.setY(i, h);

      // grayscale by relative intensity
      // Come back and maybe make opacity decrease as y (z) increases?
      const s0 = 0.25; // minimum brightness (0=black, 1=white)
      const u = lam / lamMax;                 // in [0,1]
      const s = s0 + (1 - s0) * u;            // in [s0, 1]
      col.setXYZ(i, s, s, s);
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.mesh);
    if (this.wire) {
      scene.remove(this.wire);
      (this.wire.material as THREE.Material).dispose();
      this.wire = undefined;
    }
    this.geo.dispose();
    this.mat.dispose();
  }
}