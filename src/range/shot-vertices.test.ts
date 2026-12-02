import * as THREE from 'three';
import {expect, it, vi} from 'vitest';
import {withShotVertices} from './shot-vertices';

it('skins each queried vertex once per shot and reads a fresh pose on the next shot', () => {
  const geometry = new THREE.BoxGeometry(1, 1, .4);
  const count = geometry.attributes.position.count;
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone); mesh.bind(new THREE.Skeleton([bone]));
  mesh.computeBoundingSphere();
  const skin = vi.spyOn(mesh, 'applyBoneTransform');
  const original = mesh.getVertexPosition;
  const cast = () => {
    const hits = [];
    for (const x of [.1, .23, 4]) for (const z of [-3, 3]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, .04, z), new THREE.Vector3(0, 0, -Math.sign(z)));
      hits.push(ray.intersectObject(mesh, false).map(({faceIndex, distance, point}) => [faceIndex, distance, ...point.toArray()]));
    }
    return hits;
  };
  const first = cast();
  expect(first[0]).toHaveLength(1);
  expect(first[4]).toEqual([]);
  for (const offset of [0, .125]) {
    bone.position.z = offset; mesh.updateMatrixWorld(true);
    const expected = cast();
    skin.mockClear();
    expect(withShotVertices([mesh], cast)).toEqual(expected);
    expect(mesh.getVertexPosition).toBe(original);
    expect(skin).toHaveBeenCalledTimes(count);
    if (offset) expect(expected[0]).not.toEqual(first[0]);
  }
  expect(() => withShotVertices([mesh], () => {throw new Error('interrupted raycast');})).toThrow('interrupted raycast');
  expect(mesh.getVertexPosition).toBe(original);
});
