import "../style.css";
import { createSceneBundle, handleResize } from "./core/scene";
import { runApp } from "./core/app";
import { createPanel } from "./ui/panel";
import { HPP } from "./models/hpp";
import { IHPP } from "./models/ihpp";
import { GridCoxProcess } from "./models/gridCox";
import type { SpatialModel } from "./models/types";

const canvas = document.querySelector("canvas.webgl") as HTMLCanvasElement;
const bundle = createSceneBundle(canvas);
handleResize(bundle);

// const hpp = new HPP();
// hpp.reset();
// (hpp as any).setLambdaPerArea?.(2e-6);

const ihpp = new IHPP();
ihpp.reset();
(ihpp as any).setLambdaPerArea?.(2e-6);

let currentModel: SpatialModel = ihpp;

// Cox parameter state (shared across LGCP/CSCP/AVCP)
let coxParams: any = {
  mu: -10.5,
  sigma: 1.0,
  lengthScale: 250,
  base: 1e-7,
  df: 3,
  cscpScale: 1e-6,
  avcpScale: 1e-6,
};

let simSpeed = 1.0;

let eventRateMode: "manual" | "intensity" = "intensity";
let manualEventsPerSecond = 4;

let controller: ReturnType<typeof runApp>;

let ihppSimType: "global" | "piecewise" = "global";
let showBound = false;
let pieceNx = 20;
let pieceNy = 20;

const panel = createPanel({
  onModelChange: (type) => {
    if (type === "hpp") {
      const m = new HPP();
      m.reset();
      (m as any).setLambdaPerArea?.(2e-6);
      currentModel = m;
      controller.setModel(m);

      controller.setThinningBoundVisible(showBound && (typeof (m as any).thinningBoundAt === "function")); // hide bound for HPP
    } else if (type === "ihpp") {
      const m = new IHPP();
      m.reset();
      m.setThinningMode(ihppSimType);
      m.setPiecewiseGrid(pieceNx, pieceNy);

      currentModel = m;
      controller.setModel(m);

      controller.setThinningBoundVisible(showBound);
    } else {
      // Cox-process style models
      const m = new GridCoxProcess({ kind: type as any, ...coxParams });
      (m as any).setThinningMode?.(ihppSimType);
      (m as any).setPiecewiseGrid?.(pieceNx, pieceNy);
      m.reset();
      currentModel = m;
      controller.setModel(m);
      controller.setThinningBoundVisible(showBound && (typeof (m as any).thinningBoundAt === "function"));
    }
  },

  onDisplayModeChange: (mode) => {
    controller.setIntensityDisplayMode(mode);
  },

  onIhppSimTypeChange: (mode) => {
    ihppSimType = mode;
    if (typeof (currentModel as any).setThinningMode === "function") (currentModel as any).setThinningMode(mode);
    controller.setThinningBoundVisible(showBound && (typeof (currentModel as any).thinningBoundAt === "function"));
  },

  onShowThinningBoundChange: (show) => {
    showBound = show;
    controller.setThinningBoundVisible(show && (typeof (currentModel as any).thinningBoundAt === "function"));
  },

  onPiecewiseGridChange: (nx, ny) => {
    pieceNx = nx; pieceNy = ny;
    if (typeof (currentModel as any).setPiecewiseGrid === "function") (currentModel as any).setPiecewiseGrid(nx, ny);
  },

  onCoxParamsChange: (p) => {
    coxParams = { ...coxParams, ...p };
    // apply live if current model is a cox model
    if (currentModel instanceof GridCoxProcess) {
      currentModel.setParams({ ...coxParams } as any);
      controller.setModel(currentModel);
    }
  },

  onRegenerateIntensity: () => {
    controller.regenerateIntensity?.();
  },

  onSpeedChange: (s) => {
    simSpeed = s;
    controller.setSpeed?.(s);
  },

  onEventRateModeChange: (mode) => {
    eventRateMode = mode;
    controller.setEventRateMode?.(mode);
  },

  onManualEventRateChange: (eps) => {
    manualEventsPerSecond = eps;
    controller.setManualEventRate?.(eps);
  },
});

controller = runApp(bundle, currentModel, {
  onSamplingStats: (stats) => {
    panel.setSamplingStats(stats);
  },
});

// initialise panel state

panel.setSamplingStats(currentModel.getSamplingStats?.() ?? null);
// panel.setIhppSimType(ihppSimType);
// panel.setIhppSimVisible(currentModel instanceof IHPP);
controller.setSpeed?.(simSpeed);
(panel as any).setSpeed?.(simSpeed);

// initialise event-rate controls
(panel as any).setEventRateMode?.(eventRateMode);
(panel as any).setManualEventRate?.(manualEventsPerSecond);
controller.setEventRateMode?.(eventRateMode);
controller.setManualEventRate?.(manualEventsPerSecond);

panel.setIhppSimType?.(ihppSimType);
panel.setShowThinningBound?.(showBound);
panel.setPiecewiseGrid?.(pieceNx, pieceNy);