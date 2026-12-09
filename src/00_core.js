// ============================================================
// 00_core.js — imports, helpers, constants, settings, audio
// ============================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const uid = () => Math.random().toString(36).slice(2, 10);
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// Field: x is width (sidelines at ±hw), z is length (red base at -z, blue base at +z)
const FIELD = { hw: 18, hl: 25, netX: 19.6, netZ: 27.2 }; // updated by loadMap()
const TEAMS = {
  red:  { key: 'red',  label: 'RED',  jersey: 0xe0383a, ui: '#ff5a4e', paint: 0xffd21f, spawnZ: -23.4 },
  blue: { key: 'blue', label: 'BLUE', jersey: 0x2457e8, ui: '#4b86ff', paint: 0xff3fc8, spawnZ: 23.4 },
};
const other = t => t === 'red' ? 'blue' : 'red';
const BALL_SPEED = 86;      // m/s (~280 fps)
const GRAV = 9.81;
const EYE_STAND = 1.62, EYE_CROUCH = 1.0, EYE_PRONE = 0.4;
const PR = 0.32;            // player collision radius
const HIT_R = 0.27;         // hitbox capsule radius
const LEAN_DIST = 0.5;
const HOPPER_MAX = 200, POD_SIZE = 100, PODS_START = 4;

// fwd/right from yaw (three.js: yaw 0 looks down -z)
const fwdX = y => -Math.sin(y), fwdZ = y => -Math.cos(y);
const rightX = y => Math.cos(y), rightZ = y => -Math.sin(y);
const yawFrom = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- settings ----------
const Settings = {
  data: { sens: 1, fov: 92, vol: 0.8, mute: false, quality: 'auto', autoLevel: 'medium', invertY: false, name: 'Player', fireMode: 'auto', showFps: false, crouchMode: 'hold', proneMode: 'toggle', leanMode: 'hold' },
  load() { try { Object.assign(this.data, JSON.parse(localStorage.getItem('bk_settings') || '{}')); } catch (e) { } },
  save() { try { localStorage.setItem('bk_settings', JSON.stringify(this.data)); } catch (e) { } },
};
Settings.load();
const IS_TOUCH = ('ontouchstart' in window) && matchMedia('(pointer: coarse)').matches;
if (IS_TOUCH && (() => { try { return !localStorage.getItem('bk_settings'); } catch (e) { return true; } })()) Settings.data.quality = 'medium';

