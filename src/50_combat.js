// ============================================================
// 50_combat.js — paintball projectiles (object pool + InstancedMesh), impacts, hit detection
// No allocations in the per-frame path: balls come from a fixed pool, all math uses scratch vectors.
// ============================================================
const _prev = new V3(), _seg = new V3(), _dir = new V3(), _A = new V3(), _B = new V3(), _eye = new V3(), _tmp = new V3(), _n = new V3(), _hp = new V3();
const Balls = {
  max: 700, pool: [], list: [], mesh: null, m4: new THREE.Matrix4(), col: new THREE.Color(), _p: new V3(),
  init() {
    for (let i = 0; i < this.max; i++) this.pool.push({ p: new V3(), v: new V3(), vo: new V3(), team: 'red', owner: '', auth: false, age: 0, whiz: false, color: 0, sup: 0 });
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0, emissive: 0x222222 });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), mat, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.col.set(0xffffff)); this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = false;
    R.scene.add(this.mesh);
  },
  clear() { while (this.list.length) this.pool.push(this.list.pop()); this.mesh.count = 0; },
  kill(i) { const b = this.list[i], last = this.list.pop(); if (i < this.list.length) this.list[i] = last; this.pool.push(b); },
  // auth: this client decides whether the ball eliminates someone
  fire(shooter, origin, dir, auth, visFrom) {
    let b = this.pool.pop();
    if (!b) { b = this.list[0]; this.kill(0); this.pool.pop(); } // recycle the oldest when saturated
    b.p.copy(origin); b.v.copy(dir).multiplyScalar(BALL_SPEED); b.team = shooter.team; b.owner = shooter.id; b.auth = auth; b.age = 0; b.whiz = false; b.sup = 0;
    b.color = TEAMS[shooter.team].paint;
    if (visFrom) b.vo.copy(visFrom).sub(origin); else b.vo.set(0, 0, 0);
    this.list.push(b);
  },
  update(dt) {
    const ents = Game.aliveList, me = Game.local, myEye = me && me.alive ? me.eye(_eye) : null;
    const drag = 1 - 0.1 * dt, voK = Math.exp(-dt * 16);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.age += dt; _prev.copy(b.p);
      b.v.y -= GRAV * dt; b.v.multiplyScalar(drag);
      b.p.addScaledVector(b.v, dt); b.vo.multiplyScalar(voK);
      _seg.subVectors(b.p, _prev); const len = _seg.length(); _dir.copy(_seg).divideScalar(len || 1);
      // players
      let hitT = Infinity, hitEnt = null;
      for (let k = 0; k < ents.length; k++) {
        const e = ents[k]; if (e.team === b.team) continue;
        if (Math.abs(e.pos.x - b.p.x) > len + 2 || Math.abs(e.pos.z - b.p.z) > len + 2) continue;
        e.capsule(_A, _B); const t = segCapsule(_prev, b.p, _A, _B, HIT_R);
        if (t !== null && t < hitT) { hitT = t; hitEnt = e; }
      }
      // near misses: whiz past the local player's ears, goggle spatter if it's really close
      if (myEye && !b.whiz && b.owner !== me.id && b.team !== me.team && Math.abs(myEye.x - b.p.x) < len + 1.5 && Math.abs(myEye.z - b.p.z) < len + 1.5) {
        if (segCapsule(_prev, b.p, myEye, myEye, 1.1) !== null) { b.whiz = true; Sfx.whiz(_tmp.copy(myEye).addScaledVector(_dir, 1.5)); }
      }
      // bots notice paint flying past them
      if (Game.isHost) for (let k = 0; k < ents.length; k++) {
        const e = ents[k]; if (!e.brain || e.team === b.team || b.sup & (1 << (e.slot + (e.team === 'red' ? 0 : 8)))) continue;
        if (Math.abs(e.pos.x - b.p.x) > 3 || Math.abs(e.pos.z - b.p.z) > 3) continue;
        const ey = e.eye(_tmp); if (segCapsule(_prev, b.p, ey, ey, 1.3) !== null) { b.sup |= 1 << (e.slot + (e.team === 'red' ? 0 : 8)); e.brain.nearMiss(); }
      }
      const w = rayWorld(_prev, _dir, len), wt = w ? w.dist / len : Infinity;
      if (hitEnt && hitT <= wt) { _hp.copy(_prev).addScaledVector(_seg, hitT); this.impactPlayer(b, hitEnt, _hp, _dir); this.kill(i); continue; }
      if (w) { this.impactWorld(b, w); this.kill(i); continue; }
      if (Math.abs(b.p.x) > FIELD.netX || Math.abs(b.p.z) > FIELD.netZ) {
        if (b.p.y < 5.2) { _n.set(-Math.sign(b.p.x) * (Math.abs(b.p.x) > FIELD.netX ? 1 : 0), 0, -Math.sign(b.p.z) * (Math.abs(b.p.z) > FIELD.netZ ? 1 : 0)).normalize(); Particles.burst(b.p, _n, b.color, 8, 1.6); }
        this.kill(i); continue;
      }
      if (b.age > 3) this.kill(i);
    }
  },
  impactPlayer(b, e, p, dir) {
    _n.copy(dir).negate();
    const bounce = b.auth && Math.random() < 0.04;
    Particles.burst(p, _n, b.color, bounce ? 5 : 22, bounce ? 2 : 3.8);
    if (bounce) {
      Sfx.splat(p, 'ground');
      if (b.owner === Game.myId()) toast('BOUNCE!');
      if (e === Game.local) { toast('That one bounced — still in!'); Goggles.splat(b.color, 0.35); }
      return;
    }
    Sfx.splat(p, 'player');
    if (e.avatar && e.avatar.splats.length < 6) e.avatar.addSplat(p, b.color);
    if (b.auth) Game.reportHit(b.owner, e.id);
  },
  impactWorld(b, w) {
    const sz = rand(0.32, 0.62);
    if (w.kind === 'bunker') { Splats.bunker(w.obj, w.point, w.normal, b.color, sz); Sfx.splat(w.point, 'bunker'); }
    else { Splats.ground(w.point, b.color, sz * 1.3); Sfx.splat(w.point, 'ground'); }
    Particles.burst(w.point, w.normal, b.color, 14, 3.0);
    if (Game.isHost) { const L = Game.aliveList; for (let k = 0; k < L.length; k++) { const e = L[k]; if (e.brain && e.team !== b.team && w.point.distanceToSquared(e.eye(_tmp)) < 3.2) e.brain.nearMiss(); } }
    const me = Game.local;
    if (me && me.alive && b.team !== me.team) {
      const d2 = w.point.distanceToSquared(me.eye(_tmp));
      if (d2 < 2.2) Cam.shake(0.12);
      if (d2 < 0.8) Goggles.splat(b.color, 0.5 - d2 * 0.4); // paint breaking right on your bunker edge mists the goggles
    }
  },
  render() {
    const n = Math.min(this.list.length, this.max), p = this._p;
    for (let i = 0; i < n; i++) {
      const b = this.list[i]; p.copy(b.p).add(b.vo);
      this.m4.makeTranslation(p.x, p.y, p.z); this.mesh.setMatrixAt(i, this.m4);
      this.mesh.setColorAt(i, this.col.setHex(b.color));
    }
    this.mesh.count = n;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true; }
  },
};

// Shoot from an entity's eye along aim (with spread in radians), offset toward the marker hand.
const _so = new V3(), _sd = new V3(), _sr = new V3(), _su = new V3(), _up3 = new V3(0, 1, 0);
function shootFrom(e, spread, visFrom) {
  const o = e.eye(_so), d = e.dir(_sd);
  _sr.crossVectors(d, _up3).normalize(); _su.crossVectors(_sr, d).normalize();
  if (spread > 0) {
    const a = Math.random() * Math.PI * 2, m = Math.abs(gauss()) * spread * 0.7;
    d.addScaledVector(_sr, Math.cos(a) * m).addScaledVector(_su, Math.sin(a) * m).normalize();
  }
  o.addScaledVector(d, 0.35).addScaledVector(_sr, 0.09 * (e.hand || 1)).addScaledVector(_su, -0.05);
  Balls.fire(e, o, d, true, visFrom);
  e.stats.shots++;
  if (Game.isHost && !e.bot) Coach.onShot(e);
  Game.sendFire(e, o, d);
  if (e === Game.local) Sfx.pop(null, true); else Sfx.pop(o, false);
  if (e.avatar) e.avatar.fire();
}
