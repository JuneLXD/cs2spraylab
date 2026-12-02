"""Execute the current client's ordinary AK movement-bob block with supplied frame state."""
import hashlib,json,math,mmap,struct,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]/'native-audit';sys.path.insert(0,str(ROOT/'python'))
from elftools.elf.elffile import ELFFile
from unicorn import Uc,UC_ARCH_X86,UC_MODE_64,UC_HOOK_CODE
from unicorn.x86_const import *
p=ROOT.parent/'cs2-game/game/csgo/bin/linuxsteamrt64/libclient.so';f=p.open('rb');e=ELFFile(f);m=mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ)
sha=hashlib.sha256(m).hexdigest();assert sha=='eba5345cb05eb4a72cc2942f6c25c89a44c0f9d8913b6de0af41c6e5e4bebcd1'
segments=[s for s in e.iter_segments()if s['p_type']=='PT_LOAD']
def read(a,n):
 assert 0<n<=8192
 s=next(s for s in segments if s['p_vaddr']<=a and a+n<=s['p_vaddr']+s['p_filesz']);o=s['p_offset']+a-s['p_vaddr'];return m[o:o+n]
F=lambda x:struct.unpack('<f',struct.pack('<f',x))[0]
pack=lambda v:struct.pack('<'+str(len(v))+'f',*v)
bits=lambda v:int.from_bytes(pack(v),'little')
u=Uc(UC_ARCH_X86,UC_MODE_64);u.mem_map(0,0x5000000);u.mem_map(0x6000000,0x40000)
for s in segments:u.mem_write(s['p_vaddr'],s.data())
state=0x6000000;player=0x6004000;weapon=0x6008000;vdata=0x600c000;ident=0x6010000;node=0x6011000;origin=0x6012000;angles=0x6012100;frame=0x6030000
putq=lambda a,v:u.mem_write(a,struct.pack('<Q',v))
puti=lambda a,v:u.mem_write(a,struct.pack('<I',v))
putq(player+0x10,ident);putq(player+0x4a0,node);putq(weapon,0x448eb68);putq(weapon+0x4f8,vdata)
# Named schema fields m_flMaxSpeed, m_bHasBurstMode and m_nZoomLevels.
u.mem_write(vdata+0x748,pack([215,215]));puti(vdata+0x7f4,0);u.mem_write(vdata+0x71d,b'\0')
clock={'now':0.,'dt':1/60};calls={};swayRate=[0.,0.,0.]
globals_=0x6020000;putq(0x467be58,globals_)
ranges=[(0x1fa68cb,0x1fa7954),(0xd8de20,0xd8de43),(0xdccde0,0xdcce26),(0x1467770,0x146777f),(0x146bf20,0x146bf49),(0x1467b30,0x1467b3c),(0x23b4580,0x23b4711)]
def scalar(reg):return struct.unpack('<f',u.reg_read(reg).to_bytes(16,'little')[:4])[0]
def ret():
 sp=u.reg_read(UC_X86_REG_RSP);dest=struct.unpack('<Q',u.mem_read(sp,8))[0];u.reg_write(UC_X86_REG_RSP,sp+8);u.reg_write(UC_X86_REG_RIP,dest)
def hook(_,a,n,ctx):
 if a==0x1fa710b:u.emu_stop();return
 if a==0x1a10ec0:
  u.reg_write(UC_X86_REG_XMM0,int.from_bytes(pack(swayRate[:2])+b'\0'*8,'little'));u.reg_write(UC_X86_REG_XMM1,bits([swayRate[2]]));ret();return
 if any(lo<=a<hi for lo,hi in ranges):return
 calls[hex(a)]=calls.get(hex(a),0)+1
 if a in [0x1389c10,0x1389be0]:u.reg_write(UC_X86_REG_XMM0,bits([clock['now' if a==0x1389c10 else 'dt']]));ret();return
 if a==0xc78e50:
  x=scalar(UC_X86_REG_XMM0);u.mem_write(u.reg_read(UC_X86_REG_RDI),pack([math.sin(x)]));u.mem_write(u.reg_read(UC_X86_REG_RSI),pack([math.cos(x)]));ret();return
 if a in [0xc7a6a0,0xc7b170,0xc793d0]:
  x=scalar(UC_X86_REG_XMM0);y=scalar(UC_X86_REG_XMM1)
  value=math.sin(x)if a==0xc7a6a0 else math.cos(x)if a==0xc7b170 else math.fmod(x,y)
  u.reg_write(UC_X86_REG_XMM0,bits([value]));ret();return
 raise RuntimeError(f'Unexpected execution: {a:x}')
