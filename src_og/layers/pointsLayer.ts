// src/layers/pointsLayer.ts
import * as THREE from "three";
import type { Vec2 } from "../models/types";
import { SCENE_CONST } from "../core/scene";

type LivePoint = { mesh: THREE.Mesh; birth: number; death: number };

export const POINTS_CONST = {
  radius: 10,
  lifetime: 3,
  color: 0xff0000,
  fadeTailFrac: 0.2, // last 20%
};

export class PointsLayer {
  private scene: THREE.Scene;
  private points: LivePoint[] = [];
  private geo = new THREE.SphereGeometry(POINTS_CONST.radius, 16, 16);
  private baseMat = new THREE.MeshLambertMaterial({
    color: POINTS_CONST.color,
    transparent: true,
    opacity: 1,
  });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  clear() {
    for (const pt of this.points) {
      this.scene.remove(pt.mesh);
      // DO NOT dispose geometry (shared)
      (pt.mesh.material as THREE.Material).dispose();
    }
    this.points = [];
  }

  addPoint(p: Vec2, t: number) {
    const mesh = new THREE.Mesh(this.geo, this.baseMat.clone());
    // map model y -> world z, like your old script used x/z plane
    mesh.position.set(p.x, SCENE_CONST.floor.y + POINTS_CONST.radius, p.y);
    mesh.castShadow = true;
    this.scene.add(mesh);

    this.points.push({ mesh, birth: t, death: t + POINTS_CONST.lifetime });
  }

  update(now: number) {
    const keep: LivePoint[] = [];
    for (const pt of this.points) {
      const age = now - pt.birth;
      const life = POINTS_CONST.lifetime;
      const frac = age / life;

      if (now < pt.death) {
        const tailStart = 1 - POINTS_CONST.fadeTailFrac;
        if (frac > tailStart) {
          const fade = (frac - tailStart) / POINTS_CONST.fadeTailFrac;
          (pt.mesh.material as THREE.MeshLambertMaterial).opacity = Math.max(0, 1 - fade);
        }
        keep.push(pt);
      } else {
        this.scene.remove(pt.mesh);
        // DO NOT dispose geometry (shared)
        (pt.mesh.material as THREE.Material).dispose();
      }
    }
    this.points = keep;
  }
}