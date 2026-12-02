import type {Vec} from '../actor-physics';
import type {Arena} from './geometry';
import {observeBot} from './perception';
import type {DuelActorSnapshot} from './types';

export type RadarContact = {id: number; position: Vec; seenAt: number; dead: boolean};
export type RadarSettings = {radarEnabled: boolean; radarRotate: boolean; radarScale: number};
export const RADAR_MEMORY_SECONDS = 5;

export class RadarMemory {
  private contacts = new Map<number, RadarContact>();
  observe(now: number, self: DuelActorSnapshot, opponents: DuelActorSnapshot[], arena: Arena, aspect: number) {
    for (const opponent of opponents) {
      if (opponent.side === self.side || !opponent.alive) continue;
      if (observeBot(now, self, [opponent], arena, {aspect, verticalFov: 2 * Math.atan(.75)}).visible)
        this.contacts.set(opponent.id, {id: opponent.id, position: {...opponent.position}, seenAt: now, dead: false});
    }
    for (const [id, contact] of this.contacts) if (now - contact.seenAt >= RADAR_MEMORY_SECONDS) this.contacts.delete(id);
  }
  confirmDeath(id: number, now: number) {
    const contact = this.contacts.get(id);
    if (contact) this.contacts.set(id, {...contact, dead: true, seenAt: now - 3});
  }
  snapshot(now: number): RadarContact[] {
    return [...this.contacts.values()].filter(contact => now - contact.seenAt < RADAR_MEMORY_SECONDS)
      .map(contact => ({...contact, position: {...contact.position}}));
  }
  reset() {this.contacts.clear();}
}

export function radarPoint(point: Vec, player: Vec, yaw: number, rotate: boolean, scale: number,
  arena: Pick<Arena, 'minX' | 'maxX' | 'minZ' | 'maxZ'>, size: number) {
  const span = Math.max(arena.maxX - arena.minX, arena.maxZ - arena.minZ) / Math.max(.25, scale);
  const x = point.x - player.x, z = point.z - player.z;
  const cosine = rotate ? Math.cos(yaw) : 1, sine = rotate ? Math.sin(yaw) : 0;
  return {x: size / 2 + (x * cosine - z * sine) * size / span,
    y: size / 2 + (x * sine + z * cosine) * size / span};
}

