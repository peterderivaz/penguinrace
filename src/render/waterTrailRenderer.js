const TRAIL_LIFT = 0.08;
const CIRCLE_SEGMENTS = 32;
const ACCUMULATION_SIZE = 512;

export function createWaterTrailRenderer(gl, { bounds, waterLevel }) {
  const flatProgram = createProgram(gl, flatVertexShaderSource, flatFragmentShaderSource);
  const flatAttributes = {
    position: gl.getAttribLocation(flatProgram, "aPosition"),
    color: gl.getAttribLocation(flatProgram, "aColor"),
  };
  const flatUniforms = {
    matrix: gl.getUniformLocation(flatProgram, "uMatrix"),
  };
  const flatBuffers = {
    position: gl.createBuffer(),
    color: gl.createBuffer(),
  };
  const accumulation = createAccumulationRenderer(gl, { bounds });

  return {
    get accumulationTexture() {
      return accumulation?.texture ?? null;
    },
    renderOverlay({ viewProjectionMatrix, trailState, settings }) {
      if (!trailState || settings.intensity <= 0) return;

      gl.useProgram(flatProgram);
      gl.uniformMatrix4fv(flatUniforms.matrix, false, viewProjectionMatrix);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      if (settings.circlesEnabled) {
        drawFlatGeometry(gl, flatAttributes, flatBuffers, createCircleGeometry(trailState, settings, waterLevel));
      }

      if (settings.ribbonEnabled) {
        drawFlatGeometry(gl, flatAttributes, flatBuffers, createRibbonGeometry(trailState, settings, waterLevel));
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
    updateAccumulation({ trailState, settings, deltaSeconds }) {
      if (!accumulation || !settings.accumulationEnabled || !trailState?.samples.length) return false;
      accumulation.update({ trailState, settings, deltaSeconds });
      return true;
    },
  };
}

function createCircleGeometry(trailState, settings, waterLevel) {
  const positions = [];
  const colors = [];
  const y = waterLevel + TRAIL_LIFT;

  for (const sample of trailState.samples) {
    const ageRatio = ageRatioForSample(trailState, settings, sample);
    const speedRatio = Math.min(1, sample.speedAmount / 20.16);
    const radius = settings.circleSize * (0.35 + ageRatio * 1.45) * (0.75 + speedRatio * 0.45);
    const thickness = Math.max(0.08, radius * 0.18);
    const alpha = settings.intensity * (1 - ageRatio) * (0.18 + speedRatio * 0.82);
    if (alpha <= 0.01) continue;

    for (let segment = 0; segment < CIRCLE_SEGMENTS; segment += 1) {
      const a0 = segment / CIRCLE_SEGMENTS * Math.PI * 2;
      const a1 = (segment + 1) / CIRCLE_SEGMENTS * Math.PI * 2;
      const inner = Math.max(0, radius - thickness * 0.5);
      const outer = radius + thickness * 0.5;
      const points = [
        ringPoint(sample, y, inner, a0),
        ringPoint(sample, y, outer, a0),
        ringPoint(sample, y, outer, a1),
        ringPoint(sample, y, inner, a1),
      ];
      addQuad(positions, colors, points, [0.78, 0.95, 1.0, alpha]);
    }
  }

  return { positions, colors };
}

function createRibbonGeometry(trailState, settings, waterLevel) {
  const positions = [];
  const colors = [];
  const samples = trailState.samples;
  const y = waterLevel + TRAIL_LIFT * 1.35;
  if (samples.length < 2) return { positions, colors };

  for (let index = 0; index < samples.length - 1; index += 1) {
    const start = samples[index];
    const end = samples[index + 1];
    const tangentX = end.x - start.x;
    const tangentZ = end.z - start.z;
    const length = Math.hypot(tangentX, tangentZ);
    if (length < 0.001) continue;

    const sideX = -tangentZ / length;
    const sideZ = tangentX / length;
    const startWidth = ribbonWidthForSample(trailState, settings, start);
    const endWidth = ribbonWidthForSample(trailState, settings, end);
    const alpha = settings.intensity * (1 - ageRatioForSample(trailState, settings, start)) * 0.52;
    if (alpha <= 0.01) continue;

    addQuad(positions, colors, [
      { x: start.x + sideX * startWidth, y, z: start.z + sideZ * startWidth },
      { x: start.x - sideX * startWidth, y, z: start.z - sideZ * startWidth },
      { x: end.x - sideX * endWidth, y, z: end.z - sideZ * endWidth },
      { x: end.x + sideX * endWidth, y, z: end.z + sideZ * endWidth },
    ], [0.86, 0.98, 1.0, alpha]);
  }

  return { positions, colors };
}

function ribbonWidthForSample(trailState, settings, sample) {
  const ageRatio = ageRatioForSample(trailState, settings, sample);
  const speedRatio = Math.min(1, sample.speedAmount / 20.16);
  return settings.ribbonWidth * (0.35 + speedRatio * 0.95) * (1 - ageRatio) * 0.5;
}

function ringPoint(sample, y, radius, angle) {
  return {
    x: sample.x + Math.cos(angle) * radius,
    y,
    z: sample.z + Math.sin(angle) * radius,
  };
}

function addQuad(positions, colors, points, color) {
  addVertex(positions, colors, points[0], color);
  addVertex(positions, colors, points[1], color);
  addVertex(positions, colors, points[2], color);
  addVertex(positions, colors, points[0], color);
  addVertex(positions, colors, points[2], color);
  addVertex(positions, colors, points[3], color);
}

function addVertex(positions, colors, point, color) {
  positions.push(point.x, point.y, point.z);
  colors.push(...color);
}

function drawFlatGeometry(gl, attributes, buffers, geometry) {
  if (geometry.positions.length === 0) return;

  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.position);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geometry.positions), gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(attributes.position);
  gl.vertexAttribPointer(attributes.position, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.color);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geometry.colors), gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(attributes.color);
  gl.vertexAttribPointer(attributes.color, 4, gl.FLOAT, false, 0, 0);

  gl.drawArrays(gl.TRIANGLES, 0, geometry.positions.length / 3);
}

