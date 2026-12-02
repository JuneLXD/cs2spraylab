import * as THREE from 'three';
import {clamp, stanceCurve, UNIT, type Vec} from '../actor-physics';
import type {DuelActorSnapshot} from './types';
import {pistolIds} from '../config';
import type {Equipment} from '../equipment';
import {DualPistolGrip} from './weapon-grip';
import {BOT_COLLAPSE_SECONDS, DEATH_POSE_BLEND_SECONDS, deathVariant} from './round-flow';
import {DeathPhysics, buildCorpseRig, type DeathWorld, type DeathContact} from './death-physics';
import {flinchCandidates, type FlinchFamily, type FlinchSide} from './flinch';
import type {Hitgroup} from './types';
import {nativeReloadWindow} from '../native-view-actions';
import type {ReloadPhase} from '../weapon-actions';
import {syncAnimationActions} from '../animation-actions';
import {StrafeBlend} from './strafe-blend';

export type DuelPresentationFrame = {reloadRemaining?: number; reloadDuration?: number; deathWorld?: DeathWorld;
  reloadPhase?: ReloadPhase; reloadProgress?: number; deathVelocity?: Vec};
export type WeaponGestureOptions = {duration?: number; crouched?: boolean; side?: 'left' | 'right'; lastShot?: boolean};
const FLINCH_FADE = .06;
const upperBone = (name: string) => /^(?:(?:spine_|neck_|head_|clavicle_|arm_|hand_|finger_|thumb_)|wpn(?:Pivot)?$)/.test(name);
const PISTOL_SET = new Set<string>(pistolIds);
const COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
const WALK_RIFLE = COMPASS.map(d => `walk_${d}_rifle`);
const RUN_RIFLE = COMPASS.map(d => `run_${d}_rifle`);
const CROUCH_RIFLE = COMPASS.map(d => `crouch_${d}_rifle`);
const WALK_PISTOL = COMPASS.map(d => `walk_${d}_pistol`);
const RUN_PISTOL = COMPASS.map(d => `run_${d}_pistol`);
const CROUCH_PISTOL = COMPASS.map(d => `crouch_${d}_pistol`);

function isConstantTrack(track: THREE.KeyframeTrack) {
  const vals = track.values, stride = track.getValueSize();
  for (let k = stride; k < vals.length; k++) if (Math.abs(vals[k] - vals[k % stride]) > 1e-6) return false;
  return true;
}

function isUnitScale(track: THREE.KeyframeTrack) {
  const vals = track.values;
  for (let k = 0; k < vals.length; k += 3) {
    if (Math.abs(vals[k] - 1) > 1e-5 || Math.abs(vals[k + 1] - 1) > 1e-5 || Math.abs(vals[k + 2] - 1) > 1e-5) return false;
  }
  return true;
}

function optimizeClipTracks(clip: THREE.AnimationClip, additive: boolean, dropUnitScaleBones?: ReadonlySet<string>) {
  const tracks: THREE.KeyframeTrack[] = [];
  for (let i = 0; i < clip.tracks.length; i++) {
    const track = clip.tracks[i];
    if (track.times.length === 0) continue;
    if (isConstantTrack(track)) {
      const dot = track.name.lastIndexOf('.');
      const target = dot >= 0 ? track.name.slice(0, dot) : '';
      const prop = dot >= 0 ? track.name.slice(dot + 1) : '';
      const vals = track.values, stride = track.getValueSize();
      if (prop === 'scale' && dropUnitScaleBones?.has(target) &&
        Math.abs(vals[0] - 1) < 1e-5 && Math.abs(vals[1] - 1) < 1e-5 && Math.abs(vals[2] - 1) < 1e-5) continue;
      if (additive) {
        if (prop === 'position' && Math.abs(vals[0]) < 1e-6 && Math.abs(vals[1]) < 1e-6 && Math.abs(vals[2]) < 1e-6) continue;
        if (prop === 'quaternion' && Math.abs(vals[0]) < 1e-6 && Math.abs(vals[1]) < 1e-6 && Math.abs(vals[2]) < 1e-6 && Math.abs(Math.abs(vals[3]) - 1) < 1e-6) continue;
      }
      if (track.times.length > 1) {
        const Ctor = track.constructor as new (name: string, times: ArrayLike<number>, values: ArrayLike<number>) => THREE.KeyframeTrack;
        tracks.push(new Ctor(track.name, [track.times[0]], Array.from(vals.slice(0, stride))));
        continue;
      }
    }
    tracks.push(track);
  }
  clip.tracks = tracks;
}

const MAX_CLIP_CACHE_KEYS = 8;
const motionClipCache = new WeakMap<THREE.AnimationClip[], Map<string, Map<string, THREE.AnimationClip>>>();
const gestureClipCache = new WeakMap<THREE.AnimationClip[], Map<string, {clips: Map<string, THREE.AnimationClip>; absolute: Set<string>}>>();
const flinchClipCache = new WeakMap<THREE.AnimationClip[], Map<string, Map<string, THREE.AnimationClip>>>();
const nonUnitScaleBonesCache = new WeakMap<THREE.AnimationClip[], Set<string>>();
const clipTargetsCache = new WeakMap<THREE.AnimationClip[], string[]>();

function cacheSet<K, V>(map: Map<K, V>, key: K, value: V) {
  if (!map.has(key) && map.size >= MAX_CLIP_CACHE_KEYS) map.delete(map.keys().next().value!);
  map.set(key, value);
}

function clipTargets(clips: THREE.AnimationClip[]) {
  let targets = clipTargetsCache.get(clips);
  if (targets) return targets;
  const seen = new Set<string>();
  for (const clip of clips) {
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.');
      if (dot > 0) seen.add(track.name.slice(0, dot));
    }
  }
  targets = Array.from(seen).sort();
  clipTargetsCache.set(clips, targets);
  return targets;
}

/** Signatures depend only on nodes targeted by `clips`, so attached weapon meshes never bust the cache. */
function targetSignature(clips: THREE.AnimationClip[], nodes: ReadonlySet<string>, unitScaleNodes?: ReadonlySet<string>) {
  const targets = clipTargets(clips);
  let sig = '';
  for (let i = 0; i < targets.length; i++) {
    const name = targets[i];
    sig += !nodes.has(name) ? '0' : unitScaleNodes?.has(name) ? '2' : '1';
  }
  return sig;
}

