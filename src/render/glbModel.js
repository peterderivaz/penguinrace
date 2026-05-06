export async function loadGlbModel(url) {
  const buffer = await fetch(url).then((response) => response.arrayBuffer());
  const { gltf, binaryChunk } = parseGlb(buffer);
  const primitive = gltf.meshes[0].primitives[0];
  const positions = readAccessor(gltf, binaryChunk, primitive.attributes.POSITION);
  const normals = readAccessor(gltf, binaryChunk, primitive.attributes.NORMAL);
  const texcoords = readAccessor(gltf, binaryChunk, primitive.attributes.TEXCOORD_0);
  const indices = readAccessor(gltf, binaryChunk, primitive.indices);
  const texture = await loadEmbeddedTexture(gltf, binaryChunk, primitive.material);

  return expandIndexedGeometry({
    positions,
    normals,
    texcoords,
    indices,
    texture,
  });
}

function parseGlb(buffer) {
  const dataView = new DataView(buffer);
  const magic = dataView.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error("Expected a GLB model.");

  let offset = 12;
  let gltf = null;
  let binaryChunk = null;

  while (offset < buffer.byteLength) {
    const chunkLength = dataView.getUint32(offset, true);
    const chunkType = dataView.getUint32(offset + 4, true);
    offset += 8;

    const chunk = buffer.slice(offset, offset + chunkLength);
    if (chunkType === 0x4e4f534a) {
      gltf = JSON.parse(new TextDecoder().decode(chunk).trim());
    } else if (chunkType === 0x004e4942) {
      binaryChunk = chunk;
    }

    offset += chunkLength;
  }

  if (!gltf || !binaryChunk) throw new Error("GLB is missing required chunks.");
  return { gltf, binaryChunk };
}

function readAccessor(gltf, binaryChunk, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  const bufferView = gltf.bufferViews[accessor.bufferView];
  const componentCount = componentsForType(accessor.type);
  const componentSize = bytesForComponent(accessor.componentType);
  const byteStride = bufferView.byteStride ?? componentCount * componentSize;
  const byteOffset = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const dataView = new DataView(binaryChunk, byteOffset, bufferView.byteLength - (accessor.byteOffset ?? 0));
  const values = [];

  for (let index = 0; index < accessor.count; index += 1) {
    const elementOffset = index * byteStride;
    for (let component = 0; component < componentCount; component += 1) {
      values.push(readComponent(dataView, elementOffset + component * componentSize, accessor.componentType));
    }
  }

  return {
    values,
    componentCount,
  };
}

async function loadEmbeddedTexture(gltf, binaryChunk, materialIndex) {
  const material = gltf.materials[materialIndex];
  const textureIndex = material?.pbrMetallicRoughness?.baseColorTexture?.index;
  if (textureIndex === undefined) return null;

  const imageIndex = gltf.textures[textureIndex].source;
  const image = gltf.images[imageIndex];
  const bufferView = gltf.bufferViews[image.bufferView];
  const byteOffset = bufferView.byteOffset ?? 0;
  const imageBytes = binaryChunk.slice(byteOffset, byteOffset + bufferView.byteLength);
  const blob = new Blob([imageBytes], { type: image.mimeType });
  return createImageBitmap(blob);
}

function expandIndexedGeometry({ positions, normals, texcoords, indices, texture }) {
  const expandedPositions = [];
  const expandedNormals = [];
  const expandedTexcoords = [];

  for (const vertexIndex of indices.values) {
    pushConvertedVec3(expandedPositions, positions, vertexIndex);
    pushConvertedVec3(expandedNormals, normals, vertexIndex);
    pushTuple(expandedTexcoords, texcoords, vertexIndex);
  }
  alignToGround(expandedPositions);

  return {
    vertexCount: indices.values.length,
    positions: new Float32Array(expandedPositions),
    normals: new Float32Array(expandedNormals),
    texcoords: new Float32Array(expandedTexcoords),
    texture,
  };
}

function alignToGround(positions) {
  let minY = Infinity;
  for (let index = 1; index < positions.length; index += 3) {
    minY = Math.min(minY, positions[index]);
  }
  for (let index = 1; index < positions.length; index += 3) {
    positions[index] -= minY;
  }
}

function pushConvertedVec3(target, accessor, index) {
  const offset = index * accessor.componentCount;
  const x = accessor.values[offset];
  const y = accessor.values[offset + 1];
  const z = accessor.values[offset + 2];
  target.push(x, z, -y);
}

function pushTuple(target, accessor, index) {
  const offset = index * accessor.componentCount;
  for (let component = 0; component < accessor.componentCount; component += 1) {
    target.push(accessor.values[offset + component]);
  }
}

function componentsForType(type) {
  if (type === "SCALAR") return 1;
  if (type === "VEC2") return 2;
  if (type === "VEC3") return 3;
  if (type === "VEC4") return 4;
  throw new Error(`Unsupported accessor type: ${type}`);
}

function bytesForComponent(componentType) {
  if (componentType === 5121) return 1;
  if (componentType === 5123) return 2;
  if (componentType === 5125) return 4;
  if (componentType === 5126) return 4;
  throw new Error(`Unsupported component type: ${componentType}`);
}

function readComponent(dataView, offset, componentType) {
  if (componentType === 5121) return dataView.getUint8(offset);
  if (componentType === 5123) return dataView.getUint16(offset, true);
  if (componentType === 5125) return dataView.getUint32(offset, true);
  if (componentType === 5126) return dataView.getFloat32(offset, true);
  throw new Error(`Unsupported component type: ${componentType}`);
}