function ageRatioForSample(trailState, settings, sample) {
  return Math.min(1, Math.max(0, (trailState.time - sample.time) / settings.lifetime));
}

function createAccumulationRenderer(gl, { bounds }) {
  try {
    const stampProgram = createProgram(gl, stampVertexShaderSource, stampFragmentShaderSource);
    const stampAttributes = {
      position: gl.getAttribLocation(stampProgram, "aPosition"),
      texcoord: gl.getAttribLocation(stampProgram, "aTexcoord"),
    };
    const stampUniforms = {
      texture: gl.getUniformLocation(stampProgram, "uTexture"),
      fade: gl.getUniformLocation(stampProgram, "uFade"),
      stampCenter: gl.getUniformLocation(stampProgram, "uStampCenter"),
      stampRadius: gl.getUniformLocation(stampProgram, "uStampRadius"),
      stampIntensity: gl.getUniformLocation(stampProgram, "uStampIntensity"),
    };
    const quadBuffer = createFullscreenQuad(gl);
    const targets = [
      createRenderTexture(gl, ACCUMULATION_SIZE),
      createRenderTexture(gl, ACCUMULATION_SIZE),
    ];
    let readIndex = 0;
    let lastStampTime = -Infinity;

    clearTarget(gl, targets[0]);
    clearTarget(gl, targets[1]);

    return {
      get texture() {
        return targets[readIndex].texture;
      },
      update({ trailState, settings, deltaSeconds }) {
        const writeIndex = 1 - readIndex;
        const source = targets[readIndex];
        const target = targets[writeIndex];
        const fade = Math.pow(settings.accumulationFade, Math.max(0.1, deltaSeconds * 60));
        const latest = trailState.samples[trailState.samples.length - 1];
        const shouldStamp = latest && latest.time > lastStampTime && latest.speedAmount > 0.4;

        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, ACCUMULATION_SIZE, ACCUMULATION_SIZE);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.useProgram(stampProgram);
        bindFullscreenQuad(gl, quadBuffer, stampAttributes);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform1i(stampUniforms.texture, 0);
        gl.uniform1f(stampUniforms.fade, fade);
        gl.uniform2f(stampUniforms.stampCenter, shouldStamp ? latest.x / bounds.width + 0.5 : -10, shouldStamp ? latest.z / bounds.depth + 0.5 : -10);
        gl.uniform1f(stampUniforms.stampRadius, settings.circleSize / Math.max(bounds.width, bounds.depth) * 1.5);
        gl.uniform1f(stampUniforms.stampIntensity, settings.intensity * 0.42 * Math.min(1, latest?.speedAmount / 20.16 || 0));
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.enable(gl.DEPTH_TEST);

        if (shouldStamp) lastStampTime = latest.time;
        readIndex = writeIndex;
      },
    };
  } catch {
    return null;
  }
}

function createRenderTexture(gl, size) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error("Could not create trail accumulation framebuffer.");
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { framebuffer, texture, size };
}

function clearTarget(gl, target) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, target.size, target.size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function createFullscreenQuad(gl) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 0, 0,
    1, -1, 1, 0,
    1, 1, 1, 1,
    -1, -1, 0, 0,
    1, 1, 1, 1,
    -1, 1, 0, 1,
  ]), gl.STATIC_DRAW);
  return buffer;
}

function bindFullscreenQuad(gl, buffer, attributes) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(attributes.position);
  gl.vertexAttribPointer(attributes.position, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(attributes.texcoord);
  gl.vertexAttribPointer(attributes.texcoord, 2, gl.FLOAT, false, 16, 8);
}

function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return program;
}

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

const flatVertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec4 aColor;

  uniform mat4 uMatrix;

  varying vec4 vColor;

  void main() {
    vColor = aColor;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const flatFragmentShaderSource = `
  precision mediump float;

  varying vec4 vColor;

  void main() {
    gl_FragColor = vColor;
  }
`;

const stampVertexShaderSource = `
  attribute vec2 aPosition;
  attribute vec2 aTexcoord;

  varying vec2 vTexcoord;

  void main() {
    vTexcoord = aTexcoord;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

const stampFragmentShaderSource = `
  precision mediump float;

  uniform sampler2D uTexture;
  uniform float uFade;
  uniform vec2 uStampCenter;
  uniform float uStampRadius;
  uniform float uStampIntensity;
  varying vec2 vTexcoord;

  void main() {
    float existing = texture2D(uTexture, vTexcoord).r * uFade;
    float distanceToStamp = distance(vTexcoord, uStampCenter);
    float stamp = (1.0 - smoothstep(uStampRadius * 0.25, uStampRadius, distanceToStamp)) * uStampIntensity;
    float wake = clamp(existing + stamp, 0.0, 1.0);
    gl_FragColor = vec4(wake, wake, wake, wake);
  }
`;
