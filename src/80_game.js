// ============================================================
// 80_game.js — input, camera, HUD, match/round authority, sync
// ============================================================
const Input = {
  keys: new Set(), mdx: 0, mdy: 0, fire: false, firePress: false, aim: false, locked: false, noLock: false,
  crouchPress: false, pronePress: false, leanLPress: false, leanRPress: false, sprintPress: false, jumpPress: false, board: false,
  t: { mx: 0, mz: 0, fire: false, aim: false, crouch: false, prone: false, sprint: false, jump: false, leanL: false, leanR: false, used: false },
  down(c) { return this.keys.has(c); },
};

const _dustP = new V3(), _dustN = new V3(), _sp1 = new V3(), _sp2 = new V3(), _sp3 = new V3();
const Cam = {
  trauma: 0, t: 0, fovK: 1, specT: 0, orbit: 0, bobPh: 0, tilt: 0, land: 0,
  shake(a) { this.trauma = Math.min(1, this.trauma + a); },
  offsets(dt) {
    this.t += dt; this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const k = this.trauma * this.trauma, t = this.t, o = this._o || (this._o = { p: 0, y: 0, r: 0 });
    o.p = k * 0.06 * (Math.sin(t * 37 + 1) * 0.6 + Math.sin(t * 61 + 3) * 0.4);
    o.y = k * 0.06 * (Math.sin(t * 37 + 5) * 0.6 + Math.sin(t * 61 + 15) * 0.4);
    o.r = k * 0.08 * (Math.sin(t * 37 + 9) * 0.6 + Math.sin(t * 61 + 27) * 0.4);
    return o;
  },
};

function toast(text, ms = 1100) {
  const el = $('#toast'); el.textContent = text; el.style.opacity = 1;
  clearTimeout(toast._t); toast._t = setTimeout(() => el.style.opacity = 0, ms);
}

// ---- goggle lens paint: spatter painted only around the lens edges (centre stays readable), fades out over time
const Goggles = {
  level: 0, hold: 0,
  splat(color, amount) {
    const c = $('#splatOverlay'); if (!c || !c.width) return; const g = c.getContext('2d'), w = c.width, h = c.height, m = Math.min(w, h);
    g.save(); g.globalCompositeOperation = 'source-over';
    const col = '#' + new THREE.Color(color).getHexString(), n = Math.round(2 + amount * 6);
    for (let k = 0; k < n; k++) {
      // pick a spot in the outer band of the lens
      const side = Math.random() < 0.2 ? 2 : [0, 1, 3][randi(0, 2)], t = rand(0.08, 0.92), band = rand(0.0, 0.12);
      const x = side === 0 ? w * band : side === 1 ? w * (1 - band) : w * t, y = side === 2 ? h * band : side === 3 ? h * (1 - band) : h * t;
      g.fillStyle = col; g.globalAlpha = rand(0.3, 0.55);
      const r0 = m * rand(0.025, 0.055) * (0.6 + amount);
      for (let i = 0; i < 12; i++) { const a = Math.random() * 6.28, r = rand(0, r0); g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, rand(r0 * 0.3, r0 * 0.75), 0, 6.28); g.fill(); }
      for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28, r = rand(r0, r0 * 3.2); g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, rand(1.5, r0 * 0.14), 0, 6.28); g.fill(); }
      for (let i = 0; i < 3; i++) { const dx = x + rand(-r0, r0), len = rand(r0, r0 * 3); g.fillRect(dx, y, rand(3, 7), len); g.beginPath(); g.arc(dx + 2.5, y + len, 4.5, 0, 6.28); g.fill(); }
    }
    // keep the middle of the goggles clear
    g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1;
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, m * 0.48); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.62, 'rgba(0,0,0,0.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h); g.restore();
    this.level = Math.min(1, this.level + 0.35 + amount * 0.6); this.hold = 1.2 + amount * 1.5; c.style.opacity = this.level;
  },
  update(dt) {
    if (this.level <= 0) return;
    if (this.hold > 0) { this.hold -= dt; return; }
    this.level = Math.max(0, this.level - dt * (Game.local && !Game.local.alive ? 0.05 : 0.22));
    const c = $('#splatOverlay'); c.style.opacity = this.level.toFixed(3);
    if (this.level <= 0) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  },
  clear() { this.level = 0; this.hold = 0; const c = $('#splatOverlay'); if (c) { c.style.opacity = 0; c.getContext('2d').clearRect(0, 0, c.width, c.height); } },
};

