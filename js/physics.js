// Tiny AABB physics + Gorilla Tag style "push off the world with your hands" locomotion.
import { Vector3 } from 'three';

export const CFG = {
  gravity: 9.8,
  handRadius: 0.11,
  jumpMultiplier: 1.2,   // how much of your arm-swing speed you keep when you let go
  maxSpeed: 9.5,
  airDrag: 0.1,
  headRadius: 0.2,
  bodyRadius: 0.16,
  maxHandStep: 0.9,      // ignore absurd per-frame hand jumps (tracking glitches)
  walkSpeed: 6.2,        // desktop mode
  sprintSpeed: 8.6,
  jumpSpeed: 6.8,
  eyeHeight: 1.15,
};

export class World {
  constructor() { this.boxes = []; }

  addBox(minx, miny, minz, maxx, maxy, maxz) {
    const b = { minx, miny, minz, maxx, maxy, maxz };
    this.boxes.push(b);
    return b;
  }

  // Pushes a sphere out of every box it overlaps.
  // out = { hit, push: Vector3, normal: Vector3 }  (push = total correction, normal = averaged contact normal)
  collideSphere(center, r, out) {
    out.hit = false;
    out.push.set(0, 0, 0);
    out.normal.set(0, 0, 0);
    let cx = center.x, cy = center.y, cz = center.z;
    const r2 = r * r;
    const boxes = this.boxes;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (cx + r < b.minx || cx - r > b.maxx ||
          cy + r < b.miny || cy - r > b.maxy ||
          cz + r < b.minz || cz - r > b.maxz) continue;
      const px = cx < b.minx ? b.minx : (cx > b.maxx ? b.maxx : cx);
      const py = cy < b.miny ? b.miny : (cy > b.maxy ? b.maxy : cy);
      const pz = cz < b.minz ? b.minz : (cz > b.maxz ? b.maxz : cz);
      const dx = cx - px, dy = cy - py, dz = cz - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r2) continue;
      let nx, ny, nz, pen;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        nx = dx / d; ny = dy / d; nz = dz / d; pen = r - d;
      } else {
        // centre is inside the box: leave through the nearest face
        const l = cx - b.minx, rr = b.maxx - cx, bo = cy - b.miny, to = b.maxy - cy, f = cz - b.minz, k = b.maxz - cz;
        const m = Math.min(l, rr, bo, to, f, k);
        nx = 0; ny = 0; nz = 0;
        if (m === to) ny = 1; else if (m === bo) ny = -1;
        else if (m === l) nx = -1; else if (m === rr) nx = 1;
        else if (m === f) nz = -1; else nz = 1;
        pen = m + r;
      }
      cx += nx * pen; cy += ny * pen; cz += nz * pen;
      out.push.x += nx * pen; out.push.y += ny * pen; out.push.z += nz * pen;
      out.normal.x += nx; out.normal.y += ny; out.normal.z += nz;
      out.hit = true;
    }
    if (out.hit) {
      const l = out.normal.length();
      if (l > 1e-6) out.normal.divideScalar(l); else out.normal.set(0, 1, 0);
    }
    return out.hit;
  }
}

const HIST = 12;

export class Locomotion {
  // dolly: Object3D that holds the camera + controllers. It is only ever translated (never rotated/scaled).
  constructor(world, dolly) {
    this.world = world;
    this.dolly = dolly;
    this.vel = new Vector3();
    this.grounded = false;
    this.touching = [false, false];
    this.handWorld = [new Vector3(), new Vector3()];   // hand positions after being snapped out of surfaces
    this.events = [];                                   // {hand, strength} when a hand hits something
    this.time = 0;

    this._handPrev = [new Vector3(), new Vector3()];
    this._handInit = [false, false];
    this._hist = Array.from({ length: HIST }, () => ({ v: new Vector3(), t: -1 }));
    this._hi = 0;
    this._wasHolding = false;
    this._c = { hit: false, push: new Vector3(), normal: new Vector3() };
    this._move = new Vector3();
    this._delta = new Vector3();
    this._p = new Vector3();
    this._avg = new Vector3();
  }

  teleport(x, y, z) {
    this.dolly.position.set(x, y, z);
    this.vel.set(0, 0, 0);
    this._handInit[0] = this._handInit[1] = false;
    this._wasHolding = false;
  }

