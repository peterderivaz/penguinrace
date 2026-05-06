import { createCourseMesh } from "./render/courseMesh.js";
import { loadGlbModel } from "./render/glbModel.js";
import { createRenderer } from "./render/webglRenderer.js";
import { createPenguinController } from "./game/penguinController.js";

const ALTITUDE_URL = "./assets/levels/track2.png";
const MASK_URL = "./assets/levels/track1.png";
const PENGUIN_URL = "./assets/models/penguin.glb";
const START_LOCATION = {
  x: -4.3,
  z: 19.3,
};

async function start() {
  const canvas = document.querySelector("#race-view");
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
      y: mesh.heightAt(START_LOCATION.x, START_LOCATION.z) + 0.05,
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
  const renderer = createRenderer(canvas, mesh, {
    models: [penguin],
  });
  const controller = createPenguinController({
    penguin,
    course: mesh,
    startLocation: START_LOCATION,
  });
  let previousTime = 0;

  function frame(time) {
    const deltaSeconds = Math.min(0.05, (time - previousTime) / 1000 || 0);
    previousTime = time;
    controller.update(deltaSeconds);
    renderer.render({
      time,
      camera: controller.camera,
    });
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

start();
