// ============================================================
// 40_physics.js — entities, movement, bunker sliding, lean/peek
// ============================================================
const MOVE = { walk: 5.2, sprint: 7.6, crouch: 2.5, prone: 1.25, lean: 3.0, ads: 3.6, accel: 11, airAccel: 2.2, friction: 9, jumpV: 5.0, grav: 17, slideBoost: 2.8, slideMax: 10.6, slideTime: 0.85 };

class Ent {
  constructor(o) {
    Object.assign(this, {
      id: uid(), name: 'Player', team: 'red', bot: false, owner: null,
      pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, crouch: 0, prone: 0, lean: 0, leanScale: 1, hand: 1,
      alive: true, onGround: true, slideT: 0, slideCD: 0, sprinting: false,
      stats: { elims: 0, outs: 0, shots: 0, hits: 0 },
      avatar: null, brain: null, snaps: [], outT: 0, rspeed: 0, stepAcc: 0, lastHitBy: null,
    }, o);
  }
  eyeH() { return lerp(lerp(EYE_STAND, EYE_CROUCH, this.crouch) - (this.slideT > 0 ? 0.1 : 0), EYE_PRONE, this.prone); }
  leanOff() { return this.lean * LEAN_DIST * this.leanScale * (1 - this.prone); }
  eye(out = new V3()) {
    const lo = this.leanOff(), fo = 0.38 * this.prone;
    return out.set(this.pos.x + rightX(this.yaw) * lo + fwdX(this.yaw) * fo, this.pos.y + this.eyeH() - Math.abs(lo) * 0.12, this.pos.z + rightZ(this.yaw) * lo + fwdZ(this.yaw) * fo);
  }
  chest(out = new V3()) {
    if (this.prone > 0.5) return out.set(this.pos.x + fwdX(this.yaw) * 0.1, this.pos.y + 0.26, this.pos.z + fwdZ(this.yaw) * 0.1);
    const lo = this.leanOff() * 0.55;
    return out.set(this.pos.x + rightX(this.yaw) * lo, this.pos.y + this.eyeH() - 0.42, this.pos.z + rightZ(this.yaw) * lo);
  }
  // hit capsule: hips to top of head, follows lean; lies flat when prone (hitbox resizes with stance)
  capsule(a, b) {
    if (this.prone > 0.5) {
      a.set(this.pos.x - fwdX(this.yaw) * 0.75, this.pos.y + 0.2, this.pos.z - fwdZ(this.yaw) * 0.75);
      this.eye(b); b.y -= 0.02; return;
    }
    // leaning to the side of your marker hand keeps the body tucked; peeking "wrong-handed" swings the torso out
    const lo = this.leanOff(), tuck = this.lean * this.hand >= 0 ? 0.15 : 0.55;
    a.set(this.pos.x + rightX(this.yaw) * lo * tuck, this.pos.y + 0.28, this.pos.z + rightZ(this.yaw) * lo * tuck);
    this.eye(b); b.y += 0.08;
  }
  dir(out = new V3()) { const cp = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp); }
}

function collideEnt(e) {
  for (let it = 0; it < 4; it++) {
    let any = false;
    for (const b of World.bunkers) {
      const dx = e.pos.x - b.x, dz = e.pos.z - b.z; if (dx * dx + dz * dz > (b.br + PR + 0.15) ** 2) continue;
      const r = colPush(e.pos.x, e.pos.z, PR, b);
      if (r) {
        e.pos.x += r[0] * r[2]; e.pos.z += r[1] * r[2];
        const vn = e.vel.x * r[0] + e.vel.z * r[1];
        if (vn < 0) { e.vel.x -= vn * r[0]; e.vel.z -= vn * r[1]; } // remove only the into-wall component -> slide
        any = true;
      }
    }
    if (e.prone > 0.3) { // keep the head (which reaches forward when prone) out of bunkers
      const hx = e.pos.x + fwdX(e.yaw) * 0.42 * e.prone, hz = e.pos.z + fwdZ(e.yaw) * 0.42 * e.prone;
      for (const b of World.bunkers) {
        const dx = hx - b.x, dz = hz - b.z; if (dx * dx + dz * dz > (b.br + 0.4) ** 2) continue;
        const r = colPush(hx, hz, 0.2, b); if (r) { e.pos.x += r[0] * r[2]; e.pos.z += r[1] * r[2]; any = true; }
      }
    }
    if (!any) break;
  }
  const mx = FIELD.netX - PR - 0.05, mz = FIELD.netZ - PR - 0.05;
  if (e.pos.x > mx) { e.pos.x = mx; e.vel.x = Math.min(0, e.vel.x); } if (e.pos.x < -mx) { e.pos.x = -mx; e.vel.x = Math.max(0, e.vel.x); }
  if (e.pos.z > mz) { e.pos.z = mz; e.vel.z = Math.min(0, e.vel.z); } if (e.pos.z < -mz) { e.pos.z = -mz; e.vel.z = Math.max(0, e.vel.z); }
}

