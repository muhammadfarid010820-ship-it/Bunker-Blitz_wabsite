// ============================================================
// 20_viewmodel.js — first-person electronic marker + gloved hands
// ============================================================
function limb(a, b, r1, r2, mat, seg = 14) {
  const d = new V3().subVectors(b, a), L = d.length();
  const g = new THREE.CylinderGeometry(r2, r1, L, seg); g.translate(0, L / 2, 0);
  const m = new THREE.Mesh(g, mat); m.position.copy(a); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  return m;
}
function capsuleBetween(a, b, r, mat) {
  const d = new V3().subVectors(b, a), L = d.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, L), 4, 10); g.translate(0, L / 2, 0);
  const m = new THREE.Mesh(g, mat); m.position.copy(a); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  return m;
}

// merge the direct child meshes of a rigid group by material (cuts viewmodel draw calls ~4x, same look)
function mergeByMaterial(group) {
  const buckets = new Map();
  for (const c of [...group.children]) {
    if (!c.isMesh || c.userData.keep) continue;
    c.updateMatrix();
    if (!buckets.has(c.material)) buckets.set(c.material, []);
    buckets.get(c.material).push(bakeGeo(c.geometry, c.matrix)); group.remove(c); c.geometry.dispose();
  }
  for (const [mat, parts] of buckets) { const m = new THREE.Mesh(mergeParts(parts), mat); m.frustumCulled = false; group.add(m); }
}

