import {SkinnedMesh, type Mesh, type Vector3} from 'three';

// Entry, exit and pellet rays all see the same displayed pose during one shot.
// Let three.js do the exact morphing and skinning once for each queried vertex.
function vertexCache(mesh: SkinnedMesh) {
  const count = mesh.geometry.getAttribute('position').count;
  const known = new Uint8Array(count);
  const positions = new Float64Array(count * 3);
  const original = mesh.getVertexPosition;
  function read(index: number, target: Vector3) {
    if (known[index]) return target.fromArray(positions, index * 3);
    original.call(mesh, index, target);
    target.toArray(positions, index * 3);
    known[index] = 1;
    return target;
  }
  return {
    begin() { known.fill(0); mesh.getVertexPosition = read; },
    end() { mesh.getVertexPosition = original; },
  };
}

const caches = new WeakMap<SkinnedMesh, ReturnType<typeof vertexCache>>();

/** Scope the cache to synchronous raycasts. Animation, frustum bounds and later
 * shots read the live mesh normally, including when a raycast throws. */
export function withShotVertices<T>(meshes: readonly Mesh[], trace: () => T): T {
  const active: ReturnType<typeof vertexCache>[] = [];
  try {
    for (const mesh of meshes) {
      if (!(mesh instanceof SkinnedMesh)) continue;
      let cache = caches.get(mesh);
      if (!cache) { cache = vertexCache(mesh); caches.set(mesh, cache); }
      cache.begin();
      active.push(cache);
    }
    return trace();
  } finally {
    for (const cache of active) cache.end();
  }
}
