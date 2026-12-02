import {advanceActor, DEG, STEP, UNIT, type ActorKinematics, type Vec} from '../actor-physics';
import {advanceActorCommand} from '../actor-command';
import {gameData, pistolIds, type Weapon, type Pistol} from '../config';
import {botConfig, rosterBehaviors, sanitizeDuelConfig, type DuelConfig, type SkillLevel} from './config';
import {chooseSwingers, swingSchedule, type BlitzArena, type BlitzConfig, type BlitzSwinger} from './blitz';
import {BotBrain, type BotNavigator} from './brain';
import {TacticalBrain} from './tactics';
import {TeamSpawner} from './team-spawns';
import {navigable, routeTo} from './navigation';
import {isKnifeBackstab,resolveDamage} from './damage';
import {acousticSolids, canFitInArena, moveInArena, pointOnRay, testArena, traceActor, traceSolid, type Arena} from './geometry';
import {observeBot} from './perception';
import {randomStream} from './rng';
import {interpolateActors} from './presentation';
import {createBotTraits} from './skill';
import {idleCommand, type ActorCommand, type DuelActorSnapshot, type DuelEvent, type Hitgroup} from './types';
import {traceHitboxes} from './hitboxes';
import {DuelWeaponState, type FiredRound} from './weapon-state';
import {fitsTerrain, verticalContact} from '../actor-collision';
import {TERRAIN_RULES} from '../terrain';
import {FOOTSTEP_RANGE, footstepGain, gunshotGain, gunshotRange} from '../sound-model';
import {proficiency} from './awareness';
import {equipmentForSlot, equipmentStats, type Equipment, type Slot} from '../equipment';
import {DuelCoach} from './coaching';
import {coveredSpawns} from './spawns';
import {applyTagging, recoverTagging, type TaggingState} from '../tagging';
import {DamagePunch} from '../aim-punch';
import {ViewPunch} from '../view-punch';
import {FootstepCadence} from '../footsteps';
import {RadarMemory} from './radar';
import {resolveBulletRay} from './penetration';
import {traceMelee} from './melee';
import {advanceEnvironment,createEnvironmentState,damageEnvironmentPiece,environmentPieceId,environmentSolids,solidsOfKind,
  useEnvironmentPiece,arenaBoostPOIs,type EnvironmentState,type EnvironmentResult} from './environment';
import {actorBody,arenaMovementEnvironment,arenaTerrainNear,canWalkTo, arenaFloor} from './traversal';
import {TeamTacticsPlanner,BoostPlanner,type TacticalPeer,type TeamContact,type BoostPlan,type BoostPOI} from './coordination';
import {TerrainTactics} from './terrain-tactics';
import {actorShadows} from './shadow-scene';
import {AcousticScene} from '../spatial-audio';
import {BOTZ_PLAYER_SPAWN, BotzSpawner, BotzStrafe, emptyBotzStats, sanitizeBotzConfig, WorkshopSpawner, workshopPlayerSpawn,
  type BotzConfig, type BotzStats} from './botz';
import {atMouth, REFLEX_ISLAND, REFLEX_PLAYER_SPAWN, REFLEX_REACH, REFLEX_TOUCH, ReflexCrouch, reflexRing, ReflexSpawner,
  ReflexStrafe, reflexTarget, type ReflexRun} from './reflex';
import type {AimPlayer, AimRecorder, AimTarget} from '../aim-report';
import type {VisibleEnemy} from './perception';

type CombatActor = ActorKinematics & TaggingState & {
  id: number;
  generation: number;
  side: 'player' | 'enemy';
  pitch: number;
  punch: DamagePunch;
  viewPunch: ViewPunch;
  deathDirection?: Vec;
  deathGroup?: Hitgroup; deathImpulse?: number;
  /** Deathmatch spawn protection ends at this time, or when the actor attacks. */
  immuneUntil?: number;
  health: number;
  armor: number;
  helmet: boolean;
  alive: boolean;
  weapon: DuelWeaponState;
  command: ActorCommand;
  footsteps: FootstepCadence;
  inventory: Map<Equipment, DuelWeaponState>;
  equipReadyAt: number;
};
type PendingHit = {victim: CombatActor; weapon: Equipment; direction: Vec; event: Extract<DuelEvent, {kind: 'hit'}>};
export type DroppedWeapon = {id: number; equipment: Weapon; ammo: number; reserve?:number; position: Vec; picked: boolean};

const limitPitchDelta = (pitch: number, delta: number) => Math.max(-89 * DEG - pitch, Math.min(89 * DEG - pitch, delta));

const makeActor = (id: number, side: CombatActor['side'], x: number, z: number, weapon: Equipment,
  health: number, armored: boolean, seed: number): CombatActor => ({
  id, generation: 1, side,
  position: {x, y: 64 * UNIT, z}, velocity: {x: 0, z: 0}, yaw: side === 'player' ? 0 : Math.PI,
  pitch: 0, feet: 0, verticalVelocity: 0, eyeHeight: 64 * UNIT, duckAmount: 0, duckFlag: false, jumpHeld: false,
  health, armor: armored ? 100 : 0, helmet: armored, alive: true,
  flinchStack: 1, velocityModifier: 1,
  punch: new DamagePunch(randomStream(seed, `damage-punch:${id}`)),
  viewPunch: new ViewPunch(),
  weapon: new DuelWeaponState(weapon, randomStream(seed, `shot:${id}`)), command: idleCommand(),
  footsteps: new FootstepCadence(),
  inventory: new Map(), equipReadyAt: 0,
});

/** Source's CheckStuck at spawn time: a hull that starts inside a solid can never move (the voxelised clip at the
 * foot of aim_redline's stairs overlaps one T spawn by 10 cm), so the nearest free pose within half a metre is used;
 * sideways nudges are preferred over standing on the lip. */
export function freeSpawnPose<T extends {x: number; y: number; z: number}>(spawn: T, arena: Arena): T {
  const height = 72 * UNIT, eye = 64 * UNIT;
  const world = {solids: arenaTerrainNear(arena, {x: spawn.x, y: spawn.y + eye, z: spawn.z}), floor: arenaFloor(arena), bounds: arena};
  const fits = (x: number, feet: number, z: number) => fitsTerrain({x, y: feet + eye, z}, feet, height, world);
  if (fits(spawn.x, spawn.y, spawn.z)) return spawn;
  const nudges: {dx: number; dy: number; dz: number}[] = [];
  for (let up = .05; up <= TERRAIN_RULES.stepHeight + 1e-9; up += .05) nudges.push({dx: 0, dy: up, dz: 0});
  for (let ring = .05; ring <= .5 + 1e-9; ring += .05) for (let k = 0; k < 8; k++)
    nudges.push({dx: Math.cos(k * Math.PI / 4) * ring, dy: 0, dz: Math.sin(k * Math.PI / 4) * ring});
  nudges.sort((a, b) => Math.hypot(a.dx, 2 * a.dy, a.dz) - Math.hypot(b.dx, 2 * b.dy, b.dz));
  for (const {dx, dy, dz} of nudges) if (fits(spawn.x + dx, spawn.y + dy, spawn.z + dz))
    return {...spawn, x: spawn.x + dx, y: spawn.y + dy, z: spawn.z + dz};
  // At a native corner, voxel rounding can overlap both the floor and wall.
  // Neither a pure lift nor a pure sideways nudge can clear that combination.
  const combined: typeof nudges = [];
  for (const {dx, dz} of nudges.filter(nudge => nudge.dy === 0))
    for (let dy = .05; dy <= TERRAIN_RULES.stepHeight + 1e-9; dy += .05) if (Math.hypot(dx, dy, dz) <= .5 + 1e-9) combined.push({dx, dy, dz});
  combined.sort((a, b) => Math.hypot(a.dx, 2 * a.dy, a.dz) - Math.hypot(b.dx, 2 * b.dy, b.dz));
  for (const {dx, dy, dz} of combined) if (fits(spawn.x + dx, spawn.y + dy, spawn.z + dz))
    return {...spawn, x: spawn.x + dx, y: spawn.y + dy, z: spawn.z + dz};
  return spawn;
}

/** Stand an actor on a map spawn point, facing the way it faces. */
const placeAt = (actor: CombatActor, spawn: {x: number; y: number; z: number; yaw: number}) => {
  Object.assign(actor, {position: {x: spawn.x, y: spawn.y + 64 * UNIT, z: spawn.z}, feet: spawn.y, yaw: spawn.yaw, grounded: true});
};

