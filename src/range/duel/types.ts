import type {Vec, MoveInput} from '../actor-physics';
import type {Equipment, Slot} from '../equipment';
import type {PunchAngle} from '../aim-punch';

export type ActorId = number;
export type ActorCommand = MoveInput & {
  yawDelta: number;
  pitchDelta: number;
  fireHeld: boolean;
  firePressed: boolean;
  reloadPressed: boolean;
  reloadHeld?: boolean;
  /** cl_weapon_stealth_reload_toggle: a silent reload keeps going after R is released. */
  silentReloadToggle?: boolean;
  usePressed?: boolean;
  pickupPressed?:boolean;
  dropPressed?: boolean;
  secondaryPressed?: boolean;
  secondaryHeld?: boolean;
  equipSlot?: Slot;
};
export const idleCommand = (): ActorCommand => ({forward: 0, side: 0, walk: false, crouch: false, jump: false,
  yawDelta: 0, pitchDelta: 0, fireHeld: false, firePressed: false, reloadPressed: false});
export type Hitgroup = 'head' | 'chest' | 'stomach' | 'arm' | 'leg';
export type DuelActorSnapshot = {
  hitboxes?: readonly import('./hitboxes').HitCapsule[];
  id: ActorId;
  generation: number;
  side: 'player' | 'enemy';
  position: Vec;
  feet: number;
  grounded?: boolean;
  verticalVelocity?: number;
  velocity: {x: number; z: number};
  yaw: number;
  pitch: number;
  aimPunch?: PunchAngle;
  deathDirection?: Vec;
  deathGroup?: Hitgroup;
  /** Deathmatch spawn protection (yours only) is active: shots do no damage and draw no blood. */
  immune?: boolean;
  /** Speed (m/s) the lethal shot gives the hit body part of the corpse. */
  deathImpulse?: number;
  crouched: boolean;
  duckAmount: number;
  health: number;
  armor: number;
  helmet: boolean;
  alive: boolean;
  equipment: Equipment;
  ammo: number;
  reloading: boolean;
  reserve?: number;
  reloadSilent?: boolean;
  action?: 'reload' | 'fire' | 'draw' | 'inspect';
  actionAt?: number;
  supportingActor?: number;
};
export type DuelEvent = DuelEventData & {at?: number};
type DuelEventData =
  | {kind: 'action'; tick: number; actorId: ActorId; equipment: Equipment; action: string; silent?: boolean}
  | {kind: 'environment'; tick: number; actorId: ActorId; environmentId: string; action: 'open' | 'close' | 'break' | 'move'; point: Vec}
  | {kind: 'pickup'; tick: number; actorId: ActorId; dropId: number; equipment: Equipment}
  | {kind: 'sound'; tick: number; actorId: ActorId; sound: 'footstep' | 'landing'; point: Vec}
  | {kind: 'fire'; tick: number; actorId: ActorId; shotId: number; equipment: Equipment; origin: Vec; direction: Vec; pelletDirections?:Vec[]; alternate?:boolean; ordinal?:number}
  | {kind: 'hit'; tick: number; shooter: ActorId; victim: ActorId; shotId: number; group: Hitgroup; point: Vec; healthDamage: number; armorDamage: number; lethal: boolean; immune?: boolean}
  | {kind: 'surface'; tick: number; shooter: ActorId; shotId: number; point: Vec; surfaceId: number; normal?:Vec; phase?: 'entry' | 'exit'; material?: string; residualDamage?: number}
  | {kind: 'round'; tick: number; outcome: 'won' | 'lost' | 'draw'; seconds: number};
