import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Locomotion, CFG } from './physics.js';
import { buildLevel } from './level.js';
import { Avatar, prepareTemplate } from './avatar.js';
import { Mirror } from './mirror.js';
import { Game } from './game.js';
import { Hud, makeToast } from './hud.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const botCount = Math.max(0, Math.min(8, parseInt(params.get('bots') ?? '6', 10) || 0));
const mirrorOn = params.get('mirror') !== '0';
const fbScale = parseFloat(params.get('scale') || '1');

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(fbScale);
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 600);
const dolly = new THREE.Group();   // moving this moves the player (camera + controllers live inside)
dolly.add(camera);
scene.add(dolly);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- state
const sfx = new Sfx();
let mode = 'menu';      // 'menu' | 'desktop' | 'vr'
let ready = false;
let level, loco, game, me, mirror, hud, toast;
const clock = new THREE.Clock();
let yaw = 0, pitch = 0;
const keys = new Set();

const headL = new THREE.Vector3(), headQ = new THREE.Quaternion(), headW = new THREE.Vector3();
const handL = [new THREE.Vector3(), new THREE.Vector3()];
const handHas = [false, false];
const handsOut = [null, null];
const menuHands = [new THREE.Vector3(), new THREE.Vector3()];

// ---------------------------------------------------------------- VR controllers
const ctrls = [];
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  ctrl.addEventListener('connected', (e) => {
    ctrl.userData.hand = e.data.handedness;
    ctrl.userData.input = e.data;
    if (hud) {
      if (e.data.handedness === 'left') grip.add(hud.mesh);
      else if (hud.mesh.parent === grip) grip.remove(hud.mesh);
    }
  });
  ctrl.addEventListener('disconnected', () => { ctrl.userData.hand = null; ctrl.userData.input = null; });
  dolly.add(ctrl, grip);
  ctrls.push({ ctrl, grip });
}

function pulse(handIndex, intensity, ms) {
  const want = handIndex === 0 ? 'left' : 'right';
  for (const { ctrl } of ctrls) {
    if (ctrl.userData.hand !== want) continue;
    try {
      const gp = ctrl.userData.input && ctrl.userData.input.gamepad;
      const act = gp && gp.hapticActuators && gp.hapticActuators[0];
      if (act && act.pulse) act.pulse(intensity, ms);
    } catch (e) { /* haptics are optional */ }
  }
}

function readVR() {
  const cams = renderer.xr.getCamera().cameras;
  if (cams.length >= 2) {
    headL.copy(cams[0].position).add(cams[1].position).multiplyScalar(0.5);
    headQ.copy(cams[0].quaternion);
  } else if (cams.length === 1) {
    headL.copy(cams[0].position); headQ.copy(cams[0].quaternion);
  } else {
    headL.copy(camera.position); headQ.copy(camera.quaternion);
  }
  handHas[0] = handHas[1] = false;
  for (const { ctrl, grip } of ctrls) {
    const idx = ctrl.userData.hand === 'left' ? 0 : ctrl.userData.hand === 'right' ? 1 : -1;
    if (idx < 0 || !grip.visible) continue;
    handL[idx].copy(grip.position);
    handHas[idx] = true;
  }
}

// ---------------------------------------------------------------- desktop input
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyM') { sfx.setMuted(!sfx.muted); $('muteBtn').textContent = sfx.muted ? 'Sound: off' : 'Sound: on'; }
  if (e.code === 'KeyR' && mode === 'desktop' && loco) loco.teleport(level.spawn.x, level.spawn.y, level.spawn.z);
  if (e.code === 'Space' && mode === 'desktop') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('mousemove', (e) => {
  if (mode !== 'desktop' || document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * 0.0022));
});
canvas.addEventListener('click', () => {
  if (mode === 'desktop' && document.pointerLockElement !== canvas) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  $('paused').style.display = (mode === 'desktop' && document.pointerLockElement !== canvas) ? 'flex' : 'none';
});

