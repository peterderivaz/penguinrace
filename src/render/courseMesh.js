export async function createCourseMesh({ altitudeUrl, maskUrl }) {
  const [altitudeData, maskData] = await Promise.all([
    loadImageData(altitudeUrl),
    loadImageData(maskUrl),
  ]);

  if (altitudeData.width !== maskData.width || altitudeData.height !== maskData.height) {
    throw new Error("Altitude and mask images must have matching dimensions.");
  }

  return buildMesh(altitudeData, maskData, 180);
}

async function loadImageData(imageUrl) {
  const image = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);

  return {
    width: canvas.width,
    height: canvas.height,
    pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
  };
}

function loadImage(imageUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = imageUrl;
  });
}

function buildMesh(altitudeData, maskData, columns) {
  const rows = Math.round(columns * (altitudeData.height / altitudeData.width));
  const bounds = {
    width: 100,
    depth: 100 * (altitudeData.height / altitudeData.width),
  };

  const heights = createHeightGrid(altitudeData, columns, rows);
  const vertices = [];
  const colors = [];
  const normals = [];

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      addTriangle(vertices, colors, normals, heights, maskData, bounds, columns, rows, x, y, 0, 0, 1, 0, 1, 1);
      addTriangle(vertices, colors, normals, heights, maskData, bounds, columns, rows, x, y, 0, 0, 1, 1, 0, 1);
    }
  }

  return {
    bounds,
    vertexCount: vertices.length / 3,
    positions: new Float32Array(vertices),
    colors: new Float32Array(colors),
    normals: new Float32Array(normals),
  };
}

function createHeightGrid(imageData, columns, rows) {
  const heights = [];
  for (let y = 0; y <= rows; y += 1) {
    const row = [];
    for (let x = 0; x <= columns; x += 1) {
      const sample = samplePixel(imageData, x / columns, y / rows);
      row.push((luminance(sample) - 0.45) * 8);
    }
    heights.push(row);
  }
  return heights;
}

function addTriangle(vertices, colors, normals, heights, imageData, bounds, columns, rows, cellX, cellY, ax, ay, bx, by, cx, cy) {
  addVertex(vertices, colors, normals, heights, imageData, bounds, columns, rows, cellX + ax, cellY + ay);
  addVertex(vertices, colors, normals, heights, imageData, bounds, columns, rows, cellX + bx, cellY + by);
  addVertex(vertices, colors, normals, heights, imageData, bounds, columns, rows, cellX + cx, cellY + cy);
}

function addVertex(vertices, colors, normals, heights, imageData, bounds, columns, rows, gridX, gridY) {
  const u = gridX / columns;
  const v = gridY / rows;
  const x = (u - 0.5) * bounds.width;
  const z = (v - 0.5) * bounds.depth;
  const y = heights[gridY][gridX];

  vertices.push(x, y, z);
  colors.push(...terrainColor(samplePixel(imageData, u, v)));
  normals.push(...normalAt(heights, gridX, gridY));
}

function normalAt(heights, x, y) {
  const left = heights[y][Math.max(0, x - 1)];
  const right = heights[y][Math.min(heights[y].length - 1, x + 1)];
  const down = heights[Math.max(0, y - 1)][x];
  const up = heights[Math.min(heights.length - 1, y + 1)][x];
  const normal = [left - right, 2.8, down - up];
  const length = Math.hypot(...normal) || 1;
  return normal.map((component) => component / length);
}

function samplePixel(imageData, u, v) {
  const x = Math.min(imageData.width - 1, Math.max(0, Math.round(u * (imageData.width - 1))));
  const y = Math.min(imageData.height - 1, Math.max(0, Math.round(v * (imageData.height - 1))));
  const offset = (y * imageData.width + x) * 4;
  return [
    imageData.pixels[offset] / 255,
    imageData.pixels[offset + 1] / 255,
    imageData.pixels[offset + 2] / 255,
  ];
}

function luminance([red, green, blue]) {
  return green;
}

function terrainColor([red, green, blue]) {
  const isImpassable = red > green * 1.3 && red > blue * 1.3;
  if (isImpassable) return [0.9, 0.96, 1.0];
  return [0.1, 0.36, 0.72];
}
