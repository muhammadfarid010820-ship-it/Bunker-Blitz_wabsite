// ============================================================
// 10_world.js — renderer + post, lighting, sky, scenery, arena (per map),
// bunkers, colliders, raycasts, splats, particles, quality presets
// ============================================================
const R = { renderer: null, scene: null, camera: null, vmScene: null, vmCam: null, sun: null, hemi: null, sky: null, trees: null, hfov: Settings.data.fov, composer: null, bloom: null, vmPass: null, maxAniso: 8, nativeAA: true, frame: 0, renderScale: 1, level: 'medium' };
const World = { bunkers: [], byId: {}, solid: [], mapId: null, map: null, arena: null, decor: [] };
// Presets. pixel ratio caps follow the brief: 1.5 on High, 1.0 on Low/Medium. shadowEvery = shadow map refresh cadence (frames)
const QUALITY = {
  low:    { prCap: 1,   shadow: 512,  shadowEvery: 2, composer: false, bloom: false, trees: 0.45, splats: 120, particles: 0.5, label: 'Low' },
  medium: { prCap: 1,   shadow: 1024, shadowEvery: 2, composer: false, bloom: false, trees: 0.75, splats: 180, particles: 0.8, label: 'Medium' },
  high:   { prCap: 1.5, shadow: 1024, shadowEvery: 1, composer: true,  bloom: true,  trees: 1,    splats: 240, particles: 1,   label: 'High' },
};
const qualityLevel = () => Settings.data.quality === 'auto' ? (Settings.data.autoLevel || 'medium') : (QUALITY[Settings.data.quality] ? Settings.data.quality : 'medium');
const Q = () => QUALITY[qualityLevel()];

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = R.maxAniso || 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
// bake a mesh-like part into a plain non-indexed geometry (position/normal/uv + optional vertex colour) for merging
const _bakeCol = new THREE.Color();
function bakeGeo(geo, matrix, color) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (matrix) g.applyMatrix4(matrix);
  if (color !== undefined) {
    _bakeCol.set(color); const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = _bakeCol.r; a[i * 3 + 1] = _bakeCol.g; a[i * 3 + 2] = _bakeCol.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  return g;
}
function mergeParts(parts) { const m = mergeGeometries(parts); parts.forEach(p => p.dispose()); return m; }

function initRenderer() {
  R.level = qualityLevel(); R.nativeAA = R.level !== 'low';
  const r = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: R.nativeAA, powerPreference: 'high-performance', stencil: false });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.02;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  r.info.autoReset = false;
  R.renderer = r; R.maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());
  R.scene = new THREE.Scene();
  R.scene.fog = new THREE.FogExp2(0xcfdae2, 0.005);
  R.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 700);
  R.camera.rotation.order = 'YXZ';
  R.vmScene = new THREE.Scene();
  R.vmCam = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.01, 5);
  addEventListener('resize', onResize);
  onResize();
}
function hToV(hfovDeg, aspect) { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(hfovDeg) / 2) / aspect)); }
function onResize() {
  const w = innerWidth, h = innerHeight;
  R.renderer.setSize(w, h, false);
  if (R.composer) R.composer.setSize(w, h);
  R.camera.aspect = w / h; R.vmCam.aspect = w / h;
  R.camera.fov = clamp(hToV(R.hfov, w / h), 40, 105); R.camera.updateProjectionMatrix();
  R.vmCam.fov = clamp(hToV(88, w / h), 50, 90); R.vmCam.updateProjectionMatrix();
  const o = $('#splatOverlay'); if (o) { o.width = Math.min(w, 1280); o.height = Math.round(o.width * h / w); }
}
// High: scene -> viewmodel -> bloom -> tone map, through a 4x MSAA half-float target.
// Low/Medium: draw straight to the canvas (native MSAA on Medium), the cheapest path.
function buildComposer() {
  const q = Q(), r = R.renderer;
  if (R.composer) { R.composer.renderTarget1.dispose(); R.composer.renderTarget2.dispose(); R.composer.dispose(); R.composer = null; }
  if (R.bloom) { R.bloom.dispose(); R.bloom = null; }
  const need = q.composer || (R.level === 'medium' && !R.nativeAA);
  if (!need) { R.sky.material.uniforms.uLinear.value = 0; return; }
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  const c = new EffectComposer(r, rt);
  c.addPass(new RenderPass(R.scene, R.camera));
  const vp = new RenderPass(R.vmScene, R.vmCam); vp.clear = false; vp.clearDepth = true; c.addPass(vp); R.vmPass = vp;
  if (q.bloom) { R.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.3, 0.45, 0.92); c.addPass(R.bloom); }
  c.addPass(new OutputPass());
  R.composer = c; R.sky.material.uniforms.uLinear.value = 1;
  c.setPixelRatio(r.getPixelRatio()); c.setSize(innerWidth, innerHeight);
}
// live, no reload: pixel ratio, shadow map, composer/bloom, tree count, splat + particle budgets
function applyQuality() {
  R.level = qualityLevel();
  const q = Q(), r = R.renderer, dpr = window.devicePixelRatio || 1;
  r.setPixelRatio(Math.min(dpr, q.prCap) * R.renderScale);
  if (R.sun) {
    R.sun.castShadow = true;
    if (R.sun.shadow.mapSize.x !== q.shadow) { R.sun.shadow.mapSize.set(q.shadow, q.shadow); if (R.sun.shadow.map) { R.sun.shadow.map.dispose(); R.sun.shadow.map = null; } }
    r.shadowMap.needsUpdate = true;
  }
  if (R.trees) R.trees.count = Math.floor(R.trees.userData.max * q.trees);
  Splats.setCap(q.splats); Particles.k = q.particles;
  buildComposer(); onResize();
}
function renderFrame(showVM) {
  const r = R.renderer, q = Q();
  r.info.reset(); R.frame++;
  if (R.frame % q.shadowEvery === 0) r.shadowMap.needsUpdate = true;
  if (R.composer) { R.vmPass.enabled = showVM; R.composer.render(); return; }
  r.autoClear = true; r.render(R.scene, R.camera);
  if (showVM) { r.autoClear = false; r.clearDepth(); r.render(R.vmScene, R.vmCam); r.autoClear = true; }
}

