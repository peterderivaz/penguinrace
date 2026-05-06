export const DEFAULT_TRAIL_SETTINGS = {
  circlesEnabled: true,
  ribbonEnabled: false,
  accumulationEnabled: false,
  intensity: 0.75,
  lifetime: 2.4,
  circleSize: 1.6,
  circleSpacing: 0.16,
  ribbonWidth: 0.75,
  accumulationFade: 0.94,
};

export function createTrailManager() {
  const samples = [];
  let lastSample = null;

  return {
    update({ x, z, speed, heading, time }, settings = DEFAULT_TRAIL_SETTINGS) {
      const speedAmount = Math.abs(speed);
      const circleSpacing = Math.max(0.01, settings.circleSpacing);
      const shouldSample = !lastSample ||
        Math.hypot(x - lastSample.x, z - lastSample.z) >= circleSpacing;

      if (shouldSample) {
        lastSample = {
          x,
          z,
          speed,
          speedAmount,
          heading,
          time,
        };
        samples.push(lastSample);
      }

      pruneSamples(samples, time, settings.lifetime);
    },
    getState(time, settings = DEFAULT_TRAIL_SETTINGS) {
      pruneSamples(samples, time, settings.lifetime);
      return {
        time,
        samples: samples.slice(),
      };
    },
  };
}

function pruneSamples(samples, time, lifetime) {
  while (samples.length > 0 && time - samples[0].time > lifetime) {
    samples.shift();
  }
}
