import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRButton} from 'three/addons/webxr/VRButton.js';
import * as SU from 'three/addons/utils/SkeletonUtils.js';

const CFG={breakDist:1.5,breakTime:.12,spring:220,damping:12,maxApes:5,handR:.07,jump:1.1,maxSpeed:6.5};
const V=(x,y,z)=>new THREE.Vector3(x,y,z), Q=()=>new THREE.Quaternion(), $=id=>document.getElementById(id);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setSize(innerWidth,innerHeight); renderer.xr.enabled=true; renderer.xr.setFoveation(1);
document.body.append(renderer.domElement,VRButton.createButton(renderer));
const scene=new THREE.Scene(); scene.background=new THREE.Color(0x8fc3e8);
scene.add(new THREE.HemisphereLight(0xffffff,0x556644,1.8));
const sun=new THREE.DirectionalLight(0xffffff,1.6); sun.position.set(3,8,5); scene.add(sun);
const camera=new THREE.PerspectiveCamera(70,innerWidth/innerHeight,.05,200), rig=new THREE.Group(); rig.add(camera); scene.add(rig);
addEventListener('resize',()=>{if(renderer.xr.isPresenting)return;camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});

const loader=new GLTFLoader();
const [mapG,apeG]=await Promise.all(['MapTest.glb','gorilla_rigged.glb'].map(u=>loader.loadAsync(u))).catch(e=>{$('msg').textContent='Could not load models: '+e.message;throw e});
scene.add(mapG.scene); scene.updateMatrixWorld(true);

// ---- collision: sphere against every map triangle (small map) ----
const tris=[], colors=[0x8a5a32,0x4f8f3a,0x777f8c]; let ci=0, GROUND=0;
mapG.scene.traverse(o=>{if(!o.isMesh)return;
  o.material=new THREE.MeshLambertMaterial({color:colors[ci++%3],side:THREE.DoubleSide});
  const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry, p=g.attributes.position;
  for(let i=0;i<p.count;i+=3){const t=new THREE.Triangle(...[0,1,2].map(k=>V().fromBufferAttribute(p,i+k).applyMatrix4(o.matrixWorld)));
    t.box=new THREE.Box3().setFromPoints([t.a,t.b,t.c]); tris.push(t)}
  if(o.name==='Plane')GROUND=new THREE.Box3().setFromObject(o).max.y});
const cp=V(), nv=V();
function pushOut(p,r){let n=null;
  for(const t of tris){if(t.box.distanceToPoint(p)>=r)continue;
    t.closestPointToPoint(p,cp); nv.subVectors(p,cp); const d=nv.length();
    if(d<r-1e-5&&d>1e-6){nv.divideScalar(d); p.addScaledVector(nv,r-d); n=nv.clone()}}
  return n}
function sweep(from,to,r){const p=from.clone(), step=to.clone().sub(from), k=Math.min(60,Math.max(1,Math.ceil(step.length()/(r*.6))));
  step.divideScalar(k); let n=null; for(let i=0;i<k;i++){p.add(step); const h=pushOut(p,r); if(h){n=h;break}} return{p,n}}

// ---- sound and particles ----
let ac, gore=true;
function beep(freq,dur,type='sawtooth',vol=.15){if(!ac)return;const o=ac.createOscillator(),g=ac.createGain();o.type=type;o.frequency.value=freq;
  g.gain.setValueAtTime(vol,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+dur);o.connect(g).connect(ac.destination);o.start();o.stop(ac.currentTime+dur)}
addEventListener('pointerdown',()=>{ac??=new AudioContext();ac.resume()});
const bits=Array.from({length:60},()=>{const m=new THREE.Mesh(new THREE.TetrahedronGeometry(.025),new THREE.MeshBasicMaterial({color:0xb00012}));m.visible=false;m.v=V();m.life=0;scene.add(m);return m});
function splat(p){beep(70,.35,'square',.3); if(!gore)return; for(const b of bits){b.position.copy(p);b.v.set(Math.random()-.5,Math.random(),Math.random()-.5).multiplyScalar(3);b.life=.9;b.visible=true}}

