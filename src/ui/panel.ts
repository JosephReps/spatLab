export type PanelModelType = "hpp" | "ihpp" | "lgcp" | "cscp" | "avcp";

export type PanelCallbacks = {
  onModelChange: (type: PanelModelType) => void;
  onDisplayModeChange: (mode: "none" | "solid" | "wireframe") => void;

  // Simulation speed
  onSpeedChange?: (speed: number) => void; 

  // Event rate (time driver)
  onEventRateModeChange?: (mode: "manual" | "intensity") => void;
  onManualEventRateChange?: (eventsPerSecond: number) => void;

  // Cox-process style models (LGCP/CSCP/AVCP)
  onRegenerateIntensity?: () => void;
  onCoxParamsChange?: (p: any) => void;

  onIhppSimTypeChange?: (mode: "global" | "piecewise") => void;
  onShowThinningBoundChange?: (show: boolean) => void;
  onPiecewiseGridChange?: (nx: number, ny: number) => void;
};

export function createPanel(cb: PanelCallbacks) {
  const root = document.createElement("div");
  root.style.position = "fixed";
  root.style.top = "12px";
  root.style.right = "12px";
  root.style.width = "260px";
  root.style.padding = "12px";
  root.style.borderRadius = "10px";
  root.style.background = "rgba(20,20,20,0.85)";
  root.style.color = "#fff";
  root.style.fontFamily = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  root.style.zIndex = "9999";

  // --- Model dropdown ---
  const title = document.createElement("div");
  title.textContent = "Model";
  title.style.fontWeight = "600";
  title.style.marginBottom = "8px";
  root.appendChild(title);

  const select = document.createElement("select");
  select.style.width = "100%";
  select.style.padding = "8px";
  select.style.borderRadius = "8px";
  select.style.border = "1px solid rgba(255,255,255,0.2)";
  select.style.background = "rgba(0,0,0,0.35)";
  select.style.color = "#fff";
  select.style.marginBottom = "10px";

  const optH = document.createElement("option");
  optH.value = "hpp";
  optH.textContent = "(HPP) Homogeneous PP";
  const optI = document.createElement("option");
  optI.value = "ihpp";
  optI.textContent = "(IHPP) Inhomogeneous PP";
  const optLGCP = document.createElement("option");
  optLGCP.value = "lgcp";
  optLGCP.textContent = "(LGCP) Log Gaussian Cox Process";
  const optCSCP = document.createElement("option");
  optCSCP.value = "cscp";
  optCSCP.textContent = "(CSCP) Chi-Square Cox Process";
  const optAVCP = document.createElement("option");
  optAVCP.value = "avcp";
  optAVCP.textContent = "(AVCP) Absolute-value Cox Process";

  select.appendChild(optH);
  select.appendChild(optI);
  select.appendChild(optLGCP);
  select.appendChild(optCSCP);
  select.appendChild(optAVCP);

  select.addEventListener("change", () => {
    const t = select.value as PanelModelType;
    // show thinning options for all non-HPP models
    simWrap.style.display = (t === "hpp") ? "none" : "block";

    coxWrap.style.display = (t === "lgcp" || t === "cscp" || t === "avcp") ? "block" : "none";
    (updateCoxSliderVisibility as any)?.();
    cb.onModelChange(t);
  });

  root.appendChild(select);

  // --- "Display intensity mesh" toggle ---
  const row = document.createElement("label");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.gap = "10px";
  row.style.userSelect = "none";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;

  const text = document.createElement("span");
  text.textContent = "Display intensity mesh";

  row.appendChild(checkbox);
  row.appendChild(text);
  root.appendChild(row);

  document.body.appendChild(root);

  // --- "Wireframe" toggle ---
  const wfRow = document.createElement("label");
  wfRow.style.display = "flex";
  wfRow.style.alignItems = "center";
  wfRow.style.gap = "10px";
  wfRow.style.userSelect = "none";
  wfRow.style.marginTop = "10px";

  const wfCheckbox = document.createElement("input");
  wfCheckbox.type = "checkbox";
  wfCheckbox.checked = true;
  wfCheckbox.disabled = false;

  const wfText = document.createElement("span");
  wfText.textContent = "Wireframe";

  wfRow.appendChild(wfCheckbox);
  wfRow.appendChild(wfText);
  root.appendChild(wfRow);

  // --- Simulation speed slider ---
  function makeLog10Slider(label: string, minExp: number, maxExp: number, stepExp: number, value: number) {
    const exp0 = Math.log10(Math.max(1e-300, value));
    const s = makeSlider(label, minExp, maxExp, stepExp, exp0, (e) => `10^${e.toFixed(2)} ≈ ${Math.pow(10, e).toExponential(2)}`);
    return s;
  }

  const speedSliderWrap = document.createElement("div");
  speedSliderWrap.style.marginTop = "10px";
  // Simulation speed -- disabled currently
  speedSliderWrap.style.display = "none";

  // Linear speed slider (0.01x .. 20x)
  const sSpeed = makeSlider(
    "Simulation speed",
    0.001,   // min
    1.2,   // max
    0.001,   // step
    1.0,    // default
    (v) => `${v.toFixed(2)}×`
  );

  sSpeed.inp.addEventListener("input", () => {
    cb.onSpeedChange?.(Number(sSpeed.inp.value));
  });

  speedSliderWrap.appendChild(sSpeed.wrap);
  root.appendChild(speedSliderWrap);

  // --- Event rate mode (Manual vs Intensity-based) ---
  const rateWrap = document.createElement("div");
  rateWrap.style.marginTop = "10px";

  const rateModeTitle = document.createElement("div");
  rateModeTitle.textContent = "Event rate";
  rateModeTitle.style.fontWeight = "600";
  rateModeTitle.style.fontSize = "12px";
  rateModeTitle.style.marginBottom = "6px";
  rateWrap.appendChild(rateModeTitle);

  const rateModeSelect = document.createElement("select");
  rateModeSelect.style.width = "100%";
  rateModeSelect.style.padding = "8px";
  rateModeSelect.style.borderRadius = "8px";
  rateModeSelect.style.border = "1px solid rgba(255,255,255,0.2)";
  rateModeSelect.style.background = "rgba(0,0,0,0.35)";
  rateModeSelect.style.color = "#fff";
  rateModeSelect.style.marginBottom = "8px";

  const optManual = document.createElement("option");
  optManual.value = "manual";
  optManual.textContent = "Manual";
  const optIntensity = document.createElement("option");
  optIntensity.value = "intensity";
  optIntensity.textContent = "Intensity-based";
  rateModeSelect.appendChild(optManual);
  rateModeSelect.appendChild(optIntensity);
  rateModeSelect.value = "manual";
  rateWrap.appendChild(rateModeSelect);

  const sManualRate = makeSlider(
    "Events / second",
    0.1,
    200,
    0.1,
    4,
    (v) => `${v.toFixed(1)}`
  );
  rateWrap.appendChild(sManualRate.wrap);
  root.appendChild(rateWrap);

  function updateManualRateEnabled() {
    const isManual = rateModeSelect.value === "manual";
    sManualRate.inp.disabled = !isManual;
    sManualRate.wrap.style.opacity = isManual ? "1" : "0.5";
    sManualRate.wrap.style.display = isManual ? "block" : "none";
  }

  rateModeSelect.addEventListener("change", () => {
    updateManualRateEnabled();
    cb.onEventRateModeChange?.(rateModeSelect.value as "manual" | "intensity");
    // Also push current manual rate so controller has it when switching back.
    cb.onManualEventRateChange?.(Number(sManualRate.inp.value));
  });

  sManualRate.inp.addEventListener("input", () => {
    cb.onManualEventRateChange?.(Number(sManualRate.inp.value));
  });

  updateManualRateEnabled();

  // --- Cox controls (LGCP / CSCP / AVCP) ---
  const coxWrap = document.createElement("div");
  coxWrap.style.display = "none";
  coxWrap.style.marginTop = "14px";
  coxWrap.style.paddingTop = "12px";
  coxWrap.style.borderTop = "1px solid rgba(255,255,255,0.12)";

  const coxTitle = document.createElement("div");
  coxTitle.textContent = "Intensity field";
  coxTitle.style.fontWeight = "600";
  coxTitle.style.marginBottom = "8px";
  coxWrap.appendChild(coxTitle);

  const regenBtn = document.createElement("button");
  regenBtn.textContent = "Generate new intensity surface";
  regenBtn.style.width = "100%";
  regenBtn.style.padding = "9px";
  regenBtn.style.borderRadius = "10px";
  regenBtn.style.border = "1px solid rgba(255,255,255,0.2)";
  regenBtn.style.background = "rgba(0,0,0,0.35)";
  regenBtn.style.color = "#fff";
  regenBtn.style.cursor = "pointer";
  regenBtn.addEventListener("click", () => cb.onRegenerateIntensity?.());

  coxWrap.appendChild(regenBtn);

// --- Cox sliders (shown for LGCP / CSCP / AVCP) ---
const sliderWrap = document.createElement("div");
sliderWrap.style.marginTop = "10px";

function makeSlider(label: string, min: number, max: number, step: number, value: number, fmt?: (v:number)=>string) {
  const wrap = document.createElement("div");
  wrap.style.marginTop = "10px";

  const top = document.createElement("div");
  top.style.display = "flex";
  top.style.justifyContent = "space-between";
  top.style.fontSize = "11px";
  top.style.opacity = "0.85";

  const lab = document.createElement("span");
  lab.textContent = label;

  const val = document.createElement("span");
  val.textContent = fmt ? fmt(value) : String(value);

  top.appendChild(lab);
  top.appendChild(val);

  const inp = document.createElement("input");
  inp.type = "range";
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(value);
  inp.style.width = "100%";

  inp.addEventListener("input", () => {
    const v = Number(inp.value);
    val.textContent = fmt ? fmt(v) : String(v);
  });

  wrap.appendChild(top);
  wrap.appendChild(inp);
  return { wrap, inp, setValue: (v:number)=>{ inp.value=String(v); val.textContent = fmt ? fmt(v) : String(v); } };
}

// Common: length-scale for the latent GRF (world units)
const sLen = makeSlider("Length scale", 5, 500, 5, 100, (v) => `${v.toFixed(0)}`);

// LGCP: mu, sigma (latent Gaussian)
const sMu = makeSlider("LGCP mu", -15, 2, 0.1, -10.5, (v) => v.toFixed(2));
const sSig = makeSlider("LGCP sigma", 0.1, 3.5, 0.05, 1.0, (v) => v.toFixed(2));

// Base intensity + Cox-specific scales (log sliders)
const sCscpScale = makeLog10Slider("CSCP scale", -12, -3, 0.05, 1e-6);
const sAvcpScale = makeLog10Slider("AVCP scale", -12, -3, 0.05, 1e-6);

// CSCP df
const sDf = makeSlider("CSCP df", 1, 10, 1, 3, (v) => `${Math.round(v)}`);

// Add to wrap (we'll show/hide depending on selected model)
sliderWrap.appendChild(sLen.wrap);
sliderWrap.appendChild(sMu.wrap);
sliderWrap.appendChild(sSig.wrap);
sliderWrap.appendChild(sCscpScale.wrap);
sliderWrap.appendChild(sDf.wrap);
sliderWrap.appendChild(sAvcpScale.wrap);

function emitCoxParams() {
  const kind = select.value as PanelModelType;
  const out: any = { lengthScale: Number(sLen.inp.value) };

  if (kind === "lgcp") {
    out.mu = Number(sMu.inp.value);
    out.sigma = Number(sSig.inp.value);
  } else if (kind === "cscp") {
    out.lengthScale = Number(sLen.inp.value);
    out.df = Math.round(Number(sDf.inp.value));
    out.cscpScale = Math.pow(10, Number(sCscpScale.inp.value));
  } else if (kind === "avcp") {
    out.lengthScale = Number(sLen.inp.value);
    out.mu = Number(sMu.inp.value);
    out.sigma = Number(sSig.inp.value);
    out.avcpScale = Math.pow(10, Number(sAvcpScale.inp.value));
  } else {
    return;
  }

  cb.onCoxParamsChange?.(out);
}

// On change -> re-generate intensity (since these are latent-field params)
const regenOn = (inp: HTMLInputElement) => {
  inp.addEventListener("change", () => {
    emitCoxParams();
    cb.onRegenerateIntensity?.();
  });
};

[sLen.inp, sMu.inp, sSig.inp, sCscpScale.inp, sDf.inp, sAvcpScale.inp].forEach(regenOn);

function updateCoxSliderVisibility() {
  const kind = select.value as PanelModelType;
  const show = (kind === "lgcp" || kind === "cscp" || kind === "avcp");
  sliderWrap.style.display = show ? "block" : "none";

  // Defaults: hide everything, then enable per kind
  const showMuSig = (kind === "lgcp" || kind === "avcp");
  sMu.wrap.style.display = showMuSig ? "block" : "none";
  sSig.wrap.style.display = showMuSig ? "block" : "none";

  const showDf = (kind === "cscp");
  sDf.wrap.style.display = showDf ? "block" : "none";
  sCscpScale.wrap.style.display = showDf ? "block" : "none";

  const showAv = (kind === "avcp");
  sAvcpScale.wrap.style.display = showAv ? "block" : "none";
}

// call once, and also whenever model selection changes
updateCoxSliderVisibility();

coxWrap.appendChild(sliderWrap);

  root.appendChild(coxWrap);

  // --- IHPP sim type dropdown (only shown for IHPP) ---
  const simWrap = document.createElement("div");
  simWrap.style.display = "none";
  simWrap.style.marginTop = "14px";
  simWrap.style.paddingTop = "12px";
  simWrap.style.borderTop = "1px solid rgba(255,255,255,0.12)";

  const simTitle = document.createElement("div");
  simTitle.textContent = "Simulation mode";
  simTitle.style.fontWeight = "600";
  simTitle.style.marginBottom = "6px";
  simWrap.appendChild(simTitle);

  const simSelect = document.createElement("select");
  simSelect.style.width = "100%";
  simSelect.style.padding = "8px";
  simSelect.style.borderRadius = "8px";
  simSelect.style.border = "1px solid rgba(255,255,255,0.2)";
  simSelect.style.background = "rgba(0,0,0,0.35)";
  simSelect.style.color = "#fff";

  const optG = document.createElement("option");
  optG.value = "global";
  optG.textContent = "Global thinning";

  const optP = document.createElement("option");
  optP.value = "piecewise";
  optP.textContent = "Piecewise thinning";

  simSelect.appendChild(optG);
  simSelect.appendChild(optP);

  simSelect.addEventListener("change", () => {
    cb.onIhppSimTypeChange?.(simSelect.value as "global" | "piecewise");
    updateGridEnabled();
  });

  simWrap.appendChild(simSelect);

  // --- Show bound checkbox ---
  const boundRow = document.createElement("label");
  boundRow.style.display = "flex";
  boundRow.style.alignItems = "center";
  boundRow.style.gap = "10px";
  boundRow.style.userSelect = "none";
  boundRow.style.marginBottom = "10px";
  boundRow.style.marginTop = "10px";

  const boundCheckbox = document.createElement("input");
  boundCheckbox.type = "checkbox";
  boundCheckbox.checked = false;

  const boundText = document.createElement("span");
  boundText.textContent = "Show thinning bound";

  boundCheckbox.addEventListener("change", () => {
    cb.onShowThinningBoundChange?.(boundCheckbox.checked);
  });

  boundRow.appendChild(boundCheckbox);
  boundRow.appendChild(boundText);
  simWrap.appendChild(boundRow);

  // --- Grid resolution inputs (piecewise only) ---
  const gridRow = document.createElement("div");
  gridRow.style.display = "grid";
  gridRow.style.gridTemplateColumns = "40px 40px";
  gridRow.style.gap = "24px";
  gridRow.style.marginBottom = "10px";

  function makeNumInput(labelText: string, initial: number) {
    const wrap = document.createElement("div");

    const lab = document.createElement("div");
    lab.textContent = labelText;
    lab.style.fontSize = "11px";
    lab.style.opacity = "0.75";
    lab.style.marginBottom = "4px";
    lab.style.paddingLeft = "6px";

    const inp = document.createElement("input");
    inp.type = "number";
    inp.min = "1";
    inp.step = "1";
    inp.value = String(initial);
    inp.style.width = "100%";
    inp.style.padding = "8px";
    inp.style.borderRadius = "8px";
    inp.style.border = "1px solid rgba(255,255,255,0.2)";
    inp.style.background = "rgba(0,0,0,0.35)";
    inp.style.color = "#fff";

    wrap.appendChild(lab);
    wrap.appendChild(inp);
    return { wrap, inp };
  }

  const nxInp = makeNumInput("Nx", 20);
  const nyInp = makeNumInput("Ny", 20);

  gridRow.appendChild(nxInp.wrap);
  gridRow.appendChild(nyInp.wrap);
  simWrap.appendChild(gridRow);

  function emitGrid() {
    const nx = Math.max(1, Math.floor(Number(nxInp.inp.value)));
    const ny = Math.max(1, Math.floor(Number(nyInp.inp.value)));
    cb.onPiecewiseGridChange?.(nx, ny);
  }

  nxInp.inp.addEventListener("change", emitGrid);
  nyInp.inp.addEventListener("change", emitGrid);

  function updateGridEnabled() {
    const enabled = (simSelect.value === "piecewise");
    nxInp.inp.disabled = !enabled;
    nyInp.inp.disabled = !enabled;
    gridRow.style.opacity = enabled ? "1" : "0.5";
  }
  updateGridEnabled();

  root.appendChild(simWrap);

  // --- Thinning diagnostics (IHPP only) ---
  const thinWrap = document.createElement("div");
  thinWrap.style.marginTop = "14px";
  thinWrap.style.paddingTop = "12px";
  thinWrap.style.borderTop = "1px solid rgba(255,255,255,0.12)";
  thinWrap.style.display = "none";

  const thinTitle = document.createElement("div");
  thinTitle.textContent = "Thinning diagnostics";
  thinTitle.style.fontWeight = "600";
  thinTitle.style.marginBottom = "8px";
  thinWrap.appendChild(thinTitle);

  // --- Sim type row ---
  // const simRow = document.createElement("div");
  // simRow.style.marginBottom = "10px";

  // thinWrap.appendChild(simRow);

  // ---- End of thinning opts ----

  const lineOverall = document.createElement("div");
  lineOverall.style.fontSize = "12px";
  lineOverall.style.opacity = "0.9";
  lineOverall.style.marginBottom = "4px";
  thinWrap.appendChild(lineOverall);

  const lineLastN = document.createElement("div");
  lineLastN.style.fontSize = "12px";
  lineLastN.style.opacity = "0.9";
  thinWrap.appendChild(lineLastN);

  // ---- Plot 1 title ----
  const perEventTitle = document.createElement("div");
  perEventTitle.textContent = "Per event acceptance";
  perEventTitle.style.fontSize = "11px";
  perEventTitle.style.opacity = "0.75";
  perEventTitle.style.marginTop = "10px";
  perEventTitle.style.marginBottom = "4px";
  thinWrap.appendChild(perEventTitle);

  const sparkPerEvent = document.createElement("canvas");
  sparkPerEvent.width = 236;
  sparkPerEvent.height = 34;
  sparkPerEvent.style.width = "100%";
  sparkPerEvent.style.height = "34px";
  sparkPerEvent.style.borderRadius = "8px";
  sparkPerEvent.style.background = "rgba(0,0,0,0.25)";
  sparkPerEvent.style.border = "1px solid rgba(255,255,255,0.10)";
  thinWrap.appendChild(sparkPerEvent);

  // ---- Plot 2 title ----
  const rollingTitle = document.createElement("div");
  rollingTitle.textContent = "Average acceptance over last __ events"; // will be updated in setSamplingStats
  rollingTitle.style.fontSize = "11px";
  rollingTitle.style.opacity = "0.75";
  rollingTitle.style.marginTop = "10px";
  rollingTitle.style.marginBottom = "4px";
  thinWrap.appendChild(rollingTitle);

  const sparkRolling = document.createElement("canvas");
  sparkRolling.width = 236;
  sparkRolling.height = 34;
  sparkRolling.style.width = "100%";
  sparkRolling.style.height = "34px";
  sparkRolling.style.borderRadius = "8px";
  sparkRolling.style.background = "rgba(0,0,0,0.25)";
  sparkRolling.style.border = "1px solid rgba(255,255,255,0.10)";
  thinWrap.appendChild(sparkRolling);

  root.appendChild(thinWrap);

  // --- Event listeners for intensity / wireframe toggles ---
  let lastShown: "solid" | "wireframe" = "wireframe";

  function pushMode() {
    const show = checkbox.checked;
    wfCheckbox.disabled = !show;

    if (!show) {
      cb.onDisplayModeChange("none");
      return;
    }

    const mode: "solid" | "wireframe" = wfCheckbox.checked ? "wireframe" : "solid";
    lastShown = mode;
    cb.onDisplayModeChange(mode);
  }

  checkbox.addEventListener("change", () => {
    if (checkbox.checked) wfCheckbox.checked = (lastShown === "wireframe");
    pushMode();
  });

  wfCheckbox.addEventListener("change", () => pushMode());

  function renderSpark(canvas: HTMLCanvasElement, values: number[]) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // baseline
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h - 1);
    ctx.lineTo(w, h - 1);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (values.length === 0) return;

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();

    const n = values.length;
    for (let i = 0; i < n; i++) {
      const x = (i / Math.max(1, n - 1)) * (w - 2) + 1;
      const v = Math.max(0, Math.min(1, values[i]));
      const y = (1 - v) * (h - 2) + 1;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function setSamplingStats(
    stats: { accepted: number; rejected: number; attempts: number; attemptsHistory: number[] } | null
  ) {
    // Hide thinning panel for HPP (or before any IHPP events)
    if (!stats || stats.attemptsHistory.length === 0) {
      thinWrap.style.display = "none";
      renderSpark(sparkPerEvent, []);
      renderSpark(sparkRolling, []);
      return;
    }

    thinWrap.style.display = "block";

    const overall = stats.attempts > 0 ? stats.accepted / stats.attempts : 0;

    const N = 25; // change this if you want 15 etc
    rollingTitle.textContent = `Average acceptance over last ${N} events`;

    // overall + last N rates
    const tail = stats.attemptsHistory.slice(-N);
    const sumAttemptsTail = tail.reduce((a, b) => a + b, 0);
    const lastN = sumAttemptsTail > 0 ? (tail.length / sumAttemptsTail) : 0;

    lineOverall.textContent = `Overall acceptance rate: ${(overall * 100).toFixed(1)}%`;
    lineLastN.textContent = `Last ${N} acceptance rate: ${(lastN * 100).toFixed(1)}%`;

    // Spark 1: per-event acceptance
    const perEvent = stats.attemptsHistory.map(a => 1 / Math.max(1, a));

    // Spark 2: rolling-window acceptance (efficient rolling sum)
    const rolling: number[] = [];
    const H = stats.attemptsHistory;
    let sum = 0;
    for (let i = 0; i < H.length; i++) {
      sum += H[i];
      if (i >= N) sum -= H[i - N];
      const windowLen = Math.min(N, i + 1);
      rolling.push(sum > 0 ? (windowLen / sum) : 0);
    }

    // IMPORTANT: draw a fixed width to stop the right-edge "jump"
    const K = 120; // number of points drawn in sparkline (tweak if you want)
    renderSpark(sparkPerEvent, perEvent.slice(-K));
    renderSpark(sparkRolling, rolling.slice(-K));
  }

  return {
    root,
    select,
    checkbox,
    setSamplingStats,

    // IHPP controls
    setIhppSimType: (mode: "global" | "piecewise") => { simSelect.value = mode; (updateGridEnabled as any)(); },
    setShowThinningBound: (show: boolean) => { boundCheckbox.checked = show; },
    setPiecewiseGrid: (nx: number, ny: number) => { nxInp.inp.value = String(nx); nyInp.inp.value = String(ny); },
    setSpeed: (speed: number) => { sSpeed.setValue(speed); },

    // Event-rate controls
    setEventRateMode: (mode: "manual" | "intensity") => {
      rateModeSelect.value = mode;
      updateManualRateEnabled();
    },
    setManualEventRate: (eps: number) => { sManualRate.setValue(eps); },
  };
}