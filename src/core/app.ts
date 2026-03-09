import type { SceneBundle } from "./scene";
// import { SCENE_CONST } from "./scene";
import type { SamplingStats, SpatialModel } from "../models/types";
import { PointsLayer } from "../layers/pointsLayer";
import { IntensitySurface } from "../layers/intensitySurface";

export type AppHooks = {
  onSamplingStats?: (stats: SamplingStats | null) => void;
};

function makeBoundView(getModel: () => SpatialModel): SpatialModel {
  return {
    window: getModel().window,
    reset() {},
    nextEventTime() { return Number.POSITIVE_INFINITY; },
    sampleLocation() { return { x: 0, y: 0 }; },
    intensityAt(x: number, y: number, t: number) {
      const m: any = getModel();
      if (typeof m.thinningBoundAt === "function") return m.thinningBoundAt(x, y, t);
      return 0;
    },
    getIntensityVersion() {
      const m: any = getModel();
      if (typeof m.getBoundVersion === "function") return m.getBoundVersion();
      // fallback: tie to main intensity version if that's all we have
      if (typeof m.getIntensityVersion === "function") return m.getIntensityVersion();
      return 0;
    },
    getSamplingStats: () => null as any,
  };
}

export function runApp(bundle: SceneBundle, model: SpatialModel, hooks: AppHooks = {}) {
  const points = new PointsLayer(bundle.scene);
  const surface = new IntensitySurface(bundle.scene, model, {
    nx: 80, ny: 80,
    targetMaxHeightWorld: 400,
    opacity: 0.7,
    material: "basic",
    wireframe: true
  });

  let modelRef: SpatialModel = model;

  // Thinning bound surface
  const boundView = makeBoundView(() => modelRef);

  const boundSurface = new IntensitySurface(bundle.scene, boundView, {
    nx: 80, ny: 80,
    targetMaxHeightWorld: 400,
    opacity: 0.35,
    material: "basic",
    wireframe: true,
  });

  // start hidden
  boundSurface.setDisplayMode("none");

  let wallPrev = performance.now() * 0.001;
  let tModel = 0;
  let speed = 1.0;

  // Event-rate driver
  let eventRateMode: "manual" | "intensity" = "manual";
  let manualEventsPerSecond = 4;
  let tNextManual: number | null = null;

  function manualNextEventTime(now: number): number {
    const rate = Math.max(0, manualEventsPerSecond);
    if (rate <= 0) return Number.POSITIVE_INFINITY;
    if (tNextManual === null || tNextManual <= now) {
      const u = Math.random();
      const dt = -Math.log(1 - u) / rate;
      tNextManual = now + dt;
    }
    return tNextManual;
  }

  surface.update(modelRef, tModel, true);

  function loop() {
    const wallNow = performance.now() * 0.001;
    const dtWall = wallNow - wallPrev;
    wallPrev = wallNow;

    const tTarget = tModel + dtWall * speed;

    while (true) {
      const tEvent = (eventRateMode === "intensity")
        ? modelRef.nextEventTime(tModel)
        : manualNextEventTime(tModel);
      if (tEvent > tTarget) break;

      const loc = modelRef.sampleLocation(tEvent);
      points.addPoint(loc, tEvent);
      // If you want points added ON TOP OF INTENSITY MESH, uncomment here
      // const lam = modelRef.intensityAt(loc.x, loc.y, tEvent);
      // const ySurf = SCENE_CONST.floor.y + surface.getWorldHeightForLambda(lam) + 0.5; // epsilon lift
      // points.addPoint(loc, tEvent, ySurf);

      // Advance whichever scheduler we're using
      if (eventRateMode === "intensity") {
        (modelRef as any).consumeEvent?.(tEvent);
      } else {
        tNextManual = null;
      }

      tModel = tEvent;
    }

    tModel = tTarget;

    surface.update(modelRef, tModel);
    boundSurface.update(boundView, tModel);
    points.update(tModel);

    if (hooks.onSamplingStats) {
      hooks.onSamplingStats(modelRef.getSamplingStats?.() ?? null);
    }

    bundle.controls.update();
    bundle.renderer.render(bundle.scene, bundle.camera);
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

  return {
    setModel(next: SpatialModel) {
      modelRef = next;
      modelRef.reset();
      (modelRef as any).consumeEvent?.(0);
      points.clear();
      tModel = 0;
      wallPrev = performance.now() * 0.001;

       // reset manual scheduler on model switch
       tNextManual = null;
      surface.update(modelRef, 0, true);
      boundSurface.update(boundView, 0, true);

      if (hooks.onSamplingStats) {
        hooks.onSamplingStats(modelRef.getSamplingStats?.() ?? null);
      }
    },

    setIntensityDisplayMode(mode: "none" | "solid" | "wireframe") {
      surface.setDisplayMode(mode);
    },

    setThinningBoundVisible(show: boolean) {
      if (!show) boundSurface.setDisplayMode("none");
      else boundSurface.setDisplayMode("wireframe"); // looks like piecewise grid / plane
    },

    regenerateIntensity() {
      const m: any = modelRef;
      if (typeof m.regenerateIntensity === "function") {
        m.regenerateIntensity();
        modelRef.reset();
        (modelRef as any).consumeEvent?.(0);
        points.clear();
        tModel = 0;
        wallPrev = performance.now() * 0.001;
        tNextManual = null;
        surface.update(modelRef, 0, true);
        boundSurface.update(boundView, 0, true);
      }
    },

    setSpeed(next: number) {
      // clamp to avoid negatives/NaN
      if (!Number.isFinite(next)) return;
      speed = Math.max(0, next);
    },

    setEventRateMode(mode: "manual" | "intensity") {
      eventRateMode = mode;
      // reset manual scheduler so it doesn't "jump" when toggling
      tNextManual = null;
      // also invalidate any model-side cached tNext so it reschedules cleanly
      (modelRef as any).consumeEvent?.(tModel);
    },

    setManualEventRate(eventsPerSecond: number) {
      if (!Number.isFinite(eventsPerSecond)) return;
      manualEventsPerSecond = Math.max(0, eventsPerSecond);
      tNextManual = null;
    },
  };
}