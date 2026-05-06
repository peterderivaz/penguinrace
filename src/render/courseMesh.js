const TRACK_DISTANCE_GAUSSIAN_7 = [1, 6, 15, 20, 15, 6, 1];
const TRACK_DISTANCE_GAUSSIAN_TOTAL = 4096;
const WATER_LEVEL_SAMPLE = {
  x: -4.3,
  z: 19.3,
};
const WATER_LEVEL_OFFSET = 2.2;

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
  const offTrack = [];

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      addTriangle(vertices, colors, normals, offTrack, heights, maskData, bounds, columns, rows, x, y, 0, 0, 1, 0, 1, 1);
      addTriangle(vertices, colors, normals, offTrack, heights, maskData, bounds, columns, rows, x, y, 0, 0, 1, 1, 0, 1);
    }
  }
  const heightAtWorld = (worldX, worldZ) => heightAt(heights, bounds, worldX, worldZ);
  const waterLevel = heightAtWorld(WATER_LEVEL_SAMPLE.x, WATER_LEVEL_SAMPLE.z) + WATER_LEVEL_OFFSET;
  const trackEdgeGeometry = createTrackEdgeGeometry(trackDistanceField, bounds, waterLevel);
  const edgeDistanceOverlay = createEdgeDistanceOverlay(trackDistanceField, bounds, heights);

  return {
    bounds,
    vertexCount: vertices.length / 3,
    positions: new Float32Array(vertices),
    colors: new Float32Array(colors),
    normals: new Float32Array(normals),
    offTrack: new Float32Array(offTrack),
    edgeDistanceOverlay,
    edgeMarkers: trackEdgeGeometry.markers,
    waterMesh: trackEdgeGeometry.waterMesh,
    waterLevel,
    heightAt: heightAtWorld,
    isOnTrack: (worldX, worldZ) => isOnTrack(maskData, bounds, worldX, worldZ),
    trackConstraintAt: (worldX, worldZ) => trackConstraintAt(trackDistanceField, bounds, worldX, worldZ),
  };
}

function createEdgeDistanceOverlay(trackDistanceField, bounds, heights) {
  const positions = [];
  const colors = [];
  const columns = 96;
  const rows = Math.round(columns * (bounds.depth / bounds.width));

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      addEdgeDistanceOverlayTriangle(positions, colors, trackDistanceField, bounds, heights, columns, rows, x, y, 0, 0, 1, 0, 1, 1);
      addEdgeDistanceOverlayTriangle(positions, colors, trackDistanceField, bounds, heights, columns, rows, x, y, 0, 0, 1, 1, 0, 1);
    }
  }

  return {
    vertexCount: positions.length / 3,
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
  };
}

function addEdgeDistanceOverlayTriangle(positions, colors, trackDistanceField, bounds, heights, columns, rows, cellX, cellY, ax, ay, bx, by, cx, cy) {
  addEdgeDistanceOverlayVertex(positions, colors, trackDistanceField, bounds, heights, columns, rows, cellX + ax, cellY + ay);
  addEdgeDistanceOverlayVertex(positions, colors, trackDistanceField, bounds, heights, columns, rows, cellX + bx, cellY + by);
  addEdgeDistanceOverlayVertex(positions, colors, trackDistanceField, bounds, heights, columns, rows, cellX + cx, cellY + cy);
}

function addEdgeDistanceOverlayVertex(positions, colors, trackDistanceField, bounds, heights, columns, rows, gridX, gridY) {
  const u = gridX / columns;
  const v = gridY / rows;
  const x = (u - 0.5) * bounds.width;
  const z = (v - 0.5) * bounds.depth;
  const y = heightAt(heights, bounds, x, z) + 0.16;
  const distance = sampleTrackDistance(trackDistanceField, u * (trackDistanceField.width - 1), v * (trackDistanceField.height - 1));

  positions.push(x, y, z);
  colors.push(...edgeDistanceColor(distance));
}

