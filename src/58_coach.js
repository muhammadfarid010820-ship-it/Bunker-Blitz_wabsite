// ============================================================
// 58_coach.js — adaptive AI: player profiling across rounds, team knowledge
// & callouts, aggression, and counter-tactics (laning, crossfire, holding
// angles, suppress + flank, reload pushes). Runs only on the authoritative host.
// ============================================================
class Profile {
  constructor(name) {
    this.name = name; this.rounds = 0; this.side = { neg: 0, mid: 0, pos: 0 }; this.breakB = {}; this.adv = []; this.moveFrac = [];
    this.slides = 0; this.proneT = 0; this.peekDur = []; this.peekGap = []; this.peekX = { neg: 0, pos: 0, pop: 0 }; this.bursts = []; this.reloads = 0; this.camps = 0;
  }
  static from(o) { const p = new Profile(o.name); Object.assign(p, o); return p; }
  favSide() { const s = this.side, tot = s.neg + s.mid + s.pos; if (!tot) return null; let k = 'mid'; for (const x of ['neg', 'pos']) if (s[x] > s[k]) k = x; return { side: k, conf: s[k] / tot, n: tot }; }
  favBreak(side) { let best = null, bn = 0; for (const [id, n] of Object.entries(this.breakB)) { if (side && !id.startsWith(side + '|')) continue; if (n > bn) { bn = n; best = id.split('|')[1]; } } return best; }
  avg(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; }
  style() {
    if (!this.rounds) return 'unknown';
    const adv = this.avg(this.adv.slice(-5)), mv = this.avg(this.moveFrac.slice(-5)), sl = this.slides / this.rounds;
    if (adv > 0.34 || sl >= 1.2) return 'rusher';
    if (adv < 0.2 && mv < 0.35) return 'camper';
    return 'balanced';
  }
  peekPref() { const p = this.peekX, n = p.neg + p.pos + p.pop; if (n < 2) return null; if (p.pop >= p.neg && p.pop >= p.pos) return 0; return p.pos >= p.neg ? 1 : -1; }
  report(map) {
    const out = [], fs = this.favSide(), st = this.style(), sides = (map || MAPS.classic).sides;
    if (!this.rounds) return ['Not enough rounds yet to read your play.'];
    if (fs) out.push(`Break side: ${sides[fs.side]} in ${Math.round(fs.conf * 100)}% of rounds`);
    const fb = this.favBreak(); if (fb) { const d = [...map.half, ...map.center].find(x => x.id === fb); out.push(`Favourite first bunker: ${d ? d.call : fb}`); }
    out.push(`Style: ${st === 'rusher' ? 'aggressive rusher / slider' : st === 'camper' ? 'patient corner holder' : 'balanced'} (${(this.slides / this.rounds).toFixed(1)} slides per round, ${Math.round(this.avg(this.adv) * 100)}% average push depth)`);
    if (this.peekDur.length >= 2) { const pp = this.peekPref(); out.push(`Peeks: ${pp === 0 ? 'pops up over the top' : pp === 1 ? 'mostly to the right (+x)' : pp === -1 ? 'mostly to the left (−x)' : 'mixed sides'}, about ${this.avg(this.peekDur).toFixed(1)} s exposed every ${this.avg(this.peekGap).toFixed(1)} s`); }
    if (this.bursts.length) out.push(`Firing rhythm: ~${Math.round(this.avg(this.bursts))}-ball bursts${this.reloads ? `, ${this.reloads} reload windows seen` : ''}`);
    return out;
  }
}

