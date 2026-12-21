// Procedural jungle arena. Everything is axis-aligned boxes so the physics stays cheap,
// and all boxes sharing a material are merged into one mesh (a handful of draw calls = good on Quest).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { World } from './physics.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size, paint) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  paint(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function blotches(g, s, base, light, dark, n, r0, r1, seed) {
  const R = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const x = R() * s, y = R() * s, r = r0 + R() * (r1 - r0);
    g.fillStyle = R() < 0.5 ? light : dark;
    g.globalAlpha = 0.06 + R() * 0.12;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { // wrap so it tiles
      g.beginPath(); g.arc(x + ox, y + oy, r, 0, 6.2832); g.fill();
    }
  }
  g.globalAlpha = 1;
}

function makeTextures() {
  return {
    grass: canvasTexture(256, (g, s) => {
      blotches(g, s, '#5aa63f', '#8fd15a', '#2f6e2b', 260, 3, 18, 11);
      const R = rng(5); g.strokeStyle = 'rgba(30,90,30,.35)'; g.lineWidth = 1;
      for (let i = 0; i < 500; i++) { const x = R() * s, y = R() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - .5) * 3, y - 3 - R() * 4); g.stroke(); }
    }),
    stone: canvasTexture(256, (g, s) => {
      blotches(g, s, '#8d9096', '#c4c7cc', '#4e5258', 200, 4, 26, 21);
      g.strokeStyle = 'rgba(30,32,36,.35)'; g.lineWidth = 2;
      for (let y = 0; y <= s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
      for (let r = 0; r < 4; r++) for (let x = (r % 2) * 64; x < s; x += 128) { g.beginPath(); g.moveTo(x, r * 64); g.lineTo(x, r * 64 + 64); g.stroke(); }
    }),
    rock: canvasTexture(256, (g, s) => blotches(g, s, '#7b6f66', '#b6a89a', '#3d342e', 260, 4, 30, 33)),
    wood: canvasTexture(256, (g, s) => {
      g.fillStyle = '#7a4b2a'; g.fillRect(0, 0, s, s);
      const R = rng(44);
      for (let x = 0; x < s; x += 4) {
        g.fillStyle = `rgba(${R() < .5 ? '40,20,8' : '170,110,60'},${0.12 + R() * 0.25})`;
        g.fillRect(x, 0, 2 + R() * 4, s);
      }
      g.fillStyle = 'rgba(30,15,5,.4)';
      for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse(R() * s, R() * s, 3 + R() * 5, 8 + R() * 14, 0, 0, 6.2832); g.fill(); }
    }),
    leaf: canvasTexture(256, (g, s) => blotches(g, s, '#2f8a3a', '#79d46a', '#14502a', 360, 3, 16, 77)),
    plank: canvasTexture(256, (g, s) => {
      g.fillStyle = '#b98a55'; g.fillRect(0, 0, s, s);
      const R = rng(9);
      for (let y = 0; y < s; y += 32) {
        g.fillStyle = `rgba(${R() < .5 ? '60,30,10' : '240,200,140'},${0.1 + R() * 0.15})`; g.fillRect(0, y, s, 32);
        g.fillStyle = 'rgba(40,20,5,.6)'; g.fillRect(0, y, s, 2);
      }
    }),
    dark: canvasTexture(128, (g, s) => blotches(g, s, '#3b2a22', '#6b5246', '#1b120e', 80, 4, 20, 3)),
  };
}

function boxGeo(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  return g;
}

