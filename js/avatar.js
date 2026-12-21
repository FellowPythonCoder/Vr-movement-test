// Gorilla avatar: places the model under the head, follows the head rotation and
// reaches the hands to targets with a small two-bone IK (works with any bone axes).
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const HEAD_LAYER = 3;          // layers 1 & 2 are used by the XR eye cameras
const HEAD_Y = 0.95;                  // model-space height of the camera above the model origin
const Q_Y180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const RED = new THREE.Color(1.0, 0.25, 0.2);

const norm = (n) => n.replace(/_/g, ' ').replace(/\.\d+$/, '').trim().toLowerCase();

// Call once on the freshly loaded glTF: swaps the PBR materials for cheap Lambert ones.
export function prepareTemplate(gltf) {
  gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.frustumCulled = false;
    const old = o.material;
    const m = new THREE.MeshLambertMaterial({ color: old.color ? old.color.clone() : 0xffffff, map: old.map || null, side: THREE.DoubleSide });
    if (m.map) m.map.anisotropy = 4;
    o.material = m;
  });
  return gltf;
}

// tiny reusable temporaries
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _U = new THREE.Vector3(), _L = new THREE.Vector3(), _T = new THREE.Vector3();
const _dq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _f = new THREE.Vector3(), _E = new THREE.Vector3(), _R = new THREE.Vector3(), _P = new THREE.Vector3();

function aim(bone, pivot, current, desired) {
  _a.copy(current).sub(pivot);
  _b.copy(desired).sub(pivot);
  if (_a.lengthSq() < 1e-10 || _b.lengthSq() < 1e-10) return;
  _dq.setFromUnitVectors(_a.normalize(), _b.normalize());
  bone.getWorldQuaternion(_wq).premultiply(_dq);
  bone.parent.getWorldQuaternion(_pq).invert();
  bone.quaternion.copy(_pq).multiply(_wq);
}

