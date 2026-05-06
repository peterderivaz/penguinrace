import { createCourseMesh } from "./render/courseMesh.js";
import { loadGlbModel } from "./render/glbModel.js";
import { createRenderer } from "./render/webglRenderer.js";
import { createTrailManager, DEFAULT_TRAIL_SETTINGS } from "./render/waterTrails.js";
import { createPenguinController } from "./game/penguinController.js";

const ALTITUDE_URL = "./assets/levels/track2.png";
const MASK_URL = "./assets/levels/track1.png";
const PENGUIN_URL = "./assets/models/penguin.glb";
const WATER_TEXTURE_URL = "./assets/textures/water.png";
const START_LOCATION = {
  x: -4.3,
  z: 19.3,
};

async function start() {
  const canvas = document.querySelector("#race-view");
  const timeDisplay = document.querySelector("#track-time");
  const speedDisplay = document.querySelector("#track-speed");
  const lastLapDisplay = document.querySelector("#last-lap-time");
  const bestLapDisplay = document.querySelector("#best-lap-time");
  const [mesh, penguinModel] = await Promise.all([
    createCourseMesh({
      altitudeUrl: ALTITUDE_URL,
      maskUrl: MASK_URL,
    }),
    loadGlbModel(PENGUIN_URL),
  ]);
  const penguin = {
    model: penguinModel,
    position: {
      x: START_LOCATION.x,
      y: 0,
      z: START_LOCATION.z,
    },
    rotationX: Math.PI * 0.5,
    baseRotationX: Math.PI * 0.5,
    maxSpeedTilt: degreesToRadians(30),
    maxEdgeRotate: degreesToRadians(60),
    edgeRotateDistance: 20,
    edgeRollIncreaseSpeed: 14,
    edgeRollDecreaseSpeed: 3,
    rotationY: -Math.PI * 0.5,
    rotationZ: 0,
    xOffset: 0,
    zOffset: -0.5,
    pivot: {
      x: 0,
      y: 0.55,
      z: 0.65,
    },
    scale: 0.96,
  };
  penguin.position.y = mesh.waterLevel - modelBottomYAtOrigin(penguin);
  const basePenguinY = penguin.position.y;
  const renderer = createRenderer(canvas, mesh, {
    models: [penguin],
    waterTextureUrl: WATER_TEXTURE_URL,
  });
  const controller = createPenguinController({
    penguin,
    course: mesh,
    startLocation: START_LOCATION,
  });
  const controls = createControlPanel({
    camera: controller.camera,
    penguin,
  });
  const trailManager = createTrailManager();
  const drawStats = createDrawStats();
  let previousTime = 0;
  let raceStartTime = 0;
  const lapTimer = createLapTimer(START_LOCATION);

  function frame(time) {
    if (raceStartTime === 0) raceStartTime = time;
    const deltaSeconds = Math.min(0.05, (time - previousTime) / 1000 || 0);
    previousTime = time;
    controller.update(deltaSeconds);
    penguin.position.y = basePenguinY + controls.penguinYOffset;
    controls.sync();
    const telemetry = controller.getTelemetry();
    lapTimer.update({
      elapsedSeconds: (time - raceStartTime) / 1000,
      x: telemetry.x,
      z: telemetry.z,
    });
    updateHud({
      timeDisplay,
      speedDisplay,
      lastLapDisplay,
      bestLapDisplay,
      elapsedSeconds: lapTimer.currentLapSeconds,
      speed: telemetry.speed,
      lastLapSeconds: lapTimer.lastLapSeconds,
      bestLapSeconds: lapTimer.bestLapSeconds,
    });
    const trailTime = time * 0.001;
    trailManager.update({
      x: telemetry.x,
      z: telemetry.z,
      speed: telemetry.speed,
      heading: telemetry.heading,
      time: trailTime,
    }, controls.trailSettings);
    const drawStartTime = performance.now();
    renderer.render({
      time,
      camera: controller.camera,
      shadowsEnabled: controls.shadowsEnabled,
      accurateTimingEnabled: controls.accurateTimingEnabled,
      waterAlpha: controls.waterAlpha,
      offTrackHeightBonus: controls.offTrackHeightBonus,
      offTrackMinHeight: controls.offTrackMinHeight,
      edgeDistanceOverlayEnabled: controls.edgeDistanceOverlayEnabled,
      trailState: trailManager.getState(trailTime, controls.trailSettings),
      trailSettings: controls.trailSettings,
    });
    const drawMilliseconds = performance.now() - drawStartTime;
    drawStats.update({
      frameMilliseconds: deltaSeconds * 1000,
      drawMilliseconds,
    });
    controls.updateStats(drawStats);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

start();

function modelBottomYAtOrigin(model) {
  const scale = model.scale ?? 1;
  const rotationX = model.rotationX ?? 0;
  const cx = Math.cos(rotationX);
  const sx = Math.sin(rotationX);
  const pivot = model.pivot ?? { x: 0, y: 0, z: 0 };
  const m11 = cx * scale;
  const m21 = -sx * scale;
  const translateY = -(m11 * pivot.y + m21 * pivot.z);
  let minY = Infinity;

  for (let index = 0; index < model.model.positions.length; index += 3) {
    const y = model.model.positions[index + 1];
    const z = model.model.positions[index + 2];
    minY = Math.min(minY, m11 * y + m21 * z + translateY);
  }

  return minY;
}

function updateHud({ timeDisplay, speedDisplay, lastLapDisplay, bestLapDisplay, elapsedSeconds, speed, lastLapSeconds, bestLapSeconds }) {
  timeDisplay.textContent = formatRaceTime(elapsedSeconds);
  speedDisplay.textContent = Math.abs(speed).toFixed(1);
  lastLapDisplay.textContent = lastLapSeconds === null ? "--:--.--" : formatRaceTime(lastLapSeconds);
  bestLapDisplay.textContent = bestLapSeconds === null ? "--:--.--" : formatRaceTime(bestLapSeconds);
}

function createControlPanel({ camera, penguin }) {
  const panel = document.querySelector("#control-panel");
  const cameraTilt = document.querySelector("#camera-tilt");
  const cameraTiltValue = document.querySelector("#camera-tilt-value");
  const cameraMinZoom = document.querySelector("#camera-min-zoom");
  const cameraMinZoomValue = document.querySelector("#camera-min-zoom-value");
  const cameraMaxZoom = document.querySelector("#camera-max-zoom");
  const cameraMaxZoomValue = document.querySelector("#camera-max-zoom-value");
  const penguinMaxTilt = document.querySelector("#penguin-max-tilt");
  const penguinMaxTiltValue = document.querySelector("#penguin-max-tilt-value");
  const penguinMaxEdgeRotate = document.querySelector("#penguin-max-edge-rotate");
  const penguinMaxEdgeRotateValue = document.querySelector("#penguin-max-edge-rotate-value");
  const penguinEdgeRotateDistance = document.querySelector("#penguin-edge-rotate-distance");
  const penguinEdgeRotateDistanceValue = document.querySelector("#penguin-edge-rotate-distance-value");
  const penguinEdgeRollIncreaseSpeed = document.querySelector("#penguin-edge-roll-increase-speed");
  const penguinEdgeRollIncreaseSpeedValue = document.querySelector("#penguin-edge-roll-increase-speed-value");
  const penguinEdgeRollDecreaseSpeed = document.querySelector("#penguin-edge-roll-decrease-speed");
  const penguinEdgeRollDecreaseSpeedValue = document.querySelector("#penguin-edge-roll-decrease-speed-value");
  const penguinXOffset = document.querySelector("#penguin-x-offset");
  const penguinXOffsetValue = document.querySelector("#penguin-x-offset-value");
  const penguinZOffset = document.querySelector("#penguin-z-offset");
  const penguinZOffsetValue = document.querySelector("#penguin-z-offset-value");
  const penguinYOffset = document.querySelector("#penguin-y-offset");
  const penguinYOffsetValue = document.querySelector("#penguin-y-offset-value");
  const waterAlpha = document.querySelector("#water-alpha");
  const waterAlphaValue = document.querySelector("#water-alpha-value");
  const offTrackHeightBonus = document.querySelector("#off-track-height-bonus");
  const offTrackHeightBonusValue = document.querySelector("#off-track-height-bonus-value");
  const offTrackMinHeight = document.querySelector("#off-track-min-height");
  const offTrackMinHeightValue = document.querySelector("#off-track-min-height-value");
  const edgeDistanceOverlay = document.querySelector("#edge-distance-overlay");
  const trailCirclesEnabled = document.querySelector("#trail-circles-enabled");
  const trailRibbonEnabled = document.querySelector("#trail-ribbon-enabled");
  const trailAccumulationEnabled = document.querySelector("#trail-accumulation-enabled");
  const trailIntensity = document.querySelector("#trail-intensity");
  const trailIntensityValue = document.querySelector("#trail-intensity-value");
  const trailLifetime = document.querySelector("#trail-lifetime");
  const trailLifetimeValue = document.querySelector("#trail-lifetime-value");
  const trailCircleSize = document.querySelector("#trail-circle-size");
  const trailCircleSizeValue = document.querySelector("#trail-circle-size-value");
  const trailCircleSpacing = document.querySelector("#trail-circle-spacing");
  const trailCircleSpacingValue = document.querySelector("#trail-circle-spacing-value");
  const trailRibbonWidth = document.querySelector("#trail-ribbon-width");
  const trailRibbonWidthValue = document.querySelector("#trail-ribbon-width-value");
  const trailAccumulationFade = document.querySelector("#trail-accumulation-fade");
  const trailAccumulationFadeValue = document.querySelector("#trail-accumulation-fade-value");
  const shadowMapEnabled = document.querySelector("#shadow-map-enabled");
  const accurateTimingEnabled = document.querySelector("#accurate-timing-enabled");
  const fpsDisplay = document.querySelector("#control-fps");
  const drawLastDisplay = document.querySelector("#control-draw-last");
  const drawAverageDisplay = document.querySelector("#control-draw-average");
  const state = {
    penguinYOffset: Number(penguinYOffset.value),
    waterAlpha: Number(waterAlpha.value),
    offTrackHeightBonus: Number(offTrackHeightBonus.value),
    offTrackMinHeight: Number(offTrackMinHeight.value),
    edgeDistanceOverlayEnabled: edgeDistanceOverlay.getAttribute("aria-pressed") === "true",
    trailSettings: {
      ...DEFAULT_TRAIL_SETTINGS,
      circlesEnabled: trailCirclesEnabled.checked,
      ribbonEnabled: trailRibbonEnabled.checked,
      accumulationEnabled: trailAccumulationEnabled.checked,
      intensity: Number(trailIntensity.value),
      lifetime: Number(trailLifetime.value),
      circleSize: Number(trailCircleSize.value),
      circleSpacing: Number(trailCircleSpacing.value),
      ribbonWidth: Number(trailRibbonWidth.value),
      accumulationFade: Number(trailAccumulationFade.value),
    },
    shadowsEnabled: shadowMapEnabled.checked,
    accurateTimingEnabled: accurateTimingEnabled.checked,
  };

  bindNumericControl(cameraTilt, cameraTiltValue, camera.tilt, (value) => {
    camera.tilt = value;
  });
  bindNumericControl(cameraMinZoom, cameraMinZoomValue, camera.minZoom, (value) => {
    camera.minZoom = value;
  });
  bindNumericControl(cameraMaxZoom, cameraMaxZoomValue, camera.maxZoom, (value) => {
    camera.maxZoom = value;
  });
  bindNumericControl(penguinMaxTilt, penguinMaxTiltValue, radiansToDegrees(penguin.maxSpeedTilt), (value) => {
    penguin.maxSpeedTilt = degreesToRadians(value);
  });
  bindNumericControl(penguinMaxEdgeRotate, penguinMaxEdgeRotateValue, radiansToDegrees(penguin.maxEdgeRotate), (value) => {
    penguin.maxEdgeRotate = degreesToRadians(value);
  });
  bindNumericControl(penguinEdgeRotateDistance, penguinEdgeRotateDistanceValue, penguin.edgeRotateDistance, (value) => {
    penguin.edgeRotateDistance = value;
  });
  bindNumericControl(penguinEdgeRollIncreaseSpeed, penguinEdgeRollIncreaseSpeedValue, penguin.edgeRollIncreaseSpeed, (value) => {
    penguin.edgeRollIncreaseSpeed = value;
  });
  bindNumericControl(penguinEdgeRollDecreaseSpeed, penguinEdgeRollDecreaseSpeedValue, penguin.edgeRollDecreaseSpeed, (value) => {
    penguin.edgeRollDecreaseSpeed = value;
  });
  bindNumericControl(penguinXOffset, penguinXOffsetValue, penguin.xOffset, (value) => {
    penguin.xOffset = value;
  });
  bindNumericControl(penguinZOffset, penguinZOffsetValue, penguin.zOffset, (value) => {
    penguin.zOffset = value;
  });
  bindNumericControl(penguinYOffset, penguinYOffsetValue, state.penguinYOffset, (value) => {
    state.penguinYOffset = value;
  });
  bindNumericControl(waterAlpha, waterAlphaValue, state.waterAlpha, (value) => {
    state.waterAlpha = value;
  });
  bindNumericControl(offTrackHeightBonus, offTrackHeightBonusValue, state.offTrackHeightBonus, (value) => {
    state.offTrackHeightBonus = value;
  });
  bindNumericControl(offTrackMinHeight, offTrackMinHeightValue, state.offTrackMinHeight, (value) => {
    state.offTrackMinHeight = value;
  });
  edgeDistanceOverlay.addEventListener("click", () => {
    state.edgeDistanceOverlayEnabled = !state.edgeDistanceOverlayEnabled;
    syncToggleButton(edgeDistanceOverlay, state.edgeDistanceOverlayEnabled, "Hide edge distance heatmap", "Show edge distance heatmap");
  });
  bindNumericControl(trailIntensity, trailIntensityValue, state.trailSettings.intensity, (value) => {
    state.trailSettings.intensity = value;
  });
  bindNumericControl(trailLifetime, trailLifetimeValue, state.trailSettings.lifetime, (value) => {
    state.trailSettings.lifetime = value;
  });
  bindNumericControl(trailCircleSize, trailCircleSizeValue, state.trailSettings.circleSize, (value) => {
    state.trailSettings.circleSize = value;
  });
  bindNumericControl(trailCircleSpacing, trailCircleSpacingValue, state.trailSettings.circleSpacing, (value) => {
    state.trailSettings.circleSpacing = value;
  });
  bindNumericControl(trailRibbonWidth, trailRibbonWidthValue, state.trailSettings.ribbonWidth, (value) => {
    state.trailSettings.ribbonWidth = value;
  });
  bindNumericControl(trailAccumulationFade, trailAccumulationFadeValue, state.trailSettings.accumulationFade, (value) => {
    state.trailSettings.accumulationFade = value;
  });
  trailCirclesEnabled.addEventListener("change", () => {
    state.trailSettings.circlesEnabled = trailCirclesEnabled.checked;
  });
  trailRibbonEnabled.addEventListener("change", () => {
    state.trailSettings.ribbonEnabled = trailRibbonEnabled.checked;
  });
  trailAccumulationEnabled.addEventListener("change", () => {
    state.trailSettings.accumulationEnabled = trailAccumulationEnabled.checked;
  });
  shadowMapEnabled.addEventListener("change", () => {
    state.shadowsEnabled = shadowMapEnabled.checked;
  });
  accurateTimingEnabled.addEventListener("change", () => {
    state.accurateTimingEnabled = accurateTimingEnabled.checked;
  });

  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "h" || isTypingTarget(event.target)) return;
    event.preventDefault();
    panel.hidden = !panel.hidden;
  });

  return {
    get penguinYOffset() {
      return state.penguinYOffset;
    },
    get waterAlpha() {
      return state.waterAlpha;
    },
    get offTrackHeightBonus() {
      return state.offTrackHeightBonus;
    },
    get offTrackMinHeight() {
      return state.offTrackMinHeight;
    },
    get edgeDistanceOverlayEnabled() {
      return state.edgeDistanceOverlayEnabled;
    },
    get trailSettings() {
      return state.trailSettings;
    },
    get shadowsEnabled() {
      return state.shadowsEnabled;
    },
    get accurateTimingEnabled() {
      return state.accurateTimingEnabled;
    },
    sync() {
      syncControlValue(cameraTilt, cameraTiltValue, camera.tilt);
      syncControlValue(cameraMinZoom, cameraMinZoomValue, camera.minZoom);
      syncControlValue(cameraMaxZoom, cameraMaxZoomValue, camera.maxZoom);
      syncControlValue(penguinMaxTilt, penguinMaxTiltValue, radiansToDegrees(penguin.maxSpeedTilt));
      syncControlValue(penguinMaxEdgeRotate, penguinMaxEdgeRotateValue, radiansToDegrees(penguin.maxEdgeRotate));
      syncControlValue(penguinEdgeRotateDistance, penguinEdgeRotateDistanceValue, penguin.edgeRotateDistance);
      syncControlValue(penguinEdgeRollIncreaseSpeed, penguinEdgeRollIncreaseSpeedValue, penguin.edgeRollIncreaseSpeed);
      syncControlValue(penguinEdgeRollDecreaseSpeed, penguinEdgeRollDecreaseSpeedValue, penguin.edgeRollDecreaseSpeed);
      syncControlValue(penguinXOffset, penguinXOffsetValue, penguin.xOffset);
      syncControlValue(penguinZOffset, penguinZOffsetValue, penguin.zOffset);
      syncControlValue(penguinYOffset, penguinYOffsetValue, state.penguinYOffset);
      syncControlValue(waterAlpha, waterAlphaValue, state.waterAlpha);
      syncControlValue(offTrackHeightBonus, offTrackHeightBonusValue, state.offTrackHeightBonus);
      syncControlValue(offTrackMinHeight, offTrackMinHeightValue, state.offTrackMinHeight);
      syncToggleButton(edgeDistanceOverlay, state.edgeDistanceOverlayEnabled, "Hide edge distance heatmap", "Show edge distance heatmap");
      syncControlValue(trailIntensity, trailIntensityValue, state.trailSettings.intensity);
      syncControlValue(trailLifetime, trailLifetimeValue, state.trailSettings.lifetime);
      syncControlValue(trailCircleSize, trailCircleSizeValue, state.trailSettings.circleSize);
      syncControlValue(trailCircleSpacing, trailCircleSpacingValue, state.trailSettings.circleSpacing);
      syncControlValue(trailRibbonWidth, trailRibbonWidthValue, state.trailSettings.ribbonWidth);
      syncControlValue(trailAccumulationFade, trailAccumulationFadeValue, state.trailSettings.accumulationFade);
    },
    updateStats(stats) {
      fpsDisplay.textContent = stats.fps.toFixed(1);
      drawLastDisplay.textContent = `${stats.lastDrawMilliseconds.toFixed(2)} ms`;
      drawAverageDisplay.textContent = `${stats.averageDrawMilliseconds.toFixed(2)} ms`;
    },
  };
}

