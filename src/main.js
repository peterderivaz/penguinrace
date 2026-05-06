import { createCourseMesh } from "./render/courseMesh.js";
import { createRenderer } from "./render/webglRenderer.js";
import { createScrollControls } from "./game/scrollControls.js";

const ALTITUDE_URL = "./assets/levels/track2.png";
const MASK_URL = "./assets/levels/track1.png";
const START_LOCATION = {
  x: -4.3,
  z: 19.3,
};

async function start() {
  const canvas = document.querySelector("#race-view");
  const mesh = await createCourseMesh({
    altitudeUrl: ALTITUDE_URL,
    maskUrl: MASK_URL,
  });
  const renderer = createRenderer(canvas, mesh);
  const controls = createScrollControls(mesh.bounds, {
    startLocation: START_LOCATION,
  });

  function frame(time) {
    controls.update();
    renderer.render({
      time,
      camera: controls.camera,
    });
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

start();