export class DuelSimulation {
  readonly config: DuelConfig;
  readonly arena: Arena;
  readonly authoredArena: Arena;
  environment: EnvironmentState;
  readonly actors: CombatActor[];
  readonly drops: DroppedWeapon[] = [];
  readonly radar = new RadarMemory();
  time = 0;
  tick = 0;
  accumulator = 0;
  phase: 'ready' | 'fighting' | 'result' = 'ready';
  outcome?: 'won' | 'lost' | 'draw';
  private paused = false;
  private shotId = 0;
  private events: DuelEvent[] = [];
  private brains = new Map<number, BotBrain | TacticalBrain>();
  private controlledBots = new Set<number>();
  private lastCalloutAt = new Map<number, number>();
  private previous: DuelActorSnapshot[] = [];
  private history: {at: number; actors: DuelActorSnapshot[]}[] = [];
  private nextThinkAt = STEP;
  private displayed?: DuelActorSnapshot[];
  private combatActions = new Map<number,{action:DuelActorSnapshot['action'];at:number}>();
  private usedAt = new Map<number,number>();
  private hasSidearm = true;
  private dropSequence = 1000;
  private readonly teamPlanner=new TeamTacticsPlanner();
  private readonly boostPlanner=new BoostPlanner();
  private readonly terrainTactics:TerrainTactics;
  private terrainCommand?:{actorId:number;command:Partial<ActorCommand>};
  private boostPlan:BoostPlan|null=null;
  private teamContacts:TeamContact[]=[];
  private lastShotAt=new Map<number,number>();
  private lastHurtAt=new Map<number,number>();
  private lastDownAt=new Map<number,number>();
  private lastContactAt=new Map<number,number>();
  private readonly acoustics=new AcousticScene();
  private boostFeasibility=new Map<string,boolean>();
  readonly coach = new DuelCoach();
  playerAspect = 16 / 9;
  /** Aim Botz: passive bots that respawn, with no rounds unless the session is timed. On the 'island' map (Fast Aim /
   * Reflex) they rush you instead of standing in a yard. */
  readonly botz?: BotzConfig;
  readonly botzStats: BotzStats = emptyBotzStats();
  private botzSpawner?: BotzSpawner | WorkshopSpawner;
  private reflexSpawner?: ReflexSpawner;
  /** Per life: crouched, strafing, a Reflex run, or closing in on you (a lane: its spawn and the line across it).
   * `ledge`: the height of the ledge, crate or catwalk it stands on, which it must not walk off. */
  private botzLives = new Map<number, {crouch: boolean; strafe?: BotzStrafe; run?: ReflexRun; spam?: ReflexCrouch; ledge?: number;
    close?: {strafe: ReflexStrafe; origin: {x: number; z: number}; across: {x: number; z: number}}}>();
  private respawnAt = new Map<number, number>();
  /** Deathmatch on an imported map: no rounds; the player (T) and the bots (CT) respawn on their own side after
   * `config.respawnSeconds`, kills and deaths keep counting. */
  readonly deathmatch: boolean = false;
  readonly deathmatchStats = {kills: 0, deaths: 0};
  private teamSpawner?: TeamSpawner;
  private initialLoadout = {hasPrimary: true, hasSidearm: true};
  private floorSpots: readonly (readonly [number, number, number])[] = [];
  /** Blitz: the arena's swingers wait at their hold spots until their swing time, then set off for you. */
  readonly blitz?: {config: BlitzConfig; arena: BlitzArena; level: SkillLevel};
  private blitzLives = new Map<number, {swingAt: number; swung: boolean; stopped: boolean; swinger: BlitzSwinger}>();
  /** The aim report's recorder, when the engine keeps one. It sees the bots you can see (sampled every four steps, as the coach
   * does), each of your shots and what they hit. `triggerShots` counts the shots of the current trigger press. */
  aimLog?: AimRecorder;
  /** Local discharge feedback is available at the accepted shot, even between draws. */
  onPlayerFire?: (shot: Extract<DuelEvent, {kind: 'fire'}>) => void;
  private aimSight = new Set<number>();
  private nextSightAt = 0;
  private triggerShots = 0;
  private aimShots = new Map<number, number>();

  constructor(config: DuelConfig = sanitizeDuelConfig({}), private seed = 1, arena: Arena = testArena(), private playerWeapon: Weapon = 'ak47', private sidearm: Pistol = 'usp', private hasPrimary = true, botz?: BotzConfig,
    blitz?: {config: BlitzConfig; arena: BlitzArena; level: SkillLevel}) {
    this.config = sanitizeDuelConfig(config);
    this.botz = botz && sanitizeBotzConfig(botz);
    this.terrainTactics=new TerrainTactics(seed);
    this.authoredArena = arena;
    this.environment = createEnvironmentState(arena);
    this.arena = {...arena,solids:environmentSolids(arena,this.environment)};
    this.acoustics.setBoxes(this.arena.solids.length > 128 ? acousticSolids(this.arena) : this.arena.solids);
    this.actors = [makeActor(0, 'player', 0, 8, hasPrimary ? playerWeapon : sidearm, this.config.playerHealth, this.config.playerArmor, seed)];
    this.actors[0].armor = this.config.playerArmor ? this.config.playerArmorPoints : 0;
    this.actors[0].helmet = this.config.playerArmor && this.config.playerHelmet;
    this.initialLoadout = {hasPrimary, hasSidearm: this.hasSidearm};
    this.deathmatch = !this.botz && !!this.arena.workshop && this.config.respawnSeconds > 0;
    if (this.deathmatch) {
      this.teamSpawner = new TeamSpawner(this.arena, seed);
      // Roaming goals: floor spots an actor hull can stand on without touching the navigation margin.
      this.floorSpots = this.arena.workshop!.spots.filter(spot => spot[1] < .05 && navigable({x: spot[0], y: spot[1], z: spot[2]}, this.arena, this.environment));
      placeAt(this.actors[0], freeSpawnPose(this.teamSpawner.first('t'), this.arena));
      const behaviors = rosterBehaviors(this.config, seed);
      for (let index = 0; index < this.config.botCount; index++) this.actors.push(this.spawnDuelBot(index + 1, 1, behaviors[index]));
      // Spawn protection is yours only: bots can be shot the moment they appear.
      if (this.deathmatch) this.actors[0].immuneUntil = this.time + this.config.spawnImmunitySeconds;
      return;
    }
    if (blitz && this.arena.workshop) {
      // Blitz: you at the arena's spot, the swingers hidden at their hold spots facing you, each with its swing time.
      this.blitz = blitz;
      const scene = blitz.arena;
      placeAt(this.actors[0], freeSpawnPose({x: scene.player.x, y: scene.player.y, z: scene.player.z, yaw: scene.player.yaw}, this.arena));
      this.actors[0].pitch = scene.player.pitch ?? 0;
      const random = randomStream(seed, 'blitz:swingers');
      const swingers = chooseSwingers(scene, this.config.botCount, random), swingAt = swingSchedule(swingers.length, blitz.config, random);
      swingers.forEach((swinger, index) => {
        const id = index + 1, bot = botConfig(this.config, index);
        const actor = makeActor(id, 'enemy', swinger.hold.x, swinger.hold.z, bot.weapon, bot.health, bot.armor, seed + id * 7919);
        actor.armor = bot.armor ? bot.armorPoints : 0; actor.helmet = bot.armor && bot.helmet;
        const facing = Math.atan2(-(scene.player.x - swinger.hold.x), -(scene.player.z - swinger.hold.z));
        placeAt(actor, freeSpawnPose({x: swinger.hold.x, y: swinger.hold.y, z: swinger.hold.z, yaw: swinger.yaw ?? facing}, this.arena));
        actor.pitch = swinger.pitch ?? 0;
        const traits = createBotTraits(bot.skill, seed, id);
        if (blitz.config.reactionMs > 0) traits.recognitionMedianMs = blitz.config.reactionMs;
        if (blitz.config.repeekReactionMs > 0) traits.repeekRecognitionMs = blitz.config.repeekReactionMs;
        this.brains.set(id, new BotBrain(traits, 'holder', bot.accuracy, randomStream(seed, `brain:${id}`), this.blitzNavigator(swinger.peek ?? swinger.hold)));
        this.blitzLives.set(id, {swingAt: swingAt[index], swung: false, stopped: false, swinger});
        this.actors.push(actor);
      });
      return;
    }
    if (this.botz?.map === 'island') {
      this.actors[0].position = {...REFLEX_PLAYER_SPAWN};
      this.reflexSpawner = new ReflexSpawner(this.botz, this.arena, seed);
      // The first bots set off one after another rather than as a single wave.
      const stagger = Math.min(.45, 3 / this.botz.botCount);
      for (let id = 1; id <= this.botz.botCount; id++) this.actors.push(this.spawnBot(id, 1, undefined, (id - 1) * stagger));
      return;
    }
    if (this.botz && this.arena.workshop) {
      // An imported map: you start at a spawn, bots stand on its spots.
      const spawn = workshopPlayerSpawn(this.arena.workshop);
      Object.assign(this.actors[0], {position: {x: spawn.x, y: spawn.y + 64 * UNIT, z: spawn.z}, feet: spawn.y, yaw: spawn.yaw, grounded: true});
      this.botzSpawner = new WorkshopSpawner(this.botz, this.arena, seed, spawn);
      for (let id = 1; id <= this.botz.botCount; id++) this.actors.push(this.spawnBot(id, 1));
      return;
    }
    if (this.botz) {
      this.actors[0].position = {...BOTZ_PLAYER_SPAWN};
      this.botzSpawner = new BotzSpawner(this.botz, this.arena, seed);
      for (let id = 1; id <= this.botz.botCount; id++) this.actors.push(this.spawnBot(id, 1));
      return;
    }
    this.actors[0].position.z *= this.config.arenaScale;
    const spawns = this.arena.solids.length ? coveredSpawns(this.arena, seed, this.config.botCount) : undefined;
    if (spawns) this.actors[0].position = {...spawns.player};
    const behaviors = rosterBehaviors(this.config, seed);
    for (let index = 0; index < this.config.botCount; index++) {
      const bot = botConfig(this.config, index);
      this.actors.push(makeActor(index + 1, 'enemy', (index - (this.config.botCount - 1) / 2) * .88,
        -8 * this.config.arenaScale, bot.weapon, bot.health, bot.armor, seed));
      this.actors[index+1].armor = bot.armor ? bot.armorPoints : 0;
      this.actors[index+1].helmet = bot.armor && bot.helmet;
      if (spawns) this.actors[index + 1].position = {...spawns.bots[index]};
      const traits = createBotTraits(bot.skill, seed, index + 1);
      const random = randomStream(seed, `brain:${index + 1}`);
      this.brains.set(index + 1, arena.lanes?.length
        ? new TacticalBrain(traits, behaviors[index], bot.accuracy, random, this.arena, bot.skill, bot.weapon==='knife'?'ak47':bot.weapon, index + 1, seed % 2)
        : new BotBrain(traits, behaviors[index], bot.accuracy, random));
    }
  }