const HUD = {
  centerT: 0, hitT: 1, feedItems: [], aliveKey: '', last: {},
  show(v) { $('#hud').classList.toggle('hidden', !v); },
  center(big, small = '', dur = 1.5, color = '') { $('#cBig').textContent = big; $('#cBig').style.color = color; $('#cSmall').textContent = small; this.centerT = dur; },
  hitmark(kill) { const h = $('#hitmark'); h.classList.toggle('kill', !!kill); this.hitT = 0; },
  feed(killer, victim) {
    const tag = e => `<i class="${e.team[0]}">[${esc(Game.teamNames[e.team])}]</i> <span class="${e === Game.local ? 'you' : ''}">${e === Game.local ? 'You' : esc(e.name)}</span>`;
    this.feedItems.unshift({ html: `${tag(killer)} <b>➔</b> ${tag(victim)}`, t: 5, mine: killer === Game.local || victim === Game.local });
    this.feedItems.length = Math.min(this.feedItems.length, 5); this.renderFeed();
  },
  radio(name, text) {
    const el = $('#radio'); if (!el) return; const d = document.createElement('div');
    d.innerHTML = `<b>${esc(name)}</b> ${esc(text)}`; el.prepend(d); while (el.children.length > 4) el.lastChild.remove();
    setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 600); }, 5000); Sfx.radio();
  },
  renderFeed() { $('#feed').innerHTML = this.feedItems.map(f => `<div class="${f.mine ? 'mine' : ''}" style="opacity:${Math.min(1, f.t / 1.2).toFixed(2)}">${f.html}</div>`).join(''); },
  clearOverlay() { Goggles.clear(); },
  setText(id, v) { if (this.last[id] !== v) { this.last[id] = v; document.getElementById(id).textContent = v; } },
  textT: 0,
  update(dt) {
    const G = Game;
    Goggles.update(dt);
    // light per-frame work
    if (this.centerT > 0) { this.centerT -= dt; if (this.centerT <= 0) { $('#cBig').textContent = ''; $('#cSmall').textContent = ''; } }
    if (this.hitT < 0.3) { this.hitT += dt; $('#hitmark').style.opacity = clamp(1 - this.hitT / 0.25, 0, 1).toFixed(2); }
    const m = G.my, e = G.local;
    if (e) {
      const gap = Math.round(5 + m.spread * 650);
      if (gap !== this._gap) { this._gap = gap; const xs = $('#xhair').children; xs[0].style.left = (-gap - 9) + 'px'; xs[1].style.left = gap + 'px'; xs[2].style.top = (-gap - 9) + 'px'; xs[3].style.top = gap + 'px'; }
      const xo = e.alive && G.phase !== 'matchEnd' ? (e.sprinting ? 0.25 : 1) : 0; if (xo !== this._xo) { this._xo = xo; $('#xhair').style.opacity = xo; }
      const rb = m.reloadT >= 0 ? Math.round(m.reloadT * 100) : 0; if (rb !== this._rb) { this._rb = rb; $('#reloadBar i').style.width = rb + '%'; }
    }
    // text + DOM lists at 10 Hz
    this.textT -= dt; if (this.textT > 0) return; this.textT = 0.1;
    this.textUpdate(0.1);
  },
  textUpdate(dt) {
    const G = Game;
    this.setText('hRedName', G.teamNames.red); this.setText('hBlueName', G.teamNames.blue);
    this.setText('hRedScore', String(G.scores.red)); this.setText('hBlueScore', String(G.scores.blue));
    this.setText('hRound', G.cfg.practice ? 'PRACTICE' : 'ROUND ' + G.round);
    const tv = G.phase === 'countdown' ? G.cfg.roundTime : G.timer; this.setText('hTimer', fmtTime(tv));
    $('#hTimer').classList.toggle('low', G.phase === 'live' && G.timer <= 10);
    // alive dots
    const ents = Array.from(G.ents.values());
    const key = ents.map(e => e.team[0] + (e.alive ? 1 : 0) + (e === G.local ? 'm' : '')).join('');
    if (key !== this.aliveKey) {
      this.aliveKey = key;
      for (const t of ['red', 'blue']) document.getElementById(t === 'red' ? 'aliveRed' : 'aliveBlue').innerHTML = ents.filter(e => e.team === t).map(e => `<i class="${e.alive ? 'on' : ''} ${e === G.local ? 'me' : ''}"></i>`).join('');
    }
    // killfeed: fade the oldest out, then drop them
    if (this.feedItems.length) { for (const f of this.feedItems) f.t -= dt; this.feedItems = this.feedItems.filter(f => f.t > 0); this.renderFeed(); }
    // ammo + crosshair
    const m = G.my, e = G.local;
    if (e) {
      this.setText('aHopper', String(m.hopper)); $('#aHopper').classList.toggle('low', m.hopper < 30);
      this.setText('aPods', '▮'.repeat(m.pods) + '▯'.repeat(Math.max(0, PODS_START - m.pods)) + ` ${m.pods}×${POD_SIZE}`);
      this.setText('aMode', (m.reloadT >= 0 ? 'POURING POD' : Settings.data.fireMode.toUpperCase()) + ' · ' + (e.hand < 0 ? 'LEFT' : 'RIGHT') + ' HAND');
      $('#aHopper').classList.toggle('empty', m.hopper === 0);
    }
    if (Input.board) this.renderBoard();
    $('#board').classList.toggle('hidden', !Input.board);
  },
  renderBoard() {
    const ents = Array.from(Game.ents.values()).sort((a, b) => (a.team > b.team ? -1 : a.team < b.team ? 1 : 0) || b.stats.elims - a.stats.elims);
    const rows = ents.map(e => `<tr class="${e.team} ${e.alive ? '' : 'out'} ${e === Game.local ? 'me' : ''}"><td>${esc(e.name)}${e.bot ? ' <small style="color:var(--mute)">BOT</small>' : ''}</td><td>${e.stats.elims}</td><td>${e.stats.outs}</td><td>${e.stats.shots}</td><td>${e.stats.shots ? Math.round(100 * e.stats.hits / e.stats.shots) : 0}%</td></tr>`).join('');
    const html = `<table class="sb"><tr><th>Player</th><th>Elims</th><th>Outs</th><th>Shots</th><th>Acc</th></tr>${rows}</table>`;
    if (this._board !== html) { this._board = html; $('#board').innerHTML = html; }
  },
};