// ---------- sky ----------
function buildSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: new V3(0.42, 0.62, 0.38).normalize() }, uZen: { value: new V3(0.36, 0.58, 0.86) }, uHor: { value: new V3(0.8, 0.86, 0.91) }, uCloud: { value: 0.42 }, uLinear: { value: 1 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uSun; uniform vec3 uZen; uniform vec3 uHor; uniform float uCloud; uniform float uLinear; varying vec3 vDir;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
      void main(){ vec3 d=normalize(vDir); float y=d.y;
        vec3 col=mix(uHor,uZen,pow(clamp(y,0.,1.),.5));
        if(y>0.){ vec2 uv=d.xz/(y+.1)*1.3+vec2(uTime*.006,uTime*.002);
          float c=fbm(uv); float cov=smoothstep(uCloud,uCloud+.38,c)*smoothstep(0.,.22,y);
          vec3 cc=mix(vec3(.78,.81,.86),vec3(1.),smoothstep(.45,.9,fbm(uv*1.9+4.)));
          col=mix(col,cc,cov*.88); }
        float s=max(dot(d,normalize(uSun)),0.); col+=vec3(1.,.96,.85)*(pow(s,900.)*1.5+pow(s,10.)*.12);
        if(y<0.) col=mix(uHor,uHor*.8,clamp(-y*4.,0.,1.));
        if(uLinear>.5) col=pow(col,vec3(2.2))*1.15;
        gl_FragColor=vec4(col,1.); }`,
  });
  R.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  R.sky.frustumCulled = false; R.sky.renderOrder = -10; R.scene.add(R.sky);
}

// ---------- hills, trees, ground (shared by every map) ----------
function buildScenery() {
  const layers = [{ r: 175, h0: 14, h1: 34, col: 0x4a7250, s: 1.3 }, { r: 300, h0: 30, h1: 75, col: 0x74899a, s: 4.1 }];
  for (const L of layers) {
    const seg = 180, pos = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, k = 0.5 + 0.28 * Math.sin(a * 3 + L.s) + 0.14 * Math.sin(a * 7.3 + L.s * 2) + 0.08 * Math.sin(a * 17 + L.s);
      const hh = L.h0 + (L.h1 - L.h0) * k;
      pos.push(Math.cos(a) * L.r, -3, Math.sin(a) * L.r, Math.cos(a) * L.r * 0.96, hh, Math.sin(a) * L.r * 0.96);
    }
    for (let i = 0; i < seg; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    R.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: L.col, side: THREE.DoubleSide })));
  }
  const parts = [];
  const add = (geo, col, y) => { geo.translate(0, y, 0); const c = new THREE.Color(col); const n = geo.attributes.position.count, arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(geo); };
  add(new THREE.CylinderGeometry(0.18, 0.28, 3, 6), 0x5a3d26, 1.5);
  add(new THREE.ConeGeometry(2.3, 4.6, 8), 0x24502e, 4.3);
  add(new THREE.ConeGeometry(1.8, 3.9, 8), 0x2a5c33, 6.4);
  add(new THREE.ConeGeometry(1.2, 3.2, 8), 0x306638, 8.4);
  add(new THREE.ConeGeometry(0.6, 1.8, 8), 0x37703f, 10);
  const max = 650, trees = new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }), max);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V3(), p = new V3(), col = new THREE.Color();
  let n = 0, guard = 0;
  while (n < max && guard++ < 5000) {
    const a = Math.random() * Math.PI * 2, r = n < 260 ? rand(36, 62) : rand(55, 150);
    const x = Math.cos(a) * r, z = Math.sin(a) * r * 1.15;
    if (Math.abs(x) < 30 && Math.abs(z) < 36) continue;
    const sc = rand(0.85, 1.7);
    p.set(x, 0, z); q.setFromAxisAngle(new V3(0, 1, 0), Math.random() * 6.28); s.set(sc, sc * rand(0.9, 1.25), sc);
    m.compose(p, q, s); trees.setMatrixAt(n, m); col.setHSL(rand(0.27, 0.36), rand(0.25, 0.5), rand(0.75, 1.05)); trees.setColorAt(n, col); n++;
  }
  trees.userData.max = n; trees.count = n; R.trees = trees; R.scene.add(trees);
  const grass = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6d8f5c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `hsl(${rand(85, 105)},${rand(18, 32)}%,${rand(32, 46)}%)`; g.fillRect(Math.random() * w, Math.random() * h, rand(1, 3), rand(2, 6)); }
  }, [200, 200]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; R.scene.add(ground);
  // turf micro-noise used as a bump map on every field
  R.turfBump = canvasTex(256, 256, (g, w, h) => { const d = g.createImageData(w, h); for (let i = 0; i < d.data.length; i += 4) { const v = 110 + Math.random() * 110; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }, [70, 95]);
  R.turfBump.colorSpace = THREE.NoColorSpace;
}

// ---------- arena (turf + lines + netting + pits), rebuilt per map ----------
function buildArena(map) {
  const grp = new THREE.Group(); World.arena = grp; R.scene.add(grp);
  const F = FIELD, W = (F.hw + 2) * 2, L = (F.hl + 3) * 2, ppm = 24, A = map.atmos;
  const tex = canvasTex(W * ppm, L * ppm, (g, w, h) => {
    const X = x => (x + W / 2) * ppm, Z = z => (z + L / 2) * ppm;
    g.fillStyle = A.turf; g.fillRect(0, 0, w, h);
    for (let z = -L / 2, i = 0; z < L / 2; z += 2.5, i++) if (i % 2) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, Z(z), w, 2.5 * ppm); }
    for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '60,90,50' : '190,215,170'},${rand(0.05, 0.14)})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 2); }
    for (const [t, z0] of [['red', -F.hl], ['blue', F.hl - 2.4]]) { g.fillStyle = t === 'red' ? 'rgba(255,90,78,0.32)' : 'rgba(60,110,255,0.32)'; g.fillRect(X(-6), Z(z0), 12 * ppm, 2.4 * ppm); }
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.15 * ppm;
    g.strokeRect(X(-F.hw), Z(-F.hl), F.hw * 2 * ppm, F.hl * 2 * ppm);
    g.beginPath(); g.moveTo(X(-F.hw), Z(0)); g.lineTo(X(F.hw), Z(0)); g.stroke();
    g.setLineDash([0.6 * ppm, 0.6 * ppm]);
    for (const z of [-F.hl / 2, F.hl / 2, -F.hl + 2.4, F.hl - 2.4]) { g.beginPath(); g.moveTo(X(-F.hw), Z(z)); g.lineTo(X(F.hw), Z(z)); g.stroke(); }
    g.setLineDash([]); g.beginPath(); g.arc(X(0), Z(0), 3.2 * ppm, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 800 ${2.6 * ppm}px "Saira Condensed",Impact,sans-serif`;
    for (const x of [-F.hw + 1.4, F.hw - 1.4]) { g.save(); g.translate(X(x), Z(0)); g.rotate(x < 0 ? Math.PI / 2 : -Math.PI / 2); g.fillText('50', 0, 0); g.restore(); }
    g.font = `800 ${1.3 * ppm}px "Saira Condensed",Impact,sans-serif`;
    for (const z of [-F.hl / 2, F.hl / 2]) for (const x of [-F.hw + 1.1, F.hw - 1.1]) { g.save(); g.translate(X(x), Z(z)); g.rotate(x < 0 ? Math.PI / 2 : -Math.PI / 2); g.fillText('25', 0, 0); g.restore(); }
    g.font = `italic 800 ${1.7 * ppm}px "Saira Condensed",Impact,sans-serif`; g.fillStyle = 'rgba(255,255,255,.55)';
    g.fillText(map.name.toUpperCase(), X(0), Z(-F.hl - 1.2)); g.save(); g.translate(X(0), Z(F.hl + 1.2)); g.rotate(Math.PI); g.fillText(map.name.toUpperCase(), 0, 0); g.restore();
  });
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0, bumpMap: R.turfBump, bumpScale: 0.6 }));
  turf.rotation.x = -Math.PI / 2; turf.receiveShadow = true; grp.add(turf);
  // netting, posts, banners
  const netTex = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(20,24,30,0.9)'; g.lineWidth = 2; for (let i = 0; i <= 8; i++) { const p = i * w / 8; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); } });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  const H = 5.2, sides = [
    { len: F.netZ * 2, x: F.netX, z: 0, ry: -Math.PI / 2 }, { len: F.netZ * 2, x: -F.netX, z: 0, ry: Math.PI / 2 },
    { len: F.netX * 2, x: 0, z: F.netZ, ry: Math.PI }, { len: F.netX * 2, x: 0, z: -F.netZ, ry: 0 }];
  const banner = canvasTex(1024, 64, (g, w, h) => {
    g.fillStyle = '#0a1430'; g.fillRect(0, 0, w, h); g.font = 'italic 800 44px "Saira Condensed",Impact,sans-serif'; g.textBaseline = 'middle';
    const items = [['BREAKOUT', '#ffffff'], ['PRO LEAGUE', A.banner], ['SPEEDBALL', '#6e9bff'], [map.name.toUpperCase(), '#ffd21f']];
    let x = 16, i = 0; for (; ;) { const [t, c] = items[i++ % items.length], tw = g.measureText(t).width; if (x + tw > w - 16) break; g.fillStyle = c; g.fillText(t, x, h / 2 + 2); x += tw + 40; }
  });
  banner.wrapS = THREE.RepeatWrapping;
  for (const s of sides) {
    const t = netTex.clone(); t.needsUpdate = true; t.repeat.set(s.len / 1.2, H / 1.2);
    const net = new THREE.Mesh(new THREE.PlaneGeometry(s.len, H), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 }));
    net.position.set(s.x, H / 2, s.z); net.rotation.y = s.ry; grp.add(net);
    const bt = banner.clone(); bt.needsUpdate = true; bt.repeat.set(s.len / 16, 1);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(s.len, 0.9), new THREE.MeshLambertMaterial({ map: bt }));
    ban.position.set(s.x * 0.995, 0.45, s.z * 0.995); ban.rotation.y = s.ry; grp.add(ban);
  }
  // fence posts: one InstancedMesh (1 draw call)
  const postPos = [];
  for (const s of sides) { const n = Math.ceil(s.len / 4.5); for (let i = 0; i <= n; i++) { const u = -s.len / 2 + i * s.len / n; postPos.push([s.x + Math.cos(s.ry) * u, s.z - Math.sin(s.ry) * u]); } }
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.07, H + 0.3, 6), new THREE.MeshLambertMaterial({ color: 0x2a2e35 }), postPos.length);
  const pm = new THREE.Matrix4(); postPos.forEach(([x, z], i) => { pm.makeTranslation(x, (H + 0.3) / 2, z); posts.setMatrixAt(i, pm); });
  grp.add(posts);
  // pit canopies, tables, feather flags and poles: merged into one vertex-coloured mesh (1 draw call)
  const parts = [], M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), S1 = new V3(1, 1, 1), P = new V3(), E = new THREE.Euler();
  const put = (geo, x, y, z, ry, color, rx = 0) => { E.set(rx, ry, 0); Qt.setFromEuler(E); M.compose(P.set(x, y, z), Qt, S1); parts.push(bakeGeo(geo, M, color)); };
  const canopyCols = [0xff5a4e, 0x2c5fe6, 0xffffff, 0xffd21f];
  const roofG = new THREE.ConeGeometry(2.4, 1.1, 4, 1), valG = new THREE.BoxGeometry(3.4, 0.25, 3.4), legG = new THREE.CylinderGeometry(0.04, 0.04, 2.3, 5), tblG = new THREE.BoxGeometry(1.8, 0.08, 0.7);
  const ox = F.netX + 6.5, oz = F.netZ + 7;
  [[-ox, -14], [-ox, 0], [-ox, 14], [ox, -10], [ox, 6], [-6, -oz], [8, oz]].forEach(([x, z], i) => {
    const c = canopyCols[i % 4], ry = Math.random() * 0.3, cs = Math.cos(ry), sn = Math.sin(ry);
    const at = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    put(roofG, x, 2.85, z, ry + Math.PI / 4, c); put(valG, x, 2.2, z, ry, c);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const [lx, lz] = at(a * 1.65, b * 1.65); put(legG, lx, 1.15, lz, 0, 0xcfd6de); }
    const [tx, tz] = at(0, 0.6); put(tblG, tx, 0.75, tz, ry, 0xeeeeee);
  });
  const flagG = new THREE.PlaneGeometry(0.7, 3, 1, 6), fp = flagG.attributes.position, poleG = new THREE.CylinderGeometry(0.025, 0.025, 3.7, 5);
  for (let i = 0; i < fp.count; i++) { const y = fp.getY(i); fp.setX(i, fp.getX(i) + Math.sin((y + 1.5) * 0.9) * 0.15); }
  flagG.computeVertexNormals();
  const fx = F.netX + 2, fz = F.netZ + 1.3;
  [[-fx, -fz, 0xff5a4e], [fx, -fz, 0x2c5fe6], [-fx, fz, 0x2c5fe6], [fx, fz, 0xff5a4e], [-fx - 0.4, 0, 0xffd21f], [fx + 0.4, 0, 0xffd21f]].forEach(([x, z, c]) => {
    const ry = Math.random() * 3; put(flagG, x, 2.1, z, ry, c); put(flagG, x, 2.1, z, ry + Math.PI, c); put(poleG, x - 0.35, 1.85, z, 0, 0xcfd6de);
  });
  [roofG, valG, legG, tblG, flagG, poleG].forEach(g => g.dispose());
  grp.add(new THREE.Mesh(mergeParts(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));
}

