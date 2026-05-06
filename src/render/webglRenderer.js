import { createWaterTrailRenderer } from "./waterTrailRenderer.js";

export function createRenderer(canvas, mesh, options = {}) {
  const gl = canvas.getContext("webgl", { antialias: true });
  if (!gl) throw new Error("WebGL is not supported by this browser.");

  const terrainProgram = createProgram(gl, terrainVertexShaderSource, terrainFragmentShaderSource);
  const terrainAttributes = {
    position: gl.getAttribLocation(terrainProgram, "aPosition"),
    color: gl.getAttribLocation(terrainProgram, "aColor"),
    normal: gl.getAttribLocation(terrainProgram, "aNormal"),
    offTrack: gl.getAttribLocation(terrainProgram, "aOffTrack"),
  };
  const terrainUniforms = {
    matrix: gl.getUniformLocation(terrainProgram, "uMatrix"),
    lightMatrix: gl.getUniformLocation(terrainProgram, "uLightMatrix"),
    lightDirection: gl.getUniformLocation(terrainProgram, "uLightDirection"),
    shadowMap: gl.getUniformLocation(terrainProgram, "uShadowMap"),
    shadowTexelSize: gl.getUniformLocation(terrainProgram, "uShadowTexelSize"),
    shadowsEnabled: gl.getUniformLocation(terrainProgram, "uShadowsEnabled"),
    offTrackHeightBonus: gl.getUniformLocation(terrainProgram, "uOffTrackHeightBonus"),
    offTrackMinHeight: gl.getUniformLocation(terrainProgram, "uOffTrackMinHeight"),
  };
  const terrainBuffers = {
    position: createBuffer(gl, mesh.positions),
    color: createBuffer(gl, mesh.colors),
    normal: createBuffer(gl, mesh.normals),
    offTrack: createBuffer(gl, mesh.offTrack),
  };
  const edgeDistanceOverlayProgram = createProgram(gl, edgeDistanceOverlayVertexShaderSource, edgeDistanceOverlayFragmentShaderSource);
  const edgeDistanceOverlayAttributes = {
    position: gl.getAttribLocation(edgeDistanceOverlayProgram, "aPosition"),
    color: gl.getAttribLocation(edgeDistanceOverlayProgram, "aColor"),
  };
  const edgeDistanceOverlayUniforms = {
    matrix: gl.getUniformLocation(edgeDistanceOverlayProgram, "uMatrix"),
  };
  const edgeDistanceOverlayBuffers = mesh.edgeDistanceOverlay?.vertexCount ? {
    position: createBuffer(gl, mesh.edgeDistanceOverlay.positions),
    color: createBuffer(gl, mesh.edgeDistanceOverlay.colors),
  } : null;
  const edgeMarkerBuffers = mesh.edgeMarkers?.vertexCount ? {
    position: createBuffer(gl, mesh.edgeMarkers.positions),
    color: createBuffer(gl, mesh.edgeMarkers.colors),
    normal: createBuffer(gl, mesh.edgeMarkers.normals),
  } : null;
  const waterMeshBuffers = mesh.waterMesh?.vertexCount ? {
    position: createBuffer(gl, mesh.waterMesh.positions),
    texcoord: createBuffer(gl, mesh.waterMesh.texcoords),
    normal: createBuffer(gl, mesh.waterMesh.normals),
  } : null;

  const waterProgram = createProgram(gl, waterVertexShaderSource, waterFragmentShaderSource);
  const waterAttributes = {
    position: gl.getAttribLocation(waterProgram, "aPosition"),
    texcoord: gl.getAttribLocation(waterProgram, "aTexcoord"),
    normal: gl.getAttribLocation(waterProgram, "aNormal"),
  };
  const waterUniforms = {
    matrix: gl.getUniformLocation(waterProgram, "uMatrix"),
    lightDirection: gl.getUniformLocation(waterProgram, "uLightDirection"),
    texture: gl.getUniformLocation(waterProgram, "uTexture"),
    trailTexture: gl.getUniformLocation(waterProgram, "uTrailTexture"),
    time: gl.getUniformLocation(waterProgram, "uTime"),
    alpha: gl.getUniformLocation(waterProgram, "uAlpha"),
    bounds: gl.getUniformLocation(waterProgram, "uBounds"),
    trailIntensity: gl.getUniformLocation(waterProgram, "uTrailIntensity"),
    accumulationEnabled: gl.getUniformLocation(waterProgram, "uAccumulationEnabled"),
  };
  const waterTexture = createRepeatingTextureFromUrl(gl, options.waterTextureUrl);
  const emptyTrailTexture = createSolidTexture(gl, [0, 0, 0, 0]);
  const waterTrailRenderer = createWaterTrailRenderer(gl, {
    bounds: mesh.bounds,
    waterLevel: mesh.waterLevel,
  });

  const modelProgram = createProgram(gl, modelVertexShaderSource, modelFragmentShaderSource);
  const modelAttributes = {
    position: gl.getAttribLocation(modelProgram, "aPosition"),
    texcoord: gl.getAttribLocation(modelProgram, "aTexcoord"),
    normal: gl.getAttribLocation(modelProgram, "aNormal"),
  };
  const modelUniforms = {
    matrix: gl.getUniformLocation(modelProgram, "uMatrix"),
    modelMatrix: gl.getUniformLocation(modelProgram, "uModelMatrix"),
    lightDirection: gl.getUniformLocation(modelProgram, "uLightDirection"),
    texture: gl.getUniformLocation(modelProgram, "uTexture"),
  };
  const models = (options.models ?? []).map((modelInstance) => Object.assign(modelInstance, {
    buffers: {
      position: createBuffer(gl, modelInstance.model.positions),
      texcoord: createBuffer(gl, modelInstance.model.texcoords),
      normal: createBuffer(gl, modelInstance.model.normals),
    },
    texture: createTexture(gl, modelInstance.model.texture),
  }));
  const depthProgram = createProgram(gl, depthVertexShaderSource, depthFragmentShaderSource);
  const depthAttributes = {
    position: gl.getAttribLocation(depthProgram, "aPosition"),
  };
  const depthUniforms = {
    matrix: gl.getUniformLocation(depthProgram, "uMatrix"),
  };
  const shadowMap = createShadowMap(gl, 2048);
  let previousTrailTime = 0;

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.75, 0.9, 1.0, 1);

  return {
    render({ camera, time = 0, shadowsEnabled = true, accurateTimingEnabled = false, waterAlpha = 0.47, offTrackHeightBonus = 0, offTrackMinHeight = -10, edgeDistanceOverlayEnabled = false, trailState = null, trailSettings = null }) {
      resizeCanvasToDisplaySize(canvas);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const trailSeconds = time * 0.001;
      const trailDeltaSeconds = previousTrailTime > 0 ? trailSeconds - previousTrailTime : 1 / 60;
      previousTrailTime = trailSeconds;
      const aspect = canvas.width / canvas.height;
      const viewProjectionMatrix = createViewProjectionMatrix(camera, aspect);
      const lightDirection = normalize([0.55, 0.35, 0.3]);
      const lightMatrix = createLightProjectionMatrix(mesh.bounds, lightDirection);
      const shadowTexelSize = 1 / shadowMap.size;
      const accumulationEnabled = Boolean(trailSettings?.accumulationEnabled && waterTrailRenderer.updateAccumulation({
        trailState,
        settings: trailSettings,
        deltaSeconds: trailDeltaSeconds,
      }));

      if (shadowsEnabled) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMap.framebuffer);
        gl.viewport(0, 0, shadowMap.size, shadowMap.size);
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(depthProgram);

        for (const model of models) {
          bindAttribute(gl, model.buffers.position, depthAttributes.position, 3);
          gl.uniformMatrix4fv(depthUniforms.matrix, false, multiply(lightMatrix, createModelMatrix(model)));
          gl.drawArrays(gl.TRIANGLES, 0, model.model.vertexCount);
        }
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.75, 0.9, 1.0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(terrainProgram);
      bindAttribute(gl, terrainBuffers.position, terrainAttributes.position, 3);
      bindAttribute(gl, terrainBuffers.color, terrainAttributes.color, 3);
      bindAttribute(gl, terrainBuffers.normal, terrainAttributes.normal, 3);
      bindAttribute(gl, terrainBuffers.offTrack, terrainAttributes.offTrack, 1);
      gl.uniformMatrix4fv(terrainUniforms.matrix, false, viewProjectionMatrix);
      gl.uniformMatrix4fv(terrainUniforms.lightMatrix, false, lightMatrix);
      gl.uniform3fv(terrainUniforms.lightDirection, lightDirection);
      gl.uniform1i(terrainUniforms.shadowMap, 1);
      gl.uniform2f(terrainUniforms.shadowTexelSize, shadowTexelSize, shadowTexelSize);
      gl.uniform1i(terrainUniforms.shadowsEnabled, shadowsEnabled ? 1 : 0);
      gl.uniform1f(terrainUniforms.offTrackHeightBonus, offTrackHeightBonus);
      gl.uniform1f(terrainUniforms.offTrackMinHeight, offTrackMinHeight);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, shadowMap.texture);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);

      gl.useProgram(modelProgram);
      gl.uniform3fv(modelUniforms.lightDirection, lightDirection);
      gl.uniform1i(modelUniforms.texture, 0);
      for (const model of models) {
        bindAttribute(gl, model.buffers.position, modelAttributes.position, 3);
        bindAttribute(gl, model.buffers.texcoord, modelAttributes.texcoord, 2);
        bindAttribute(gl, model.buffers.normal, modelAttributes.normal, 3);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, model.texture);
        const modelMatrix = createModelMatrix(model);
        gl.uniformMatrix4fv(modelUniforms.modelMatrix, false, modelMatrix);
        gl.uniformMatrix4fv(modelUniforms.matrix, false, multiply(viewProjectionMatrix, modelMatrix));
        gl.drawArrays(gl.TRIANGLES, 0, model.model.vertexCount);
      }

      waterTrailRenderer.renderOverlay({
        viewProjectionMatrix,
        trailState,
        settings: trailSettings ?? { intensity: 0 },
      });

      if (waterMeshBuffers) {
        gl.useProgram(waterProgram);
        bindAttribute(gl, waterMeshBuffers.position, waterAttributes.position, 3);
        bindAttribute(gl, waterMeshBuffers.texcoord, waterAttributes.texcoord, 2);
        bindAttribute(gl, waterMeshBuffers.normal, waterAttributes.normal, 3);
        gl.uniformMatrix4fv(waterUniforms.matrix, false, viewProjectionMatrix);
        gl.uniform3fv(waterUniforms.lightDirection, lightDirection);
        gl.uniform1i(waterUniforms.texture, 2);
        gl.uniform1i(waterUniforms.trailTexture, 3);
        gl.uniform1f(waterUniforms.time, time * 0.001);
        gl.uniform1f(waterUniforms.alpha, waterAlpha);
        gl.uniform2f(waterUniforms.bounds, mesh.bounds.width, mesh.bounds.depth);
        gl.uniform1f(waterUniforms.trailIntensity, trailSettings?.intensity ?? 0);
        gl.uniform1i(waterUniforms.accumulationEnabled, accumulationEnabled ? 1 : 0);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, waterTexture);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, waterTrailRenderer.accumulationTexture ?? emptyTrailTexture);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.waterMesh.vertexCount);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      gl.useProgram(terrainProgram);
      if (edgeMarkerBuffers) {
        bindAttribute(gl, edgeMarkerBuffers.position, terrainAttributes.position, 3);
        bindAttribute(gl, edgeMarkerBuffers.color, terrainAttributes.color, 3);
        bindAttribute(gl, edgeMarkerBuffers.normal, terrainAttributes.normal, 3);
        bindConstantAttribute(gl, terrainAttributes.offTrack, 0);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.edgeMarkers.vertexCount);
      }

      if (edgeDistanceOverlayEnabled && edgeDistanceOverlayBuffers) {
        gl.useProgram(edgeDistanceOverlayProgram);
        bindAttribute(gl, edgeDistanceOverlayBuffers.position, edgeDistanceOverlayAttributes.position, 3);
        bindAttribute(gl, edgeDistanceOverlayBuffers.color, edgeDistanceOverlayAttributes.color, 4);
        gl.uniformMatrix4fv(edgeDistanceOverlayUniforms.matrix, false, viewProjectionMatrix);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.disable(gl.DEPTH_TEST);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.edgeDistanceOverlay.vertexCount);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      if (accurateTimingEnabled) {
        gl.finish();
      }
    },
  };
}