  start() { if (this.phase === 'ready') this.phase = 'fighting'; }
  get loadout() {return {primary: this.hasPrimary ? this.playerWeapon : null, sidearm: this.hasSidearm ? this.sidearm : null};}
  nearestPickup() {
    const player = this.actors[0];
    if (!player.alive || this.phase !== 'fighting') return;
    return this.drops.filter(drop => !drop.picked && Math.hypot(drop.position.x - player.position.x,
      drop.position.z - player.position.z, drop.position.y - player.feet) < 2)
      .filter(drop => {
        const dy = drop.position.y + .2 - player.position.y;
        const dx = drop.position.x - player.position.x, dz = drop.position.z - player.position.z;
        const distance = Math.hypot(dx, dy, dz);
        return !Number.isFinite(traceSolid(player.position, {x: dx / distance, y: dy / distance, z: dz / distance}, this.arena, distance - .05).distance);
      }).sort((a, b) => Math.hypot(a.position.x - player.position.x, a.position.z - player.position.z) -
        Math.hypot(b.position.x - player.position.x, b.position.z - player.position.z))[0];
  }
  pickupPlayer() {
    const drop = this.nearestPickup(), actor = this.actors[0];
    if (!drop) return false;
    const slot: Slot = pistolIds.includes(drop.equipment as Pistol) ? 2 : 1;
    const old = equipmentForSlot(slot, this.playerWeapon, this.sidearm);
    const replaced=actor.weapon.id===old?actor.weapon:actor.inventory.get(old);
    actor.inventory.delete(old);
    if(replaced) this.drops.push({id:this.dropSequence++,equipment:old as Weapon,ammo:replaced.ammo,reserve:replaced.reserve,
      position:{...actor.position,y:actor.feet+.08},picked:false});
    if (slot === 2) {this.sidearm = drop.equipment as Pistol;this.hasSidearm=true;} else {this.playerWeapon = drop.equipment; this.hasPrimary = true;}
    const picked = new DuelWeaponState(drop.equipment, randomStream(this.seed, `pickup:${drop.id}`));
    picked.ammo = drop.ammo;
    if(drop.reserve!==undefined)picked.reserve=drop.reserve;
    actor.inventory.set(drop.equipment, picked);
    actor.weapon.holster();
    if (actor.weapon.id !== old) actor.inventory.set(actor.weapon.id, actor.weapon);
    actor.weapon = picked;
    actor.equipReadyAt = this.time + equipmentStats(drop.equipment).deploy;
    actor.command.fireHeld = actor.command.firePressed = actor.command.secondaryHeld = false;
    drop.picked = true;
    this.emit({kind: 'pickup', tick: this.tick, actorId: 0, dropId: drop.id, equipment: drop.equipment});
    return true;
  }
  equipPlayer(slot: Slot) {
    if (slot === 1 && !this.hasPrimary) return;
    if (slot === 2 && !this.hasSidearm) return;
    const actor = this.actors[0], id = equipmentForSlot(slot, this.playerWeapon, this.sidearm);
    if (!actor.alive || actor.weapon.id === id) return;
    actor.weapon.holster();
    actor.inventory.set(actor.weapon.id, actor.weapon);
    actor.weapon = actor.inventory.get(id) ?? new DuelWeaponState(id, randomStream(this.seed, `equipment:${id}`));
    actor.inventory.set(id, actor.weapon);
    actor.equipReadyAt = this.time + (this.phase === 'ready' ? 0 : equipmentStats(id).deploy);
    actor.command.fireHeld = actor.command.firePressed = false;
  }
  pause() { this.paused = true; for (const actor of this.actors) actor.command = idleCommand(); }
  resume() { this.paused = false; for (const actor of this.actors) actor.command = idleCommand(); }

  command(actorId: number, patch: Partial<ActorCommand>) {
    const actor = this.actors[actorId];
    if (!actor || !actor.alive) return;
    if (actorId !== 0) this.controlledBots.add(actorId);
    this.applyCommand(actorId,patch);
  }

  /** The local view includes unconsumed mouse counts between simulation steps.
   * Discard overshoot at each pitch limit so reversing direction turns immediately. */
  lookPlayer(yaw: number, pitch: number) {
    const actor = this.actors[0];
    if (!actor.alive) return 0;
    const command = actor.command, before = command.pitchDelta;
    command.yawDelta += yaw;
    command.pitchDelta = limitPitchDelta(actor.pitch, before + pitch);
    return command.pitchDelta - before;
  }

  private applyCommand(actorId: number,patch: Partial<ActorCommand>) {
    const actor=this.actors[actorId];
    if(!actor?.alive)return;
    const pitchDelta = actor.command.pitchDelta + (patch.pitchDelta ?? 0);
    actor.command = {
      ...actor.command, ...patch,
      yawDelta: actor.command.yawDelta + (patch.yawDelta ?? 0),
      pitchDelta: actorId === 0 ? limitPitchDelta(actor.pitch, pitchDelta) : pitchDelta,
      firePressed: actor.command.firePressed || patch.firePressed === true,
      reloadPressed: actor.command.reloadPressed || patch.reloadPressed === true,
      secondaryPressed: actor.command.secondaryPressed || patch.secondaryPressed === true,
      jumpPressed: actor.command.jumpPressed || patch.jumpPressed === true,
      usePressed: actor.command.usePressed || patch.usePressed === true,
      pickupPressed:actor.command.pickupPressed||patch.pickupPressed===true,
      dropPressed: actor.command.dropPressed || patch.dropPressed === true,
    };
  }

  advance(elapsed: number) {
    if (this.phase !== 'fighting' || this.paused) return;
    this.accumulator += Math.min(Math.max(elapsed, 0), .25);
    let duration = this.untilEvent();
    while (this.accumulator + 1e-10 >= duration && this.phase === 'fighting') {
      this.accumulator = Math.max(0, this.accumulator - duration);
      this.step(duration);
      duration = this.untilEvent();
    }
  }

  private untilTick() { return (Math.floor((this.time + 1e-10) / STEP) + 1) * STEP - this.time; }
  private untilEvent() {
    let duration = this.untilTick();
    for (const actor of this.actors) {
      if (!actor.alive) continue;
      const at = Math.min(actor.weapon.actions.nextEventAt, Math.max(actor.equipReadyAt, actor.weapon.nextAttackTime(actor.command)));
      if (at > this.time + 1e-10) duration = Math.min(duration, at - this.time);
    }
    return duration;
  }

  /** Finish elapsed time with the OLD input before applying a key/button edge.
   * Retain the fixed 128 Hz grid; never borrow a future tick to fire a shot. */
  flushInput() {
    if (this.phase !== 'fighting' || this.paused || this.accumulator <= 1e-10) return;
    const duration = this.accumulator;
    this.accumulator = 0;
    this.step(duration);
  }

  /** Consume action edges at their actual event time, without advancing bots,
   * movement, cooldowns, or recovery. Used after the input clock has caught up. */
  processInput() { this.step(0, true); }

  /** Kept for callers outside the browser engine; no future simulation debt. */
  stepEarly() {
    if (this.phase !== 'fighting' || this.paused) return false;
    this.flushInput();
    this.processInput();
    return true;
  }