function buildLights() {
  R.hemi = new THREE.HemisphereLight(0xcad8e6, 0x93ab7e, 1.25); R.scene.add(R.hemi);
  const sun = new THREE.DirectionalLight(0xfff2de, 2.6);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2.5;
  R.scene.add(sun); R.scene.add(sun.target); R.sun = sun;
}
// fit the sun's orthographic shadow camera tightly around the playable arena only
function fitShadow() {
  const sun = R.sun, cam = sun.shadow.camera;
  cam.position.copy(sun.position); cam.lookAt(sun.target.position); cam.updateMatrixWorld(true);
  const inv = cam.matrixWorldInverse, p = new V3(), X = FIELD.hw + 1, Z = FIELD.hl + 1;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const x of [-X, X]) for (const y of [0, 3.2]) for (const z of [-Z, Z]) {
    p.set(x, y, z).applyMatrix4(inv);
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  cam.left = x0 - 0.5; cam.right = x1 + 0.5; cam.bottom = y0 - 0.5; cam.top = y1 + 0.5; cam.near = Math.max(0.5, -z1 - 2); cam.far = -z0 + 2;
  cam.updateProjectionMatrix(); R.renderer.shadowMap.needsUpdate = true;
}
function applyAtmosphere(A) {
  const s = new V3(...A.sun).normalize();
  R.sun.position.copy(s).multiplyScalar(60); R.sun.target.position.set(0, 0, 0); R.sun.target.updateMatrixWorld();
  R.sun.color.setHex(A.sunCol); R.sun.intensity = A.sunI;
  R.hemi.color.setHex(A.hemiSky); R.hemi.groundColor.setHex(A.hemiGround); R.hemi.intensity = A.hemiI;
  const U = R.sky.material.uniforms; U.uSun.value.copy(s); U.uZen.value.set(...A.zen); U.uHor.value.set(...A.hor); U.uCloud.value = A.cloud;
  R.scene.fog.color.setRGB(A.hor[0] * 0.97, A.hor[1] * 0.97, A.hor[2] * 0.97, THREE.SRGBColorSpace); R.scene.fog.density = A.fog;
  fitShadow();
}