// ---------------- the match ----------------
const Game = {
  active: false, mode: null, cfg: null, ents: new Map(), local: null, phase: 'idle', phaseT: 0, timer: 0, round: 0,
  scores: { red: 0, blue: 0 }, teamNames: { red: 'RED', blue: 'BLUE' }, paused: false, online: false, isHost: true,
  specIdx: 0, respawnQ: [], stTimer: 0, onEnd: null, lastWinner: null, endInfo: null, tickSec: -1,
  my: { hopper: HOPPER_MAX, pods: PODS_START, reloadT: -1, cd: 0, spread: 0, sprintBlock: 0 },
  stance: { crouch: false, prone: false, lean: 0, level: 0 },
  all: [], aliveList: [], aliveBy: { red: [], blue: [] },
  // per-frame entity lists rebuilt in place (no garbage)
  refreshLists() {
    const A = this.all, L = this.aliveList, R = this.aliveBy.red, B = this.aliveBy.blue; A.length = L.length = R.length = B.length = 0;
    for (const e of this.ents.values()) { A.push(e); if (e.alive) { L.push(e); (e.team === 'red' ? R : B).push(e); } }
  },
  peerId() { return this.online ? Net.me.id : 'local'; },
  myId() { return this.local ? this.local.id : null; },
  isMine(e) { return e.owner === this.peerId(); },

  start(cfg, roster) {
    this.stop();
    this.cfg = cfg; this.mode = cfg.mode; this.online = cfg.mode === 'mp';
    this.isHost = !this.online || Net.isHost();
    this.teamNames = Object.assign({ red: 'RED', blue: 'BLUE' }, cfg.teamNames || {});
    loadMap(cfg.map || World.mapId || 'classic');
    this.scores = { red: 0, blue: 0 }; this.round = 0; this.phase = 'waiting'; this.respawnQ = [];
    const myTeam = (roster.find(r => r.id === cfg.myId) || {}).team;
    const slots = { red: 0, blue: 0 };
    for (const r of roster) {
      const e = new Ent({ id: r.id, name: r.name, team: r.team, bot: !!r.bot, owner: r.owner });
      e.slot = slots[r.team]++;
      if (r.id !== cfg.myId) e.avatar = new Avatar(r.team, r.name, myTeam && r.team === myTeam);
      if (r.bot && this.isMine(e)) e.brain = new Brain(e, e.slot, cfg.diff || 'normal');
      this.ents.set(e.id, e);
    }
    this.local = this.ents.get(cfg.myId) || null;
    if (this.isHost) Coach.reset(cfg);
    if (this.local) {
      const L = this.local;
      L.onLand = v => { VM.s.land = Math.min(1, v / 7); Cam.land = Math.min(0.13, v / 45); Cam.shake(0.05); Sfx.step(null, true); };
      L.onSlide = () => { Cam.shake(0.1); };
      VM.setTeam(L.team); VM.hand = 1; VM.s.swapTarget = 1; VM.s.swapDir = 0; VM.s.swap = 0; if (VM.handRoot) VM.handRoot.scale.x = 1;
      $('#pName').textContent = L.name + ' · ' + this.teamNames[L.team];
      $('#pinfo').classList.remove('gone'); clearTimeout(this._hintT); this._hintT = setTimeout(() => $('#pinfo').classList.add('gone'), 9000);
    }
    Splats.clear(); Balls.clear(); Particles.clear(); HUD.feedItems = []; HUD.renderFeed(); HUD.clearOverlay(); HUD.aliveKey = ''; if ($('#radio')) $('#radio').innerHTML = '';
    Sfx.muted = cfg.mode === 'demo';
    this.active = true; this.paused = false;
    if (this.isHost) Auth.startRound(1);
  },
  stop() {
    for (const e of this.ents.values()) if (e.avatar) e.avatar.dispose();
    this.ents.clear(); this.local = null; this.active = false; this.phase = 'idle';
    Balls.clear(); Particles.clear(); HUD.clearOverlay(); $('#spec').textContent = '';
  },
  emit(type, data) {
    const m = Object.assign({ t: type }, data);
    this.apply(m);
    if (this.online) Net.send(m);
  },
  onNet(m, from) {
    if (m.t === 'match') { if (from === Net.hostId) UI.joinMatch(m); return; }
    if (!this.active || this.mode !== 'mp') return;
    const authTypes = ['round', 'elim', 'roundEnd', 'matchEnd', 'respawn', 'own'];
    if (authTypes.includes(m.t) && from !== Net.hostId) return;
    if (m.t === 'hitReq') { if (this.isHost) Auth.handleHit(m.s, m.v); return; }
    this.apply(m);
  },
  // a player we had given up on is back (a long map load can stall their heartbeat):
  // the host hands their own body back instead of leaving them watching a bot play it
  onPeerBack(id) {
    if (!this.active || this.mode !== 'mp' || !this.isHost) return;
    const e = this.ents.get(id);
    if (e && e.owner !== id) this.emit('own', { id, owner: id });
  },
  // a player dropped: the (possibly newly elected) host hands their entity — and, after host migration, every orphaned bot — to the AI
  onPeerLeft(id, wasHost, p) {
    if (!this.active || this.mode !== 'mp') return;
    this.isHost = Net.isHost();
    if (!this.isHost) return;
    for (const e of this.ents.values()) {
      if (e.owner === Net.me.id) continue;
      if (e.owner === id || !Net.peers.has(e.owner)) this.emit('own', { id: e.id, owner: Net.me.id });
    }
    toast(wasHost ? 'Host left — you are hosting now, bots took over' : ((p && p.name) || 'A player') + ' left — a bot took over', 3000);
  },
  // the whole connection dropped: keep playing this match offline against bots
  goOffline() {
    if (!this.active || this.mode !== 'mp') return;
    this.online = false; this.mode = 'quick'; this.isHost = true; Game.lastQuick = { practice: false };
    for (const e of this.ents.values()) {
      e.owner = 'local';
      if (e !== this.local && !e.brain) { e.bot = true; e.brain = new Brain(e, e.slot, this.cfg.diff || 'normal'); e.snaps = []; }
    }
    if (this.phase === 'between') { this.phase = 'roundEnd'; this.phaseT = 0; }
    toast('Connection lost — finishing this match against bots', 3500);
  },
  callout(team, name, text) {
    if (this.mode === 'demo') return;
    if (this.local && this.local.team === team) HUD.radio(name, text);
    if (this.online && this.isHost) Net.send({ t: 'callout', team, n: name, x: text });
  },
  sendFire(e, o, d) {
    if (!this.online) return;
    Net.send({ t: 'fire', id: e.id, o: [+o.x.toFixed(3), +o.y.toFixed(3), +o.z.toFixed(3)], d: [+d.x.toFixed(4), +d.y.toFixed(4), +d.z.toFixed(4)] });
  },
  reportHit(sId, vId) {
    if (this.local && sId === this.local.id) { HUD.hitmark(false); Sfx.hit(); }
    if (this.isHost) Auth.handleHit(sId, vId); else Net.send({ t: 'hitReq', s: sId, v: vId });
  },
  placeEnt(e, x, z, yaw) {
    e.pos.set(x, 0, z); e.vel.set(0, 0, 0); e.yaw = yaw; e.pitch = 0; e.crouch = 0; e.prone = 0; e.lean = 0; e.slideT = 0;
    if (e === this.local) Object.assign(this.stance, { crouch: false, prone: false, lean: 0, level: 0 }); e.snaps = []; e.alive = true; e.outT = 0;
    if (e.avatar) { e.avatar.root.visible = true; e.avatar.clearSplats(); }
    if (e.brain) e.brain.reset();
  },
  apply(m) {
    switch (m.t) {
      case 'round': {
        this.round = m.round; this.scores = m.scores; this.phase = 'countdown'; this.phaseT = 3; this.timer = this.cfg.roundTime; this.tickSec = -1; this._ended = false;
        for (const e of this.ents.values()) { const s = m.spawns[e.id]; if (s) this.placeEnt(e, s[0], s[1], s[2]); }
        Balls.clear(); Splats.clear(); Particles.clear();
        Object.assign(this.my, { hopper: HOPPER_MAX, pods: PODS_START, reloadT: -1, cd: 0 });
        HUD.clearOverlay(); $('#spec').textContent = ''; this.deathT = 0;
        if (this.mode !== 'demo') HUD.center(this.cfg.practice ? 'PRACTICE' : 'ROUND ' + this.round, 'Get ready…', 1.2);
        break;
      }
      case 'elim': {
        const v = this.ents.get(m.v), s = this.ents.get(m.s);
        if (!v || !v.alive) return;
        v.alive = false; v.outT = 0; v.stats.outs++; v.vel.set(0, 0, 0);
        if (this.isHost) Coach.onElim(v);
        if (s) { s.stats.elims++; s.stats.hits++; HUD.feed(s, v); if (this.cfg.practice) this.scores[s.team]++; }
        if (this.mode !== 'demo') Sfx.whistle();
        if (v === this.local) {
          Cam.shake(0.75); Sfx.out(); Goggles.splat(TEAMS[other(v.team)].paint, 0.85);
          HUD.center('ELIMINATED', s ? 'by ' + s.name : (m.dc ? 'disconnected' : ''), 2.2, 'var(--red)');
          this.specIdx = 0; this.my.reloadT = -1; this.killer = s || null; this.deathT = 0; this._specTxt = '';
        }
        if (s && s === this.local) { HUD.hitmark(true); Sfx.elim(); toast('ELIMINATED ' + v.name.toUpperCase()); }
        if (this.isHost && this.cfg.practice) this.respawnQ.push({ id: v.id, t: 3 });
        break;
      }
      case 'respawn': {
        const e = this.ents.get(m.id); if (!e) return;
        this.placeEnt(e, m.x, m.z, m.yaw);
        if (e === this.local) { HUD.clearOverlay(); $('#spec').textContent = ''; Object.assign(this.my, { hopper: HOPPER_MAX, pods: PODS_START, reloadT: -1 }); HUD.center('BACK IN', '', 0.8); }
        break;
      }
      case 'roundEnd': {
        this.phase = 'roundEnd'; this.phaseT = 4.5; this.scores = m.scores; this.lastWinner = m.winner;
        if (this.isHost) Coach.roundEnd();
        if (this.mode === 'demo') break;
        Sfx.buzzer();
        const w = m.winner;
        const why = m.reason === 'time' ? 'Time — more players standing' : m.reason === 'elim' ? 'Opponents eliminated' : 'Draw';
        HUD.center(w ? this.teamNames[w].toUpperCase() + ' WIN' : 'DRAW', why, 4, w ? TEAMS[w].ui : '');
        break;
      }
      case 'matchEnd': {
        this.phase = 'matchEnd'; this.phaseT = 2.6; this.scores = m.scores; this.endInfo = { winner: m.winner };
        if (this.mode === 'demo') break;
        Sfx.horn();
        HUD.center(m.winner ? this.teamNames[m.winner].toUpperCase() : 'DRAW', 'MATCH OVER', 3, m.winner ? TEAMS[m.winner].ui : '');
        break;
      }
      case 'callout': if (this.local && this.local.team === m.team) HUD.radio(m.n, m.x); break;
      case 'own': {
        const e = this.ents.get(m.id); if (!e) return;
        e.owner = m.owner; e.snaps = [];
        if (this.isMine(e) && e !== this.local) { e.bot = true; if (!e.brain) e.brain = new Brain(e, e.slot, this.cfg.diff || 'normal'); }
        else if (!this.isMine(e)) { e.brain = null; e.bot = false; } // handed back to its player
        break;
      }
      case 'st': {
        const now = performance.now();
        for (const a of m.e) {
          const e = this.ents.get(a[0]); if (!e || this.isMine(e)) continue;
          e.snaps.push({ t: now, x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5], crouch: a[6], lean: a[7], prone: a[8] || 0, sl: a[9] || 0, hand: a[10] || 1 });
          if (e.snaps.length > 24) e.snaps.shift();
        }
        break;
      }
      case 'fire': {
        const e = this.ents.get(m.id); if (!e || this.isMine(e)) return;
        const o = new V3(m.o[0], m.o[1], m.o[2]), d = new V3(m.d[0], m.d[1], m.d[2]);
        Balls.fire(e, o, d, false); Sfx.pop(o, false); e.stats.shots++; if (e.avatar) e.avatar.fire();
        if (this.isHost && !e.bot) Coach.onShot(e);
        break;
      }
    }
  },

  // ---------------- per-frame ----------------
  update(dt) {
    if (!this.active) return;
    const sim = !(this.paused && !this.online);
    const now = performance.now();
    if (sim) {
      this.phaseT -= dt;
      if (this.phase === 'countdown') {
        const sec = Math.ceil(this.phaseT);
        if (sec !== this.tickSec && sec > 0) { this.tickSec = sec; if (this.mode !== 'demo') { HUD.center(String(sec), this.cfg.practice ? 'PRACTICE' : 'ROUND ' + this.round, 0.9); Sfx.tick(false); } }
        if (this.phaseT <= 0) {
          this.phase = 'live'; const read = this.isHost ? Coach.roundLive() : null;
          if (this.mode !== 'demo') { HUD.center('GO!', read || '', read ? 2.6 : 0.7, 'var(--paint)'); Sfx.horn(); }
        }
      } else if (this.phase === 'live') {
        const prev = Math.ceil(this.timer); this.timer -= dt; const cur = Math.ceil(this.timer);
        if (cur !== prev && cur <= 10 && cur > 0 && this.mode !== 'demo') Sfx.tick(cur <= 3);
      } else if (this.phase === 'matchEnd' && this.phaseT <= 0 && !this._ended) {
        this._ended = true; this.finishMatch();
      }
      this.updateLocal(dt);
      // bots this client owns
      this.refreshLists();
      const all = this.all;
      for (let i = 0; i < all.length; i++) {
        const e = all[i]; if (!e.brain) continue;
        const inp = e.brain.update(dt, this.aliveBy[other(e.team)], this.aliveBy[e.team]);
        if (e.alive) stepMove(e, inp, dt);
      }
      // remote interpolation
      for (let i = 0; i < all.length; i++) if (!this.isMine(all[i])) this.interp(all[i], now);
      this.refreshLists();
      separateEnts(this.aliveList, this._isMine || (this._isMine = e => this.isMine(e)));
      Balls.update(dt); Particles.update(dt);
      if (this.isHost) { Coach.update(dt); Auth.update(dt); }
      if (this.online) { this.stTimer -= dt; if (this.stTimer <= 0) { this.stTimer = 1 / 15; this.sendState(); } }
    }
    // slide dust + scrape for everyone
    for (const e of this.ents.values()) {
      if (e.slideT > 0 && e.alive) {
        if (!e._sl) { e._sl = true; Sfx.slide(e.pos, e === this.local); }
        if (sim && Math.random() < 0.8) { const p = _dustP.copy(e.pos); p.y = 0.05; p.x += rand(-0.2, 0.2); p.z += rand(-0.2, 0.2); Particles.burst(p, _dustN.set(-e.vel.x * 0.08, 0.9, -e.vel.z * 0.08).normalize(), Math.random() < 0.5 ? 0xb9caa3 : 0xd8cfb0, 2, 1.6); }
      } else e._sl = false;
    }
    // avatars, footsteps
    for (const e of this.ents.values()) {
      if (!e.avatar) continue;
      if (!e.alive) { e.outT += dt; if (e.outT > 2.6) e.avatar.root.visible = false; }
      e.avatar.update(e, dt, e.rspeed);
      if (e.alive && e.onGround !== false && e.rspeed > 3 && e.crouch < 0.5) { e.stepAcc += e.rspeed * dt; if (e.stepAcc > 2.3) { e.stepAcc = 0; if (R.camera.position.distanceToSquared(e.pos) < 400) Sfx.step(e.pos, false); } }
    }
    this.updateCamera(dt);
    Balls.render();
    if (this.mode !== 'demo') HUD.update(dt);
  },
  sendState() {
    const arr = [];
    for (const e of this.ents.values()) if (this.isMine(e)) arr.push([e.id, +e.pos.x.toFixed(2), +e.pos.y.toFixed(2), +e.pos.z.toFixed(2), +e.yaw.toFixed(3), +e.pitch.toFixed(3), +e.crouch.toFixed(2), +e.lean.toFixed(2), +e.prone.toFixed(2), e.slideT > 0 ? 1 : 0, e.hand]);
    if (arr.length) Net.send({ t: 'st', e: arr });
  },
  interp(e, now) {
    const S = e.snaps; if (!S.length) return;
    const rt = now - 110, L = S[S.length - 1];
    if (S.length > 1) { const p = S[S.length - 2], dt = Math.max(0.016, (L.t - p.t) / 1000); e.vel.set((L.x - p.x) / dt, 0, (L.z - p.z) / dt); }
    if (rt >= L.t) { // late packet: dead-reckon forward a little (prediction), then hold
      const ex = Math.min(0.15, (rt - L.t) / 1000);
      e.pos.set(L.x + e.vel.x * ex, L.y, L.z + e.vel.z * ex); e.yaw = L.yaw; e.pitch = L.pitch; e.crouch = L.crouch; e.lean = L.lean; e.prone = L.prone;
    } else {
      let a = S[0], b = L;
      for (let i = 0; i < S.length - 1; i++) if (S[i].t <= rt && S[i + 1].t >= rt) { a = S[i]; b = S[i + 1]; break; }
      const k = b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1;
      e.pos.set(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
      e.yaw = a.yaw + angDiff(a.yaw, b.yaw) * k; e.pitch = lerp(a.pitch, b.pitch, k); e.crouch = lerp(a.crouch, b.crouch, k); e.lean = lerp(a.lean, b.lean, k); e.prone = lerp(a.prone, b.prone, k);
    }
    e.slideT = L.sl ? 0.1 : 0; e.hand = L.hand;
    e.rspeed = damp(e.rspeed, Math.hypot(e.vel.x, e.vel.z), 10, 1 / 60);
    updateLeanScale(e);
  },

  // ---------------- local player ----------------
  updateLocal(dt) {
    const e = this.local; if (!e) return;
    const m = this.my, T = Input.t, sens = Settings.data.sens * 0.0022 * (Input.aim || T.aim ? 0.72 : 1);
    if (e.alive && !this.paused) {
      e.yaw -= Input.mdx * sens; e.pitch -= Input.mdy * sens * (Settings.data.invertY ? -1 : 1);
      e.pitch = clamp(e.pitch, -1.45, 1.45);
    }
    VM._dx = Input.mdx; VM._dy = Input.mdy; Input.mdx = 0; Input.mdy = 0;
    if (!e.alive) { Input.firePress = false; return; }
    const canAct = this.phase === 'live' || this.phase === 'roundEnd';
    const K = c => !this.paused && Input.down(c);
    let fw = (K('KeyW') || K('ArrowUp') ? 1 : 0) - (K('KeyS') || K('ArrowDown') ? 1 : 0);
    let st = (K('KeyD') || K('ArrowRight') ? 1 : 0) - (K('KeyA') || K('ArrowLeft') ? 1 : 0);
    if (T.used) { fw += -T.mz; st += T.mx; }
    let wx = fwdX(e.yaw) * fw + rightX(e.yaw) * st, wz = fwdZ(e.yaw) * fw + rightZ(e.yaw) * st;
    const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }
    // ---- stances: hold or toggle per Settings (crouch C/Ctrl, prone Z, lean Q/E)
    const D = Settings.data, S = this.stance;
    if (Input.sprintPress) { S.crouch = false; S.prone = false; }
    if (Input.crouchPress) { if (D.crouchMode === 'toggle') S.crouch = !S.crouch; S.prone = false; T.prone = false; }
    if (Input.pronePress && D.proneMode === 'toggle') { S.prone = !S.prone; if (S.prone) S.crouch = false; }
    if (D.leanMode === 'toggle') { if (Input.leanLPress) S.lean = S.lean === -1 ? 0 : -1; if (Input.leanRPress) S.lean = S.lean === 1 ? 0 : 1; }
    let jump = K('Space') || T.jump;
    if (Input.jumpPress && (S.crouch || S.prone || T.crouch || T.prone)) { S.crouch = S.prone = false; T.crouch = T.prone = false; jump = false; UI.syncTouch(); }
    const proneHeld = (D.proneMode === 'hold' ? K('KeyZ') : S.prone) || T.prone;
    const crouchHeld = !proneHeld && ((D.crouchMode === 'hold' ? (K('KeyC') || K('ControlLeft') || K('ControlRight')) : S.crouch) || T.crouch);
    const ads = Input.aim || T.aim;
    const lean = proneHeld ? 0 : clamp((D.leanMode === 'hold' ? (K('KeyE') ? 1 : 0) - (K('KeyQ') ? 1 : 0) : S.lean) + (T.leanR ? 1 : 0) - (T.leanL ? 1 : 0), -1, 1);
    m.sprintBlock = Math.max(0, m.sprintBlock - dt);
    const sprint = (K('ShiftLeft') || K('ShiftRight') || T.sprint) && fw > 0 && !ads && !crouchHeld && !proneHeld && e.prone < 0.3 && m.sprintBlock <= 0 && m.reloadT < 0 && !lean;
    e.sprinting = sprint && e.rspeed > 4;
    let speed = sprint ? MOVE.sprint : proneHeld || e.prone > 0.4 ? MOVE.prone : crouchHeld ? MOVE.crouch : ads ? MOVE.ads : MOVE.walk;
    if (lean) speed = Math.min(speed, MOVE.lean);
    const slide = Input.crouchPress && e.rspeed > 5.4;
    Input.crouchPress = Input.pronePress = Input.leanLPress = Input.leanRPress = Input.sprintPress = Input.jumpPress = false;
    const inp = canAct ? { wx: wl > 0 ? wx : 0, wz: wl > 0 ? wz : 0, speed: wl > 0 ? speed : 0, jump, crouch: crouchHeld, prone: proneHeld, slide, lean } : { wx: 0, wz: 0, speed: 0, jump: false, crouch: false, prone: false, slide: false, lean: 0 };
    stepMove(e, inp, dt);
    const level = proneHeld ? 2 : (crouchHeld || e.slideT > 0) ? 1 : 0;
    if (level !== S.level && canAct) { if (!(e.slideT > 0 && level === 1)) Sfx.stance(level > S.level); S.level = level; }
    if (e.onGround && e.rspeed > 2.5 && e.crouch < 0.5) { e.stepAcc += e.rspeed * dt; if (e.stepAcc > (sprint ? 2.6 : 2.0)) { e.stepAcc = 0; Sfx.step(null, true); } }
    if (e.prone > 0.6 && e.rspeed > 0.6) { e.stepAcc += e.rspeed * dt; if (e.stepAcc > 0.9) { e.stepAcc = 0; Sfx.stance(true); } }
    // reload
    if (m.reloadT >= 0) { m.reloadT += dt / 1.15; if (m.reloadT >= 1) { m.hopper = Math.min(HOPPER_MAX, m.hopper + POD_SIZE); m.pods--; m.reloadT = -1; } }
    // spread
    const sp = e.rspeed;
    m.spread = (ads ? 0.003 : 0.0065) + clamp(sp - 2, 0, 8) * 0.0022 + (e.onGround ? 0 : 0.03) + (e.slideT > 0 ? 0.015 : 0);
    // fire
    m.cd -= dt;
    const auto = Settings.data.fireMode === 'auto';
    const want = (auto ? (Input.fire || T.fire) : Input.firePress) && !this.paused;
    Input.firePress = false;
    if (want && canAct && m.cd <= 0 && m.reloadT < 0) {
      if (m.hopper <= 0) { Sfx.dry(); m.cd = 0.25; if (m.pods > 0) this.startReload(); else toast('Out of paint!'); }
      else {
        m.hopper--; m.cd = auto ? 1 / 12.5 : 1 / 15; m.sprintBlock = 0.35;
        R.camera.updateMatrixWorld(); const mw = VM.muzzle.getWorldPosition(new V3()); R.camera.localToWorld(mw);
        shootFrom(e, m.spread, mw); VM.kick(); Cam.shake(0.035);
        if (m.hopper === 0 && m.pods > 0) toast('Hopper empty — R to reload');
      }
    }
  },
  startReload() {
    const m = this.my; if (m.reloadT >= 0 || m.pods <= 0 || m.hopper >= HOPPER_MAX || !this.local || !this.local.alive) return;
    m.reloadT = 0; Sfx.reload();
  },

  // ---------------- camera ----------------
  updateCamera(dt) {
    const cam = R.camera, e = this.local, sh = Cam.offsets(dt);
    let target = R.hfov;
    if (this.mode === 'demo' || !e) {
      Cam.orbit += dt * 0.05; const a = Cam.orbit;
      cam.position.set(Math.sin(a) * 27, 7.5 + Math.sin(a * 0.7) * 1.5, Math.cos(a) * 27);
      cam.lookAt(0, 0.6, 0); this.vmVisible = false;
    } else if (e.alive) {
      e.eye(cam.position);
      // camera bob, strafe tilt, landing dip
      const bobAmp = e.onGround && e.slideT <= 0 ? clamp(e.rspeed / 5.2, 0, 1.5) * (e.sprinting ? 0.03 : 0.018) * (1 - e.prone * 0.6) : 0;
      Cam.bobPh += dt * e.rspeed * 1.85;
      const lat = e.vel.x * rightX(e.yaw) + e.vel.z * rightZ(e.yaw);
      Cam.tilt = damp(Cam.tilt, clamp(-lat * 0.004, -0.03, 0.03), 8, dt);
      Cam.land = damp(Cam.land, 0, 7, dt);
      cam.position.y += Math.abs(Math.sin(Cam.bobPh)) * bobAmp - bobAmp * 0.5 - Cam.land;
      cam.position.x += Math.cos(Cam.bobPh) * bobAmp * 0.4 * rightX(e.yaw); cam.position.z += Math.cos(Cam.bobPh) * bobAmp * 0.4 * rightZ(e.yaw);
      Cam.slideRoll = damp(Cam.slideRoll || 0, e.slideT > 0 ? 0.09 : 0, 10, dt);
      cam.rotation.set(e.pitch + sh.p - Cam.slideRoll * 0.3, e.yaw + sh.y, -e.lean * e.leanScale * 0.16 + sh.r + Cam.tilt + Cam.slideRoll + e.prone * 0.02, 'YXZ');
      if (Input.aim || Input.t.aim) target *= 0.8; else if (e.sprinting) target *= 1.06;
      this.vmVisible = true;
      VM.update(dt, { speed: e.rspeed, onGround: e.onGround, sprint: e.sprinting, crouch: e.crouch, ads: Input.aim || Input.t.aim, dx: VM._dx || 0, dy: VM._dy || 0, reloadT: this.my.reloadT, lean: e.lean * e.leanScale, strafe: lat / 5, prone: e.prone, slide: e.slideT > 0 });
    } else {
      // eliminated: short death cam on the shooter, then an over-the-shoulder spectator on survivors
      this.vmVisible = false; this.deathT = (this.deathT || 0) + dt;
      const pool = this.specPool();
      if (this.deathT < 1.4 && this.killer && this.killer.alive) {
        const k = this.killer.eye(_sp1); cam.position.y = damp(cam.position.y, e.pos.y + 1.9, 3, dt);
        const q0 = cam.quaternion.clone(); cam.lookAt(k); const q1 = cam.quaternion.clone(); cam.quaternion.copy(q0).slerp(q1, 1 - Math.exp(-dt * 6));
        if (this.phase !== 'matchEnd') this.setSpec(`ELIMINATED BY ${this.killer.name.toUpperCase()}`);
      } else if (pool.length) {
        const t = pool[((this.specIdx % pool.length) + pool.length) % pool.length], eye = t.eye(_sp1);
        const rx = rightX(t.yaw), rz = rightZ(t.yaw), bx = Math.sin(t.yaw), bz = Math.cos(t.yaw);
        const want = _sp2.set(eye.x + bx * 2.3 + rx * 0.65, eye.y + 0.55, eye.z + bz * 2.3 + rz * 0.65);
        // pull the camera in if a bunker is between the player and the shoulder spot
        _sp3.subVectors(want, eye); const L = _sp3.length(); _sp3.divideScalar(L);
        const hit = rayWorld(eye, _sp3, L); if (hit && hit.kind === 'bunker') want.copy(eye).addScaledVector(_sp3, Math.max(0.4, hit.dist - 0.25));
        cam.position.lerp(want, 1 - Math.exp(-dt * (this.specJump ? 3 : 9))); if (cam.position.distanceTo(want) < 0.3) this.specJump = false;
        cam.lookAt(_sp3.set(eye.x - bx * 8, eye.y - 0.1 + Math.sin(t.pitch) * 4, eye.z - bz * 8));
        if (this.phase !== 'matchEnd') this.setSpec(`SPECTATING: ${t.name.toUpperCase()}${t.team === e.team ? '' : ' (opponent)'}${pool.length > 1 ? `  ·  ◀ A / D ▶ or click (${(((this.specIdx % pool.length) + pool.length) % pool.length) + 1}/${pool.length})` : ''}`);
      } else { cam.position.lerp(_sp1.set(0, 14, -30), 1 - Math.exp(-dt * 2)); cam.lookAt(0, 0, 0); }
      cam.rotation.z += sh.r;
    }
    if (Math.abs(target - Cam.fovCur) > 0.01 || !Cam.fovCur) {
      Cam.fovCur = Cam.fovCur ? damp(Cam.fovCur, target, 12, dt) : target;
      cam.fov = clamp(hToV(Cam.fovCur, cam.aspect), 30, 110); cam.updateProjectionMatrix();
    }
    R.sky.position.copy(cam.position); R.sky.material.uniforms.uTime.value += dt;
    Sfx.listener(cam);
  },

  specPool() {
    const out = this._spec || (this._spec = []); out.length = 0; const me = this.local;
    for (const e of this.aliveList) if (me && e.team === me.team) out.push(e);
    if (!out.length) for (const e of this.aliveList) out.push(e);
    return out;
  },
  cycleSpec(d) { if (this.local && !this.local.alive) { this.specIdx += d; this.specJump = true; this.deathT = Math.max(this.deathT || 0, 1.4); Sfx.ui(); } },
  setSpec(t) { if (this._specTxt !== t) { this._specTxt = t; $('#spec').textContent = t; } },
  switchHand() { const e = this.local; if (e) this.setHand(-e.hand); },
  // h: -1 left hand, +1 right. Leaning calls this so the marker ends up on the same
  // side as the peek, which is what keeps the body tucked behind the bunker.
  setHand(h) {
    const e = this.local; if (!e || !e.alive || e.hand === h) return;
    e.hand = h; VM.switchHand(h); Sfx.stance(false); toast(h < 0 ? 'LEFT HAND' : 'RIGHT HAND', 700);
  },
  finishMatch() {
    const info = {
      mode: this.mode, winner: this.endInfo ? this.endInfo.winner : null, scores: { ...this.scores }, teamNames: { ...this.teamNames },
      players: Array.from(this.ents.values()).map(e => ({ id: e.id, name: e.name, team: e.team, bot: e.bot, me: e === this.local, ...e.stats })),
      myTeam: this.local ? this.local.team : null, map: World.mapId, diff: this.cfg.diff,
      report: this.isHost && this.mode !== 'demo' ? Coach.matchEnd() : null,
    };
    if (this.mode === 'demo') { this.start(this.cfg, Array.from(this.ents.values()).map(e => ({ id: e.id, name: e.name, team: e.team, bot: true, owner: 'local' }))); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.onEnd) this.onEnd(info);
    UI.showSummary(info);
  },
};