// ---- inner skeleton, floor splats ----
const boneMat=new THREE.MeshLambertMaterial({color:0xe8dfc4});
function stick(parent,len,r,y=0){const g=new THREE.Group();
  const add=(geo,py)=>{const m=new THREE.Mesh(geo,boneMat);m.position.y=py;g.add(m);return m};
  add(new THREE.CylinderGeometry(r,r,len,8),len/2);add(new THREE.SphereGeometry(r*1.7,8,6),0);add(new THREE.SphereGeometry(r*1.7,8,6),len);
  g.position.y=y;parent.add(g);return g}
function skeleton(root){const b=n=>root.getObjectByName(n);
  for(const s of['L','R']){stick(b('UpperArm'+s),.27,.018);stick(b('Forearm'+s),.26,.016);stick(b('Hand'+s),.08,.012)}
  stick(b('Spine'),.27,.025);
  for(let i=0;i<4;i++){const rib=new THREE.Mesh(new THREE.TorusGeometry(.11-i*.008,.009,6,20),boneMat);rib.rotation.x=Math.PI/2;rib.position.y=.24-i*.055;b('Spine').add(rib)}
  const skull=new THREE.Mesh(new THREE.SphereGeometry(.09,14,10),boneMat);skull.position.y=.1;b('Head').add(skull)}
const decals=Array.from({length:50},()=>{const m=new THREE.Mesh(new THREE.CircleGeometry(.08,10),new THREE.MeshBasicMaterial({color:0x5a0008,polygonOffset:true,polygonOffsetFactor:-2}));m.rotation.x=-Math.PI/2;m.visible=false;scene.add(m);return m});
let di=0, bi=0; const drips=[];
function drop(p,sp){const b=bits[bi++%bits.length];b.position.copy(p);b.v.set(Math.random()-.5,Math.random()*.6,Math.random()-.5).multiplyScalar(sp);b.life=1.5;b.visible=true}
let xray=false;
function toggleXray(){xray=!xray;apeG.scene.traverse(o=>{if(o.isSkinnedMesh){o.material.transparent=xray;o.material.opacity=xray?.3:1;o.material.depthWrite=!xray;o.material.needsUpdate=true}})}

// ---- your own gorilla body ----
const me=SU.clone(apeG.scene); scene.add(me);
me.traverse(o=>{if(o.isSkinnedMesh){o.frustumCulled=false;const m=o.material.clone();m.color.set(0xc98a5a);o.material=m}});
me.getObjectByName('Head').scale.setScalar(.001);
const mine=['L','R'].map(s=>{const up=me.getObjectByName('UpperArm'+s);return{up,end:me.getObjectByName('Hand'+s),q:up.quaternion.clone()}});
const desk=[V(),V()];
function body(){const head=camera.getWorldPosition(V()), f=camera.getWorldDirection(V()).setY(0).normalize();
  me.position.copy(head).addScaledVector(f,-.1);me.position.y-=.45;me.rotation.y=Math.atan2(f.x,f.z);
  const right=V(-f.z,0,f.x);
  mine.forEach((a,i)=>{const h=hands[i];let t=h.source?h.pos:desk[i];
    if(!h.source){t.copy(head).addScaledVector(f,.45).addScaledVector(right,i?.28:-.28);t.y-=.5;if(i&&mouse.item)t.copy(mouse.pos)}
    a.up.quaternion.copy(a.q);a.up.scale.set(1,1,1);me.updateMatrixWorld(true);
    const o=a.up.getWorldPosition(V()), r=a.end.getWorldPosition(V()).sub(o), w=t.clone().sub(o);
    const k=THREE.MathUtils.clamp(w.length()/r.length(),.5,3), pq=a.up.parent.getWorldQuaternion(Q()), d=Q().setFromUnitVectors(r.normalize(),w.normalize());
    a.up.quaternion.copy(pq).invert().multiply(d).multiply(pq).multiply(a.q);a.up.scale.set(1,k,1)})}

