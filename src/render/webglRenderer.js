export function createRenderer(canvas, mesh) {
  const gl = canvas.getContext("webgl", { antialias: true });
  if (!gl) throw new Error("WebGL is not supported by this browser.");

  const program = createProgram(gl, vertexShaderSource, fragmentShaderSource);
  const attributes = {
    position: gl.getAttribLocation(program, "aPosition"),
    color: gl.getAttribLocation(program, "aColor"),
    normal: gl.getAttribLocation(program, "aNormal"),
  };
  const uniforms = {
    matrix: gl.getUniformLocation(program, "uMatrix"),
    lightDirection: gl.getUniformLocation(program, "uLightDirection"),
  };

  const buffers = {
    position: createBuffer(gl, mesh.positions),
    color: createBuffer(gl, mesh.colors),
    normal: createBuffer(gl, mesh.normals),
  };

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.75, 0.9, 1.0, 1);

  return {
    render({ camera }) {
      resizeCanvasToDisplaySize(canvas);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);

      bindAttribute(gl, buffers.position, attributes.position, 3);
      bindAttribute(gl, buffers.color, attributes.color, 3);
      bindAttribute(gl, buffers.normal, attributes.normal, 3);

      const aspect = canvas.width / canvas.height;
      const matrix = createViewProjectionMatrix(camera, aspect);
      gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
      gl.uniform3fv(uniforms.lightDirection, normalize([0.35, 0.7, 0.25]));
      gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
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

const vertexShaderSource = `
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

const fragmentShaderSource = `
  precision mediump float;

  varying vec3 vColor;

  void main() {
    gl_FragColor = vec4(vColor, 1.0);
  }
`;
