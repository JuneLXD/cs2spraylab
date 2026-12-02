import * as THREE from 'three';

export type MapChunkOptions = {
  /** Minimum triangle count before a map-spanning static mesh is spatially chunked. */
  minTriangles?: number;
  /** Minimum world XZ bounding span (metres) before a mesh is chunked. */
  minWorldSpan?: number;
  /** Target spatial XZ cell size in metres. */
  cellSize?: number;
  /** Maximum cells along either XZ axis to keep chunk draw calls bounded. */
  maxGridAxis?: number;
};

export type MapChunkStats = {
  chunkedMeshes: number;
  chunksCreated: number;
  trianglesChunked: number;
};

function positionScale(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number {
  if (!attr.normalized) return 1;
  const arr = attr instanceof THREE.InterleavedBufferAttribute ? attr.data.array : attr.array;
  if (arr instanceof Int16Array) return 1 / 32767;
  if (arr instanceof Uint16Array) return 1 / 65535;
  if (arr instanceof Int8Array) return 1 / 127;
  if (arr instanceof Uint8Array) return 1 / 255;
  if (arr instanceof Int32Array) return 1 / 2147483647;
  if (arr instanceof Uint32Array) return 1 / 4294967295;
  return 1;
}

/**
 * Splits map-spanning static indexed meshes into spatial XZ draw-range chunks that share
 * the original vertex attributes and a single reordered index buffer (zero extra GPU VBO/IBO
 * memory). Each chunk receives a tight local bounding box and sphere so Three.js frustum
 * culling skips off-screen map geometry on large workshop maps like de_ancient and aim_redline.
 */
export function chunkStaticMapMeshes(scene: THREE.Object3D, options: MapChunkOptions = {}): MapChunkStats {
  const minTriangles = options.minTriangles ?? 20000;
  const minWorldSpan = options.minWorldSpan ?? 24;
  const targetCellSize = options.cellSize ?? 24;
  const maxGridAxis = options.maxGridAxis ?? 5;
  const stats: MapChunkStats = {chunkedMeshes: 0, chunksCreated: 0, trianglesChunked: 0};

  scene.updateMatrixWorld(true);
  const candidates: THREE.Mesh[] = [];
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh || object instanceof THREE.InstancedMesh) return;
    if (Array.isArray(object.material) || !object.parent) return;
    const geometry = object.geometry;
    if (!geometry.index || geometry.groups.length > 0) return;
    const position = geometry.getAttribute('position');
    if (!position || position.itemSize < 3) return;
    const tris = Math.floor(geometry.index.count / 3);
    if (tris < minTriangles) return;
    candidates.push(object);
  });

  const worldBox = new THREE.Box3();
  for (const mesh of candidates) {
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox) continue;
    worldBox.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    const spanX = worldBox.max.x - worldBox.min.x;
    const spanZ = worldBox.max.z - worldBox.min.z;
    if (Math.hypot(spanX, spanZ) < minWorldSpan) continue;

    const cellSize = Math.max(targetCellSize, spanX / maxGridAxis, spanZ / maxGridAxis);
    const cols = Math.max(1, Math.min(maxGridAxis, Math.ceil(spanX / cellSize)));
    const rows = Math.max(1, Math.min(maxGridAxis, Math.ceil(spanZ / cellSize)));
    const cellCount = cols * rows;
    if (cellCount < 2) continue;

    const indexAttr = geometry.index!;
    const srcIdx = indexAttr.array;
    const triCount = Math.floor(indexAttr.count / 3);
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    const isInterleaved = posAttr instanceof THREE.InterleavedBufferAttribute;
    const pos = isInterleaved ? posAttr.data.array : posAttr.array;
    const stride = isInterleaved ? posAttr.data.stride : posAttr.itemSize;
    const posOffset = isInterleaved ? posAttr.offset : 0;
    const pScale = positionScale(posAttr);
    const m = mesh.matrixWorld.elements;
    const m0 = m[0], m4 = m[4], m8 = m[8], m12 = m[12];
    const m2 = m[2], m6 = m[6], m10 = m[10], m14 = m[14];
    const minWX = worldBox.min.x, minWZ = worldBox.min.z;
    const invCellX = cols / Math.max(1e-6, spanX);
    const invCellZ = rows / Math.max(1e-6, spanZ);

    const triCell = new Uint16Array(triCount);
    const counts = new Int32Array(cellCount);
    const avgScale = pScale * (1 / 3);
    for (let t = 0; t < triCount; t++) {
      const k = t * 3;
      const o0 = srcIdx[k] * stride + posOffset, o1 = srcIdx[k + 1] * stride + posOffset, o2 = srcIdx[k + 2] * stride + posOffset;
      const lx = (pos[o0] + pos[o1] + pos[o2]) * avgScale;
      const ly = (pos[o0 + 1] + pos[o1 + 1] + pos[o2 + 1]) * avgScale;
      const lz = (pos[o0 + 2] + pos[o1 + 2] + pos[o2 + 2]) * avgScale;
      const wx = m0 * lx + m4 * ly + m8 * lz + m12;
      const wz = m2 * lx + m6 * ly + m10 * lz + m14;
      let col = Math.floor((wx - minWX) * invCellX);
      let row = Math.floor((wz - minWZ) * invCellZ);
      if (col < 0) col = 0; else if (col >= cols) col = cols - 1;
      if (row < 0) row = 0; else if (row >= rows) row = rows - 1;
      const cell = row * cols + col;
      triCell[t] = cell;
      counts[cell]++;
    }

    let populated = 0, maxCellTris = 0;
    for (let c = 0; c < cellCount; c++) {
      if (counts[c] > 0) {
        populated++;
        if (counts[c] > maxCellTris) maxCellTris = counts[c];
      }
    }
    // Skip chunking if almost all geometry already lives in a single cell.
    if (populated < 2 || maxCellTris > triCount * 0.92) continue;

    // Merge tiny cells (< 1500 triangles) into their nearest larger populated cell so draw calls stay low.
    const remap = new Int32Array(cellCount);
    for (let c = 0; c < cellCount; c++) remap[c] = c;
    const minChunkTris = 1500;
    for (let c = 0; c < cellCount; c++) {
      if (counts[c] === 0 || counts[c] >= minChunkTris) continue;
      const r0 = Math.floor(c / cols), c0 = c - r0 * cols;
      let best = -1, bestDist = Infinity;
      for (let other = 0; other < cellCount; other++) {
        if (other === c || counts[other] < minChunkTris) continue;
        const r1 = Math.floor(other / cols), c1 = other - r1 * cols;
        const d = (r1 - r0) * (r1 - r0) + (c1 - c0) * (c1 - c0);
        if (d < bestDist) {bestDist = d; best = other;}
      }
      if (best >= 0) {
        remap[c] = best;
        counts[best] += counts[c];
        counts[c] = 0;
      }
    }

    let finalPopulated = 0;
    for (let c = 0; c < cellCount; c++) if (counts[c] > 0) finalPopulated++;
    if (finalPopulated < 2) continue;

    // Prefix sums for contiguous per-cell index ranges.
    const starts = new Int32Array(cellCount);
    const cursors = new Int32Array(cellCount);
    let offset = 0;
    for (let c = 0; c < cellCount; c++) {
      starts[c] = offset;
      cursors[c] = offset;
      offset += counts[c] * 3;
    }

    // Track exact local-space AABB per populated cell while reordering triangle indices.
    const boxMin = new Float64Array(cellCount * 3).fill(Infinity);
    const boxMax = new Float64Array(cellCount * 3).fill(-Infinity);
    const IndexCtor = srcIdx instanceof Uint16Array ? Uint16Array : Uint32Array;
    const dstIdx = new IndexCtor(triCount * 3);
    for (let t = 0; t < triCount; t++) {
      const cell = remap[triCell[t]];
      const dst = cursors[cell];
      cursors[cell] = dst + 3;
      const k = t * 3;
      const i0 = srcIdx[k], i1 = srcIdx[k + 1], i2 = srcIdx[k + 2];
      dstIdx[dst] = i0; dstIdx[dst + 1] = i1; dstIdx[dst + 2] = i2;
      const b = cell * 3;
      for (let v = 0; v < 3; v++) {
        const o = (v === 0 ? i0 : v === 1 ? i1 : i2) * stride + posOffset;
        const x = pos[o] * pScale, y = pos[o + 1] * pScale, z = pos[o + 2] * pScale;
        if (x < boxMin[b]) boxMin[b] = x; if (x > boxMax[b]) boxMax[b] = x;
        if (y < boxMin[b + 1]) boxMin[b + 1] = y; if (y > boxMax[b + 1]) boxMax[b + 1] = y;
        if (z < boxMin[b + 2]) boxMin[b + 2] = z; if (z > boxMax[b + 2]) boxMax[b + 2] = z;
      }
    }

    const sharedIndex = new THREE.BufferAttribute(dstIdx, 1);
    const container = new THREE.Group();
    container.name = mesh.name;
    container.position.copy(mesh.position);
    container.quaternion.copy(mesh.quaternion);
    container.scale.copy(mesh.scale);
    container.visible = mesh.visible;
    container.userData = {...mesh.userData};
    container.matrixAutoUpdate = false;
    container.updateMatrix();

    // Transfer any non-mesh children of the replaced mesh to the container.
    while (mesh.children.length) container.add(mesh.children[0]);

    for (let c = 0; c < cellCount; c++) {
      if (counts[c] === 0) continue;
      const chunkGeo = new THREE.BufferGeometry();
      // Share original vertex attributes and reordered index buffer (zero extra GPU memory).
      for (const attrName in geometry.attributes) chunkGeo.setAttribute(attrName, geometry.attributes[attrName]);
      chunkGeo.setIndex(sharedIndex);
      chunkGeo.setDrawRange(starts[c], counts[c] * 3);
      const b = c * 3;
      const bb = new THREE.Box3(
        new THREE.Vector3(boxMin[b], boxMin[b + 1], boxMin[b + 2]),
        new THREE.Vector3(boxMax[b], boxMax[b + 1], boxMax[b + 2]),
      );
      chunkGeo.boundingBox = bb;
      chunkGeo.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
      const chunk = new THREE.Mesh(chunkGeo, mesh.material);
      chunk.name = `${mesh.name}#chunk${c}`;
      chunk.castShadow = mesh.castShadow;
      chunk.receiveShadow = mesh.receiveShadow;
      chunk.renderOrder = mesh.renderOrder;
      chunk.frustumCulled = true;
      chunk.matrixAutoUpdate = false;
      chunk.updateMatrix();
      container.add(chunk);
      stats.chunksCreated++;
    }

    const parent = mesh.parent!;
    parent.remove(mesh);
    parent.add(container);
    stats.chunkedMeshes++;
    stats.trianglesChunked += triCount;
  }

  scene.updateMatrixWorld(true);
  return stats;
}
