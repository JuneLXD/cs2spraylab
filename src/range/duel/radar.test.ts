import {describe, expect, it, vi} from 'vitest';
import {DuelRadar, RadarMemory, radarPoint} from './radar';
import {testArena} from './geometry';
import type {DuelActorSnapshot} from './types';

const actor=(id:number,x:number,z:number):DuelActorSnapshot=>({id,generation:1,side:id===0?'player':'enemy',
  position:{x,y:1.6256,z},feet:0,velocity:{x:0,z:0},yaw:0,pitch:0,crouched:false,duckAmount:0,
  health:100,armor:100,helmet:true,alive:true,equipment:'ak47',ammo:30,reloading:false});

describe('radar spotting',()=>{
  it('stores visual contacts and freezes their last position when hidden',()=>{
    const radar=new RadarMemory(),arena=testArena(),player=actor(0,0,5),enemy=actor(1,0,-5);
    radar.observe(0,player,[enemy],arena,16/9);
    expect(radar.snapshot(0)[0].position.z).toBe(-5);
    const wall={center:{x:0,y:1,z:0},size:{x:10,y:2,z:1}};arena.solids.push(wall);
    radar.observe(1,player,[{...enemy,position:{x:3,y:1.6256,z:-8}}],arena,16/9);
    expect(radar.snapshot(1)[0].position.z).toBe(-5);
    expect(radar.snapshot(5)).toEqual([]);
  });
  it('does not show enemies behind the player or beyond opaque cover',()=>{
    const radar=new RadarMemory(),arena=testArena();
    radar.observe(0,actor(0,0,0),[actor(1,0,5)],arena,16/9);
    expect(radar.snapshot(0)).toEqual([]);
  });
  it('clears contacts between rounds and marks confirmed deaths briefly',()=>{
    const radar=new RadarMemory(),arena=testArena();
    radar.observe(0,actor(0,0,5),[actor(1,0,-5)],arena,16/9);
    radar.confirmDeath(1,.1);expect(radar.snapshot(.1)[0].dead).toBe(true);
    radar.reset();expect(radar.snapshot(.1)).toEqual([]);
  });
  it('projects forward to the top at every orientation',()=>{
    const arena=testArena(),player={x:0,y:0,z:0};
    for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
      const point=radarPoint({x:-Math.sin(yaw)*5,y:0,z:-Math.cos(yaw)*5},player,yaw,true,.7,arena,144);
      expect(point.x).toBeCloseTo(72);expect(point.y).toBeLessThan(72);
    }
  });
  it('pre-bakes static arena solids once and blits with a single drawImage across updates',()=>{
    const contexts:{fillRect:ReturnType<typeof vi.fn>;drawImage:ReturnType<typeof vi.fn>}[]=[];
    const origDoc=globalThis.document;
    vi.stubGlobal('document',{
      createElement:()=>{
        const ctx={globalAlpha:1,fillStyle:'',strokeStyle:'',setTransform:vi.fn(),clearRect:vi.fn(),
          fillRect:vi.fn(),strokeRect:vi.fn(),save:vi.fn(),restore:vi.fn(),rect:vi.fn(),clip:vi.fn(),
          translate:vi.fn(),rotate:vi.fn(),scale:vi.fn(),beginPath:vi.fn(),closePath:vi.fn(),
          moveTo:vi.fn(),lineTo:vi.fn(),arc:vi.fn(),fill:vi.fn(),stroke:vi.fn(),drawImage:vi.fn()};
        contexts.push(ctx);
        return {className:'',width:0,height:0,hidden:false,setAttribute:vi.fn(),getContext:()=>ctx,remove:vi.fn()};
      },
    });
    try {
      const radar=new DuelRadar({append:vi.fn()} as unknown as HTMLElement);
      const arena=testArena();
      for(let i=0;i<50;i++)arena.solids.push({center:{x:i*.2,y:1,z:0},size:{x:.1,y:2,z:.1}});
      const p=actor(0,0,0),cfg={radarEnabled:true,radarRotate:true,radarScale:.7};
      radar.update(p,[],0,arena,cfg);
      expect(contexts).toHaveLength(2);
      expect(contexts[1].fillRect).toHaveBeenCalledTimes(50);
      expect(contexts[0].drawImage).toHaveBeenCalledTimes(1);
      radar.update({...p,yaw:.5},[],.1,arena,cfg);
      radar.update({...p,yaw:1},[],.2,arena,cfg);
      expect(contexts[1].fillRect).toHaveBeenCalledTimes(50);
      expect(contexts[0].drawImage).toHaveBeenCalledTimes(3);
      arena.solids=[...arena.solids,{center:{x:2,y:1,z:2},size:{x:1,y:2,z:1}}];
      radar.update(p,[],.3,arena,cfg);
      expect(contexts[1].fillRect).toHaveBeenCalledTimes(101);
      radar.dispose();
    } finally {
      vi.stubGlobal('document',origDoc);
    }
  });
});