// ---------- bunkers ----------
function lathe(pts, seg = 28) { return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); }
function doritoGeo(w, h, d) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 4, curveSegments: 4 });
  g.translate(0, 0.1, -d / 2); g.computeVertexNormals(); return g;
}
function rectPoly(cx, cz, hx, hz, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), pts = [];
  for (const [a, b] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]) pts.push([cx + a * c + b * s, cz - a * s + b * c]);
  return pts;
}
function makePoly(pts) {
  let cx = 0, cz = 0; pts.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= pts.length; cz /= pts.length;
  const ns = pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; let nx = b[1] - a[1], nz = -(b[0] - a[0]); const l = Math.hypot(nx, nz); nx /= l; nz /= l; const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz; if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; } return [nx, nz]; });
  return { k: 'poly', pts, ns };
}
// footprint/collider + height for every bunker type (also used for map previews)
const BK_TYPES = {
  can:      { h: 1.55, c: (x, z) => ({ k: 'cap', ax: x, az: z, bx: x, bz: z, r: 0.6 }), br: 0.6 },
  cone:     { h: 2.0,  c: (x, z) => ({ k: 'cap', ax: x, az: z, bx: x, bz: z, r: 0.88 }), br: 0.9 },
  tallcone: { h: 2.7,  c: (x, z) => ({ k: 'cap', ax: x, az: z, bx: x, bz: z, r: 0.98 }), br: 1.0 },
  cake:     { h: 0.98, c: (x, z) => ({ k: 'cap', ax: x, az: z, bx: x, bz: z, r: 1.1 }), br: 1.12 },
  snake:    { h: 0.94, c: (x, z, r, d) => ({ k: 'cap', ax: x, az: z - d.len / 2, bx: x, bz: z + d.len / 2, r: 0.47 }), br: 0 },
  dorito:   { h: 1.42, c: (x, z, r) => makePoly(rectPoly(x, z, 0.92, 0.55, r)), br: 1.1 },
  mini:     { h: 1.0,  c: (x, z, r) => makePoly(rectPoly(x, z, 0.67, 0.47, r)), br: 0.85 },
  brick:    { h: 1.1,  c: (x, z, r) => makePoly(rectPoly(x, z, 1.0, 0.48, r)), br: 1.12 },
  coffin:   { h: 1.25, c: (x, z, r) => makePoly(rectPoly(x, z, 1.35, 0.6, r)), br: 1.5 },
  home:     { h: 1.35, c: (x, z, r) => makePoly(rectPoly(x, z, 1.2, 0.5, r)), br: 1.3 },
  temple:   { h: 1.9,  c: (x, z, r) => makePoly(rectPoly(x, z, 0.7, 0.7, r)), br: 1.0 },
  tower:    { h: 2.7,  c: (x, z, r) => makePoly(rectPoly(x, z, 0.76, 0.76, r)), br: 1.08 },
  wall:     { h: 1.9,  c: (x, z, r) => makePoly(rectPoly(x, z, 1.5, 0.4, r)), br: 1.55 },
  xbar:     { h: 1.35, c: (x, z, r) => makePoly(rectPoly(x, z, 1.45, 0.38, r)), br: 1.5 },
};
function bunkerPlacement(def, side) {
  const mirror = side === 'b' ? -1 : 1;
  return { x: def.x, z: def.z * mirror, rot: (def.rot || 0) * mirror };
}

