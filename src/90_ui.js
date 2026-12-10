// ============================================================
// 90_ui.js — menus, settings, lobby, tournament, touch, main loop
// ============================================================
const FIRST = ['Adi', 'Bima', 'Citra', 'Dewi', 'Eko', 'Fajar', 'Gita', 'Hadi', 'Indra', 'Joko', 'Kiki', 'Lina', 'Made', 'Nanda', 'Oki', 'Putra', 'Rizky', 'Sari', 'Tono', 'Wulan', 'Yoga', 'Zaki', 'Arif', 'Bayu', 'Dimas', 'Rani', 'Tegar', 'Vino', 'Raka', 'Naya', 'Galih', 'Intan', 'Reza', 'Sinta', 'Bagas', 'Laras'];
const TAGS = ['Nitro', 'Ghost', 'Viper', 'Snap', 'Blitz', 'Echo', 'Rocket', 'Frost', 'Mamba', 'Hex', 'Rook', 'Dash', 'Ace', 'Spike', 'Volt', 'Kilo'];
function botNames(n, avoid = []) {
  const pool = FIRST.filter(x => !avoid.includes(x)).sort(() => Math.random() - 0.5);
  return pool.slice(0, n);
}
const TEAM_POOL = [
  ['Bandung Vipers', 1560], ['Surabaya Sharks', 1520], ['Bali Riptide', 1490], ['Medan Rhinos', 1460],
  ['Makassar Storm', 1430], ['Yogya Phantoms', 1405], ['Semarang Wolves', 1380], ['Bogor Rain', 1360], ['Lombok Lava', 1340],
];
const isArtifactViewer = () => { try { return window.self !== window.top || /claude|claudeusercontent/.test(location.hostname); } catch (e) { return true; } };