  step(dt = STEP, playerOnly = false) {
    if (this.phase !== 'fighting' || this.paused) return;
    if (dt > 0) {
      this.history.push({at: this.time, actors: this.snapshot()});
      while (this.history.length > 2 && this.history[1].at < this.time - STEP * 2) this.history.shift();
    }
    this.time += dt;
    this.tick = Math.floor((this.time + 1e-10) / STEP);
    if (!playerOnly) {
      if (this.botz) this.respawnBots(); else if (this.deathmatch) this.respawnDue();
      if (this.botz?.map === 'island') this.catchArrivals();
      this.applyEnvironment(advanceEnvironment(this.authoredArena,this.environment,dt,this.actors.filter(actor=>actor.alive).map(actorBody)),0);
    }
    const actorView = this.snapshot();
    this.previous = actorView;
    if (!playerOnly && !this.botz && this.time + 1e-10 >= this.nextThinkAt) {
      this.nextThinkAt += STEP * 4;
      const shadows=actorShadows(actorView,this.arena);
      const sighted = this.playerSight(actorView);
      this.coach.observe(this.time, actorView[0], sighted);
      if (this.aimLog) this.aimSight = new Set(sighted.map(enemy => enemy.id));
      for (const actor of actorView.slice(1)) {
        if (!actor.alive || this.controlledBots.has(actor.id)) continue;
        const observation=observeBot(this.time, actor, actorView, this.arena, undefined, shadows);
        this.brains.get(actor.id)?.perceive(observation);
        if(observation.visible)this.lastContactAt.set(actor.id,this.time);
      }
      this.radar.observe(this.time,actorView[0],actorView.slice(1),this.arena,this.playerAspect);
      for (const actor of actorView.slice(1)) {
        const brain = this.brains.get(actor.id);
        if (!actor.alive || !(brain instanceof TacticalBrain) ||
          this.time - (this.lastCalloutAt.get(actor.id) ?? -Infinity) < 1.5) continue;
        const report = brain.contactReport(this.time);
        if (!report) continue;
        this.lastCalloutAt.set(actor.id, this.time);
        this.teamContacts.push({reporterId:actor.id,point:report,observedAt:this.time,source:'sight'});
        for (const peer of actorView.slice(1)) {
          if (!peer.alive || peer.id === actor.id) continue;
          const listener = this.brains.get(peer.id);
          if (listener instanceof TacticalBrain) listener.teammateCallout(report, this.time);
        }
      }
      this.teamContacts=this.teamContacts.filter(contact=>this.time-contact.observedAt<2);
      const peers:TacticalPeer[]=actorView.slice(1).filter(actor=>!this.controlledBots.has(actor.id)).map(actor=>({actor,
        level:botConfig(this.config,actor.id-1).skill,behavior:botConfig(this.config,actor.id-1).behavior,
        lastShotAt:this.lastShotAt.get(actor.id),lastHurtAt:this.lastHurtAt.get(actor.id),lastDownAt:this.lastDownAt.get(actor.id),contactAt:this.lastContactAt.get(actor.id)}));
      const assignments=this.teamPlanner.plan(this.time,peers,this.arena.lanes??[],this.teamContacts);
      for(const peer of peers) {
        const brain=this.brains.get(peer.actor.id);
        if(brain instanceof TacticalBrain)brain.coordinate(assignments.find(assignment=>assignment.actorId===peer.actor.id)??null);
      }
      const opportunities:BoostPOI[]=arenaBoostPOIs(this.authoredArena,this.environment).map(poi=>{
        const approach=this.arena.traversalLinks?.find(link=>link.id===poi.approachLinkId);
        return {...poi,approachFrom:approach?.from,approachTo:approach?.to};
      });
      this.boostPlan=this.boostPlanner.plan(this.time,peers,opportunities,(poi,base,climber)=>{
        if(this.boostPlan?.poiId===poi.id)return true;
        const key=`${this.environment.revision}:${poi.id}:${base.actor.id}:${climber.actor.id}:`+
          [base.actor,climber.actor].map(actor=>`${Math.round(actor.position.x)}:${Math.round(actor.position.z)}:${Math.round(actor.feet)}`).join(':');
        const cached=this.boostFeasibility.get(key);if(cached!==undefined)return cached;
        const reachable=canWalkTo({...base.actor.position,y:base.actor.feet},base.actor.feet<poi.base.y-.15?poi.approachFrom??poi.base:poi.base,this.arena)&&
          canWalkTo({...climber.actor.position,y:climber.actor.feet},climber.actor.feet<poi.mount.y-.15?poi.approachFrom??poi.mount:poi.mount,this.arena);
        if(this.boostFeasibility.size>=128)this.boostFeasibility.clear();this.boostFeasibility.set(key,reachable);return reachable;
      });
      this.terrainCommand=this.terrainTactics.plan(this.time,peers,this.arena,this.environment,this.boostPlan?.assignments.map(item=>item.actorId));
    } else if (!playerOnly && this.botz && this.aimLog && this.time + 1e-10 >= this.nextSightAt) {
      // Aim Botz has no coach: the aim report samples your sight lines itself, at the coach's rate.
      this.nextSightAt = this.time + STEP * 4 - 1e-9;
      this.aimSight = new Set(this.playerSight(actorView).map(enemy => enemy.id));
    }
    for (const actor of this.actors.slice(1)) {
      if (playerOnly) break;
      if (!actor.alive || this.controlledBots.has(actor.id)) continue;
      if (this.botz) {this.commandBotz(actor); continue;}
      const brain = this.brains.get(actor.id);
      if (this.blitz) {
        const life = this.blitzLives.get(actor.id);
        if (life && !life.swung) {
          if (this.time < life.swingAt) {this.commandBot(actor, idleCommand()); continue;}
          // Its swing: it heads for where you are and sees you as it rounds the corner.
          life.swung = true;
          if (brain instanceof BotBrain) brain.hear({...this.actors[0].position}, this.time);
        }
      }
      const patch = brain instanceof TacticalBrain
        ? brain.command(actorView[actor.id], this.time, actor.weapon.recovery.recoil, actorView.slice(1))
        : brain?.command(actorView[actor.id], this.time);
      const blitzLife = this.blitzLives.get(actor.id);
      if (patch && blitzLife?.swung && blitzLife.swinger.swing && blitzLife.swinger.widest) {
        const {swing, widest} = blitzLife.swinger;
        if (!blitzLife.stopped) {
          const delta = {x: widest.x - actor.position.x, y: widest.y - actor.position.y, z: widest.z - actor.position.z};
          const distance = Math.hypot(delta.x, delta.y, delta.z);
          blitzLife.stopped = distance < .05 || !Number.isFinite(traceSolid(actor.position,
            {x: delta.x / distance, y: delta.y / distance, z: delta.z / distance}, this.arena, distance).distance);
        }
        // Refrag's direction is fixed in the authored bot's frame, independent of the bot's aim.
        // Stop when the widest-swing target is visible, including when the player has moved away.
        if (!this.lastContactAt.has(actor.id)) {patch.yawDelta = 0; patch.pitchDelta = 0;}
        const moveYaw = actor.yaw + (patch.yawDelta ?? 0);
        patch.forward = blitzLife.stopped ? 0 : -swing.x * Math.sin(moveYaw) - swing.z * Math.cos(moveYaw);
        patch.side = blitzLife.stopped ? 0 : swing.x * Math.cos(moveYaw) - swing.z * Math.sin(moveYaw);
      }
      if (patch) this.commandBot(actor,{...patch,...(this.terrainCommand?.actorId===actor.id?this.terrainCommand.command:{}),
        ...this.boostPlan?.commands.find(command=>command.actorId===actor.id)?.command});
    }
    const shots: {actor: CombatActor; fired: FiredRound; shotId: number}[] = [];
    const movementActors=this.boostPlan?[this.actors[0],...this.actors.slice(1).sort((a,b)=>
      Number(b.id===this.boostPlan!.assignments[0].actorId)-Number(a.id===this.boostPlan!.assignments[0].actorId))]:this.actors;
    for (const actor of movementActors) {
      if (playerOnly && actor.id !== 0) continue;
      if (!actor.alive) continue;
      actor.punch.advance(dt, actor.weapon.recovery.angle);
      const command = actor.command;
      if(command.dropPressed)this.dropWeapon(actor);
      if(command.usePressed)this.useEnvironment(actor.id);
      if(command.pickupPressed&&actor.id===0)this.pickupPlayer();
      if (actor.id === 0 && command.equipSlot) {this.equipPlayer(command.equipSlot); command.equipSlot = undefined;}
      actor.yaw += command.yawDelta;
      actor.pitch = Math.max(-89 * DEG, Math.min(89 * DEG, actor.pitch + command.pitchDelta));
      recoverTagging(actor, dt, actor.grounded ?? actor.feet === 0);
      const zoomBefore=actor.weapon.actions.zoom;
      // Bots scope before firing. They use the same mode-specific speed/accuracy
      // data as the player, without learning anything about hidden positions.
      if (actor.id !== 0 && actor.weapon.id !== 'knife' && gameData.weapons[actor.weapon.id].zoomLevels && !actor.weapon.actions.zoom && !actor.weapon.actions.pendingZoom && command.fireHeld) {
        actor.weapon.actions.secondary(this.time);
      }
      if (actor.footsteps.update(this.time, dt, actor, command)) this.emitSound(actor, 'footstep', actor.position);
      if (actor.id === 0 && !command.fireHeld && !command.firePressed) this.triggerShots = 0;
      // A generated bot steering command is a new segment on every AI update.
      // Human/controlled input persists across the intervening weapon updates.
      const move = actor.id === 0 || this.controlledBots.has(actor.id) ? advanceActorCommand : advanceActor;
      let nearbyActors: (CombatActor & {previous?: DuelActorSnapshot})[] | undefined;
      for (let j = 0; j < this.actors.length; j++) {
        const other = this.actors[j];
        if (!other.alive || other.id === actor.id || this.passesThrough(actor, other)) continue;
        if (other.id === actor.supportId ||
          (Math.abs(other.position.x - actor.position.x) < 4 && Math.abs(other.position.z - actor.position.z) < 4)) {
          (nearbyActors ??= []).push({...other, previous: this.previous[other.id]});
        }
      }
      const next = move(actor, {...command, scopedSlow: actor.weapon.actions.scopedSlowMovement}, actor.weapon.actions.stats.speed * UNIT, dt,
        (from, desired, feet, height) => {
          const staticPosition = moveInArena(from, desired, feet, height, this.arena);
          const clear = (position: Vec) => this.actors.every(other => other === actor || !other.alive ||
            Math.hypot(position.x - other.position.x, position.z - other.position.z) >= 32 * UNIT);
          if (clear(staticPosition)) return staticPosition;
          const xOnly = {...staticPosition, z: from.z};
          if (clear(xOnly)) return xOnly;
          const zOnly = {...staticPosition, x: from.x};
          return clear(zOnly) ? zOnly : from;
        }, (position, feet, height) => canFitInArena(position, feet, height, this.arena),
        (position, from, to, height) => verticalContact(position, from, to, height, arenaTerrainNear(this.arena, position)),
        arenaMovementEnvironment(this.arena, nearbyActors ?? [], actor.id, this.time - dt, actor.pitch, actor.position));
      const landed=next.grounded&&!(actor.grounded??actor.feet===0);
      if (next.landedAt !== undefined && next.landedAt !== actor.landedAt && next.landingVelocity !== undefined &&
        !next.waterLevel && next.supportId === undefined) {
        actor.viewPunch.land(-next.landingVelocity / UNIT, next.landedAt);
        actor.weapon.recovery.land(-next.landingVelocity / UNIT);
      }
      Object.assign(actor,next);
      if (landed) this.emitSound(actor, 'landing', next.position);
      if(actor.id!==0 && (command.forward||command.side)) {
        const door=this.nearestDoor(actor.id);
        if(door && !this.environment.pieces[door.id]?.open && this.time-(this.usedAt.get(actor.id)??-Infinity)>1)
          this.useEnvironment(actor.id);
      }
      for (const state of actor.inventory.values()) if (state !== actor.weapon) state.advancePassive(this.time,dt, !!actor.duckFlag, !actor.grounded);
      // CS2 reloads the player's empty magazine by itself once the last shot's cycle ends. Bots reload through their brain.
      const autoReload = actor.id === 0 && actor.weapon.ammo === 0 && !actor.weapon.reload.active &&
        this.time + 1e-9 >= Math.max(actor.weapon.nextShotAt, actor.weapon.actions.readyAt, actor.equipReadyAt);
      const fired = actor.weapon.advance(this.time, dt, this.time < actor.equipReadyAt
        ? {...command, fireHeld: false, firePressed: false, secondaryHeld: false, secondaryPressed: false}
        : autoReload ? {...command, reloadPressed: true, reloadAutomatic: true} : command, actor);
      if ((this.botz || this.deathmatch) && actor.id === 0) this.refillAmmo(actor);
      if(zoomBefore!==actor.weapon.actions.zoom)this.emit({kind:'action',tick:this.tick,actorId:actor.id,equipment:actor.weapon.id,
        action:actor.weapon.actions.zoom?'scope-in':'scope-out'});
      for(const action of actor.weapon.drainActionEvents()) {
        this.emit({kind:'action',tick:this.tick,actorId:actor.id,equipment:actor.weapon.id,action:action.kind,silent:'silent' in action?action.silent:false});
        if(action.kind==='reload-start')this.combatActions.set(actor.id,{action:'reload',at:this.time});
      }
      command.yawDelta = command.pitchDelta = 0;
      command.firePressed = command.reloadPressed = command.secondaryPressed = false;
      command.usePressed=command.pickupPressed=command.dropPressed=command.jumpPressed=false;
      command.jumpPressOffset=0;
      if (!fired) continue;
      if (fired.viewPunch) actor.viewPunch.add(fired.viewPunch, this.time);
      if (actor.id === 0 && this.botz) {if (fired.kind !== 'melee') this.botzStats.shots++;}
      else if (actor.id === 0) this.coach.shot(this.snapshot()[0]);
      const shotId = this.shotId++;
      if (actor.id === 0 && this.aimLog && fired.kind !== 'melee')
        this.aimShots.set(shotId, this.aimLog.shot(this.time, this.aimPlayer(actor), fired.weapon, this.triggerShots++));
      shots.push({actor, fired, shotId});
      this.lastShotAt.set(actor.id,this.time);
      if (actor.immuneUntil) actor.immuneUntil = 0; // attacking ends spawn protection
      this.combatActions.set(actor.id,{action:'fire',at:this.time});
      this.emit({kind: 'fire', tick: this.tick, actorId: actor.id, shotId,
        equipment: fired.weapon, origin: fired.origin, direction: fired.direction,
        pelletDirections:fired.pelletDirections,alternate:fired.attack==='secondary',ordinal:fired.ordinal});
      this.informHearing(actor, fired.origin, 'gunshot');
    }
    const pending: PendingHit[] = [];
    for (const shot of shots) this.resolveShot(shot.actor, shot.fired, shot.shotId, pending);
    const combined:PendingHit[]=[];
    for(const hit of pending) {
      const prior=combined.find(other=>other.event.shotId===hit.event.shotId&&other.victim.id===hit.victim.id);
      if(prior) {
        prior.event.healthDamage+=hit.event.healthDamage;prior.event.armorDamage+=hit.event.armorDamage;
        if(hit.event.group==='head'){prior.event.group='head';prior.event.point=hit.event.point;}
      } else combined.push(hit);
    }
    const counted = new Map<number, boolean>();
    for (const {victim, weapon, direction, event} of combined) {
      if (!victim.alive) continue;
      // mp_damage_headshot_only: body hits still register, without damage.
      if ((this.botz?.headshotOnly || this.blitz?.config.headshotOnly) && victim.side === 'enemy' && event.group !== 'head') event.healthDamage = event.armorDamage = 0;
      // Spawn protection: the hit still registers, but costs nothing.
      if ((victim.immuneUntil ?? 0) > this.time) {event.healthDamage = event.armorDamage = 0; event.immune = true;}
      const rawDamage = event.healthDamage + event.armorDamage * 2, armorBeforeHit = victim.armor;
      event.healthDamage = Math.min(victim.health, event.healthDamage);
      event.armorDamage = Math.min(victim.armor, event.armorDamage);
      const lethal = victim.alive && victim.health <= event.healthDamage;
      victim.health = Math.max(0, victim.health - event.healthDamage);
      victim.armor = Math.max(0, victim.armor - event.armorDamage);
      if (victim.health === 0) victim.alive = false;
      if (lethal) {
        victim.deathDirection = {...direction}; victim.deathGroup = event.group;
        // The corpse takes the shot's push: Source scales the damage into a ragdoll impulse, capped for sanity.
        victim.deathImpulse = Math.min(4.5, Math.max(1, rawDamage * .06));
      }
      this.lastHurtAt.set(victim.id,this.time);if(lethal)this.lastDownAt.set(victim.id,this.time);
      if (victim.alive && event.healthDamage > 0) applyTagging(victim, weapon, victim.weapon.id);
      if (victim.alive && event.healthDamage > 0) victim.punch.hit({group: event.group, rawDamage, armor: armorBeforeHit, helmet: victim.helmet});
      if (victim.alive && victim.side === 'enemy') {
        const brain = this.brains.get(victim.id);
        if (brain instanceof TacticalBrain) brain.hurt(this.time, victim.health);
      }
      if (lethal && victim.side === 'enemy') for (const peer of this.actors.slice(1)) {
        if (!peer.alive || peer.id === victim.id) continue;
        const brain = this.brains.get(peer.id);
        if (brain instanceof TacticalBrain) brain.teammateCallout(victim.position, this.time);
      }
      event.lethal = lethal;
      if (event.shooter === 0 && victim.side === 'enemy')
        this.aimLog?.hit(this.aimShots.get(event.shotId), `${victim.id}:${victim.generation}`, event.group === 'head', lethal);
      if (this.deathmatch && lethal) {
        if (event.shooter === 0) this.deathmatchStats.kills++;
        if (victim.id === 0) this.deathmatchStats.deaths++;
      }
      if(lethal && event.shooter===0) this.radar.confirmDeath(victim.id,this.time);
      if (this.botz) {
        if (lethal && victim.side === 'enemy') this.respawnAt.set(victim.id, this.time + this.botz.respawnSeconds);
        if (event.shooter === 0 && victim.side === 'enemy') this.countBotzHit(event, weapon, counted);
        this.emit(event);
        continue;
      }
      // Deathmatch leaves no weapons on the floor: everyone respawns with their own loadout.
      if (lethal && victim.side === 'enemy' && victim.weapon.id !== 'knife' && !this.deathmatch) this.drops.push({
        // Respawning bots die many times: each drop needs its own id.
        id: this.deathmatch ? this.dropSequence++ : victim.id, equipment: victim.weapon.id, ammo: victim.weapon.ammo,
        reserve:victim.weapon.reserve,
        position: {...victim.position, y: victim.feet + .08}, picked: false,
      });
      this.coach.hit(event, this.time, this.actors[event.shooter].weapon.id === 'knife');
      this.emit(event);
    }
    this.aimShots.clear();
    const you = this.actors[0];
    if (this.aimLog && dt > 0 && you.alive) this.aimLog.frame(this.time, this.aimPlayer(you), this.actors.filter(bot =>
      bot.alive && bot.side === 'enemy' && this.aimSight.has(bot.id)).map((bot): AimTarget => ({key: `${bot.id}:${bot.generation}`,
      point: {x: bot.position.x, y: bot.feet + 1.62 - .45 * (bot.duckAmount ?? 0), z: bot.position.z}, radius: .12})));
    if (this.botz) {
      if (this.botz.sessionSeconds && this.time + 1e-9 >= this.botz.sessionSeconds) {
        this.outcome = 'won'; this.phase = 'result';
        this.emit({kind: 'round', tick: this.tick, outcome: this.outcome, seconds: this.time});
      }
    } else if (!this.deathmatch && (!this.actors[0].alive || this.actors.slice(1).every(actor => !actor.alive) || this.time >= this.config.roundSeconds)) {
      const playerAlive = this.actors[0].alive, botsAlive = this.actors.slice(1).some(actor => actor.alive);
      this.outcome = playerAlive && !botsAlive ? 'won' : !playerAlive && botsAlive ? 'lost' : 'draw';
      this.phase = 'result';
      this.emit({kind: 'round', tick: this.tick, outcome: this.outcome, seconds: this.time});
    }
  }

