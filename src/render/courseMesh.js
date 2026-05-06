const TRACK_EDGE_THRESHOLD = 0.72;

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
  const heightAtWorld = (worldX, worldZ) => heightAt(heights, bounds, worldX, worldZ);
  const edgeMarkers = createTrackEdgeMarkers(maskData, bounds, heightAtWorld);

  return {
    bounds,
    vertexCount: vertices.length / 3,
    positions: new Float32Array(vertices),
    colors: new Float32Array(colors),
    normals: new Float32Array(normals),
    edgeMarkers,
    heightAt: heightAtWorld,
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
  const distance = smoothedSignedTrackDistanceAtPixel(maskData, pixelX, pixelY);
  const center = smoothPassabilityAtPixel(maskData, pixelX, pixelY);
  const gradient = signedDistanceGradientAtPixel(maskData, pixelX, pixelY);
  const worldGradientX = gradient.x / (bounds.width / maskData.width);
  const worldGradientZ = gradient.z / (bounds.depth / maskData.height);
  const gradientLength = Math.hypot(worldGradientX, worldGradientZ);
  const offAmount = clamp(-distance / 2.5, 0, 1);

  return {
    passability: center,
    offAmount,
    normalX: gradientLength > 0.0001 ? worldGradientX / gradientLength : 0,
    normalZ: gradientLength > 0.0001 ? worldGradientZ / gradientLength : 0,
    maxSpeedFactor: mix(0.35, 1, smoothstep(0.45, 0.95, center)),
  };
}

function createTrackEdgeMarkers(maskData, bounds, heightAtWorld) {
  const positions = [];
  const colors = [];
  const normals = [];
  const contourColumns = 420;
  const contourRows = Math.round(contourColumns * (bounds.depth / bounds.width));
  const minSpacing = 1.2;
  const markerLength = 0.84;
  const markerWidth = 0.1;
  const markerHeight = 0.14;
  const markerLift = 0.36;
  const markerInset = 0.24;
  const accepted = new Map();
  const distanceCache = new Map();

  for (let y = 0; y < contourRows; y += 1) {
    for (let x = 0; x < contourColumns; x += 1) {
      const corners = [
        contourSample(maskData, bounds, contourColumns, contourRows, x, y, distanceCache),
        contourSample(maskData, bounds, contourColumns, contourRows, x + 1, y, distanceCache),
        contourSample(maskData, bounds, contourColumns, contourRows, x + 1, y + 1, distanceCache),
        contourSample(maskData, bounds, contourColumns, contourRows, x, y + 1, distanceCache),
      ];
      const segment = contourSegment(corners);
      if (!segment) continue;

      const edgeCenter = {
        x: (segment[0].x + segment[1].x) * 0.5,
        z: (segment[0].z + segment[1].z) * 0.5,
      };
      const edge = edgeFrameAt(maskData, bounds, edgeCenter, segment);
      const center = {
        x: edgeCenter.x + edge.normal.x * markerInset,
        z: edgeCenter.z + edge.normal.z * markerInset,
      };
      if (hasNearbyMarker(accepted, center, minSpacing)) continue;

      const tangentLength = Math.hypot(edge.tangent.x, edge.tangent.z);
      if (tangentLength < 0.001) continue;

      addAcceptedMarker(accepted, center, minSpacing);
      addCuboid(
        positions,
        colors,
        normals,
        {
          x: center.x,
          y: heightAtWorld(center.x, center.z) + markerLift,
          z: center.z,
        },
        {
          x: edge.tangent.x / tangentLength,
          z: edge.tangent.z / tangentLength,
        },
        {
          length: markerLength,
          width: markerWidth,
          height: markerHeight,
        },
      );
    }
  }

  return {
    vertexCount: positions.length / 3,
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    normals: new Float32Array(normals),
  };
}

function edgeFrameAt(maskData, bounds, center, segment) {
  const u = center.x / bounds.width + 0.5;
  const v = center.z / bounds.depth + 0.5;
  const pixelX = u * (maskData.width - 1);
  const pixelY = v * (maskData.height - 1);
  const gradient = signedDistanceGradientAtPixel(maskData, pixelX, pixelY);
  const worldGradient = {
    x: gradient.x / (bounds.width / maskData.width),
    z: gradient.z / (bounds.depth / maskData.height),
  };
  const length = Math.hypot(worldGradient.x, worldGradient.z);

  if (length > 0.0001) {
    const normal = {
      x: worldGradient.x / length,
      z: worldGradient.z / length,
    };
    return {
      normal,
      tangent: {
        x: -normal.z,
        z: normal.x,
      },
    };
  }

  return {
    normal: { x: 0, z: 0 },
    tangent: {
      x: segment[1].x - segment[0].x,
      z: segment[1].z - segment[0].z,
    },
  };
}

function hasNearbyMarker(accepted, center, spacing) {
  const cell = markerCell(center, spacing);
  for (let z = cell.z - 1; z <= cell.z + 1; z += 1) {
    for (let x = cell.x - 1; x <= cell.x + 1; x += 1) {
      const bucket = accepted.get(`${x},${z}`) ?? [];
      if (bucket.some((point) => Math.hypot(point.x - center.x, point.z - center.z) < spacing)) return true;
    }
  }
  return false;
}

function addAcceptedMarker(accepted, center, spacing) {
  const cell = markerCell(center, spacing);
  const key = `${cell.x},${cell.z}`;
  const bucket = accepted.get(key) ?? [];
  bucket.push(center);
  accepted.set(key, bucket);
}

function markerCell(point, spacing) {
  return {
    x: Math.floor(point.x / spacing),
    z: Math.floor(point.z / spacing),
  };
}