// one material per colour and tier: clearcoat physical vinyl on High, tuned standard vinyl on Low/Medium (cheaper shader)
const bunkerMats = {};
function bunkerMat(color) {
  const tier = R.level === 'high' ? 'p' : 's', k = color + tier;
  if (!bunkerMats[k]) bunkerMats[k] = tier === 'p'
    ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.36, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.28, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff), specularIntensity: 0.7 })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.02 });
  return bunkerMats[k];
}
function refreshBunkerMaterials() { for (const b of World.bunkers) b.mesh.material = bunkerMat(b.color); }
const strapMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
const BK_COLORS = { red: 0xff5547, blue: 0x2c5fe6, center: [0xff5547, 0x2c5fe6] };
// geometry is built once per bunker shape and shared by every bunker of that shape (all maps)
const bunkerGeo = {};
function bunkerGeometry(def) {
  const k = def.type + (def.type === 'snake' ? ':' + def.len : '');
  if (bunkerGeo[k]) return bunkerGeo[k];
  const box = (w, hh, d, r) => { const g = new RoundedBoxGeometry(w, hh, d, 4, r); g.translate(0, hh / 2, 0); return g; };
  let g;
  switch (def.type) {
    case 'can': g = lathe([[0, 0], [0.5, 0], [0.57, 0.08], [0.6, 0.4], [0.59, 1.25], [0.52, 1.47], [0.3, 1.55], [0, 1.56]]); break;
    case 'cone': g = lathe([[0, 0], [0.84, 0], [0.9, 0.12], [0.62, 0.9], [0.3, 1.6], [0.12, 1.92], [0, 2.0]]); break;
    case 'tallcone': g = lathe([[0, 0], [0.94, 0], [1.0, 0.14], [0.74, 1.1], [0.42, 2.0], [0.16, 2.6], [0, 2.7]]); break;
    case 'cake': g = lathe([[0, 0], [1.0, 0], [1.1, 0.12], [1.12, 0.72], [1.0, 0.93], [0.6, 0.98], [0, 0.99]], 32); break;
    case 'snake': g = new THREE.CapsuleGeometry(0.47, def.len, 6, 18); g.rotateX(Math.PI / 2); g.translate(0, 0.47, 0); break;
    case 'dorito': g = doritoGeo(1.6, 1.22, 0.85); break;
    case 'mini': g = doritoGeo(1.1, 0.82, 0.7); break;
    case 'brick': g = box(2.0, 1.1, 0.95, 0.24); break;
    case 'coffin': g = box(2.7, 1.25, 1.2, 0.3); break;
    case 'home': g = box(2.4, 1.35, 1.0, 0.27); break;
    case 'temple': g = box(1.4, 1.9, 1.4, 0.33); break;
    case 'tower': g = box(1.52, 2.7, 1.52, 0.36); break;
    case 'wall': g = box(3.0, 1.9, 0.8, 0.3); break;
    case 'xbar': g = box(2.9, 1.35, 0.76, 0.3); break;
  }
  g.computeBoundingSphere(); g.computeBoundingBox();
  return (bunkerGeo[k] = g);
}
const _strapGeo = { ring: {}, };
function strapParts(def, matrix, out) {
  const M = new THREE.Matrix4(), add = (geo, local) => out.push(bakeGeo(geo, M.multiplyMatrices(matrix, local)));
  const ringAt = (rr, y) => { const k = rr.toFixed(3); const g = _strapGeo.ring[k] || (_strapGeo.ring[k] = new THREE.TorusGeometry(rr, 0.023, 5, 28)); add(g, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y, 0)); };
  switch (def.type) {
    case 'can': ringAt(0.6, 0.45); ringAt(0.595, 1.05); break;
    case 'cone': ringAt(0.73, 0.5); break;
    case 'tallcone': ringAt(0.86, 0.55); ringAt(0.6, 1.5); break;
    case 'snake': { const g = _strapGeo.snake || (_strapGeo.snake = new THREE.TorusGeometry(0.474, 0.02, 5, 24)); for (let u = -def.len / 2 + 0.6; u < def.len / 2 - 0.3; u += 1.2) add(g, new THREE.Matrix4().makeTranslation(0, 0.47, u)); break; }
    case 'tower': add(_strapGeo.cap || (_strapGeo.cap = new RoundedBoxGeometry(1.62, 0.18, 1.62, 2, 0.08)), new THREE.Matrix4().makeTranslation(0, 1.95, 0)); break;
    case 'wall': add(_strapGeo.band || (_strapGeo.band = new RoundedBoxGeometry(3.04, 0.12, 0.84, 2, 0.05)), new THREE.Matrix4().makeTranslation(0, 1.2, 0)); break;
  }
}