  private commandBot(actor: CombatActor, patch: Partial<ActorCommand>) {
    actor.command = {...actor.command, ...patch};
  }

  /** The bots you can see now: a clear sight line inside your field of view (the head height the coach and bots use). */
  private playerSight(view: DuelActorSnapshot[]): VisibleEnemy[] {
    return view.slice(1).flatMap(opponent => {
      const visible = observeBot(this.time, view[0], [opponent], this.arena, {aspect: this.playerAspect, verticalFov: 2 * Math.atan(.75)}).visible;
      return visible ? [visible] : [];
    });
  }
  /** You as the aim report sees you: eye, view without recoil, velocity, the weapon's running speed, keys, stance and whether
   * recoil, view punch and the punch of being hit have settled. */
  private aimPlayer(actor: CombatActor): AimPlayer {
    const recoil = actor.weapon.recovery.recoil, view = actor.viewPunch.sample(this.time), hit = actor.punch.shotFor(actor.weapon.recovery.angle);
    return {eye: {...actor.position}, yaw: actor.yaw, pitch: actor.pitch, vx: actor.velocity.x, vz: actor.velocity.z,
      maxSpeed: actor.weapon.actions.stats.speed * UNIT, forward: actor.command.forward, side: actor.command.side,
      airborne: !(actor.grounded ?? actor.feet === 0), walking: !!actor.command.walk, ducking: !!actor.duckFlag,
      settled: Math.hypot(recoil.yaw, recoil.pitch) < .05 && Math.hypot(view.yaw, view.pitch) < .05 && Math.hypot(hit.yaw, hit.pitch) < .05};
  }

  /** A fresh Aim Botz life: full health and armor at a new spot, facing you. A Reflex bot waits out of sight for `hold` seconds. */
  private spawnBot(id: number, generation: number, previous?: Vec, hold = 0) {
    const botz = this.botz!, player = this.actors[0].position;
    const occupied = this.actors.filter(actor => actor.side === 'enemy' && actor.alive && actor.id !== id).map(actor => actor.position);
    // Entrances with a bot still on its way through them.
    const reflex = this.reflexSpawner?.next(occupied, player, new Set([...this.botzLives].filter(([other, life]) =>
      other !== id && this.actors[other]?.alive && life.run && life.run.leg < 2).map(([, life]) => life.run!.entrance)));
    const spawn: {x: number; z: number; feet: number; elevated?: boolean} = reflex ?? this.botzSpawner!.next(occupied, previous, player);
    const actor = makeActor(id, 'enemy', spawn.x, spawn.z, botz.weapon, botz.health, botz.armor, this.seed);
    actor.generation = generation;
    actor.feet = spawn.feet; actor.position.y = spawn.feet + actor.eyeHeight; actor.grounded = true;
    actor.helmet = botz.armor && botz.helmet;
    actor.yaw = Math.atan2(player.x - spawn.x, player.z - spawn.z) + Math.PI;
    if (reflex) {
      const random = randomStream(this.seed, `reflex:life:${id}:${generation}`);
      this.botzLives.set(id, {crouch: false, run: {entrance: reflex.entrance, route: reflex.route, lane: reflex.lane, leg: 0,
        goAt: this.time + hold, strafe: botz.movement === 'strafe' ? new ReflexStrafe(random, botz.crouch === 'always') : undefined,
        crouch: botz.crouch === 'some' ? new ReflexCrouch(random, this.time + hold) : undefined, crouchAlways: botz.crouch === 'always'}});
      return actor;
    }
    const random = randomStream(this.seed, `botz:life:${id}:${generation}`);
    const toYou = {x: player.x - spawn.x, z: player.z - spawn.z}, length = Math.hypot(toYou.x, toYou.z) || 1;
    this.botzLives.set(id, {crouch: botz.crouch === 'always' || botz.crouch === 'some' && random() < .35,
      strafe: botz.movement === 'strafe' ? new BotzStrafe(random) : undefined,
      close: botz.movement === 'close' ? {strafe: new ReflexStrafe(random), origin: {x: spawn.x, z: spawn.z},
        across: {x: -toYou.z / length, z: toYou.x / length}} : undefined,
      spam: botz.crouch === 'spam' && random() < .5 ? new ReflexCrouch(random, this.time) : undefined,
      ledge: spawn.elevated ? spawn.feet : undefined});
    return actor;
  }