const VM = {
  root: null, gun: null, trigger: null, hopper: null, lidPivot: null, puff: null, muzzle: null, sleeveMat: null, leftArm: null,
  base: new V3(0.19, -0.2, -0.62), adsPos: new V3(0.075, -0.17, -0.56),
  hand: 1, s: { phase: 0, bobAmt: 0, strafe: 0, prone: 0, slide: 0, t: 0, swap: 0, swapDir: 0, pour: 0, rec: 0, recV: 0, trig: 0, swayX: 0, swayY: 0, sprint: 0, ads: 0, crouch: 0, jig: 0, puffT: 1, land: 0, reload: 0, lean: 0, pos: new V3(), rot: new THREE.Euler() },
  build() {
    const s = R.vmScene;
    s.add(new THREE.HemisphereLight(0xe2efff, 0x5a7650, 1.35));
    const dl = new THREE.DirectionalLight(0xfff2de, 2.6); dl.position.set(1.5, 3, 1.2); s.add(dl);
    const rim = new THREE.DirectionalLight(0x9fc8ff, 1.0); rim.position.set(-2, 1, -2); s.add(rim);

    const blue = new THREE.MeshPhysicalMaterial({ color: 0x1663ff, metalness: 0.55, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.12 });
    const blueDk = new THREE.MeshPhysicalMaterial({ color: 0x0b3bb0, metalness: 0.6, roughness: 0.3, clearcoat: 0.8 });
    const black = new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: 0.45, roughness: 0.42 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1b1c21, roughness: 0.92 });
    const silver = new THREE.MeshStandardMaterial({ color: 0xc4ccd6, metalness: 0.95, roughness: 0.28 });
    const purple = new THREE.MeshPhysicalMaterial({ color: 0x8a3cff, metalness: 0.2, roughness: 0.3, clearcoat: 1, emissive: 0x2a0a66, emissiveIntensity: 0.25 });
    const shell = new THREE.MeshPhysicalMaterial({ color: 0xd6d9de, metalness: 0.05, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    const lidMat = new THREE.MeshPhysicalMaterial({ color: 0xc3c8cf, metalness: 0.1, roughness: 0.32, clearcoat: 0.8 });
    const charcoal = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.7, roughness: 0.32 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x2c3038, metalness: 0.5, roughness: 0.35 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.82 });
    const knuckle = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.7 });
    this.sleeveMat = new THREE.MeshStandardMaterial({ color: 0x24272e, roughness: 0.88 });
    const stripe = this.stripeMat = new THREE.MeshStandardMaterial({ color: TEAMS.red.jersey, roughness: 0.8 });

    const gun = new THREE.Group(); this.gun = gun;
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = gun) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m; };
    // body + details
    add(new RoundedBoxGeometry(0.046, 0.07, 0.25, 4, 0.014), blue, 0, 0, -0.02);
    add(new RoundedBoxGeometry(0.05, 0.026, 0.07, 3, 0.008), blueDk, 0, 0.005, -0.06);      // eye covers
    add(new RoundedBoxGeometry(0.04, 0.05, 0.075, 3, 0.01), blueDk, 0, -0.008, -0.17);     // front block
    add(new RoundedBoxGeometry(0.012, 0.03, 0.12, 2, 0.004), purple, -0.024, 0.008, 0.02);  // side accent
    add(new RoundedBoxGeometry(0.012, 0.03, 0.12, 2, 0.004), purple, 0.024, 0.008, 0.02);
    // barrel
    add(new THREE.CylinderGeometry(0.0195, 0.0195, 0.17, 20), black, 0, 0.008, -0.245, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.0165, 0.0175, 0.24, 20), blue, 0, 0.008, -0.445, Math.PI / 2);
    for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(0.0168, 0.0018, 6, 18), black, 0, 0.008, -0.43 - i * 0.022);
    add(new THREE.TorusGeometry(0.0168, 0.0035, 8, 20), purple, 0, 0.008, -0.565);
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.008, -0.58); gun.add(this.muzzle);
    // feedneck + hopper
    add(new THREE.CylinderGeometry(0.02, 0.024, 0.055, 16), black, 0, 0.055, -0.03);
    const hop = new THREE.Group(); hop.position.set(0, 0.135, -0.02); gun.add(hop); this.hopper = hop;
    const sh = add(new THREE.SphereGeometry(1, 40, 24), shell, 0, 0, 0, 0, 0, 0, hop); sh.scale.set(0.082, 0.07, 0.155);
    const band = add(new THREE.SphereGeometry(1.012, 40, 6, 0, Math.PI * 2, 0.6, 0.24), purple, 0, 0, 0, 0, 0, 0, hop); band.scale.set(0.082, 0.07, 0.155);
    add(new RoundedBoxGeometry(0.02, 0.01, 0.12, 2, 0.004), charcoal, 0, 0.069, -0.03, 0, 0, 0, hop);
    this.lidPivot = new THREE.Group(); this.lidPivot.position.set(0, 0.06, 0.07); hop.add(this.lidPivot);
    const lid = add(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, 0, -0.004, -0.065, 0, 0, 0, this.lidPivot); lid.scale.set(0.05, 0.022, 0.06);
    const badgeTex = canvasTex(128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#1a1d27'; g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60); } g.closePath(); g.fill();
      g.lineWidth = 7; g.strokeStyle = '#8a3cff'; g.stroke();
      g.fillStyle = '#fff'; g.font = 'italic 800 54px "Saira Condensed",Impact,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BK', 64, 68);
    });
    const badgeMat = new THREE.MeshStandardMaterial({ map: badgeTex, transparent: true, roughness: 0.3, metalness: 0.2 });
    for (const sx of [-1, 1]) { const bd = add(new THREE.CircleGeometry(0.024, 24), badgeMat, sx * 0.0795, 0.012, 0.03, 0, sx * Math.PI / 2, 0, hop); bd.rotation.y = sx * Math.PI / 2; }
    // grip frame, trigger, foregrip
    add(new RoundedBoxGeometry(0.034, 0.13, 0.055, 3, 0.01), charcoal, 0, -0.088, 0.055, -0.25);
    add(new RoundedBoxGeometry(0.04, 0.11, 0.045, 3, 0.012), rubber, 0, -0.095, 0.065, -0.25);
    add(new RoundedBoxGeometry(0.03, 0.012, 0.085, 2, 0.004), charcoal, 0, -0.082, -0.02);
    const tp = new THREE.Group(); tp.position.set(0, -0.034, -0.02); gun.add(tp); this.trigger = tp;
    add(new RoundedBoxGeometry(0.008, 0.042, 0.012, 2, 0.003), charcoal, 0, -0.022, 0, 0.15, 0, 0, tp);
    add(new RoundedBoxGeometry(0.032, 0.095, 0.045, 3, 0.012), charcoal, 0, -0.075, -0.13, -0.12);
    // ASA, regulator, tank
    add(new RoundedBoxGeometry(0.036, 0.03, 0.06, 2, 0.008), silver, 0, -0.165, 0.075);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 16), silver, 0, -0.18, 0.115, Math.PI / 2 - 0.12);
    const tank = add(new THREE.CapsuleGeometry(0.046, 0.2, 6, 20), carbon, 0, -0.205, 0.255, Math.PI / 2 - 0.12);
    add(new THREE.CylinderGeometry(0.0475, 0.0475, 0.03, 20), purple, 0, -0.197, 0.2, Math.PI / 2 - 0.12);

    // hands
    const hand = new THREE.Group(); gun.add(hand);
    const palmR = add(new RoundedBoxGeometry(0.03, 0.085, 0.06, 3, 0.013), glove, 0.027, -0.095, 0.062, -0.25, 0, 0, hand);
    for (let i = 0; i < 3; i++) { const y = -0.07 - i * 0.022; hand.add(capsuleBetween(new V3(0.028, y, 0.028 - i * 0.003), new V3(-0.026, y - 0.004, 0.03 - i * 0.003), 0.0105, glove)); }
    hand.add(capsuleBetween(new V3(0.026, -0.055, 0.075), new V3(-0.027, -0.028, 0.035), 0.0115, knuckle)); // thumb over the top of grip, left side
    this.trigger.add(capsuleBetween(new V3(0.024, -0.03, 0.012), new V3(-0.006, -0.026, 0.006), 0.0098, glove)); // index finger rides the trigger
    const cuffR = new V3(0.03, -0.15, 0.1), elbowR = new V3(0.17, -0.38, 0.47);
    hand.add(limb(cuffR, cuffR.clone().lerp(elbowR, 0.18), 0.036, 0.04, knuckle));
    hand.add(limb(cuffR.clone().lerp(elbowR, 0.17), elbowR, 0.04, 0.056, this.sleeveMat));
    hand.add(limb(cuffR.clone().lerp(elbowR, 0.5), cuffR.clone().lerp(elbowR, 0.58), 0.049, 0.051, stripe));
    // left (support) hand on the foregrip
    const lh = new THREE.Group(); gun.add(lh); this.leftArm = lh;
    add(new RoundedBoxGeometry(0.03, 0.08, 0.055, 3, 0.013), glove, -0.028, -0.08, -0.125, -0.12, 0, 0, lh);
    for (let i = 0; i < 3; i++) { const y = -0.058 - i * 0.022; lh.add(capsuleBetween(new V3(-0.028, y, -0.152), new V3(0.024, y + 0.002, -0.154), 0.0105, glove)); }
    const cuffL = new V3(-0.035, -0.125, -0.09), elbowL = new V3(-0.3, -0.36, 0.32);
    lh.add(limb(cuffL, cuffL.clone().lerp(elbowL, 0.17), 0.035, 0.04, knuckle));
    lh.add(limb(cuffL.clone().lerp(elbowL, 0.16), elbowL, 0.04, 0.056, this.sleeveMat));
    lh.add(limb(cuffL.clone().lerp(elbowL, 0.5), cuffL.clone().lerp(elbowL, 0.58), 0.049, 0.051, stripe));
    // muzzle puff
    const puffTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    this.puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 }));
    this.muzzle.add(this.puff);

    // reserve pod used by the reload animation (tube + paint fill that drains while pouring)
    const podPivot = new THREE.Group(); podPivot.visible = false; gun.add(podPivot); this.pod = podPivot;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 16, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xdfe6ee, roughness: 0.15, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
    tube.position.y = 0.1; podPivot.add(tube); tube.userData.keep = true;
    this.podFill = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.19, 12), new THREE.MeshStandardMaterial({ color: TEAMS.red.paint, emissive: TEAMS.red.paint, emissiveIntensity: 0.25, roughness: 0.3 }));
    this.podFill.geometry.translate(0, 0.095, 0); this.podFill.position.y = 0.005; podPivot.add(this.podFill); this.podFill.userData.keep = true;
    const podCap = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.02, 16), charcoal); podCap.userData.keep = true; podPivot.add(podCap);
    for (const g of [gun, hand, lh, hop]) mergeByMaterial(g);
    gun.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    this.root = new THREE.Group(); this.root.add(gun);
    this.handRoot = new THREE.Group(); this.handRoot.add(this.root); s.add(this.handRoot); // scale.x = -1 for left hand
    // dark rounded shoulder/forearm edge at the bottom-left of the frame
    this.shoulder = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), this.sleeveMat);
    this.shoulder.scale.set(0.19, 0.14, 0.34); this.shoulder.frustumCulled = false; this.handRoot.add(this.shoulder);
    this._p = new V3();
    this.s.pos.copy(this.base);
  },
  setTeam(team) { this.stripeMat.color.setHex(TEAMS[team].jersey); this.podFill.material.color.setHex(TEAMS[team].paint); this.podFill.material.emissive.setHex(TEAMS[team].paint); },
  // smooth hand swap: dip the marker out of view, mirror at the bottom of the dip, raise it back
  switchHand(h) { if (h === this.s.swapTarget) return; this.s.swapTarget = h; this.s.swapDir = 1; },
  kick() { this.s.recV += 3.2 + Math.random() * 0.6; this.s.trig = 1; this.s.jig = 1; this.s.puffT = 0; },
  // st: {speed, onGround, sprint, crouch, ads, dx, dy, reloadT (0..1 progress or -1), lean, slide}
  update(dt, st) {
    const s = this.s;
    const moveK = clamp(st.speed / 5.2, 0, 1.6) * (st.onGround ? 1 : 0.15);
    s.bobAmt = damp(s.bobAmt, moveK, 10, dt);
    s.phase += dt * (6 + st.speed * 1.35) * (st.onGround ? 1 : 0.2) * (1 - s.prone * 0.55);
    s.sprint = damp(s.sprint, st.sprint ? 1 : 0, 9, dt);
    s.ads = damp(s.ads, st.ads ? 1 : 0, 14, dt);
    s.crouch = damp(s.crouch, st.crouch, 10, dt);
    s.lean = damp(s.lean, st.lean, 10, dt);
    s.strafe = damp(s.strafe, clamp(st.strafe || 0, -1, 1), 8, dt);
    s.prone = damp(s.prone, st.prone || 0, 7, dt);
    s.slide = damp(s.slide, st.slide ? 1 : 0, 10, dt);
    s.t += dt;
    s.swayX = damp(s.swayX, clamp(-st.dx * 0.0009, -0.06, 0.06), 10, dt);
    s.swayY = damp(s.swayY, clamp(st.dy * 0.0009, -0.06, 0.06), 10, dt);
    // recoil spring
    s.recV += (-260 * s.rec - 21 * s.recV) * dt; s.rec += s.recV * dt;
    s.trig = Math.max(0, s.trig - dt * 14); s.jig = Math.max(0, s.jig - dt * 5); s.puffT += dt;
    s.land = damp(s.land, 0, 8, dt);
    const reloading = st.reloadT >= 0, rk = reloading ? Math.sin(Math.PI * clamp(st.reloadT, 0, 1)) : 0;
    s.reload = damp(s.reload, rk, 12, dt);

    const bobK = s.bobAmt * (1 - s.ads * 0.7);
    const bx = Math.sin(s.phase) * 0.011 * bobK, by = -Math.abs(Math.cos(s.phase)) * 0.013 * bobK;
    // hand swap timeline
    if (s.swapDir) {
      s.swap += dt * 5.5 * s.swapDir;
      if (s.swapDir > 0 && s.swap >= 1) { s.swap = 1; s.swapDir = -1; this.hand = s.swapTarget; this.handRoot.scale.x = this.hand; }
      if (s.swapDir < 0 && s.swap <= 0) { s.swap = 0; s.swapDir = 0; }
    }
    const H = this.hand, sw = s.swap * s.swap;
    const p = this._p.copy(this.base).lerp(this.adsPos, s.ads);
    const crawl = Math.sin(s.t * 3.2) * s.prone * moveK;
    p.x += bx + (s.swayX * 0.6 + s.lean * 0.02 - s.strafe * 0.01) * H - s.sprint * 0.04 - s.prone * 0.03 + crawl * 0.02 - sw * 0.08;
    p.y += by + s.swayY * 0.5 - s.sprint * 0.035 - s.crouch * 0.01 - s.land * 0.03 - s.reload * 0.04 - s.prone * 0.03 - s.slide * 0.03 + Math.abs(crawl) * 0.012 - sw * 0.32;
    p.z += s.rec * 0.05 + s.sprint * 0.03;
    this.root.position.copy(p);
    this.root.rotation.set(
      s.rec * 0.07 + s.swayY + s.sprint * -0.32 + s.reload * 0.3 + Math.cos(s.phase * 2) * 0.006 * bobK - sw * 0.5,
      0.07 - s.ads * 0.05 + s.swayX * H + s.sprint * 0.55 + s.reload * 0.15,
      Math.sin(s.phase) * 0.012 * bobK + s.sprint * 0.22 + s.reload * 0.55 + (-s.lean * 0.12 - s.strafe * 0.07) * H + s.crouch * 0.04 + s.prone * 0.16 + s.slide * 0.22 + crawl * 0.05 + sw * 0.6, 'XYZ');
    this.root.rotation.y += crawl * 0.04;
    this.shoulder.position.set(-0.4 + (s.swayX * 0.3 - s.lean * 0.02) * H, -0.43 + by * 0.6 - s.land * 0.04 - s.sprint * 0.03 + s.prone * 0.04 - sw * 0.1, -0.34);
    this.shoulder.rotation.set(0.25, 0.5, -0.3 + (-s.lean * 0.1 - s.strafe * 0.05) * H);
    // pod pour: the support hand brings a pod up, tips it into the open hopper, the paint level drains
    const r = st.reloadT;
    if (r >= 0) {
      const up = clamp(r / 0.25, 0, 1), tilt = clamp((r - 0.2) / 0.25, 0, 1), away = clamp((r - 0.8) / 0.2, 0, 1);
      this.pod.visible = true;
      this.pod.position.set(lerp(-0.16, -0.035, up) - away * 0.12, lerp(-0.12, 0.2, up) - away * 0.25, lerp(0.02, -0.02, up));
      this.pod.rotation.set(0, 0, -lerp(0.2, 2.3, tilt) * (1 - away * 0.6));
      this.podFill.scale.y = Math.max(0.02, 1 - clamp((r - 0.4) / 0.4, 0, 1));
    } else this.pod.visible = false;
    this.trigger.rotation.x = -0.45 * s.trig;
    this.hopper.rotation.z = Math.sin(performance.now() * 0.06) * 0.025 * s.jig;
    this.lidPivot.rotation.x = -1.3 * (st.reloadT >= 0 ? clamp(Math.min(st.reloadT / 0.15, (1 - st.reloadT) / 0.12), 0, 1) : 0);
    this.leftArm.position.set(-0.02 * s.reload, 0.17 * s.reload, 0.1 * s.reload);
    this.leftArm.rotation.x = -0.5 * s.reload;
    const pf = clamp(s.puffT / 0.11, 0, 1);
    this.puff.material.opacity = (1 - pf) * 0.75; const ps = 0.035 + pf * 0.12; this.puff.scale.set(ps, ps, 1);
  },
};
