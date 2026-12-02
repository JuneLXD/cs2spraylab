import type {DuelStatus} from '../duel/DuelEngine';
import type {RangeStatus} from '../engine';
import type {Mode} from '../config';

const rounded = (value: number | undefined, scale = 1) => value === undefined ? undefined : Math.round(value * scale);
const ceil = (value: number | undefined) => value === undefined ? undefined : Math.ceil(value);
const sameArray = (a?: readonly number[], b?: readonly number[]) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => Math.ceil(v) === Math.ceil(b[i])));

/** Returns true when two RangeStatus snapshots render identically on the HUD. */
export function sameVisibleRangeStatus(a: RangeStatus, b: RangeStatus, mode: Mode, hideHud = false): boolean {
  if (a === b) return true;
  if (a.active !== b.active || a.weapon !== b.weapon || a.assets !== b.assets || a.input !== b.input
    || a.audio !== b.audio || a.shortcutProtected !== b.shortcutProtected) return false;
  if (mode === 'pop' && hideHud && a.active && b.active) return true;
  if (a.equipped !== b.equipped || a.slot !== b.slot || a.equipReady !== b.equipReady
    || a.firing !== b.firing || a.hitFlash !== b.hitFlash
    || a.remaining !== b.remaining || a.magazine !== b.magazine || a.reserve !== b.reserve
    || a.reloadSilent !== b.reloadSilent
    || (a.reload > 0) !== (b.reload > 0) || rounded(a.reload, 10) !== rounded(b.reload, 10)
    || rounded(a.reloadProgress, 100) !== rounded(b.reloadProgress, 100)
    || ceil(a.recharge) !== ceil(b.recharge)
    || Math.round(a.speed) !== Math.round(b.speed)
    || rounded(a.distance, 10) !== rounded(b.distance, 10)
    || a.shots !== b.shots || a.hits !== b.hits || a.heads !== b.heads) return false;
  if (mode === 'transfer' && !sameArray(a.targetHealth, b.targetHealth)) return false;
  if (a.pop || b.pop) {
    if (!a.pop || !b.pop) return false;
    const rateA = a.pop.seconds ? Math.round(a.pop.pops / a.pop.seconds * 60) : 0;
    const rateB = b.pop.seconds ? Math.round(b.pop.pops / b.pop.seconds * 60) : 0;
    if (a.pop.pops !== b.pop.pops || a.pop.hits !== b.pop.hits || a.pop.shots !== b.pop.shots
      || rateA !== rateB || a.pop.phase !== b.pop.phase) return false;
    if (a.pop.cluster?.remaining !== b.pop.cluster?.remaining || a.pop.cluster?.total !== b.pop.cluster?.total
      || a.pop.cluster?.cleared !== b.pop.cluster?.cleared) return false;
    if (a.pop.hold || b.pop.hold) {
      if (!a.pop.hold || !b.pop.hold) return false;
      const pctA = a.pop.hold.heldSeconds ? Math.round(a.pop.hold.onTargetSeconds / a.pop.hold.heldSeconds * 100) : 0;
      const pctB = b.pop.hold.heldSeconds ? Math.round(b.pop.hold.onTargetSeconds / b.pop.hold.heldSeconds * 100) : 0;
      const offA = Math.round(Math.max(0, a.pop.hold.heldSeconds - a.pop.hold.onTargetSeconds) * 10);
      const offB = Math.round(Math.max(0, b.pop.hold.heldSeconds - b.pop.hold.onTargetSeconds) * 10);
      if (pctA !== pctB || offA !== offB || Math.round(a.pop.hold.progress * 100) !== Math.round(b.pop.hold.progress * 100)) return false;
    }
  }
  if (a.drill || b.drill) {
    if (!a.drill || !b.drill) return false;
    if (a.drill.round !== b.drill.round || a.drill.completed !== b.drill.completed || a.drill.passed !== b.drill.passed
      || a.drill.scenario !== b.drill.scenario || a.drill.covered !== b.drill.covered
      || a.drill.exposure !== b.drill.exposure || a.drill.side !== b.drill.side
      || a.drill.peekDirection !== b.drill.peekDirection || a.drill.phase !== b.drill.phase
      || a.drill.accurate !== b.drill.accurate || rounded(a.drill.error, 10) !== rounded(b.drill.error, 10)
      || rounded(a.drill.remaining, 10) !== rounded(b.drill.remaining, 10)
      || a.drill.last?.movementScore !== b.drill.last?.movementScore
      || a.drill.last?.shots !== b.drill.last?.shots || a.drill.last?.hits !== b.drill.last?.hits) return false;
  }
  return true;
}