class TeamAI {
  constructor(team, d) {
    this.team = team; this.d = d; this.adapt = d.adapt; this.callouts = d.callouts;
    this.known = new Map(); this.roles = new Map(); this.aggr = 0; this.lastCall = new Map(); this.planText = []; this.pushT = -99; this.pinT = -99; this.rushCalled = new Set();
  }
  bots() { return Array.from(Game.ents.values()).filter(e => e.alive && e.brain && e.team === this.team); }
  enemies() { return Array.from(Game.ents.values()).filter(e => e.alive && e.team !== this.team); }
  roleOf(id) { const r = this.roles.get(id); if (!r) return null; if (r.until != null && Coach.liveT > r.until) { this.roles.delete(id); return null; } return r; }
  say(bot, text) { if (this.callouts) Game.callout(this.team, bot.name, text); }
  report(reporter, target) {
    if (!this.callouts && reporter.brain) { reporter.brain.ownKnown = { pos: target.eye(new V3()), t: Coach.time }; return; }
    const prev = this.known.get(target.id), b = nearestBunker(target.pos.x, target.pos.z, 1.8);
    this.known.set(target.id, { pos: target.eye(new V3()), t: Coach.time, bunker: b, seen: true, target });
    const last = this.lastCall.get(target.id) ?? -99;
    if (((prev && prev.bunker) !== b && Coach.time - last > 2.5) || Coach.time - last > 10) {
      this.lastCall.set(target.id, Coach.time);
      const mine = b && b.side === (this.team === 'red' ? 'r' : 'b');
      this.say(reporter, b ? `${target.name} — ${mine ? 'our ' : ''}${b.call}!` : `${target.name} in the open!`);
    }
  }
  // where to pre-aim / hold an angle on a known enemy (uses the human's peek habit)
  aimPointFor(k) {
    const t = k.target, b = k.bunker;
    if (!b || !t) return k.pos.clone();
    const prof = !t.bot ? Coach.profiles[t.name] : null, need = this.adapt >= 1 ? 2 : 3;
    const pref = prof && prof.peekDur.length >= need ? prof.peekPref() : null;
    let hx = 0.7; if (b.col.k === 'poly') hx = Math.max(...b.col.pts.map(p => Math.abs(p[0] - b.x))); else hx = Math.abs(b.col.ax - b.col.bx) / 2 + b.col.r;
    if (pref === 0 || (pref === null && b.h < 1.25)) return new V3(b.x, b.h + 0.12, b.z);
    const side = pref !== null ? pref : (k.pos.x >= b.x ? 1 : -1);
    return new V3(b.x + side * (hx + 0.32), b.h > 1.5 ? 1.45 : 0.95, b.z);
  }
  bestKnown(bot) {
    let best = null, bs = 1e9;
    for (const [id, k] of this.known) {
      const t = Game.ents.get(id); if (!t || !t.alive) { this.known.delete(id); continue; }
      const age = Coach.time - k.t; if (age > 8) continue;
      const s = bot.pos.distanceTo(k.pos) + age * 2.5; if (s < bs) { bs = s; best = k; }
    }
    return best ? this.aimPointFor(best) : null;
  }
  // ---- round plan from the scouting profile of the enemy humans
  plan() {
    this.roles.clear(); this.known.clear(); this.planText = []; this.rushCalled.clear(); this.pushT = -99; this.pinT = -99;
    if (this.adapt <= 0) return;
    const humans = this.enemies().filter(e => !e.bot); if (!humans.length) return;
    const h = humans.reduce((a, b) => (b.stats.elims > a.stats.elims ? b : a)), p = Coach.profiles[h.name];
    const minRounds = this.adapt >= 1 ? 1 : 2;
    if (!p || p.rounds < minRounds) return;
    const bots = this.bots().filter(b => b.brain); if (!bots.length) return;
    const map = World.map, fs = p.favSide(), st = p.style(), hTeam = h.team, sideSign = s => s === 'pos' ? 1 : s === 'neg' ? -1 : 0;
    const used = new Set();
    const pickBot = score => { let best = null, bv = -1e9; for (const b of bots) { if (used.has(b)) continue; const v = score(b); if (v > bv) { bv = v; best = b; } } if (best) used.add(best); return best; };
    if (fs && fs.conf >= (this.adapt >= 1 ? 0.5 : 0.62)) {
      const sgn = sideSign(fs.side);
      const fbId = p.favBreak(fs.side) || (map.lanes.find(l => { const b0 = bunkerFor(hTeam, l[0]); return b0 && Math.sign(b0.x) === sgn; }) || map.lanes[0])[0];
      const fb = bunkerFor(hTeam, fbId);
      if (fb) {
        // 1) laner: shoots the running lane off the break
        const laner = pickBot(b => -Math.abs(b.pos.x + sgn * 3) + (b.brain.slot === 2 ? 2 : 0));
        if (laner) {
          const start = new V3(sgn * 2.5, 1.2, TEAMS[hTeam].spawnZ), end = new V3(fb.x, 1.15, fb.z + (hTeam === 'red' ? -0.9 : 0.9));
          const dur = start.distanceTo(end) / 7.3;
          this.roles.set(laner.id, { type: 'laner', start, end, dur, until: dur + 1.1 });
          this.planText.push(`laning your ${map.sides[fs.side]} break`);
        }
        // 2) crossfire / hold: a bot from the other side holds the break bunker
        const holder = pickBot(b => (this.adapt >= 1 ? 1 : 0.5) * Math.abs(b.pos.x - fb.x) + (st === 'rusher' ? 3 : 0));
        if (holder && (this.adapt >= 1 || st === 'rusher')) {
          this.roles.set(holder.id, { type: 'hold', point: null, bunker: fb, target: h, until: 25 });
          this.known.set(h.id, { pos: new V3(fb.x, 1.2, fb.z), t: Coach.time + 6, bunker: fb, target: h, predicted: true });
          this.planText.push(`cross-firing your ${fb.call}`);
        }
      }
    } else if (st === 'rusher') {
      this.planText.push('holding lanes against your rush');
      bots.slice(0, 2).forEach(b => this.roles.set(b.id, { type: 'hold', until: 12 }));
    }
    if (st === 'camper') this.planText.push('ready to pin and flank you');
    this.campThresh = st === 'camper' ? (this.adapt >= 1 ? 3.5 : 5) : (this.adapt >= 1 ? 5 : 7.5);
  }
  // ---- live adaptation
  update(dt) {
    const bots = this.bots(), en = this.enemies();
    const diff = bots.length + Array.from(Game.ents.values()).filter(e => e.alive && e.team === this.team && !e.brain).length - en.length;
    const morale = bots.length ? bots.reduce((a, b) => a + b.brain.morale, 0) / bots.length : 1;
    this.aggr = clamp(diff / 2, -1, 1) + (morale < 0.5 ? -0.3 : 0);
    if (this.adapt <= 0 || !bots.length) return;
    for (const h of en) {
      if (h.bot) continue;
      const tr = Coach.trackers.get(h.id); if (!tr) continue;
      // rush read: predict the bunker a sprinting player is heading to and pre-aim it
      if (Coach.liveT < 6 && h.rspeed > 6 && !this.rushCalled.has(h.id)) {
        const pp = h.pos.clone().addScaledVector(h.vel, 0.9), pb = nearestBunker(pp.x, pp.z, 3.2);
        if (pb) { this.rushCalled.add(h.id); this.known.set(h.id, { pos: new V3(pb.x, 1.2, pb.z), t: Coach.time, bunker: pb, target: h, predicted: true }); const sp = bots[0]; this.say(sp, `${h.name} running to ${pb.call}!`); }
      }
      // camper: one suppresses, one flanks
      if (tr.stillT > (this.campThresh || 7) && tr.stillBunker && Coach.time - this.pinT > 12 && bots.length >= 2) {
        const B = tr.stillBunker;
        const sup = bots.filter(b => b.brain.state === 'cover').sort((a, b) => a.pos.distanceTo(h.pos) - b.pos.distanceTo(h.pos))[0] || bots[0];
        const sdx = sup.pos.x - B.x, sdz = sup.pos.z - B.z, sa = Math.atan2(sdz, sdx);
        let flank = null, fb = null, fs = 1e9;
        for (const b of bots) {
          if (b === sup) continue;
          for (const c of World.bunkers) {
            const d = Math.hypot(c.x - B.x, c.z - B.z); if (d < 5 || d > 16 || c === B) continue;
            let da = Math.abs(angDiff(sa, Math.atan2(c.z - B.z, c.x - B.x))); if (da < 0.9) continue;
            const ownSide = (this.team === 'red' ? c.z <= 2 : c.z >= -2);
            const s = b.pos.distanceTo(new V3(c.x, 0, c.z)) - da * 2 + (ownSide ? 0 : 6);
            if (s < fs) { fs = s; flank = b; fb = c; }
          }
        }
        this.pinT = Coach.time;
        const k = { pos: h.eye(new V3()), bunker: B, target: h, t: Coach.time };
        this.known.set(h.id, k);
        this.roles.set(sup.id, { type: 'suppress', target: h, bunker: B, until: Coach.liveT + 9 });
        this.say(sup, `${h.name} is camping the ${B.call} — I'll keep him pinned!`);
        if (flank && fb) { this.roles.set(flank.id, { type: 'flank', target: h, bunker: fb, until: Coach.liveT + 15 }); flank.brain.override = fb; flank.brain.state = 'move'; flank.brain.slid = false; setTimeout(() => this.say(flank, `Swinging wide to the ${fb.call}!`), 600); }
        Coach.used.add('suppress + flank on a held bunker');
      }
      // paint check / reload: push the nearest bot
      if (tr.reloading && Coach.time - this.pushT > 7) {
        const pusher = bots.filter(b => b.brain.state === 'cover' && !this.roles.get(b.id)).sort((a, b) => a.pos.distanceTo(h.pos) - b.pos.distanceTo(h.pos))[0];
        if (pusher) { this.pushT = Coach.time; pusher.brain.orderAdvance(); this.say(pusher, `${h.name} is reloading — pushing!`); Coach.used.add('pushes on your reloads'); }
      }
    }
  }
}

