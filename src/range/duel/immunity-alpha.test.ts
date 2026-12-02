import * as THREE from 'three';
import {describe, expect, it, vi} from 'vitest';
import {applyImmunityAlpha} from './immunity-alpha';

describe('spawn immunity alpha material caching', () => {
  it('reuses cached translucent materials across bots and respawns without per-toggle clones', () => {
    const shared = new THREE.MeshStandardMaterial({color: '#abcdef'});
    const cloneSpy = vi.spyOn(shared, 'clone');
    const makeBot = () => {
      const root = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared);
      root.add(mesh);
      return {root, mesh};
    };
    const botA = makeBot(), botB = makeBot();

    applyImmunityAlpha(botA.root, true);
    applyImmunityAlpha(botB.root, true);
    expect(cloneSpy).toHaveBeenCalledTimes(1);
    expect(botA.mesh.material).toBe(botB.mesh.material);
    expect((botA.mesh.material as THREE.Material).transparent).toBe(true);
    expect((botA.mesh.material as THREE.Material).opacity).toBeCloseTo(0.45);

    const twin = botA.mesh.material as THREE.Material;
    const twinDispose = vi.spyOn(twin, 'dispose');

    // Toggling off restores the original live material without disposing the cached twin.
    applyImmunityAlpha(botA.root, false);
    expect(botA.mesh.material).toBe(shared);
    expect(twinDispose).not.toHaveBeenCalled();

    // Toggling back on reuses the exact same cached twin with zero additional clones.
    applyImmunityAlpha(botA.root, true);
    expect(botA.mesh.material).toBe(twin);
    expect(cloneSpy).toHaveBeenCalledTimes(1);

    // Disposing the source material automatically disposes its cached translucent twin.
    shared.dispose();
    expect(twinDispose).toHaveBeenCalledTimes(1);
  });
});
