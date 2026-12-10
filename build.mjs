// Builds the game into one self-contained page.
//   node build.mjs           -> dist/index.html   (three.js from the jsDelivr CDN; this is what Vercel serves)
//   node build.mjs --local   -> test/index.html   (three.js from node_modules, for offline testing)
//
// Online rooms need no configuration: the page reaches open public relays on its own.
// These variables are only for running rooms through your own infrastructure instead:
//   SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL             Supabase project URL, preferred over the public relays
//   SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY   Supabase anon (public) key — safe to ship to browsers
//   BK_WS_URL                                           wss:// URL of a separately hosted relay (server/server.js)
//   BK_DEFAULT_TRANSPORT                                auto (default) | ws | supabase | rtc-ws | rtc-supabase | local | rtc-local
import fs from 'fs';
const local = process.argv.includes('--local');
const env = process.env;
const config = {
  supabaseUrl: env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '',
  supabaseKey: env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
  wsUrl: env.BK_WS_URL || '',
  defaultTransport: env.BK_DEFAULT_TRANSPORT || '',
  version: env.VERCEL_GIT_COMMIT_SHA ? env.VERCEL_GIT_COMMIT_SHA.slice(0, 7) : new Date().toISOString().slice(0, 10),
};
const validT = ['auto', 'local', 'ws', 'supabase', 'rtc-ws', 'rtc-supabase', 'rtc-local'];
if (config.defaultTransport && !validT.includes(config.defaultTransport)) { console.warn('Ignoring unknown BK_DEFAULT_TRANSPORT=' + config.defaultTransport); config.defaultTransport = ''; }
if (config.wsUrl && !/^wss?:\/\//.test(config.wsUrl)) { console.warn('BK_WS_URL must start with wss:// (or ws:// for local) — ignored'); config.wsUrl = ''; }
if (config.supabaseUrl && !config.supabaseKey) console.warn('SUPABASE_URL is set but SUPABASE_ANON_KEY is missing — players will have to paste the key');

const tpl = fs.readFileSync('src/template.html', 'utf8');
const js = fs.readdirSync('src').filter(f => f.endsWith('.js')).sort().map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
const three = local ? '/node_modules/three/build/three.module.js' : 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
const addons = local ? '/node_modules/three/examples/jsm/' : 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/';
const cfg = JSON.stringify(config).replace(/</g, '\\u003c');
const out = tpl.replace('__THREE__', three).replace('__ADDONS__', addons).replace('/*__CONFIG__*/{}', () => cfg).replace('/*__JS__*/', () => js);
const dir = local ? 'test' : 'dist';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + '/index.html', out);
if (!local) fs.writeFileSync(dir + '/robots.txt', 'User-agent: *\nAllow: /\n');
console.log('wrote', dir + '/index.html', (out.length / 1024).toFixed(1) + ' KB',
  '| online rooms:', config.supabaseUrl ? 'this site\'s Supabase project, then public relays' : config.wsUrl ? config.wsUrl + ', then public relays' : 'public relays (no setup needed)');