// ---------------- host authority ----------------
const Auth = {
  startRound(n) {
    const spawns = {};
    for (const t of ['red', 'blue']) {
      const list = Array.from(Game.ents.values()).filter(e => e.team === t), k = list.length;
      list.forEach((e, i) => { spawns[e.id] = [+((i - (k - 1) / 2) * 2.3).toFixed(2), TEAMS[t].spawnZ, t === 'red' ? Math.PI : 0]; });
    }
    Game._ended = false;
    Game.emit('round', { round: n, scores: Game.scores, spawns });
  },
  handleHit(sId, vId, dc) {
    if (Game.phase !== 'live') return;
    const v = Game.ents.get(vId); if (!v || !v.alive) return;
    Game.emit('elim', { s: sId, v: vId, dc: !!dc });
  },
  update(dt) {
    const G = Game;
    if (G.phase === 'live') {
      if (G.cfg.practice) {
        for (const r of G.respawnQ) r.t -= dt;
        while (G.respawnQ.length && G.respawnQ[0].t <= 0) {
          const r = G.respawnQ.shift(), e = G.ents.get(r.id); if (!e) continue;
          G.emit('respawn', { id: e.id, x: +rand(-5, 5).toFixed(2), z: TEAMS[e.team].spawnZ, yaw: e.team === 'red' ? Math.PI : 0 });
        }
        if (G.timer <= 0) this.endMatch(G.scores.red === G.scores.blue ? null : G.scores.red > G.scores.blue ? 'red' : 'blue');
        return;
      }
      let r = 0, b = 0; for (const e of G.ents.values()) if (e.alive) e.team === 'red' ? r++ : b++;
      if (r === 0 || b === 0) this.endRound(r === b ? null : r > 0 ? 'red' : 'blue', 'elim');
      else if (G.timer <= 0) this.endRound(r === b ? null : r > b ? 'red' : 'blue', 'time');
    } else if (G.phase === 'roundEnd' && G.phaseT <= 0) {
      G.phase = 'between';
      const need = G.cfg.roundsToWin, s = G.scores, maxR = need * 2 + 3;
      if (s.red >= need || s.blue >= need || G.round >= maxR) {
        let w = s.red === s.blue ? null : s.red > s.blue ? 'red' : 'blue';
        if (!w) { let er = 0, eb = 0; for (const e of G.ents.values()) e.team === 'red' ? er += e.stats.elims : eb += e.stats.elims; w = er >= eb ? 'red' : 'blue'; }
        this.endMatch(w);
      } else this.startRound(G.round + 1);
    }
  },
  endRound(winner, reason) {
    const s = { ...Game.scores }; if (winner) s[winner]++;
    Game.emit('roundEnd', { winner, reason: winner ? reason : 'draw', scores: s });
  },
  endMatch(winner) { Game.emit('matchEnd', { winner, scores: { ...Game.scores } }); },
};