u.hook_add(UC_HOOK_CODE,hook)
def step(dt,velocity,base,grounded,entity_yaw,now,entity_quaternion=None):
 clock.update(now=F(now),dt=F(dt));puti(player+0x564,1 if grounded else 0)
 u.mem_write(player+0x5a0,pack(velocity));a=math.radians(entity_yaw)/2;u.mem_write(node+0x20,pack(entity_quaternion or [0,0,math.sin(a),math.cos(a)]))
 u.mem_write(origin,pack([0,0,0]));u.mem_write(angles,pack(base))
 for r,v in [(UC_X86_REG_RBX,state),(UC_X86_REG_R14,player),(UC_X86_REG_R15,weapon),(UC_X86_REG_R12,angles),(UC_X86_REG_R13,origin),(UC_X86_REG_RBP,frame),(UC_X86_REG_RSP,frame-0x200)]:u.reg_write(r,v)
 u.emu_start(0x1fa68cb,0x1fa710b,count=2400);assert u.reg_read(UC_X86_REG_RIP)==0x1fa710b
 get=lambda a,n:list(struct.unpack('<'+str(n)+'f',u.mem_read(a,4*n)))
 return dict(origin=get(origin,3),angles=get(angles,3),cycle=get(state+0x12d4,1)[0],velocity=get(state+0x12d8,4),bob=get(state+0x12e8,3),animationBob=get(state+0x12f4,2),air=get(state+0x131c,1)[0])


def run(case,dt,frames,angles_at,velocity_at=lambda i:[0,0,0],grounded_at=lambda i:True,speed=215):
 u.mem_write(state+0x12d4,b'\0'*0x50);u.mem_write(vdata+0x748,pack([speed,speed]));puti(vdata+0x7f4,0);puti(weapon+0x2da8,0)
 samples=[];history=[]
 for i in range(frames):
  now=(i+1)*dt;base=angles_at(i)
  tick=int(now*64)
  while len(history)<=tick: history.append(base[:2])
  old=history[max(0,tick-4)]
  wrap=lambda d:d-round(d/360)*360
  newest=history[tick]
  rate=[F(wrap(F(newest[0]-old[0]))*16),F(wrap(F(newest[1]-old[1]))*16),0.]
  swayRate[:]=rate
  u.mem_write(globals_+0x30,pack([F(now)]))
  out=step(dt,velocity_at(i),base,grounded_at(i),base[1],now)
  get=lambda a,n:list(struct.unpack('<'+str(n)+'f',u.mem_read(a,4*n)))
  samples.append(dict(dt=dt,now=F(now),rate=rate,velocity=velocity_at(i),grounded=grounded_at(i),base=base,
   out=dict(origin=out['origin'],angles=out['angles'],sway=get(state+0x130c,3),swayTime=get(state+0x1318,1)[0],bob=out['bob'])))
 return dict(case=case,maxSpeed=speed,samples=samples)
if __name__ == '__main__':
 rows=[]
 rows.append(run('flickRight',1/60,60,lambda i:[0,-min(i,12)*7.5,0]))
 rows.append(run('steadyTurn144',1/144,150,lambda i:[-10,i*2.5,0]))
 rows.append(run('pitchSwing',1/60,90,lambda i:[30*math.sin(i/9),20,0]))
 rows.append(run('wrapYaw',1/60,60,lambda i:[0,170+i*4,0]))
 rows.append(run('turnWhileRunning',1/120,180,lambda i:[5,i*1.2,0],lambda i:[215*math.cos(math.radians(i*1.2)),215*math.sin(math.radians(i*1.2)),0]))
 rows.append(run('slowFrames',1/20,30,lambda i:[0,i*6,0]))
 report=dict(clientSha256=sha,build=2000930,source='tools/reaudit-viewmodel-sway-port.py executes libclient.so 0x1fa68cb..0x1fa710b (bob, then HUD look-sway smoothing and forward-difference origin) with a supplied history rate and global time',
  limits=['The 64 Hz angle-history writer is modelled (wrapped 4-tick difference x16, as recorded in passes 25-30), not executed.','Global time advances by dt per HUD update.','Host trig shims are float32-rounded Python math.'],rows=rows)
 out=ROOT.parent/'fidelity-room/docs/evidence/viewmodel-sway-native.json';out.write_text(json.dumps(report,separators=(',',':'))+'\n')
 print(dict(cases=len(rows),executions=sum(len(r['samples'])for r in rows),bytes=out.stat().st_size,calls=calls))
