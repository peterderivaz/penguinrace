const TRACK_DISTANCE_GAUSSIAN_5 = [1, 4, 7, 4, 1];
const TRACK_DISTANCE_GAUSSIAN_TOTAL = 289;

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
  const trackDistanceField = createTrackDistanceField(maskData);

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
  const edgeMarkers = createTrackEdgeMarkers(trackDistanceField, bounds, heightAtWorld);

  return {
    bounds,
    vertexCount: vertices.length / 3,
    positions: new Float32Array(vertices),
    colors: new Float32Array(colors),
    normals: new Float32Array(normals),
    edgeMarkers,
    heightAt: heightAtWorld,
    isOnTrack: (worldX, worldZ) => isOnTrack(maskData, bounds, worldX, worldZ),
    trackConstraintAt: (worldX, worldZ) => trackConstraintAt(trackDistanceField, bounds, worldX, worldZ),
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

function createTrackDistanceField(maskData) {
  const width = maskData.width;
  const height = maskData.height;
  const cellCount = width * height;
  const onTrack = new Uint8Array(cellCount);
  const distance = new Int32Array(cellCount);
  const queue = new Int32Array(cellCount);
  let read = 0;
  let write = 0;

  distance.fill(-1);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      onTrack[index] = isImpassable(pixelAt(maskData, x, y)) ? 0 : 1;
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (!isTrackEdgeCell(onTrack, width, height, x, y)) continue;

      distance[index] = 0;
      queue[write] = index;
      write += 1;
    }
  }

  while (read < write) {
    const index = queue[read];
    read += 1;
    const x = index % width;
    const y = Math.floor(index / width);
    const nextDistance = distance[index] + 1;

    write = addDistanceNeighbor(distance, queue, width, height, x - 1, y, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x + 1, y, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x, y - 1, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x, y + 1, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x - 1, y - 1, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x + 1, y - 1, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x - 1, y + 1, nextDistance, write);
    write = addDistanceNeighbor(distance, queue, width, height, x + 1, y + 1, nextDistance, write);
  }

  const signed = new Float32Array(cellCount);
  for (let index = 0; index < cellCount; index += 1) {
    signed[index] = distance[index] * (onTrack[index] ? 1 : -1);
  }

  return {
    width,
    height,
    values: smoothDistanceField(signed, width, height),
  };
}

function isTrackEdgeCell(onTrack, width, height, x, y) {
  const index = y * width + x;
  const value = onTrack[index];
  return (
    x === 0 ||
    y === 0 ||
    x === width - 1 ||
    y === height - 1 ||
    onTrack[index - 1] !== value ||
    onTrack[index + 1] !== value ||
    onTrack[index - width] !== value ||
    onTrack[index + width] !== value ||
    onTrack[index - width - 1] !== value ||
    onTrack[index - width + 1] !== value ||
    onTrack[index + width - 1] !== value ||
    onTrack[index + width + 1] !== value
  );
}

function addDistanceNeighbor(distance, queue, width, height, x, y, nextDistance, write) {
  if (x < 0 || y < 0 || x >= width || y >= height) return write;

  const index = y * width + x;
  if (distance[index] !== -1) return write;

  distance[index] = nextDistance;
  queue[write] = index;
  return write + 1;
}

function smoothDistanceField(values, width, height) {
  const smoothed = new Float32Array(values.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let weightedDistance = 0;
      for (let offsetY = -2; offsetY <= 2; offsetY += 1) {
        for (let offsetX = -2; offsetX <= 2; offsetX += 1) {
          const sampleX = clamp(x + offsetX, 0, width - 1);
          const sampleY = clamp(y + offsetY, 0, height - 1);
          const weight = TRACK_DISTANCE_GAUSSIAN_5[offsetX + 2] * TRACK_DISTANCE_GAUSSIAN_5[offsetY + 2];
          weightedDistance += values[sampleY * width + sampleX] * weight;
        }
      }
      smoothed[y * width + x] = weightedDistance / TRACK_DISTANCE_GAUSSIAN_TOTAL;
    }
  }
  return smoothed;
}

