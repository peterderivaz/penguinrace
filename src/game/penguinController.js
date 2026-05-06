export function createPenguinController({ penguin, course, startLocation }) {
  const keys = new Set();
  const state = {
    x: startLocation.x,
    z: startLocation.z,
    heading: 0,
    speed: 0,
    hopVelocity: 0,
    hopHeight: 0,
    edgeConstraint: null,
  };
  const camera = {
    x: state.x,
    z: state.z,
    baseViewWidth: course.bounds.width * 0.17,
    viewWidth: course.bounds.width * 0.17,
    zoom: 1,
    minZoom: 1,
    maxZoom: 1.55,
    tilt: 14,
  };

  window.addEventListener("keydown", (event) => {
    if (isControlKey(event.key)) {
      event.preventDefault();
      keys.add(event.key);
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.key);
  });

  applyStateToPenguin(penguin, course, state, 0);

  return {
    camera,
    getTelemetry() {
      return {
        x: state.x,
        z: state.z,
        heading: state.heading,
        speed: state.speed,
      };
    },
    update(deltaSeconds) {
      const trackConstraint = course.trackConstraintAt(state.x, state.z);
      updateMovement(state, keys, deltaSeconds, trackConstraint.maxSpeedFactor);
      updateCameraTilt(camera, keys, deltaSeconds);
      movePenguin(state, course, deltaSeconds);
      state.edgeConstraint = course.trackConstraintAt(state.x, state.z);
      applyStateToPenguin(penguin, course, state, deltaSeconds);
      updateCamera(camera, state, course.bounds, deltaSeconds);
    },
  };
}

function updateMovement(state, keys, deltaSeconds, maxSpeedFactor) {
  const acceleration = 13.6;
  const deceleration = 24.32;
  const maxSpeed = 30.16 * maxSpeedFactor;
  const turnRate = 3;

  if (keys.has("ArrowUp")) state.speed += acceleration * deltaSeconds;
  if (keys.has("ArrowDown")) state.speed -= deceleration * deltaSeconds;

  state.speed = clamp(state.speed, -maxSpeed * 0.45, maxSpeed);

  const steering = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
  state.heading += steering * turnRate * deltaSeconds;
}

function updateCameraTilt(camera, keys, deltaSeconds) {
  const tiltRate = 24;
  const tiltInput = (keys.has("PageUp") ? 1 : 0) - (keys.has("PageDown") ? 1 : 0);
  camera.tilt = clamp(camera.tilt + tiltInput * tiltRate * deltaSeconds, 0, 202);
}

function movePenguin(state, course, deltaSeconds) {
  const substeps = Math.max(1, Math.ceil(Math.abs(state.speed) * deltaSeconds / 0.08));
  const stepSeconds = deltaSeconds / substeps;
  for (let step = 0; step < substeps; step += 1) {
    movePenguinStep(state, course, stepSeconds);
  }

  state.hopVelocity -= 13 * deltaSeconds;
  state.hopHeight = Math.max(0, state.hopHeight + state.hopVelocity * deltaSeconds);
  if (state.hopHeight === 0) state.hopVelocity = 0;
}

function movePenguinStep(state, course, deltaSeconds) {
  const deltaX = -Math.cos(state.heading) * state.speed * deltaSeconds;
  const deltaZ = -Math.sin(state.heading) * state.speed * deltaSeconds;
  state.x += deltaX;
  state.z += deltaZ;
  const constraint = course.trackConstraintAt(state.x, state.z);

  if (constraint.offAmount > 0) {
    const pushStrength = 22;
    const correction = constraint.offAmount * pushStrength * deltaSeconds;
    state.x += constraint.normalX * correction;
    state.z += constraint.normalZ * correction;
    state.speed = clamp(state.speed, -3, 20.16 * constraint.maxSpeedFactor);

    const movingOutward = deltaX * constraint.normalX + deltaZ * constraint.normalZ < 0;
    if (movingOutward) state.speed *= 1 - constraint.offAmount * 0.35;
    alignHeadingToEdge(state, constraint, deltaX, deltaZ);
    if (constraint.offAmount > 0.65) state.hopVelocity = Math.max(state.hopVelocity, 2.2 * constraint.offAmount);
  }
}