  private respawnBots() {
    for (const [id, at] of this.respawnAt) {
      if (this.time + 1e-9 < at) continue;
      this.respawnAt.delete(id);
      const old = this.actors[id];
      this.actors[id] = this.spawnBot(id, old.generation + 1, old.position);
      this.combatActions.delete(id);
    }
  }

  /** Deathmatch: every dead actor gets a timer when first seen down, then comes back on its own side. */
  private respawnDue() {
    for (const actor of this.actors) if (!actor.alive && !this.respawnAt.has(actor.id)) this.respawnAt.set(actor.id, this.time + this.config.respawnSeconds);
    for (const [id, at] of this.respawnAt) {
      if (this.time + 1e-9 < at) continue;
      this.respawnAt.delete(id);
      const old = this.actors[id];
      this.actors[id] = id === 0 ? this.spawnPlayer(old.generation + 1) : this.spawnDuelBot(id, old.generation + 1);
      if (id === 0) this.actors[id].immuneUntil = this.time + this.config.spawnImmunitySeconds;
      for (const map of [this.combatActions, this.usedAt, this.lastShotAt, this.lastHurtAt, this.lastDownAt, this.lastContactAt, this.lastCalloutAt]) map.delete(id);
    }
  }

  /** Blitz: how many swingers have set off so far. */
  blitzSwung() {let swung = 0; for (const life of this.blitzLives.values()) if (life.swung) swung++; return swung;}
  /** Blitz: when each swinger sets off, by actor id. */
  blitzSchedule() {return [...this.blitzLives].map(([id, life]) => ({id, swingAt: life.swingAt, swung: life.swung}));}

  /** Seconds until a dead actor returns in deathmatch; 0 when alive or not scheduled. */
  respawnIn(id: number) {
    const at = this.respawnAt.get(id);
    return at === undefined ? 0 : Math.max(0, at - this.time);
  }

  /** A deathmatch bot life: its configured loadout, skill and behavior at a CT spawn the player cannot see, with its
   * own brain, aim streams and a route planner for the imported map. */
  private spawnDuelBot(id: number, generation: number, behavior = rosterBehaviors(this.config, this.seed)[id - 1]) {
    const bot = botConfig(this.config, id - 1);
    const living = this.actors.filter(actor => actor.alive && actor.id !== id);
    const spawn = this.teamSpawner!.next('ct', living.map(actor => actor.position),
      living.filter(actor => actor.side === 'player').map(actor => actor.position));
    const actor = makeActor(id, 'enemy', spawn.x, spawn.z, bot.weapon, bot.health, bot.armor, this.seed + generation * 7919);
    actor.generation = generation;
    actor.armor = bot.armor ? bot.armorPoints : 0; actor.helmet = bot.armor && bot.helmet;
    placeAt(actor, freeSpawnPose(spawn, this.arena));
    const traits = createBotTraits(bot.skill, this.seed, id);
    this.brains.set(id, new BotBrain(traits, behavior, bot.accuracy, randomStream(this.seed, `brain:${id}:${generation}`), this.navigator()));
    return actor;
  }

  /** The player's deathmatch respawn: the original loadout, full health and armor, at a T spawn the bots cannot see. */
  private spawnPlayer(generation: number) {
    this.hasPrimary = this.initialLoadout.hasPrimary; this.hasSidearm = this.initialLoadout.hasSidearm;
    const actor = makeActor(0, 'player', 0, 0, this.hasPrimary ? this.playerWeapon : this.sidearm, this.config.playerHealth,
      this.config.playerArmor, this.seed + generation * 7919);
    actor.generation = generation;
    actor.armor = this.config.playerArmor ? this.config.playerArmorPoints : 0;
    actor.helmet = this.config.playerArmor && this.config.playerHelmet;
    const living = this.actors.filter(other => other.alive && other.id !== 0).map(other => other.position);
    placeAt(actor, freeSpawnPose(this.teamSpawner!.next('t', living, living), this.arena));
    actor.equipReadyAt = this.time + equipmentStats(actor.weapon.id).deploy;
    return actor;
  }

  /** A swinger's route: first its peek spot, a step or two out of its hold, then straight at its goal. The grid
   * router is a flat-world tool (obstacles between 0 and 1.8 m) and cannot be trusted on a multi-level map; the
   * peek spot is adjacent to the hold and in your sight, so from there the swinger engages or walks at you. */
  private blitzNavigator(peek: Vec): BotNavigator {
    let swung = false;
    return {
      route: (from, to) => {
        if (!swung && Math.hypot(from.x - peek.x, from.z - peek.z) < .4) swung = true;
        return swung ? [to] : [{...peek}, to];
      },
      roam: () => ({...peek}),
    };
  }

  private navigator(): BotNavigator {
    return {
      route: (from, to) => routeTo(from, to, this.arena, this.environment, {lenient: true}),
      roam: (from, random) => {
        const near = this.floorSpots.filter(([x,, z]) => {const d = Math.hypot(x - from.x, z - from.z); return d > 6 && d < 18;});
        const pool = near.length ? near : this.floorSpots;
        if (!pool.length) return undefined;
        const [x, feet, z] = pool[Math.floor(random() * pool.length)];
        return {x, y: feet, z};
      },
    };
  }

  /** Bots never fire. They turn to face you and, if set, strafe or crouch. */
  private commandBotz(actor: CombatActor) {
    const life = this.botzLives.get(actor.id), player = this.actors[0].position;
    const facing = Math.atan2(player.x - actor.position.x, player.z - actor.position.z) + Math.PI;
    const turn = Math.atan2(Math.sin(facing - actor.yaw), Math.cos(facing - actor.yaw)), limit = Math.PI * STEP;
    const yawDelta = Math.max(-limit, Math.min(limit, turn));
    if (life?.run) {this.commandReflex(actor, life.run, yawDelta); return;}
    const crouch = !!life?.crouch || !!life?.spam?.crouched(this.time);
    const yaw = actor.yaw + yawDelta, right = {x: Math.cos(yaw), z: -Math.sin(yaw)};
    if (life?.close) {
      // Edge in to 6 m, strafe there, and back off inside 4 m: bots that brush past each other slide, and would end up
      // on top of you.
      const dx = player.x - actor.position.x, dz = player.z - actor.position.z, distance = Math.hypot(dx, dz) || 1;
      let wish = this.edgeIn(actor.position, yaw, {x: dx / distance, z: dz / distance}, life.close.strafe,
        life.close.origin, life.close.across, distance > 6 ? 1 : distance < 4 ? -1 : 0);
      if (life.ledge !== undefined) wish = this.stayOn(actor, life.ledge, wish, right, () => life.close!.strafe.flip(this.time));
      this.commandBot(actor, {...this.keysFor(wish, yaw), walk: false, crouch, jump: false, fireHeld: false, firePressed: false, yawDelta});
      return;
    }
    const side = life?.strafe?.side(this.time) ?? 0, strafe = life?.strafe;
    if (life?.ledge !== undefined && strafe) {
      const wish = this.stayOn(actor, life.ledge, {x: right.x * side, z: right.z * side}, right, () => strafe.flip(this.time));
      this.commandBot(actor, {...this.keysFor(wish, yaw), walk: false, crouch, jump: false, fireHeld: false, firePressed: false, yawDelta});
      return;
    }
    this.commandBot(actor, {forward: 0, side, walk: false, crouch, jump: false, fireHeld: false, firePressed: false, yawDelta});
  }

  /** A bot on a ledge, crate or catwalk never steps off it. At the edge it drops its lean and keeps strafing, sliding
   * along the edge up to 60 degrees off its line (crates are square to the map, its line to you is not), or turns back
   * (`turn`). Still sliding toward an edge, it presses against the slide, as a counter-strafe does. */
  private stayOn(actor: CombatActor, level: number, wish: {x: number; z: number}, right: {x: number; z: number}, turn: () => void) {
    const {x: vx, z: vz} = actor.velocity, speed = Math.hypot(vx, vz);
    if (speed > .5 && !this.footing(actor, {x: vx, z: vz}, level)) return {x: -vx / speed, z: -vz / speed};
    if (this.footing(actor, wish, level)) return wish;
    const side = Math.sign(wish.x * right.x + wish.z * right.z) || 1;
    const slide = (sign: number) => [0, 30, -30, 60, -60].map(degrees => {
      const angle = degrees * DEG, cos = Math.cos(angle) * sign, sin = Math.sin(angle) * sign;
      return {x: right.x * cos - right.z * sin, z: right.x * sin + right.z * cos};
    }).find(direction => this.footing(actor, direction, level));
    const along = slide(side);
    if (along) return along;
    turn();
    return slide(-side) ?? {x: 0, z: 0};
  }

