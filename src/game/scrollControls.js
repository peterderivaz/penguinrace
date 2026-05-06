export function createScrollControls(bounds) {
  const camera = {
    x: 0,
    z: 0,
    viewWidth: bounds.width * 0.3,
  };

  const keys = new Set();
  const scrollSpeed = bounds.width * 0.006;
  const xLimit = Math.max(0, (bounds.width - camera.viewWidth) * 0.5);
  const zLimit = Math.max(0, (bounds.depth - camera.viewWidth) * 0.5);

  window.addEventListener("keydown", (event) => {
    if (isArrowKey(event.key)) {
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
      if (keys.has("ArrowLeft")) camera.x -= scrollSpeed;
      if (keys.has("ArrowRight")) camera.x += scrollSpeed;
      if (keys.has("ArrowUp")) camera.z -= scrollSpeed;
      if (keys.has("ArrowDown")) camera.z += scrollSpeed;

      camera.x = clamp(camera.x, -xLimit, xLimit);
      camera.z = clamp(camera.z, -zLimit, zLimit);
    },
  };
}

function isArrowKey(key) {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