// ---- gorillas ----
const apes=[], loose=[], stumps=[];
const spots=[[0,7.5],[-1.8,7.2],[1.8,7.2],[-3,8.4],[3,8.4]];
function spawn(){if(apes.length>=CFG.maxApes)return;
  const root=SU.clone(apeG.scene), [x,z]=spots[apes.length]; root.position.set(x,GROUND+1.05,z); scene.add(root); root.updateMatrixWorld(true);
  let mesh; root.traverse(o=>{if(o.isSkinnedMesh){mesh=o;o.frustumCulled=false}});
  const ape={root,mesh,meshes:[mesh],arms:[]}; skeleton(root);
  for(const [name,len,max] of[['Head',.22,3],['Spine',.28,1.8]]){const up=root.getObjectByName(name), shoulder=up.getWorldPosition(V()), rest=up.localToWorld(V(0,len,0));
    ape.arms.push({ape,up,soft:true,max,shoulder,rest,len:shoulder.distanceTo(rest),tip:rest.clone(),vel:V(),q:up.quaternion.clone(),pq:up.parent.getWorldQuaternion(Q()),holder:null,over:0,off:false})}
  for(const s of['L','R']){const b=n=>root.getObjectByName(n+s), up=b('UpperArm'), fore=b('Forearm'), hand=b('Hand');
    const shoulder=up.getWorldPosition(V()), rest=hand.getWorldPosition(V());
    ape.arms.push({ape,up,fore,hand,shoulder,rest,len:shoulder.distanceTo(rest),tip:rest.clone(),vel:V(),q:up.quaternion.clone(),pq:up.parent.getWorldQuaternion(Q()),holder:null,over:0,off:false})}
  apes.push(ape)}
function pose(a){const want=a.tip.clone().sub(a.shoulder), k=THREE.MathUtils.clamp(want.length()/a.len,.6,a.max||3.2);
  const d=Q().setFromUnitVectors(a.rest.clone().sub(a.shoulder).normalize(),want.normalize());
  a.up.quaternion.copy(a.pq).invert().multiply(d).multiply(a.pq).multiply(a.q);
  const thin=1/Math.sqrt(Math.max(k,1)); a.up.scale.set(thin,k,thin); a.hand?.scale.set(1/thin,1/k,1/thin)}
// split the arm triangles into their own skinned mesh so the arm bones can leave
function split(a){const bones=a.ape.mesh.skeleton.bones, set=new Set(); a.up.traverse(o=>set.add(bones.indexOf(o)));
  const src=a.ape.mesh.geometry, si=src.attributes.skinIndex, sw=src.attributes.skinWeight, n=si.count, isArm=new Uint8Array(n);
  for(let i=0;i<n;i++){let w=0;for(let k=0;k<4;k++)if(set.has(si.getComponent(i,k)))w+=sw.getComponent(i,k);isArm[i]=w>.5?1:0}
  const make=want=>{const g=src.clone(), idx=[], I=src.index.array, W=new Float32Array(n*4);
    for(let i=0;i<I.length;i+=3)if(isArm[I[i]]===want&&isArm[I[i+1]]===want&&isArm[I[i+2]]===want)idx.push(I[i],I[i+1],I[i+2]);
    for(let i=0;i<n;i++){let sum=0;for(let k=0;k<4;k++){const w=set.has(si.getComponent(i,k))===!!want?sw.getComponent(i,k):0;W[i*4+k]=w;sum+=w}
      if(sum)for(let k=0;k<4;k++)W[i*4+k]/=sum}
    g.setAttribute('skinWeight',new THREE.BufferAttribute(W,4)); g.setIndex(idx); return g};
  const arm=new THREE.SkinnedMesh(make(1),a.ape.mesh.material); arm.frustumCulled=false; a.ape.mesh.parent.add(arm); arm.bind(a.ape.mesh.skeleton,a.ape.mesh.bindMatrix);
  a.ape.mesh.geometry=make(0); a.ape.meshes.push(arm)}
