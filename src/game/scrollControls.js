export function createScrollControls(bounds, options = {}) {
  const startLocation = options.startLocation ?? { x: 0, z: 0 };
  const camera = {
    x: startLocation.x,
    z: startLocation.z,
    viewWidth: bounds.width * 0.17,
    tilt: 14,
  };

  const keys = new Set();
  const scrollSpeed = bounds.width * 0.006;
  const tiltSpeed = bounds.width * 0.0025;
  const xLimit = Math.max(0, (bounds.width - camera.viewWidth) * 0.5);
  const zLimit = Math.max(0, (bounds.depth - camera.viewWidth) * 0.5);

  window.addEventListener("keydown", (event) => {
    if (isCameraKey(event.key)) {
      event.preventDefault();
      keys.add(event.key);
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.key);
  });

  return {
    camera,
    update() {
      if (keys.has("ArrowLeft")) camera.x += scrollSpeed;
      if (keys.has("ArrowRight")) camera.x -= scrollSpeed;
      if (keys.has("ArrowUp")) camera.z += scrollSpeed;
      if (keys.has("ArrowDown")) camera.z -= scrollSpeed;
      if (keys.has("PageUp")) camera.tilt += tiltSpeed;
      if (keys.has("PageDown")) camera.tilt -= tiltSpeed;

      camera.x = clamp(camera.x, -xLimit, xLimit);
      camera.z = clamp(camera.z, -zLimit, zLimit);
      camera.tilt = clamp(camera.tilt, 4, 80);
    },
  };
}

function isCameraKey(key) {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown" || key === "PageUp" || key === "PageDown";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