function sampleTrackDistance(trackDistanceField, x, y) {
  if (x < 0 || y < 0 || x > trackDistanceField.width - 1 || y > trackDistanceField.height - 1) return -20;

  const clampedX = clamp(x, 0, trackDistanceField.width - 1);
  const clampedY = clamp(y, 0, trackDistanceField.height - 1);
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(trackDistanceField.width - 1, x0 + 1);
  const y1 = Math.min(trackDistanceField.height - 1, y0 + 1);
  const tx = clampedX - x0;
  const ty = clampedY - y0;
  const top = mix(trackDistanceField.values[y0 * trackDistanceField.width + x0], trackDistanceField.values[y0 * trackDistanceField.width + x1], tx);
  const bottom = mix(trackDistanceField.values[y1 * trackDistanceField.width + x0], trackDistanceField.values[y1 * trackDistanceField.width + x1], tx);
  return mix(top, bottom, ty);
}

function trackDistanceGradientAtPixel(trackDistanceField, x, y) {
  const sampleDistance = 1.5;
  return {
    x: sampleTrackDistance(trackDistanceField, x + sampleDistance, y) - sampleTrackDistance(trackDistanceField, x - sampleDistance, y),
    z: sampleTrackDistance(trackDistanceField, x, y + sampleDistance) - sampleTrackDistance(trackDistanceField, x, y - sampleDistance),
  };
}

function trackConstraintAt(trackDistanceField, bounds, worldX, worldZ) {
  const u = worldX / bounds.width + 0.5;
  const v = worldZ / bounds.depth + 0.5;
  const pixelX = u * (trackDistanceField.width - 1);
  const pixelY = v * (trackDistanceField.height - 1);
  const distance = sampleTrackDistance(trackDistanceField, pixelX, pixelY);
  const center = smoothstep(-2.5, 2.5, distance);
  const gradient = trackDistanceGradientAtPixel(trackDistanceField, pixelX, pixelY);
  const worldGradientX = gradient.x / (bounds.width / trackDistanceField.width);
  const worldGradientZ = gradient.z / (bounds.depth / trackDistanceField.height);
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

function createTrackEdgeMarkers(trackDistanceField, bounds, heightAtWorld) {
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
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x, y, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x + 1, y, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x + 1, y + 1, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x, y + 1, distanceCache),
      ];
      const segment = contourSegment(corners);
      if (!segment) continue;

      const edgeCenter = {
        x: (segment[0].x + segment[1].x) * 0.5,
        z: (segment[0].z + segment[1].z) * 0.5,
      };
      const edge = edgeFrameAt(trackDistanceField, bounds, edgeCenter, segment);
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

function edgeFrameAt(trackDistanceField, bounds, center, segment) {
  const u = center.x / bounds.width + 0.5;
  const v = center.z / bounds.depth + 0.5;
  const pixelX = u * (trackDistanceField.width - 1);
  const pixelY = v * (trackDistanceField.height - 1);
  const gradient = trackDistanceGradientAtPixel(trackDistanceField, pixelX, pixelY);
  const worldGradient = {
    x: gradient.x / (bounds.width / trackDistanceField.width),
    z: gradient.z / (bounds.depth / trackDistanceField.height),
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

function contourSample(trackDistanceField, bounds, columns, rows, x, y, distanceCache) {
  const u = x / columns;
  const v = y / rows;
  const key = `${x},${y}`;
  let value = distanceCache.get(key);
  if (value === undefined) {
    value = sampleTrackDistance(trackDistanceField, u * (trackDistanceField.width - 1), v * (trackDistanceField.height - 1));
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

function pixelAt(imageData, x, y) {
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
  if (isImpassable([red, green, blue])) return [0.9, 0.96, 1.0];
  return [0.1, 0.36, 0.72];
}

function isImpassable([red, green, blue]) {
  return red > green * 1.3 && red > blue * 1.3;
}
