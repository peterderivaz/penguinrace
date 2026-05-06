export function createPenguinController({ penguin, course, startLocation }) {
  const keys = new Set();
  const state = {
    x: startLocation.x,
    z: startLocation.z,
    heading: 0,
    speed: 0,
    hopVelocity: 0,
    hopHeight: 0,
  };
  const camera = {
    x: state.x,
    z: state.z,
    viewWidth: course.bounds.width * 0.17,
    tilt: 14,
  };

  window.addEventListener("keydown", (event) => {
    if (isMovementKey(event.key)) {
      event.preventDefault();
      keys.add(event.key);
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.key);
  });

  applyStateToPenguin(penguin, course, state);

  return {
    camera,
    update(deltaSeconds) {
      updateMovement(state, keys, deltaSeconds);
      movePenguin(state, course, deltaSeconds);
      applyStateToPenguin(penguin, course, state);
      updateCamera(camera, state, deltaSeconds);
    },
  };
}

function updateMovement(state, keys, deltaSeconds) {
  const acceleration = 17;
  const drag = 3.0;
  const maxSpeed = 14;
  const turnRate = 2.8;

  if (keys.has("ArrowUp")) state.speed += acceleration * deltaSeconds;
  if (keys.has("ArrowDown")) state.speed -= acceleration * deltaSeconds;

  state.speed = approach(state.speed, 0, drag * deltaSeconds);
  state.speed = clamp(state.speed, -maxSpeed * 0.45, maxSpeed);

  const steering = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
  const speedFactor = clamp(Math.abs(state.speed) / maxSpeed, 0.25, 1);
  state.heading += steering * turnRate * speedFactor * deltaSeconds;
}

function movePenguin(state, course, deltaSeconds) {
  const nextX = state.x - Math.cos(state.heading) * state.speed * deltaSeconds;
  const nextZ = state.z - Math.sin(state.heading) * state.speed * deltaSeconds;

  if (course.isOnTrack(nextX, nextZ)) {
    state.x = nextX;
    state.z = nextZ;
  } else {
    state.speed *= 0.25;
    state.hopVelocity = Math.max(state.hopVelocity, 3.2);
  }

  state.hopVelocity -= 13 * deltaSeconds;
  state.hopHeight = Math.max(0, state.hopHeight + state.hopVelocity * deltaSeconds);
  if (state.hopHeight === 0) state.hopVelocity = 0;
}

function applyStateToPenguin(penguin, course, state) {
  penguin.position.x = state.x;
  penguin.position.y = course.heightAt(state.x, state.z) + state.hopHeight + 0.05;
  penguin.position.z = state.z;
  penguin.rotationY = -state.heading - Math.PI * 0.5;
}

function updateCamera(camera, state, deltaSeconds) {
  const followRate = 1 - Math.exp(-8 * deltaSeconds);
  camera.x += (state.x - camera.x) * followRate;
  camera.z += (state.z - camera.z) * followRate;
}

function isMovementKey(key) {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
}

function approach(value, target, amount) {
  if (value < target) return Math.min(target, value + amount);
  if (value > target) return Math.max(target, value - amount);
  return target;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