const capMat=new THREE.MeshLambertMaterial({color:0x8a0010,side:THREE.DoubleSide});
// close the hole: fan the open edges near the shoulder to their centre
function cap(mesh,near){const g=mesh.geometry, I=g.index.array, P=g.attributes.position, edges=new Map(), pts=new Map();
  const key=i=>{const k=[P.getX(i),P.getY(i),P.getZ(i)].map(v=>Math.round(v*1e4)).join();if(!pts.has(k))pts.set(k,i);return k};
  for(let i=0;i<I.length;i+=3)for(let e=0;e<3;e++){const a=key(I[i+e]),b=key(I[i+(e+1)%3]),id=a<b?a+'|'+b:b+'|'+a;const x=edges.get(id);if(x)x.n++;else edges.set(id,{a,b,n:1})}
  const rim=[];for(const e of edges.values())if(e.n===1){const [p,q]=[e.a,e.b].map(k=>mesh.localToWorld(mesh.getVertexPosition(pts.get(k),V())));if(p.distanceTo(near)<.3)rim.push(p,q)}
  const c=rim.reduce((s,p)=>s.add(p),V()).divideScalar(rim.length||1), out=[];
  for(let i=0;i<rim.length;i+=2)out.push(rim[i],rim[i+1],c);
  const cg=new THREE.BufferGeometry().setFromPoints(out);cg.computeVertexNormals();
  const m=new THREE.Mesh(cg,capMat);stumps.push(m);return m}
function breakArm(a){a.off=true; a.up.scale.set(1,1,1); a.hand.scale.set(1,1,1); a.ape.root.updateMatrixWorld(true); split(a);
  const g=new THREE.Group(); a.fore.getWorldPosition(g.position); scene.add(g); g.attach(a.up); g.updateMatrixWorld(true);
  const l={g,v:V(),holder:a.holder,offset:V(),last:g.position.clone(),ape:a.ape}; loose.push(l);
  const at=a.up.getWorldPosition(V()), arm=a.ape.meshes[a.ape.meshes.length-1];
  scene.add(cap(a.ape.mesh,at)); const c=cap(arm,at); scene.add(c); g.attach(c);
  if(l.holder){l.holder.item=l; l.offset.subVectors(g.position,l.holder.pos)} splat(a.shoulder);
  const out=a.tip.clone().sub(a.shoulder).normalize(), stub=stick(scene,.09,.022);stub.position.copy(a.shoulder);stub.quaternion.setFromUnitVectors(V(0,1,0),out);stub.visible=gore;stumps.push(stub);
  drips.push({p:a.shoulder.clone(),t:4}); for(let i=0;i<40;i++)drop(a.shoulder,3); buzz(a.holder,1,200)}
function reset(){for(const a of apes){scene.remove(a.root);a.meshes.forEach(m=>m.geometry!==apeG.scene.getObjectByProperty('isSkinnedMesh',true).geometry&&m.geometry.dispose())}
  loose.forEach(l=>scene.remove(l.g)); stumps.forEach(s=>s.removeFromParent()); apes.length=loose.length=stumps.length=drips.length=0; decals.forEach(d=>d.visible=false);
  hands.forEach(h=>h.item=null); rig.position.set(0,GROUND,9); vel.set(0,0,0); hands.forEach(h=>h.fresh=true); spawn()}
function toggleGore(){gore=!gore; capMat.color.set(gore?0x8a0010:0x8d929c);stumps.forEach(m=>{if(m.isGroup)m.visible=gore});if(!gore)[...bits,...decals].forEach(m=>m.visible=false); $('bg').textContent='Gore: '+(gore?'on':'off')}

