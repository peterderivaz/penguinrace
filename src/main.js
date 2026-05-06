import { createCourseMesh } from "./render/courseMesh.js";
import { createRenderer } from "./render/webglRenderer.js";
import { createScrollControls } from "./game/scrollControls.js";

const LEVEL_URL = "./assets/levels/track1.png";

async function start() {
  const canvas = document.querySelector("#race-view");
  const mesh = await createCourseMesh(LEVEL_URL);
  const renderer = createRenderer(canvas, mesh);
  const controls = createScrollControls(mesh.bounds);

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