  /** Can a bot keep to `level` (the height of its ledge; a lip or a step is fine) a stride ahead in `direction`: floor
   * there, and room for its body? The stride grows with speed, so it can stop in time; at the edge its hull still
   * stands on the ledge with its centre a little past it. */
  private footing(actor: CombatActor, direction: {x: number; z: number}, level: number) {
    const length = Math.hypot(direction.x, direction.z);
    if (length < 1e-6) return true;
    const reach = .1 + Math.hypot(actor.velocity.x, actor.velocity.z) * .15, {hullRadius: r, standingHeight} = TERRAIN_RULES;
    const x = actor.position.x + direction.x / length * reach, z = actor.position.z + direction.z / length * reach;
    let top = -Infinity;
    for (const solid of arenaTerrainNear(this.arena, {x, y: actor.feet, z})) {
      const height = solid.center.y + solid.size.y / 2, dx = Math.abs(x - solid.center.x), dz = Math.abs(z - solid.center.z);
      if (height <= level + .25) {
        if (height > top && dx <= solid.size.x / 2 && dz <= solid.size.z / 2) top = height;
      // A wall, or a crate it would climb onto.
      } else if (solid.center.y - solid.size.y / 2 < actor.feet + standingHeight && dx < solid.size.x / 2 + r && dz < solid.size.z / 2 + r) return false;
    }
    return Math.abs(top - level) <= .25 && !this.actors.some(other => other !== actor && other.alive &&
      Math.abs(other.position.x - x) < 2 * r && Math.abs(other.position.z - z) < 2 * r && Math.abs(other.feet - actor.feet) < standingHeight);
  }

  /** ADAD mostly sideways with a slight lean `toward` (unit), as in Fast Aim / Reflex. More than 2.5 m to either side of
   * its lane (the line through `origin` along which `across` measures), the next switch heads back. `lean` scales the
   * lean: 1 in, 0 none, -1 away. */
  private edgeIn(position: Vec, yaw: number, toward: {x: number; z: number}, strafe: ReflexStrafe,
    origin: {x: number; z: number}, across: {x: number; z: number}, lean: number) {
    const right = {x: Math.cos(yaw), z: -Math.sin(yaw)};
    const offset = (position.x - origin.x) * across.x + (position.z - origin.z) * across.z;
    const back = Math.abs(offset) > 2.5 ? -Math.sign(offset * (right.x * across.x + right.z * across.z)) : 0;
    const keys = strafe.keys(this.time, back === 1 || back === -1 ? back : undefined), forward = keys.forward * lean;
    return {x: toward.x * forward + right.x * keys.side, z: toward.z * forward + right.z * keys.side};
  }

  /** A world-space move as forward/side keys for a bot facing `yaw`. */
  private keysFor(wish: {x: number; z: number}, yaw: number) {
    return {forward: -wish.x * Math.sin(yaw) - wish.z * Math.cos(yaw), side: wish.x * Math.cos(yaw) - wish.z * Math.sin(yaw)};
  }

  /** Reflex: wait out of sight, run through the entrance, then come at you: straight, or strafing A-D while edging
   * closer, and spamming crouch if set. Movement is steered in the world and split into forward/side keys for the way
   * the bot faces (always at you). */
  private commandReflex(actor: CombatActor, run: ReflexRun, yawDelta: number) {
    const idle = {walk: false, jump: false, fireHeld: false, firePressed: false, yawDelta};
    if (this.time + 1e-9 < run.goAt) {this.commandBot(actor, {...idle, forward: 0, side: 0, crouch: run.crouchAlways}); return;}
    // Bots waiting at a mouth go in turn, each turning solid only once nobody solid stands in its way: none can lock together.
    if (run.leg === 0 && atMouth(run, actor.position)) run.queuedAt ??= this.time;
    const clear = run.queuedAt !== undefined && this.actors.every(other => {
      const life = this.botzLives.get(other.id)?.run;
      if (other === actor || other.side !== 'enemy' || !other.alive || !life) return true;
      if (life.leg === 0) return life.entrance !== run.entrance || (life.queuedAt ?? Infinity) >= run.queuedAt!;
      return Math.max(Math.abs(other.position.x - actor.position.x), Math.abs(other.position.z - actor.position.z)) >= 34 * UNIT;
    });
    const target = reflexTarget(run, actor.position, this.actors[0].position, clear), yaw = actor.yaw + yawDelta;
    const dx = target.x - actor.position.x, dz = target.z - actor.position.z, length = Math.hypot(dx, dz) || 1;
    // Strafing and ducking wait until the bot is through the gap: it cannot catch the end of a wall or hold up the next one.
    let wish = {x: dx / length, z: dz / length};
    // Its lane runs from the island out through its entrance.
    if (run.leg === 2 && run.strafe) wish = this.edgeIn(actor.position, yaw, wish, run.strafe, REFLEX_ISLAND, {x: -run.lane.z, z: run.lane.x}, 1);
    this.commandBot(actor, {...idle, forward: -wish.x * Math.sin(yaw) - wish.z * Math.cos(yaw),
      side: wish.x * Math.cos(yaw) - wish.z * Math.sin(yaw),
      crouch: run.crouchAlways || run.leg === 2 && !!run.crouch?.crouched(this.time)});
  }

  /** Authored Blitz holds can overlap; their independently scheduled swings must not block one another.
   * Reflex bots pass through each other until they reach their gap's mouth. Player contact stays solid. */
  private passesThrough(actor: CombatActor, other: CombatActor) {
    if (actor === other || actor.side !== 'enemy' || other.side !== 'enemy') return false;
    if (this.blitzLives.get(actor.id)?.swinger.swing && this.blitzLives.get(other.id)?.swinger.swing) return true;
    if (this.botz?.map !== 'island') return false;
    return this.botzLives.get(actor.id)?.run?.leg === 0 || this.botzLives.get(other.id)?.run?.leg === 0;
  }

  /** Reflex: a bot that reaches the island counts against you and starts again from behind the walls. */
  private catchArrivals() {
    const player = this.actors[0].position;
    for (const actor of this.actors.slice(1)) {
      if (!actor.alive) continue;
      if (reflexRing(actor.position) > REFLEX_REACH && Math.hypot(actor.position.x - player.x, actor.position.z - player.z) > REFLEX_TOUCH) continue;
      this.botzStats.leaks++;
      this.actors[actor.id] = this.spawnBot(actor.id, actor.generation + 1, actor.position, this.botz!.respawnSeconds);
      this.combatActions.delete(actor.id);
    }
  }

  /** sv_infinite_ammo for you in Aim Botz and Deathmatch: 2 keeps reserves full; 1 also refills the magazine after every shot. */
  private refillAmmo(actor: CombatActor) {
    const mode = this.botz ? this.botz.infiniteAmmo : this.deathmatch ? this.config.infiniteAmmo : 'off';
    if (!mode || mode === 'off') return;
    for (const state of new Set([actor.weapon, ...actor.inventory.values()])) {
      if (state.id === 'knife' || state.id === 'zeus') continue;
      const stats = equipmentStats(state.id);
      state.reserve = stats.reserve;
      if (mode === 'magazine' && !state.reload.active) state.ammo = stats.magazine;
    }
  }

  /** Counts each discharge once, however many pellets or bots it hits. */
  private countBotzHit(event: Extract<DuelEvent, {kind: 'hit'}>, weapon: Equipment, counted: Map<number, boolean>) {
    const stats = this.botzStats;
    stats.damage += event.healthDamage;
    if (weapon !== 'knife') {
      const head = counted.get(event.shotId);
      if (head === undefined) stats.hits++;
      if (!head && event.group === 'head') stats.headHits++;
      counted.set(event.shotId, !!head || event.group === 'head');
    }
    if (!event.lethal) return;
    stats.kills++;
    if (event.group === 'head') {
      stats.headshots++; stats.headshotStreak++;
      stats.bestHeadshotStreak = Math.max(stats.bestHeadshotStreak, stats.headshotStreak);
    } else stats.headshotStreak = 0;
  }

  private resolveShot(shooter: CombatActor, fired: FiredRound, shotId: number, pending: PendingHit[]) {
    const targets=this.snapshot().map(current=>{
      // Local training has no network delay to simulate. Test player bullets
      // against the pose actually submitted to the screen, retaining LIVE life,
      // health and armor. A respawn must never inherit its previous life's hit.
      const shown = shooter.id === 0 ? this.displayed?.[current.id] : undefined;
      return {...current, ...(shown ? {position: shown.position, feet: shown.feet,
        hitboxes: shown.hitboxes,
        duckAmount: shown.duckAmount, yaw: shown.yaw, pitch: shown.pitch,
        alive: current.alive && shown.alive && current.generation === shown.generation} : {}),
        armor:Math.max(0,current.armor-pending.filter(hit=>hit.victim.id===current.id).reduce((sum,hit)=>sum+hit.event.armorDamage,0))};
    });
    const addHit=(victim:CombatActor,group:Hitgroup,point:Vec,direction:Vec,damage:{healthDamage:number;armorDamage:number})=>{
      pending.push({victim,weapon:fired.weapon,direction,event:{kind:'hit',tick:this.tick,shooter:shooter.id,victim:victim.id,shotId,group,point,
        healthDamage:damage.healthDamage,armorDamage:damage.armorDamage,lethal:false}});
    };
    if(fired.kind==='melee'||fired.kind==='zeus') {
      const range=fired.maxDistance;
      const surface=traceSolid(fired.origin,fired.direction,this.arena,range);
      let nearest={distance:surface.distance,target:undefined as DuelActorSnapshot|undefined,group:undefined as Hitgroup|undefined};
      for(const target of targets) {
        if(!target.alive||target.id===shooter.id)continue;
        const hit=fired.kind==='melee'?traceMelee(fired.origin,fired.direction,target,Math.min(range,nearest.distance)):
          target.hitboxes !== undefined ? traceHitboxes(fired.origin,fired.direction,target.hitboxes,Math.min(range,nearest.distance)) :
          traceActor(fired.origin,fired.direction,{...target.position,y:target.feet},target.duckAmount,Math.min(range,nearest.distance));
        if(hit.group&&hit.distance<nearest.distance)nearest={distance:hit.distance,target,group:hit.group};
      }
      if(nearest.target&&nearest.group&&nearest.target.side!==shooter.side) {
        const victim=this.actors[nearest.target.id];
        const damage=resolveDamage(fired.weapon,nearest.group,nearest.distance,nearest.target.armor,nearest.target.helmet,
          {attack:fired.attack,firstSlash:fired.firstSlash,backstab:isKnifeBackstab(fired.origin,nearest.target.position,nearest.target.yaw)});
        addHit(victim,nearest.group,pointOnRay(fired.origin,fired.direction,nearest.distance),fired.direction,damage);
      }
      if(fired.kind==='melee')shooter.weapon.resolveMeleeHit(fired.ordinal,!!nearest.target);
      return;
    }
    for(const direction of fired.pelletDirections??[fired.direction]) {
      const ray=resolveBulletRay({origin:fired.origin,direction,range:fired.maxDistance,equipment:fired.weapon,
        arena:this.arena,actors:targets,shooterId:shooter.id,shooterSide:shooter.side});
      for(const contact of ray.contacts) {
        if(contact.kind==='surface') {
          this.emit({kind:'surface',tick:this.tick,shooter:shooter.id,shotId,point:contact.point,surfaceId:contact.surfaceId,
            normal:contact.normal,phase:contact.phase,material:contact.material,residualDamage:contact.residualDamage});
          if(contact.phase==='entry'&&contact.environmentId) {
            this.applyEnvironment(damageEnvironmentPiece(this.authoredArena,this.environment,contact.environmentId,contact.residualDamage,
              {x:direction.x*contact.residualDamage*.2,y:0,z:direction.z*contact.residualDamage*.2}),shooter.id);
          }
        } else if(contact.kind==='actor'&&!contact.friendly) {
          const victim=this.actors[contact.actorId];
          addHit(victim,contact.group,contact.point,direction,contact);
          const target=targets[contact.actorId];if(target)target.armor=Math.max(0,target.armor-contact.armorDamage);
        }
      }
    }
  }