function addBunker(def, side, color, straps) {
  const id = (side === 'c' ? 'c:' : side + ':') + def.id;
  const { x, z, rot } = bunkerPlacement(def, side);
  const T = BK_TYPES[def.type], col = T.c(x, z, rot, def), h = T.h;
  const br = def.type === 'snake' ? def.len / 2 + 0.47 : T.br;
  const mesh = new THREE.Mesh(bunkerGeometry(def), bunkerMat(color));
  mesh.position.set(x, 0, z); mesh.rotation.y = rot; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.updateMatrixWorld(true);
  R.scene.add(mesh);
  strapParts(def, mesh.matrixWorld, straps);
  const b = { id, type: def.type, x, z, rot, h, br, col, mesh, group: mesh, color, low: h < 1.45, side, call: def.call || def.id };
  mesh.userData.bunker = b;
  World.bunkers.push(b); World.byId[id] = b; World.solid.push(mesh);
  return b;
}
let _logoMat = null;
function buildBunkers(map) {
  const straps = [];
  for (const d of map.half) { addBunker(d, 'r', BK_COLORS.red, straps); addBunker(d, 'b', BK_COLORS.blue, straps); }
  map.center.forEach((d, i) => addBunker(d, 'c', d.type === 'xbar' ? BK_COLORS.center[0] : BK_COLORS.center[i % 2], straps));
  if (straps.length) { const sm = new THREE.Mesh(mergeParts(straps), strapMat); sm.matrixAutoUpdate = false; R.scene.add(sm); World.decor.push(sm); }
  if (!_logoMat) {
    const logo = canvasTex(256, 96, (g, w, h) => { g.clearRect(0, 0, w, h); g.font = 'italic 800 64px "Saira Condensed",Impact,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = 'rgba(10,20,48,.35)'; g.strokeText('BREAKOUT', w / 2, h / 2 + 4); g.fillStyle = '#fff'; g.fillText('BREAKOUT', w / 2, h / 2 + 4); });
    _logoMat = new THREE.MeshStandardMaterial({ map: logo, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.5 });
  }
  // league logos: projected decals merged into a single mesh (1 draw call)
  const rc = new THREE.Raycaster(), helper = new THREE.Object3D(), logos = [];
  for (const b of World.bunkers) {
    if (!['coffin', 'home', 'brick', 'temple', 'cake', 'can', 'tower', 'wall', 'xbar'].includes(b.type)) continue;
    const dir = b.z <= 0 ? 1 : -1, y = Math.min(b.h * 0.55, 1.1), o = new V3(b.x, y, b.z + dir * 4);
    rc.set(o, new V3(0, 0, -dir)); const hit = rc.intersectObject(b.mesh, false)[0]; if (!hit) continue;
    const n = hit.face.normal.clone().transformDirection(b.mesh.matrixWorld);
    helper.position.copy(hit.point); helper.lookAt(hit.point.clone().add(n));
    const sz = b.type === 'can' ? 0.9 : b.type === 'temple' || b.type === 'tower' ? 1.1 : 1.5;
    try { const g = new DecalGeometry(b.mesh, hit.point, helper.rotation, new V3(sz, sz * 0.375, 1)); if (g.attributes.position.count) logos.push(bakeGeo(g)); g.dispose(); } catch (e) { }
  }
  if (logos.length) { const lm = new THREE.Mesh(mergeParts(logos), _logoMat); lm.matrixAutoUpdate = false; lm.renderOrder = 1; R.scene.add(lm); World.decor.push(lm); }
}
function clearMap() {
  for (const b of World.bunkers) R.scene.remove(b.mesh); // shared geometry stays cached
  for (const m of World.decor) { R.scene.remove(m); m.geometry.dispose(); }
  if (World.arena) { R.scene.remove(World.arena); World.arena.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
  World.bunkers = []; World.byId = {}; World.solid = []; World.decor = []; World.arena = null;
}
function loadMap(id) {
  if (!MAPS[id]) id = 'classic';
  if (World.mapId === id) return;
  const map = MAPS[id];
  clearMap(); Splats.clear(); Particles.clear();
  FIELD.hw = map.field.hw; FIELD.hl = map.field.hl; FIELD.netX = map.field.hw + 1.6; FIELD.netZ = map.field.hl + 2.2;
  TEAMS.red.spawnZ = -(FIELD.hl - 1.6); TEAMS.blue.spawnZ = FIELD.hl - 1.6;
  buildArena(map); buildBunkers(map); applyAtmosphere(map.atmos);
  World.mapId = id; World.map = map;
}

// top-down preview drawn from map data (menus)
function drawMapPreview(cv, id) {
  const map = MAPS[id]; if (!map || !cv) return;
  const g = cv.getContext('2d'), w = cv.width, h = cv.height, F = map.field;
  const s = Math.min((w - 16) / (F.hw * 2), (h - 16) / (F.hl * 2)), cx = w / 2, cy = h / 2;
  const P = (x, z) => [cx + x * s, cy + z * s];
  g.clearRect(0, 0, w, h); g.fillStyle = map.atmos.turf; g.fillRect(cx - F.hw * s - 6, cy - F.hl * s - 6, F.hw * 2 * s + 12, F.hl * 2 * s + 12);
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1.5; g.strokeRect(cx - F.hw * s, cy - F.hl * s, F.hw * 2 * s, F.hl * 2 * s);
  g.beginPath(); g.moveTo(cx - F.hw * s, cy); g.lineTo(cx + F.hw * s, cy); g.stroke();
  g.fillStyle = 'rgba(255,90,78,.35)'; g.fillRect(cx - 6 * s, cy - F.hl * s, 12 * s, 2.4 * s);
  g.fillStyle = 'rgba(60,110,255,.35)'; g.fillRect(cx - 6 * s, cy + (F.hl - 2.4) * s, 12 * s, 2.4 * s);
  const draw = (d, side, color) => {
    const { x, z, rot } = bunkerPlacement(d, side), c = BK_TYPES[d.type].c(x, z, rot, d);
    g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.beginPath();
    if (c.k === 'cap') {
      const [ax, ay] = P(c.ax, c.az), [bx, by] = P(c.bx, c.bz);
      if (ax === bx && ay === by) g.arc(ax, ay, c.r * s, 0, 6.29);
      else { g.lineCap = 'round'; g.lineWidth = c.r * 2 * s; g.strokeStyle = color; g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); return; }
    } else c.pts.forEach((p, i) => { const [px, py] = P(p[0], p[1]); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.closePath(); g.fill(); g.stroke();
  };
  for (const d of map.half) { draw(d, 'r', '#ff5547'); draw(d, 'b', '#2c5fe6'); }
  map.center.forEach((d, i) => draw(d, 'c', d.type === 'xbar' || i % 2 === 0 ? '#ff5547' : '#2c5fe6'));
}

// ---------- 2D collision helpers ----------
function closestSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = clamp(t, 0, 1);
  return [ax + dx * t, az + dz * t];
}
function colPush(x, z, r, b) {
  const c = b.col;
  if (c.k === 'cap') {
    const q = closestSeg(x, z, c.ax, c.az, c.bx, c.bz); let dx = x - q[0], dz = z - q[1];
    const d = Math.hypot(dx, dz), R2 = r + c.r; if (d >= R2) return null;
    if (d < 1e-5) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
    return [dx, dz, R2 - d];
  }
  const P = c.pts, N = c.ns; let inside = true, maxSd = -1e9, mi = 0, best = 1e9, bx = 0, bz = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], e = P[(i + 1) % P.length];
    const sd = (x - a[0]) * N[i][0] + (z - a[1]) * N[i][1];
    if (sd > 0) inside = false; if (sd > maxSd) { maxSd = sd; mi = i; }
    const q = closestSeg(x, z, a[0], a[1], e[0], e[1]); const d = Math.hypot(x - q[0], z - q[1]);
    if (d < best) { best = d; bx = q[0]; bz = q[1]; }
  }
  if (inside) return [N[mi][0], N[mi][1], r - maxSd];
  if (best >= r) return null;
  return [(x - bx) / best, (z - bz) / best, r - best];
}
function pointBlocked(x, z, r) {
  for (const b of World.bunkers) { const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > (b.br + r + 0.2) ** 2) continue; if (colPush(x, z, r, b)) return b; }
  return null;
}
function nearestBunker(x, z, maxD = 4) {
  let best = null, bd = maxD;
  for (const b of World.bunkers) { const q = b.col.k === 'cap' ? closestSeg(x, z, b.col.ax, b.col.az, b.col.bx, b.col.bz) : [b.x, b.z]; const d = Math.hypot(x - q[0], z - q[1]) - (b.col.r || 0.7); if (d < bd) { bd = d; best = b; } }
  return best;
}

