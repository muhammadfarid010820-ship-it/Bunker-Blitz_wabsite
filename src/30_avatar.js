// ============================================================
// 30_avatar.js — third-person player model (bots + remote players)
// ============================================================
// Every rigid body part of an avatar is merged into ONE vertex-coloured mesh with a shared material.
// ~40 meshes per player becomes 7; merged geometry is cached per team and shared by all avatars of that team.
const AvGeo = {};
let AvMat = null;
function mergeColored(group, key, skip) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), found = [];
  const walk = o => { for (const c of o.children) { if (skip && skip.includes(c)) continue; if (c.isMesh) found.push(c); else if (!c.isSprite) walk(c); } };
  walk(group);
  if (!AvGeo[key]) { const rel = new THREE.Matrix4(); AvGeo[key] = mergeParts(found.map(m => bakeGeo(m.geometry, rel.multiplyMatrices(inv, m.matrixWorld), m.material.color))); }
  for (const m of found) { m.parent.remove(m); m.geometry.dispose(); }
  AvMat = AvMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
  const mesh = new THREE.Mesh(AvGeo[key], AvMat); mesh.castShadow = true; group.add(mesh); return mesh;
}
const AvShared = {
  mats: null,
  get() {
    if (this.mats) return this.mats;
    this.mats = {
      red: new THREE.MeshStandardMaterial({ color: TEAMS.red.jersey, roughness: 0.75 }),
      blue: new THREE.MeshStandardMaterial({ color: TEAMS.blue.jersey, roughness: 0.75 }),
      pants: new THREE.MeshStandardMaterial({ color: 0x252a35, roughness: 0.85 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf1f3f6, roughness: 0.6 }),
      black: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6, metalness: 0.2 }),
      lens: new THREE.MeshPhysicalMaterial({ color: 0x1a1030, metalness: 0.6, roughness: 0.08, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6 }),
      gunBlue: new THREE.MeshStandardMaterial({ color: 0x1663ff, metalness: 0.5, roughness: 0.3 }),
      hopper: new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.3 }),
      shell: new THREE.MeshStandardMaterial({ color: 0x10162e, roughness: 0.2, metalness: 0.1 }),
      purple: new THREE.MeshStandardMaterial({ color: 0x8a3cff, roughness: 0.35 }),
      skinGlove: new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.85 }),
    };
    return this.mats;
  },
};
function nameSprite(text, color) {
  const tex = canvasTex(256, 64, (g, w, h) => {
    g.font = '700 34px "Saira Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = Math.min(w - 8, g.measureText(text).width + 28);
    g.fillStyle = 'rgba(10,20,48,.78)'; g.beginPath(); if (g.roundRect) g.roundRect((w - tw) / 2, 8, tw, 48, 12); else g.rect((w - tw) / 2, 8, tw, 48); g.fill();
    g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 1);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sp.scale.set(0.1, 0.025, 1); sp.renderOrder = 10; return sp;
}

const _zAxis = new V3(0, 0, 1);
class Avatar {
  constructor(team, name, showTag) {
    const M = AvShared.get(), jersey = M[team];
    this.root = new THREE.Group();
    const mk = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    // legs: hip pivots -> thigh -> knee pivot -> shin
    this.hips = new THREE.Group(); this.hips.position.y = 0.92; this.root.add(this.hips);
    this.legs = [];
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.x = sx * 0.11; this.hips.add(hip);
      mk(new THREE.CapsuleGeometry(0.085, 0.3, 4, 10), M.pants, hip, 0, -0.22, 0);
      const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
      mk(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10), M.pants, knee, 0, -0.2, 0);
      mk(new THREE.BoxGeometry(0.13, 0.08, 0.26), M.black, knee, 0, -0.44, -0.04);
      mk(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), M.black, knee, 0, -0.02, -0.02); // knee pad
      this.legs.push({ hip, knee });
    }
    // torso
    this.spine = new THREE.Group(); this.hips.add(this.spine);
    const chest = mk(new THREE.CapsuleGeometry(0.2, 0.3, 6, 14), jersey, this.spine, 0, 0.32, 0); chest.scale.set(1, 1, 0.72);
    mk(new THREE.CylinderGeometry(0.205, 0.205, 0.06, 14), M.white, this.spine, 0, 0.22, 0).scale.set(1, 1, 0.73);
    const pack = mk(new THREE.BoxGeometry(0.3, 0.18, 0.1), M.black, this.spine, 0, 0.05, 0.17);
    for (const px of [-0.09, 0, 0.09]) mk(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), M.shell, this.spine, px, 0.14, 0.24);
    // head + mask
    this.head = new THREE.Group(); this.head.position.y = 0.68; this.spine.add(this.head);
    mk(new THREE.SphereGeometry(0.125, 16, 12), jersey, this.head);
    const mask = mk(new RoundedBoxGeometry(0.22, 0.2, 0.12, 3, 0.04), M.white, this.head, 0, -0.03, -0.075);
    mk(new RoundedBoxGeometry(0.2, 0.065, 0.03, 2, 0.015), M.lens, this.head, 0, 0.015, -0.14);
    mk(new RoundedBoxGeometry(0.12, 0.06, 0.05, 2, 0.02), M.black, this.head, 0, -0.08, -0.14);
    mk(new THREE.BoxGeometry(0.22, 0.012, 0.07), M.black, this.head, 0, 0.065, -0.14);
    // aim group (arms + marker) pitches with aim
    this.aim = new THREE.Group(); this.aim.position.set(0, 0.48, 0); this.spine.add(this.aim);
    const gun = new THREE.Group(); gun.position.set(0.07, -0.02, -0.34); this.aim.add(gun); this.gun = gun;
    mk(new THREE.BoxGeometry(0.05, 0.07, 0.26), M.gunBlue, gun);
    mk(new THREE.CylinderGeometry(0.017, 0.017, 0.34, 8), M.gunBlue, gun, 0, 0.01, -0.28).rotation.x = Math.PI / 2;
    const hop = mk(new THREE.SphereGeometry(1, 14, 10), M.hopper, gun, 0, 0.12, 0.0); hop.scale.set(0.085, 0.07, 0.15);
    const hb = mk(new THREE.SphereGeometry(1.02, 14, 3, 0, Math.PI * 2, 0.6, 0.3), M.purple, gun, 0, 0.12, 0); hb.scale.set(0.085, 0.07, 0.15);
    mk(new THREE.BoxGeometry(0.035, 0.12, 0.05), M.black, gun, 0, -0.08, 0.06);
    mk(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10), M.black, gun, 0, -0.17, 0.2).rotation.x = Math.PI / 2;
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.01, -0.46); gun.add(this.muzzle);
    const shR = new V3(0.21, 0.02, 0), shL = new V3(-0.21, 0.02, 0);
    const handR = new V3(0.08, -0.1, -0.29), handL = new V3(0.06, -0.08, -0.47);
    const elR = new V3(0.24, -0.2, -0.12), elL = new V3(-0.12, -0.2, -0.28);
    for (const [s, e, h] of [[shR, elR, handR], [shL, elL, handL]]) {
      this.aim.add(capsuleBetween(s, e, 0.065, jersey)); this.aim.add(capsuleBetween(e, h, 0.055, jersey));
      mk(new THREE.SphereGeometry(0.05, 8, 6), M.skinGlove, this.aim, h.x, h.y, h.z);
    }
    // collapse the rigid parts (see mergeColored)
    this.legs.forEach((L, i) => { mergeColored(L.hip, team + ':thigh', [L.knee]); mergeColored(L.knee, team + ':shin'); });
    mergeColored(this.spine, team + ':torso', [this.head, this.aim]);
    mergeColored(this.head, team + ':head');
    mergeColored(this.aim, team + ':arms', [this.muzzle]);
    // tag
    this.tag = null; if (showTag) { this.tag = nameSprite(name, TEAMS[team].ui); this.tag.position.y = 2.1; this.root.add(this.tag); }
    // muzzle puff
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    this.flash.scale.set(0.15, 0.15, 1); this.muzzle.add(this.flash); this.flashT = 1;
    this.phase = Math.random() * 6; this.splats = []; this.splatPool = []; this._v = new V3(); this._n = new V3();
    this.root.traverse(o => { if (o.isMesh) o.receiveShadow = false; });
    R.scene.add(this.root);
  }
  fire() { this.flashT = 0; }
  // pooled hit splats (max 6 per player, reused every round)
  addSplat(worldPoint, color) {
    let m = this.splatPool[this.splats.length];
    if (!m) { m = new THREE.Mesh(Splats.avatarGeo, Splats.avatarMat(color)); m.scale.set(0.38, 0.38, 1); this.splatPool.push(m); }
    m.material = Splats.avatarMat(color);
    this.root.updateMatrixWorld(true);
    const lp = this.spine.worldToLocal(this._v.copy(worldPoint)), n = this._n.copy(lp); n.y -= 0.32; n.y *= 0.4; n.normalize();
    m.position.copy(lp).addScaledVector(n, 0.04); m.quaternion.setFromUnitVectors(_zAxis, n); m.rotateZ(Math.random() * 6.28);
    this.spine.add(m); this.splats.push(m);
  }
  clearSplats() { for (const s of this.splats) if (s.parent) s.parent.remove(s); this.splats.length = 0; }
  // e: entity; dt
  update(e, dt, speed) {
    const r = this.root;
    r.position.copy(e.pos); r.rotation.y = e.yaw;
    const moveK = clamp(speed / 5, 0, 1.4);
    this.phase += dt * (4 + speed * 1.5) * (moveK > 0.05 ? 1 : 0);
    const cr = e.crouch, pr = e.prone || 0;
    this.hips.position.y = lerp(lerp(0.92, 0.6, cr), 0.2, pr);
    this.hips.rotation.x = -1.45 * pr;
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i], ph = this.phase + i * Math.PI;
      L.hip.rotation.x = lerp(lerp(Math.sin(ph) * 0.6 * moveK, 1.25, cr), Math.sin(ph) * 0.3 * moveK - 0.1, pr);
      L.knee.rotation.x = lerp(lerp(-Math.max(0, Math.sin(ph + 1.2)) * 0.9 * moveK, -2.0, cr), -Math.max(0, Math.sin(ph)) * 0.6 * moveK, pr);
    }
    this.spine.rotation.x = lerp(lerp(0.04 * moveK, 0.35, cr), 0, pr);
    this.spine.rotation.z = -e.lean * 0.38; this.spine.position.x = e.lean * 0.08;
    const hs = e.hand || 1; if (this.aim.scale.x !== hs) this.aim.scale.x = hs; // marker in the active hand
    if (e.alive) { this.aim.rotation.x = e.pitch - this.spine.rotation.x - this.hips.rotation.x; this.aim.rotation.z = 0; this.head.rotation.x = e.pitch * 0.6 + 1.3 * pr; }
    else { this.aim.rotation.x = damp(this.aim.rotation.x, 2.2, 6, dt); this.head.rotation.x = 0.2; }
    this.flashT += dt; const f = clamp(this.flashT / 0.09, 0, 1);
    this.flash.material.opacity = (1 - f) * 0.8; const fs = 0.08 + f * 0.25; this.flash.scale.set(fs, fs, 1);
    if (this.tag) this.tag.visible = e.alive;
  }
  dispose() { R.scene.remove(this.root); }
}
