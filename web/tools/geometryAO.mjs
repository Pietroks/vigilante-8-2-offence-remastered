// Offline, local ambient-occlusion bake into vertex colors. No per-frame work.
// Each movable wheel is baked independently, so a fixed fender shadow does not
// rotate with the tire. Transparent glazing and decals do not occlude surfaces.
export function bakeLocalAO(buckets, samples = 12, radius = 0.65) {
  const triangles = [];
  for (const bucket of buckets) {
    if (['glass', 'badge', 'lamp', 'amber', 'red'].includes(bucket.material)) continue;
    const p = bucket.position;
    for (let i = 0; i < p.length; i += 9) {
      const a=p.slice(i,i+3), b=p.slice(i+3,i+6), c=p.slice(i+6,i+9);
      const lo=a.map((v,k)=>Math.min(v,b[k],c[k])), hi=a.map((v,k)=>Math.max(v,b[k],c[k]));
      triangles.push({a,e1:b.map((v,k)=>v-a[k]),e2:c.map((v,k)=>v-a[k]),lo,hi,center:lo.map((v,k)=>(v+hi[k])/2)});
    }
  }
  function build(items) {
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const i of items) for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],triangles[i].lo[k]);hi[k]=Math.max(hi[k],triangles[i].hi[k]);}
    const node={lo,hi};
    if(items.length<=12){node.items=items;return node;}
    const size=hi.map((v,k)=>v-lo[k]),axis=size.indexOf(Math.max(...size));
    items.sort((a,b)=>triangles[a].center[axis]-triangles[b].center[axis]);
    const middle=items.length>>1;node.left=build(items.slice(0,middle));node.right=build(items.slice(middle));return node;
  }
  const tree=build(triangles.map((_,i)=>i));
  function bounds(node,o,d,limit) {
    let near=0,far=limit;
    for(let k=0;k<3;k++) {
      if(Math.abs(d[k])<1e-9){if(o[k]<node.lo[k]||o[k]>node.hi[k])return false;continue;}
      let a=(node.lo[k]-o[k])/d[k],b=(node.hi[k]-o[k])/d[k];if(a>b)[a,b]=[b,a];
      near=Math.max(near,a);far=Math.min(far,b);if(near>far)return false;
    }
    return true;
  }
  function triangleHit(t,o,d) {
    const [x,y,z]=d,[a,b,c]=t.e2;
    const px=y*c-z*b,py=z*a-x*c,pz=x*b-y*a;
    const determinant=t.e1[0]*px+t.e1[1]*py+t.e1[2]*pz;
    if(Math.abs(determinant)<1e-9)return Infinity;
    const inv=1/determinant,tx=o[0]-t.a[0],ty=o[1]-t.a[1],tz=o[2]-t.a[2];
    const u=(tx*px+ty*py+tz*pz)*inv;if(u<0||u>1)return Infinity;
    const qx=ty*t.e1[2]-tz*t.e1[1],qy=tz*t.e1[0]-tx*t.e1[2],qz=tx*t.e1[1]-ty*t.e1[0];
    const v=(x*qx+y*qy+z*qz)*inv;if(v<0||u+v>1)return Infinity;
    const distance=(a*qx+b*qy+c*qz)*inv;return distance>0.006?distance:Infinity;
  }
  function trace(o,d) {
    let nearest=radius;const stack=[tree];
    while(stack.length){const node=stack.pop();if(!bounds(node,o,d,nearest))continue;
      if(node.items){for(const i of node.items)nearest=Math.min(nearest,triangleHit(triangles[i],o,d));}
      else{stack.push(node.left,node.right);}
    }
    return nearest;
  }
  const cache=new Map();
  for(const bucket of buckets) {
    const colors=[];
    for(let i=0;i<bucket.position.length;i+=3) {
      if(['glass','badge','lamp','amber','red'].includes(bucket.material)){colors.push(1,1,1);continue;}
      const p=bucket.position.slice(i,i+3),n=bucket.normal.slice(i,i+3);
      const key=[...p,...n].map(v=>Math.round(v*10000)).join(',');let factor=cache.get(key);
      if(factor===undefined) {
        const reference=Math.abs(n[1])<.9?[0,1,0]:[1,0,0];
        let tangent=[n[1]*reference[2]-n[2]*reference[1],n[2]*reference[0]-n[0]*reference[2],n[0]*reference[1]-n[1]*reference[0]];
        const length=Math.hypot(...tangent)||1;tangent=tangent.map(v=>v/length);
        const bitangent=[n[1]*tangent[2]-n[2]*tangent[1],n[2]*tangent[0]-n[0]*tangent[2],n[0]*tangent[1]-n[1]*tangent[0]];
        const origin=p.map((v,k)=>v+n[k]*.015);let occlusion=0;
        for(let ray=0;ray<samples;ray++) {
          const azimuth=ray*2.399963229728653,z=Math.sqrt((ray+.5)/samples),r=Math.sqrt(1-z*z);
          const direction=n.map((v,k)=>v*z+tangent[k]*Math.cos(azimuth)*r+bitangent[k]*Math.sin(azimuth)*r);
          occlusion+=1-trace(origin,direction)/radius;
        }
        factor=1-.46*occlusion/samples;cache.set(key,factor);
      }
      colors.push(factor,factor,factor);
    }
    bucket.color=colors;
  }
}
