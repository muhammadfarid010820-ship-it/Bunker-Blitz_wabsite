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

// WebRTC mesh: peer-to-peer data channels, using any of the transports above only for signaling.
// Game messages go over the data channels; until a channel to a peer is open they fall back to the signaling pipe.
class RTCTransport {
  constructor(signal) { this.sig = signal; this.pcs = new Map(); this.chs = new Map(); this.pendingIce = new Map(); }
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
    if (m.via === 'sig' && this.chs.has(m.from) && this.chs.get(m.from).readyState === 'open') return; // already arriving by data channel
    this.onMsg(m);
  }
  pc(peer) {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] });
    pc.onicecandidate = ev => { if (ev.candidate) this.sig.send({ t: 'rtc-ice', from: this.myId, to: peer, c: ev.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(peer); };
    this.pcs.set(peer, pc); return pc;
  }
  bind(peer, ch) {
    this.chs.set(peer, ch);
    ch.onmessage = ev => { try { this.onMsg(JSON.parse(ev.data)); } catch (e) { } };
    ch.onclose = () => this.drop(peer);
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
    try { this.pcs.get(peer).close(); } catch (e) { } this.pcs.delete(peer); this.chs.delete(peer);
    this.onMsg({ t: '_leave', id: peer });
  }
  openCount() { let n = 0; for (const c of this.chs.values()) if (c.readyState === 'open') n++; return n; }
  send(obj) {
    const txt = JSON.stringify(obj); let needSig = false;
    for (const [peer, ch] of this.chs) { if (ch.readyState === 'open') ch.send(txt); else needSig = true; }
    if (needSig || this.chs.size === 0) this.sig.send(Object.assign({ via: 'sig' }, obj));
  }
  close() { clearInterval(this.hiTimer); for (const p of [...this.pcs.keys()]) { try { this.pcs.get(p).close(); } catch (e) { } } this.pcs.clear(); this.chs.clear(); this.sig.close(); }
}

const Net = {
  t: null, room: null, me: null, peers: new Map(), hostId: null, queue: [], flushT: 0, helloT: 0, lobbyT: 0,
  lobby: { teams: {}, settings: { size: 3, diff: 'pro', rounds: 2, time: 180, map: 'classic' }, inMatch: false, queue: false, autoT: -1 },
  online() { return !!this.t; },
  isHost() { return this.me && this.hostId === this.me.id; },
  async join(kind, room, opts) {
    this.leave();
    this.me = { id: uid(), name: opts.name || 'Player', joinedAt: Date.now() + Math.random(), ready: false };
    this.room = room; this.peers.clear(); this.hostId = this.me.id;
    this.lobby = { teams: { [this.me.id]: 'red' }, settings: { size: 3, diff: 'pro', rounds: 2, time: 180, map: 'classic' }, inMatch: false, queue: !!opts.queue, autoT: -1 };
    const base = kind === 'ws' || kind === 'rtc-ws' ? new WSTransport(opts.url) : kind === 'supabase' ? new SupabaseTransport(opts.sbUrl, opts.sbKey) : new LocalTransport();
    const t = kind.startsWith('rtc') ? new RTCTransport(base) : base;
    this.kind = kind;
    await t.connect(room, m => this.onRaw(m), this.me.id);
    t.onClose = () => { if (this.t === t) { this.t = null; UI.netLost('Connection to the server closed.'); } };
    this.t = t; this.hello();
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
        if (isNew || wasReady !== p.ready) UI.renderLobby();
        break;
      }
      case 'bye': this.dropPeer(from); break;
      case 'lobby': if (from === this.hostId) { this.lobby = m.lobby; UI.renderLobby(); } break;
      case 'teamReq': if (this.isHost()) { this.lobby.teams[from] = m.team === 'blue' ? 'blue' : 'red'; this.pushLobby(); } break;
      default: Game.onNet(m, from);
    }
  },
  pushLobby() { if (!this.t) return; this.sendNow({ t: 'lobby', lobby: this.lobby }); UI.renderLobby(); },
  tick(dt) {
    if (!this.t) return;
    this.helloT -= dt; if (this.helloT <= 0) { this.helloT = 1; this.hello(); }
    const now = performance.now();
    for (const [id, p] of this.peers) if (now - p.seen > 5000) this.dropPeer(id);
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