// ---- grab ----
function grab(h){let best=null,bd=.24;
  for(const l of loose){const d=l.g.position.distanceTo(h.pos); if(!l.holder&&d<.35){l.holder=h;l.offset.subVectors(l.g.position,h.pos);h.item=l;return}}
  for(const ape of apes)for(const a of ape.arms){if(a.off||a.holder)continue;
    const seg=new THREE.Line3(a.shoulder.clone().lerp(a.tip,.3),a.tip), d=seg.closestPointToPoint(h.pos,true,V()).distanceTo(h.pos);
    if(d<bd){bd=d;best=a}}
  if(best){best.holder=h;best.offset=best.tip.clone().sub(h.pos);h.item=best;buzz(h,.4,40);beep(180,.08)}}
function release(h){const it=h.item; if(!it)return; it.holder=null; h.item=null; if(it.g)it.v.copy(h.vel).clampLength(0,8)}
function buzz(h,i,ms){h?.source?.gamepad?.hapticActuators?.[0]?.pulse(i,ms)?.catch?.(()=>{})}

// ---- player hands and buttons ----
const handMat=new THREE.MeshLambertMaterial({color:0x6d7480});
const hands=[0,1].map(i=>{const grip=renderer.xr.getControllerGrip(i), ctl=renderer.xr.getController(i); rig.add(grip,ctl);
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(CFG.handR,16,12),handMat); mesh.visible=false; scene.add(mesh);
  const h={grip,mesh,pos:V(),prev:V(),vel:V(),touch:false,item:null,source:null,fresh:true,held:false};
  ctl.addEventListener('connected',e=>h.source=e.data); ctl.addEventListener('disconnected',()=>{h.source=null;release(h)});
  return h});
function button(label,color,x,fn){const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');
  g.fillStyle=color;g.fillRect(0,0,256,256);g.fillStyle='#fff';g.font='bold 56px sans-serif';g.textAlign='center';g.fillText(label,128,148);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  const m=new THREE.Mesh(new THREE.BoxGeometry(.18,.18,.18),new THREE.MeshBasicMaterial({map:t}));m.position.set(x,GROUND+.9,8.5);scene.add(m);return{m,fn,down:false}}
const buttons=[button('SPAWN','#2a7',-1.1,spawn),button('RESET','#36c',-.85,reset),button('GORE','#a23',-.6,toggleGore)];
$('bs').onclick=spawn; $('br').onclick=reset; $('bg').onclick=toggleGore;

