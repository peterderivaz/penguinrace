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
    heightAt: (worldX, worldZ) => heightAt(heights, bounds, worldX, worldZ),
    isOnTrack: (worldX, worldZ) => isOnTrack(maskData, bounds, worldX, worldZ),
    trackConstraintAt: (worldX, worldZ) => trackConstraintAt(maskData, bounds, worldX, worldZ),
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

function heightAt(heights, bounds, worldX, worldZ) {
  const columns = heights[0].length - 1;
  const rows = heights.length - 1;
  const gridX = clamp((worldX / bounds.width + 0.5) * columns, 0, columns);
  const gridY = clamp((worldZ / bounds.depth + 0.5) * rows, 0, rows);
  const x0 = Math.floor(gridX);
  const y0 = Math.floor(gridY);
  const x1 = Math.min(columns, x0 + 1);
  const y1 = Math.min(rows, y0 + 1);
  const tx = gridX - x0;
  const ty = gridY - y0;
  const top = mix(heights[y0][x0], heights[y0][x1], tx);
  const bottom = mix(heights[y1][x0], heights[y1][x1], tx);
  return mix(top, bottom, ty);
}

function isOnTrack(maskData, bounds, worldX, worldZ) {
  if (worldX < -bounds.width * 0.5 || worldX > bounds.width * 0.5 || worldZ < -bounds.depth * 0.5 || worldZ > bounds.depth * 0.5) {
    return false;
  }

  const u = worldX / bounds.width + 0.5;
  const v = worldZ / bounds.depth + 0.5;
  return !isImpassable(samplePixel(maskData, u, v));
}

function trackConstraintAt(maskData, bounds, worldX, worldZ) {
  const u = worldX / bounds.width + 0.5;
  const v = worldZ / bounds.depth + 0.5;
  const pixelX = u * (maskData.width - 1);
  const pixelY = v * (maskData.height - 1);
  const center = passabilityAtPixel(maskData, pixelX, pixelY);
  let gradientX = 0;
  let gradientZ = 0;
  let totalWeight = 0;

  for (let offsetY = -2; offsetY <= 2; offsetY += 1) {
    for (let offsetX = -2; offsetX <= 2; offsetX += 1) {
      const distance = Math.hypot(offsetX, offsetY);
      const weight = 1 / (1 + distance);
      const passability = passabilityAtPixel(maskData, pixelX + offsetX, pixelY + offsetY);
      gradientX += passability * offsetX * weight;
      gradientZ += passability * offsetY * weight;
      totalWeight += weight;
    }
  }

  gradientX /= totalWeight || 1;
  gradientZ /= totalWeight || 1;

  const worldGradientX = gradientX / (bounds.width / maskData.width);
  const worldGradientZ = gradientZ / (bounds.depth / maskData.height);
  const gradientLength = Math.hypot(worldGradientX, worldGradientZ);
  const edgeThreshold = 0.72;
  const offAmount = clamp((edgeThreshold - center) / edgeThreshold, 0, 1);

  return {
    passability: center,
    offAmount,
    normalX: gradientLength > 0.0001 ? worldGradientX / gradientLength : 0,
    normalZ: gradientLength > 0.0001 ? worldGradientZ / gradientLength : 0,
    maxSpeedFactor: mix(0.35, 1, smoothstep(0.45, 0.95, center)),
  };
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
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

function samplePixelAt(imageData, x, y) {
  const clampedX = Math.min(imageData.width - 1, Math.max(0, x));
  const clampedY = Math.min(imageData.height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(imageData.width - 1, x0 + 1);
  const y1 = Math.min(imageData.height - 1, y0 + 1);
  const tx = clampedX - x0;
  const ty = clampedY - y0;
  const top = mixColor(pixelAt(imageData, x0, y0), pixelAt(imageData, x1, y0), tx);
  const bottom = mixColor(pixelAt(imageData, x0, y1), pixelAt(imageData, x1, y1), tx);
  return mixColor(top, bottom, ty);
}

function pixelAt(imageData, x, y) {
  const offset = (y * imageData.width + x) * 4;
  return [
    imageData.pixels[offset] / 255,
    imageData.pixels[offset + 1] / 255,
    imageData.pixels[offset + 2] / 255,
  ];
}

function mixColor(a, b, t) {
  return [
    mix(a[0], b[0], t),
    mix(a[1], b[1], t),
    mix(a[2], b[2], t),
  ];
}

function passabilityAtPixel(imageData, x, y) {
  if (x < 0 || x > imageData.width - 1 || y < 0 || y > imageData.height - 1) return 0;

  const [red, green, blue] = samplePixelAt(imageData, x, y);
  const nonRed = Math.max(green, blue);
  return clamp((nonRed * 1.3 - red) * 6 + 0.5, 0, 1);
}

function luminance([red, green, blue]) {
  return green;
}

function terrainColor([red, green, blue]) {
  if (isImpassable([red, green, blue])) return [0.9, 0.96, 1.0];
  return [0.1, 0.36, 0.72];
}

function isImpassable([red, green, blue]) {
  return red > green * 1.3 && red > blue * 1.3;
}
