// Tag game: one gorilla is "IT". Tag someone to pass it on. Time spent NOT being it is your score.
import * as THREE from 'three';
import { CFG } from './physics.js';
import { Avatar } from './avatar.js';

export const ROUND_TIME = 120;
const COUNTDOWN = 5;
const RESULTS_TIME = 8;
const NAMES = ['Banana', 'Kong', 'Mango', 'Bongo', 'Koko', 'Rafiki', 'Zazu', 'Bubbles'];
const TINTS = [0xd9a066, 0x9a7b6b, 0x8fb8ff, 0xb5e48c, 0xffa6c9, 0xffe066, 0xb39ddb, 0x80cbc4];
const BOT_R = 0.35;

function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(text, 128, 32);
  g.fillStyle = '#fff'; g.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(1.0, 0.25, 1);
  return s;
}

class Bot {
  constructor(game, template, spawn, i) {
    this.game = game;
    this.name = NAMES[i % NAMES.length];
    this.spawn = spawn.clone();
    this.pos = spawn.clone();
    this.vel = new THREE.Vector3();
    this.it = false;
    this.immuneUntil = 0; this.stunUntil = 0;
    this.grounded = false;
    this.wander = Math.random() * 6.28; this.wanderT = 0;
    this.facing = Math.random() * 6.28;
    this.avatar = new Avatar(template, { scale: 1.4, tint: TINTS[i % TINTS.length] });
    this.avatar.setLocal(false);
    this.head = new THREE.Vector3();
    this.group = new THREE.Group();
    this.label = makeLabel(this.name);
    this.label.position.y = 2.0;
    this.group.add(this.label);
    this.marker = makeLabel('IT');
    this.marker.material.color.set(0xff5a4a);
    this.marker.position.y = 2.35; this.marker.visible = false;
    this.group.add(this.marker);
    game.scene.add(this.avatar.root, this.group);
    this._c = { hit: false, push: new THREE.Vector3(), normal: new THREE.Vector3() };
    this._d = new THREE.Vector3();
    this._wallT = 0;
  }

  get center() { return this.pos; }

  reset() {
    this.pos.copy(this.spawn); this.vel.set(0, 0, 0);
    this.it = false; this.immuneUntil = 0; this.stunUntil = 0;
    this._sync();
  }

  _sync() {
    this.avatar.setIt(this.it);
    this.marker.visible = this.it;
  }

  update(dt, now) {
    const g = this.game;
    const stunned = now < this.stunUntil;
    const active = g.phase === 'playing';
    let want = this._d.set(0, 0, 0);
    let speed = 0;

    if (active && !stunned) {
      if (this.it) {
        const tgt = g.nearestPrey(this);
        if (tgt) {
          want.set(tgt.x - this.pos.x, 0, tgt.z - this.pos.z);
          if (want.lengthSq() > 1e-4) want.normalize();
          speed = 5.9;
          if (this.grounded && tgt.y - this.pos.y > 1.1 && Math.hypot(tgt.x - this.pos.x, tgt.z - this.pos.z) < 7) this._jump();
        }
      } else {
        const hunter = g.nearestHunter(this);
        this.wanderT -= dt;
        if (this.wanderT <= 0) { this.wander += (Math.random() - 0.5) * 2.4; this.wanderT = 1 + Math.random(); }
        if (hunter && hunter.dist < 20) {
          want.set(this.pos.x - hunter.pos.x, 0, this.pos.z - hunter.pos.z).normalize();
          want.x += Math.cos(this.wander) * 0.35; want.z += Math.sin(this.wander) * 0.35;
          speed = 5.5;
        } else {
          want.set(Math.cos(this.wander), 0, Math.sin(this.wander));
          speed = 2.2;
        }
        // flee over the top of things sometimes
        if (hunter && this.grounded && hunter.dist < 5 && Math.random() < dt * 0.6) this._jump();
      }
    } else if (!active) {
      this.wanderT -= dt;
      if (this.wanderT <= 0) { this.wander += (Math.random() - 0.5) * 2.5; this.wanderT = 1.5 + Math.random() * 2; }
      want.set(Math.cos(this.wander), 0, Math.sin(this.wander));
      speed = 1.6;
    } else {
      speed = 0;
    }

    // stay inside the arena
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 36) {
      const k = Math.min(1, (r - 36) / 6);
      want.x = want.x * (1 - k) - (this.pos.x / r) * k;
      want.z = want.z * (1 - k) - (this.pos.z / r) * k;
      this.wander = Math.atan2(-this.pos.z, -this.pos.x);
    }
    if (want.lengthSq() > 1) want.normalize();