// ---- locomotion ----
const vel=V(), history=[]; let turned=false, wasTouch=false;
function move(dt){
  const head=camera.getWorldPosition(V()), before=rig.position.clone();
  if(!wasTouch){vel.y-=9.8*dt; rig.position.addScaledVector(vel,dt)} else rig.position.y-=9.8*dt*dt*2;
  const fix=V(); let count=0;
  for(const h of hands){if(!h.source){h.mesh.visible=false;h.touch=false;h.fresh=true;continue}
    rig.updateMatrixWorld(true); const target=h.grip.getWorldPosition(V()); h.mesh.visible=true;
    if(h.fresh){h.pos.copy(target);h.prev.copy(target);h.fresh=false}
    h.vel.subVectors(target,h.prev).divideScalar(dt); h.prev.copy(target);
    const s=sweep(h.pos,target,CFG.handR);
    if(s.n&&!h.item){if(!h.touch){h.pos.copy(s.p);buzz(h,.2,20)} h.touch=true; fix.add(h.pos.clone().sub(target));count++
      if(h.pos.distanceTo(target)>1){h.pos.copy(target);h.touch=false}}
    else{h.pos.copy(target);h.touch=false}
    h.mesh.position.copy(h.pos)}
  if(count){rig.position.add(fix.divideScalar(count))}
  // body and head stay out of the map
  for(const [drop,r] of[[0,.18],[.55,.2]]){rig.updateMatrixWorld(true);const p=camera.getWorldPosition(V());p.y-=drop;const q=p.clone(),n=pushOut(q,r);
    if(n){rig.position.add(q.sub(p));const into=vel.dot(n);if(into<0)vel.addScaledVector(n,-into);if(n.y>.7)vel.multiplyScalar(.85)}}
  if(count){history.push(rig.position.clone().sub(before).divideScalar(dt));if(history.length>8)history.shift();vel.set(0,0,0);wasTouch=true}
  else if(wasTouch){vel.set(0,0,0);history.forEach(v=>vel.add(v));vel.divideScalar(history.length||1).multiplyScalar(CFG.jump).clampLength(0,CFG.maxSpeed);history.length=0;wasTouch=false}
  if(rig.position.y<GROUND-10){rig.position.set(0,GROUND,9);vel.set(0,0,0);hands.forEach(h=>h.fresh=true)}
  // grip buttons and snap turn
  for(const h of hands){const pad=h.source?.gamepad;if(!pad)continue;
    const held=!!(pad.buttons[1]?.pressed||pad.buttons[0]?.pressed);
    if(held&&!h.held)grab(h); if(!held&&h.held)release(h); h.held=held;
    if(h.source.handedness==='right'){const x=pad.axes[2]||0;
      if(Math.abs(x)>.7&&!turned){const ang=-Math.sign(x)*Math.PI/4, c=camera.getWorldPosition(V());
        rig.position.sub(c).applyAxisAngle(V(0,1,0),ang).add(c);rig.rotation.y+=ang;vel.applyAxisAngle(V(0,1,0),ang);turned=true;hands.forEach(o=>o.fresh=true)}
      if(Math.abs(x)<.3)turned=false}}
}
function world(dt){
  for(const ape of apes)for(const a of ape.arms){if(a.off)continue;
    let goal=a.rest;
    if(a.holder){const raw=a.holder.pos.clone().add(a.offset), d=raw.distanceTo(a.shoulder), e=Math.max(0,d-a.len);
      goal=e?a.shoulder.clone().add(raw.sub(a.shoulder).setLength(a.len+e/(1+e*.25))):raw;
      const tension=Math.min(1,e/(CFG.breakDist-a.len)); if(tension>.15){buzz(a.holder,tension*.7,20); if(Math.random()<tension*dt*12)beep(90+tension*200,.05)}
      a.over=d>CFG.breakDist?a.over+dt:0; if(!a.soft&&a.over>CFG.breakTime){breakArm(a);continue}}
    else a.over=0;
    for(let i=0;i<4;i++){const s=dt/4;a.vel.addScaledVector(goal.clone().sub(a.tip),CFG.spring*s).multiplyScalar(Math.exp(-(a.holder?30:CFG.damping*.6)*s));a.tip.addScaledVector(a.vel,s)}
    pose(a)}
  for(const l of loose){const p=l.g.position;
    if(l.holder){const goal=l.holder.pos.clone().add(l.offset);p.lerp(goal,1-Math.exp(-25*dt))}
    else{l.v.y-=9.8*dt;const s=sweep(p,p.clone().addScaledVector(l.v,dt),.1);p.copy(s.p);
      if(s.n){const into=l.v.dot(s.n);if(into<0)l.v.addScaledVector(s.n,-1.3*into);l.v.multiplyScalar(.85)}
      if(l.v.length()>.4){l.g.rotateX(l.v.z*dt*2);l.g.rotateZ(-l.v.x*dt*2)}
      if(p.y<GROUND-10){p.set(0,GROUND+1,8);l.v.set(0,0,0)}}}
  for(const b of bits){if(!b.visible)continue;b.v.y-=9.8*dt;b.position.addScaledVector(b.v,dt);b.life-=dt;if(b.position.y<GROUND){const d=decals[di++%decals.length];d.position.set(b.position.x,GROUND+.004+(di%50)*1e-4,b.position.z);d.scale.setScalar(.3+Math.random());d.visible=gore;b.visible=false}else if(b.life<0)b.visible=false}
  for(const d of drips){d.t-=dt;if(gore&&d.t>0&&Math.random()<dt*25)drop(d.p,.3)}
  for(const b of buttons){const near=hands.some(h=>h.source&&h.pos.distanceTo(b.m.position)<.17);if(near&&!b.down){b.fn();beep(440,.1,'sine')}b.down=near}
}

