import * as THREE from 'three';

const KEY = 'spraylabImmune';
const translucentCache = new WeakMap<THREE.Material, Map<number, THREE.Material>>();

function translucentMaterial(live: THREE.Material, opacity: number): THREE.Material {
  let byOpacity = translucentCache.get(live);
  if (!byOpacity) {
    byOpacity = new Map();
    translucentCache.set(live, byOpacity);
    live.addEventListener('dispose', () => {
      for (const clone of byOpacity!.values()) clone.dispose();
      byOpacity!.clear();
    });
  }
  let cached = byOpacity.get(opacity);
  if (!cached) {
    cached = live.clone();
    cached.transparent = true;
    cached.opacity = opacity;
    cached.depthWrite = true;
    byOpacity.set(opacity, cached);
  }
  return cached;
}

/**
 * CS2 draws a player with spawn protection translucent (sv_disable_immunity_alpha turns that off).
 * Translucent twins are cached per source material so toggling spawn immunity across respawns never
 * clones/disposes materials or triggers WebGL shader recompilation.
 */
export function applyImmunityAlpha(root: THREE.Object3D, immune: boolean, opacity = .45) {
  if (!!root.userData[KEY] === immune) return;
  root.userData[KEY] = immune;
  root.traverse(node => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (immune) {
      const live = mesh.material;
      mesh.userData.liveMaterial = live;
      mesh.material = Array.isArray(live) ? live.map(material => translucentMaterial(material, opacity))
        : translucentMaterial(live, opacity);
    } else if (mesh.userData.liveMaterial) {
      mesh.material = mesh.userData.liveMaterial;
      delete mesh.userData.liveMaterial;
    }
  });
}
