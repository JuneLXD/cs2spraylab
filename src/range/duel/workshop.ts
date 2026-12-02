import type {SurfaceMaterial} from './environment';
import type {Arena, Solid, WorkshopSpawn} from './geometry';

/** Collision, spawns and bot spots of an imported CS2 map, as written by tools/import-map.mjs. Boxes are in voxels from
 * `origin`; material -1 marks a player clip or pass-bullets brush, which stops movement but not bullets. */
type CollisionBox = [number, number, number, number, number, number, number];
export type CollisionDetailRegion = {id: string; voxel: number; origin: [number, number, number];
  dimensions: [number, number, number]; boxes: CollisionBox[]};
export type WorkshopData = {name: string; voxel: number; origin: [number, number, number]; materials: SurfaceMaterial[];
  bounds: {minX: number; maxX: number; minZ: number; maxZ: number}; spawns: WorkshopSpawn[];
  spots: [number, number, number][]; boxes: CollisionBox[];
  /** Small native-physics rebuilds replacing coarse collision inside these complete volumes. */
  detailRegions?: CollisionDetailRegion[]};

export const workshopMaps = {
  // The T spawns look at a wall of crates. From the north end you see down the whole hall: floor, crates and catwalk.
  aim_redline: {credits: 'BOT Reed', model: '/maps/aim_redline.glb?v=lighting-3', aimBotz: {x: 11, z: -28, yaw: Math.PI},
    shots: '/maps/aim_redline.shots.bin?v=1',
    load: () => import('./maps/aim_redline.json')},
  // Valve's Ancient from the installed game (tools/import-map.mjs with --voxel .2 --headroom 16 --below 8), for Blitz.
  de_ancient: {credits: 'Valve', model: '/maps/de_ancient.glb?v=2', aimBotz: undefined, shots: '/maps/de_ancient.shots.bin?v=2',
    load: () => import('./maps/de_ancient.json')},
} as const;
export type WorkshopMapId = keyof typeof workshopMaps;

/** Remove the intersection as at most six disjoint boxes, retaining every part outside the refined volume. */
function subtractRegion(solid: Solid, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number,
  regionId: string, out: Solid[]) {
  const cx = solid.center.x, cy = solid.center.y, cz = solid.center.z;
  const hx = solid.size.x * .5, hy = solid.size.y * .5, hz = solid.size.z * .5;
  let loX = cx - hx, loY = cy - hy, loZ = cz - hz;
  let hiX = cx + hx, hiY = cy + hy, hiZ = cz + hz;
  const cutLoX = loX > minX ? loX : minX, cutHiX = hiX < maxX ? hiX : maxX;
  if (cutLoX >= cutHiX - 1e-10) {out.push(solid); return;}
  const cutLoY = loY > minY ? loY : minY, cutHiY = hiY < maxY ? hiY : maxY;
  if (cutLoY >= cutHiY - 1e-10) {out.push(solid); return;}
  const cutLoZ = loZ > minZ ? loZ : minZ, cutHiZ = hiZ < maxZ ? hiZ : maxZ;
  if (cutLoZ >= cutHiZ - 1e-10) {out.push(solid); return;}
  let count = 0;
  const piece = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => out.push({
    ...solid, id: `${solid.id}:${regionId}:${count++}`,
    center: {x: (ax + bx) * .5, y: (ay + by) * .5, z: (az + bz) * .5},
    size: {x: bx - ax, y: by - ay, z: bz - az},
  });
  if (loX < cutLoX - 1e-10) piece(loX, loY, loZ, cutLoX, hiY, hiZ);
  if (hiX > cutHiX + 1e-10) piece(cutHiX, loY, loZ, hiX, hiY, hiZ);
  loX = cutLoX; hiX = cutHiX;
  if (loY < cutLoY - 1e-10) piece(loX, loY, loZ, hiX, cutLoY, hiZ);
  if (hiY > cutHiY + 1e-10) piece(loX, cutHiY, loZ, hiX, hiY, hiZ);
  loY = cutLoY; hiY = cutHiY;
  if (loZ < cutLoZ - 1e-10) piece(loX, loY, loZ, hiX, hiY, cutLoZ);
  if (hiZ > cutHiZ + 1e-10) piece(loX, loY, cutHiZ, hiX, hiY, hiZ);
}

export function workshopArena(id: WorkshopMapId, data: WorkshopData): Arena {
  const {voxel, origin: [ox, oy, oz]} = data;
  const boxes = (values: CollisionBox[], voxel: number, [ox, oy, oz]: number[], prefix: string): Solid[] => {
    const out: Solid[] = new Array(values.length);
    const mats = data.materials;
    for (let index = 0; index < values.length; index++) {
      const b = values[index];
      const x1 = b[0], y1 = b[1], z1 = b[2], x2 = b[3], y2 = b[4], z2 = b[5], material = b[6];
      const solid: Solid = {
        id: `${prefix}-${index}`,
        material: material < 0 ? 'concrete' : mats[material],
        center: {x: ox + (x1 + x2) * .5 * voxel, y: oy + (y1 + y2) * .5 * voxel, z: oz + (z1 + z2) * .5 * voxel},
        size: {x: (x2 - x1) * voxel, y: (y2 - y1) * voxel, z: (z2 - z1) * voxel},
      };
      if (material < 0) solid.shotBlocking = false;
      out[index] = solid;
    }
    return out;
  };
  let solids = boxes(data.boxes, voxel, [ox, oy, oz], id);
  for (const region of data.detailRegions ?? []) {
    const rMinX = region.origin[0], rMinY = region.origin[1], rMinZ = region.origin[2];
    const rMaxX = rMinX + region.dimensions[0] * region.voxel;
    const rMaxY = rMinY + region.dimensions[1] * region.voxel;
    const rMaxZ = rMinZ + region.dimensions[2] * region.voxel;
    const next: Solid[] = [];
    for (let i = 0; i < solids.length; i++) subtractRegion(solids[i], rMinX, rMinY, rMinZ, rMaxX, rMaxY, rMaxZ, region.id, next);
    const refined = boxes(region.boxes, region.voxel, region.origin, `${id}-${region.id}`);
    for (let i = 0; i < refined.length; i++) next.push(refined[i]);
    solids = next;
  }
  return {...data.bounds, solids, design: id,
    workshop: {name: id, credits: workshopMaps[id].credits, model: workshopMaps[id].model, aimBotz: workshopMaps[id].aimBotz,
      shots: 'shots' in workshopMaps[id] ? (workshopMaps[id] as {shots?: string}).shots : undefined,
      spawns: data.spawns, spots: data.spots, floor: oy}};
}

/** Loads a map's data (a separate chunk) and builds its arena. */
export async function loadWorkshopArena(id: WorkshopMapId): Promise<Arena> {
  const module = await workshopMaps[id].load();
  return workshopArena(id, (module.default ?? module) as unknown as WorkshopData);
}