function alignHeadingToEdge(state, constraint, deltaX, deltaZ) {
  if (constraint.normalX === 0 && constraint.normalZ === 0) return;

  const tangentA = {
    x: -constraint.normalZ,
    z: constraint.normalX,
  };
  const tangentB = {
    x: constraint.normalZ,
    z: -constraint.normalX,
  };
  const travelX = deltaX || -Math.cos(state.heading) * state.speed;
  const travelZ = deltaZ || -Math.sin(state.heading) * state.speed;
  const tangent = travelX * tangentA.x + travelZ * tangentA.z > travelX * tangentB.x + travelZ * tangentB.z ? tangentA : tangentB;
  const targetHeading = Math.atan2(-tangent.z, -tangent.x);
  const blend = clamp(constraint.offAmount * 0.35, 0, 0.18);
  state.heading += shortestAngle(targetHeading - state.heading) * blend;
}

function shortestAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function applyStateToPenguin(penguin, course, state, deltaSeconds) {
  const speedRatio = clamp(Math.abs(state.speed) / 20.16, 0, 1);
  const baseRotationX = penguin.baseRotationX ?? penguin.rotationX ?? 0;
  const maxSpeedTilt = penguin.maxSpeedTilt ?? 0;
  penguin.rotationX = baseRotationX - maxSpeedTilt * speedRatio;
  penguin.rotationY = -state.heading - Math.PI * 0.5;
  penguin.rotationZ = smoothEdgeRoll(penguin, edgeAvoidanceRotation(penguin, state), deltaSeconds);
  const cos = Math.cos(penguin.rotationY);
  const sin = Math.sin(penguin.rotationY);
  const localOffsetX = penguin.xOffset ?? 0;
  const localOffsetZ = penguin.zOffset ?? 0;
  penguin.position.x = state.x + cos * localOffsetX + sin * localOffsetZ;
  penguin.position.z = state.z - sin * localOffsetX + cos * localOffsetZ;
}

function smoothEdgeRoll(penguin, targetRoll, deltaSeconds) {
  const currentRoll = penguin.rotationZ ?? 0;
  if (deltaSeconds <= 0) return targetRoll;

  const increasingRoll = Math.abs(targetRoll) > Math.abs(currentRoll) || targetRoll * currentRoll < 0;
  const speed = increasingRoll ? penguin.edgeRollIncreaseSpeed ?? 14 : penguin.edgeRollDecreaseSpeed ?? 3;
  const blend = 1 - Math.exp(-Math.max(0, speed) * deltaSeconds);
  return mix(currentRoll, targetRoll, blend);
}

function edgeAvoidanceRotation(penguin, state) {
  const constraint = state.edgeConstraint;
  if (!constraint || constraint.normalX === 0 && constraint.normalZ === 0) return 0;

  const activationDistance = Math.max(0.001, penguin.edgeRotateDistance ?? 0);
  const maxRotation = penguin.maxEdgeRotate ?? 0;
  const edgeRatio = clamp((activationDistance - constraint.edgeDistance) / activationDistance, 0, 1);
  if (edgeRatio <= 0) return 0;

  const sideX = Math.cos(-state.heading - Math.PI * 0.5);
  const sideZ = -Math.sin(-state.heading - Math.PI * 0.5);
  const sideAmount = clamp(constraint.normalX * sideX + constraint.normalZ * sideZ, -1, 1);
  return -sideAmount * maxRotation * smoothstep(0, 1, edgeRatio);
}

function updateCamera(camera, state, bounds, deltaSeconds) {
  const speedRatio = clamp(Math.abs(state.speed) / 20.16, 0, 1);
  const minZoom = Math.min(camera.minZoom, camera.maxZoom);
  const maxZoom = Math.max(camera.minZoom, camera.maxZoom);
  const targetZoom = mix(maxZoom, minZoom, speedRatio);
  const zoomRate = 1 - Math.exp(-3.5 * deltaSeconds);
  const leadDistance = 2.5 + speedRatio * 5.5;
  const targetX = state.x - Math.cos(state.heading) * leadDistance;
  const targetZ = state.z - Math.sin(state.heading) * leadDistance;
  camera.zoom += (targetZoom - camera.zoom) * zoomRate;
  camera.viewWidth = camera.baseViewWidth / camera.zoom;
  const halfView = camera.viewWidth * 0.5;
  const topViewPadding = halfView + 2;
  const bottomViewPadding = halfView;
  const followRate = 1 - Math.exp(-5 * deltaSeconds);

  camera.x += (clamp(targetX, -bounds.width * 0.5 + halfView, bounds.width * 0.5 - halfView) - camera.x) * followRate;
  camera.z += (clamp(targetZ, -bounds.depth * 0.5 + topViewPadding, bounds.depth * 0.5 - bottomViewPadding) - camera.z) * followRate;
}

function isControlKey(key) {
  return (
    key === "ArrowLeft" ||
    key === "ArrowRight" ||
    key === "ArrowUp" ||
    key === "ArrowDown" ||
    key === "PageUp" ||
    key === "PageDown"
  );
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