  snapshot(): DuelActorSnapshot[] {
    return this.actors.map(actor => ({
      id: actor.id, generation: actor.generation, side: actor.side, position: {...actor.position}, velocity: {...actor.velocity},
      feet: actor.feet, grounded: actor.grounded ?? actor.feet === 0, verticalVelocity:actor.verticalVelocity, yaw: actor.yaw, pitch: actor.pitch, crouched: (actor.duckAmount ?? 0) >= .5,
      aimPunch: actor.punch.shotFor(actor.weapon.recovery.angle),
      deathDirection: actor.deathDirection ? {...actor.deathDirection} : undefined,
      deathGroup: actor.deathGroup, deathImpulse: actor.deathImpulse, immune: (actor.immuneUntil ?? 0) > this.time,
      duckAmount: actor.duckAmount ?? 0, health: actor.health, armor: actor.armor,
      helmet: actor.helmet, alive: actor.alive, equipment: actor.weapon.id, ammo: actor.weapon.ammo,
      reloading: actor.weapon.reloadUntil > 0,
      reserve: actor.weapon.reserve,reloadSilent:actor.weapon.reloadSilent,
      action:this.combatActions.get(actor.id)?.action,actionAt:this.combatActions.get(actor.id)?.at,
      supportingActor:typeof actor.supportId==='number'?actor.supportId:undefined,
    }));
  }

  botDecision(actorId: number) {
    const brain = this.brains.get(actorId);
    return brain instanceof TacticalBrain ? brain.decisionSnapshot() : undefined;
  }

  renderSnapshot() {
    const current = this.snapshot();
    if (this.paused || this.phase !== 'fighting') return current;
    const at = this.time + this.accumulator - STEP;
    let before = this.history[0];
    for (const sample of this.history) { if (sample.at > at) break; before = sample; }
    const after = this.history.find(sample => sample.at > at) ?? {at: this.time, actors: current};
    const poses = before ? interpolateActors(before.actors, after.actors, at - before.at, after.at - before.at) : current;
    const presented = current.map((actor, index) => {
      const pose = poses[index];
      return pose && actor.alive && actor.generation === pose.generation ? {...actor,
        position: pose.position, velocity: pose.velocity, feet: pose.feet, duckAmount: pose.duckAmount,
        yaw: pose.yaw, pitch: pose.pitch} : actor;
    });
    // Only the local player is predicted, using the same terrain/hull solver.
    // Prediction is read-only: it cannot consume input, RNG, shots or recovery.
    const actor = this.actors[0], command = actor.command;
    const yaw = actor.yaw + command.yawDelta;
    const pitch = Math.max(-89 * DEG, Math.min(89 * DEG, actor.pitch + command.pitchDelta));
    const predicted = actor.alive && this.accumulator > 1e-10 ? advanceActorCommand({...actor, yaw},
      {...command, scopedSlow: actor.weapon.actions.scopedSlowMovement},
      actor.weapon.actions.stats.speed * UNIT, this.accumulator, undefined, undefined, undefined,
      arenaMovementEnvironment(this.arena, this.actors, actor.id, this.time, pitch, actor.position)) : actor;
    presented[0] = {...current[0], position: {...predicted.position}, velocity: {...predicted.velocity},
      feet: predicted.feet, duckAmount: predicted.duckAmount ?? 0, yaw, pitch};
    return presented;
  }

  /** Called only after a rendered frame; inspecting renderSnapshot is pure. */
  present(snapshots: DuelActorSnapshot[]) { this.displayed = snapshots; }

  nearestDoor(actorId=0) {
    const actor=this.actors[actorId];if(!actor?.alive)return;
    const forward={x:-Math.sin(actor.yaw),z:-Math.cos(actor.yaw)};
    return solidsOfKind(this.authoredArena,'door').flatMap(index=>{
      const solid=this.authoredArena.solids[index];
      if(solid.interaction?.kind!=='door')return[];
      const id=environmentPieceId(solid,index),piece=this.environment.pieces[id];
      if(!piece?.active)return[];
      const dx=solid.center.x-actor.position.x,dz=solid.center.z-actor.position.z;
      const distance=Math.hypot(dx,dz);
      return distance<solid.interaction.useRadius+Math.max(solid.size.x,solid.size.z)/2 &&
        (distance<.01||(dx*forward.x+dz*forward.z)/distance>.3)?[{id,distance,open:piece.open}]:[];
    }).sort((a,b)=>a.distance-b.distance)[0];
  }

  useEnvironment(actorId=0) {
    const door=this.nearestDoor(actorId),actor=this.actors[actorId];if(!door)return false;
    const result=useEnvironmentPiece(this.authoredArena,this.environment,door.id,actor.position,this.actors.filter(other=>other.alive).map(actorBody));
    this.applyEnvironment(result,actorId);if(result.changed)this.usedAt.set(actorId,this.time);
    return result.changed;
  }

  private applyEnvironment(result:EnvironmentResult,actorId:number) {
    if(!result.changed)return;
    this.environment=result.state;this.arena.solids=environmentSolids(this.authoredArena,this.environment);
    this.acoustics.setBoxes(this.arena.solids.length > 128 ? acousticSolids(this.arena) : this.arena.solids);
    for(const event of result.events) {
      if(event.kind==='damaged')continue;
      this.emit({kind:'environment',tick:this.tick,actorId,environmentId:event.id,action:event.kind==='opened'?'open':
        event.kind==='closed'?'close':event.kind==='destroyed'?'break':'move',point:event.position});
    }
  }

  private dropWeapon(actor:CombatActor) {
    if(actor.weapon.id==='knife'||actor.weapon.id==='zeus')return false;
    const equipment=actor.weapon.id,stats=equipmentStats(equipment);
    const point={x:actor.position.x-Math.sin(actor.yaw)*.75,y:actor.feet+.08,z:actor.position.z-Math.cos(actor.yaw)*.75};
    const id=this.dropSequence++;
    this.drops.push({id,equipment,ammo:actor.weapon.ammo,reserve:actor.weapon.reserve,position:point,picked:false});
    actor.weapon.holster();actor.inventory.delete(equipment);
    if(actor.id===0) {
      if(pistolIds.includes(equipment as Pistol)){this.hasSidearm=false;this.equipPlayer(this.hasPrimary?1:3);}
      else {this.hasPrimary=false;this.equipPlayer(this.hasSidearm?2:3);}
      actor.inventory.delete(equipment);
    }
    else {
      actor.weapon=new DuelWeaponState('knife',randomStream(this.seed,`drop:${id}`));actor.equipReadyAt=this.time+stats.deploy;
    }
    return true;
  }

  drainEvents(): DuelEvent[] { const events = this.events; this.events = []; return events; }

  private emit(event: DuelEvent) {
    if (this.events.length === 512) this.events.shift();
    const timed = {...event, at: this.time};
    this.events.push(timed);
    if (timed.kind === 'fire' && timed.actorId === 0) this.onPlayerFire?.(timed);
  }

  private emitSound(actor: CombatActor, sound: 'footstep' | 'landing', point: Vec) {
    this.emit({kind: 'sound', tick: this.tick, actorId: actor.id, sound, point: {...point}});
    this.informHearing(actor, point, sound);
  }

  private informHearing(actor: CombatActor, point: Vec, sound: 'footstep' | 'landing' | 'gunshot') {
    if (actor.side !== 'player') return;
    for (const listener of this.actors.slice(1)) {
      if (!listener.alive) continue;
      const brain = this.brains.get(listener.id);
      if (!brain) continue;
      const dx = point.x - listener.position.x, dy = point.y - listener.position.y, dz = point.z - listener.position.z;
      const distance = Math.hypot(dx, dy, dz);
      const range = sound === 'gunshot' ? gunshotRange(actor.weapon.id) : FOOTSTEP_RANGE;
      if (distance > range || distance < .01) continue;
      const path=this.acoustics.resolve(listener.position,point,this.time);
      const occluded=path.gain<1;
      const threshold = .018 + (1 - proficiency(botConfig(this.config, listener.id - 1).skill)) * .03;
      const gain = sound === 'gunshot' ? gunshotGain(actor.weapon.id, distance) : footstepGain(distance);
      if (gain*path.gain < threshold) continue;
      this.lastContactAt.set(listener.id,this.time);
      if (brain instanceof TacticalBrain) brain.hear(path.apparentPosition, this.time, sound, occluded);
      else brain.hear(path.apparentPosition, this.time);
    }
  }
}
