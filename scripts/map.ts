import { writeFileSync, mkdirSync } from 'node:fs';
import { laneX } from '../src/sim/city.ts'; import { layoutOf } from '../src/sim/places/index.ts';
import { CITY } from '../src/config.ts';
import { VEHICLES } from '../src/sim/catalog.ts';
const c = layoutOf(1); const col: Record<string,string> = { glass:'#4aa3ff', concrete:'#bbb', brick:'#b5543a', deco:'#e0b060', brutalist:'#777', retail:'#5fc08a', warehouse:'#7f8fa0', parking:'#999', stadium:'#fff', deck:'#666', tank:'#f44', container:'#c70', billboard:'#fff', canopy:'#f80', house:'#cda', crane:'#f60', ship:'#358', greenhouse:'#7f9' };
let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-620 -500 1240 1040" width="1240" height="1040" style="background:#1a1f26"><rect x="-620" y="${CITY.SHORE_Z}" width="1240" height="100" fill="#0a2a44"/>`;
for (let i=0;i<=10;i++) s+=`<rect x="${-490+i*96}" y="-480" width="20" height="900" fill="#333"/>`; for (let j=0;j<=8;j++) s+=`<rect x="-576" y="${-394+j*96}" width="1152" height="20" fill="#333"/>`;
for (const b of c.structures) { const w=b.nx*b.sx,d=b.nz*b.sz; s+=`<g transform="translate(${b.x},${b.z}) rotate(${-b.yaw*180/Math.PI})"><rect x="${-w/2}" y="${-d/2}" width="${w}" height="${d}" fill="${col[b.style]}" fill-opacity="${0.35+Math.min(.65,b.ny/24)}" stroke="#000" stroke-width=".6"/></g>`; }
for (const v of c.vehicles) { const L=VEHICLES[v.type].l,W=VEHICLES[v.type].w; const x=v.axis===0&&v.mode?laneX(v,0):v.x, z=v.axis===2&&v.mode?laneX(v,0):v.z; s+=`<rect x="${-W/2}" y="${-L/2}" width="${W}" height="${L}" fill="#ff0" transform="translate(${x},${z}) rotate(${-v.yaw*180/Math.PI})"/>`; }
for (const p of c.props) s+=`<circle cx="${p.x}" cy="${p.z}" r="1.2" fill="${p.type==='tree'||p.type==='palm'?'#2c4':'#f6f'}"/>`;
for (const z of c.zones) s+=`<circle cx="${z.x}" cy="${z.z}" r="${z.r}" fill="none" stroke="#fff" stroke-dasharray="4"/><text x="${z.x}" y="${z.z}" fill="#fff" font-size="12" text-anchor="middle">${z.name}</text>`;
s+=`<circle cx="${c.donut.x}" cy="${c.donut.z}" r="8" fill="#f8c"/></svg>`; mkdirSync('shots',{recursive:true}); writeFileSync('shots/map.svg', s);
// overlap test (axis-aligned only)
let bad=0; const S=c.structures.filter(b=>b.yaw===0&&b.style!=='deck'); for(let i=0;i<S.length;i++)for(let j=i+1;j<S.length;j++){const a=S[i],b=S[j]; if(Math.abs(a.x-b.x)<(a.nx*a.sx+b.nx*b.sx)/2-.3&&Math.abs(a.z-b.z)<(a.nz*a.sz+b.nz*b.sz)/2-.3){bad++;console.log('overlap',a.name,a.x|0,a.z|0,'/',b.name,b.x|0,b.z|0)}} console.log('structure overlaps',bad);
let inb=0; for(const v of c.vehicles.filter(v=>v.mode===0&&v.y<5)) for(const b of S) if(b.y<3&&b.style!=='canopy'&&Math.abs(v.x-b.x)<b.nx*b.sx/2+.8&&Math.abs(v.z-b.z)<b.nz*b.sz/2+2){inb++;console.log('car in',b.name,v.type,v.x|0,v.z|0);break} console.log('parked cars inside buildings',inb);