    const acc = (this.grounded ? 16 : 3) * dt;
    this.vel.x += (want.x * speed - this.vel.x) * Math.min(1, acc);
    this.vel.z += (want.z * speed - this.vel.z) * Math.min(1, acc);
    this.vel.y -= CFG.gravity * dt;
    if (this.vel.y < -35) this.vel.y = -35;
    this.pos.addScaledVector(this.vel, dt);

    // collisions
    this.grounded = false;
    let wallHit = false;
    for (let it = 0; it < 2; it++) {
      if (g.world.collideSphere(this.pos, BOT_R, this._c)) {
        this.pos.add(this._c.push);
        const vn = this.vel.dot(this._c.normal);
        if (vn < 0) this.vel.addScaledVector(this._c.normal, -vn);
        if (this._c.normal.y > 0.6) this.grounded = true;
        else if (Math.abs(this._c.normal.y) < 0.5) wallHit = true;
      }
    }
    if (this.pos.y < -10) { this.pos.copy(this.spawn); this.vel.set(0, 0, 0); }
    // blocked by something while trying to move -> hop
    if (wallHit && this.grounded && speed > 3) { this._wallT += dt; if (this._wallT > 0.12) { this._jump(); this._wallT = 0; } } else this._wallT = 0;

    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.6) this.facing = Math.atan2(this.vel.x, this.vel.z);
    this.head.set(this.pos.x, this.pos.y + 0.55, this.pos.z);
    this.avatar.updateProc(dt, this.head, this.facing, hs, !this.grounded);
    this.group.position.copy(this.pos);
    this.marker.position.y = 2.35 + Math.sin(now * 6) * 0.06;
  }

  _jump() { if (this.grounded) { this.vel.y = 7.4; this.grounded = false; } }
}

export class Game {
  constructor({ scene, world, template, spawns, count = 6, sfx }) {
    this.scene = scene; this.world = world; this.sfx = sfx;
    this.now = 0;
    this.phase = 'lobby';       // lobby -> countdown -> playing -> results -> countdown ...
    this.phaseT = 0;
    this.roundLeft = ROUND_TIME;
    this.notItTime = 0;
    this.round = 0;
    this.tags = 0;
    this.best = 0;
    try { this.best = parseFloat(localStorage.getItem('gorilla-best') || '0') || 0; } catch (e) { /* storage blocked */ }
    this.me = { it: false, immuneUntil: 0, stunUntil: 0, head: new THREE.Vector3(), hands: [new THREE.Vector3(), new THREE.Vector3()], handOk: [false, false] };
    this.bots = [];
    for (let i = 0; i < count; i++) this.bots.push(new Bot(this, template, spawns[i % spawns.length], i));
    this.toast = { text: '', color: '#fff', t: 0 };
    this.events = [];           // {type:'tagged'|'tag'} for haptics / flashes in main
    this.itName = '';
    this._lastTick = -1;
    this._tmp = new THREE.Vector3();
  }

  start() { this._newRound(); }

  _newRound() {
    this.round++;
    this.phase = 'countdown'; this.phaseT = COUNTDOWN;
    this.roundLeft = ROUND_TIME; this.notItTime = 0; this.tags = 0;
    this.me.it = false;
    for (const b of this.bots) b.reset();
    this._say('Get ready!', '#fff', 2);
  }

  _say(text, color = '#fff', t = 2) { this.toast.text = text; this.toast.color = color; this.toast.t = t; }

  // bots call these
  nearestPrey(bot) {
    let best = null, bd = Infinity;
    const consider = (p, y, immune) => {
      if (immune) return;
      const d = Math.hypot(p.x - bot.pos.x, p.z - bot.pos.z);
      if (d < bd) { bd = d; best = this._tmp.set(p.x, y, p.z); }
    };
    consider(this.me.head, this.me.head.y - 0.6, this.me.it || this.now < this.me.immuneUntil);
    for (const b of this.bots) if (b !== bot) consider(b.pos, b.pos.y, b.it || this.now < b.immuneUntil);
    return best;
  }

