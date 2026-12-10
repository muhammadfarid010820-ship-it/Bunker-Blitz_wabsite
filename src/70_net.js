// ============================================================
// 70_net.js — transports (local tabs / WebSocket / Supabase Realtime),
// batched room messaging, presence, host election, lobby
// ============================================================
// Every transport is a dumb broadcast pipe for one room. The protocol on top
// is peer-to-peer with an elected host (earliest joiner) who is authoritative
// for teams, bots, eliminations, rounds and match flow.

class LocalTransport { // BroadcastChannel: other tabs/windows of this page in the same browser
  async connect(room, onMsg) {
    if (!('BroadcastChannel' in window)) throw new Error('BroadcastChannel not supported in this browser');
    this.ch = new BroadcastChannel('breakout-room-' + room);
    this.ch.onmessage = ev => onMsg(ev.data);
  }
  send(obj) { this.ch && this.ch.postMessage(obj); }
  close() { this.ch && this.ch.close(); this.ch = null; }
}
class WSTransport { // Node relay in server/server.js (rooms by code)
  constructor(url) { this.url = url; }
  connect(room, onMsg, myId) {
    return new Promise((res, rej) => {
      let ws; try { ws = new WebSocket(this.url); } catch (e) { rej(e); return; }
      this.ws = ws; const to = setTimeout(() => { rej(new Error('Timed out reaching ' + this.url)); try { ws.close(); } catch (e) { } }, 6000);
      ws.onopen = () => { clearTimeout(to); ws.send(JSON.stringify({ t: '_join', room, id: myId })); res(); };
      ws.onerror = () => { clearTimeout(to); rej(new Error('Could not connect to ' + this.url)); };
      ws.onmessage = ev => { try { onMsg(JSON.parse(ev.data)); } catch (e) { } };
      ws.onclose = () => { this.closed = true; this.onClose && this.onClose(); };
    });
  }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  close() { try { this.ws && this.ws.close(); } catch (e) { } this.ws = null; }
}
class SupabaseTransport { // Supabase Realtime broadcast channel (no database tables needed)
  constructor(url, key) { this.url = url; this.key = key; }
  async connect(room, onMsg) {
    const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    this.client = mod.createClient(this.url, this.key, { realtime: { params: { eventsPerSecond: 40 } } });
    this.ch = this.client.channel('breakout-' + room, { config: { broadcast: { self: false, ack: false } } });
    this.ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('Supabase channel timed out')), 8000);
      this.ch.subscribe(status => { if (status === 'SUBSCRIBED') { clearTimeout(to); res(); } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(to); rej(new Error('Supabase: ' + status)); } });
    });
  }
  send(obj) { this.ch && this.ch.send({ type: 'broadcast', event: 'm', payload: obj }); }
  close() { try { this.ch && this.client.removeChannel(this.ch); } catch (e) { } this.ch = null; }
}