/** Returns true when two DuelStatus snapshots render identically in DuelStage while actively playing. */
export function sameVisibleDuelStatus(a: DuelStatus, b: DuelStatus, variant: 'duel' | 'deathmatch' | 'botz' | 'reflex' | 'redline' | 'blitz', roundSeconds: number): boolean {
  if (a === b) return true;
  if (a.phase !== b.phase || a.paused !== b.paused || a.outcome !== b.outcome
    || a.mapLoading !== b.mapLoading || a.input !== b.input || a.shortcutProtected !== b.shortcutProtected) return false;
  // Outside active fighting (ready, paused, result) always propagate so review/scorecard/countdown stay exact.
  if (a.phase !== 'fighting' || a.paused) return false;
  if (Math.ceil(a.health) !== Math.ceil(b.health) || Math.ceil(a.armor) !== Math.ceil(b.armor)
    || a.ammo !== b.ammo || a.reserve !== b.reserve || a.reloading !== b.reloading || a.reloadSilent !== b.reloadSilent
    || (a.reloading && (rounded(a.reloadRemaining, 10) !== rounded(b.reloadRemaining, 10)
      || rounded(a.reloadProgress, 100) !== rounded(b.reloadProgress, 100)))
    || ceil(a.recharge) !== ceil(b.recharge)
    || a.enemies !== b.enemies || a.kills !== b.kills || Math.round(a.damage) !== Math.round(b.damage)
    || a.caption !== b.caption || a.equipped !== b.equipped
    || a.loadout?.primary !== b.loadout?.primary || a.loadout?.sidearm !== b.loadout?.sidearm
    || a.pickup !== b.pickup || a.interaction !== b.interaction || a.arenaDesign !== b.arenaDesign
    || a.killFeed !== b.killFeed) return false;
  if (a.deathmatch || b.deathmatch) {
    if (a.deaths !== b.deaths
      || rounded(a.respawnIn, 10) !== rounded(b.respawnIn, 10)
      || rounded(a.immuneFor, 10) !== rounded(b.immuneFor, 10)
      || Math.floor(a.seconds) !== Math.floor(b.seconds)) return false;
  } else if (variant === 'botz' || variant === 'reflex' || variant === 'redline') {
    if (!a.botz || !b.botz) return a.botz === b.botz;
    const clockA = a.botz.sessionSeconds ? Math.max(0, Math.ceil(a.botz.sessionSeconds - a.botz.seconds)) : Math.floor(a.botz.seconds);
    const clockB = b.botz.sessionSeconds ? Math.max(0, Math.ceil(b.botz.sessionSeconds - b.botz.seconds)) : Math.floor(b.botz.seconds);
    if (a.botz.kills !== b.botz.kills || a.botz.hits !== b.botz.hits || a.botz.shots !== b.botz.shots
      || a.botz.leaks !== b.botz.leaks || clockA !== clockB
      || Math.round(a.botz.accuracy) !== Math.round(b.botz.accuracy)
      || Math.round(a.botz.headshotRate) !== Math.round(b.botz.headshotRate)
      || a.botzHistory !== b.botzHistory) return false;
  } else if (variant === 'blitz') {
    if (!a.blitz || !b.blitz) return a.blitz === b.blitz;
    if (a.blitz.arena !== b.blitz.arena || a.blitz.arenas !== b.blitz.arenas
      || a.blitz.name !== b.blitz.name || a.blitz.level !== b.blitz.level
      || a.blitz.deaths !== b.blitz.deaths || a.blitz.clears !== b.blitz.clears
      || a.blitz.swung !== b.blitz.swung || Math.floor(a.seconds) !== Math.floor(b.seconds)) return false;
  } else {
    const remA = Math.max(0, Math.ceil(roundSeconds - a.seconds));
    const remB = Math.max(0, Math.ceil(roundSeconds - b.seconds));
    if (remA !== remB) return false;
  }
  return true;
}