export function buildLevel(scene) {
  const world = new World();
  const T = makeTextures();
  const mats = {};
  const lambert = (key, map, color = 0xffffff) => (mats[key] = new THREE.MeshLambertMaterial({ map, color }));
  lambert('grass', T.grass); lambert('stone', T.stone); lambert('rock', T.rock);
  lambert('wood', T.wood); lambert('leaf', T.leaf, 0xe8ffe0); lambert('plank', T.plank); lambert('dark', T.dark);
  const batches = {};

  // y is the BOTTOM of the box
  function box(key, x, y, z, w, h, d, { collide = true, tile = 3 } = {}) {
    const g = boxGeo(w, h, d, tile);
    g.translate(x, y + h / 2, z);
    (batches[key] ||= []).push(g);
    if (collide) world.addBox(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }

  // ---------- ground & boundary ----------
  world.addBox(-120, -10, -120, 120, 0, 120);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), mats.grass);
  ground.rotation.x = -Math.PI / 2;
  T.grass.repeat.set(900 / 6, 900 / 6);
  scene.add(ground);

  const E = 44, wallH = 70;
  box('rock', 0, -1, -E - 3, 100, wallH, 6, { tile: 8 });
  box('rock', 0, -1, E + 3, 100, wallH, 6, { tile: 8 });
  box('rock', -E - 3, -1, 0, 6, wallH, 100, { tile: 8 });
  box('rock', E + 3, -1, 0, 6, wallH, 100, { tile: 8 });

  // ---------- mirror alcove next to spawn ----------
  const mirrorZ = -3.0;
  box('stone', 0, 0, mirrorZ - 0.25, 6.6, 4.2, 0.5, { tile: 2 });                 // backing wall
  box('dark', -2.35, 0, mirrorZ + 0.05, 0.25, 3.3, 0.2, { collide: false, tile: 1 }); // frame
  box('dark', 2.35, 0, mirrorZ + 0.05, 0.25, 3.3, 0.2, { collide: false, tile: 1 });
  box('dark', 0, 3.0, mirrorZ + 0.05, 4.95, 0.3, 0.2, { collide: false, tile: 1 });
  box('dark', 0, 0, mirrorZ + 0.05, 4.95, 0.25, 0.2, { collide: false, tile: 1 });
  box('plank', 0, 0, 2.5, 8, 0.03, 9, { collide: false, tile: 2 });                // spawn pad

  // ---------- big trees (trunk ledges to climb, canopy platforms) ----------
  const trees = [
    [-16, -14, 7], [18, -16, 9], [-24, 10, 6], [14, 20, 8], [30, 3, 6],
    [-8, 28, 10], [2, -34, 8], [-32, -28, 7], [34, -30, 9], [-4, -17, 5], [-36, 30, 8], [26, 34, 7],
  ];
  trees.forEach(([x, z, h], i) => {
    box('wood', x, 0, z, 1.2, h, 1.2, { tile: 2 });
    box('leaf', x, h - 0.6, z, 7.5, 1.0, 7.5, { tile: 3 });
    box('leaf', x, h + 0.4, z, 5.2, 1.0, 5.2, { tile: 3 });
    box('leaf', x, h + 1.4, z, 3.0, 1.1, 3.0, { tile: 3 });
    for (let y = 1.6, k = 0; y < h - 1; y += 1.7, k++) {      // ledges around the trunk
      const a = (k + i) % 4;
      const ox = a === 0 ? 1.1 : a === 1 ? -1.1 : 0, oz = a === 2 ? 1.1 : a === 3 ? -1.1 : 0;
      box('wood', x + ox, y, z + oz, ox ? 1.1 : 1.6, 0.28, oz ? 1.1 : 1.6, { tile: 2 });
    }
  });

  // ---------- rock steps ----------
  box('rock', 8, 0, -8, 3.2, 1.2, 3.2);
  box('rock', 11.5, 0, -10.5, 2.6, 2.4, 2.6);
  box('rock', 15, 0, -8.5, 2.2, 3.6, 2.2);
  box('rock', 12, 0, -5, 1.8, 0.7, 1.8);
  box('rock', -10, 0, -6, 2.6, 1.0, 2.6);
  box('rock', -13, 0, -4, 2.0, 2.0, 2.0);

  // ---------- Monke tower + bridge ----------
  box('stone', -4, 0, -24, 8, 2.2, 8);
  box('stone', -4, 2.2, -24, 5.5, 2.2, 5.5);
  box('stone', -4, 4.4, -24, 3.2, 2.2, 3.2);
  box('plank', 6.2, 6.2, -24, 18.4, 0.4, 1.7, { tile: 2 });
  box('plank', 18, 6.2, -24, 5, 0.4, 5, { tile: 2 });
  box('plank', 18, 6.6, -26.4, 5, 0.9, 0.2, { tile: 2 });                       // little rail
  box('plank', 18, 6.6, -21.6, 5, 0.9, 0.2, { tile: 2 });

  // ---------- floating spiral platforms ----------
  [[20, 1.2, 6], [23.5, 2.4, 9.5], [20, 3.6, 13], [15.5, 4.8, 10.5], [13.5, 6.0, 6], [18, 7.2, 2.5], [23, 8.4, -1]]
    .forEach(([x, y, z]) => box('stone', x, y, z, 2.6, 0.4, 2.6, { tile: 2 }));

  // ---------- pillar field ----------
  for (let ix = 0; ix < 4; ix++) for (let iz = 0; iz < 4; iz++) {
    const x = -36 + ix * 5.5, z = 8 + iz * 6;
    const h = 3 + ((ix * 3 + iz * 5) % 4) * 0.9;
    box('stone', x, 0, z, 1.5, h, 1.5, { tile: 2 });
    if ((ix + iz) % 2 === 0) box('stone', x + 2.75, 0, z + 3, 4.0, 1.0, 0.9, { tile: 2 });
  }

  // ---------- climbing wall ----------
  box('stone', 31, 0, -10, 1.2, 10, 9, { tile: 3 });
  for (let y = 1.4, k = 0; y < 9.5; y += 1.7, k++) box('wood', 29.9, y, -10 + (k % 2 ? 2.2 : -2.2), 1.2, 0.3, 1.4, { tile: 2 });

  // ---------- logs ----------
  box('wood', -2, 0, 14, 5, 0.9, 0.9, { tile: 2 });
  box('wood', 6, 0, 22, 0.9, 0.9, 5, { tile: 2 });
  box('wood', -18, 0, -24, 5.5, 1.1, 1.1, { tile: 2 });
  box('wood', 22, 0, -28, 1.1, 1.1, 6, { tile: 2 });
  box('rock', -28, 0, -8, 3, 1.6, 3);
  box('rock', -25, 0, -11, 2, 0.8, 2);

  // ---------- merge ----------
  for (const [key, list] of Object.entries(batches)) {
    const merged = mergeGeometries(list, false);
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    list.forEach((g) => g.dispose());
  }

  // ---------- sky, sun, clouds, mountains, lights ----------
  const horizon = new THREE.Color(0xc9e6f7);
  scene.fog = new THREE.Fog(horizon, 55, 230);

  const skyTex = canvasTexture(256, (g, s) => {
    const grd = g.createLinearGradient(0, 0, 0, s);
    grd.addColorStop(0.0, '#3f7fd1'); grd.addColorStop(0.28, '#8ec3ec');
    grd.addColorStop(0.5, '#c9e6f7'); grd.addColorStop(1.0, '#d9ecf5');
    g.fillStyle = grd; g.fillRect(0, 0, s, s);
  });
  skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping;
  skyTex.flipY = true;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  scene.add(sky);

  const sunTex = canvasTexture(128, (g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,235,1)'); grd.addColorStop(0.25, 'rgba(255,244,200,.9)');
    grd.addColorStop(1, 'rgba(255,230,160,0)');
    g.fillStyle = grd; g.fillRect(0, 0, s, s);
  });
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false, transparent: true }));
  sun.scale.setScalar(90);
  sun.position.set(-150, 190, -260);
  scene.add(sun);

  const cloudTex = canvasTexture(128, (g, s) => {
    const R = rng(12);
    for (let i = 0; i < 9; i++) {
      const x = s * (0.2 + R() * 0.6), y = s * (0.4 + R() * 0.2), r = s * (0.12 + R() * 0.14);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, s, s);
    }
  });
  const cR = rng(99);
  for (let i = 0; i < 14; i++) {
    const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, fog: false, depthWrite: false, transparent: true, opacity: 0.85 }));
    const a = cR() * Math.PI * 2, rad = 150 + cR() * 180;
    c.position.set(Math.cos(a) * rad, 90 + cR() * 60, Math.sin(a) * rad);
    c.scale.set(110 + cR() * 90, 45 + cR() * 30, 1);
    scene.add(c);
  }

  const mR = rng(7);
  const mtnMat = new THREE.MeshLambertMaterial({ color: 0x5c8a7a, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + mR() * 0.2, rad = 130 + mR() * 70;
    const h = 45 + mR() * 70, r = 28 + mR() * 34;
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mtnMat);
    m.position.set(Math.cos(a) * rad, h / 2 - 2, Math.sin(a) * rad);
    m.rotation.y = mR() * 3;
    scene.add(m);
  }

  scene.add(new THREE.HemisphereLight(0xe3f2ff, 0x5b7a45, 1.35));
  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.9);
  sunLight.position.set(-30, 60, -50);
  scene.add(sunLight);

  // spots on the ground where bots start (centre of the arena, away from the player)
  const botSpawns = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    botSpawns.push(new THREE.Vector3(Math.cos(a) * 15, 0.4, -12 + Math.sin(a) * 15));
  }

  return {
    world, sky, sun,
    spawn: new THREE.Vector3(0, 0.02, 2.5),
    botSpawns,
    mirror: { position: new THREE.Vector3(0, 1.65, mirrorZ + 0.12), width: 4.4, height: 2.7 },
  };
}