const Coach = {
  profiles: {}, teams: {}, trackers: new Map(), time: 0, liveT: 0, used: new Set(), live: false,
  team(t) { return this.teams[t] || null; },
  saved() { try { return JSON.parse(localStorage.getItem('bk_ai_profiles') || '{}'); } catch (e) { return {}; } },
  reset(cfg) {
    this.teams = {}; this.trackers.clear(); this.time = 0; this.liveT = 0; this.used = new Set(); this.live = false; this.profiles = {};
    const d = DIFF[diffKey(cfg.diff)], saved = this.saved();
    for (const t of ['red', 'blue']) this.teams[t] = new TeamAI(t, d);
    for (const e of Game.ents.values()) if (!e.bot) {
      // Adaptive Nightmare remembers you across matches; Pro learns within the match
      this.profiles[e.name] = d.adapt >= 1 && saved[e.name] ? Profile.from(saved[e.name]) : new Profile(e.name);
    }
  },
  roundLive() {
    this.liveT = 0; this.live = true; this.trackers.clear();
    for (const e of Game.ents.values()) if (!e.bot) this.trackers.set(e.id, { t: 0, side: null, brk: null, maxAdv: 0, moveT: 0, slides: 0, wasSl: false, proneT: 0, peekOn: false, peekStart: 0, lastPeekEnd: -1, stillT: 0, stillBunker: null, lastShot: -9, burst: 0, bigBurst: false, reloading: false });
    let msg = null;
    for (const t of ['red', 'blue']) {
      const T = this.teams[t]; T.plan();
      for (const s of T.planText) this.used.add(s);
      if (Game.local && Game.local.team !== t && T.planText.length) msg = `${Game.teamNames[t]} adjusted: ${T.planText.join(', ')}`;
    }
    return msg;
  },
  roundEnd() {
    if (!this.live) return; this.live = false;
    for (const [id, tr] of this.trackers) {
      const e = Game.ents.get(id), p = e && this.profiles[e.name]; if (!p || tr.t < 3) continue;
      p.rounds++; if (tr.side) p.side[tr.side]++; if (tr.brk) p.breakB[tr.brk] = (p.breakB[tr.brk] || 0) + 1;
      p.adv.push(tr.maxAdv); p.moveFrac.push(tr.moveT / Math.max(1, tr.t)); p.slides += tr.slides; p.proneT += tr.proneT;
      if (tr.stillT > 6) p.camps++;
      for (const k of ['adv', 'moveFrac', 'peekDur', 'peekGap', 'bursts']) if (p[k].length > 40) p[k] = p[k].slice(-40);
    }
  },
  matchEnd() {
    this.roundEnd();
    try { const s = this.saved(); for (const [n, p] of Object.entries(this.profiles)) s[n] = p; const keys = Object.keys(s); while (keys.length > 12) delete s[keys.shift()]; localStorage.setItem('bk_ai_profiles', JSON.stringify(s)); } catch (e) { }
    const me = Game.local && this.profiles[Game.local.name];
    return me ? { lines: me.report(World.map), used: Array.from(this.used) } : null;
  },
  onShot(e) {
    const tr = this.trackers.get(e.id); if (!tr) return;
    if (tr.t - tr.lastShot > 0.4) { if (tr.burst > 2) { const p = this.profiles[e.name]; p && p.bursts.push(tr.burst); } tr.burst = 0; }
    tr.burst++; tr.lastShot = tr.t; if (tr.burst >= 14) tr.bigBurst = true; tr.reloading = false;
  },
  onElim(v) {
    for (const e of Game.ents.values()) if (e.brain && e.alive && e.team === v.team) { const d = e.pos.distanceTo(v.pos); e.brain.morale = Math.max(0.1, e.brain.morale - (d < 9 ? 0.22 : 0.08)); }
    for (const T of Object.values(this.teams)) { T.known.delete(v.id); T.roles.delete(v.id); }
  },
  update(dt) {
    this.time += dt;
    if (Game.phase !== 'live') return;
    this.liveT += dt;
    for (const [id, tr] of this.trackers) {
      const h = Game.ents.get(id); if (!h || !h.alive) continue;
      const p = this.profiles[h.name]; tr.t += dt;
      const F = FIELD;
      if (!tr.side && tr.t >= 4.5) tr.side = h.pos.x < -F.hw / 3 ? 'neg' : h.pos.x > F.hw / 3 ? 'pos' : 'mid';
      if (!tr.brk && tr.t > 1.5 && h.rspeed < 1.2) { const b = nearestBunker(h.pos.x, h.pos.z, 1.6); if (b) { const s = b.x < -F.hw / 3 ? 'neg' : b.x > F.hw / 3 ? 'pos' : 'mid'; tr.brk = s + '|' + b.id.split(':')[1]; } }
      const dir = h.team === 'red' ? 1 : -1;
      tr.maxAdv = Math.max(tr.maxAdv, clamp((h.pos.z - TEAMS[h.team].spawnZ) * dir / (2 * F.hl), 0, 1));
      if (h.rspeed > 1.5) tr.moveT += dt;
      if (h.slideT > 0 && !tr.wasSl) tr.slides++; tr.wasSl = h.slideT > 0;
      if (h.prone > 0.5) tr.proneT += dt;
      if (h.rspeed < 0.8) { tr.stillT += dt; if (!tr.stillBunker) tr.stillBunker = nearestBunker(h.pos.x, h.pos.z, 1.5); }
      else { tr.stillT = 0; tr.stillBunker = null; }
      // peeks: leaning out, or standing up from behind a low bunker
      const pk = tr.stillBunker && (Math.abs(h.lean) > 0.5 || (tr.stillBunker.h < 1.5 && h.crouch < 0.35 && h.prone < 0.3));
      if (pk && !tr.peekOn) {
        tr.peekOn = true; tr.peekStart = tr.t; if (tr.lastPeekEnd > 0 && p) p.peekGap.push(tr.t - tr.lastPeekEnd);
        if (p) { if (Math.abs(h.lean) > 0.5) p.peekX[Math.sign(h.lean * rightX(h.yaw)) >= 0 ? 'pos' : 'neg']++; else p.peekX.pop++; }
      } else if (!pk && tr.peekOn) { tr.peekOn = false; tr.lastPeekEnd = tr.t; if (p) p.peekDur.push(tr.t - tr.peekStart); }
      // reload window: local player's actual reload, or a long silence right after a big burst
      const wasR = tr.reloading;
      tr.reloading = (h === Game.local && Game.my.reloadT >= 0) || (tr.bigBurst && tr.t - tr.lastShot > 1.4 && tr.t - tr.lastShot < 3.5);
      if (tr.reloading && !wasR && p) { p.reloads++; tr.bigBurst = false; }
    }
    this.teamT = (this.teamT || 0) - dt;
    if (this.teamT <= 0) { this.teamT = 0.25; for (const T of Object.values(this.teams)) T.update(0.25); } // team tactics at 4 Hz
  },
};
