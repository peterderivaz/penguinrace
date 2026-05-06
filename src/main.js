import { createCourseMesh } from "./render/courseMesh.js";
import { loadGlbModel } from "./render/glbModel.js";
import { createRenderer } from "./render/webglRenderer.js";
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
    rotationY: -Math.PI * 0.5,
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
    const drawStartTime = performance.now();
    renderer.render({
      time,
      camera: controller.camera,
      shadowsEnabled: controls.shadowsEnabled,
      accurateTimingEnabled: controls.accurateTimingEnabled,
      waterAlpha: controls.waterAlpha,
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
  const translateY = pivot.y * scale - (m11 * pivot.y + m21 * pivot.z);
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
  const penguinYOffset = document.querySelector("#penguin-y-offset");
  const penguinYOffsetValue = document.querySelector("#penguin-y-offset-value");
  const waterAlpha = document.querySelector("#water-alpha");
  const waterAlphaValue = document.querySelector("#water-alpha-value");
  const shadowMapEnabled = document.querySelector("#shadow-map-enabled");
  const accurateTimingEnabled = document.querySelector("#accurate-timing-enabled");
  const fpsDisplay = document.querySelector("#control-fps");
  const drawLastDisplay = document.querySelector("#control-draw-last");
  const drawAverageDisplay = document.querySelector("#control-draw-average");
  const state = {
    penguinYOffset: Number(penguinYOffset.value),
    waterAlpha: Number(waterAlpha.value),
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
  bindNumericControl(penguinYOffset, penguinYOffsetValue, state.penguinYOffset, (value) => {
    state.penguinYOffset = value;
  });
  bindNumericControl(waterAlpha, waterAlphaValue, state.waterAlpha, (value) => {
    state.waterAlpha = value;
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
      syncControlValue(penguinYOffset, penguinYOffsetValue, state.penguinYOffset);
      syncControlValue(waterAlpha, waterAlphaValue, state.waterAlpha);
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