function createBuffer(gl, data) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buffer;
}

function bindAttribute(gl, buffer, location, size) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
}

function bindConstantAttribute(gl, location, value) {
  gl.disableVertexAttribArray(location);
  gl.vertexAttrib1f(location, value);
}

function createTexture(gl, bitmap) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  return texture;
}

function createSolidTexture(gl, color) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(color));
  return texture;
}

function createRepeatingTextureFromUrl(gl, url) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 150, 220, 140]));

  if (!url) return texture;

  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 1024;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  };
  image.src = url;

  return texture;
}

function createShadowMap(gl, size) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  const depthBuffer = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, size, size);

  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);

  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error("Could not create shadow map framebuffer.");
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    framebuffer,
    texture,
    size,
  };
}

function resizeCanvasToDisplaySize(canvas) {
  const width = Math.floor(canvas.clientWidth * window.devicePixelRatio);
  const height = Math.floor(canvas.clientHeight * window.devicePixelRatio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function createViewProjectionMatrix(camera, aspect) {
  const projection = orthographic(
    -camera.viewWidth * aspect * 0.5,
    camera.viewWidth * aspect * 0.5,
    -camera.viewWidth * 0.5,
    camera.viewWidth * 0.5,
    1,
    220,
  );
  const eye = [camera.x, 55, camera.z - camera.tilt];
  const target = [camera.x, 0, camera.z];
  return multiply(projection, lookAt(eye, target, [0, 1, 0]));
}

function createLightProjectionMatrix(bounds, lightDirection) {
  const projection = orthographic(-60, 60, -40, 40, 1, 180);
  const target = [0, 0, 0];
  const eye = [
    target[0] + lightDirection[0] * 85,
    target[1] + lightDirection[1] * 85,
    target[2] + lightDirection[2] * 85,
  ];
  return multiply(projection, lookAt(eye, target, [0, 0, -1]));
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

function orthographic(left, right, bottom, top, near, far) {
  return new Float32Array([
    2 / (right - left), 0, 0, 0,
    0, 2 / (top - bottom), 0, 0,
    0, 0, 2 / (near - far), 0,
    (left + right) / (left - right), (bottom + top) / (bottom - top), (near + far) / (near - far), 1,
  ]);
}

function lookAt(eye, target, up) {
  const zAxis = normalize(subtract(eye, target));
  const xAxis = normalize(cross(up, zAxis));
  const yAxis = cross(zAxis, xAxis);

  return new Float32Array([
    xAxis[0], yAxis[0], zAxis[0], 0,
    xAxis[1], yAxis[1], zAxis[1], 0,
    xAxis[2], yAxis[2], zAxis[2], 0,
    -dot(xAxis, eye), -dot(yAxis, eye), -dot(zAxis, eye), 1,
  ]);
}

function multiply(a, b) {
  const result = new Float32Array(16);
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      result[column * 4 + row] =
        a[0 * 4 + row] * b[column * 4 + 0] +
        a[1 * 4 + row] * b[column * 4 + 1] +
        a[2 * 4 + row] * b[column * 4 + 2] +
        a[3 * 4 + row] * b[column * 4 + 3];
    }
  }
  return result;
}

function createModelMatrix(model) {
  const scale = model.scale ?? 1;
  const rotationX = model.rotationX ?? 0;
  const rotationY = model.rotationY ?? 0;
  const rotationZ = model.rotationZ ?? 0;
  const pivot = model.pivot ?? { x: 0, y: 0, z: 0 };
  const cx = Math.cos(rotationX);
  const sx = Math.sin(rotationX);
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  const cz = Math.cos(rotationZ);
  const sz = Math.sin(rotationZ);
  const position = model.position;
  const base00 = cos * scale;
  const base01 = 0;
  const base02 = -sin * scale;
  const base10 = sx * sin * scale;
  const base11 = cx * scale;
  const base12 = sx * cos * scale;
  const base20 = cx * sin * scale;
  const base21 = -sx * scale;
  const base22 = cx * cos * scale;
  const m00 = cz * base00 - sz * base20;
  const m01 = cz * base01 - sz * base21;
  const m02 = cz * base02 - sz * base22;
  const m10 = base10;
  const m11 = base11;
  const m12 = base12;
  const m20 = sz * base00 + cz * base20;
  const m21 = sz * base01 + cz * base21;
  const m22 = sz * base02 + cz * base22;

  return new Float32Array([
    m00, m01, m02, 0,
    m10, m11, m12, 0,
    m20, m21, m22, 0,
    position.x - (m00 * pivot.x + m10 * pivot.y + m20 * pivot.z),
    position.y - (m01 * pivot.x + m11 * pivot.y + m21 * pivot.z),
    position.z - (m02 * pivot.x + m12 * pivot.y + m22 * pivot.z),
    1,
  ]);
}

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return vector.map((component) => component / length);
}

const terrainVertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  attribute vec3 aNormal;
  attribute float aOffTrack;

  uniform mat4 uMatrix;
  uniform mat4 uLightMatrix;
  uniform vec3 uLightDirection;
  uniform float uOffTrackHeightBonus;
  uniform float uOffTrackMinHeight;

  varying vec3 vColor;
  varying vec4 vShadowPosition;

  void main() {
    float light = max(dot(normalize(aNormal), normalize(uLightDirection)), 0.0);
    vec3 position = aPosition;
    if (aOffTrack > 0.5) {
      position.y = max(position.y + uOffTrackHeightBonus, uOffTrackMinHeight);
    }
    vColor = aColor * (0.55 + light * 0.55);
    vShadowPosition = uLightMatrix * vec4(position, 1.0);
    gl_Position = uMatrix * vec4(position, 1.0);
  }
`;

const terrainFragmentShaderSource = `
  precision mediump float;

  uniform sampler2D uShadowMap;
  uniform vec2 uShadowTexelSize;
  uniform bool uShadowsEnabled;

  varying vec3 vColor;
  varying vec4 vShadowPosition;

  float unpackDepth(vec4 color) {
    const vec4 bitShift = vec4(1.0 / 16777216.0, 1.0 / 65536.0, 1.0 / 256.0, 1.0);
    return dot(color, bitShift);
  }

  float shadowAmount(vec4 shadowPosition) {
    if (!uShadowsEnabled) {
      return 1.0;
    }

    vec3 projected = shadowPosition.xyz / shadowPosition.w;
    vec2 uv = projected.xy * 0.5 + 0.5;
    float currentDepth = projected.z * 0.5 + 0.5;

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      return 1.0;
    }

    float shadow = 0.0;
    float bias = 0.0012;
    for (int x = -2; x <= 2; x += 1) {
      for (int y = -2; y <= 2; y += 1) {
        vec2 offset = vec2(float(x), float(y)) * uShadowTexelSize;
        float closestDepth = unpackDepth(texture2D(uShadowMap, uv + offset));
        shadow += currentDepth - bias > closestDepth ? 0.35 : 1.0;
      }
    }

    return shadow / 25.0;
  }

  void main() {
    gl_FragColor = vec4(vColor * shadowAmount(vShadowPosition), 1.0);
  }
