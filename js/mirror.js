// A real planar mirror: renders the scene from the reflected eye through the mirror "window"
// (off-axis projection), so it is correct from any angle. Only renders when you can actually see it.
import * as THREE from 'three';
import { HEAD_LAYER } from './avatar.js';

export class Mirror {
  constructor(renderer, scene, { position, width, height, res = 512 }) {
    this.renderer = renderer;
    this.scene = scene;
    this.width = width; this.height = height;
    this.maxDist = 22;

    this.rt = new THREE.WebGLRenderTarget(Math.round(res * width / height), res, { samples: 2 });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.PlaneGeometry(width, height);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); // un-flip the reflected image
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.rt.texture, toneMapped: false, fog: false }));
    this.mesh.position.copy(position);
    scene.add(this.mesh);

    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.enableAll();        // includes the head layer so you can see your own face
    this.cam.matrixAutoUpdate = false;
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._n = new THREE.Vector3(); this._u = new THREE.Vector3(); this._r = new THREE.Vector3();
    this._e = new THREE.Vector3(); this._m = new THREE.Matrix4();
    this.active = false;
  }

  // eye = world position of the viewer's head
  update(eye) {
    const mesh = this.mesh;
    mesh.updateMatrixWorld(true);
    const C = mesh.position;
    const N = this._n.set(0, 0, 1).transformDirection(mesh.matrixWorld);
    const U = this._u.set(0, 1, 0).transformDirection(mesh.matrixWorld);
    const side = this._e.copy(eye).sub(C).dot(N);
    this.active = side > 0.1 && side < this.maxDist;
    if (!this.active) return;

    // reflected eye
    const Er = this._e.copy(eye).addScaledVector(N, -2 * side);
    // camera looks along +N from behind the mirror; right = N x U
    const R = this._r.crossVectors(N, U).normalize();
    this._m.makeBasis(R, U, this._v[0].copy(N).negate());
    this.cam.matrixWorld.copy(this._m).setPosition(Er);
    this.cam.matrixWorldInverse.copy(this.cam.matrixWorld).invert();

    // window corners in camera space -> frustum at near plane = mirror plane
    const hw = this.width / 2, hh = this.height / 2;
    const Rm = this._v[1].set(1, 0, 0).transformDirection(mesh.matrixWorld);
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = this._v[2].copy(C).addScaledVector(Rm, sx * hw).addScaledVector(U, sy * hh).applyMatrix4(this.cam.matrixWorldInverse);
      l = Math.min(l, p.x); r = Math.max(r, p.x); b = Math.min(b, p.y); t = Math.max(t, p.y);
    }
    const near = Math.max(side, 0.05);
    this.cam.projectionMatrix.makePerspective(l, r, t, b, near, 400);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();

    const renderer = this.renderer;
    const prevTarget = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    mesh.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prevTarget);
    mesh.visible = true;
    renderer.xr.enabled = xr;
  }
}