function createDrawStats() {
  const smoothing = 0.08;
  const state = {
    fps: 0,
    lastDrawMilliseconds: 0,
    averageDrawMilliseconds: 0,
  };

  return {
    get fps() {
      return state.fps;
    },
    get lastDrawMilliseconds() {
      return state.lastDrawMilliseconds;
    },
    get averageDrawMilliseconds() {
      return state.averageDrawMilliseconds;
    },
    update({ frameMilliseconds, drawMilliseconds }) {
      const frameFps = frameMilliseconds > 0 ? 1000 / frameMilliseconds : 0;
      state.fps = state.fps === 0 ? frameFps : mix(state.fps, frameFps, smoothing);
      state.lastDrawMilliseconds = drawMilliseconds;
      state.averageDrawMilliseconds = state.averageDrawMilliseconds === 0 ? drawMilliseconds : mix(state.averageDrawMilliseconds, drawMilliseconds, smoothing);
    },
  };
}

function bindNumericControl(rangeInput, numberInput, initialValue, onChange) {
  syncControlValue(rangeInput, numberInput, initialValue);

  const handleInput = (event) => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    const clampedValue = clamp(value, Number(rangeInput.min), Number(rangeInput.max));
    onChange(clampedValue);
    syncControlValue(rangeInput, numberInput, clampedValue);
  };

  rangeInput.addEventListener("input", handleInput);
  numberInput.addEventListener("input", handleInput);
}