`;

const edgeDistanceOverlayVertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec4 aColor;

  uniform mat4 uMatrix;

  varying vec4 vColor;

  void main() {
    vColor = aColor;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const edgeDistanceOverlayFragmentShaderSource = `
  precision mediump float;

  varying vec4 vColor;

  void main() {
    gl_FragColor = vColor;
  }
`;

const modelVertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec2 aTexcoord;
  attribute vec3 aNormal;

  uniform mat4 uMatrix;
  uniform mat4 uModelMatrix;
  uniform vec3 uLightDirection;

  varying vec2 vTexcoord;
  varying float vLight;

  void main() {
    vec3 worldNormal = normalize((uModelMatrix * vec4(aNormal, 0.0)).xyz);
    vLight = 0.55 + max(dot(worldNormal, normalize(uLightDirection)), 0.0) * 0.55;
    vTexcoord = aTexcoord;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const modelFragmentShaderSource = `
  precision mediump float;

  uniform sampler2D uTexture;

  varying vec2 vTexcoord;
  varying float vLight;

  void main() {
    vec4 texel = texture2D(uTexture, vTexcoord);
    gl_FragColor = vec4(texel.rgb * vLight, texel.a);
  }
`;

const waterVertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec2 aTexcoord;
  attribute vec3 aNormal;

  uniform mat4 uMatrix;
  uniform vec3 uLightDirection;
  uniform float uTime;

  varying vec2 vTexcoord;
  varying float vLight;
  varying vec3 vWorldPosition;

  void main() {
    vTexcoord = aTexcoord + vec2(uTime * 0.018, uTime * 0.011);
    vLight = 0.72 + max(dot(normalize(aNormal), normalize(uLightDirection)), 0.0) * 0.18;
    vWorldPosition = aPosition;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const waterFragmentShaderSource = `
  precision mediump float;

  uniform sampler2D uTexture;
  uniform sampler2D uTrailTexture;
  uniform float uAlpha;
  uniform vec2 uBounds;
  uniform float uTrailIntensity;
  uniform bool uAccumulationEnabled;

  varying vec2 vTexcoord;
  varying float vLight;
  varying vec3 vWorldPosition;

  void main() {
    vec4 texel = texture2D(uTexture, vTexcoord);
    vec3 waterColor = mix(vec3(0.02, 0.22, 0.42), texel.rgb, 0.82) * vLight;
    if (uAccumulationEnabled) {
      vec2 trailUv = vec2(vWorldPosition.x / uBounds.x + 0.5, vWorldPosition.z / uBounds.y + 0.5);
      float trail = texture2D(uTrailTexture, trailUv).r;
      waterColor = mix(waterColor, vec3(0.78, 0.95, 1.0), clamp(trail * uTrailIntensity * 1.2, 0.0, 1.0));
    }
    gl_FragColor = vec4(waterColor, uAlpha);
  }
`;

const depthVertexShaderSource = `
  attribute vec3 aPosition;

  uniform mat4 uMatrix;

  void main() {
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const depthFragmentShaderSource = `
  precision highp float;

  vec4 packDepth(float depth) {
    const vec4 bitShift = vec4(16777216.0, 65536.0, 256.0, 1.0);
    const vec4 bitMask = vec4(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
    vec4 color = fract(depth * bitShift);
    color -= color.xxyz * bitMask;
    return color;
  }

  void main() {
    gl_FragColor = packDepth(gl_FragCoord.z);
  }
`;