const UI = {
  cur: null, prev: 'sMain', maps: { q: 'classic', l: 'classic', t: 'classic', m: 'classic' },
  mapPicker(key, withRotate, onPick) {
    const box = $('#' + key + 'Maps'); if (!box) return;
    const ids = withRotate ? [...MAP_IDS, 'rotate'] : MAP_IDS;
    box.innerHTML = ids.map(id => `<button class="mapc" data-map="${id}" aria-pressed="false"><canvas width="150" height="200"></canvas><b>${id === 'rotate' ? 'Map rotation' : esc(MAPS[id].name)}</b><small>${id === 'rotate' ? 'A new map every stage' : esc(MAPS[id].tag)}</small></button>`).join('');
    box.querySelectorAll('.mapc').forEach(btn => {
      const id = btn.dataset.map, cv = btn.querySelector('canvas');
      if (id === 'rotate') { const g = cv.getContext('2d'); MAP_IDS.forEach((m, i) => { const c = document.createElement('canvas'); c.width = 150; c.height = 200; drawMapPreview(c, m); g.drawImage(c, i * 50, 0, 50, 200, i * 50, 0, 50, 200); }); }
      else drawMapPreview(cv, id);
      btn.onclick = () => { if (btn.disabled) return; this.setMap(key, id); Sfx.init(); Sfx.ui(); onPick && onPick(id); };
    });
    this.setMap(key, this.maps[key]);
  },
  setMap(key, id) {
    this.maps[key] = id;
    $$('#' + key + 'Maps .mapc').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.map === id)));
    const d = $('#' + key + 'MapDesc'); if (d) d.textContent = id === 'rotate' ? 'Each bracket stage is played on a different arena: Classic Pro Field, Snake Pit Arena, then Twin Towers Castle.' : MAPS[id] ? MAPS[id].desc : '';
  },
  show(id) {
    $$('#ui .screen').forEach(s => s.classList.add('hidden'));
    if (id) { $('#' + id).classList.remove('hidden'); if (this.cur && this.cur !== id) this.prev = this.cur; }
    this.cur = id;
    const playing = Game.active && Game.mode !== 'demo';
    HUD.show(playing);
    $('#touch').classList.toggle('hidden', !(playing && IS_TOUCH && !id));
    this.updateClickToPlay();
    if (id === 'sSettings') this.fillSettings();
    if (id === 'sMP') this.fillMP();
    if (id === 'sTourSetup') $('#tResume').classList.toggle('hidden', !Tour.load());
    if (id === 'sBracket') this.renderBracket();
  },
  syncTouch() { $$('#touch [data-k]').forEach(b => b.classList.toggle('on', !!Input.t[b.dataset.k] && ['aim', 'crouch', 'sprint', 'prone'].includes(b.dataset.k))); },
  updateClickToPlay() {
    const need = Game.active && Game.mode !== 'demo' && !this.cur && !Input.locked && !Input.noLock && !IS_TOUCH && Game.phase !== 'matchEnd';
    $('#clickToPlay').classList.toggle('hidden', !need);
  },
  lockFails: 0,
  lock() {
    if (IS_TOUCH || Input.noLock || Input.locked) return;
    if (navigator.userActivation && !navigator.userActivation.isActive) { this.updateClickToPlay(); return; } // needs a click; overlay asks for one
    const c = $('#c');
    try {
      const p = c.requestPointerLock({ unadjustedMovement: false });
      if (p && p.catch) p.catch(() => { try { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => this.lockFail()); } catch (e) { this.lockFail(); } });
    } catch (e) { this.lockFail(); }
  },
  lockFail() {
    if (++this.lockFails < 3) { this.updateClickToPlay(); return; }
    Input.noLock = true; this.updateClickToPlay(); toast('Pointer lock unavailable here — move the mouse to look. Open the page in its own tab for full mouse look.', 4000);
  },
  pause() {
    if (!Game.active || Game.mode === 'demo' || this.cur) return;
    Game.paused = true; Input.keys.clear(); Input.fire = false;
    $('#pzLead').textContent = Game.online ? 'Online match — the game keeps running while this menu is open.' : 'Offline matches freeze while this menu is open.';
    $('#pzTour').textContent = Game.mode === 'tournament' ? 'BACK TO BRACKET (match stays unplayed)' : 'SWITCH TO TOURNAMENT BRACKET';
    if (document.pointerLockElement) document.exitPointerLock();
    this.show('sPause');
  },
  resume() { Game.paused = false; this.show(null); Sfx.init(); this.lock(); },
  leaveGame(to) {
    const wasOnline = Game.mode === 'mp';
    Game.stop(); Game.onEnd = null; Game.paused = false;
    if (wasOnline && to !== 'sLobby') Net.leave();
    if (wasOnline && to === 'sLobby') { Net.me.ready = false; Net.hello(); if (Net.isHost()) { Net.lobby.inMatch = false; Net.lobby.match = null; Net.pushLobby(); } }
    if (to === 'sLobby' && !Net.online()) to = 'sMP';
    startDemo(); this.show(to || 'sMain');
  },

  // ---------- settings ----------
  fillSettings() {
    const d = Settings.data;
    $('#sSens').value = d.sens; $('#sFov').value = d.fov; $('#sVol').value = d.vol; $('#sQual').value = d.quality; $('#sMode').value = d.fireMode;
    $('#sName').value = d.name; $('#sInv').checked = d.invertY; $('#sFps').checked = d.showFps; $('#sMute').checked = d.mute;
    $('#sCrouch').value = d.crouchMode; $('#sProne').value = d.proneMode; $('#sLean').value = d.leanMode; this.settingsLabels();
  },
  settingsLabels() { const d = Settings.data; $('#vSens').textContent = (+d.sens).toFixed(2); $('#vFov').textContent = d.fov + '°'; $('#vVol').textContent = Math.round(d.vol * 100) + '%'; },
  readSettings() {
    const d = Settings.data;
    d.sens = +$('#sSens').value; d.fov = +$('#sFov').value; d.vol = +$('#sVol').value; d.fireMode = $('#sMode').value;
    d.name = ($('#sName').value || 'Player').trim().slice(0, 16) || 'Player'; d.invertY = $('#sInv').checked; d.showFps = $('#sFps').checked; d.mute = $('#sMute').checked;
    d.crouchMode = $('#sCrouch').value; d.proneMode = $('#sProne').value; d.leanMode = $('#sLean').value;
    if (d.quality !== $('#sQual').value) { d.quality = $('#sQual').value; if (d.quality === 'auto') { R.renderScale = 1; Perf.reset(); } else R.renderScale = 1; applyQuality(); refreshBunkerMaterials(); }
    $('#fps').classList.toggle('hidden', !d.showFps);
    R.hfov = d.fov; Cam.fovCur = 0; onResize(); Sfx.setVol(); $('#fps').textContent = '';
    Settings.save(); this.settingsLabels();
  },

  // ---------- quick / practice ----------
  startQuick(practice) {
    const size = practice ? 5 : +$('#qSize').value, diff = practice ? 'pro' : $('#qDiff').value;
    const myTeam = practice ? 'red' : $('#qTeam').value;
    const names = botNames(size * 2), roster = [], myId = 'me';
    for (const t of ['red', 'blue']) for (let i = 0; i < size; i++) {
      if (t === myTeam && i === 0) roster.push({ id: myId, name: Settings.data.name, team: t, bot: false, owner: 'local' });
      else roster.push({ id: uid(), name: names.pop() || 'Bot', team: t, bot: true, owner: 'local' });
    }
    // human in the middle slot ordering: put me first so I spawn centre-ish
    Game.onEnd = null;
    Game.start({ mode: practice ? 'practice' : 'quick', practice, map: this.maps.q, roundsToWin: practice ? 999 : +$('#qRounds').value, roundTime: practice ? 300 : +$('#qTime').value, diff, myId, teamNames: { red: 'CORAL', blue: 'COBALT' } }, roster);
    Game.lastQuick = { practice };
    this.enterGame();
  },
  enterGame() { Sfx.init(); this.show(null); this.lock(); },

  // ---------- multiplayer ----------
  fillMP() {
    $('#mName').value = Settings.data.name;
    if (!this.mpBuilt) { this.mapPicker('m', false); this.mpBuilt = true; }
    // deploy-time config (Vercel env vars, injected by build.mjs) first, then what this browser used last time
    const C = window.BK_CONFIG || {}, servedByRelay = location.port === '8080' || /localhost|127\.0\.0\.1/.test(location.hostname);
    // never put the example URL in as a real value: it used to get picked up as a server to dial
    if (!$('#mWs').value) $('#mWs').value = C.wsUrl || (servedByRelay && !isArtifactViewer() ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host : '');
    if (!$('#mSbUrl').value && C.supabaseUrl) $('#mSbUrl').value = C.supabaseUrl;
    if (!$('#mSbKey').value && C.supabaseKey) $('#mSbKey').value = C.supabaseKey;
    if (C.defaultTransport) $('#mTrans').value = C.defaultTransport;
    // the connection choice is deliberately NOT restored: a manual pick saved in an older
    // version would quietly override the automatic path and strand the player on a dead server
    try { const s = JSON.parse(localStorage.getItem('bk_mp') || '{}'); if (s.sbUrl && !$('#mSbUrl').value) $('#mSbUrl').value = s.sbUrl; if (s.sbKey && !$('#mSbKey').value) $('#mSbKey').value = s.sbKey; } catch (e) { }
    this.mpRows();
  },
  mpRows() {
    const t = $('#mTrans').value;
    $('#mWsRow').classList.toggle('hidden', t !== 'ws' && t !== 'rtc-ws');
    const sb = t === 'supabase' || t === 'rtc-supabase';
    $('#mSbUrlRow').classList.toggle('hidden', !sb); $('#mSbKeyRow').classList.toggle('hidden', !sb);
    const art = isArtifactViewer() ? ' <span class="err">This preview window blocks outside connections, so online play needs the hosted copy.</span>' : '';
    $('#mHelp').innerHTML = (t === 'auto'
      ? 'Leave this on Automatic unless you run your own relay: Create and Join above find a working connection for you and record it in the room code.'
      : t === 'local' ? 'Open this page in a second tab or window of the same browser and join the same code. Each tab is a real player, with synced movement, aim, shots and eliminations.'
        : t === 'rtc-local' ? 'Peer-to-peer data channels, with other tabs of this browser used only to exchange connection offers.'
          : t === 'rtc-ws' ? 'Peer-to-peer data channels; your WebSocket server only carries the handshake, and is the fallback path until the channels open.'
            : t === 'ws' ? 'Run <code>node server/server.js</code> from the project folder (see the README), then everyone opens the page it serves.'
              : t === 'rtc-supabase' ? 'Peer-to-peer data channels; your Supabase project only carries the handshake.'
                : 'Your Supabase project\'s Realtime broadcast — no database tables needed, just the project URL and anon key.') + (t === 'auto' ? '' : art);
  },
  readCode(v) { // takes a bare code, a full invite link, or a link pasted with text around it
    const m = String(v || '').match(/[?&]r=([A-Za-z0-9]+)/);
    return (m ? m[1] : String(v || '')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  },
  inviteLink() {
    if (isArtifactViewer() || !Net.room) return '';
    try { const u = new URL(location.href); u.hash = ''; u.search = '?r=' + encodeURIComponent(Net.room); return u.toString(); } catch (e) { return ''; }
  },
  async mpConnect(mode, typed) { // mode: 'create' | 'join' | 'queue'
    const name = ($('#mName').value || 'Player').trim().slice(0, 16) || 'Player'; Settings.data.name = name; Settings.save();
    const kind = $('#mTrans').value, st = $('#mStatus'), btns = $$('#sMP button:not([data-go])');
    const code = mode === 'join' ? this.readCode(typed) : '';
    if (mode === 'join' && !code) { st.className = 'note err'; st.textContent = 'Paste the invite link, or type the room code your friend sent you.'; return; }
    try { localStorage.setItem('bk_mp', JSON.stringify({ sbUrl: $('#mSbUrl').value, sbKey: $('#mSbKey').value })); } catch (e) { }
    const wsU = $('#mWs').value.trim();
    if ((kind === 'ws' || kind === 'rtc-ws') && !wsU) { st.className = 'note err'; st.textContent = 'Advanced is set to your own server but no URL is filled in. Set the connection back to Automatic, or enter your server\'s wss:// address.'; $('#mAdv').open = true; return; }
    if ((kind === 'ws' || kind === 'rtc-ws') && location.protocol === 'https:' && /^ws:\/\//.test(wsU) && !/localhost|127\.0\.0\.1/.test(wsU)) { st.className = 'note err'; st.textContent = 'This page is served over HTTPS, so your relay must use wss:// — browsers block ws:// here.'; return; }
    if ((kind === 'supabase' || kind === 'rtc-supabase') && (!$('#mSbUrl').value.trim() || !$('#mSbKey').value.trim())) { st.className = 'note err'; st.textContent = 'That connection needs a Supabase project URL and anon key.'; return; }
    st.className = 'note'; st.textContent = 'Connecting…';
    btns.forEach(b => b.disabled = true);
    try {
      const opts = { name, map: this.maps.m, queue: mode === 'queue', fixed: mode === 'queue' ? 'QUEU' : '', url: wsU, sbUrl: $('#mSbUrl').value.trim(), sbKey: $('#mSbKey').value.trim(), onStage: s => { st.textContent = s; } };
      if (kind === 'auto') await Net.auto(mode === 'join' ? code : null, opts);
      else await Net.join(kind, mode === 'join' ? code : mode === 'queue' ? 'QUEUE' : Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randi(0, 31)]).join(''), opts);
      st.textContent = ''; this.show('sLobby'); this.renderLobby();
      if (mode === 'create') toast('Room ' + Net.room + ' is open — share the link');
    } catch (e) {
      st.className = 'note err'; st.textContent = (e && e.message ? e.message : 'Could not connect')
        + (kind !== 'auto' && kind !== 'local' && isArtifactViewer() ? ' — this preview window blocks outside connections.' : '')
        + (kind !== 'auto' ? ' Set the connection back to Automatic under Advanced to use the public relays instead.' : '');
      Net.leave();
    } finally { btns.forEach(b => b.disabled = false); }
  },
  netBadge() {
    const el = $('#lNet'); if (!el || !Net.online()) return;
    const L = Net.link();
    el.innerHTML = 'Connected through <b>' + esc(L.relay) + '</b>' + (L.peers
      ? ' · ' + (L.p2p >= L.peers ? 'direct peer-to-peer with <b>all ' + L.peers + '</b>' : L.p2p ? 'peer-to-peer with <b>' + L.p2p + ' of ' + L.peers + '</b>, the rest through the relay' : 'going through the relay for <b>' + L.peers + '</b> while direct channels open')
      : ' · waiting for someone to join');
  },
  renderLobby() {
    if (this.cur !== 'sLobby' || !Net.me) return;
    const L = Net.lobby, all = [{ ...Net.me, me: true }, ...Array.from(Net.peers.values()).filter(p => p.joinedAt !== Infinity)];
    $('#lCode').textContent = Net.room;
    const link = this.inviteLink();
    $('#lInvite').classList.toggle('hidden', !link);
    if (link && $('#lLink').value !== link) $('#lLink').value = link;
    this.netBadge();
    for (const t of ['red', 'blue']) {
      const list = all.filter(p => (L.teams[p.id] || 'red') === t);
      const size = L.settings.size, bots = L.settings.bots === 'off' ? 0 : Math.max(0, size - list.length);
      document.getElementById(t === 'red' ? 'lRedCol' : 'lBlueCol').innerHTML = `<h3>${t === 'red' ? 'RED · CORAL' : 'BLUE · COBALT'} <small style="color:var(--mute);font-weight:500">${list.length} player${list.length === 1 ? '' : 's'}</small></h3>` +
        list.map(p => `<div>${esc(p.name)} ${p.id === Net.hostId ? '<small>· host</small>' : (p.ready ? '<small class="okc">· ready</small>' : '<small>· not ready</small>')} ${p.me ? '<small>· you</small>' : ''}</div>`).join('') +
        (bots ? `<div><small>+ ${bots} bot${bots > 1 ? 's' : ''} fill the team</small></div>` : list.length ? '' : '<div><small class="err">needs a player</small></div>');
    }
    const host = Net.isHost();
    const noBots = L.settings.bots === 'off';
    ['lBots', 'lSize', 'lDiff', 'lRounds', 'lTime'].forEach(id => $('#' + id).disabled = !host);
    if (host) { $('#lSize').disabled = noBots; $('#lDiff').disabled = noBots; } // neither means anything without bots
    $('#lBots').value = noBots ? 'off' : 'fill';
    $('#lSize').value = L.settings.size; $('#lDiff').value = diffKey(L.settings.diff); $('#lRounds').value = L.settings.rounds; $('#lTime').value = L.settings.time;
    this.setMap('l', L.settings.map || 'classic'); $$('#lMaps .mapc').forEach(b => b.disabled = !host);
    $('#lStart').classList.toggle('hidden', !host);
    const waiting = all.filter(p => p.id !== Net.hostId && !p.ready).length;
    const manned = !noBots || this.teamsManned(all, L);
    $('#lStart').disabled = (waiting > 0 && !L.queue) || !manned;
    $('#lStart').textContent = !manned ? 'Both teams need a player'
      : waiting > 0 && !L.queue ? `Waiting for ${waiting} to ready up`
        : noBots ? `Start ${all.filter(p => (L.teams[p.id] || 'red') === 'red').length} v ${all.filter(p => (L.teams[p.id] || 'red') === 'blue').length}` : 'Start match';
    $('#lReady').classList.toggle('hidden', host);
    $('#lReady').textContent = Net.me.ready ? 'Ready ✓ (click to cancel)' : 'Ready up';
    $('#lReady').classList.toggle('on', !!Net.me.ready);
    const myT = L.teams[Net.me.id] || 'red';
    $('#lRed').disabled = myT === 'red'; $('#lBlue').disabled = myT === 'blue';
    const hostName = host ? 'You' : (Net.peers.get(Net.hostId) || {}).name || 'host';
    $('#lStatus').textContent = L.inMatch ? 'A match is in progress — you will join the next one.'
      : host ? (L.queue && L.autoT > 0 ? `Quick queue: starting in ${Math.ceil(L.autoT)}s…`
        : noBots ? 'Humans only: nobody is replaced by a bot, so split the players across both teams — two players make it a straight 1 v 1.'
          : 'You are the host. Start when everyone is in — empty slots become bots.')
        : `Waiting for ${hostName} to start the match.`;
  },
  hostSettings() {
    if (!Net.isHost()) return;
    Net.lobby.settings = { size: +$('#lSize').value, diff: $('#lDiff').value, rounds: +$('#lRounds').value, time: +$('#lTime').value, map: this.maps.l, bots: $('#lBots').value };
    Net.pushLobby();
  },
  teamsManned(all, L) {
    return ['red', 'blue'].every(t => all.some(p => (L.teams[p.id] || 'red') === t));
  },
  hostStart() {
    if (!Net.isHost()) return;
    const L = Net.lobby, s = L.settings, roster = [];
    const humans = [{ id: Net.me.id, name: Net.me.name }, ...Array.from(Net.peers.values()).filter(p => p.joinedAt !== Infinity)];
    const noBots = s.bots === 'off';
    if (noBots && !this.teamsManned(humans, L)) { toast('Humans only: both teams need at least one player', 2200); return; }
    const names = botNames(s.size * 2, humans.map(h => h.name));
    for (const t of ['red', 'blue']) {
      const hs = humans.filter(h => (L.teams[h.id] || 'red') === t);
      hs.forEach(h => roster.push({ id: h.id, name: h.name, team: t, bot: false, owner: h.id }));
      if (!noBots) for (let i = hs.length; i < s.size; i++) roster.push({ id: 'bot-' + uid(), name: 'BOT ' + (names.pop() || 'X'), team: t, bot: true, owner: Net.me.id });
    }
    const cfg = { mode: 'mp', map: s.map || 'classic', roundsToWin: s.rounds, roundTime: s.time, diff: s.diff, teamNames: { red: 'CORAL', blue: 'COBALT' } };
    const id = uid();
    L.inMatch = true; L.autoT = -1; L.match = { id, cfg, roster }; Net.pushLobby();
    Net.sendNow({ t: 'match', id, cfg, roster });
    this.joinMatch({ id, cfg, roster });
  },
  // called both by the host's announcement and by the lobby state that carries it
  maybeJoinMatch(m) {
    if (!m || !Net.me || this.matchId === m.id) return;
    if (!m.roster.some(r => r.id === Net.me.id)) return; // a match we are not in: wait for the next one
    this.joinMatch(m);
  },
  joinMatch(m) {
    if (!Net.me) return;
    if (!m.roster.some(r => r.id === Net.me.id)) { toast('Match started without you — wait for the next one.'); return; }
    this.matchId = m.id || null;
    Game.onEnd = null;
    Game.start(Object.assign({}, m.cfg, { mode: 'mp', myId: Net.me.id }), m.roster);
    this.enterGame();
  },
  netLost(msg) {
    Net.leave();
    if (Game.active && Game.mode === 'mp') { Game.goOffline(); return; } // keep playing: remote players become bots
    if (this.cur === 'sLobby' || this.cur === 'sMP') { this.show('sMP'); const st = $('#mStatus'); st.className = 'note err'; st.textContent = msg; }
  },

  // ---------- summary ----------
  showSummary(info) {
    const my = info.myTeam, w = info.winner;
    $('#smTitle').textContent = info.mode === 'practice' ? 'Practice complete' : !w ? 'Draw' : my ? (w === my ? 'Victory!' : 'Defeat') : (info.teamNames[w] + ' win');
    $('#smLead').textContent = `${info.teamNames.red} ${info.scores.red} – ${info.scores.blue} ${info.teamNames.blue}` + (info.mode === 'practice' ? ' (eliminations)' : ' (rounds)') + ` · ${MAPS[info.map] ? MAPS[info.map].name : ''} · ${DIFF[diffKey(info.diff)].label} AI`;
    const rp = info.report;
    $('#smScout').innerHTML = rp && info.mode !== 'mp' ? `<div class="scout"><h3>AI scouting report on you</h3><ul>${rp.lines.map(l => `<li>${esc(l)}</li>`).join('')}${rp.used.length ? `<li><b>How they countered:</b> ${esc(rp.used.join('; '))}</li>` : ''}</ul></div>` : '';
    const ps = info.players.slice().sort((a, b) => b.elims - a.elims || a.outs - b.outs);
    const mvp = ps[0];
    $('#smMvp').innerHTML = mvp ? `<div class="mvp"><b>MVP</b><div><div style="font-weight:700;font-size:20px">${esc(mvp.name)}${mvp.me ? ' (you)' : ''}</div><div class="note" style="margin:0">${mvp.elims} eliminations · ${mvp.outs} times out · ${mvp.shots ? Math.round(100 * mvp.hits / mvp.shots) : 0}% accuracy · ${esc(info.teamNames[mvp.team])}</div></div></div>` : '';
    $('#smTable').innerHTML = `<tr><th>Player</th><th>Team</th><th>Elims</th><th>Outs</th><th>Shots</th><th>Acc</th></tr>` + ps.map(p => `<tr class="${p.team} ${p.me ? 'me' : ''}"><td>${esc(p.name)}${p.bot ? ' <small style="color:var(--mute)">BOT</small>' : ''}</td><td>${esc(info.teamNames[p.team])}</td><td>${p.elims}</td><td>${p.outs}</td><td>${p.shots}</td><td>${p.shots ? Math.round(100 * p.hits / p.shots) : 0}%</td></tr>`).join('');
    const acts = $('#smActs');
    if (info.mode === 'tournament') acts.innerHTML = `<button class="btn pri" data-act="bracket">Continue to bracket</button>`;
    else if (info.mode === 'mp') acts.innerHTML = `<button class="btn pri" data-act="lobby">Back to lobby</button><button class="btn" data-act="menu">Leave room</button>`;
    else acts.innerHTML = `<button class="btn pri" data-act="again">Play again</button><button class="btn" data-act="menu">Main menu</button>`;
    this.show('sSummary');
  },

  // ---------- tournament ----------
  renderBracket() {
    const T = Tour.t; if (!T) return;
    const names = i => T.teams[i] ? T.teams[i].name : 'TBD';
    const stageName = (i, n) => { const left = n - i; return left === 1 ? 'Final' : left === 2 ? 'Semifinals' : 'Quarterfinals'; };
    const n = T.size === 8 ? 3 : 2, next = Tour.nextPlayerMatch();
    const cols = [];
    for (let i = 0; i < n; i++) {
      const ms = T.rounds[i] || [];
      const count = (T.size / 2) >> i;
      let html = `<div class="bcol"><h3>${stageName(i, n)}</h3>`;
      for (let k = 0; k < count; k++) {
        const m = ms[k]; html += this.matchCard(m, names, next);
      }
      if (i === n - 1) html += `<h3 style="margin-top:8px">3rd place</h3>` + this.matchCard(T.third, names, next);
      cols.push(html + '</div>');
    }
    $('#bGrid').innerHTML = cols.join('');
    const champ = T.final && T.final.done && (!T.third || T.third.done) ? names(T.final.winner) : null;
    $('#bTitle').textContent = champ ? `${champ} are champions` : 'Tournament bracket';
    const alive = Tour.playerAlive();
    $('#bLead').textContent = champ ? 'All matches are complete.' : next ? `Next up: ${names(next.a)} vs ${names(next.b)} on ${MAPS[next.map || 'classic'].name} — ${T.format === 3 ? 'best of 5' : 'best of 3'} rounds.` : alive ? 'Waiting on the other matches in this stage.' : 'Your team is out. Simulate the rest to crown a champion.';
    $('#bPlay').classList.toggle('hidden', !next);
    $('#bSim').classList.toggle('hidden', !!next || !!champ);
    $('#bSim').textContent = 'Simulate remaining matches';
    if (champ && !T.podiumShown) { T.podiumShown = true; Tour.save(); setTimeout(() => this.showPodium(), 600); }
  },
  matchCard(m, names, next) {
    if (!m) return `<div class="bm"><div class="tbd"><span>TBD</span><span></span></div><div class="tbd"><span>TBD</span><span></span></div></div>`;
    const row = (i, s, win) => `<div class="${win ? 'w' : ''} ${Tour.t.teams[i] && Tour.t.teams[i].player ? 'you' : ''}"><span>${esc(names(i))}</span><span>${m.done ? s : ''}</span></div>`;
    return `<div class="bm ${next === m ? 'next' : ''}">${row(m.a, m.wa, m.done && m.winner === m.a)}${row(m.b, m.wb, m.done && m.winner === m.b)}<div class="tbd" style="font-size:12px;padding:3px 10px"><span>${esc(MAPS[m.map || 'classic'].name)}</span><span></span></div></div>`;
  },
  showPodium() {
    const T = Tour.t, f = T.final, t3 = T.third;
    const first = f.winner, second = f.winner === f.a ? f.b : f.a, third = t3 && t3.done ? t3.winner : null;
    const nm = i => i == null ? '—' : esc(T.teams[i].name) + (T.teams[i].player ? ' (you)' : '');
    $('#pdTitle').textContent = T.teams[first].player ? 'You won the tournament!' : `${T.teams[first].name} are champions`;
    $('#pdLead').textContent = `${T.size}-team single elimination · ${T.format === 3 ? 'best of 5' : 'best of 3'} rounds per match`;
    $('#pdBlocks').innerHTML = `<div class="pod p2"><div class="nm">${nm(second)}</div><div class="blk">2</div></div><div class="pod p1"><div class="nm">${nm(first)}</div><div class="blk">1</div></div><div class="pod p3"><div class="nm">${nm(third)}</div><div class="blk">3</div></div>`;
    const st = Object.values(T.stats).sort((a, b) => b.elims - a.elims || a.outs - b.outs);
    const mvp = st[0];
    $('#pdMvp').innerHTML = mvp ? `<div class="mvp"><b>Tournament MVP</b><div><div style="font-weight:700;font-size:20px">${esc(mvp.name)}</div><div class="note" style="margin:0">${mvp.elims} eliminations · ${mvp.outs} outs · ${esc(T.teams[mvp.team].name)}</div></div></div>` : '';
    $('#pdTable').innerHTML = `<tr><th>Player</th><th>Team</th><th>Matches</th><th>Elims</th><th>Outs</th></tr>` + st.slice(0, 12).map(s => `<tr class="${T.teams[s.team].player ? 'me' : ''}"><td>${esc(s.name)}</td><td>${esc(T.teams[s.team].name)}</td><td>${s.mp}</td><td>${s.elims}</td><td>${s.outs}</td></tr>`).join('');
    Sfx.init(); Sfx.horn();
    this.show('sPodium');
  },

  // ---------- wiring ----------
  init() {
    this.mapPicker('q'); this.mapPicker('t', true); this.mapPicker('l', false, () => this.hostSettings());
    $$('[data-go]').forEach(b => b.addEventListener('click', () => { Sfx.init(); Sfx.ui(); this.show(b.dataset.go); }));
    $('#bPractice').onclick = () => this.startQuick(true);
    $('#qStart').onclick = () => this.startQuick(false);
    $('#sBack').onclick = () => this.show(this.prev === 'sPause' && Game.active ? 'sPause' : (Game.active && Game.mode !== 'demo' ? 'sPause' : 'sMain'));
    $('#cBack').onclick = () => this.show(Game.active && Game.mode !== 'demo' ? 'sPause' : 'sMain');
    ['sSens', 'sFov', 'sVol', 'sQual', 'sMode', 'sName', 'sInv', 'sFps', 'sMute', 'sCrouch', 'sProne', 'sLean'].forEach(id => { $('#' + id).addEventListener('input', () => this.readSettings()); $('#' + id).addEventListener('change', () => this.readSettings()); });
    $('#sQual').addEventListener('change', () => this.readSettings());
    // pause
    $('#pzResume').onclick = () => this.resume();
    $('#pzSettings').onclick = () => this.show('sSettings');
    $('#pzQuick').onclick = () => this.leaveGame('sQuick');
    $('#pzMP').onclick = () => this.leaveGame('sMP');
    $('#pzTour').onclick = () => { const t = Game.mode === 'tournament'; this.leaveGame(t ? 'sBracket' : 'sTourSetup'); };
    $('#pzLeave').onclick = () => this.leaveGame('sMain');
    // mp
    $('#mTrans').onchange = () => this.mpRows();
    $('#mCreate').onclick = () => this.mpConnect('create');
    $('#mJoin').onclick = () => this.mpConnect('join', $('#mRoom').value);
    $('#mRoom').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); this.mpConnect('join', $('#mRoom').value); } };
    $('#mQueue').onclick = () => this.mpConnect('queue');
    $('#lStart').onclick = () => this.hostStart();
    ['lBots', 'lSize', 'lDiff', 'lRounds', 'lTime'].forEach(id => $('#' + id).onchange = () => this.hostSettings());
    const pickTeam = nt => { if (Net.isHost()) { Net.lobby.teams[Net.me.id] = nt; Net.pushLobby(); } else Net.sendNow({ t: 'teamReq', team: nt }); };
    $('#lRed').onclick = () => pickTeam('red'); $('#lBlue').onclick = () => pickTeam('blue');
    $('#lReady').onclick = () => Net.setReady(!Net.me.ready);
    $('#lLeave').onclick = () => { Net.leave(); this.show('sMP'); };
    const copy = (txt, ok) => { try { navigator.clipboard.writeText(txt).then(() => toast(ok), () => toast(txt)); } catch (e) { toast(txt); } };
    $('#lCopy').onclick = () => copy(Net.room, 'Room code copied');
    $('#lCopyLink').onclick = () => { const l = this.inviteLink(); if (!l) { copy(Net.room, 'Room code copied'); return; } copy(l, 'Invite link copied — send it to your friends'); $('#lLink').select(); };
    // summary actions
    $('#smActs').addEventListener('click', ev => {
      const a = ev.target.closest('[data-act]'); if (!a) return; const act = a.dataset.act;
      if (act === 'again') { const p = Game.lastQuick && Game.lastQuick.practice; Game.stop(); this.startQuick(!!p); }
      else if (act === 'menu') this.leaveGame('sMain');
      else if (act === 'lobby') this.leaveGame('sLobby');
      else if (act === 'bracket') { Game.stop(); startDemo(); this.show('sBracket'); }
    });
    // tournament
    $('#tStart').onclick = () => { Tour.create({ map: this.maps.t, name: $('#tName').value.trim() || 'My Team', size: +$('#tSize').value, format: +$('#tFormat').value, players: +$('#tPlayers').value, time: +$('#tTime').value }); this.show('sBracket'); };
    $('#tResume').onclick = () => { if (Tour.load()) this.show('sBracket'); };
    $('#bPlay').onclick = () => Tour.playNext();
    $('#bSim').onclick = () => { Tour.simulateAll(); this.renderBracket(); };
    $('#bQuit').onclick = () => { Tour.clear(); this.show('sTourSetup'); };
    $('#pdAgain').onclick = () => { const o = Tour.t && Tour.t.opts; if (!o) { this.show('sTourSetup'); return; } Tour.create(o); this.show('sBracket'); };
    $('#clickToPlay').onclick = () => { Sfx.init(); this.lock(); };
    $('#tName').value = (() => { try { return localStorage.getItem('bk_team') || 'Jakarta Thunder'; } catch (e) { return 'Jakarta Thunder'; } })();
  },
};