  nearestHunter(bot) {
    let best = null, bd = Infinity;
    if (this.me.it) { const d = Math.hypot(this.me.head.x - bot.pos.x, this.me.head.z - bot.pos.z); if (d < bd) { bd = d; best = { pos: this.me.head, dist: d }; } }
    for (const b of this.bots) if (b !== bot && b.it) { const d = Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z); if (d < bd) { bd = d; best = { pos: b.pos, dist: d }; } }
    return best;
  }

  _tag(a, b, aName, bName) {
    // a (it) tags b
    a.it = false; b.it = true;
    a.immuneUntil = this.now + 3; b.stunUntil = this.now + 1.8;
    if (a.avatar) a._sync(); if (b.avatar) b._sync();
    if (a === this.me) { this.tags++; this._say(`You tagged ${bName}!`, '#b9ffb0', 2); this.events.push({ type: 'tag' }); this.sfx.tag(); }
    else if (b === this.me) { this._say(`${aName} tagged you! You're IT!`, '#ff8a7a', 2.5); this.events.push({ type: 'tagged' }); this.sfx.tagged(); }
    else this.sfx.tag();
    this.itName = b === this.me ? 'You' : b.name;
  }

  update(dt, me) {
    this.now += dt;
    const M = this.me;
    M.head.copy(me.head);
    for (let i = 0; i < 2; i++) { M.handOk[i] = !!me.hands[i]; if (me.hands[i]) M.hands[i].copy(me.hands[i]); }

    // phase machine
    if (this.phase === 'countdown') {
      this.phaseT -= dt;
      const s = Math.ceil(this.phaseT);
      if (s !== this._lastTick && s > 0) { this._lastTick = s; this.sfx.tick(); }
      if (this.phaseT <= 0) {
        this.phase = 'playing';
        const b = this.bots[Math.floor(Math.random() * this.bots.length)];
        b.it = true; b._sync(); b.stunUntil = this.now + 1;
        this.itName = b.name;
        this._say(`${b.name} is IT! Run!`, '#ffd166', 2.5);
        this.sfx.go();
      }
    } else if (this.phase === 'playing') {
      this.roundLeft -= dt;
      if (!M.it) this.notItTime += dt;
      if (this.roundLeft <= 0) {
        this.phase = 'results'; this.phaseT = RESULTS_TIME;
        const isBest = this.notItTime > this.best;
        if (isBest) { this.best = this.notItTime; try { localStorage.setItem('gorilla-best', String(this.best)); } catch (e) { /* ignore */ } }
        this._say(isBest ? `New best: ${this.notItTime.toFixed(1)}s!` : `Round over: ${this.notItTime.toFixed(1)}s safe`, '#ffd166', RESULTS_TIME);
        this.sfx.end();
      }
    } else if (this.phase === 'results') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this._newRound();
    }

    for (const b of this.bots) b.update(dt, this.now);

    if (this.phase === 'playing') this._checkTags();
    if (this.toast.t > 0) this.toast.t -= dt;
  }

  _checkTags() {
    const M = this.me, now = this.now;
    // me tagging bots
    if (M.it && now >= M.stunUntil) {
      for (const b of this.bots) {
        if (b.it || now < b.immuneUntil) continue;
        const c = b.pos;
        let hit = M.head.distanceTo(c) < 0.85;
        for (let i = 0; i < 2 && !hit; i++) if (M.handOk[i] && M.hands[i].distanceTo(c) < 0.7) hit = true;
        if (hit) { this._tag(M, b, 'You', b.name); break; }
      }
    }
    // bots tagging me / each other
    for (const a of this.bots) {
      if (!a.it || now < a.stunUntil) continue;
      if (!M.it && now >= M.immuneUntil) {
        const body = this._tmp.set(M.head.x, M.head.y - 0.45, M.head.z);
        if (a.pos.distanceTo(M.head) < 0.95 || a.pos.distanceTo(body) < 0.9) { this._tag(a, M, a.name, 'You'); return; }
      }
      for (const b of this.bots) {
        if (b === a || b.it || now < b.immuneUntil) continue;
        if (a.pos.distanceTo(b.pos) < 0.95) { this._tag(a, b, a.name, b.name); return; }
      }
    }
  }

  // text for the wrist display / desktop HUD
  info() {
    const M = this.me;
    const mm = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
    let title = 'GORILLA TAG', line1 = '', line2 = '', big = '', small = '';
    switch (this.phase) {
      case 'lobby': line1 = 'Welcome!'; line2 = 'Get ready...'; break;
      case 'countdown': title = 'GET READY'; line1 = 'Round starts in'; big = String(Math.max(1, Math.ceil(this.phaseT))); line2 = ''; break;
      case 'playing':
        title = M.it ? "YOU'RE IT!" : 'RUN!';
        line1 = M.it ? 'Touch a gorilla to tag them' : `IT: ${this.itName}`;
        line2 = `Time left ${mm(this.roundLeft)}`;
        big = `${this.notItTime.toFixed(1)}s`;
        small = `Best ${this.best.toFixed(1)}s   Tags ${this.tags}`;
        break;
      case 'results':
        title = 'ROUND OVER'; line1 = 'Safe time'; line2 = `Best ${this.best.toFixed(1)}s`; big = `${this.notItTime.toFixed(1)}s`; small = 'Next round soon';
        break;
    }
    return { phase: this.phase, meIt: M.it && this.phase === 'playing', title, line1, line2, big, small,
      toast: this.toast.t > 0 ? this.toast.text : '', toastColor: this.toast.color };
  }
}
