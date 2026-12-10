// ============================================================
// 60_bots.js — human-like AI players. Break off the line, slide into cover,
// snap-shoot from pre-aimed angles, duck when paint lands close, dive to the
// nearest bunker under fire, follow team roles from the Coach (laner, holder,
// suppressor, flanker, pusher) and scale aggression with numbers and morale.
// ============================================================
const DIFF = {
  rookie:    { label: 'Rookie', react: [0.6, 1.0], err: 0.05, turn: 5, burst: [0.25, 0.6], gap: [0.45, 0.9], peek: [1.6, 3.0], hold: [1.0, 1.7], lead: [0.15, 0.55], adapt: 0, callouts: false, snap: false, dive: false, morale0: 0.8 },
  pro:       { label: 'Pro', react: [0.34, 0.6], err: 0.028, turn: 8, burst: [0.35, 0.8], gap: [0.25, 0.5], peek: [1.0, 2.2], hold: [0.6, 1.2], lead: [0.5, 0.9], adapt: 0.6, callouts: true, snap: true, dive: true, morale0: 1 },
  nightmare: { label: 'Adaptive Nightmare', react: [0.2, 0.36], err: 0.016, turn: 12, burst: [0.45, 1.1], gap: [0.12, 0.3], peek: [0.6, 1.4], hold: [0.4, 0.85], lead: [0.75, 1.0], adapt: 1, callouts: true, snap: true, dive: true, morale0: 1 },
};
const diffKey = d => DIFF[d] ? d : ({ easy: 'rookie', normal: 'pro', hard: 'nightmare' }[d] || 'pro');
const mapLanes = () => (World.map || MAPS.classic).lanes;
function bunkerFor(team, name) {
  const map = World.map || MAPS.classic, center = map.center.some(d => d.id === name);
  return World.byId[center ? 'c:' + name : (team === 'red' ? 'r:' : 'b:') + name];
}