// Public-broker transport: MQTT 3.1.1 over WebSocket, hand-rolled down to the four
// packets a room pipe needs (CONNECT / SUBSCRIBE / PUBLISH QoS0 / PINGREQ). The brokers
// in RELAYS below are open test brokers, so online play needs no server, account or key
// of ours — just an outbound WSS connection, which works behind any NAT or firewall that
// lets normal web traffic through.
const MQTT_TOPIC = 'bkspd1/'; // namespace so we never see other apps' traffic on a shared broker
class MQTTTransport {
  constructor(url) { this.url = url; this.tries = 0; this.ready = false; this.dead = false; }
  connect(room, onMsg, myId) {
    this.room = room; this.onMsg = onMsg; this.topic = MQTT_TOPIC + room + '/m';
    this.cid = ('bk' + String(myId).replace(/[^A-Za-z0-9]/g, '')).slice(0, 22);
    return this.open();
  }
  open() {
    return new Promise((res, rej) => {
      let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { rej(e); return; }
      ws.binaryType = 'arraybuffer'; this.ws = ws; this.buf = new Uint8Array(0); this.ready = false;
      let settled = false;
      const done = err => { if (settled) return; settled = true; clearTimeout(to); err ? rej(err) : res(); };
      const to = setTimeout(() => { try { ws.close(); } catch (e) { } done(new Error('Relay did not answer in time')); }, 9000);
      ws.onopen = () => this.raw(this.pkt(1, 0, this.str('MQTT'), new Uint8Array([4, 2, 0, 45]), this.str(this.cid)));
      ws.onmessage = ev => this.feed(new Uint8Array(ev.data), done);
      ws.onerror = () => done(new Error('Could not reach the relay'));
      ws.onclose = () => {
        this.stopPing();
        if (!settled) { done(new Error('The relay closed the connection')); return; }
        if (this.ready) { this.ready = false; this.retry(); }
      };
    });
  }
  retry() { // brief outages (wifi hiccup, broker restart) should not end the match
    if (this.dead) return;
    if (this.tries >= 6) { this.onClose && this.onClose(); return; }
    const wait = Math.min(8000, 700 * Math.pow(1.8, this.tries++));
    this.reT = setTimeout(() => { if (!this.dead) this.open().then(() => { this.tries = 0; }).catch(() => this.retry()); }, wait);
  }
  // --- packet plumbing ---
  str(s) { const b = new TextEncoder().encode(s), o = new Uint8Array(b.length + 2); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; }
  pkt(type, flags, ...parts) {
    let n = 0; for (const p of parts) n += p.length;
    const rl = []; let x = n; do { let d = x % 128; x = Math.floor(x / 128); rl.push(x > 0 ? d | 128 : d); } while (x > 0);
    const out = new Uint8Array(1 + rl.length + n); out[0] = (type << 4) | flags; out.set(rl, 1);
    let o = 1 + rl.length; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  raw(b) { if (this.ws && this.ws.readyState === 1) this.ws.send(b); }
  feed(chunk, done) {
    const merged = new Uint8Array(this.buf.length + chunk.length); merged.set(this.buf); merged.set(chunk, this.buf.length); this.buf = merged;
    for (;;) { // a websocket frame can hold part of a packet, or several
      if (this.buf.length < 2) return;
      let n = 0, mul = 1, i = 1, b;
      do { if (i >= this.buf.length || i > 4) return; b = this.buf[i++]; n += (b & 127) * mul; mul *= 128; } while (b & 128);
      if (this.buf.length < i + n) return;
      const type = this.buf[0] >> 4, flags = this.buf[0] & 15, body = this.buf.subarray(i, i + n);
      this.buf = this.buf.slice(i + n);
      this.packet(type, flags, body, done);
    }
  }
  packet(type, flags, body, done) {
    if (type === 2) { // CONNACK
      if (body[1] !== 0) { done(new Error('Relay refused the connection (code ' + body[1] + ')')); try { this.ws.close(); } catch (e) { } return; }
      this.raw(this.pkt(8, 2, new Uint8Array([0, 1]), this.str(this.topic), new Uint8Array([0])));
    } else if (type === 9) { // SUBACK — the room pipe is live
      if (body[2] >= 0x80) { done(new Error('Relay refused the room channel')); return; }
      this.ready = true; this.tries = 0; this.startPing(); done(null);
    } else if (type === 3) { // PUBLISH
      let p = 0; const tl = (body[0] << 8) | body[1]; p = 2 + tl;
      if (((flags >> 1) & 3) > 0) p += 2;
      let msg; try { msg = JSON.parse(new TextDecoder().decode(body.subarray(p))); } catch (e) { return; }
      try { this.onMsg(msg); } catch (e) { console.warn('net message failed', e); } // a bad frame must not kill the socket
    }
  }
  startPing() { this.stopPing(); this.pingT = setInterval(() => this.raw(this.pkt(12, 0)), 20000); }
  stopPing() { clearInterval(this.pingT); this.pingT = 0; }
  send(obj) { if (this.ready) this.raw(this.pkt(3, 0, this.str(this.topic), new TextEncoder().encode(JSON.stringify(obj)))); }
  close() { this.dead = true; clearTimeout(this.reT); this.stopPing(); try { this.ws && this.ws.close(); } catch (e) { } this.ws = null; }
}

// Relays, in the order a new room tries them. The letter is the first character of every
// room code, so a player joining by code connects to the same relay the host is on
// instead of silently landing somewhere else.
const PUBLIC_RELAYS = [
  { k: 'A', name: 'public relay A', kind: 'mqtt', url: 'wss://broker.emqx.io:8084/mqtt' },
  { k: 'B', name: 'public relay B', kind: 'mqtt', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { k: 'C', name: 'public relay C', kind: 'mqtt', url: 'wss://test.mosquitto.org:8081/mqtt' },
];
function relayList() {
  if (Array.isArray(window.BK_RELAYS) && window.BK_RELAYS.length) return window.BK_RELAYS; // dev/self-host override
  const C = window.BK_CONFIG || {}, out = [];
  if (C.wsUrl) out.push({ k: 'S', name: 'this site\'s relay', kind: 'ws', url: C.wsUrl });
  else if (C.supabaseUrl && C.supabaseKey) out.push({ k: 'S', name: 'this site\'s Supabase project', kind: 'supabase', url: C.supabaseUrl, key: C.supabaseKey });
  return out.concat(PUBLIC_RELAYS);
}
function makeRelay(r) {
  return r.kind === 'ws' ? new WSTransport(r.url)
    : r.kind === 'supabase' ? new SupabaseTransport(r.url, r.key)
      : r.kind === 'local' ? new LocalTransport() : new MQTTTransport(r.url);
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomCode = r => r.k + Array.from({ length: 4 }, () => CODE_CHARS[randi(0, CODE_CHARS.length - 1)]).join('');

// WebRTC mesh: peer-to-peer data channels, using any of the transports above only for signaling.
// Game messages go over the data channels; until a channel to a peer is open they fall back to the signaling pipe.
class RTCTransport {
  constructor(signal) { this.sig = signal; this.pcs = new Map(); this.chs = new Map(); this.pendingIce = new Map(); this.seq = 0; this.seen = new Map(); this.openAt = new Map(); }
  async connect(room, onMsg, myId) {
    this.myId = myId; this.onMsg = onMsg;
    if (!('RTCPeerConnection' in window)) throw new Error('WebRTC is not available in this browser');
    await this.sig.connect(room, m => this.onSignal(m), myId);
    this.sig.onClose = () => { if (this.openCount() === 0 && this.onClose) this.onClose(); }; // P2P keeps going if the signaling server drops
    this.hi(); this.hiTimer = setInterval(() => this.hi(), 2000);
  }
  hi() { this.sig.send({ t: 'rtc-hi', from: this.myId }); }
  onSignal(m) {
    if (!m) return;
    if (m.t === 'rtc-hi') { if (m.from !== this.myId && !this.pcs.has(m.from) && this.myId < m.from) this.offer(m.from); return; }
    if (m.t && m.t.startsWith('rtc-')) { if (m.to === this.myId) this.handle(m); return; }
    if (this.dup(m)) return; // the same message can arrive by both paths while a channel is settling
    this.onMsg(m);
  }
  pc(peer) {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
        // open TURN, so players behind a strict NAT still get a direct channel; if it is
        // unreachable the data simply keeps flowing over the relay instead
        { urls: ['turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443'], username: 'openrelayproject', credential: 'openrelayproject' },
      ], iceCandidatePoolSize: 2,
    });
    pc.onicecandidate = ev => { if (ev.candidate) this.sig.send({ t: 'rtc-ice', from: this.myId, to: peer, c: ev.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(peer); };
    this.pcs.set(peer, pc); return pc;
  }
  bind(peer, ch) {
    this.chs.set(peer, ch);
    const mark = () => this.openAt.set(peer, performance.now());
    if (ch.readyState === 'open') mark(); else ch.onopen = mark;
    ch.onmessage = ev => { try { const m = JSON.parse(ev.data); if (!this.dup(m)) this.onMsg(m); } catch (e) { } };
    ch.onclose = () => this.drop(peer);
  }
  // Each sender numbers its messages, so a message carried by both the data channel and
  // the relay is applied once — dropping the relayed copy on sight used to lose a message
  // whenever one side saw its channel open a moment before the other did.
  dup(m) {
    if (!m || !m.from || m._n == null) return false;
    let s = this.seen.get(m.from); if (!s) { s = new Set(); this.seen.set(m.from, s); }
    if (s.has(m._n)) return true;
    s.add(m._n);
    if (s.size > 400) { const it = s.values(); for (let i = 0; i < 150; i++) s.delete(it.next().value); }
    return false;
  }
  async offer(peer) {
    const pc = this.pc(peer); this.bind(peer, pc.createDataChannel('game', { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    this.sig.send({ t: 'rtc-offer', from: this.myId, to: peer, sdp: pc.localDescription.toJSON() });
  }
  async handle(m) {
    try {
      if (m.t === 'rtc-offer') {
        if (this.pcs.has(m.from)) this.pcs.get(m.from).close();
        const pc = this.pc(m.from); pc.ondatachannel = ev => this.bind(m.from, ev.channel);
        await pc.setRemoteDescription(m.sdp); await this.flushIce(m.from);
        await pc.setLocalDescription(await pc.createAnswer());
        this.sig.send({ t: 'rtc-answer', from: this.myId, to: m.from, sdp: pc.localDescription.toJSON() });
      } else if (m.t === 'rtc-answer') { const pc = this.pcs.get(m.from); if (pc) { await pc.setRemoteDescription(m.sdp); await this.flushIce(m.from); } }
      else if (m.t === 'rtc-ice') {
        const pc = this.pcs.get(m.from);
        if (pc && pc.remoteDescription) await pc.addIceCandidate(m.c); else { const q = this.pendingIce.get(m.from) || []; q.push(m.c); this.pendingIce.set(m.from, q); }
      }
    } catch (e) { console.warn('rtc', e); }
  }
  async flushIce(peer) { const pc = this.pcs.get(peer), q = this.pendingIce.get(peer) || []; this.pendingIce.delete(peer); for (const c of q) { try { await pc.addIceCandidate(c); } catch (e) { } } }
  drop(peer) {
    if (!this.pcs.has(peer)) return;
    try { this.pcs.get(peer).close(); } catch (e) { } this.pcs.delete(peer); this.chs.delete(peer); this.openAt.delete(peer);
    this.onMsg({ t: '_leave', id: peer });
  }
  openCount() { let n = 0; for (const c of this.chs.values()) if (c.readyState === 'open') n++; return n; }
  send(obj) {
    const m = Object.assign({ _n: ++this.seq }, obj), txt = JSON.stringify(m);
    let needSig = this.chs.size === 0;
    for (const [peer, ch] of this.chs) {
      if (ch.readyState !== 'open') { needSig = true; continue; }
      ch.send(txt);
      if (performance.now() - (this.openAt.get(peer) || 0) < 2500) needSig = true; // overlap while the peer switches over
    }
    if (needSig) this.sig.send(Object.assign({ via: 'sig' }, m));
  }
  close() { clearInterval(this.hiTimer); for (const p of [...this.pcs.keys()]) { try { this.pcs.get(p).close(); } catch (e) { } } this.pcs.clear(); this.chs.clear(); this.sig.close(); }
}

const Net = {
  t: null, room: null, me: null, peers: new Map(), hostId: null, queue: [], flushT: 0, helloT: 0, lobbyT: 0,
  lobby: { teams: {}, settings: { size: 3, diff: 'pro', rounds: 2, time: 180, map: 'classic' }, inMatch: false, queue: false, autoT: -1 },
  online() { return !!this.t; },
  isHost() { return this.me && this.hostId === this.me.id; },
  // Online play, one path: pick a relay, open it, then upgrade to peer-to-peer data
  // channels on top of it. code === null creates a room (and returns its new code);
  // otherwise the code's first letter decides which relay to open.
  async auto(code, opts) {
    const list = relayList(), wanted = code ? list.filter(r => r.k === code[0]) : list;
    if (code && !wanted.length) throw new Error('Room code ' + code + ' belongs to a relay this version does not know — check the code, or use the invite link.');
    let last = null;
    for (const r of wanted) {
      const room = code || (opts.fixed ? r.k + opts.fixed : roomCode(r));
      opts.onStage && opts.onStage((code ? 'Joining ' : 'Opening ') + 'room over ' + r.name + '…');
      try {
        await this.open(new RTCTransport(makeRelay(r)), 'auto', room, opts);
        this.relay = r; return room;
      } catch (e) { last = e; this.leave(); }
    }
    const why = last && last.message ? last.message : 'no relay answered';
    throw new Error(code
      ? 'Could not reach the relay this room uses (' + why + '). The host can create a new room — their code will move to another relay.'
      : 'No relay could be reached (' + why + '). Check this device\'s internet connection; a network that blocks everything but ports 80 and 443 can block these.');
  },
  async join(kind, room, opts) { // manual override kept for self-hosted relays and local-tab testing
    const base = kind === 'ws' || kind === 'rtc-ws' ? new WSTransport(opts.url) : kind === 'supabase' || kind === 'rtc-supabase' ? new SupabaseTransport(opts.sbUrl, opts.sbKey) : new LocalTransport();
    this.relay = { k: '', name: kind };
    await this.open(kind.startsWith('rtc') ? new RTCTransport(base) : base, kind, room, opts);
  },
  async open(t, kind, room, opts) {
    this.leave();
    this.me = { id: uid(), name: opts.name || 'Player', joinedAt: Date.now() + Math.random(), ready: false };
    this.room = room; this.peers.clear(); this.hostId = this.me.id; this.kind = kind;
    this.lobby = { teams: { [this.me.id]: 'red' }, settings: { size: 3, diff: 'pro', rounds: 2, time: 180, map: opts.map || 'classic', bots: 'fill' }, inMatch: false, queue: !!opts.queue, autoT: -1 };
    try { await t.connect(room, m => this.onRaw(m), this.me.id); }
    catch (e) { try { t.close(); } catch (e2) { } throw e; } // never leave a half-open socket behind
    t.onClose = () => { if (this.t === t) { this.t = null; UI.netLost('The connection dropped and could not be restored.'); } };
    this.t = t; this.hello();
  },
  // what to show the player about how their traffic is travelling
  link() {
    const n = this.t && this.t.openCount ? this.t.openCount() : 0;
    return { peers: this.peers.size, p2p: n, relay: (this.relay && this.relay.name) || 'relay' };
  },
  leave() {
    if (this.t) { try { this.sendNow({ t: 'bye' }); } catch (e) { } this.t.close(); }
    this.t = null; this.peers.clear(); this.queue = [];
  },
  hello() { this.sendNow({ t: 'hello', name: this.me.name, at: this.me.joinedAt, ready: !!this.me.ready }); },
  setReady(v) { this.me.ready = !!v; this.hello(); UI.renderLobby(); },
  sendNow(m) { if (!this.t) return; m.from = this.me.id; this.t.send(m); },
  send(m) { if (!this.t) return; this.queue.push(m); },
  flush() { if (!this.t || !this.queue.length) return; this.t.send({ b: this.queue, from: this.me.id }); this.queue = []; },
  onRaw(m) {
    if (!m) return;
    if (m.t === '_leave') { this.dropPeer(m.id); return; }
    const from = m.from; if (!from || from === this.me.id) return;
    let p = this.peers.get(from);
    if (!p) { p = { id: from, name: '…', joinedAt: Infinity, seen: 0 }; this.peers.set(from, p); }
    p.seen = performance.now();
    const list = m.b || [m];
    for (const x of list) this.onMsg(x, from, p);
  },
  dropPeer(id) {
    if (!this.peers.has(id)) return; const p = this.peers.get(id); this.peers.delete(id);
    const wasHost = id === this.hostId; this.electHost();
    if (this.isHost()) { delete this.lobby.teams[id]; this.pushLobby(); }
    Game.onPeerLeft(id, wasHost, p);
    UI.renderLobby();
  },
  electHost() {
    let best = this.me;
    for (const p of this.peers.values()) if (p.joinedAt < best.joinedAt || (p.joinedAt === best.joinedAt && p.id < best.id)) best = p;
    const changed = this.hostId !== best.id; this.hostId = best.id;
    if (changed && this.isHost()) { // ensure every peer has a team
      for (const id of [this.me.id, ...this.peers.keys()]) if (!this.lobby.teams[id]) this.lobby.teams[id] = this.smallerTeam();
      this.pushLobby();
    }
  },
  smallerTeam() { let r = 0, b = 0; for (const t of Object.values(this.lobby.teams)) t === 'red' ? r++ : b++; return r <= b ? 'red' : 'blue'; },
  onMsg(m, from, p) {
    switch (m.t) {
      case 'hello': {
        const isNew = p.joinedAt === Infinity, wasReady = p.ready; p.name = String(m.name || 'Player').slice(0, 16); p.joinedAt = m.at; p.ready = !!m.ready;
        if (isNew) this.hello();
        this.electHost();
        if (this.isHost() && !this.lobby.teams[from]) { this.lobby.teams[from] = this.smallerTeam(); this.pushLobby(); }
        if (isNew) Game.onPeerBack(from);
        if (isNew || wasReady !== p.ready) UI.renderLobby();
        break;
      }
      case 'bye': this.dropPeer(from); break;
      case 'lobby': if (from === this.hostId) { this.lobby = m.lobby; UI.renderLobby(); UI.maybeJoinMatch(this.lobby.match); } break;
      case 'teamReq': if (this.isHost()) { this.lobby.teams[from] = m.team === 'blue' ? 'blue' : 'red'; this.pushLobby(); } break;
      default: Game.onNet(m, from);
    }
  },
  pushLobby() { if (!this.t) return; this.sendNow({ t: 'lobby', lobby: this.lobby }); UI.renderLobby(); },
  tick(dt) {
    if (!this.t) return;
    this.helloT -= dt; if (this.helloT <= 0) { this.helloT = 1; this.hello(); }
    const now = performance.now();
    for (const [id, p] of this.peers) if (now - p.seen > 12000) this.dropPeer(id);
    if (this.isHost()) {
      this.lobbyT -= dt; if (this.lobbyT <= 0) { this.lobbyT = 2; this.pushLobby(); }
      if (this.lobby.queue && !this.lobby.inMatch) { // quick queue: auto start when 2+ humans
        if (this.peers.size >= 1) { if (this.lobby.autoT < 0) this.lobby.autoT = 10; this.lobby.autoT -= dt; if (this.lobby.autoT <= 0) { this.lobby.autoT = -1; UI.hostStart(); } }
        else this.lobby.autoT = -1;
      }
    }
    this.flushT -= dt; if (this.flushT <= 0) { this.flushT = 1 / 20; this.flush(); }
  },
};
