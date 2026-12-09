// Concatenates src/*.js into one self-contained index.html (three.js from CDN).
// node build.mjs            -> dist/index.html (CDN three.js)
// node build.mjs --local    -> test/index.html (three.js from node_modules, for offline testing)
import fs from 'fs';
const local = process.argv.includes('--local');
const tpl = fs.readFileSync('src/template.html', 'utf8');
const js = fs.readdirSync('src').filter(f => f.endsWith('.js')).sort().map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
const three = local ? '/node_modules/three/build/three.module.js' : 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
const addons = local ? '/node_modules/three/examples/jsm/' : 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/';
const out = tpl.replace('__THREE__', three).replace('__ADDONS__', addons).replace('/*__JS__*/', () => js);
const dir = local ? 'test' : 'dist';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + '/index.html', out);
console.log('wrote', dir + '/index.html', (out.length / 1024).toFixed(1) + ' KB');