function syncControlValue(rangeInput, numberInput, value) {
  const formatted = value.toFixed(Number(rangeInput.step) < 0.1 ? 2 : 1);
  rangeInput.value = String(value);
  numberInput.value = formatted;
}

function syncToggleButton(button, enabled, enabledLabel, disabledLabel) {
  button.setAttribute("aria-pressed", enabled ? "true" : "false");
  button.textContent = enabled ? enabledLabel : disabledLabel;
}

function isTypingTarget(target) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function degreesToRadians(degrees) {
  return degrees * Math.PI / 180;
}

function radiansToDegrees(radians) {
  return radians * 180 / Math.PI;
}

function formatRaceTime(elapsedSeconds) {
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = Math.floor(elapsedSeconds % 60);
  const hundredths = Math.floor((elapsedSeconds % 1) * 100);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
}

function createLapTimer(startLocation) {
  const gateRadius = 3.2;
  const resetRadius = 7.5;
  const minimumLapSeconds = 8;
  let armed = false;
  let lapStartSeconds = 0;
  let currentElapsedSeconds = 0;

  return {
    get currentLapSeconds() {
      return currentElapsedSeconds - lapStartSeconds;
    },
    lastLapSeconds: null,
    bestLapSeconds: null,
    update({ elapsedSeconds, x, z }) {
      currentElapsedSeconds = elapsedSeconds;
      const distanceFromStart = Math.hypot(x - startLocation.x, z - startLocation.z);

      if (!armed && distanceFromStart > resetRadius) {
        armed = true;
      }

      if (!armed || distanceFromStart > gateRadius) return;

      const lapSeconds = elapsedSeconds - lapStartSeconds;
      if (lapSeconds >= minimumLapSeconds) {
        this.lastLapSeconds = lapSeconds;
        this.bestLapSeconds = this.bestLapSeconds === null ? lapSeconds : Math.min(this.bestLapSeconds, lapSeconds);
        lapStartSeconds = elapsedSeconds;
        armed = false;
      }
    },
  };
}