// Quake-style accel/friction movement with slide. in = {wx, wz (unit or 0), speed, jump, crouch, slide, lean}
function stepMove(e, inp, dt) {
  const v = e.vel;
  e.slideCD = Math.max(0, e.slideCD - dt);
  const hs = Math.hypot(v.x, v.z);
  if (inp.slide && e.onGround && e.slideT <= 0 && e.slideCD <= 0 && hs > 5.4) {
    e.slideT = MOVE.slideTime; e.slideCD = 1.1;
    const ns = Math.min(MOVE.slideMax, hs + MOVE.slideBoost); v.x *= ns / hs; v.z *= ns / hs;
    if (e.onSlide) e.onSlide();
  }
  if (e.slideT > 0) {
    e.slideT -= dt;
    const sp = Math.hypot(v.x, v.z), ns = Math.max(0, sp - (3.5 + sp * 0.9) * dt);
    if (sp > 0) { v.x *= ns / sp; v.z *= ns / sp; }
    v.x += inp.wx * 3 * dt; v.z += inp.wz * 3 * dt;
    if (ns < 2.4 || !inp.crouch) e.slideT = Math.min(e.slideT, ns < 2.4 ? 0 : e.slideT);
  } else if (e.onGround) {
    const sp = Math.hypot(v.x, v.z);
    if (sp > 0) { const drop = Math.max(sp, 1.2) * MOVE.friction * dt, ns = Math.max(0, sp - drop); v.x *= ns / sp; v.z *= ns / sp; }
    const cur = v.x * inp.wx + v.z * inp.wz, add = inp.speed - cur;
    if (add > 0 && (inp.wx || inp.wz)) { const a = Math.min(MOVE.accel * dt * inp.speed, add); v.x += inp.wx * a; v.z += inp.wz * a; }
  } else {
    const cur = v.x * inp.wx + v.z * inp.wz, add = inp.speed - cur;
    if (add > 0) { const a = Math.min(MOVE.airAccel * dt * inp.speed, add); v.x += inp.wx * a; v.z += inp.wz * a; }
  }
  if (inp.jump && e.onGround && e.slideT <= 0 && e.crouch < 0.5 && e.prone < 0.2) { v.y = MOVE.jumpV; e.onGround = false; }
  v.y -= MOVE.grav * dt;
  e.pos.x += v.x * dt; e.pos.y += v.y * dt; e.pos.z += v.z * dt;
  const wasAir = !e.onGround;
  if (e.pos.y <= 0) { e.pos.y = 0; if (v.y < 0) { if (wasAir && v.y < -3 && e.onLand) e.onLand(-v.y); v.y = 0; } e.onGround = true; } else e.onGround = false;
  collideEnt(e);
  const wantProne = !!inp.prone && e.slideT <= 0;
  e.crouch = damp(e.crouch, (inp.crouch || e.slideT > 0 || wantProne) ? 1 : 0, 13, dt);
  e.prone = damp(e.prone, wantProne ? 1 : 0, 6.5, dt); if (e.prone < 0.003) e.prone = 0;
  e.lean = damp(e.lean, e.prone > 0.3 ? 0 : (inp.lean || 0), 12, dt);
  updateLeanScale(e);
  e.rspeed = Math.hypot(v.x, v.z);
}

// clamp lean so the peeking head never enters a bunker
function updateLeanScale(e) {
  if (Math.abs(e.lean) < 0.02) { e.leanScale = 1; return; }
  const steps = [1, 0.8, 0.6, 0.4, 0.2, 0];
  for (const s of steps) {
    const o = e.lean * LEAN_DIST * s;
    const x = e.pos.x + rightX(e.yaw) * o, z = e.pos.z + rightZ(e.yaw) * o;
    if (!pointBlocked(x, z, 0.17)) { e.leanScale = damp(e.leanScale, s, 20, 1 / 60); return; }
  }
  e.leanScale = 0;
}

function separateEnts(ents, isMine) {
  for (let i = 0; i < ents.length; i++) for (let j = i + 1; j < ents.length; j++) {
    const a = ents[i], b = ents[j]; if (!a.alive || !b.alive) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), m = PR * 2;
    if (d > 0.001 && d < m) {
      const push = (m - d) / d * 0.5, ma = isMine(a), mb = isMine(b);
      if (ma) { a.pos.x -= dx * push * (mb ? 1 : 2); a.pos.z -= dz * push * (mb ? 1 : 2); }
      if (mb) { b.pos.x += dx * push * (ma ? 1 : 2); b.pos.z += dz * push * (ma ? 1 : 2); }
    }
  }
}

// segment (p0->p1) vs capsule (a-b, radius r): returns param t along p0->p1 of closest approach if within r, else null
const _u = new V3(), _v = new V3(), _w = new V3();
function segCapsule(p0, p1, a, b, r) {
  _u.subVectors(p1, p0); _v.subVectors(b, a); _w.subVectors(p0, a);
  const A = _u.dot(_u), B = _u.dot(_v), C = _v.dot(_v), D = _u.dot(_w), E = _v.dot(_w);
  const den = A * C - B * B; let s, t;
  if (den < 1e-8) { s = 0; t = C > 0 ? clamp(E / C, 0, 1) : 0; }
  else { s = clamp((B * E - C * D) / den, 0, 1); t = clamp((A * s + E) / C, 0, 1); s = clamp((B * t - D) / A, 0, 1); }
  const dx = _w.x + _u.x * s - _v.x * t, dy = _w.y + _u.y * s - _v.y * t, dz = _w.z + _u.z * s - _v.z * t;
  return (dx * dx + dy * dy + dz * dz) <= r * r ? s : null;
}