// ---------- Web Audio (all synthesized) ----------
const Sfx = {
  ctx: null, master: null, noise: null, voices: 0, muted: false,
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => { }); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    try { this.ctx = new C(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = Settings.data.mute ? 0 : Settings.data.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; }
    this.noise = b;
    // brown noise for wind
    const bb = c.createBuffer(1, len, c.sampleRate), bd = bb.getChannelData(0);
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
    const src = c.createBufferSource(); src.buffer = bb; src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const g = c.createGain(); g.gain.value = 0.11;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 0.05; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    src.connect(lp); lp.connect(g); g.connect(this.master); src.start();
    if (c.state !== 'running') c.resume().catch(() => { });
  },
  setVol() { if (this.master) this.master.gain.value = Settings.data.mute ? 0 : Settings.data.vol; },
  listener(cam) {
    if (!this.ctx) return;
    const L = this.ctx.listener, p = cam.position, t = this.ctx.currentTime;
    const f = (this._f || (this._f = new V3())).set(0, 0, -1).applyQuaternion(cam.quaternion), u = (this._u || (this._u = new V3())).set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) {
      L.positionX.setValueAtTime(p.x, t); L.positionY.setValueAtTime(p.y, t); L.positionZ.setValueAtTime(p.z, t);
      L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t);
      L.upX.setValueAtTime(u.x, t); L.upY.setValueAtTime(u.y, t); L.upZ.setValueAtTime(u.z, t);
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  },
  ok() { return this.ctx && this.ctx.state === 'running' && !this.muted && this.voices < 48; },
  dest(pos, vol = 1, dur = 0.3) {
    const c = this.ctx, g = c.createGain(); g.gain.value = vol;
    if (pos) {
      const pn = c.createPanner(); pn.panningModel = 'equalpower'; pn.distanceModel = 'inverse';
      pn.refDistance = 3; pn.rolloffFactor = 1.1; pn.maxDistance = 200;
      if (pn.positionX) { pn.positionX.value = pos.x; pn.positionY.value = pos.y; pn.positionZ.value = pos.z; } else pn.setPosition(pos.x, pos.y, pos.z);
      g.connect(pn); pn.connect(this.master);
    } else g.connect(this.master);
    this.voices++; setTimeout(() => this.voices--, dur * 1000 + 60);
    return g;
  },
  nz(dest, t, dur, type, freq, q, peak, rate = 1) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.03); return f;
  },
  tn(dest, t, dur, type, f0, f1, peak, atk = 0.004) {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.03); return o;
  },
  pop(pos, local) { // electronic marker shot: pneumatic pop + bolt click
    if (!this.ok()) return; const t = this.ctx.currentTime, r = rand(0.93, 1.07);
    const d = this.dest(local ? null : pos, local ? 0.5 : 1.0, 0.12);
    this.nz(d, t, 0.06, 'bandpass', 1350 * r, 1.1, 0.9); this.tn(d, t, 0.08, 'sine', 190 * r, 50, 0.8);
    this.nz(d, t + 0.002, 0.02, 'highpass', 5200, 0.7, 0.3); this.tn(d, t, 0.014, 'square', 2600 * r, 1300, 0.07);
  },
  splat(pos, kind) {
    if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, kind === 'player' ? 1.4 : 1.0, 0.2);
    if (kind === 'bunker') { this.tn(d, t, 0.11, 'sine', 120, 60, 0.9); this.nz(d, t, 0.07, 'lowpass', 1100, 0.8, 0.7); }
    else if (kind === 'player') { this.nz(d, t, 0.09, 'bandpass', 900, 0.9, 1); this.tn(d, t, 0.06, 'triangle', 260, 90, 0.6); }
    else this.nz(d, t, 0.06, 'lowpass', 700, 0.7, 0.45);
  },
  whiz(pos) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, 0.9, 0.2); const f = this.nz(d, t, 0.16, 'bandpass', 2400, 4, 0.5); f.frequency.exponentialRampToValueAtTime(900, t + 0.16); },
  step(pos, local) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(local ? null : pos, local ? 0.18 : 0.5, 0.1); this.nz(d, t, 0.07, 'lowpass', rand(500, 800), 0.6, 0.5); },
  tick(hi) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.35, 0.1); this.tn(d, t, 0.07, 'sine', hi ? 1320 : 990, 0, 0.6); },
  horn() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.32, 1); [220, 277, 330].forEach(f => this.tn(d, t, 0.85, 'sawtooth', f, 0, 0.25, 0.02)); },
  buzzer() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.3, 1.2); [174, 185].forEach(f => this.tn(d, t, 1.1, 'square', f, 0, 0.18, 0.02)); },
  whistle() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.22, 0.6); const o = this.tn(d, t, 0.45, 'sine', 2900, 0, 0.5, 0.01); const l = this.ctx.createOscillator(); l.frequency.value = 28; const lg = this.ctx.createGain(); lg.gain.value = 120; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + 0.5); },
  elim() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.4, 0.5); this.tn(d, t, 0.12, 'triangle', 880, 0, 0.6); this.tn(d, t + 0.09, 0.22, 'triangle', 1320, 0, 0.6); },
  out() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.45, 0.8); this.tn(d, t, 0.6, 'sawtooth', 420, 90, 0.35); this.nz(d, t, 0.15, 'bandpass', 900, 0.9, 0.9); },
  hit() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.35, 0.1); this.tn(d, t, 0.05, 'square', 1800, 1500, 0.25); },
  dry() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.3, 0.1); this.tn(d, t, 0.02, 'square', 3200, 2000, 0.2); },
  // pod reload: lid flip, pod cap pop, ~0.5 s of paintballs pouring/rattling, lid snap
  reload() {
    if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.42, 1.4);
    this.tn(d, t + 0.02, 0.04, 'square', 700, 320, 0.12); this.nz(d, t + 0.02, 0.03, 'highpass', 3000, 0.7, 0.25);
    this.tn(d, t + 0.22, 0.03, 'triangle', 1400, 700, 0.18); this.nz(d, t + 0.22, 0.04, 'bandpass', 2200, 2, 0.3);
    for (let i = 0; i < 26; i++) this.nz(d, t + 0.32 + i * 0.022 + Math.random() * 0.02, 0.035, 'bandpass', rand(1600, 3600), 2.4, rand(0.12, 0.3));
    this.nz(d, t + 0.32, 0.6, 'lowpass', 900, 0.6, 0.12);
    this.tn(d, t + 1.05, 0.04, 'square', 950, 480, 0.14);
  },
  stance(down) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.3, 0.3); this.nz(d, t, 0.16, 'bandpass', down ? 700 : 1100, 0.8, 0.45, 0.6); this.nz(d, t + 0.06, 0.1, 'lowpass', 400, 0.7, 0.3); },
  slide(pos, local) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(local ? null : pos, local ? 0.45 : 0.9, 0.8); const f = this.nz(d, t, 0.62, 'bandpass', 1500, 0.7, 0.6, 0.8); f.frequency.exponentialRampToValueAtTime(500, t + 0.6); this.nz(d, t, 0.3, 'lowpass', 300, 0.7, 0.5); },
  radio() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.18, 0.2); this.nz(d, t, 0.05, 'bandpass', 2400, 3, 0.4); this.tn(d, t + 0.02, 0.04, 'square', 1700, 0, 0.12); },
  ui() { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(null, 0.2, 0.1); this.tn(d, t, 0.05, 'sine', 700, 1000, 0.4); },
};