// ---------- world raycasts (2D broadphase -> exact mesh test, zero allocation) ----------
const _rc = new THREE.Raycaster(), _hits = [], _cand = [], _hit = { dist: 0, point: new V3(), normal: new V3(), obj: null, kind: '' };
function _gather(ax, az, bx, bz, minY) {
  _cand.length = 0;
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  for (const b of World.bunkers) {
    if (minY > b.h + 0.05) continue;
    const t = L2 > 0 ? clamp(((b.x - ax) * dx + (b.z - az) * dz) / L2, 0, 1) : 0;
    const px = ax + dx * t - b.x, pz = az + dz * t - b.z, r = b.br + 0.1;
    if (px * px + pz * pz <= r * r) _cand.push(b.mesh);
  }
  return _cand;
}
function rayWorld(o, d, far) {
  let best = null;
  const ex = o.x + d.x * far, ey = o.y + d.y * far, ez = o.z + d.z * far;
  const cand = _gather(o.x, o.z, ex, ez, Math.min(o.y, ey));
  if (cand.length) {
    _rc.set(o, d); _rc.near = 0; _rc.far = far; _hits.length = 0;
    _rc.intersectObjects(cand, false, _hits);
    if (_hits.length) { const h = _hits[0]; _hit.dist = h.distance; _hit.point.copy(h.point); _hit.normal.copy(h.face.normal).transformDirection(h.object.matrixWorld); _hit.obj = h.object; _hit.kind = 'bunker'; best = _hit; }
  }
  if (d.y < 0) { const t = -o.y / d.y; if (t >= 0 && t <= far && (!best || t < best.dist)) { _hit.dist = t; _hit.point.copy(o).addScaledVector(d, t); _hit.normal.set(0, 1, 0); _hit.obj = null; _hit.kind = 'ground'; best = _hit; } }
  return best;
}
const _d = new V3();
function losClear(a, b) {
  _d.subVectors(b, a); const L = _d.length(); if (L < 0.01) return true; _d.divideScalar(L);
  const cand = _gather(a.x, a.z, b.x, b.z, Math.min(a.y, b.y)); if (!cand.length) return true;
  _rc.set(a, _d); _rc.near = 0; _rc.far = L - 0.05; _hits.length = 0;
  _rc.intersectObjects(cand, false, _hits);
  return _hits.length === 0;
}