// ---------------- tournament model ----------------
const Tour = {
  t: null,
  create(o) {
    try { localStorage.setItem('bk_team', o.name); } catch (e) { }
    const pool = TEAM_POOL.slice().sort(() => Math.random() - 0.5).slice(0, o.size - 1);
    const teams = pool.map(([name, r]) => ({ name, rating: r + randi(-25, 25), roster: botNames(o.players).map(n => n + ' "' + pick(TAGS) + '"') }));
    const me = { name: o.name, rating: 1450, player: true, roster: [Settings.data.name, ...botNames(o.players - 1, [Settings.data.name])] };
    teams.splice(randi(0, teams.length), 0, me);
    this.mapOpt = o.map || 'classic';
    const r0 = []; for (let i = 0; i < teams.length; i += 2) r0.push(this.mk(i, i + 1, 0));
    this.t = { opts: o, size: o.size, format: o.format, players: o.players, time: o.time, teams, rounds: [r0], final: null, third: null, stats: {}, podiumShown: false };
    this.save();
  },
  mk(a, b, stage) { const o = this.mapOpt || (this.t && this.t.opts && this.t.opts.map) || 'classic'; return { a, b, wa: 0, wb: 0, winner: null, done: false, map: o === 'rotate' ? MAP_IDS[stage % MAP_IDS.length] : o }; },
  save() { try { localStorage.setItem('bk_tour', JSON.stringify(this.t)); } catch (e) { } },
  load() { if (this.t) return true; try { const s = JSON.parse(localStorage.getItem('bk_tour') || 'null'); if (s && s.teams) { this.t = s; this.relink(); return true; } } catch (e) { } return false; },
  relink() { const T = this.t, n = T.size === 8 ? 3 : 2; if (T.rounds[n - 1]) T.final = T.rounds[n - 1][0]; },
  clear() { this.t = null; try { localStorage.removeItem('bk_tour'); } catch (e) { } },
  pIdx() { return this.t.teams.findIndex(t => t.player); },
  stage() { // current matches still pending (one stage at a time)
    const T = this.t, n = T.size === 8 ? 3 : 2;
    for (let i = 0; i < T.rounds.length; i++) {
      const pend = T.rounds[i].filter(m => !m.done);
      if (i === n - 1 && T.third && !T.third.done) pend.push(T.third);
      if (pend.length) return pend;
    }
    return [];
  },
  nextPlayerMatch() { if (!this.t) return null; const p = this.pIdx(); return this.stage().find(m => m.a === p || m.b === p) || null; },
  playerAlive() { return !!this.nextPlayerMatch(); },
  addStats(teamIdx, name, el, out) {
    const k = teamIdx + ':' + name, s = this.t.stats[k] || (this.t.stats[k] = { name, team: teamIdx, elims: 0, outs: 0, mp: 0 });
    s.elims += el; s.outs += out; return s;
  },
  simulate(m) {
    const T = this.t, A = T.teams[m.a], B = T.teams[m.b], need = T.format, N = T.players;
    const p = 1 / (1 + Math.pow(10, (B.rating - A.rating) / 400));
    const st = {}; const add = (ti, nm, e, o) => { const k = ti + ':' + nm; st[k] = st[k] || [ti, nm, 0, 0]; st[k][2] += e; st[k][3] += o; };
    while (m.wa < need && m.wb < need) {
      const aWins = Math.random() < p, wi = aWins ? m.a : m.b, li = aWins ? m.b : m.a, W = T.teams[wi], L = T.teams[li];
      aWins ? m.wa++ : m.wb++;
      const wLost = randi(0, N - 1);
      for (let k = 0; k < N; k++) add(li, L.roster[k], 0, 1);
      for (let k = 0; k < N; k++) add(wi, W.roster[(k * 3 + randi(0, N)) % N], 1, 0);
      for (let k = 0; k < wLost; k++) { add(wi, W.roster[randi(0, N - 1)], 0, 1); add(li, L.roster[randi(0, N - 1)], 1, 0); }
    }
    for (const k in st) { const s = this.addStats(st[k][0], st[k][1], st[k][2], st[k][3]); }
    for (const t of [m.a, m.b]) T.teams[t].roster.forEach(nm => this.addStats(t, nm, 0, 0).mp++);
    m.winner = m.wa > m.wb ? m.a : m.b; m.done = true;
  },
  advance() {
    const T = this.t, n = T.size === 8 ? 3 : 2;
    const last = T.rounds[T.rounds.length - 1];
    if (!last.every(m => m.done)) return;
    if (T.rounds.length === n) { if (T.third && !T.third.done) return; return; }
    this.mapOpt = T.opts && T.opts.map; const st = T.rounds.length;
    const next = []; for (let i = 0; i < last.length; i += 2) next.push(this.mk(last[i].winner, last[i + 1].winner, st));
    T.rounds.push(next);
    if (T.rounds.length === n) { T.final = next[0]; const sf = last; T.third = this.mk(sf[0].winner === sf[0].a ? sf[0].b : sf[0].a, sf[1].winner === sf[1].a ? sf[1].b : sf[1].a, st); }
  },
  simulateOthers() { const p = this.pIdx(); for (const m of this.stage()) if (m.a !== p && m.b !== p) this.simulate(m); },
  simulateAll() { let guard = 0; while (this.stage().length && guard++ < 20) { const p = this.pIdx(); for (const m of this.stage()) { if (m.a === p || m.b === p) return this.save(); this.simulate(m); } this.advance(); } this.save(); },
  playNext() {
    this.simulateOthers(); this.save();
    const m = this.nextPlayerMatch(); if (!m) { UI.renderBracket(); return; }
    const T = this.t, p = this.pIdx(), opp = m.a === p ? m.b : m.a, me = T.teams[p], op = T.teams[opp];
    const stageLeft = (T.size === 8 ? 3 : 2) - T.rounds.length;
    const diff = op.rating >= 1500 || (stageLeft === 0 && m === T.final) ? 'nightmare' : op.rating >= 1390 ? 'pro' : 'rookie';
    const roster = [];
    me.roster.forEach((nm, i) => roster.push(i === 0 ? { id: 'me', name: Settings.data.name, team: 'red', bot: false, owner: 'local' } : { id: uid(), name: nm, team: 'red', bot: true, owner: 'local' }));
    op.roster.forEach(nm => roster.push({ id: uid(), name: nm, team: 'blue', bot: true, owner: 'local' }));
    Game.onEnd = info => this.record(m, info);
    Game.start({ mode: 'tournament', map: m.map || 'classic', roundsToWin: T.format, roundTime: T.time, diff, myId: 'me', teamNames: { red: me.name, blue: op.name } }, roster);
    UI.enterGame();
  },
  record(m, info) {
    const T = this.t, p = this.pIdx(), opp = m.a === p ? m.b : m.a;
    const my = info.scores.red, their = info.scores.blue;
    if (m.a === p) { m.wa = my; m.wb = their; } else { m.wa = their; m.wb = my; }
    m.winner = info.winner === 'red' ? p : opp; m.done = true;
    for (const pl of info.players) { const ti = pl.team === 'red' ? p : opp; const nm = pl.me ? T.teams[p].roster[0] : pl.name; const s = this.addStats(ti, nm, pl.elims, pl.outs); s.mp++; }
    this.advance(); this.save();
  },
};