class Brain {
  constructor(e, slot, diff) {
    this.e = e; this.slot = slot; this.dk = diffKey(diff); this.d = DIFF[this.dk]; this.morale = this.d.morale0;
    this.reset();
  }
  get lane() { const L = mapLanes(); return L[this.slot % L.length]; }
  reset() {
    this.step = (this.slot === 2 || Math.random() < 0.55) ? 0 : 1;
    this.state = 'breakout'; this.thinkT = Math.random() * 0.2; this.target = null; this.targetPt = new V3(); this.seeT = 0;
    this.burstT = 0; this.gapT = rand(0.2, 0.6); this.peekT = rand(0.6, 1.6); this.peekLeft = 0; this.peekMode = null; this.peekSide = 1; this.peekPos = null;
    this.coverT = 0; this.advanceAt = rand(6, 13); this.suppress = 0; this.wp = null; this.moveTo = null; this.stuckT = 0; this.sideT = 0; this.sideDir = 0;
    this.aimErrY = 0; this.aimErrP = 0; this.slid = false; this.threat = new V3(); this.wantCrouch = false; this.wantProne = false;
    this.override = null; this.diving = false; this.holdPoint = null; this.ownKnown = null; this.nearT = []; this.reactNeed = rand(...this.d.react); this.leadK = rand(...this.d.lead);
    this.morale = Math.max(this.morale, this.d.morale0 * 0.85);
  }
  team() { return Coach.team(this.e.team); }
  role() { const T = this.team(); return T ? T.roleOf(this.e.id) : null; }
  bunker() { return this.override || bunkerFor(this.e.team, this.lane[Math.min(this.step, this.lane.length - 1)]); }
  coverPoint(b, threat) {
    let cx = b.x, cz = b.z;
    if (b.col.k === 'cap' && (b.col.ax !== b.col.bx || b.col.az !== b.col.bz)) { const q = closestSeg(this.e.pos.x, this.e.pos.z, b.col.ax, b.col.az, b.col.bx, b.col.bz); cx = q[0]; cz = q[1]; }
    let dx = cx - threat.x, dz = cz - threat.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    let d = 0.2; while (d < 3 && pointBlocked(cx + dx * d, cz + dz * d, PR + 0.08) === b) d += 0.1;
    return new V3(clamp(cx + dx * (d + 0.05), -FIELD.hw + 0.5, FIELD.hw - 0.5), 0, clamp(cz + dz * (d + 0.05), -FIELD.hl + 0.5, FIELD.hl - 0.5));
  }
  route(from, to) {
    let best = null, bestT = 1;
    const dx = to.x - from.x, dz = to.z - from.z, L2 = dx * dx + dz * dz; if (L2 < 0.01) return to;
    for (const b of World.bunkers) {
      const t = clamp(((b.x - from.x) * dx + (b.z - from.z) * dz) / L2, 0, 1);
      if (t <= 0.02 || t >= 0.98) continue;
      const px = from.x + dx * t, pz = from.z + dz * t, R0 = b.br + PR + 0.1;
      if ((px - b.x) ** 2 + (pz - b.z) ** 2 < R0 * R0 && t < bestT) { bestT = t; best = { b, px, pz }; }
    }
    if (!best) return to;
    const b = best.b; let nx = best.px - b.x, nz = best.pz - b.z, l = Math.hypot(nx, nz);
    if (l < 0.01) { nx = -dz; nz = dx; l = Math.hypot(nx, nz); }
    nx /= l; nz /= l; const off = b.br + PR + 0.6;
    return new V3(b.x + nx * off, 0, b.z + nz * off);
  }
  // paint landing close: duck back, lose a little nerve, dive for cover if caught in the open
  nearMiss() {
    this.suppress = 1.4; this.nearT.push(Coach.time); this.nearT = this.nearT.filter(t => Coach.time - t < 1.6);
    this.morale = Math.max(0.1, this.morale - 0.03);
    if (this.state === 'cover' && this.peekLeft > 0 && this.d.snap && !(this.role() && this.role().type === 'suppress')) { this.peekLeft = 0; this.peekPos = null; this.peekT = Math.max(this.peekT, rand(0.6, 1.3)); }
    if (this.d.dive && !this.diving && (this.state === 'move' || this.state === 'hunt') && this.nearT.length >= 3) {
      const b = nearestBunker(this.e.pos.x, this.e.pos.z, 6);
      if (b) { this.override = b; this.diving = true; this.state = 'move'; this.slid = false; }
    }
  }
  orderAdvance() {
    if (this.state !== 'cover') return;
    if (this.override) { this.override = null; this.state = 'move'; }
    else if (this.step < this.lane.length - 1) { this.step++; this.state = 'move'; }
    else this.state = 'hunt';
    this.slid = false; this.coverT = 0;
  }
  think(enemies, mates) {
    const e = this.e, eye = e.eye(new V3()), T = this.team(), Ro = this.role();
    let tx = 0, tz = 0, tw = 0;
    for (const o of enemies) { const d = o.pos.distanceTo(e.pos) + 1; const w = 1 / (d * d); tx += o.pos.x * w; tz += o.pos.z * w; tw += w; }
    if (tw > 0) this.threat.set(tx / tw, 0, tz / tw); else this.threat.set(0, 0, e.team === 'red' ? 20 : -20);
    if (Ro && Ro.target && Ro.target.alive && (Ro.type === 'flank' || Ro.type === 'suppress')) this.threat.copy(Ro.target.pos);
    // what can I see right now?
    let best = null, bestD = 1e9; const pt = new V3();
    const sorted = enemies.slice().sort((a, b) => a.pos.distanceToSquared(e.pos) - b.pos.distanceToSquared(e.pos)).slice(0, 4);
    for (const o of sorted) {
      const d = o.pos.distanceTo(e.pos); if (d > 55) continue;
      const head = o.eye(new V3()), chest = o.chest(new V3());
      let vis = null; if (losClear(eye, chest)) vis = chest; else if (losClear(eye, head)) vis = head;
      if (vis && d < bestD) { bestD = d; best = o; pt.copy(vis); }
    }
    if (best !== this.target) {
      // reaction window: shorter if I was already holding the angle where they appeared (snap shot)
      let pre = false;
      if (best && this.d.snap) { const want = yawFrom(pt.x - eye.x, pt.z - eye.z); pre = Math.abs(angDiff(e.yaw, want)) < 0.14; }
      this.seeT = 0; this.target = best; this.reactNeed = rand(...this.d.react) * (pre ? 0.5 : 1); this.leadK = rand(...this.d.lead);
    }
    if (best) { this.targetPt.copy(pt); if (T) T.report(e, best); }
    // where to hold an angle when nobody is visible
    this.holdPoint = null;
    if (Ro && Ro.bunker && (Ro.type === 'hold' || Ro.type === 'suppress') && T) this.holdPoint = T.aimPointFor({ bunker: Ro.bunker, target: Ro.target, pos: new V3(Ro.bunker.x, 1.2, Ro.bunker.z) });
    if (!this.holdPoint) {
      if (T && T.callouts) this.holdPoint = T.bestKnown(e);
      else if (this.ownKnown && Coach.time - this.ownKnown.t < 5) this.holdPoint = this.ownKnown.pos;
    }

    const myAlive = mates.length, enAlive = enemies.length, aggr = T ? T.aggr : 0;
    if (Ro && Ro.type === 'laner' && Coach.liveT < Ro.until) { this.moveTo = null; this.wp = null; this.wantCrouch = false; this.wantProne = false; return; }
    const b = this.bunker();
    if (!b) { this.moveTo = null; this.wp = null; return; }
    if (this.state === 'breakout' || this.state === 'move') {
      this.moveTo = this.coverPoint(b, this.threat);
      if (e.pos.distanceTo(this.moveTo) < 0.7) {
        this.state = 'cover'; this.coverT = 0; this.diving = false; this.peekT = rand(0.3, 1.0);
        let f = aggr >= 0.9 ? 0.4 : aggr <= -0.9 ? 2.6 : myAlive > enAlive ? 0.6 : myAlive < enAlive ? 1.5 : 1;
        if (this.morale < 0.45) f *= 2; if (Ro && Ro.type === 'hold') f *= 1.8;
        this.advanceAt = rand(6, 14) * f;
      }
    } else if (this.state === 'cover') {
      this.moveTo = this.coverPoint(b, this.threat);
      const endgame = enAlive <= 1 && myAlive >= 2, outnumbered = aggr <= -0.9 && !endgame;
      if (!outnumbered && this.coverT > (endgame ? 2.5 : this.advanceAt) && this.suppress <= 0 && this.peekLeft <= 0 && !(Ro && (Ro.type === 'suppress' || Ro.type === 'hold'))) {
        if (this.override) { this.override = null; this.state = 'move'; this.slid = false; }
        else if (this.step < this.lane.length - 1) { this.step++; this.state = 'move'; this.slid = false; }
        else if (endgame || aggr >= 0.9 || this.coverT > 20) this.state = 'hunt';
      }
    } else if (this.state === 'hunt') {
      const tgt = enemies[0] ? enemies.reduce((a, o) => o.pos.distanceToSquared(e.pos) < a.pos.distanceToSquared(e.pos) ? o : a) : null;
      if (tgt) {
        const side = (this.slot % 2 ? 1 : -1) * 3.5, fx = tgt.pos.x + side, fz = tgt.pos.z + (e.team === 'red' ? -3 : 3);
        this.moveTo = best && bestD < 22 ? null : new V3(clamp(fx, -FIELD.hw + 1, FIELD.hw - 1), 0, clamp(fz, -FIELD.hl + 1, FIELD.hl - 1));
      }
    }
    this.wp = this.moveTo ? this.route(e.pos, this.moveTo) : null;
    this.wantCrouch = this.state === 'cover' && b.h < 1.5;
    this.wantProne = this.state === 'cover' && b.h < 1.05;
  }
  fire(dt, moving, spreadK = 1) {
    const e = this.e, d = this.d;
    if (this.burstT > 0) {
      this.burstT -= dt; e._fireCD = (e._fireCD || 0) - dt;
      this.aimErrY *= Math.exp(-dt * 1.8); this.aimErrP *= Math.exp(-dt * 1.8); // walk the shots in
      if (e._fireCD <= 0) { e._fireCD = 1 / rand(8, 11); shootFrom(e, (moving ? 0.022 : 0.009) * spreadK); }
      if (this.burstT <= 0) this.gapT = rand(d.gap[0], d.gap[1]);
    } else {
      this.gapT -= dt;
      if (this.gapT <= 0) {
        this.burstT = rand(d.burst[0], d.burst[1]);
        const err = d.err * (moving ? 1.8 : 1) * (this.suppress > 0 ? 1.4 : 1) * (this.morale < 0.4 ? 1.3 : 1);
        this.aimErrY = gauss() * err; this.aimErrP = gauss() * err * 0.6;
      }
    }
  }
  update(dt, enemies, mates) {
    const e = this.e, d = this.d;
    const inp = { wx: 0, wz: 0, speed: 0, jump: false, crouch: false, prone: false, slide: false, lean: 0 };
    if (!e.alive) return inp;
    if (Game.phase !== 'live') {
      const dy = e.team === 'red' ? Math.PI : 0; e.yaw = dy + Math.sin(performance.now() * 0.001 + this.slot) * 0.3; e.pitch = 0;
      return inp;
    }
    this.suppress = Math.max(0, this.suppress - dt);
    this.morale = Math.min(d.morale0, this.morale + dt * 0.04);
    this.thinkT -= dt; if (this.thinkT <= 0) { this.thinkT = rand(0.1, 0.15); this.think(enemies, mates); } // tactical decisions + LOS at ~8 Hz
    if (this.state === 'cover') this.coverT += dt;
    const Ro = this.role(), T = this.team();
    const turnTo = (ty, tp) => { const mx = d.turn * dt; e.yaw += clamp(angDiff(e.yaw, ty), -mx, mx); e.pitch += clamp(tp - e.pitch, -mx, mx); return Math.abs(angDiff(e.yaw, ty)) < 0.1; };

    // ---- laner: shoot the opponent's running lane straight off the break
    if (Ro && Ro.type === 'laner' && Coach.liveT < Ro.until) {
      const k = clamp((Coach.liveT + 0.3) / Ro.dur, 0, 1), p = Ro.start.clone().lerp(Ro.end, k);
      const eye = e.eye(new V3()), dist = eye.distanceTo(p), tt = dist / BALL_SPEED; p.y += 0.5 * GRAV * tt * tt;
      const ok = turnTo(yawFrom(p.x - eye.x, p.z - eye.z) + this.aimErrY, Math.atan2(p.y - eye.y, Math.hypot(p.x - eye.x, p.z - eye.z)) + this.aimErrP);
      if (ok && Coach.liveT > 0.25) { e._fireCD = (e._fireCD || 0) - dt; if (e._fireCD <= 0) { e._fireCD = 1 / 11; this.aimErrY = gauss() * 0.02; this.aimErrP = gauss() * 0.01; shootFrom(e, 0.012); } }
      inp.crouch = false; return inp;
    }

    // ---- stance + peeking (in cover)
    const b = this.bunker();
    const sup = Ro && Ro.type === 'suppress';
    if (this.state === 'cover' && b) {
      if (this.peekLeft > 0) {
        this.peekLeft -= dt;
        if (this.peekMode === 'pop') inp.crouch = this.wantProne; else { inp.lean = this.peekSide; inp.crouch = b.h < 1.5; }
        if (this.peekLeft <= 0) this.peekPos = null;
      } else {
        inp.crouch = this.wantCrouch; inp.prone = this.wantProne;
        this.peekT -= dt * (this.suppress > 0 && !sup ? 0.35 : 1) * (sup ? 2 : 1) * (this.morale < 0.45 ? 0.65 : 1);
        const settled = this.moveTo && Math.hypot(this.moveTo.x - e.pos.x, this.moveTo.z - e.pos.z) < 1.0;
        if (this.peekT <= 0 && settled) {
          // snap-shooters peek briefly; suppressors stay out longer to keep paint on the target
          this.peekLeft = rand(d.hold[0], d.hold[1]) * (sup ? 1.8 : 1); this.peekT = rand(d.peek[0], d.peek[1]); this.peekPos = null;
          const look = this.holdPoint || this.threat;
          if (this.wantProne || (b.h < 1.2 && Math.random() < 0.55)) this.peekMode = 'pop';
          else {
            this.peekMode = 'lean';
            const tdx = look.x - e.pos.x, tdz = look.z - e.pos.z, sd = tdx * rightX(e.yaw) + tdz * rightZ(e.yaw);
            this.peekSide = Math.random() < 0.78 ? (sd >= 0 ? 1 : -1) : (Math.random() < 0.5 ? 1 : -1);
            if (b.col.k === 'cap' && b.col.r < 0.7 && Math.random() < 0.3) this.peekSide *= -1;
            e.hand = this.peekSide; // switch hands to the peek side, like real players
            if (Math.random() < 0.55 && this.moveTo) {
              const ty = yawFrom(tdx, tdz), st = rand(0.35, 0.6);
              this.peekPos = new V3(this.moveTo.x + rightX(ty) * this.peekSide * st, 0, this.moveTo.z + rightZ(ty) * this.peekSide * st);
            }
          }
        }
      }
    } else { this.peekLeft = 0; this.peekPos = null; }

    // ---- movement
    let moving = false;
    const goal = this.state === 'cover' && this.peekLeft > 0 && this.peekPos ? this.peekPos : this.wp;
    if (goal) {
      const dx = goal.x - e.pos.x, dz = goal.z - e.pos.z, dist = Math.hypot(dx, dz);
      const fin = goal === this.peekPos ? dist : this.moveTo ? Math.hypot(this.moveTo.x - e.pos.x, this.moveTo.z - e.pos.z) : dist;
      if (dist > 0.18) {
        moving = true; inp.wx = dx / dist; inp.wz = dz / dist;
        const rushing = this.state === 'breakout' || this.state === 'move' || this.state === 'hunt';
        inp.speed = goal === this.peekPos ? MOVE.crouch : rushing ? (fin > 1.5 ? MOVE.sprint : MOVE.walk) : (fin > 1.2 ? MOVE.walk : inp.prone ? MOVE.prone : MOVE.crouch);
        if (rushing && !this.slid && fin < 3.4 && fin > 2.0 && e.rspeed > 6 && (this.diving || Math.random() < 0.75)) { inp.slide = true; inp.crouch = true; this.slid = true; }
        if (rushing) { inp.prone = false; if (!inp.slide) inp.crouch = false; }
      }
    }
    if (e.slideT > 0) inp.crouch = true;
    if (moving && e.rspeed < 0.6 && e.slideT <= 0 && e.prone < 0.5) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
    if (this.stuckT > 0.6) { this.sideT = 0.5; this.sideDir = Math.random() < 0.5 ? -1 : 1; this.stuckT = 0; }
    if (this.sideT > 0) { this.sideT -= dt; const px = -inp.wz * this.sideDir, pz = inp.wx * this.sideDir; inp.wx = px * 0.8 + inp.wx * 0.2; inp.wz = pz * 0.8 + inp.wz * 0.2; const l = Math.hypot(inp.wx, inp.wz) || 1; inp.wx /= l; inp.wz /= l; inp.speed = MOVE.walk; }

    // ---- aim: visible target > held angle / known position > travel direction
    const eye = e.eye(new V3());
    let ty, tp, aimPt = null;
    if (this.target && this.target.alive) {
      const tpnt = this.targetPt.clone(), dist = eye.distanceTo(tpnt), tt = dist / BALL_SPEED, tv = this.target.vel || new V3();
      tpnt.x += tv.x * tt * this.leadK; tpnt.z += tv.z * tt * this.leadK; tpnt.y += 0.5 * GRAV * tt * tt * 1.05;
      aimPt = tpnt; this.seeT += dt;
    } else if (this.holdPoint && (this.state === 'cover' || this.state === 'hunt' || (Ro && Ro.type === 'flank' && !moving))) {
      aimPt = this.holdPoint.clone(); const tt = eye.distanceTo(aimPt) / BALL_SPEED; aimPt.y += 0.5 * GRAV * tt * tt;
    }
    if (aimPt) { ty = yawFrom(aimPt.x - eye.x, aimPt.z - eye.z); tp = Math.atan2(aimPt.y - eye.y, Math.hypot(aimPt.x - eye.x, aimPt.z - eye.z)); }
    else if (moving && this.state !== 'cover' && this.wp) {
      const look = this.state === 'move' ? this.threat : this.wp; ty = yawFrom(look.x - e.pos.x, look.z - e.pos.z); tp = 0;
      if (this.state === 'breakout') ty = yawFrom(this.wp.x - e.pos.x, this.wp.z - e.pos.z);
    } else { ty = yawFrom(this.threat.x - e.pos.x, this.threat.z - e.pos.z); tp = -0.02; }
    const aligned = turnTo(ty + this.aimErrY, tp + this.aimErrP);

    // ---- fire
    if (this.target && this.target.alive && this.seeT > this.reactNeed && Math.abs(angDiff(e.yaw, ty)) < 0.12 && e.slideT <= 0) {
      this.fire(dt, moving);
      if (this.state === 'cover' && this.peekLeft > 0) this.peekLeft = Math.max(this.peekLeft, 0.2);
    } else if (sup && this.peekLeft > 0 && this.holdPoint && aligned) {
      this.fire(dt, false, 1.6); // blind suppression on the camper's bunker edge
    } else if (!this.target) { this.aimErrY *= 0.9; this.aimErrP *= 0.9; }
    return inp;
  }
}
