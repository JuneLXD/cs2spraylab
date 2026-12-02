import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {chunkStaticMapMeshes} from './map-chunking';

describe('workshop map spatial frustum chunking', () => {
  it('splits large normalized quantized meshes into shared-buffer drawRange chunks with tight culling bounds', () => {
    // Build a 4x4 grid of quads spread across [-40, 40] metres using normalized Int16 positions
    // (matching KHR_mesh_quantization in imported workshop GLBs).
    const cells = 4, quadsPerCell = 800; // 4*4*800*2 = 25,600 triangles
    const vertCount = cells * cells * quadsPerCell * 4;
    const positions = new Int16Array(vertCount * 3);
    const indices = new Uint32Array(cells * cells * quadsPerCell * 6);
    const worldHalf = 40;
    let v = 0, idx = 0;
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const cx = -worldHalf + (c + 0.5) * (2 * worldHalf / cells);
        const cz = -worldHalf + (r + 0.5) * (2 * worldHalf / cells);
        for (let q = 0; q < quadsPerCell; q++) {
          const base = v;
          const ox = cx + (q % 10 - 5) * 0.2, oz = cz + (Math.floor(q / 10) % 10 - 5) * 0.2;
          const pts: [number, number, number][] = [
            [ox, 0, oz], [ox + 0.15, 0, oz], [ox + 0.15, 0.15, oz + 0.15], [ox, 0.15, oz + 0.15],
          ];
          for (const [px, py, pz] of pts) {
            positions[v * 3] = Math.round((px / worldHalf) * 32767);
            positions[v * 3 + 1] = Math.round((py / worldHalf) * 32767);
            positions[v * 3 + 2] = Math.round((pz / worldHalf) * 32767);
            v++;
          }
          indices[idx++] = base; indices[idx++] = base + 1; indices[idx++] = base + 2;
          indices[idx++] = base; indices[idx++] = base + 2; indices[idx++] = base + 3;
        }
      }
    }

    const posAttr = new THREE.BufferAttribute(positions, 3, true);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', posAttr);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'ancient_walls';
    mesh.scale.setScalar(worldHalf);

    const smallGeo = new THREE.BoxGeometry(2, 2, 2);
    const smallMesh = new THREE.Mesh(smallGeo, material);
    smallMesh.name = 'small_prop';

    const root = new THREE.Group();
    root.add(mesh, smallMesh);

    const stats = chunkStaticMapMeshes(root, {minTriangles: 10000, minWorldSpan: 24, cellSize: 20});
    expect(stats.chunkedMeshes).toBe(1);
    expect(stats.chunksCreated).toBeGreaterThanOrEqual(4);
    expect(stats.trianglesChunked).toBe(cells * cells * quadsPerCell * 2);

    // Small prop remains untouched; large mesh replaced by container with chunk children.
    expect(root.children).toContain(smallMesh);
    const container = root.getObjectByName('ancient_walls')!;
    expect(container).toBeInstanceOf(THREE.Group);
    const chunks = container.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
    expect(chunks.length).toBe(stats.chunksCreated);

    // Every chunk shares the exact same vertex position attribute and single reordered index buffer.
    const sharedIndex = chunks[0].geometry.index!;
    let totalCount = 0;
    for (const chunk of chunks) {
      expect(chunk.geometry.getAttribute('position')).toBe(posAttr);
      expect(chunk.geometry.index).toBe(sharedIndex);
      expect(chunk.geometry.drawRange.count).toBeGreaterThan(0);
      totalCount += chunk.geometry.drawRange.count;
    }
    expect(totalCount).toBe(indices.length);

    // Frustum culling from one corner looking outward must cull off-screen chunks.
    const camera = new THREE.PerspectiveCamera(74, 16 / 9, 0.05, 200);
    camera.position.set(30, 1.6, 30);
    camera.lookAt(40, 1.6, 40);
    camera.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const visibleChunks = chunks.filter(chunk => frustum.intersectsObject(chunk));
    expect(visibleChunks.length).toBeGreaterThan(0);
    expect(visibleChunks.length).toBeLessThan(chunks.length / 2);
  });
});
