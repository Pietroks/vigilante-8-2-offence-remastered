// Authored replacement geometry. +Z forward, +X left, meters, ground at Y=0.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { bakeLocalAO } from './geometryAO.mjs';

const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = process.argv[3];
const hot = input.variant === 'upgraded';
const rearExtension = input.rearExtension || 0;
const rearTail = rearExtension > 0 ? 0.2 : 0;
const rearAxles = [...new Set(input.wheels.filter(w => !w.name.startsWith('wheel_f')).map(w => w.position[2]))];
const groups = new Map();
let current = 'chassis';
const positions = new Map([['chassis', [0, 0, 0]]]);
const materialNames = ['gold', 'brown', 'ivory', 'steel', 'chrome', 'rubber', 'glass', 'black', 'amber', 'red', 'lamp', 'badge', 'interior'];

function add(geometry, material, at = [0, 0, 0], rotation = [0, 0, 0]) {
  const transform = new THREE.Matrix4().compose(new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1));
  geometry.applyMatrix4(transform);
  if (geometry.index) { const old = geometry; geometry = geometry.toNonIndexed(); old.dispose(); }
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
  for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(key)) geometry.deleteAttribute(key);
  const key = `${current}:${material}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(geometry);
}
function box(material, size, at, radius = 0, rotation = [0, 0, 0]) {
  const rounded = radius >= 0.035 && Math.min(...size) >= 0.10;
  add(rounded ? new RoundedBoxGeometry(...size, 2, Math.min(radius, ...size.map(n => n * 0.48))) : new THREE.BoxGeometry(...size), material, at, rotation);
}
function cylinder(material, r, length, at, axis = 'y', segments = 24, rTop = r) {
  add(new THREE.CylinderGeometry(rTop, r, length, segments), material, at,
    axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]);
}
function tube(material, points, radius, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  add(new THREE.TubeGeometry(curve, Math.max(6, points.length * 3), radius, radial, false), material);
}
function quad(material, a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals(); add(g, material);
}
function bolt(at, axis = 'x', radius = 0.026) { cylinder('chrome', radius, 0.026, at, axis, 6); }

// Swept hood with rounded shoulders and a subtly crowned top, instead of a cube.
function hood() {
  const rings = 16, sections = 20, vertices = [], uv = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, z = 1.03 + t * 2.86;
    const width = 1.29 - 0.12 * t, top = 2.70 - 0.40 * t;
    for (let j = 0; j <= sections; j++) {
      const angle = Math.PI * j / sections;
      vertices.push(Math.cos(angle) * width, top - 0.42 + Math.sin(angle) * 0.42, z);
      uv.push(j / sections * 1.8, t * 2);
    }
  }
  const indices = [];
  for (let i = 0; i < rings; i++) for (let j = 0; j < sections; j++) {
    const a = i * (sections + 1) + j, b = a + sections + 1;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();add(g,'gold');
  box('gold', [2.36, 1.05, 2.72], [0, 1.90, 2.43], 0.11);
  box('brown', [2.40, 0.28, 2.69], [0, 1.60, 2.43], 0.06);
  for (const s of [-1, 1]) {
    tube('chrome', [[s*1.25,2.32,1.13],[s*1.23,2.2,2.4],[s*1.15,1.99,3.85]],0.017);
    box('black',[.035,.39,.64],[s*1.198,2.11,1.55],.025);
    for(let k=0;k<5;k++)box('chrome',[.046,.023,.53],[s*1.223,1.97+k*.065,1.55]);
    for(const z of [1.16,3.65]) {
      box('black',[.035,.19,.065],[s*1.22,1.81,z],.01);
      bolt([s*1.245,1.85,z]);
    }
  }
}
// A real sheet fender arch with inner/outer radius and rolled lips.
function fender(cx, cz, side, radius = 0.84, width = 0.73, material = 'gold') {
  const n=26, g=new THREE.BufferGeometry(), p=[], u=[], normals=[];
  for(let i=0;i<n;i++) {
    const a=Math.PI*0.04+i/n*Math.PI*.92,b=Math.PI*.04+(i+1)/n*Math.PI*.92;
    const point=(angle,x,r)=>[cx+x,0.65+Math.sin(angle)*r,cz+Math.cos(angle)*r];
    const x0=-width/2,x1=width/2,outer=radius+.07;
    const faces=[
      [point(a,x0,outer),point(b,x0,outer),point(b,x1,outer),point(a,x1,outer)],
      [point(a,side*width/2,radius),point(b,side*width/2,radius),point(b,side*width/2,outer),point(a,side*width/2,outer)]
    ];
    for(let face=0;face<faces.length;face++) {
      const q=faces[face];
      if(face===0 || side<0) q.reverse();
      for(const index of [0,1,2,0,2,3]) {
        const point=q[index];p.push(...point);
        normals.push(...(face===0?[0,(point[1]-.65)/outer,(point[2]-cz)/outer]:[side,0,0]));
      }
      u.push(0,0,1,0,1,1,0,0,1,1,0,1);
    }
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));add(g,material);
  const lip=[];for(let i=0;i<=18;i++){const a=.04*Math.PI+i/18*.92*Math.PI;lip.push([cx+side*(width/2+.012),.65+Math.sin(a)*radius,cz+Math.cos(a)*radius]);}tube('chrome',lip,.018,6);
}

// Ladder frame, cross members, suspension, differentials and fifth wheel.
for(const s of [-1,1]) box('black',[.19,.31,7.6+rearExtension+rearTail],[s*.83,.91,-.05-(rearExtension+rearTail)/2],.035);
for(const z of [-3.5-rearExtension-rearTail,-2.5-rearExtension,-1.35-rearExtension,0,1.15,2.7]) box('steel',[1.75,.13,.18],[0,.95,z],.02);
for(const z of [...rearAxles,input.wheels.find(w=>w.name.startsWith('wheel_fl')).position[2]]) {
  cylinder('steel',.105,3.15,[0,.62,z],'x',16);cylinder('black',.27,.5,[0,.62,z],'x',20);
  for(const s of [-1,1]) {
    for(let k=0;k<3;k++) box('black',[.16,.04,1.08-k*.12],[s*.78,.52+k*.045,z],.012);
    cylinder('chrome',.045,.6,[s*1.02,.88,z],'y',10);
  }
}
box('steel',[2.13,.10,2.2+rearExtension+rearTail],[0,1.19,-2.55-(rearExtension+rearTail)/2],.06);
cylinder('black',.73,.12,[0,1.30,-2.5-rearExtension],'y',36);
box('black',[.17,.15,.95],[0,1.36,-2.95-rearExtension],.03);
hood();

// Front cab, door openings and inclined split windshield. The openings are
// actual holes, with a restrained low-cost interior behind transparent glass.
box('gold',[2.87,.97,1.94],[0,2.29,.15],.15);
box('brown',[2.89,.31,1.94],[0,1.98,.15],.07);
box('gold',[2.96,.25,2.04],[0,3.79,.05],.12);
box('ivory',[2.91,.085,2.00],[0,3.93,.04],.04);
for(const s of [-1,1]) {
  const x=s*1.44;
  tube('gold',[[x,2.72,1.15],[x,3.55,.94],[x,3.68,.80]],.075,10);
  tube('gold',[[x,2.70,-.72],[x,3.65,-.72]],.08,10);
  tube('black',[[s*1.452,2.82,1.10],[s*1.452,3.57,.91],[s*1.452,3.64,-.63],[s*1.452,2.82,-.63],[s*1.452,2.82,1.10]],.024,8);
  quad('glass',[x,2.83,-.62],[x,2.83,1.085],[x,3.57,.89],[x,3.62,-.62]);
  box('gold',[.11,.79,1.66],[s*1.462,2.37,.24],.045);
  box('brown',[.014,.26,1.62],[s*1.522,2.05,.24],.01);
  box('ivory',[.018,.055,1.63],[s*1.533,2.22,.24],.01);
  box('black',[.028,.095,.29],[s*1.53,2.69,-.37],.03);
  box('chrome',[.06,.046,.21],[s*1.56,2.705,-.36],.018);
  // Curved, braced mirror arms and separate mirror housings.
  tube('chrome',[[x,3.37,1.01],[s*1.88,3.35,1.12],[s*2.04,3.12,1.14]],.028,8);
  tube('chrome',[[x,2.87,1.15],[s*1.90,2.87,1.24],[s*2.04,3.03,1.14]],.023,8);
  box('black',[.17,.48,.29],[s*2.04,3.17,1.15],.07);
  box('chrome',[.025,.38,.21],[s*2.135,3.17,1.15],.055);
  box('badge',[.012,.46,.47],[s*1.536,2.42,.40]);
}
quad('glass',[-1.35,2.83,1.135],[-.025,2.83,1.135],[-.025,3.62,.91],[-1.35,3.62,.91]);
quad('glass',[.025,2.83,1.135],[1.35,2.83,1.135],[1.35,3.62,.91],[.025,3.62,.91]);
for(const x of [-1.39,0,1.39]) tube('black',[[x,2.78,1.15],[x,3.65,.9]],.028,8);
for(const y of [2.79,3.66]) {const z=y<3?1.15:.9;tube('chrome',[[-1.39,y,z],[0,y,z],[1.39,y,z]],.018,8);}
for(const s of [-1,1]) {
  tube('black',[[s*.22,2.84,1.16],[s*.52,3.08,1.09],[s*1.04,3.12,1.075]],.016,6);
  box('interior',[.65,.17,.65],[s*.72,2.16,-.1],.06);
  box('interior',[.65,.78,.17],[s*.72,2.65,-.42],.07);
}
box('interior',[2.5,.27,.48],[0,2.72,.85],.07);
add(new THREE.TorusGeometry(.24,.021,6,20),'black',[-.75,2.91,.53],[.4,0,0]);

// Sleeper: bevelled shoulders, rounded raised roof and side vents.
const sleeperTop=hot?4.20:4.02;
box('gold',[2.89,2.45,1.24],[0,2.51,-1.30],.22);
box('gold',[2.87,.45,1.26],[0,sleeperTop-.22,-1.3],.21);
box('brown',[2.90,.38,1.25],[0,1.67,-1.3],.07);
for(const s of [-1,1]) {
  box('black',[.026,.52,.53],[s*1.455,3.07,-1.30],.035);
  for(let i=0;i<6;i++)box('steel',[.035,.025,.43],[s*1.478,2.88+i*.065,-1.3],.009);
  for(let i=0;i<5;i++)bolt([s*1.46,1.72+i*.42,-1.86]);
}
// Tanks, treaded steps and air-cleaner canisters.
for(const s of [-1,1]) {
  cylinder('chrome',.39,1.34,[s*1.49,1.0,-.32],'z',32);
  for(const z of [-.82,.18]) add(new THREE.TorusGeometry(.399,.025,5,28),'black',[s*1.49,1,z]);
  cylinder('steel',.11,.09,[s*1.49,1.43,-.28],'y',14);
  for(const [y,z] of [[1.20,.43],[.87,.73]]) {
    box('steel',[.76,.07,.48],[s*1.63,y,z],.025);
    for(let k=0;k<7;k++)box('black',[.055,.012,.36],[s*1.63+(k-3)*.085,y+.041,z]);
  }
  cylinder('chrome',.19,.86,[s*1.48,2.43,1.04],'y',24);
  for(const y of [2.02,2.78])cylinder('black',.205,.055,[s*1.48,y,1.04],'y',20);
  // Exhaust with an elbow and perforated heat shield made from separated ribs.
  tube('chrome',[[s*1.05,1.05,-1.2],[s*1.58,1.42,-1.0],[s*1.66,3.85,-.94],[s*1.69,4.42,-1.08]],.105,12);
  for(let k=0;k<10;k++)add(new THREE.TorusGeometry(.155,.022,4,14),'steel',[s*1.66,2.1+k*.14,-.94],[Math.PI/2,0,0]);
  cylinder('black',.078,.08,[s*1.69,4.43,-1.08],'y',14);
}

// Real front grille slats, recessed headlights and a radiused bumper.
box('black',[1.89,1.11,.10],[0,1.89,3.86],.11);
for(const s of [-1,1]) box('chrome',[.065,1.15,.13],[s*.96,1.9,3.9],.025);
for(const y of [1.34,2.46])box('chrome',[1.95,.066,.14],[0,y,3.9],.025);
for(let i=0;i<17;i++)box(hot?'steel':'chrome',[.035,.98,.07],[(i-8)*.105,1.9,3.94],.009);
box('chrome',[3.68,.34,.35],[0,1.03,4.01],.13);
box('black',[2.1,.055,.08],[0,1.0,4.2],.015);
for(const s of [-1,1]) {
  box('gold',[.67,.52,.46],[s*1.43,1.85,3.73],.12);
  for(const dx of [-.155,.155]) {
    cylinder('chrome',.137,.09,[s*1.43+dx,1.90,4.0],'z',24);
    cylinder('lamp',.113,.016,[s*1.43+dx,1.90,4.055],'z',24);
    for(let k=-2;k<=2;k++)box('ivory',[.012,.15,.005],[s*1.43+dx+k*.031,1.9,4.068]);
  }
  box('amber',[.42,.075,.025],[s*1.43,1.63,4.01],.027);
  for(const z of rearAxles) fender(s*1.72,z,s,.83,.92,hot?'brown':'gold');
}
for(const w of input.wheels.filter(w=>w.name.startsWith('wheel_f'))) fender(w.position[0],w.position[2],Math.sign(w.position[0]),.83,.80);
for(let i=0;i<5;i++) {
  const x=(i-2)*.49;box('black',[.22,.09,.19],[x,3.98,.70],.035);
  box('amber',[.17,.065,.13],[x,4.04,.70],.03);
}
box('steel',[3.38,.15,.21],[0,.98,-3.91-rearExtension-rearTail],.04);
for(const s of [-1,1]) {
  box('black',[.91,.73,.065],[s*1.68,.44,-3.91-rearExtension-rearTail],.025);
  for(const x of [s*1.48,s*1.78])cylinder('red',.09,.04,[x,1.04,-4.04-rearExtension-rearTail],'z',18);
}
// Distinct Hotrod package: braced bumper, roof intake and two auxiliary lamps.
if(hot) {
  tube('steel',[[-1.82,1.27,4.03],[-1.75,1.60,4.08],[0,1.63,4.08],[1.75,1.60,4.08],[1.82,1.27,4.03]],.062,10);
  box('brown',[1.75,.25,.72],[0,4.00,.02],.11);
  box('black',[1.45,.12,.035],[0,4.02,.41],.04);
  for(const s of [-1,1]){cylinder('steel',.18,.14,[s*.76,4.20,.43],'z',20);cylinder('lamp',.145,.025,[s*.76,4.20,.52],'z',20);}
}

// Six animated wheel roots, at the native axle centers. Rear roots carry dual
// tires but remain one suspension/rotation unit for each original contact.
function wheelFace(offset, outerSign, rear) {
  const r=.65;
  const profile=[[-.25,.49],[-.28,.55],[-.25,.61],[-.19,.65],[.19,.65],[.25,.61],[.28,.55],[.25,.49]];
  const points=profile.map(([x,y])=>new THREE.Vector2(y,x));
  add(new THREE.LatheGeometry(points,48),'rubber',[offset,0,0],[0,0,Math.PI/2]);
  cylinder('black',.49,.44,[offset,0,0],'x',28);
  for(const face of [-1,1]) {
    cylinder('chrome',.445,.027,[offset+face*.235,0,0],'x',32);
    cylinder('black',.353,.032,[offset+face*.253,0,0],'x',28);
    cylinder('steel',.286,.037,[offset+face*.272,0,0],'x',24);
    cylinder('chrome',rear?.165:.135,.09,[offset+face*.315,0,0],'x',24);
    for(let i=0;i<10;i++) {
      const a=i/10*Math.PI*2;
      cylinder('chrome',.023,.04,[offset+face*.306,Math.sin(a)*.225,Math.cos(a)*.225],'x',6);
      cylinder('black',.038,.015,[offset+face*.289,Math.sin(a)*.32,Math.cos(a)*.32],'x',10);
    }
  }
  for(let i=0;i<28;i++) {
    const a=i/28*Math.PI*2;
    box('rubber',[.32,.025,.075],[offset,Math.cos(a)*.653,Math.sin(a)*.653],0,[a,0,0]);
  }
}
for(const w of input.wheels) {
  current=w.name;positions.set(current,w.position);
  const rear=!w.name.startsWith('wheel_f');
  if(rear) {wheelFace(-.20,Math.sign(w.position[0]),true);wheelFace(.20,Math.sign(w.position[0]),true);}
  else wheelFace(0,Math.sign(w.position[0]),false);
}

const nodes=[];
for(const [name,translation] of positions) {
  const buckets=[];
  for(const material of materialNames) {
    const parts=groups.get(`${name}:${material}`);if(!parts)continue;
    const geometry=mergeGeometries(parts,false);
    const rounded=array=>Array.from(array,x=>Math.round(x*100000)/100000);
    buckets.push({material,position:rounded(geometry.attributes.position.array),normal:rounded(geometry.attributes.normal.array),uv:rounded(geometry.attributes.uv.array)});
  }
  bakeLocalAO(buckets);
  nodes.push({name,translation,buckets});
}
writeFileSync(output,JSON.stringify({variant:input.variant,nodes}));
console.log(JSON.stringify({variant:input.variant,triangles:nodes.reduce((n,g)=>n+g.buckets.reduce((a,b)=>a+b.position.length/9,0),0),primitives:nodes.reduce((n,g)=>n+g.buckets.length,0)}));
