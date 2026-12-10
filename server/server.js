// Breakout Speedball — realtime room relay + static file server
// ------------------------------------------------------------
// Usage:   npm install   (installs "ws")
//          npm start     (or: node server/server.js)
// Then open http://localhost:8080 in several browsers/devices, choose
// "Multiplayer room" -> Connection "WebSocket server", and join the same code.
//
// The server is intentionally dumb: it groups sockets by room code and relays
// every message to the other members of that room. Game authority (teams,
// bots, eliminations, rounds) lives in the elected host client, so the server
// needs no game logic and can be deployed anywhere Node runs (Fly, Render,
// Railway, a VPS…). Put it behind TLS and clients will use wss:// automatically.

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

const PORT = +(process.env.PORT || 8080);
const ROOT = path.resolve(process.env.STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));
const MAX_ROOM = 16, MAX_MSG = 64 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end('ok ' + rooms.size + ' rooms'); return; }
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// Optional origin allow-list, e.g. ALLOWED_ORIGINS=https://breakout-speedball.vercel.app,https://my-domain.com
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const wss = new WebSocketServer({
  server, maxPayload: MAX_MSG,
  verifyClient: ({ origin }) => !ALLOWED.length || ALLOWED.includes(origin) || /\.vercel\.app$/.test(origin || '') && ALLOWED.includes('*.vercel.app'),
});
const rooms = new Map(); // code -> Set<ws>

function leave(ws) {
  const set = rooms.get(ws.room); if (!set) return;
  set.delete(ws);
  const note = JSON.stringify({ t: '_leave', id: ws.peerId });
  for (const o of set) if (o.readyState === 1) o.send(note);
  if (!set.size) rooms.delete(ws.room);
}

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => ws.isAlive = true);
  ws.on('message', (buf) => {
    const text = buf.toString();
    if (!ws.room) {
      let m; try { m = JSON.parse(text); } catch (e) { return; }
      if (m.t !== '_join' || typeof m.room !== 'string') return;
      const code = m.room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (!code) return;
      let set = rooms.get(code); if (!set) rooms.set(code, set = new Set());
      if (set.size >= MAX_ROOM) { ws.send(JSON.stringify({ t: '_full' })); ws.close(); return; }
      ws.room = code; ws.peerId = String(m.id || '').slice(0, 24); set.add(ws);
      return;
    }
    const set = rooms.get(ws.room); if (!set) return;
    for (const o of set) if (o !== ws && o.readyState === 1) o.send(text);
  });
  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 15000);

server.listen(PORT, () => console.log(`Breakout Speedball running on http://localhost:${PORT}  (WebSocket on the same port)`));