// ---------------------------------------------------------------- menu / session handling
function showMenu(show) { $('menu').style.display = show ? 'flex' : 'none'; }

function startDesktop() {
  sfx.init();
  mode = 'desktop';
  showMenu(false);
  $('hud').style.display = 'block';
  loco.teleport(level.spawn.x, level.spawn.y, level.spawn.z);
  yaw = 0; pitch = 0;
  game.start();
  canvas.requestPointerLock();
}

async function startVR() {
  sfx.init();
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    await renderer.xr.setSession(session);
  } catch (err) {
    $('vrNote').textContent = 'Could not start VR: ' + (err && err.message ? err.message : err);
  }
}

renderer.xr.addEventListener('sessionstart', () => {
  mode = 'vr';
  renderer.xr.setFoveation(1);
  showMenu(false);
  $('hud').style.display = 'none';
  loco.teleport(level.spawn.x, level.spawn.y, level.spawn.z);
  if (document.pointerLockElement) document.exitPointerLock();
  if (game.phase === 'lobby') game.start();
});
renderer.xr.addEventListener('sessionend', () => {
  mode = 'menu';
  showMenu(true);
  toast.userData.set('', '#fff');
  camera.position.set(0, CFG.eyeHeight, 0);
  camera.quaternion.identity();
});

$('desktopBtn').addEventListener('click', startDesktop);
$('vrBtn').addEventListener('click', startVR);
$('muteBtn').addEventListener('click', () => { sfx.init(); sfx.setMuted(!sfx.muted); $('muteBtn').textContent = sfx.muted ? 'Sound: off' : 'Sound: on'; });
$('menuBtn').addEventListener('click', () => { if (document.pointerLockElement) document.exitPointerLock(); mode = 'menu'; showMenu(true); $('hud').style.display = 'none'; $('paused').style.display = 'none'; });

// ---------------------------------------------------------------- per-frame logic
let hudTimer = 0;
const tmpFwd = new THREE.Vector3();

function vrStep(dt) {
  readVR();
  handsOut[0] = handHas[0] ? handL[0] : null;
  handsOut[1] = handHas[1] ? handL[1] : null;
  loco.stepVR(dt, headL, handsOut);
  headW.copy(dolly.position).add(headL);
  const L = handHas[0] ? loco.handWorld[0] : null;
  const R = handHas[1] ? loco.handWorld[1] : null;
  me.setIt(game.me.it && game.phase === 'playing');
  me.update(dt, headW, headQ, L, R);
  game.update(dt, { head: headW, hands: [L, R] });
  for (const ev of loco.events) { pulse(ev.hand, 0.25 + 0.6 * ev.strength, 35); sfx.thump(ev.strength); }
  loco.events.length = 0;
  for (const ev of game.events) { pulse(0, 1, 250); pulse(1, 1, 250); }
  game.events.length = 0;
}