function nonUnitScaleBones(clips: THREE.AnimationClip[]) {
  let result = nonUnitScaleBonesCache.get(clips);
  if (result) return result;
  result = new Set<string>();
  for (const clip of clips) {
    for (const track of clip.tracks) {
      if (!track.name.endsWith('.scale')) continue;
      if (!isUnitScale(track)) result.add(track.name.slice(0, track.name.lastIndexOf('.')));
    }
  }
  nonUnitScaleBonesCache.set(clips, result);
  return result;
}
export function nativeGestureClips(asset: {animations: THREE.AnimationClip[]; parser: {json: {animations?: {extras?: {additive?: boolean; additive_composed?: boolean}}[]}}}) {
  asset.animations.forEach((clip, index) => {
    const extras = asset.parser.json.animations?.[index]?.extras;
    if (extras?.additive && !extras.additive_composed) clip.blendMode = THREE.AdditiveAnimationBlendMode;
  });
  return asset.animations;
}
export function nativeGestureName(equipment: string, action: string, options: WeaponGestureOptions = {}) {
  if (!['draw', 'reload', 'reload-empty', 'fire', 'fire-alt'].includes(action)) return null;
  const side = equipment === 'elite' && action === 'fire' && options.side ? `-${options.side}${options.lastShot ? '-last' : ''}` : '';
  return `gesture_${action}${side}${options.crouched && action !== 'fire' ? '_crouch' : ''}_${equipment}`;
}

export function locomotionWeights(actor: DuelActorSnapshot, family = 'rifle',directionWeights?:Float64Array) {
  const speed = Math.hypot(actor.velocity.x, actor.velocity.z);
  const x = actor.velocity.x * Math.cos(actor.yaw) - actor.velocity.z * Math.sin(actor.yaw);
  const z = -actor.velocity.x * Math.sin(actor.yaw) - actor.velocity.z * Math.cos(actor.yaw);
  const compass = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
  const sector = ((Math.atan2(x, z) / (Math.PI / 4)) + 8) % 8;
  const low = Math.floor(sector), blend = sector - low;
  const directions = directionWeights?Object.fromEntries(compass.map((name,i)=>[name,directionWeights[i]])):
    speed > .001 ? {[compass[low]]: 1 - blend, [compass[(low + 1) % 8]]: blend} : {n: 1};
  const duck = stanceCurve(actor.duckAmount);
  const moving = clamp(speed / (32 * UNIT), 0, 1);
  const running = clamp((speed / UNIT - 136) / (225 - 136), 0, 1);
  const weights = new Map<string, number>();
  weights.set(`idle_${family}`, (1 - moving) * (1 - duck));
  weights.set(`idle_crouch_${family}`, (1 - moving) * duck);
  for (const [direction, amount] of Object.entries(directions)) {
    weights.set(`walk_${direction}_${family}`, amount * moving * (1 - duck) * (1 - running));
    weights.set(`run_${direction}_${family}`, amount * moving * (1 - duck) * running);
    weights.set(`crouch_${direction}_${family}`, amount * moving * duck);
  }
  // Native locomotion graph's crouch blend-space anchor is 96 u/s, not the
  // weapon's crouched speed cap. Using the cap made the feet cycle too quickly.
  return {weights, speed, authoredSpeed: ((136 + (225 - 136) * running) * (1 - duck) + 96 * duck) * UNIT};
}

