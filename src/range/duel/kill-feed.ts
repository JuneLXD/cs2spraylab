import type {Equipment} from '../equipment';
import type {DuelEvent} from './types';
export type KillEntry = {id:number; at:number; shooter:number; victim:number; shooterName:string; victimName:string; weapon:Equipment; headshot:boolean; fading?:boolean};
export class KillFeedBuffer {
  private entries:KillEntry[]=[];
  private nextId=1;
  private cached:readonly KillEntry[]=[];
  private dirty=false;
  add(event:Extract<DuelEvent,{kind:'hit'}>, weapon:Equipment, at:number, name:(id:number)=>string) {
    if (!event.lethal) return;
    this.entries.push({id:this.nextId++,at,shooter:event.shooter,victim:event.victim,shooterName:name(event.shooter),victimName:name(event.victim),weapon,headshot:event.group==='head'});
    if (this.entries.length>5) this.entries.splice(0,this.entries.length-5);
    this.dirty=true;
  }
  visible(now:number):readonly KillEntry[] {
    if (!this.entries.length) return this.cached;
    let changed=this.dirty;
    if (this.entries.some(entry=>now-entry.at>=6)) {
      this.entries=this.entries.filter(entry=>now-entry.at<6);
      changed=true;
    }
    if (!changed && this.cached.length===this.entries.length) {
      for (let i=0;i<this.entries.length;i++) {
        const entry=this.entries[this.entries.length-1-i];
        if (this.cached[i].id!==entry.id || !!this.cached[i].fading!==(now-entry.at>=5)) {changed=true;break;}
      }
      if (!changed) return this.cached;
    }
    this.dirty=false;
    this.cached=this.entries.length?[...this.entries].reverse().map(entry=>({...entry,fading:now-entry.at>=5})):[];
    return this.cached;
  }
  clear(){this.entries=[];this.cached=[];this.dirty=false;}
}