export class DuelRadar {
  readonly canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D | null;
  private readonly size = 144;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapContext: CanvasRenderingContext2D | null = null;
  private cachedSolids?: readonly Arena['solids'][number][];
  private cachedLength = -1;
  private cachedBounds = '';
  private cachedSpan = 1;
  private readonly mapResolution = 512;
  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'duel-radar';
    this.canvas.setAttribute('aria-label', 'Radar: visible enemies and last known positions');
    this.canvas.width = this.canvas.height = this.size * 2;
    this.context = this.canvas.getContext('2d'); host.append(this.canvas);
  }
  private ensureMapCache(arena: Arena) {
    const worldSpan = Math.max(1e-6, arena.maxX - arena.minX, arena.maxZ - arena.minZ);
    const boundsKey = `${arena.minX},${arena.maxX},${arena.minZ},${arena.maxZ},${arena.workshop ? 1 : 0}`;
    if (this.mapCanvas && this.cachedSolids === arena.solids && this.cachedLength === arena.solids.length && this.cachedBounds === boundsKey) {
      return this.mapCanvas;
    }
    if (!this.mapCanvas) {
      this.mapCanvas = document.createElement('canvas');
      this.mapCanvas.width = this.mapCanvas.height = this.mapResolution;
      this.mapContext = this.mapCanvas.getContext('2d');
    }
    const mapCtx = this.mapContext;
    if (!mapCtx) return null;
    this.cachedSolids = arena.solids;
    this.cachedLength = arena.solids.length;
    this.cachedBounds = boundsKey;
    this.cachedSpan = worldSpan;
    const res = this.mapResolution, invSpan = res / worldSpan;
    mapCtx.clearRect(0, 0, res, res);
    mapCtx.fillStyle = '#a3b7ae';
    mapCtx.globalAlpha = 1;
    const workshop = !!arena.workshop;
    for (let i = 0; i < arena.solids.length; i++) {
      const solid = arena.solids[i];
      if (solid.active === false || solid.passable) continue;
      // An imported map's floor slab and low clips would paint the whole radar: draw only what stands at least 0.9 m tall.
      if (workshop && (solid.center.y + solid.size.y / 2 < .9 || solid.shotBlocking === false)) continue;
      const x = (solid.center.x - solid.size.x / 2 - arena.minX) * invSpan;
      const z = (solid.center.z - solid.size.z / 2 - arena.minZ) * invSpan;
      mapCtx.fillRect(x, z, solid.size.x * invSpan, solid.size.z * invSpan);
    }
    return this.mapCanvas;
  }
  update(player: DuelActorSnapshot, contacts: RadarContact[], now: number, arena: Arena, settings: RadarSettings) {
    this.canvas.hidden = !settings.radarEnabled;
    const ctx = this.context;
    if (!ctx || !settings.radarEnabled) return;
    const size = this.size, half = size / 2;
    const worldSpan = Math.max(1e-6, arena.maxX - arena.minX, arena.maxZ - arena.minZ);
    const scaleFactor = size * Math.max(.25, settings.radarScale) / worldSpan;
    ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#152421df'; ctx.fillRect(0, 0, size, size);
    ctx.save(); ctx.beginPath(); ctx.rect(1, 1, size - 2, size - 2); ctx.clip();
    const mapCanvas = this.ensureMapCache(arena);
    if (mapCanvas) {
      ctx.save();
      ctx.globalAlpha = .45;
      ctx.translate(half, half);
      if (settings.radarRotate) ctx.rotate(player.yaw);
      ctx.scale(scaleFactor, scaleFactor);
      ctx.translate(-player.position.x, -player.position.z);
      ctx.drawImage(mapCanvas, arena.minX, arena.minZ, this.cachedSpan, this.cachedSpan);
      ctx.restore();
    }
    const cosine = settings.radarRotate ? Math.cos(player.yaw) : 1;
    const sine = settings.radarRotate ? Math.sin(player.yaw) : 0;
    ctx.globalAlpha = 1;
    for (const contact of contacts) {
      const dx = contact.position.x - player.position.x, dz = contact.position.z - player.position.z;
      const px = half + (dx * cosine - dz * sine) * scaleFactor;
      const py = half + (dx * sine + dz * cosine) * scaleFactor;
      const age = now - contact.seenAt;
      const x = Math.max(6, Math.min(size - 6, px)), y = Math.max(6, Math.min(size - 6, py));
      ctx.globalAlpha = contact.dead ? .4 : Math.max(.2, 1 - age / RADAR_MEMORY_SECONDS);
      ctx.fillStyle = age < .2 ? '#ff655e' : '#d89687'; ctx.strokeStyle = '#f99987';
      if (contact.dead) {ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3); ctx.stroke();}
      else {ctx.beginPath(); ctx.arc(x, y, age < .2 ? 4 : 3, 0, Math.PI * 2); ctx.fill();
        if (contact.position.y - player.position.y > .7) {ctx.beginPath(); ctx.moveTo(x - 3, y - 7); ctx.lineTo(x, y - 10); ctx.lineTo(x + 3, y - 7); ctx.stroke();}}
    }
    ctx.globalAlpha = 1; ctx.translate(half, half); ctx.rotate(settings.radarRotate ? 0 : -player.yaw);
    ctx.fillStyle = '#90efd5'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 4); ctx.lineTo(0, 2); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.strokeStyle = '#afc7bc80'; ctx.strokeRect(.5, .5, size - 1, size - 1);
  }
  dispose() {this.canvas.remove(); this.mapCanvas = null; this.mapContext = null; this.cachedSolids = undefined;}
}
