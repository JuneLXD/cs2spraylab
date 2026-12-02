import {describe, expect, it} from 'vitest';
import {sameVisibleDuelStatus, sameVisibleRangeStatus} from './status-compare';
import type {DuelStatus} from '../duel/DuelEngine';
import type {RangeStatus} from '../engine';

const baseRange = (): RangeStatus => ({
  weapon: 'ak47', equipped: 'ak47', slot: 1, equipReady: true, magazine: 30,
  active: true, firing: false, hitFlash: false, shots: 5, hits: 4, heads: 2,
  remaining: 25, reserve: 90, reload: 0, speed: 0.2, distance: 12.01,
  input: 'Raw mouse', audio: 'ready', assets: 'Models ready', fps: 144,
  shortcutProtected: false,
});

const baseDuel = (): DuelStatus => ({
  phase: 'fighting', paused: false, health: 100, armor: 100, ammo: 30, reserve: 90,
  reloading: false, enemies: 3, seconds: 10.1, kills: 2, damage: 180,
  input: 'Raw mouse', caption: '', shortcutProtected: false, nextRoundIn: 0,
  equipped: 'ak47', loadout: {primary: 'ak47', sidearm: 'usp'}, killFeed: [],
});

describe('HUD status change detection', () => {
  it('skips Range re-renders for unrendered fps or sub-display jitter', () => {
    const a = baseRange();
    const b = {...a, fps: 240, speed: 0.4, distance: 12.04};
    expect(sameVisibleRangeStatus(a, b, 'guided')).toBe(true);
    expect(sameVisibleRangeStatus(a, {...a, speed: 12}, 'guided')).toBe(false);
    expect(sameVisibleRangeStatus(a, {...a, remaining: 24}, 'guided')).toBe(false);
    expect(sameVisibleRangeStatus(a, {...a, active: false}, 'guided')).toBe(false);
  });

  it('skips active Pop HUD updates when Hide HUD is enabled unless pause or asset state changes', () => {
    const a: RangeStatus = {...baseRange(), pop: {pops: 3, hits: 3, shots: 3, seconds: 5}};
    const b: RangeStatus = {...a, remaining: 20, pop: {pops: 8, hits: 8, shots: 9, seconds: 10}};
    expect(sameVisibleRangeStatus(a, b, 'pop', true)).toBe(true);
    expect(sameVisibleRangeStatus(a, {...b, active: false}, 'pop', true)).toBe(false);
    expect(sameVisibleRangeStatus(a, b, 'pop', false)).toBe(false);
  });

  it('skips Duel re-renders within the same displayed clock second and fires on visible changes', () => {
    const a = baseDuel();
    expect(sameVisibleDuelStatus(a, {...a, seconds: 10.9}, 'duel', 60)).toBe(true);
    expect(sameVisibleDuelStatus(a, {...a, seconds: 11.1}, 'duel', 60)).toBe(false);
    expect(sameVisibleDuelStatus(a, {...a, ammo: 29}, 'duel', 60)).toBe(false);
    expect(sameVisibleDuelStatus(a, {...a, caption: 'HEADSHOT'}, 'duel', 60)).toBe(false);
    expect(sameVisibleDuelStatus(a, {...a, paused: true}, 'duel', 60)).toBe(false);
    expect(sameVisibleDuelStatus(a, {...a, phase: 'result', outcome: 'won'}, 'duel', 60)).toBe(false);
  });

  it('tracks Aim Botz and Deathmatch visible counters accurately', () => {
    const botzA: DuelStatus = {...baseDuel(), botz: {kills: 4, hits: 5, shots: 6, headHits: 4, headshots: 4, damage: 450, headshotStreak: 4, bestHeadshotStreak: 4, leaks: 0, seconds: 12.1, sessionSeconds: 60, accuracy: 83.3, headshotRate: 80, killsPerMinute: 20, secondsPerKill: 3}};
    expect(sameVisibleDuelStatus(botzA, {...botzA, botz: {...botzA.botz!, seconds: 12.4}}, 'redline', 60)).toBe(true);
    expect(sameVisibleDuelStatus(botzA, {...botzA, botz: {...botzA.botz!, seconds: 13.1}}, 'redline', 60)).toBe(false);
    expect(sameVisibleDuelStatus(botzA, {...botzA, botz: {...botzA.botz!, kills: 5}}, 'redline', 60)).toBe(false);

    const dmA: DuelStatus = {...baseDuel(), deathmatch: true, deaths: 1, respawnIn: 0, immuneFor: 0};
    expect(sameVisibleDuelStatus(dmA, {...dmA, seconds: 10.8}, 'deathmatch', 0)).toBe(true);
    expect(sameVisibleDuelStatus(dmA, {...dmA, seconds: 11.1}, 'deathmatch', 0)).toBe(false);
    expect(sameVisibleDuelStatus(dmA, {...dmA, deaths: 2}, 'deathmatch', 0)).toBe(false);
  });
});
