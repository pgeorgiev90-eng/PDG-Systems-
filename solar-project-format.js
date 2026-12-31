(function(root){
 'use strict';
 const finite=Number.isFinite;
 // Metre-space geometry, using the editor's exact north/east rotation convention.
 const R=6371008.8, rad=Math.PI/180, EPS=1e-5;
 const cross=(a,b)=>a[0]*b[1]-a[1]*b[0], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
 const length=a=>Math.hypot(...a);
 function on(a,b,p){
  const v=sub(b,a), w=sub(p,a);
  return Math.abs(cross(v,w))<=EPS*length(v) && w[0]*v[0]+w[1]*v[1]>=-EPS*length(v) &&
   sub(p,b)[0]*v[0]+sub(p,b)[1]*v[1]<=EPS*length(v);
 }
 function intersects(a,b,c,d){
  if(on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return true;
  const ab=sub(b,a),cd=sub(d,c);
  return cross(ab,sub(c,a))*cross(ab,sub(d,a))<0 && cross(cd,sub(a,c))*cross(cd,sub(b,c))<0;
 }
 function roofGeometry(path){
  const [lat,lng]=path[0], cos=Math.cos(lat*rad);
  if(cos<1e-8)return null;
  const xy=([a,b])=>[(b-lng)*rad*R*cos,(a-lat)*rad*R];
  const poly=path.map(xy), n=poly.length;
  // Accept a single explicit closing vertex as well as an open ring.
  if(n>3&&length(sub(poly[0],poly[n-1]))<=EPS)poly.pop();
  if(poly.length<3)return null;
  let twice=0;
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length],c=poly[(i+2)%poly.length];
   if(length(sub(b,a))<=EPS)return null;
   // Adjacent edges may be collinear but must not reverse and overlap.
   if(on(a,b,c)||on(b,c,a))return null;
   twice+=cross(a,b);
   for(let j=i+2;j<poly.length;j++){
    if(i===0&&j===poly.length-1)continue;
    if(intersects(a,b,poly[j],poly[(j+1)%poly.length]))return null;
   }
  }
  if(Math.abs(twice)<=2*EPS*EPS)return null;
  return {poly,xy};
 }
 function inside(p,poly){
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
   const a=poly[i],b=poly[j];
   if(on(a,b,p))return true;
   if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
 }
 function edgeInside(a,b,poly){
  // Partition at all boundary intersections, including vertices and collinear edges.
  const v=sub(b,a), vv=v[0]*v[0]+v[1]*v[1], cuts=[0,1];
  if(vv<=EPS*EPS)return false;
  for(let i=0;i<poly.length;i++){
   const c=poly[i],d=poly[(i+1)%poly.length], w=sub(d,c), q=sub(c,a), det=cross(v,w);
   if(Math.abs(det)>1e-12){
    const t=cross(q,w)/det,u=cross(q,v)/det;
    if(t>0&&t<1&&u>=-1e-10&&u<=1+1e-10)cuts.push(t);
   }else for(const p of [c,d])if(on(a,b,p)){const delta=sub(p,a),t=(delta[0]*v[0]+delta[1]*v[1])/vv;if(t>0&&t<1)cuts.push(t);}
  }
  cuts.sort((x,y)=>x-y);
  return cuts.slice(1).every((t,i)=>{const mid=(t+cuts[i])/2;return inside([a[0]+mid*v[0],a[1]+mid*v[1]],poly);});
 }
 function fits(panel,geometry){
  const cos=Math.cos(panel.lat*rad),a=panel.rotation*rad;
  if(cos<1e-8)return false;
  const corners=[[-panel.h/2,-panel.w/2],[-panel.h/2,panel.w/2],[panel.h/2,panel.w/2],[panel.h/2,-panel.w/2]].map(([n,e])=>{
   const nn=n*Math.cos(a)-e*Math.sin(a),ee=n*Math.sin(a)+e*Math.cos(a);
   return geometry.xy([panel.lat+nn/R/rad,panel.lng+ee/(R*cos)/rad]);
  });
  return corners.every(p=>p.every(finite)&&inside(p,geometry.poly)) &&
   corners.every((p,i)=>edgeInside(p,corners[(i+1)%4],geometry.poly));
 }
 // The editor may mutate a path or a vertex array in place. Compare numeric
 // coordinates, not reference identity; cache only derived immutable geometry.
 const coordinate=x=>Array.isArray(x)&&x.length===2&&finite(x[0])&&finite(x[1])&&Math.abs(x[0])<=90&&Math.abs(x[1])<=180;
 const validPanel=x=>x&&finite(x.lat)&&finite(x.lng)&&Math.abs(x.lat)<=90&&Math.abs(x.lng)<=180&&finite(x.w)&&x.w>0&&finite(x.h)&&x.h>0&&finite(x.power)&&x.power>0&&finite(x.rotation);
 const roofCache=new WeakMap();
 function geometryFor(path){
  if(!Array.isArray(path)||path.length<3||path.length>200||!path.every(coordinate))return null;
  const cached=roofCache.get(path);
  if(cached&&cached.snapshot.length===path.length&&path.every((p,i)=>p[0]===cached.snapshot[i][0]&&p[1]===cached.snapshot[i][1]))return cached.geometry;
  const geometry=roofGeometry(path);
  roofCache.set(path,{snapshot:path.map(p=>p.slice()),geometry});
  return geometry;
 }
 function validRoofPath(path){return !!geometryFor(path);}
 function panelFitsRoof(panel,path){
  if(!validPanel(panel))return false;
  const geometry=geometryFor(path);
  return !!geometry&&fits(panel,geometry);
 }
 function validProject(data){
  if(!data||data.version!==1||!Array.isArray(data.planes)||data.planes.length>100)return false;
  let total=0;
  return data.planes.every(p=>{
   if(!p||!Array.isArray(p.path)||p.path.length<3||p.path.length>200||!p.path.every(coordinate)||!finite(p.azimuth)||p.azimuth<0||p.azimuth>=360||!finite(p.tilt)||p.tilt<0||p.tilt>80)return false;
   const geometry=geometryFor(p.path);if(!geometry)return false;
   if(p.roofPlane!=null){const r=p.roofPlane;if(!r||!coordinate(r.origin)||![r.east,r.north,r.offset].every(finite))return false;}
   if(p.moduleTilt!=null&&(!finite(p.moduleTilt)||p.moduleTilt<0||p.moduleTilt>80))return false;
   if(p.manualArea!=null&&(!finite(p.manualArea)||p.manualArea<=0))return false;
   if(!Array.isArray(p.panels)||p.panels.length>1500)return false;
   total+=p.panels.length;if(total>20000)return false;
   return p.panels.every(x=>validPanel(x)&&fits(x,geometry));
  });
 }
 const api={validProject,validRoofPath,panelFitsRoof};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.PDGSolarProjectFormat=api;
})(typeof window==='object'?window:globalThis);