// ---------------- input wiring ----------------
function initInput() {
  const typing = e => /INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || '');
  addEventListener('keydown', e => {
    if (typing(e)) return;
    const inGame = Game.active && Game.mode !== 'demo';
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) { if (inGame) e.preventDefault(); }
    if (e.code === 'Tab') { Input.board = inGame; return; }
    Input.keys.add(e.code);
    if (e.code === 'KeyF' && !e.repeat) { Settings.data.showFps = !Settings.data.showFps; Settings.save(); $('#fps').classList.toggle('hidden', !Settings.data.showFps); }
    if (e.code === 'KeyM' && !e.repeat) { Settings.data.mute = !Settings.data.mute; Settings.save(); Sfx.init(); Sfx.setVol(); toast(Settings.data.mute ? 'SOUND MUTED' : 'SOUND ON'); if (UI.cur === 'sSettings') UI.fillSettings(); }
    if (!inGame || UI.cur) { if (e.code === 'Escape' && UI.cur === 'sPause') UI.resume(); return; }
    if (e.code === 'KeyR') Game.startReload();
    if ((e.code === 'KeyX' || e.code === 'KeyV') && !e.repeat) Game.switchHand();
    if (Game.local && !Game.local.alive && !e.repeat) { if (e.code === 'KeyA' || e.code === 'ArrowLeft') Game.cycleSpec(-1); if (e.code === 'KeyD' || e.code === 'ArrowRight') Game.cycleSpec(1); }
    if (e.code === 'KeyB' && !e.repeat) { Settings.data.fireMode = Settings.data.fireMode === 'auto' ? 'semi' : 'auto'; Settings.save(); toast(Settings.data.fireMode.toUpperCase() + ' MODE'); }
    if (!e.repeat) {
      if (e.code === 'KeyC' || e.code.startsWith('Control')) Input.crouchPress = true;
      if (e.code === 'KeyZ') Input.pronePress = true;
      if (e.code === 'KeyQ') { Input.leanLPress = true; Game.setHand(-1); }
      if (e.code === 'KeyE') { Input.leanRPress = true; Game.setHand(1); }
      if (e.code.startsWith('Shift')) Input.sprintPress = true;
      if (e.code === 'Space') Input.jumpPress = true;
    }
    if (e.code === 'Escape' && !Input.locked) UI.pause();
  });
  addEventListener('keyup', e => { Input.keys.delete(e.code); if (e.code === 'Tab') Input.board = false; });
  addEventListener('blur', () => { Input.keys.clear(); Input.fire = false; Input.aim = false; });
  const cv = $('#c');
  cv.addEventListener('mousedown', e => {
    if (!Game.active || Game.mode === 'demo' || UI.cur) return;
    Sfx.init();
    if (!Input.locked && !Input.noLock && !IS_TOUCH) { UI.lock(); return; }
    if (Game.local && !Game.local.alive) { Game.cycleSpec(e.button === 2 ? -1 : 1); return; }
    if (e.button === 0) { Input.fire = true; Input.firePress = true; }
    if (e.button === 2) Input.aim = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) Input.fire = false; if (e.button === 2) Input.aim = false; });
  addEventListener('contextmenu', e => { if (Game.active && Game.mode !== 'demo') e.preventDefault(); });
  addEventListener('mousemove', e => {
    if (!Game.active || Game.mode === 'demo' || UI.cur) return;
    if (Input.locked || Input.noLock) { Input.mdx += clamp(e.movementX || 0, -300, 300); Input.mdy += clamp(e.movementY || 0, -300, 300); }
  });
  document.addEventListener('pointerlockchange', () => {
    Input.locked = document.pointerLockElement === cv; if (Input.locked) UI.lockFails = 0;
    if (!Input.locked && Game.active && Game.mode !== 'demo' && !UI.cur && Game.phase !== 'matchEnd') UI.pause();
    UI.updateClickToPlay();
  });
  document.addEventListener('pointerlockerror', () => UI.lockFail());

  // touch controls
  if (!IS_TOUCH) return;
  const T = Input.t, stick = $('#tStick'), knob = stick.querySelector('i');
  let sid = null, sc = null;
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; const r = stick.getBoundingClientRect(); sc = [r.left + r.width / 2, r.top + r.height / 2]; stick.setPointerCapture(sid); T.used = true; Sfx.init(); });
  stick.addEventListener('pointermove', e => { if (e.pointerId !== sid) return; let dx = e.clientX - sc[0], dy = e.clientY - sc[1]; const l = Math.hypot(dx, dy), m = 55; if (l > m) { dx *= m / l; dy *= m / l; } T.mx = dx / m; T.mz = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`; T.sprint = T.mz < -0.92; });
  const end = e => { if (e.pointerId !== sid) return; sid = null; T.mx = T.mz = 0; T.sprint = false; knob.style.transform = ''; };
  stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
  const look = $('#tLook'); let lid = null, lp = null;
  look.addEventListener('pointerdown', e => { lid = e.pointerId; lp = [e.clientX, e.clientY]; look.setPointerCapture(lid); if (Game.local && !Game.local.alive) Game.cycleSpec(1); });
  look.addEventListener('pointermove', e => { if (e.pointerId !== lid) return; Input.mdx += (e.clientX - lp[0]) * 1.5; Input.mdy += (e.clientY - lp[1]) * 1.5; lp = [e.clientX, e.clientY]; });
  look.addEventListener('pointerup', () => lid = null);
  $$('#touch [data-k]').forEach(b => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); Sfx.init();
      if (k === 'reload') Game.startReload(); else if (k === 'pause') UI.pause();
      else if (k === 'aim' || k === 'crouch' || k === 'sprint' || k === 'prone') {
        T[k] = !T[k];
        if (k === 'crouch' && T.crouch) { T.prone = false; Input.crouchPress = true; }
        if (k === 'prone' && T.prone) T.crouch = false;
        UI.syncTouch();
      }
      else { T[k] = true; if (k === 'fire') Input.firePress = true; if (k === 'leanL') Game.setHand(-1); if (k === 'leanR') Game.setHand(1); }
    });
    const up = () => { if (['fire', 'jump', 'leanL', 'leanR'].includes(k)) T[k] = false; };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  });
}

// ---------------- attract mode + loop ----------------
function startDemo() {
  const names = botNames(6), roster = [];
  for (const t of ['red', 'blue']) for (let i = 0; i < 3; i++) roster.push({ id: uid(), name: names.pop(), team: t, bot: true, owner: 'local' });
  Game.onEnd = null;
  Game.start({ mode: 'demo', roundsToWin: 999, roundTime: 120, diff: 'normal', myId: null }, roster);
}
function render() { renderFrame(!!(Game.active && Game.vmVisible && Game.mode !== 'demo')); }
// ---------------- performance monitor + Auto quality ----------------
// Measures real frame time every 0.5 s. In Auto mode it steps High -> Medium -> Low -> render scale 0.85/0.7
// when the average stays under 50 fps, and steps back up only after ~10 s of steady 58+ fps with CPU headroom.
// A level that had to be dropped is not retried for 60 s (no oscillation).
const Perf = {
  n: 0, acc: 0, cpu: 0, win: [], good: 0, cool: 3, t: 0, blockUp: {}, fps: 0,
  reset() { this.win = []; this.good = 0; this.cool = 2; this.blockUp = {}; },
  tick(realDt, cpuMs) {
    this.n++; this.acc += realDt; this.cpu += cpuMs; this.t += realDt;
    if (this.acc < 0.5) return;
    const fps = this.n / this.acc, ms = this.acc / this.n * 1000, cpu = this.cpu / this.n; this.fps = fps;
    this.n = 0; this.acc = 0; this.cpu = 0;
    if (Settings.data.showFps) {
      const inf = R.renderer.info.render, lvl = qualityLevel();
      $('#fps').textContent = `${Math.round(fps)} fps · ${ms.toFixed(1)} ms · cpu ${cpu.toFixed(1)} ms · ${inf.calls} draws · ${Math.round(inf.triangles / 1000)}k tris · ${Settings.data.quality === 'auto' ? 'Auto→' : ''}${QUALITY[lvl].label}${R.renderScale < 1 ? ' ×' + R.renderScale.toFixed(2) : ''}`;
    }
    this.auto(fps, cpu);
  },
  auto(fps, cpu) {
    if (Settings.data.quality !== 'auto' || document.hidden) return;
    if (this.cool > 0) { this.cool -= 0.5; return; }
    this.win.push(fps); if (this.win.length > 4) this.win.shift(); if (this.win.length < 4) return;
    const avg = this.win.reduce((a, b) => a + b, 0) / this.win.length, L = ['low', 'medium', 'high'], i = L.indexOf(qualityLevel());
    if (avg < 50) {
      if (i > 0) { this.blockUp[L[i]] = this.t + 60; this.set(L[i - 1], 1); }
      else if (R.renderScale > 0.71) this.set('low', +(R.renderScale - 0.15).toFixed(2));
      return;
    }
    if (avg >= 58 && cpu < 8) {
      if ((this.good += 2) >= 10) {
        this.good = 0;
        if (R.renderScale < 1) this.set(L[i], Math.min(1, +(R.renderScale + 0.15).toFixed(2)));
        else if (i < 2 && !(this.blockUp[L[i + 1]] > this.t)) this.set(L[i + 1], 1);
      }
    } else this.good = 0;
  },
  set(level, scale) {
    const changed = level !== Settings.data.autoLevel;
    Settings.data.autoLevel = level; R.renderScale = scale; Settings.save();
    applyQuality(); if (changed) refreshBunkerMaterials();
    this.win = []; this.cool = 3;
    if (Game.active && Game.mode !== 'demo' && changed) toast(`Auto quality: ${QUALITY[level].label}`, 1400);
  },
};
let _last = performance.now(), _badge = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), real = (now - _last) / 1000; _last = now;
  const dt = Math.min(0.05, real); // clamp: a hitch never makes physics tunnel
  Game.update(dt); Net.tick(dt);
  if (UI.cur === 'sLobby' && Net.isHost() && Net.lobby.queue) UI.renderLobby();
  if (UI.cur === 'sLobby') { _badge -= dt; if (_badge <= 0) { _badge = 1; UI.netBadge(); } } // keep the P2P/relay line honest
  render();
  Perf.tick(Math.min(real, 0.25), performance.now() - now);
}

async function boot() {
  try { await Promise.race([Promise.all([document.fonts.load('800 40px "Saira Condensed"'), document.fonts.load('italic 800 40px "Saira Condensed"')]), new Promise(r => setTimeout(r, 2500))]); } catch (e) { }
  R.hfov = Settings.data.fov;
  initRenderer(); buildWorld(); VM.build(); Balls.init(); applyQuality();
  UI.init(); initInput();
  startDemo(); UI.show('sMain');
  window.BK = { Game, Input, UI, Balls, Net, Tour, R, Settings, World, Coach, MAPS, loadMap, applyQuality, Perf, Splats, Particles };
  $('#fps').classList.toggle('hidden', !Settings.data.showFps);
  window.__bkReady = true; $('#boot').style.display = 'none';
  frame();
  // ?r=CODE — an invite link drops the player straight into that room
  const invited = UI.readCode(location.search);
  if (invited) { UI.show('sMP'); $('#mRoom').value = invited; UI.mpConnect('join', invited); }
}
boot();