  // VR: hands = [leftLocal|null, rightLocal|null] positions in dolly space. headLocal = head position in dolly space.
  stepVR(dt, headLocal, hands) {
    this.time += dt;
    const dolly = this.dolly, c = this._c;
    const move = this._move.set(0, 0, 0);
    let count = 0;

    for (let i = 0; i < 2; i++) {
      const h = hands[i];
      if (!h) { this._handInit[i] = false; this.touching[i] = false; continue; }
      const wp = this.handWorld[i].copy(h).add(dolly.position);
      const hit = this.world.collideSphere(wp, CFG.handRadius, c);
      let delta = this._delta.set(0, 0, 0);
      if (this._handInit[i]) {
        delta.copy(h).sub(this._handPrev[i]);
        if (delta.length() > CFG.maxHandStep) delta.set(0, 0, 0);
      }
      if (hit) {
        // hand stays planted, so the whole body moves the opposite way
        move.sub(delta);
        count++;
        wp.add(c.push); // draw the hand on the surface, not inside it
        if (!this.touching[i]) this.events.push({ hand: i, strength: Math.min(1, delta.length() / dt / 4) });
      }
      this.touching[i] = hit;
      this._handPrev[i].copy(h);
      this._handInit[i] = true;
    }

    if (count > 0) {
      move.divideScalar(count);
      if (dt > 0) {
        const e = this._hist[this._hi++ % HIST];
        e.v.copy(move).divideScalar(dt);
        e.t = this.time;
        this.vel.copy(e.v);
      }
      dolly.position.add(move);
    } else {
      if (this._wasHolding) {
        // let go: fling with the average speed of the last ~0.1s
        const avg = this._avg.set(0, 0, 0);
        let n = 0;
        for (const e of this._hist) {
          if (e.t >= 0 && this.time - e.t < 0.1) { avg.add(e.v); n++; }
          e.t = -1;
        }
        if (n > 0) avg.divideScalar(n);
        avg.multiplyScalar(CFG.jumpMultiplier);
        if (avg.length() > CFG.maxSpeed) avg.setLength(CFG.maxSpeed);
        this.vel.copy(avg);
      }
      this.vel.y -= CFG.gravity * dt;
      this.vel.multiplyScalar(Math.max(0, 1 - CFG.airDrag * dt));
      if (this.vel.y < -40) this.vel.y = -40;
      dolly.position.addScaledVector(this.vel, dt);
    }
    this._wasHolding = count > 0;

    this._bodyCollide(headLocal);
    if (this.grounded && count === 0) {
      const f = Math.exp(-4 * dt);
      this.vel.x *= f; this.vel.z *= f;
    }
    this._safety();
  }

  // Desktop: input = { f, s, yaw, jump, sprint }  (f/s in -1..1, yaw = camera yaw in radians)
  stepDesktop(dt, headLocal, input) {
    this.time += dt;
    const sy = Math.sin(input.yaw), cy = Math.cos(input.yaw);
    let wx = -sy * input.f + cy * input.s;
    let wz = -cy * input.f - sy * input.s;
    const l = Math.hypot(wx, wz);
    if (l > 1) { wx /= l; wz /= l; }
    const speed = input.sprint ? CFG.sprintSpeed : CFG.walkSpeed;
    const rate = (this.grounded ? 14 : 3.5) * dt;
    const k = Math.min(1, rate);
    this.vel.x += (wx * speed - this.vel.x) * k;
    this.vel.z += (wz * speed - this.vel.z) * k;
    this.vel.y -= CFG.gravity * dt;
    if (input.jump && this.grounded) this.vel.y = CFG.jumpSpeed;
    if (this.vel.y < -40) this.vel.y = -40;
    this.dolly.position.addScaledVector(this.vel, dt);
    this.touching[0] = this.touching[1] = false;
    this._bodyCollide(headLocal);
    this._safety();
  }

  _bodyCollide(headLocal) {
    const dp = this.dolly.position, c = this._c, p = this._p;
    this.grounded = false;
    for (let iter = 0; iter < 2; iter++) {
      const hx = dp.x + headLocal.x, hy = dp.y + headLocal.y, hz = dp.z + headLocal.z;
      this._hitBody(p.set(hx, hy, hz), CFG.headRadius, c);
      const bottom = dp.y + 0.14;
      for (let y = hy - 0.38; y > bottom; y -= 0.38) this._hitBody(p.set(hx, y, hz), CFG.bodyRadius, c);
      this._hitBody(p.set(hx, bottom, hz), 0.14, c);
    }
  }

  _hitBody(p, r, c) {
    if (!this.world.collideSphere(p, r, c)) return;
    this.dolly.position.add(c.push);
    const vn = this.vel.dot(c.normal);
    if (vn < 0) this.vel.addScaledVector(c.normal, -vn);
    if (c.normal.y > 0.5) this.grounded = true;
  }

  _safety() {
    const p = this.dolly.position;
    if (p.y < -30 || !isFinite(p.x + p.y + p.z)) this.teleport(0, 0.2, 2.5);
  }
}
