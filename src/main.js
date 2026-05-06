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
    rotationY: -Math.PI * 0.5,
    pivot: {
      x: 0,
      y: 0.55,
      z: 0.65,
    },
    scale: 1.2,
  };
  penguin.position.y = mesh.waterLevel - modelBottomYAtOrigin(penguin);
  const renderer = createRenderer(canvas, mesh, {
    models: [penguin],
    waterTextureUrl: WATER_TEXTURE_URL,
  });
  const controller = createPenguinController({
    penguin,
    course: mesh,
    startLocation: START_LOCATION,
  });
  let previousTime = 0;
  let raceStartTime = 0;
  const lapTimer = createLapTimer(START_LOCATION);

  function frame(time) {
    if (raceStartTime === 0) raceStartTime = time;
    const deltaSeconds = Math.min(0.05, (time - previousTime) / 1000 || 0);
    previousTime = time;
    controller.update(deltaSeconds);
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
    renderer.render({
      time,
      camera: controller.camera,
    });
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