function edgeDistanceColor(distance) {
  if (distance < 0) {
    const t = clamp(-distance / 12, 0, 1);
    return [1.0, mix(0.84, 0.08, t), mix(0.16, 0.02, t), 0.62];
  }

  const t = clamp(distance / 18, 0, 1);
  return [
    mix(1.0, 0.05, t),
    mix(0.98, 0.48, t),
    mix(0.25, 1.0, t),
    0.52,
  ];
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

function addTriangle(vertices, colors, normals, offTrack, heights, imageData, bounds, columns, rows, cellX, cellY, ax, ay, bx, by, cx, cy) {
  addVertex(vertices, colors, normals, offTrack, heights, imageData, bounds, columns, rows, cellX + ax, cellY + ay);
  addVertex(vertices, colors, normals, offTrack, heights, imageData, bounds, columns, rows, cellX + bx, cellY + by);
  addVertex(vertices, colors, normals, offTrack, heights, imageData, bounds, columns, rows, cellX + cx, cellY + cy);
}

function addVertex(vertices, colors, normals, offTrack, heights, imageData, bounds, columns, rows, gridX, gridY) {
  const u = gridX / columns;
  const v = gridY / rows;
  const sample = samplePixel(imageData, u, v);
  const x = (u - 0.5) * bounds.width;
  const z = (v - 0.5) * bounds.depth;
  const y = heights[gridY][gridX];

  vertices.push(x, y, z);
  colors.push(...terrainColor(sample));
  normals.push(...normalAt(heights, gridX, gridY));
  offTrack.push(isImpassable(sample) ? 1 : 0);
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
      for (let offsetY = -3; offsetY <= 3; offsetY += 1) {
        for (let offsetX = -3; offsetX <= 3; offsetX += 1) {
          const sampleX = clamp(x + offsetX, 0, width - 1);
          const sampleY = clamp(y + offsetY, 0, height - 1);
          const weight = TRACK_DISTANCE_GAUSSIAN_7[offsetX + 3] * TRACK_DISTANCE_GAUSSIAN_7[offsetY + 3];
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
    edgeDistance: Math.max(0, distance),
    offAmount,
    normalX: gradientLength > 0.0001 ? worldGradientX / gradientLength : 0,
    normalZ: gradientLength > 0.0001 ? worldGradientZ / gradientLength : 0,
    maxSpeedFactor: mix(0.35, 1, smoothstep(0.45, 0.95, center)),
  };
}

function createTrackEdgeGeometry(trackDistanceField, bounds, waterLevel) {
  const positions = [];
  const colors = [];
  const normals = [];
  const waterEdgePoints = [];
  const contourColumns = 420;
  const contourRows = Math.round(contourColumns * (bounds.depth / bounds.width));
  const markerLength = 0.84;
  const markerWidth = 0.1;
  const markerHeight = 0.14;
  const markerLift = 0;
  const markerInset = 0.24;
  const distanceCache = new Map();
  const segments = [];

  for (let y = 0; y < contourRows; y += 1) {
    for (let x = 0; x < contourColumns; x += 1) {
      const corners = [
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x, y, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x + 1, y, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x + 1, y + 1, distanceCache),
        contourSample(trackDistanceField, bounds, contourColumns, contourRows, x, y + 1, distanceCache),
      ];
      segments.push(...contourSegments(corners));
    }
  }

  const polylines = stitchContourSegments(segments);
  for (const polyline of polylines) {
    addMarkersAlongPolyline(positions, colors, normals, waterEdgePoints, trackDistanceField, bounds, waterLevel, polyline, {
      markerLength,
      markerWidth,
      markerHeight,
      markerLift,
      markerInset,
    });
  }

  return {
    markers: {
      vertexCount: positions.length / 3,
      positions: new Float32Array(positions),
      colors: new Float32Array(colors),
      normals: new Float32Array(normals),
    },
    waterMesh: createTrackWaterMesh(trackDistanceField, bounds, waterLevel, waterEdgePoints),
  };
}

function stitchContourSegments(segments) {
  const links = new Map();

  for (const [a, b] of segments) {
    addContourLink(links, a, b);
    addContourLink(links, b, a);
  }

  const visitedEdges = new Set();
  const polylines = [];

  for (const [key, neighbors] of links) {
    for (const neighbor of neighbors) {
      const edgeKey = contourEdgeKey(key, neighbor.key);
      if (visitedEdges.has(edgeKey)) continue;

      visitedEdges.add(edgeKey);
      const line = [contourPointFromKey(key), neighbor.point];
      extendContourLine(line, links, visitedEdges, false);
      extendContourLine(line, links, visitedEdges, true);
      if (line.length > 1) polylines.push(line);
    }
  }

  return polylines;
}

function addContourLink(links, from, to) {
  const key = contourPointKey(from);
  const bucket = links.get(key) ?? [];
  bucket.push({
    key: contourPointKey(to),
    point: to,
  });
  links.set(key, bucket);
}

function extendContourLine(line, links, visitedEdges, prepend) {
  while (true) {
    const point = prepend ? line[0] : line[line.length - 1];
    const pointKey = contourPointKey(point);
    const next = (links.get(pointKey) ?? []).find((candidate) => !visitedEdges.has(contourEdgeKey(pointKey, candidate.key)));
    if (!next) return;

    visitedEdges.add(contourEdgeKey(pointKey, next.key));
    if (prepend) {
      line.unshift(next.point);
    } else {
      line.push(next.point);
    }
  }
}

function contourPointKey(point) {
  return `${Math.round(point.x * 1000)},${Math.round(point.z * 1000)}`;
}

function contourPointFromKey(key) {
  const [x, z] = key.split(",").map(Number);
  return {
    x: x / 1000,
    z: z / 1000,
  };
}

function contourEdgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function addMarkersAlongPolyline(positions, colors, normals, waterEdgePoints, trackDistanceField, bounds, waterLevel, polyline, options) {
  const lengths = createPolylineLengths(polyline);
  const totalLength = lengths[lengths.length - 1] ?? 0;
  if (totalLength < options.markerLength) return;
  const markerCount = Math.max(1, Math.round(totalLength / options.markerLength));
  const markerLength = totalLength / markerCount;

  for (let marker = 0; marker < markerCount; marker += 1) {
    const distance = marker * markerLength;
    const start = samplePolylineAtDistance(polyline, lengths, distance);
    const end = samplePolylineAtDistance(polyline, lengths, distance + markerLength);
    const markerEdge = createMarkerEdgeEndpoints(trackDistanceField, bounds, start, end, options.markerInset);
    if (!markerEdge) continue;

    waterEdgePoints.push(markerEdge.start, markerEdge.end);
    addEdgeMarkerCuboidBetweenEndpoints(positions, colors, normals, waterLevel, markerEdge.start, markerEdge.end, {
      ...options,
      markerLength,
    });
  }
}

function createPolylineLengths(polyline) {
  const lengths = [0];
  for (let index = 1; index < polyline.length; index += 1) {
    const previous = polyline[index - 1];
    const current = polyline[index];
    lengths.push(lengths[index - 1] + Math.hypot(current.x - previous.x, current.z - previous.z));
  }
  return lengths;
}

function samplePolylineAtDistance(polyline, lengths, distance) {
  if (isClosedPolyline(polyline) && distance >= lengths[lengths.length - 1]) return polyline[0];

  for (let index = 1; index < lengths.length; index += 1) {
    if (distance > lengths[index]) continue;

    const start = polyline[index - 1];
    const end = polyline[index];
    const segmentLength = lengths[index] - lengths[index - 1];
    const t = segmentLength > 0 ? (distance - lengths[index - 1]) / segmentLength : 0;
    return {
      x: mix(start.x, end.x, t),
      z: mix(start.z, end.z, t),
    };
  }

  return polyline[polyline.length - 1];
}

function isClosedPolyline(polyline) {
  const first = polyline[0];
  const last = polyline[polyline.length - 1];
  return Math.hypot(first.x - last.x, first.z - last.z) < 0.001;
}

function createMarkerEdgeEndpoints(trackDistanceField, bounds, edgeStart, edgeEnd, markerInset) {
  const fallbackTangent = {
    x: edgeEnd.x - edgeStart.x,
    z: edgeEnd.z - edgeStart.z,
  };
  const start = insetEdgePoint(trackDistanceField, bounds, edgeStart, fallbackTangent, markerInset);
  const end = insetEdgePoint(trackDistanceField, bounds, edgeEnd, fallbackTangent, markerInset);
  const tangent = {
    x: end.x - start.x,
    z: end.z - start.z,
  };
  const tangentLength = Math.hypot(tangent.x, tangent.z);
  if (tangentLength < 0.001) return null;

  return {
    start,
    end,
  };
}

function addEdgeMarkerCuboidBetweenEndpoints(positions, colors, normals, waterLevel, start, end, options) {
  const tangent = {
    x: end.x - start.x,
    z: end.z - start.z,
  };
  const tangentLength = Math.hypot(tangent.x, tangent.z);
  if (tangentLength < 0.001) return;

  const center = {
    x: (start.x + end.x) * 0.5,
    z: (start.z + end.z) * 0.5,
  };

  addCuboid(
    positions,
    colors,
    normals,
    {
      x: center.x,
      y: waterLevel + options.markerLift,
      z: center.z,
    },
    {
      x: tangent.x / tangentLength,
      z: tangent.z / tangentLength,
    },
    {
      length: tangentLength,
      width: options.markerWidth,
      height: options.markerHeight,
    },
  );
}

function createTrackWaterMesh(trackDistanceField, bounds, waterLevel, edgePoints) {
  const points = uniqueWaterMeshPoints([
    ...edgePoints,
    ...createInteriorWaterMeshPoints(trackDistanceField, bounds),
  ]);
  const triangles = delaunayTriangulate(points).filter((triangle) => isWaterTriangle(trackDistanceField, bounds, points, triangle));
  const positions = [];
  const texcoords = [];
  const normals = [];

  for (const triangle of triangles) {
    addWaterMeshTriangle(positions, texcoords, normals, points, waterLevel, triangle);
  }

  return {
    vertexCount: positions.length / 3,
    positions: new Float32Array(positions),
    texcoords: new Float32Array(texcoords),
    normals: new Float32Array(normals),
  };
}

function createInteriorWaterMeshPoints(trackDistanceField, bounds) {
  const points = [];
  const spacing = 1.6;
  for (let z = -bounds.depth * 0.5 + spacing; z < bounds.depth * 0.5; z += spacing) {
    for (let x = -bounds.width * 0.5 + spacing; x < bounds.width * 0.5; x += spacing) {
      if (distanceFieldAtWorld(trackDistanceField, bounds, x, z) > 0.7) {
        points.push({ x, z });
      }
    }
  }
  return points;
}

function uniqueWaterMeshPoints(points) {
  const unique = [];
  const keys = new Set();
  for (const point of points) {
    const key = `${Math.round(point.x * 100)},${Math.round(point.z * 100)}`;
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(point);
  }
  return unique;
}

function addWaterMeshTriangle(positions, texcoords, normals, points, waterLevel, triangle) {
  const textureScale = 8;
  for (const index of triangle) {
    const point = points[index];
    positions.push(point.x, waterLevel + 0.025, point.z);
    texcoords.push(point.x / textureScale, point.z / textureScale);
    normals.push(0, 1, 0);
  }
}

function isWaterTriangle(trackDistanceField, bounds, points, triangle) {
  const a = points[triangle[0]];
  const b = points[triangle[1]];
  const c = points[triangle[2]];
  const centroid = {
    x: (a.x + b.x + c.x) / 3,
    z: (a.z + b.z + c.z) / 3,
  };
  const longestEdge = Math.max(
    Math.hypot(a.x - b.x, a.z - b.z),
    Math.hypot(b.x - c.x, b.z - c.z),
    Math.hypot(c.x - a.x, c.z - a.z),
  );

  if (longestEdge > 5.2) return false;
  if (distanceFieldAtWorld(trackDistanceField, bounds, centroid.x, centroid.z) < -0.2) return false;

  const edgeSamples = [
    { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 },
    { x: (b.x + c.x) * 0.5, z: (b.z + c.z) * 0.5 },
    { x: (c.x + a.x) * 0.5, z: (c.z + a.z) * 0.5 },
  ];
  return edgeSamples.every((point) => distanceFieldAtWorld(trackDistanceField, bounds, point.x, point.z) > -0.8);
}

function delaunayTriangulate(inputPoints) {
  if (inputPoints.length < 3) return [];

  const points = inputPoints.map((point) => ({ x: point.x, z: point.z }));
  const bounds = points.reduce((result, point) => ({
    minX: Math.min(result.minX, point.x),
    maxX: Math.max(result.maxX, point.x),
    minZ: Math.min(result.minZ, point.z),
    maxZ: Math.max(result.maxZ, point.z),
  }), {
    minX: Infinity,
    maxX: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  });
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) || 1;
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;
  const superStart = points.length;
  points.push(
    { x: centerX - span * 20, z: centerZ - span * 2 },
    { x: centerX, z: centerZ + span * 20 },
    { x: centerX + span * 20, z: centerZ - span * 2 },
  );

  let triangles = [[superStart, superStart + 1, superStart + 2]];
  for (let pointIndex = 0; pointIndex < inputPoints.length; pointIndex += 1) {
    const point = points[pointIndex];
    const badTriangles = [];

    for (const triangle of triangles) {
      if (isPointInCircumcircle(point, points[triangle[0]], points[triangle[1]], points[triangle[2]])) {
        badTriangles.push(triangle);
      }
    }

    const polygon = uniqueBoundaryEdges(badTriangles);
    triangles = triangles.filter((triangle) => !badTriangles.includes(triangle));
    for (const [a, b] of polygon) {
      triangles.push([a, b, pointIndex]);
    }
  }

  return triangles.filter((triangle) => triangle.every((index) => index < inputPoints.length));
}

