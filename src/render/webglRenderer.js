export function createRenderer(canvas, mesh, options = {}) {
  const gl = canvas.getContext("webgl", { antialias: true });
  if (!gl) throw new Error("WebGL is not supported by this browser.");

  const terrainProgram = createProgram(gl, terrainVertexShaderSource, terrainFragmentShaderSource);
  const terrainAttributes = {
    position: gl.getAttribLocation(terrainProgram, "aPosition"),
    color: gl.getAttribLocation(terrainProgram, "aColor"),
    normal: gl.getAttribLocation(terrainProgram, "aNormal"),
  };
  const terrainUniforms = {
    matrix: gl.getUniformLocation(terrainProgram, "uMatrix"),
    lightDirection: gl.getUniformLocation(terrainProgram, "uLightDirection"),
  };
  const terrainBuffers = {
    position: createBuffer(gl, mesh.positions),
    color: createBuffer(gl, mesh.colors),
    normal: createBuffer(gl, mesh.normals),
  };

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
  const models = (options.models ?? []).map((modelInstance) => ({
    ...modelInstance,
    buffers: {
      position: createBuffer(gl, modelInstance.model.positions),
      texcoord: createBuffer(gl, modelInstance.model.texcoords),
      normal: createBuffer(gl, modelInstance.model.normals),
    },
    texture: createTexture(gl, modelInstance.model.texture),
  }));

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.75, 0.9, 1.0, 1);

  return {
    render({ camera }) {
      resizeCanvasToDisplaySize(canvas);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = canvas.width / canvas.height;
      const viewProjectionMatrix = createViewProjectionMatrix(camera, aspect);
      const lightDirection = normalize([0.35, 0.7, 0.25]);

      gl.useProgram(terrainProgram);
      bindAttribute(gl, terrainBuffers.position, terrainAttributes.position, 3);
      bindAttribute(gl, terrainBuffers.color, terrainAttributes.color, 3);
      bindAttribute(gl, terrainBuffers.normal, terrainAttributes.normal, 3);
      gl.uniformMatrix4fv(terrainUniforms.matrix, false, viewProjectionMatrix);
      gl.uniform3fv(terrainUniforms.lightDirection, lightDirection);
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
  const target = [camera.x, 0, camera.z + 4];
  return multiply(projection, lookAt(eye, target, [0, 1, 0]));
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
  const cx = Math.cos(rotationX);
  const sx = Math.sin(rotationX);
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  const position = model.position;

  return new Float32Array([
    cos * scale, 0, -sin * scale, 0,
    sx * sin * scale, cx * scale, sx * cos * scale, 0,
    cx * sin * scale, -sx * scale, cx * cos * scale, 0,
    position.x, position.y, position.z, 1,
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

  uniform mat4 uMatrix;
  uniform vec3 uLightDirection;

  varying vec3 vColor;

  void main() {
    float light = max(dot(normalize(aNormal), normalize(uLightDirection)), 0.0);
    vColor = aColor * (0.55 + light * 0.55);
    gl_Position = uMatrix * vec4(aPosition, 1.0);
  }
`;

const terrainFragmentShaderSource = `
  precision mediump float;

  varying vec3 vColor;

  void main() {
    gl_FragColor = vec4(vColor, 1.0);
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
