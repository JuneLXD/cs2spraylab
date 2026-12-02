import * as THREE from 'three';
import {stanceCurve,type Vec} from '../actor-physics';
import {isBlockedBySolid,type Arena} from './geometry';
import type {DuelActorSnapshot} from './types';
import type {EnemyShadowProxy} from './shadows';

export type ActorShadow=EnemyShadowProxy & {polygon:Vec[]};
const sun={x:-9,y:18,z:8};
const sunLength=Math.hypot(sun.x,sun.y,sun.z);
const sunDir:Vec={x:sun.x/sunLength,y:sun.y/sunLength,z:sun.z/sunLength};
const sunSlopeX=sun.x/sun.y,sunSlopeZ=sun.z/sun.y;
const ringCos=Float64Array.from({length:12},(_,i)=>Math.cos(i*Math.PI/6));
const ringSin=Float64Array.from({length:12},(_,i)=>Math.sin(i*Math.PI/6));
const scratchRay:Vec={x:0,y:0,z:0};

// A bounded projected silhouette is shared by rendering and perception. It is
// not a Source 2 shadow map, and never exposes the hidden caster to the sensor.
export function actorShadow(actor:DuelActorSnapshot,arena:Arena):ActorShadow|undefined {
  if(!actor.alive)return;
  const height=1.72-.45*stanceCurve(actor.duckAmount);
  const topY=actor.feet+height;
  const top:Vec={x:actor.position.x,y:topY,z:actor.position.z};
  if(isBlockedBySolid(top,sunDir,arena,40))return;
  const rootY=actor.feet+.035;
  const projX=top.x-topY*sunSlopeX,projZ=top.z-topY*sunSlopeZ;
  const baseX=top.x-rootY*sunSlopeX,baseZ=top.z-rootY*sunSlopeZ;
  const dx=projX-baseX,dz=projZ-baseZ,length=Math.hypot(dx,dz),yaw=Math.atan2(dz,dx);
  const cosYaw=Math.cos(yaw),sinYaw=Math.sin(yaw),rx=length/2+.16,rz=.18;
  const cx=(baseX+projX)/2,cz=(baseZ+projZ)/2;
  const polygon:Vec[]=new Array(12);
  for(let i=0;i<12;i++) {
    const lx=ringCos[i]*rx,lz=ringSin[i]*rz;
    const px=cx+lx*cosYaw-lz*sinYaw,pz=cz+lx*sinYaw+lz*cosYaw;
    const vx=px-top.x,vy=.015-topY,vz=pz-top.z,distance=Math.hypot(vx,vy,vz);
    scratchRay.x=vx/distance;scratchRay.y=vy/distance;scratchRay.z=vz/distance;
    if(isBlockedBySolid(top,scratchRay,arena,distance-.02))return;
    polygon[i]={x:px,y:.015,z:pz};
  }
  const center:Vec={x:cx,y:.015,z:cz};
  return {id:`actor-shadow:${actor.id}:${actor.generation}`,side:actor.side,contrast:.27,samples:[center,...polygon],polygon};
}

export function actorShadows(actors:readonly DuelActorSnapshot[],arena:Arena) {
  const shadows:ActorShadow[]=[];
  for(let i=0;i<actors.length;i++) {
    const shadow=actorShadow(actors[i],arena);
    if(shadow)shadows.push(shadow);
  }
  return shadows;
}

/** Single batched mesh for all actor shadows (1 draw call instead of 1 per actor). */
export class ActorShadowRenderer {
  readonly group=new THREE.Group();
  private readonly geometry=new THREE.BufferGeometry();
  private readonly material=new THREE.MeshBasicMaterial({color:'#182426',transparent:true,opacity:.27,depthWrite:false,side:THREE.DoubleSide});
  private readonly mesh:THREE.Mesh;
  private buffer=new Float32Array(24*10*3*3);
  private position:THREE.BufferAttribute;
  constructor() {
    this.position=new THREE.BufferAttribute(this.buffer,3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position',this.position);
    this.geometry.setDrawRange(0,0);
    this.mesh=new THREE.Mesh(this.geometry,this.material);
    this.mesh.name='batched-actor-shadows';
    this.mesh.frustumCulled=false;
  }
  update(shadows:readonly ActorShadow[]) {
    let vertices=0;
    for(let s=0;s<shadows.length;s++) {
      const n=shadows[s].polygon.length;
      if(n>=3)vertices+=(n-2)*3;
    }
    if(!vertices) {
      if(this.mesh.parent)this.group.remove(this.mesh);
      this.geometry.setDrawRange(0,0);
      return;
    }
    const floats=vertices*3;
    if(floats>this.buffer.length) {
      this.buffer=new Float32Array(Math.max(floats,this.buffer.length*2));
      this.position=new THREE.BufferAttribute(this.buffer,3).setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute('position',this.position);
    }
    let offset=0;
    const out=this.buffer;
    for(let s=0;s<shadows.length;s++) {
      const poly=shadows[s].polygon;
      if(poly.length<3)continue;
      const p0=poly[0];
      for(let i=1;i<poly.length-1;i++) {
        const p1=poly[i],p2=poly[i+1];
        out[offset++]=p0.x;out[offset++]=p0.y;out[offset++]=p0.z;
        out[offset++]=p1.x;out[offset++]=p1.y;out[offset++]=p1.z;
        out[offset++]=p2.x;out[offset++]=p2.y;out[offset++]=p2.z;
      }
    }
    this.position.needsUpdate=true;
    this.geometry.setDrawRange(0,vertices);
    if(!this.mesh.parent)this.group.add(this.mesh);
  }
  dispose(){this.group.clear();this.geometry.dispose();this.material.dispose();}
}