function contourSample(maskData, bounds, columns, rows, x, y, distanceCache) {
  const u = x / columns;
  const v = y / rows;
  const key = `${x},${y}`;
  let value = distanceCache.get(key);
  if (value === undefined) {
    value = smoothedSignedTrackDistanceAtPixel(maskData, u * (maskData.width - 1), v * (maskData.height - 1));
    distanceCache.set(key, value);
  }

  return {
    x: (u - 0.5) * bounds.width,
    z: (v - 0.5) * bounds.depth,
    value,
  };
}

function contourSegment(corners) {
  const crossings = [];
  addCrossing(crossings, corners[0], corners[1]);
  addCrossing(crossings, corners[1], corners[2]);
  addCrossing(crossings, corners[2], corners[3]);
  addCrossing(crossings, corners[3], corners[0]);
  if (crossings.length < 2) return null;
  return [crossings[0], crossings[1]];
}

function addCrossing(crossings, a, b) {
  const aAbove = a.value >= 0;
  const bAbove = b.value >= 0;
  if (aAbove === bAbove) return;

  const t = -a.value / (b.value - a.value);
  crossings.push({
    x: mix(a.x, b.x, t),
    z: mix(a.z, b.z, t),
  });
}

function addCuboid(positions, colors, normals, center, tangent, size) {
  const side = {
    x: -tangent.z,
    z: tangent.x,
  };
  const halfLength = size.length * 0.5;
  const halfWidth = size.width * 0.5;
  const halfHeight = size.height * 0.5;
  const corners = [
    cuboidPoint(center, tangent, side, -halfLength, -halfWidth, -halfHeight),
    cuboidPoint(center, tangent, side, halfLength, -halfWidth, -halfHeight),
    cuboidPoint(center, tangent, side, halfLength, halfWidth, -halfHeight),
    cuboidPoint(center, tangent, side, -halfLength, halfWidth, -halfHeight),
    cuboidPoint(center, tangent, side, -halfLength, -halfWidth, halfHeight),
    cuboidPoint(center, tangent, side, halfLength, -halfWidth, halfHeight),
    cuboidPoint(center, tangent, side, halfLength, halfWidth, halfHeight),
    cuboidPoint(center, tangent, side, -halfLength, halfWidth, halfHeight),
  ];

  addCuboidFace(positions, colors, normals, corners, [0, 1, 2, 3], [0, -1, 0]);
  addCuboidFace(positions, colors, normals, corners, [4, 7, 6, 5], [0, 1, 0]);
  addCuboidFace(positions, colors, normals, corners, [0, 4, 5, 1], [-side.x, 0, -side.z]);
  addCuboidFace(positions, colors, normals, corners, [1, 5, 6, 2], [tangent.x, 0, tangent.z]);
  addCuboidFace(positions, colors, normals, corners, [2, 6, 7, 3], [side.x, 0, side.z]);
  addCuboidFace(positions, colors, normals, corners, [3, 7, 4, 0], [-tangent.x, 0, -tangent.z]);
}

function cuboidPoint(center, tangent, side, length, width, height) {
  return {
    x: center.x + tangent.x * length + side.x * width,
    y: center.y + height,
    z: center.z + tangent.z * length + side.z * width,
  };
}

function addCuboidFace(positions, colors, normals, corners, indices, normal) {
  addCuboidTriangle(positions, colors, normals, corners, indices[0], indices[1], indices[2], normal);
  addCuboidTriangle(positions, colors, normals, corners, indices[0], indices[2], indices[3], normal);
}

function addCuboidTriangle(positions, colors, normals, corners, a, b, c, normal) {
  for (const index of [a, b, c]) {
    const point = corners[index];
    positions.push(point.x, point.y, point.z);
    colors.push(1, 0.05, 0.03);
    normals.push(...normal);
  }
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

function smoothPassabilityAtPixel(imageData, x, y) {
  let weightedPassability = 0;
  let totalWeight = 0;
  const radius = 5;
  const sigma = 2.4;

  for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
    for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
      const distanceSquared = offsetX * offsetX + offsetY * offsetY;
      const weight = Math.exp(-distanceSquared / (2 * sigma * sigma));
      weightedPassability += passabilityAtPixel(imageData, x + offsetX, y + offsetY) * weight;
      totalWeight += weight;
    }
  }

  return weightedPassability / (totalWeight || 1);
}

function smoothedSignedTrackDistanceAtPixel(imageData, x, y) {
  const field = smoothPassabilityAtPixel(imageData, x, y) - TRACK_EDGE_THRESHOLD;
  const gradient = smoothPassabilityGradientAtPixel(imageData, x, y);
  const gradientLength = Math.hypot(gradient.x, gradient.z);
  return field / Math.max(gradientLength, 0.03);
}

function signedDistanceGradientAtPixel(imageData, x, y) {
  const sampleDistance = 1.75;
  return {
    x: smoothedSignedTrackDistanceAtPixel(imageData, x + sampleDistance, y) - smoothedSignedTrackDistanceAtPixel(imageData, x - sampleDistance, y),
    z: smoothedSignedTrackDistanceAtPixel(imageData, x, y + sampleDistance) - smoothedSignedTrackDistanceAtPixel(imageData, x, y - sampleDistance),
  };
}

function smoothPassabilityGradientAtPixel(imageData, x, y) {
  const sampleDistance = 1.75;
  return {
    x: smoothPassabilityAtPixel(imageData, x + sampleDistance, y) - smoothPassabilityAtPixel(imageData, x - sampleDistance, y),
    z: smoothPassabilityAtPixel(imageData, x, y + sampleDistance) - smoothPassabilityAtPixel(imageData, x, y - sampleDistance),
  };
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