// ---- computer controls ----
const keys={}; let yaw=0,pitch=-.15,look=false,vy=0;
addEventListener('keydown',e=>{keys[e.code]=true;if(e.repeat)return;({KeyF:spawn,KeyR:reset,KeyG:toggleGore,KeyX:toggleXray})[e.code]?.()});
addEventListener('keyup',e=>keys[e.code]=false); addEventListener('blur',()=>{for(const k in keys)keys[k]=false});
function walk(dt){const x=(keys.KeyD?1:0)-(keys.KeyA?1:0), z=(keys.KeyS?1:0)-(keys.KeyW?1:0);
  rig.position.add(V(x,0,z).clampLength(0,1).applyAxisAngle(V(0,1,0),yaw).multiplyScalar(2.2*dt));
  vy-=9.8*dt;if(keys.Space&&rig.position.y<=GROUND+.02)vy=4;rig.position.y+=vy*dt;
  if(rig.position.y<GROUND){rig.position.y=GROUND;vy=0}
  const p=rig.position.clone();p.y+=.55;const q=p.clone(),n=pushOut(q,.3);if(n){rig.position.add(q.sub(p));if(n.y>.7)vy=0}
  camera.rotation.set(pitch,yaw,0,'YXZ')}

// ---- mouse grabbing ----
const ray=new THREE.Raycaster(), mouse={pos:V(),vel:V()}, plane=new THREE.Plane();
function at(e){ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),camera)}
renderer.domElement.addEventListener('pointerdown',e=>{if(renderer.xr.isPresenting)return;at(e);
  for(const ape of apes)for(const a of ape.arms){const p=a.shoulder.clone().lerp(a.tip,a.soft?.7:.8);
    if(!a.off&&ray.ray.distanceToPoint(p)<.18){mouse.pos.copy(p);plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(V()),p);grab(mouse);return}}look=true});
addEventListener('pointermove',e=>{if(look){yaw-=e.movementX*.004;pitch=THREE.MathUtils.clamp(pitch-e.movementY*.004,-1.3,1.3)}if(mouse.item){at(e);ray.ray.intersectPlane(plane,mouse.pos)}});
addEventListener('pointerup',()=>{look=false;release(mouse)});
addEventListener('wheel',e=>{if(!mouse.item)return;const n=camera.getWorldDirection(V()).multiplyScalar(e.deltaY*.002);plane.constant-=plane.normal.dot(n);mouse.pos.add(n)});

renderer.xr.addEventListener('sessionstart',()=>{camera.position.set(0,0,0);camera.rotation.set(0,0,0);$('ui').hidden=true;hands.forEach(h=>h.fresh=true)});
renderer.xr.addEventListener('sessionend',()=>{$('ui').hidden=false;hands.forEach(h=>{release(h);h.source=null;h.mesh.visible=false});desktop()});
function desktop(){yaw=0;pitch=-.15;vy=0;rig.rotation.set(0,0,0);rig.position.set(0,GROUND,9.4);camera.position.set(0,1.35,0);camera.rotation.set(-.1,0,0);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()}
reset(); desktop(); $('msg').textContent='Ready';
const clock=new THREE.Clock();
renderer.setAnimationLoop(()=>{const dt=Math.min(clock.getDelta(),1/30)||1/72; if(renderer.xr.isPresenting)move(dt); else walk(dt); world(dt); body(); renderer.render(scene,camera)});
window.G={me,toggleXray,drips,decals,apes,loose,hands,rig,camera,mouse,grab,release,move,world,spawn,reset,GROUND:()=>GROUND,toggleGore};