// ---------- paint splats: ONE InstancedMesh ring buffer for bunkers + turf ----------
// 6 splat shapes live in a texture atlas; a per-instance attribute picks the tile,
// instanceColor tints both albedo and the slight emissive "wet paint" glow.
const Splats = {
  MAX: 300, cap: 240, n: 0, mesh: null, tileAttr: null, avatarGeo: null, avatarMats: {},
  m4: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), s: new V3(), p: new V3(), z: new V3(0, 0, 1), c: new THREE.Color(),
  drawTile(g, ox, oy) {
    const cx = ox + 64, cy = oy + 64; g.fillStyle = '#fff';
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, r = rand(4, 14); g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, rand(10, 20), 0, 6.28); g.fill(); }
    for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28, len = rand(20, 46); g.save(); g.translate(cx, cy); g.rotate(a); g.beginPath(); g.ellipse(len / 2 + 6, 0, len / 2, rand(2, 5), 0, 0, 6.28); g.fill(); g.restore(); }
    for (let i = 0; i < 18; i++) { const a = Math.random() * 6.28, r = rand(24, 54); g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, rand(1.2, 4), 0, 6.28); g.fill(); }
  },
  init() {
    const atlas = canvasTex(384, 256, (g, w, h) => { g.clearRect(0, 0, w, h); for (let i = 0; i < 6; i++) this.drawTile(g, (i % 3) * 128, Math.floor(i / 3) * 128); });
    const mat = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.32, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, roughness: 0.2, metalness: 0 });
    mat.onBeforeCompile = sh => {
      sh.vertexShader = 'attribute float aTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vec2 tUv = vec2((mod(aTile, 3.0) + uv.x) / 3.0, (floor(aTile / 3.0) + 1.0 - uv.y) / 2.0); tUv.y = 1.0 - tUv.y;
        #ifdef USE_MAP
          vMapUv = tUv;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = tUv;
        #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
    };
    const geo = new THREE.PlaneGeometry(1, 1);
    this.tileAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX), 1); this.tileAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTile', this.tileAttr);
    const m = new THREE.InstancedMesh(geo, mat, this.MAX);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, this.c.set(0xffffff)); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.count = 0; m.frustumCulled = false; m.renderOrder = 2; this.mesh = m; R.scene.add(m);
    // avatar splats reuse tile 0 of the atlas through their own UVs (pooled per avatar)
    this.avatarGeo = new THREE.PlaneGeometry(1, 1); const uv = this.avatarGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, 0.5 + uv.getY(i) / 2);
    this.atlas = atlas;
  },
  avatarMat(color) {
    return this.avatarMats[color] || (this.avatarMats[color] = new THREE.MeshStandardMaterial({ map: this.atlas, color, emissive: color, emissiveMap: this.atlas, emissiveIntensity: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.25 }));
  },
  setCap(c) { this.cap = Math.min(this.MAX, c); if (this.n > this.cap) this.n = this.cap; this.mesh.count = Math.min(this.n, this.cap); },
  add(p, n, color, size) {
    const i = this.n % this.cap; this.n++;
    this.q.setFromUnitVectors(this.z, n); this.q2.setFromAxisAngle(n, Math.random() * 6.283); this.q.premultiply(this.q2);
    this.p.copy(p).addScaledVector(n, 0.012); this.s.set(size, size, 1);
    this.m4.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(i, this.m4);
    this.mesh.setColorAt(i, this.c.set(color)); this.tileAttr.setX(i, randi(0, 5));
    this.mesh.count = Math.min(this.n, this.cap);
    this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true; this.tileAttr.needsUpdate = true;
  },
  bunker(mesh, p, n, color, size) { const b = mesh && mesh.userData.bunker, curved = b && b.col.k === 'cap'; this.add(p, n, color, size * (curved ? 0.72 : 0.95)); },
  ground(p, color, size) { this.p.copy(p); this.p.y = 0.004; this.add(this.p, _up, color, size); },
  clear() { this.n = 0; if (this.mesh) this.mesh.count = 0; },
};
const _up = new V3(0, 1, 0);

// ---------- burst particles: one preallocated Points buffer ----------
const Particles = {
  max: 1200, n: 0, pts: null, pos: null, col: null, vel: null, life: null, k: 1, alive: 0, c: new THREE.Color(),
  init() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 3).fill(-100); this.col = new Float32Array(this.max * 3); this.vel = new Float32Array(this.max * 3); this.life = new Float32Array(this.max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const dot = canvasTex(32, 32, (c, w, h) => { const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.55, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); });
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.075, map: dot, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.2 }));
    this.pts.frustumCulled = false; R.scene.add(this.pts);
  },
  burst(p, n, color, count = 16, speed = 3.4) {
    const c = this.c.set(color), glow = R.bloom ? 1.6 : 1;
    count = Math.max(1, Math.round(count * this.k));
    for (let k = 0; k < count; k++) {
      const i = (this.n++) % this.max, j = i * 3;
      const rx = gauss() * 0.6, ry = gauss() * 0.6, rz = gauss() * 0.6, s = speed * rand(0.3, 1);
      this.pos[j] = p.x + n.x * 0.03; this.pos[j + 1] = p.y + n.y * 0.03; this.pos[j + 2] = p.z + n.z * 0.03;
      this.vel[j] = (n.x * rand(0.4, 1) + rx) * s; this.vel[j + 1] = (n.y * rand(0.4, 1) + ry + 0.4) * s; this.vel[j + 2] = (n.z * rand(0.4, 1) + rz) * s;
      const sh = rand(0.75, 1.1) * (k < 3 ? glow : 1); this.col[j] = c.r * sh; this.col[j + 1] = c.g * sh; this.col[j + 2] = c.b * sh;
      if (this.life[i] <= 0) this.alive++;
      this.life[i] = rand(0.3, 0.75);
    }
  },
  update(dt) {
    if (this.alive <= 0) return; // nothing to simulate or upload
    const P = this.pos, Vv = this.vel; let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue; const j = i * 3;
      this.life[i] -= dt; Vv[j + 1] -= 9.8 * dt;
      P[j] += Vv[j] * dt; P[j + 1] += Vv[j + 1] * dt; P[j + 2] += Vv[j + 2] * dt;
      if (P[j + 1] < 0.015) { P[j + 1] = 0.015; Vv[j] *= 0.4; Vv[j + 1] = 0; Vv[j + 2] *= 0.4; }
      if (this.life[i] <= 0) P[j + 1] = -100; else alive++;
    }
    this.alive = alive;
    this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.color.needsUpdate = true;
  },
  clear() { this.life.fill(0); this.pos.fill(-100); this.alive = 0; if (this.pts) this.pts.geometry.attributes.position.needsUpdate = true; },
};

function buildWorld() {
  buildSky(); buildScenery(); buildLights();
  Splats.init(); Particles.init();
  loadMap('classic');
}