export class Avatar {
  constructor(template, { scale = 1.3, tint = 0xffffff } = {}) {
    this.scale = scale;
    this.root = new THREE.Group();
    this.model = cloneSkinned(template.scene);
    this.root.add(this.model);
    this.root.scale.setScalar(scale);

    this.meshes = [];
    const bones = new Map();
    this.model.traverse((o) => {
      if (o.isBone) bones.set(norm(o.name), o);
      if (o.isSkinnedMesh) {
        o.frustumCulled = false;
        o.material = o.material.clone();
        o.userData.base = o.material.color.clone().multiply(new THREE.Color(tint));
        o.material.color.copy(o.userData.base);
        this.meshes.push(o);
      }
    });

    // the head is the primitive that reaches highest in the bind pose
    let top = -Infinity;
    for (const m of this.meshes) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox.max.y > top) { top = m.geometry.boundingBox.max.y; this.headMesh = m; }
    }

    this.head = bones.get('head');
    this.arms = [
      { side: 1, up: bones.get('left upper arm'), low: bones.get('left lower arm'), tip: bones.get('index left') },
      { side: -1, up: bones.get('right upper arm'), low: bones.get('right lower arm'), tip: bones.get('index finger right') },
    ];
    this.ok = !!this.head && this.arms.every((a) => a.up && a.low && a.tip);
    if (!this.ok) console.warn('Avatar: some bones were not found', [...bones.keys()]);
    for (const a of this.arms) if (a.up) { a.restUp = a.up.quaternion.clone(); a.restLow = a.low.quaternion.clone(); }

    this.yaw = 0;
    this._yawInit = false;
    this.stride = 0;
    this.it = false;
    this.tmpTargets = [new THREE.Vector3(), new THREE.Vector3()];
    this.headQuat = new THREE.Quaternion();
  }

  // The local player must not see their own head from the inside.
  // Layer 3 is rendered by the mirror camera only.
  setLocal(isLocal) {
    this.headMesh.layers.set(isLocal ? HEAD_LAYER : 0);
  }

  setIt(flag) {
    if (flag === this.it) return;
    this.it = flag;
    for (const m of this.meshes) {
      m.material.color.copy(m.userData.base);
      if (flag) m.material.color.lerp(RED, 0.55);
      m.material.emissive.setHex(flag ? 0x6a0f0f : 0x000000);
    }
  }

  // Place the body under the head and rotate it. yaw = facing angle, model faces +Z at yaw 0.
  place(headPos, yaw) {
    this.root.position.set(headPos.x, headPos.y - HEAD_Y * this.scale, headPos.z);
    this.root.rotation.set(0, yaw, 0);
    this.root.updateMatrixWorld(true);
  }

  // Full update used for the local player: head follows headQuat, hands reach for left/right (world Vector3 or null).
  update(dt, headPos, headQuat, left, right) {
    _f.set(0, 0, -1).applyQuaternion(headQuat);
    _f.y = 0;
    if (_f.lengthSq() > 0.04) {
      const target = Math.atan2(_f.x, _f.z);
      if (!this._yawInit) { this.yaw = target; this._yawInit = true; }
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-9 * dt));
    }
    this.place(headPos, this.yaw);
    this._pose(headQuat, left, right);
  }

  // Simple procedural movement for bots / desktop mode.
  updateProc(dt, headPos, facingYaw, speed, airborne, headQuat = null) {
    if (!this._yawInit) { this.yaw = facingYaw; this._yawInit = true; }
    let d = facingYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-10 * dt));
    this.place(headPos, this.yaw);
    this.stride += speed * dt * 1.7;
    const k = Math.min(speed / 5.5, 1);
    for (let i = 0; i < 2; i++) {
      const s = this.arms[i].side;
      const ph = this.stride + (i === 0 ? 0 : Math.PI);
      const sw = Math.sin(ph), lift = Math.max(0, Math.cos(ph));
      const t = this.tmpTargets[i];
      if (airborne) t.set(s * 0.5, 0.55, 0.5);
      else t.set(s * 0.38, 0.26 + lift * 0.2 * k, 0.2 + sw * 0.4 * k);
      this.root.localToWorld(t);
    }
    if (headQuat) this.headQuat.copy(headQuat);
    else this.headQuat.setFromAxisAngle(_c.set(0, 1, 0), this.yaw + Math.PI);
    this._pose(this.headQuat, this.tmpTargets[0], this.tmpTargets[1]);
  }

  _pose(headQuat, left, right) {
    if (!this.ok) return;
    // head
    _wq.copy(headQuat).multiply(Q_Y180);
    this.head.parent.getWorldQuaternion(_pq).invert();
    this.head.quaternion.copy(_pq).multiply(_wq);
    // arms
    const targets = [left, right];
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      let t = targets[i];
      if (!t) { t = _c.set(a.side * 0.38, 0.26, 0.2); this.root.localToWorld(t); }
      this._solveArm(a, t);
    }
  }

  _solveArm(a, target) {
    a.up.quaternion.copy(a.restUp);
    a.low.quaternion.copy(a.restLow);
    a.up.updateWorldMatrix(true, true);
    a.up.getWorldPosition(_U); a.low.getWorldPosition(_L); a.tip.getWorldPosition(_T);
    const la = _U.distanceTo(_L), lb = _L.distanceTo(_T);

    const toT = _c.copy(target).sub(_U);
    const dist = Math.max(toT.length(), 1e-4);
    const d = Math.min(Math.max(dist, Math.abs(la - lb) + 1e-3), la + lb - 1e-4);
    const dir = toT.divideScalar(dist);
    const x = (la * la - lb * lb + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, la * la - x * x));

    // elbow points down, back and slightly outward
    const pole = _P.set(a.side * 0.5, -1, -0.45).applyQuaternion(this.root.quaternion);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0);
    pole.normalize();

    const elbow = _E.copy(_U).addScaledVector(dir, x).addScaledVector(pole, h);
    const reachPoint = _R.copy(_U).addScaledVector(dir, d);

    aim(a.up, _U, _L, elbow);
    a.up.updateWorldMatrix(false, true);
    a.low.getWorldPosition(_L); a.tip.getWorldPosition(_T);
    aim(a.low, _L, _T, reachPoint);
    a.low.updateWorldMatrix(false, true);
  }
}
