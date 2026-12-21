// A canvas-drawn info panel. In VR it is strapped to your left wrist; on desktop it feeds the DOM overlay.
import * as THREE from 'three';

export class Hud {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512; this.canvas.height = 320;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.17, 0.106),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, fog: false, side: THREE.DoubleSide }));
    this.mesh.position.set(0, 0.045, 0.06);
    this.mesh.rotation.x = -0.95;
    this._t = 0;
  }

  draw(info, dt) {
    this._t -= dt;
    if (this._t > 0) return;
    this._t = 0.12;
    const g = this.ctx, w = 512, h = 320;
    g.clearRect(0, 0, w, h);
    const it = info.meIt;
    g.fillStyle = it ? 'rgba(120,10,10,.88)' : 'rgba(10,30,50,.86)';
    g.beginPath(); g.roundRect(0, 0, w, h, 28); g.fill();
    g.strokeStyle = it ? '#ff6b5e' : '#7fd0ff'; g.lineWidth = 6;
    g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, 26); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.font = 'bold 44px system-ui, sans-serif';
    g.fillText(info.title, w / 2, 62);
    g.font = '600 30px system-ui, sans-serif';
    g.fillStyle = '#dbe9f5';
    g.fillText(info.line1, w / 2, 120);
    g.fillText(info.line2, w / 2, 164);
    g.font = 'bold 84px system-ui, sans-serif';
    g.fillStyle = it ? '#ffd2cc' : '#b9ffb0';
    g.fillText(info.big, w / 2, 262);
    g.font = '24px system-ui, sans-serif'; g.fillStyle = '#9fb7c9';
    g.fillText(info.small, w / 2, 302);
    this.tex.needsUpdate = true;
  }
}

// Big floating message that follows your face in VR.
export function makeToast() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.0, 0.25, 1);
  sprite.renderOrder = 999;
  sprite.visible = false;
  let last = '';
  sprite.userData.set = (text, color) => {
    if (!text) { sprite.visible = false; return; }
    sprite.visible = true;
    if (text + color === last) return;
    last = text + color;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 1024, 256);
    g.font = 'bold 120px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 14; g.strokeStyle = 'rgba(0,0,0,.65)'; g.strokeText(text, 512, 128);
    g.fillStyle = color; g.fillText(text, 512, 128);
    tex.needsUpdate = true;
  };
  return sprite;
}