// Native eight-direction clips share a gait phase. Direction and stance change their
// weights, not the playback origin; stride timing follows simulated velocity.
export class DuelAnimator {
  private strafeBlend=new StrafeBlend();
  readonly mixer: THREE.AnimationMixer;
  private readonly clipMap = new Map<string, THREE.AnimationClip>();
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private activeActions = new Set<THREE.AnimationAction>();
  private readonly resolved = new Map<string, number>();
  private readonly fallbackDir = new Float64Array(8);
  private readonly nodes = new Set<string>();
  private readonly unitScaleNodes = new Set<string>();
  private readonly restPose: {bone: THREE.Object3D; px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number; sx: number; sy: number; sz: number}[] = [];
  private gaitPhase: number;
  private idleTime = 0;
  private airTime = 0;
  private wasAirborne = false;
  private jumpClip = 'jump_stand_rifle';
  private deathTime = 0;
  private dying = false;
  private deathStart = 0;
  private deathBlend?: THREE.AnimationAction;
  private deathActions: {action: THREE.AnimationAction; weight: number}[] = [];
  private bakedDeath = false;
  private readonly bodyContacts: {bone: THREE.Object3D; radius: number}[] = [];
  private readonly dualGrip: DualPistolGrip;
  private gesture?: {name: string; duration: number; elapsed: number};
  private absoluteGestures = new Set<string>();
  private aimBones: {bone: THREE.Object3D; quaternion: THREE.Quaternion; weight: number}[] = [];
  private aimApplied = false;
  private disposed = false;
  private deathWorld?: DeathWorld;
  private dynamicDeath?: DeathPhysics;
  private readonly deathPoseRoot = new THREE.Matrix4();
  /** Parents first: a bone's world rotation is solved against its already updated parent. */
  private deathBindings: {bone: THREE.Object3D; quaternion: THREE.Quaternion; position?: boolean;
    segment?: {from?: string; child: string; direction: THREE.Vector3};
    limb?: {root: string; basis: THREE.Quaternion};
    frame?: {primary: string; left: string; right: string; basis: THREE.Quaternion}}[] = [];
  private flinches: {key: string; elapsed: number; fade?: number}[] = [];
  private flinchTurn = 0;
  private readonly scratch = {a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), basis: new THREE.Quaternion(), matrix: new THREE.Matrix4()};
  private vector = new THREE.Vector3();
  private quaternion = new THREE.Quaternion();
  private inverse = new THREE.Quaternion();
  private axis = new THREE.Vector3();
  private weaponAim?: {bone: THREE.Object3D; hand: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion};
  private handBeforeAim = new THREE.Matrix4();
  private weaponAimMatrix = new THREE.Matrix4();
  onDeathContact?: (contact: DeathContact) => void;

  constructor(private readonly model: THREE.Object3D, clips: THREE.AnimationClip[], phase = 0, equipment?: Equipment) {
    this.gaitPhase = phase;
    this.dualGrip = new DualPistolGrip(model);
    this.mixer = new THREE.AnimationMixer(model);
    const byName = new Map<string, THREE.Object3D>();
    model.traverse(node => {
      if (node.name) {
        if (!byName.has(node.name)) byName.set(node.name, node);
        this.nodes.add(node.name);
        if (Math.abs(node.scale.x - 1) < 1e-5 && Math.abs(node.scale.y - 1) < 1e-5 && Math.abs(node.scale.z - 1) < 1e-5) {
          this.unitScaleNodes.add(node.name);
        }
      }
      if (node instanceof THREE.Bone) {
        this.restPose.push({bone: node,
          px: node.position.x, py: node.position.y, pz: node.position.z,
          qx: node.quaternion.x, qy: node.quaternion.y, qz: node.quaternion.z, qw: node.quaternion.w,
          sx: node.scale.x, sy: node.scale.y, sz: node.scale.z});
      }
    });
    const anchor = byName.get('wpnPivot'), hand = byName.get('hand_R');
    if (anchor && hand) this.weaponAim = {bone: anchor, hand, position: anchor.position.clone(), quaternion: anchor.quaternion.clone()};
    for (const [name, weight] of [['spine_0', .2], ['spine_1', .3], ['spine_2', .35], ['head_0', .15]] as const) {
      const bone = byName.get(name);
      if (bone) this.aimBones.push({bone, quaternion: bone.quaternion.clone(), weight});
    }
    for (const [name, radius] of [['head_0', .12], ['pelvis', .11], ['spine_2', .12],
      ['ankle_L', .055], ['ankle_R', .055], ['hand_L', .035], ['hand_R', .035]] as const) {
      const bone = byName.get(name);
      if (bone) this.bodyContacts.push({bone, radius});
    }
    const family = equipment && PISTOL_SET.has(equipment) ? 'pistol' : 'rifle';
    const weaponIdle = family === 'pistol' ? (equipment === 'hkp2000' ? 'hkp' : equipment) : '';
    const motionSig = targetSignature(clips, this.nodes, this.unitScaleNodes);
    const cacheKey = `${equipment ? family : 'all'}|${weaponIdle}|${motionSig}`;
    let byKey = motionClipCache.get(clips);
    if (!byKey) {byKey = new Map(); motionClipCache.set(clips, byKey);}
    let prepared = byKey.get(cacheKey);
    if (!prepared) {
      prepared = new Map();
      const nonUnit = nonUnitScaleBones(clips);
      const dropUnitScale = new Set<string>();
      for (const name of this.unitScaleNodes) if (!nonUnit.has(name)) dropUnitScale.add(name);
      for (const clip of clips) {
        if (!clip.name.includes('/world/')) continue;
        const key = clip.name.split('/').pop()!.replace(/\.\d+$/, '');
        if (key.startsWith('gesture_') || key.startsWith('flinch_')) continue;
        if (equipment && (key.endsWith(family === 'pistol' ? '_rifle' : '_pistol') ||
          /^idle_(?:crouch_)?(usp|glock|hkp|p250|deagle|elite|fiveseven|tec9|cz75a|revolver)$/.test(key) &&
          key !== `idle_${weaponIdle}` && key !== `idle_crouch_${weaponIdle}`)) continue;
        const filtered = clip.tracks.filter(track => {
          const target = track.name.slice(0, track.name.lastIndexOf('.'));
          return target === '' || this.nodes.has(target);
        });
        // Weapon-specific native idles are RelativeToFrame layers, not complete
        // locomotion poses. Replacing the base pose with one leaves T-pose hands.
        const isWeaponIdle = /^idle_(?:crouch_)?(usp|glock|hkp|p250|deagle|elite|fiveseven|tec9|cz75a|revolver)$/.test(key);
        const bound = new THREE.AnimationClip(clip.name, clip.duration,
          isWeaponIdle ? filtered.map(track => track.clone()) : filtered, clip.blendMode);
        if (isWeaponIdle) THREE.AnimationUtils.makeClipAdditive(bound, 0, bound);
        optimizeClipTracks(bound, isWeaponIdle || bound.blendMode === THREE.AdditiveAnimationBlendMode, dropUnitScale);
        prepared.set(key, bound);
      }
      cacheSet(byKey, cacheKey, prepared);
    }
    for (const [key, clip] of prepared) this.clipMap.set(key, clip);
    this.addGestureClips(clips);
  }

  private actionFor(name: string): THREE.AnimationAction | undefined {
    let action = this.actions.get(name);
    if (action) return action;
    const clip = this.clipMap.get(name);
    if (!clip) return undefined;
    action = this.mixer.clipAction(clip);
    action.paused = true; action.enabled = false;
    this.actions.set(name, action);
    return action;
  }

  /** Restores the skeleton and animator to a fresh alive state so respawns reuse the bot without rebuilding it. */
  reset(phase = this.gaitPhase) {
    if (this.disposed) return;
    this.gaitPhase = phase;
    this.idleTime = 0; this.airTime = 0; this.wasAirborne = false;
    this.deathTime = 0; this.dying = false; this.deathStart = 0; this.bakedDeath = false;
    this.deathActions = []; this.dynamicDeath = undefined; this.deathBindings = [];
    this.gesture = undefined; this.flinches = []; this.flinchTurn = 0; this.aimApplied = false;
    this.strafeBlend = new StrafeBlend();
    if (this.deathBlend) {
      this.deathBlend.stop();
      this.mixer.uncacheClip(this.deathBlend.getClip());
      this.deathBlend = undefined;
    }
    for (const action of this.activeActions) {action.stop(); action.enabled = false;}
    this.activeActions.clear();
    this.mixer.stopAllAction();
    for (let i = 0; i < this.restPose.length; i++) {
      const r = this.restPose[i];
      r.bone.position.set(r.px, r.py, r.pz);
      r.bone.quaternion.set(r.qx, r.qy, r.qz, r.qw);
      r.bone.scale.set(r.sx, r.sy, r.sz);
    }
    this.model.position.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
  }

  /** A separate animation-only asset may be loaded after the base actor; no mesh replacement. */
  addGestureClips(clips: THREE.AnimationClip[]) {
    if (this.disposed || !clips.length) return;
    const baseSig = `${targetSignature(clips, this.nodes)}|${this.clipMap.get('idle_rifle')?.uuid ?? ''}|${this.clipMap.get('idle_crouch_rifle')?.uuid ?? ''}|${this.clipMap.get('idle_pistol')?.uuid ?? ''}|${this.clipMap.get('idle_crouch_pistol')?.uuid ?? ''}`;
    let byKey = gestureClipCache.get(clips);
    if (!byKey) {byKey = new Map(); gestureClipCache.set(clips, byKey);}
    let cached = byKey.get(baseSig);
    if (!cached) {
      cached = {clips: new Map(), absolute: new Set()};
      for (const clip of clips) {
        const name = clip.name.split('/').pop()!;
        if (!name.startsWith('gesture_') || cached.clips.has(name)) continue;
        const filtered = clip.tracks.filter(track => {
          const target = track.name.slice(0, track.name.lastIndexOf('.'));
          return upperBone(target) && !track.name.endsWith('.scale')
            && !(track.name.endsWith('.position') && /^(spine_|neck_|head_)/.test(track.name))
            && this.nodes.has(target);
        });
        if (!filtered.length) continue;
        const needsAdditive = clip.blendMode !== THREE.AdditiveAnimationBlendMode;
        let base: THREE.AnimationClip | undefined;
        if (needsAdditive) {
          const family = name.endsWith('_elite') || /_(usp|glock|hkp2000|p250|deagle|fiveseven|tec9|cz75a|revolver)$/.test(name) ? 'pistol' : 'rifle';
          base = this.clipMap.get(`idle_${name.includes('_crouch_') ? 'crouch_' : ''}${family}`);
          if (!base) continue;
        }
        const bound = new THREE.AnimationClip(clip.name, clip.duration,
          needsAdditive ? filtered.map(track => track.clone()) : filtered, clip.blendMode);
        if (needsAdditive && base) {
          THREE.AnimationUtils.makeClipAdditive(bound, 0, base);
          cached.absolute.add(name);
        }
        optimizeClipTracks(bound, true);
        cached.clips.set(name, bound);
      }
      cacheSet(byKey, baseSig, cached);
    }
    for (const [name, clip] of cached.clips) {
      if (this.clipMap.has(name)) continue;
      this.clipMap.set(name, clip);
      if (cached.absolute.has(name)) this.absoluteGestures.add(name);
    }
  }
  playAction(equipment: string, action: string, options: WeaponGestureOptions = {}) {
    if (this.disposed) return false;
    if (action === 'cancel') {this.gesture = undefined; return false;}
    const requested = nativeGestureName(equipment, action, options);
    const name = requested && this.clipMap.has(requested) ? requested : nativeGestureName(equipment, action);
    const clip = name ? this.clipMap.get(name) : undefined;
    const duration = options.duration ?? clip?.duration ?? 0;
    if (!clip || !Number.isFinite(duration) || duration <= 0 || this.dying) return false;
    this.gesture = {name: name!, duration, elapsed: 0}; return true;
  }
  /** The native flinch pack: bind-pose rotation deltas, registered twice so a new hit can cross-fade over a running one. */
  addFlinchClips(clips: THREE.AnimationClip[]) {
    if (this.disposed || !clips.length) return;
    const flinchSig = targetSignature(clips, this.nodes);
    let byKey = flinchClipCache.get(clips);
    if (!byKey) {byKey = new Map(); flinchClipCache.set(clips, byKey);}
    let cached = byKey.get(flinchSig);
    if (!cached) {
      cached = new Map();
      for (const clip of clips) {
        const name = clip.name.split('/').pop()!;
        if (!name.startsWith('flinch_') || cached.has(`${name}#0`)) continue;
        const filtered = clip.tracks.filter(track => {
          const target = track.name.slice(0, track.name.lastIndexOf('.'));
          return track.name.endsWith('.quaternion') && !/^(?:root_motion|pelvis|wpn|wpnPivot)$|AIM|jiggle/.test(target) && this.nodes.has(target);
        });
        if (!filtered.length) continue;
        const slot0 = new THREE.AnimationClip(`${clip.name}#0`, clip.duration, filtered, THREE.AdditiveAnimationBlendMode);
        optimizeClipTracks(slot0, true);
        cached.set(`${name}#0`, slot0);
        cached.set(`${name}#1`, new THREE.AnimationClip(`${clip.name}#1`, slot0.duration, slot0.tracks, THREE.AdditiveAnimationBlendMode));
      }
      cacheSet(byKey, flinchSig, cached);
    }
    for (const [key, clip] of cached) if (!this.clipMap.has(key)) this.clipMap.set(key, clip);
  }
  /** Plays the game's hit reaction for a body part and attack side; a new hit fades the running one out. */
  flinch(group: Hitgroup, side: FlinchSide, limb: 'left' | 'right', family: FlinchFamily = 'rifle') {
    if (this.disposed || this.dying) return false;
    const name = flinchCandidates(group, side, limb, family).find(candidate => this.clipMap.has(`${candidate}#0`));
    if (!name) return false;
    const key = `${name}#${this.flinchTurn++ % 2}`;
    for (const entry of this.flinches) if (entry.fade === undefined) entry.fade = 0;
    this.flinches = this.flinches.filter(entry => entry.key !== key);
    this.flinches.push({key, elapsed: 0});
    return true;
  }
  get flinching() {return this.flinches.length > 0;}
  private flinchElapsed(key: string) {
    for (let i = 0; i < this.flinches.length; i++) if (this.flinches[i].key === key) return this.flinches[i].elapsed;
    return 0;
  }
  private advanceFlinches(dt: number, resolved: Map<string, number>) {
    if (!this.flinches.length) return;
    let write = 0;
    for (let i = 0; i < this.flinches.length; i++) {
      const entry = this.flinches[i];
      entry.elapsed += dt;
      if (entry.fade !== undefined) entry.fade += dt;
      const duration = this.clipMap.get(entry.key)?.duration ?? 0;
      if (entry.elapsed < duration && (entry.fade === undefined || entry.fade < FLINCH_FADE)) {
        this.flinches[write++] = entry;
        const weight = Math.min(1, entry.elapsed / .03, (duration - entry.elapsed) / .08) * (entry.fade === undefined ? 1 : 1 - entry.fade / FLINCH_FADE);
        if (weight > .001) resolved.set(entry.key, weight);
      }
    }
    this.flinches.length = write;
  }
  setDeathWorld(world?: DeathWorld) {this.deathWorld = world;}

  update(actor: DuelActorSnapshot, dt: number, deathAge?: number, frame: DuelPresentationFrame = {}) {
    if (this.disposed) return;
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (frame.deathWorld) this.deathWorld = frame.deathWorld;
    if (!actor.alive && this.deathWorld) {this.updateDynamicDeath(actor, dt, frame.deathVelocity); return;}
    if (!actor.alive) {this.updateDeath(actor, dt, deathAge); return;}
    if (this.aimApplied) {
      for (const value of this.aimBones) value.bone.quaternion.copy(value.quaternion);
      if (this.weaponAim) {this.weaponAim.bone.position.copy(this.weaponAim.position); this.weaponAim.bone.quaternion.copy(this.weaponAim.quaternion);}
    }
    this.aimApplied = false;
    const isPistol = PISTOL_SET.has(actor.equipment) && this.clipMap.has('idle_pistol');
    const family = isPistol ? 'pistol' : 'rifle';
    const speed = Math.hypot(actor.velocity.x, actor.velocity.z);
    const cosYaw = Math.cos(actor.yaw), sinYaw = Math.sin(actor.yaw);
    const localX = actor.velocity.x * cosYaw - actor.velocity.z * sinYaw;
    const localZ = -actor.velocity.x * sinYaw - actor.velocity.z * cosYaw;
    const sampledDir = this.strafeBlend.sample(actor, dt);
    let dirWeights: Float64Array;
    if (sampledDir) dirWeights = sampledDir;
    else {
      dirWeights = this.fallbackDir;
      dirWeights.fill(0);
      if (speed > .001) {
        const sector = ((Math.atan2(localX, localZ) / (Math.PI / 4)) + 8) % 8;
        const low = Math.floor(sector), blend = sector - low;
        dirWeights[low] = 1 - blend;
        dirWeights[(low + 1) & 7] = blend;
      } else dirWeights[0] = 1;
    }
    const duck = stanceCurve(actor.duckAmount);
    const moving = clamp(speed / (32 * UNIT), 0, 1);
    const running = clamp((speed / UNIT - 136) / (225 - 136), 0, 1);
    const authoredSpeed = ((136 + (225 - 136) * running) * (1 - duck) + 96 * duck) * UNIT;
    const walkKeys = isPistol ? WALK_PISTOL : WALK_RIFLE;
    const runKeys = isPistol ? RUN_PISTOL : RUN_RIFLE;
    const crouchKeys = isPistol ? CROUCH_PISTOL : CROUCH_RIFLE;
    const walkFactor = moving * (1 - duck) * (1 - running);
    const runFactor = moving * (1 - duck) * running;
    const crouchFactor = moving * duck;
    let duration = 0, motionWeight = 0;
    for (let i = 0; i < 8; i++) {
      const amount = dirWeights[i];
      if (amount <= 0) continue;
      const ww = amount * walkFactor;
      if (ww >= .001) {duration += (this.clipMap.get(walkKeys[i])?.duration ?? .75) * ww; motionWeight += ww;}
      const rw = amount * runFactor;
      if (rw >= .001) {duration += (this.clipMap.get(runKeys[i])?.duration ?? .75) * rw; motionWeight += rw;}
      const cw = amount * crouchFactor;
      if (cw >= .001) {duration += (this.clipMap.get(crouchKeys[i])?.duration ?? .75) * cw; motionWeight += cw;}
    }
    if (motionWeight > 0) this.gaitPhase = (this.gaitPhase + dt * speed / authoredSpeed / (duration / motionWeight)) % 1;
    this.idleTime += dt;
    const airborne = !(actor.grounded ?? actor.feet < .001);
    if (airborne && !this.wasAirborne) {
      this.airTime = 0;
      this.jumpClip = speed > .8 ? `jump_${Math.abs(localX) > Math.abs(localZ) ? localX > 0 ? 'e' : 'w'
        : localZ > 0 ? 'n' : 's'}_${family}` : `jump_stand_${family}`;
    }
    this.airTime += airborne ? dt : 0;
    this.wasAirborne = airborne;
    const resolved = this.resolved;
    resolved.clear();
    const addResolved = (name: string, weight: number) => {
      if (weight < .001) return;
      const key = this.clipMap.has(name) ? name
        : name.startsWith('idle') || speed < .2 ? 'idle_rifle'
        : name.includes('_w_') ? 'run_w_rifle' : 'run_e_rifle';
      const prev = resolved.get(key);
      resolved.set(key, prev !== undefined ? prev + weight : weight);
    };
    if (airborne && this.clipMap.has(this.jumpClip)) {
      const takeoff = this.clipMap.get(this.jumpClip)!.duration;
      const inairStand = isPistol ? 'inair_stand_pistol' : 'inair_stand_rifle';
      const inairCrouch = isPistol ? 'inair_crouch_stand_pistol' : 'inair_crouch_stand_rifle';
      const jumpCrouch = isPistol ? 'jump_crouch_stand_pistol' : 'jump_crouch_stand_rifle';
      const blend = this.clipMap.has(inairStand) ? clamp((this.airTime - takeoff * .6) / .12, 0, 1) : 0;
      const airDuck = this.clipMap.has(inairCrouch) && this.clipMap.has(jumpCrouch) ? duck : 0;
      addResolved(this.jumpClip, (1 - blend) * (1 - airDuck));
      addResolved(inairStand, blend * (1 - airDuck));
      addResolved(jumpCrouch, (1 - blend) * airDuck);
      addResolved(inairCrouch, blend * airDuck);
    } else {
      addResolved(isPistol ? 'idle_pistol' : 'idle_rifle', (1 - moving) * (1 - duck));
      addResolved(isPistol ? 'idle_crouch_pistol' : 'idle_crouch_rifle', (1 - moving) * duck);
      for (let i = 0; i < 8; i++) {
        const amount = dirWeights[i];
        if (amount <= 0) continue;
        if (walkFactor > 0) addResolved(walkKeys[i], amount * walkFactor);
        if (runFactor > 0) addResolved(runKeys[i], amount * runFactor);
        if (crouchFactor > 0) addResolved(crouchKeys[i], amount * crouchFactor);
      }
      if (isPistol && !this.clipMap.has(`gesture_idle_${actor.equipment}`)) {
        const suffix = actor.equipment === 'hkp2000' ? 'hkp' : actor.equipment;
        const idleName = `idle_${suffix}`, crouchName = `idle_crouch_${suffix}`;
        if (this.clipMap.has(idleName)) addResolved(idleName, 1 - duck);
        if (this.clipMap.has(crouchName)) addResolved(crouchName, duck);
      }
    }
    this.advanceFlinches(dt, resolved);
    const weaponIdle = `gesture_idle_${actor.equipment}`;
    if (!airborne && this.clipMap.has(weaponIdle)) resolved.set(weaponIdle, 1);
    for (const action of this.activeActions) action.enabled = false;
    for (const [name, weight] of resolved) {
      if (weight <= .001) continue;
      const action = this.actionFor(name);
      if (!action) continue;
      action.enabled = true;
      action.setEffectiveWeight(weight);
      const length = action.getClip().duration;
      // Native idle clips can be a single pose at t=0, with no duration.
      action.time = length <= 0 ? 0 : name.startsWith('jump') ? Math.min(this.airTime, Math.max(0, length - .0001))
        : name.startsWith('idle') || name.startsWith('gesture_idle_') ? (this.idleTime * .167) % length
        : name.startsWith('flinch_') ? Math.min(this.flinchElapsed(name), Math.max(0, length - .0001))
        : name.startsWith('inair') ? this.idleTime % length : this.gaitPhase * length;
    }
    if (actor.reloading && !this.gesture?.name.includes('reload')) this.playAction(actor.equipment, 'reload',
      {duration: frame.reloadDuration, crouched: actor.duckAmount > .5});
    if (!actor.reloading && this.gesture?.name.includes('reload')) this.gesture = undefined;
    if (this.gesture) {
      const gesture = this.gesture, action = this.actionFor(gesture.name)!;
      gesture.elapsed = gesture.name.includes('reload') && Number.isFinite(frame.reloadProgress)
        ? clamp(frame.reloadProgress!, 0, 1) * gesture.duration
        : frame.reloadRemaining !== undefined && gesture.name.includes('reload')
          ? Math.max(0, gesture.duration - frame.reloadRemaining) : gesture.elapsed + dt;
      const window = gesture.name.includes('reload') ? nativeReloadWindow(actor.equipment, frame.reloadPhase) : undefined;
      const phaseProgress = Number.isFinite(frame.reloadProgress) ? clamp(frame.reloadProgress!, 0, 1) : gesture.elapsed / gesture.duration;
      if (!window && gesture.elapsed >= gesture.duration) this.gesture = undefined;
      else {
        const fade = Math.min(.08, gesture.duration / 4);
        action.enabled = true; action.time = window ? Math.min(action.getClip().duration, window.start + phaseProgress * window.duration)
          : gesture.elapsed / gesture.duration * action.getClip().duration;
        action.setEffectiveWeight(window ? frame.reloadPhase === 'shell' ? 1 : frame.reloadPhase === 'start' ? Math.min(1, phaseProgress * gesture.duration / fade)
          : Math.max(0, Math.min(1, (1 - phaseProgress) * gesture.duration / fade))
          : Math.min(1, gesture.elapsed / fade, (gesture.duration - gesture.elapsed) / fade));
        // Absolute native poses replace the weapon idle, rather than adding its
        // deltas twice; additive firing layers keep the weapon idle underneath.
        const idle = this.actions.get(weaponIdle);
        if (idle && this.absoluteGestures.has(gesture.name)) idle.setEffectiveWeight(1 - action.getEffectiveWeight());
      }
    }
    this.evaluatePose();
    // Authored gesture clips are native; this small spine/head pitch distribution is estimated.
    if (Math.abs(actor.pitch) > 1e-6) {
      this.model.updateWorldMatrix(true, false);
      if (this.weaponAim) {
        this.weaponAim.position.copy(this.weaponAim.bone.position); this.weaponAim.quaternion.copy(this.weaponAim.bone.quaternion);
        this.weaponAim.hand.updateWorldMatrix(true, false);
        this.handBeforeAim.copy(this.weaponAim.hand.matrixWorld).invert();
      }
      this.model.getWorldQuaternion(this.quaternion); this.axis.set(1, 0, 0).applyQuaternion(this.quaternion);
      const pitchScale = clamp(actor.pitch, -1.15, 1.15) * (actor.reloading ? .35 : 1);
      for (const value of this.aimBones) {
        value.quaternion.copy(value.bone.quaternion);
        value.bone.getWorldQuaternion(this.quaternion);
        this.inverse.setFromAxisAngle(this.axis, pitchScale * value.weight);
        this.quaternion.premultiply(this.inverse);
        value.bone.parent?.getWorldQuaternion(this.inverse); this.inverse.invert();
        value.bone.quaternion.copy(this.inverse.multiply(this.quaternion)); value.bone.updateWorldMatrix(false, false);
      }
      // Only these two chains are needed for the grip correction. The renderer
      // updates the complete skeleton once, instead of walking it twice here.
      this.aimApplied = true;
      if (this.weaponAim) {
        const {bone, hand} = this.weaponAim;
        hand.updateWorldMatrix(true, false); bone.updateWorldMatrix(true, false);
        this.weaponAimMatrix.copy(hand.matrixWorld).multiply(this.handBeforeAim).multiply(bone.matrixWorld);
        if (bone.parent) this.weaponAimMatrix.premultiply(this.handBeforeAim.copy(bone.parent.matrixWorld).invert());
        this.weaponAimMatrix.decompose(bone.position, bone.quaternion, bone.scale); bone.updateWorldMatrix(false, false);
      }
    }
    if (actor.equipment === 'elite' && !this.gesture) this.dualGrip.update();
  }

  /** Solves the corpse as a joint rig and poses the skeleton by rotating bones only, so the skin never stretches. */
  private updateDynamicDeath(actor: DuelActorSnapshot, dt: number, velocity?: Vec) {
    this.model.updateWorldMatrix(true, false);
    if (this.dynamicDeath?.sleeping && this.model.matrixWorld.equals(this.deathPoseRoot)) return;
    if (!this.dynamicDeath) {
      this.dying = true; this.gesture = undefined; this.flinches = [];
      const pose: {bone: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion}[] = [];
      this.model.traverse(bone => {if (bone instanceof THREE.Bone) pose.push({bone, position: bone.position.clone(), quaternion: bone.quaternion.clone()});});
      this.mixer.stopAllAction();
      for (const value of pose) {value.bone.position.copy(value.position); value.bone.quaternion.copy(value.quaternion);}
      this.model.updateWorldMatrix(true, true);
      const worldPosition = (name: string) => {
        const bone = this.model.getObjectByName(name); return bone ? bone.getWorldPosition(new THREE.Vector3()) : undefined;
      };
      const rig = buildCorpseRig(worldPosition);
      if (!rig) {this.deathWorld = undefined; this.dying = false; this.updateDeath(actor, dt); return;}
      this.dynamicDeath = new DeathPhysics(rig.bodies, rig.links, velocity ?? {x: actor.velocity.x, y: 0, z: actor.velocity.z},
        {struts: rig.struts, hinges: rig.hinges, limbs: rig.limbs, capsules: rig.capsules, selfCollision: true, damping: .97, friction: .45, iterations: 24});
      // The lethal shot pushes the part it hit, plus a share of the trunk; a limb takes the side the bullet entered.
      const direction = actor.deathDirection ?? {x: -Math.sin(actor.yaw), y: 0, z: -Math.cos(actor.yaw)};
      const speed = actor.deathImpulse ?? 2;
      // Start a whole-body tip about the feet. A push on one light joint alone is
      // absorbed by the constraints while gravity crumples the legs vertically.
      // Preserve the incoming travel velocity; this is only the loss-of-balance response.
      const horizontal = Math.hypot(direction.x, direction.z);
      const dx = horizontal > .001 ? direction.x / horizontal : -Math.sin(actor.yaw);
      const dz = horizontal > .001 ? direction.z / horizontal : -Math.cos(actor.yaw);
      const feet = Math.min(...rig.bodies.filter(body => body.name.startsWith('ankle_')).map(body => body.position.y));
      const height = Math.max(...rig.bodies.map(body => body.position.y)) - feet;
      // A crouched body has a shorter lever and can balance on both feet and a
      // hand. Preserve the upper-body push and let it fall slightly off centre.
      const lean = (actor.id % 2 ? 1 : -1) * .18 * stanceCurve(actor.duckAmount);
      if (Number.isFinite(feet)) for (const body of rig.bodies) {
        const tip = Math.max(0, body.position.y - feet) * (.9 + Math.min(speed, 4.5) * .15) * Math.min(1.6, 1.5 / Math.max(.65, height));
        this.dynamicDeath.impulse(body.name, {x: (dx + dz * lean) * tip, y: 0, z: (dz - dx * lean) * tip});
      }
      const limb = direction.x * Math.cos(actor.yaw) - direction.z * Math.sin(actor.yaw) > 0 ? 'L' : 'R';
      const targets: Record<Hitgroup, [string, number][]> = {
        head: [['head_0', 1], ['spine_2', .35]],
        chest: [['spine_2', 1], ['arm_upper_L', .6], ['arm_upper_R', .6], ['head_0', .4]],
        stomach: [['pelvis', 1], ['spine_2', .6]],
        arm: [[`arm_lower_${limb}`, 1], [`arm_upper_${limb}`, .5], ['spine_2', .3]],
        leg: [[`leg_lower_${limb}`, 1], [`leg_upper_${limb}`, .5], ['pelvis', .3]],
      };
      for (const [name, share] of targets[actor.deathGroup ?? 'chest'])
        this.dynamicDeath.impulse(name, {x: direction.x * speed * share, y: (direction.y * speed - .3) * share, z: direction.z * speed * share});
      const has = (name: string) => rig.bodies.some(body => body.name === name);
      const bind = (name: string) => {
        const bone = this.model.getObjectByName(name)!;
        return {bone, quaternion: bone.getWorldQuaternion(new THREE.Quaternion())};
      };
      const segment = (name: string, child: string, from = name) => {
        const direction = worldPosition(child)!.sub(worldPosition(from)!).normalize();
        const chain = rig.limbs.find(limb => limb.root === name || limb.joint === name);
        const normal = chain && this.dynamicDeath!.limbNormal(chain.root);
        const limb = normal && chain ? {root: chain.root, basis: this.basisQuaternion(direction.clone(),
          new THREE.Vector3(normal.x, normal.y, normal.z).cross(direction), new THREE.Quaternion())} : undefined;
        this.deathBindings.push({...bind(name), position: name === 'pelvis', limb,
          segment: {from: from === name ? undefined : from, child, direction}});
      };
      // Use one long, wide frame for the rigid torso. Solving the chest separately
      // magnifies tiny contact corrections into a twist of the upper spine.
      const fullTorso = ['neck_0', 'arm_upper_L', 'arm_upper_R'].every(has);
      const frames = fullTorso ? [['pelvis', 'neck_0', 'arm_upper_L', 'arm_upper_R']]
        : [['pelvis', 'spine_2', 'leg_upper_L', 'leg_upper_R'], ['spine_2', 'arm_upper_L', 'arm_upper_L', 'arm_upper_R']];
      for (const [name, primary, left, right] of frames) {
        if (![name, primary, left, right].every(has)) {if (has(name) && has(name === 'pelvis' ? 'spine_2' : 'head_0')) segment(name, name === 'pelvis' ? 'spine_2' : 'head_0'); continue;}
        // The shoulder girdle's primary axis runs from the chest to the midpoint between the shoulders.
        const to = name === 'pelvis' ? worldPosition(primary)! : worldPosition(left)!.add(worldPosition(right)!).multiplyScalar(.5);
        const basis = this.basisQuaternion(to.sub(worldPosition(name)!), worldPosition(right)!.sub(worldPosition(left)!), new THREE.Quaternion());
        this.deathBindings.push({...bind(name), position: name === 'pelvis', frame: {primary, left, right, basis}});
      }
      // The neck follows the head joint, which hangs free of the shoulder girdle.
      if (has('neck_0') && has('head_0')) segment('neck_0', 'head_0');
      for (const [name, child] of [['arm_upper_L', 'arm_lower_L'], ['arm_lower_L', 'hand_L'], ['arm_upper_R', 'arm_lower_R'], ['arm_lower_R', 'hand_R'],
        ['leg_upper_L', 'leg_lower_L'], ['leg_lower_L', 'ankle_L'], ['leg_upper_R', 'leg_lower_R'], ['leg_lower_R', 'ankle_R']] as const)
        if (has(name) && has(child)) segment(name, child);
    }
    for (const contact of this.dynamicDeath.step(dt, this.deathWorld)) this.onDeathContact?.(contact);
    const {a, b, basis} = this.scratch;
    for (const binding of this.deathBindings) {
      const point = this.dynamicDeath.point(binding.bone.name)!;
      if (binding.position) {
        this.vector.set(point.x, point.y, point.z);
        binding.bone.parent?.worldToLocal(this.vector); binding.bone.position.copy(this.vector);
      }
      if (binding.segment) {
        const child = this.dynamicDeath.point(binding.segment.child)!, from = binding.segment.from ? this.dynamicDeath.point(binding.segment.from)! : point;
        this.vector.set(child.x - from.x, child.y - from.y, child.z - from.z).normalize();
        if (binding.limb) {
          const normal = this.dynamicDeath.limbNormal(binding.limb.root)!;
          b.set(normal.x, normal.y, normal.z).cross(this.vector);
          this.basisQuaternion(this.vector, b, this.quaternion).multiply(basis.copy(binding.limb.basis).invert()).multiply(binding.quaternion);
        } else this.quaternion.setFromUnitVectors(binding.segment.direction, this.vector).multiply(binding.quaternion);
      } else if (binding.frame) {
        const primary = this.dynamicDeath.point(binding.frame.primary)!, left = this.dynamicDeath.point(binding.frame.left)!, right = this.dynamicDeath.point(binding.frame.right)!;
        if (binding.frame.primary === binding.frame.left) a.set((left.x + right.x) / 2 - point.x, (left.y + right.y) / 2 - point.y, (left.z + right.z) / 2 - point.z);
        else a.set(primary.x - point.x, primary.y - point.y, primary.z - point.z);
        b.set(right.x - left.x, right.y - left.y, right.z - left.z);
        this.basisQuaternion(a, b, this.quaternion).multiply(basis.copy(binding.frame.basis).invert()).multiply(binding.quaternion);
      } else continue;
      binding.bone.parent?.getWorldQuaternion(this.inverse); this.inverse.invert();
      binding.bone.quaternion.copy(this.inverse.multiply(this.quaternion));
      binding.bone.updateWorldMatrix(false, true);
    }
    this.deathPoseRoot.copy(this.model.matrixWorld);
  }
  /** Rotation of the frame whose x axis is `primary` and whose z axis is normal to `primary` and `secondary`. */
  private basisQuaternion(primary: THREE.Vector3, secondary: THREE.Vector3, target: THREE.Quaternion) {
    const {c, matrix} = this.scratch;
    const x = primary.normalize();
    const z = c.crossVectors(x, secondary);
    if (z.lengthSq() < 1e-10) z.set(0, 1, 0).cross(x);
    if (z.lengthSq() < 1e-10) z.set(1, 0, 0).cross(x);
    z.normalize();
    const y = secondary.crossVectors(z, x);
    return target.setFromRotationMatrix(matrix.makeBasis(x, y, z));
  }

  private updateDeath(actor: DuelActorSnapshot, dt: number, age?: number) {
    const first = !this.dying;
    this.model.position.y = 0;
    this.model.updateWorldMatrix(true, true);
    const pelvis = this.model.getObjectByName('pelvis');
    const head = this.model.getObjectByName('head_0');
    const initialHip = pelvis?.matrixWorld.elements[13] ?? Infinity;
    const initialHead = head?.matrixWorld.elements[13] ?? Infinity;
    if (first) {
      this.dying = true;
      const tracks: THREE.KeyframeTrack[] = [];
      this.model.traverse(bone => {
        if (!(bone instanceof THREE.Bone)) return;
        tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.position`, [0], bone.position.toArray()),
          new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, [0], bone.quaternion.toArray()));
      });
      // Blend inside the mixer. Editing bones after sampling leaves constant
      // native tracks stale because PropertyMixer skips unchanged outputs.
      this.deathBlend = this.mixer.clipAction(new THREE.AnimationClip('death-hit-pose', 0, tracks));
      this.deathBlend.paused = true; this.deathBlend.enabled = false;
    }
    this.deathTime = age ?? this.deathTime + dt;
    if (first) {
      const variant = deathVariant(actor);
      const standing = this.actionFor(`death_fall_${variant}`), crouched = this.actionFor(`death_crouch_fall_${variant}`);
      this.bakedDeath = !!standing && !!crouched;
      if (standing && crouched) {
        const duck = stanceCurve(actor.duckAmount);
        this.deathActions = [{action: standing, weight: 1 - duck}, {action: crouched, weight: duck}].filter(value => value.weight > 0);
      } else {
        const names = actor.duckAmount > .2 ? ['death_chest_b', 'death_gut_a'] : ['death_chest_a', 'death_chest_b', 'death_gut_a'];
        const action = this.actionFor(names[actor.id % names.length]);
        if (action) this.deathActions = [{action, weight: 1}];
      }
    }
    const action = this.deathActions[0]?.action;
    if (!action) {
      // The small baseline asset can finish loading before the full motion set.
      const t = clamp(this.deathTime / BOT_COLLAPSE_SECONDS, 0, 1);
      this.model.rotation.x = -1.45 * t * t * (3 - 2 * t);
      return;
    }
    for (const candidate of this.actions.values()) candidate.enabled = this.deathActions.some(value => value.action === candidate);
    action.setEffectiveWeight(1);
    // Standing death clips must not lift a crouched victim back to standing.
    // Enter at compatible hip and head heights, blending from the hit pose.
    // Leave some headroom for the curved joint-rotation blend; matching only
    // the endpoints can briefly straighten the upper body between them.
    if (first && !this.bakedDeath && actor.duckAmount > .2 && pelvis) {
      for (this.deathStart = 0; this.deathStart < Math.min(1.2, action.getClip().duration - 1 / 30); this.deathStart += 1 / 30) {
        action.time = this.deathStart; this.evaluatePose(); this.model.updateWorldMatrix(true, true);
        const lowest = Math.min(...this.bodyContacts.map(({bone, radius}) => bone.matrixWorld.elements[13] - radius));
        const lift = Math.max(0, this.model.matrixWorld.elements[13] - lowest);
        if (pelvis.matrixWorld.elements[13] + lift <= initialHip + .03 &&
          (!head || head.matrixWorld.elements[13] + lift <= initialHead - actor.duckAmount * 6 * UNIT)) break;
      }
    }
    const blend = clamp(this.deathTime / DEATH_POSE_BLEND_SECONDS, 0, 1);
    // Physics is baked offline. Sample real seconds, never compress a whole
    // extracted clip into a fixed collapse budget or retime individual joints.
    for (const {action: fall, weight} of this.deathActions) {
      fall.time = Math.min(this.deathStart + this.deathTime, Math.max(0, fall.getClip().duration - .0001));
      fall.setEffectiveWeight(weight * blend);
    }
    if (this.deathBlend) {
      this.deathBlend.enabled = blend < 1;
      this.deathBlend.setEffectiveWeight(1 - blend);
    }
    this.evaluatePose();
    // CS2 hands these poses to its physics system. A small contact correction
    // keeps this lightweight, non-ragdoll presentation out of the floor.
    this.model.updateWorldMatrix(true, true);
    const floor = this.model.matrixWorld.elements[13];
    const lowest = Math.min(...this.bodyContacts.map(({bone, radius}) => bone.matrixWorld.elements[13] - radius));
    this.model.position.y = Math.max(0, floor - lowest);
  }

  private evaluatePose() {
    syncAnimationActions(this.actions.values(), this.activeActions, this.deathBlend);
    this.mixer.update(0);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.gesture = undefined;
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model);
    this.clipMap.clear(); this.actions.clear(); this.activeActions.clear(); this.resolved.clear(); this.absoluteGestures.clear();
    this.nodes.clear(); this.unitScaleNodes.clear(); this.restPose.length = 0; this.aimBones.length = 0; this.bodyContacts.length = 0;
    this.deathBindings = []; this.dynamicDeath = undefined; this.flinches = [];
  }
}
