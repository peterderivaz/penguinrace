export const DEFAULT_TRAIL_SETTINGS = {
  circlesEnabled: true,
  ribbonEnabled: false,
  accumulationEnabled: false,
  intensity: 0.75,
  lifetime: 2.4,
  circleSize: 1.6,
  minCirclesPerSecond: 2,
  maxCirclesPerSecond: 14,
  ribbonWidth: 0.75,
  accumulationFade: 0.94,
};

export function createTrailManager() {
  const samples = [];
  let lastSample = null;

  return {
    update({ x, z, speed, heading, time }, settings = DEFAULT_TRAIL_SETTINGS) {
      const speedAmount = Math.abs(speed);
      const speedRatio = Math.min(1, speedAmount / 20.16);
      const minRate = Math.min(settings.minCirclesPerSecond, settings.maxCirclesPerSecond);
      const maxRate = Math.max(settings.minCirclesPerSecond, settings.maxCirclesPerSecond);
      const circlesPerSecond = mix(minRate, maxRate, speedRatio);
      const sampleInterval = 1 / Math.max(0.1, circlesPerSecond);
      const shouldSample = !lastSample ||
        time - lastSample.time >= sampleInterval;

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

function mix(a, b, t) {
  return a + (b - a) * t;
}