function uniqueBoundaryEdges(triangles) {
  const edges = new Map();
  for (const triangle of triangles) {
    addDelaunayEdge(edges, triangle[0], triangle[1]);
    addDelaunayEdge(edges, triangle[1], triangle[2]);
    addDelaunayEdge(edges, triangle[2], triangle[0]);
  }
  return [...edges.values()].filter((edge) => edge.count === 1).map((edge) => edge.indices);
}

function addDelaunayEdge(edges, a, b) {
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const edge = edges.get(key) ?? {
    indices: [a, b],
    count: 0,
  };
  edge.count += 1;
  edges.set(key, edge);
}

function isPointInCircumcircle(point, a, b, c) {
  const ax = a.x - point.x;
  const ay = a.z - point.z;
  const bx = b.x - point.x;
  const by = b.z - point.z;
  const cx = c.x - point.x;
  const cy = c.z - point.z;
  const determinant =
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay);
  const orientation = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  return orientation > 0 ? determinant > 0 : determinant < 0;
}

function distanceFieldAtWorld(trackDistanceField, bounds, worldX, worldZ) {
  const u = worldX / bounds.width + 0.5;
  const v = worldZ / bounds.depth + 0.5;
  return sampleTrackDistance(trackDistanceField, u * (trackDistanceField.width - 1), v * (trackDistanceField.height - 1));
}

function insetEdgePoint(trackDistanceField, bounds, point, fallbackTangent, inset) {
  const edge = edgeFrameAt(trackDistanceField, bounds, point, fallbackTangent);
  return {
    x: point.x + edge.normal.x * inset,
    z: point.z + edge.normal.z * inset,
  };
}

function edgeFrameAt(trackDistanceField, bounds, center, fallbackTangent) {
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
    tangent: fallbackTangent,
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

function contourSegments(corners) {
  const crossings = [];
  addCrossing(crossings, corners[0], corners[1]);
  addCrossing(crossings, corners[1], corners[2]);
  addCrossing(crossings, corners[2], corners[3]);
  addCrossing(crossings, corners[3], corners[0]);
  if (crossings.length < 2) return [];
  if (crossings.length === 2) return [[crossings[0], crossings[1]]];

  const centerValue = (corners[0].value + corners[1].value + corners[2].value + corners[3].value) * 0.25;
  if (centerValue >= 0) {
    return [
      [crossings[0], crossings[3]],
      [crossings[1], crossings[2]],
    ];
  }

  return [
    [crossings[0], crossings[1]],
    [crossings[2], crossings[3]],
  ];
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