function desktopStep(dt) {
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.position.set(0, CFG.eyeHeight, 0);
  const k = (c) => (keys.has(c) ? 1 : 0);
  const input = {
    f: k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'),
    s: k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'),
    yaw, jump: keys.has('Space'), sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
  if (document.pointerLockElement !== canvas) { input.f = input.s = 0; input.jump = false; }
  loco.stepDesktop(dt, camera.position, input);
  headW.copy(dolly.position).add(camera.position);
  const speed = Math.hypot(loco.vel.x, loco.vel.z);
  me.setIt(game.me.it && game.phase === 'playing');
  me.updateProc(dt, headW, Math.atan2(-Math.sin(yaw), -Math.cos(yaw)), speed, !loco.grounded, camera.quaternion);
  game.update(dt, { head: headW, hands: me.tmpTargets });
  for (const ev of game.events) { $('flash').className = ev.type === 'tagged' ? 'on red' : 'on green'; setTimeout(() => { $('flash').className = ''; }, 350); }
  game.events.length = 0;
}

function menuStep(dt, t) {
  camera.position.set(0, CFG.eyeHeight, 0);
  camera.rotation.set(0.02, Math.sin(t * 0.12) * 0.35, 0, 'YXZ');
  loco.vel.set(0, 0, 0);
  dolly.position.set(level.spawn.x, level.spawn.y, level.spawn.z);
  headW.copy(dolly.position).add(camera.position);
  me.setIt(false);
  me.updateProc(dt, headW, Math.PI, 0, false, camera.quaternion);
  menuHands[0].copy(headW); menuHands[1].copy(headW);
  game.update(dt, { head: headW, hands: [null, null] });
  game.events.length = 0;
}

function updateHud(dt, info) {
  if (renderer.xr.isPresenting) {
    hud.draw(info, dt);
    toast.userData.set(info.toast, info.toastColor);
    return;
  }
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.1;
  $('hTitle').textContent = info.title;
  $('hL1').textContent = info.line1;
  $('hL2').textContent = info.line2;
  $('hBig').textContent = info.big;
  $('hSmall').textContent = info.small;
  $('hud').classList.toggle('it', info.meIt);
  const t = $('toast');
  t.textContent = info.toast; t.style.color = info.toastColor; t.style.opacity = info.toast ? 1 : 0;
  $('vignette').style.opacity = info.meIt ? 1 : 0;
}

let tAccum = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  tAccum += dt;
  if (ready) {
    if (renderer.xr.isPresenting && mode === 'vr') vrStep(dt);
    else if (mode === 'desktop') desktopStep(dt);
    else menuStep(dt, tAccum);

    updateHud(dt, game.info());

    // sky follows the viewer
    level.sky.position.copy(headW);
    level.sun.position.set(headW.x - 150, headW.y + 190, headW.z - 260);
    if (mirror) mirror.update(headW);
  }
  renderer.render(scene, camera);
});

// ---------------------------------------------------------------- boot
const bar = $('bar');
new GLTFLoader().load('assets/gorilla.glb',
  (gltf) => {
    try {
      prepareTemplate(gltf);
      level = buildLevel(scene);
      loco = new Locomotion(level.world, dolly);
      loco.teleport(level.spawn.x, level.spawn.y, level.spawn.z);
      me = new Avatar(gltf, { scale: 1.4 });
      me.setLocal(true);
      scene.add(me.root);
      game = new Game({ scene, world: level.world, template: gltf, spawns: level.botSpawns, count: botCount, sfx });
      hud = new Hud();
      toast = makeToast();
      toast.position.set(0, 0.12, -1.25);
      camera.add(toast);
      if (mirrorOn) mirror = new Mirror(renderer, scene, { ...level.mirror, res: 512 });
      ready = true;
      $('loading').style.display = 'none';
      $('menuInner').style.display = 'block';
      window.__game = { game, loco, me, level };  // handy for debugging in the console
    } catch (err) {
      console.error(err);
      $('loadText').textContent = 'Something went wrong: ' + err.message;
    }
  },
  (e) => { if (e.total) bar.style.width = Math.round((e.loaded / e.total) * 100) + '%'; },
  (err) => { console.error(err); $('loadText').textContent = 'Could not load the gorilla model (assets/gorilla.glb).'; });

if (navigator.xr && navigator.xr.isSessionSupported) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    $('vrBtn').disabled = !ok;
    $('vrNote').textContent = ok ? 'Quest, Pico, Index, Vive: tap Enter VR.' : 'VR is not available in this browser. You can still play on desktop.';
  }).catch(() => { $('vrBtn').disabled = true; });
} else {
  $('vrBtn').disabled = true;
  $('vrNote').textContent = 'VR needs a WebXR browser (Quest Browser, Chrome/Edge on PC with a headset). Desktop mode works everywhere.';
}
