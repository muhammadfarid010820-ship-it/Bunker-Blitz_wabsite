# Breakout Speedball

A first-person tournament paintball (speedball) game for the browser, built with Three.js and the Web Audio API. It has no build step: `dist/index.html` is a single self-contained file that loads three.js from a CDN.

## Play right away

Open `dist/index.html` in a browser, or serve the folder (see below). These modes work offline:

- **Quick match**: 3v3 or 5v5 against AI bots, with a round timer and a race to round wins.
- **Practice**: respawns are on and the match runs for 5 minutes. Team score counts eliminations.
- **Tournament bracket**: 4 or 8 teams, single elimination, best of 3 or best of 5 rounds per match. Your team plays its own matches, and the rest are simulated from team ratings. Includes a 3rd-place match, a podium, tournament MVP and player stats. Progress is saved in `localStorage`, so you can resume it.
- **Multiplayer room → Local**: open the page in two tabs of the same browser and join the same room code. Each tab is a real, synced player. Use this to test the netcode with no server.

## Maps

Pick a map with the preview cards in Quick match, in the multiplayer lobby (the host's choice syncs to everyone) and in the Tournament setup. The tournament also offers *Map rotation*, which plays each bracket stage on a different arena.

| Map | Layout | Plays like |
|---|---|---|
| **Classic Pro Field** | NXL-style reference layout: the X at the 50, snake lane on the right, dorito lane on the left, home and corner bunkers at the back | Balanced; every style works |
| **Snake Pit Arena** | A smaller field (30 × 42 m) with a long, low snake chain down the centre-left and mini doritos on the right. Almost nothing is taller than 1.1 m | Fast breaks, slides, prone crawling, close snap-shots |
| **Twin Towers Castle** | Tall keeps and towers, 2.7 m spires, angled castle walls and long cross-field lanes | Leaning, arcing long shots, flanking rotations |

Each map has its own sun angle, sky, haze and turf tint. Maps live in `src/05_maps.js` as plain data. To add one, list one half's bunkers (the other half is mirrored), the centre bunkers, five bot lanes, and the side names the AI uses in its scouting.

## AI difficulty and adaptation

- **Rookie**: slow reactions (0.6–1.0 s), loose aim, long exposed peeks, no shared callouts and no adaptation.
- **Pro**: human reaction windows (0.34–0.6 s), short snap-shot peeks, team callouts, ducking and diving to cover under fire, morale, and in-match adaptation from round 3.
- **Adaptive Nightmare**: fast reactions (0.2–0.36 s, halved when a bot was already holding the angle where you appeared), adaptation from round 2, and it **remembers your profile across matches** (kept in `localStorage`, so it carries through a tournament).

**What the AI tracks about you** (the host's `Coach` in `src/58_coach.js`): your break side and first bunker, how deep you push, how much you move compared with holding still, slides per round, prone time, peek side (left, right or popping over the top), how long you stay exposed and how often you peek, burst lengths, and reload windows.

**How it counters you:**
- **Laning**: a bot shoots your usual running lane straight off the break.
- **Crossfire and holding angles**: a bot from the opposite side pre-aims your favourite first bunker, on the side you usually peek from.
- **Rush reads**: if you sprint early, bots predict the bunker you're heading for and pre-aim it.
- **Suppress and flank**: if you hold one bunker too long, one bot keeps paint on your edge while another swings wide to a flanking bunker.
- **Reload pushes**: when you reload, or go quiet right after a long burst, the nearest bot pushes up.
- **Team play**: bots share sightings as callouts. Your own bot teammates' callouts appear in the radio feed on the left. Bots push hard when they have more players left (say 3v1), and hold angles when they have fewer.
- **Suppression and morale**: paint landing close makes a bot duck back. Three near misses while it's in the open make it dive or slide into the nearest bunker. Teammates going out nearby lower its nerve.

When the opposing AI changes its plan, the round's GO banner tells you what it's doing. The match summary includes an **AI scouting report** on your habits.

## Performance and graphics presets

The target is a steady 60 fps on mid-range laptops. Settings has **Auto** (the default), **Low**, **Medium** and **High**, and every change applies live with no reload.

| | Low | Medium | High |
|---|---|---|---|
| Pixel ratio cap | 1.0 | 1.0 | 1.5 |
| Antialiasing | none | native MSAA | 4× MSAA render target |
| Shadow map | 512², refreshed every 2nd frame | 1024², refreshed every 2nd frame | 1024², every frame |
| Bunker vinyl | MeshStandard | MeshStandard | MeshPhysical clearcoat + sheen |
| Bloom | — | — | subtle UnrealBloom |
| Paint splats (shared bunker/turf pool) | 120 | 180 | 240 |
| Particles / background trees | 50% / 45% | 80% / 75% | 100% / 100% |

**Auto** measures real frame time every half second. If the average stays under 50 fps for 2 s, it steps down one preset at a time, and below Low it lowers the render scale to 0.85×, then 0.7×. It only steps back up after about 10 s of steady 58+ fps with CPU headroom, and it won't retry a preset it had to drop for 60 s.

Press **F** (or use Settings) for the FPS counter. It shows fps, frame ms, CPU ms, draw calls, triangles and the active preset.

What was optimised (measured on the same Classic scene, shadow pass included):
- **Draw calls: about 570 → about 150 (Medium) / about 200 (High). Live GPU geometries: 649 → 67.**
- **No allocations during play:** paintballs come from a fixed object pool and render through one `InstancedMesh`. Burst particles live in one preallocated `Points` buffer, and its simulation and upload are skipped when nothing is alive. Every turf and bunker splat is one `InstancedMesh` ring buffer that recycles the oldest splat. The six splat shapes sit in one texture atlas, chosen by a per-instance attribute, and the team colour tints both the colour and the wet-paint glow. Player splats are pooled at six per player. All hot-path vector and quaternion maths uses scratch objects, and entity lists are rebuilt in place each frame.
- **Shared and merged geometry:** each bunker shape is built once and shared across every bunker and map. All bunker straps are merged into one mesh, and so are all league-logo decals. Fence posts are one `InstancedMesh`. Pit tents, tables, flags and poles are one vertex-coloured Lambert mesh. Each player avatar was about 40 meshes and is now 7 vertex-coloured merged parts, cached per team. The first-person marker merges its rigid parts by material. Hills, trees, grass and banners use Lambert, and the sky and nets use basic shading.
- **Shadows:** the sun's orthographic shadow camera is fitted to the playable arena each time a map loads. Only bunkers, players and the turf cast or receive shadows. Paintballs, particles, splats, trees and props don't.
- **CPU:** bot tactical decisions and line-of-sight checks run every 100–150 ms (each bot staggered), and team tactics at 4 Hz. Every raycast (paintball flight, line of sight, spectator camera) first does a 2D bounding-circle check, so only bunkers near the segment get a mesh test. HUD text updates at 10 Hz. The simulation step is clamped to `Math.min(dt, 0.05)`.

## Deploy to Vercel

The game is a static site, and `vercel.json` already sets the install command, `npm run build`, `outputDirectory: dist`, the security headers, and revalidation for the page. Import the repo in Vercel, or run `vercel --prod`.

Online rooms work on Vercel with **no environment variables at all**: Vercel can't host a long-lived WebSocket server, so the page reaches open public relays by itself. If you would rather run rooms through your own infrastructure, set `SUPABASE_URL` and `SUPABASE_ANON_KEY`, or point `BK_WS_URL` at a `wss://` relay hosted elsewhere, and redeploy — these are build-time variables, and once set they are preferred over the public relays. Step-by-step guide (Bahasa Indonesia): **DEPLOY-VERCEL.md**. Example variables: `.env.example`.

## Online multiplayer

There is one online mode and it needs no setup. **Multiplayer → Create a room**: pick the arena and you get a five-character room code and an invite link. Send the link to your friends; opening it drops them straight into your lobby, so nobody has to type a code or choose a connection. **Join a room** also accepts a pasted link or a typed code.

Everyone picks **Join Red** or **Join Blue** and clicks **Ready up**, then the host starts the match. **Quick queue** puts you in a shared room that starts on its own ten seconds after a second player arrives.

The host's **Bots** setting decides who fills the field:

- **Fill empty slots** (default) — the team size setting applies and the AI takes every seat nobody is sitting in, so two people can still play a 3 v 3.
- **Humans only — no bots** — the match is exactly the people in the lobby. Two players facing each other is a straight 1 v 1; four split 2 v 2, and so on. Team size and AI difficulty are greyed out because neither does anything, and the start button is held back until both teams have at least one player, naming the match it will start (*Start 1 v 1*).

How a room finds its way out of two different networks, in order:

1. **This site's own relay**, if the deployment sets `BK_WS_URL` or the Supabase variables.
2. **Open public relays** — MQTT over WSS on `broker.emqx.io`, `broker.hivemq.com` and `test.mosquitto.org`. These are ordinary outbound `wss://` connections, so they work from behind NAT and from most restrictive networks without any port forwarding.

The first character of the room code records which relay the room lives on, so a friend joining by code connects to the same one instead of silently landing somewhere else. Once players are in, the game upgrades each pair to a **direct WebRTC data channel** (STUN plus an open TURN server for strict NATs) and the relay carries only the handshake and a brief overlap; if a channel never opens, the relay keeps carrying the game and the match plays normally. The lobby line under the room code says which path is in use. If the relay drops mid-match, the client reconnects on its own and keeps the lobby and the match alive.

### Running rooms on your own server

```bash
npm install          # installs "ws" (and three for local testing)
npm start            # serves dist/ and a WebSocket relay on http://localhost:8080
```

Deploy `server/server.js` to any Node host (Fly.io, Render, Railway, a VPS) and set `BK_WS_URL=wss://…` at build time, or set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to use a Supabase project's Realtime broadcast (no tables needed). Either becomes the first relay the game tries. `ALLOWED_ORIGINS` on the relay restricts it to your own domain; `PORT` changes the port.

**Advanced** on the multiplayer screen pins a single connection by hand — your own relay, your Supabase project, or *other tabs of this browser*, which is the quickest way to test two players on one machine.

> Inside Claude's artifact viewer, the page can't open outside network connections, so online play needs the deployed copy. *Other tabs of this browser* under Advanced still works there.

### How the netcode works

- A transport is a plain broadcast pipe for one room. `src/70_net.js` has four: `MQTTTransport` (public brokers, ~130 lines of hand-rolled MQTT 3.1.1 over WebSocket, so there is no client library to load), `WSTransport`, `SupabaseTransport` and `LocalTransport` (BroadcastChannel). To add another, implement `connect(room, onMsg, myId)`, `send(obj)` and `close()`, then add it to `PUBLIC_RELAYS` or `relayList()` with a code letter of its own.
- `RTCTransport` wraps whichever relay connected and upgrades peers to data channels. Every message carries a per-sender sequence number and the receiver drops duplicates, so a message is never lost in the moment one side sees its channel open before the other does.
- The host publishes the match it just started inside the lobby state as well as announcing it, so a lost announcement is picked up by the next lobby push instead of stranding a player in the lobby.
- Peers announce themselves with `hello` messages. The earliest joiner is elected **host**. If the host leaves, the next earliest peer takes over the lobby.
- The host is authoritative for teams, bot fill, round start and spawns, eliminations, round and match results. Each client simulates the entities it owns: its own player, and for the host, every bot. Clients send state at 15 Hz (position, yaw, pitch, crouch, lean). Messages are batched and flushed at 20 Hz.
- Shots are sent as `fire` events (origin and direction), so every client sees the same paintball arc. The shooter's client does the hit detection, which favours the shooter, and sends a `hitReq`. The host checks the claim and broadcasts `elim`.
- Remote players are drawn about 110 ms in the past and interpolated between snapshots. When packets arrive late, they're dead-reckoned forward for up to 150 ms.
- **Falling back to bots:** when a player goes quiet for 12 seconds, the host hands their entity to the AI (an `own` message), and hands it straight back when they reappear — a slow device loading a map no longer loses its player to a bot. When the host drops, the next earliest peer becomes host and takes over every orphaned entity and bot, and the match continues. When the whole connection is lost, the client finishes the match offline, and every other player becomes a bot.

## Controls

| Input | Action |
|---|---|
| WASD / arrows | Move |
| Mouse | Look (pointer lock) |
| Left click | Fire. Hold for auto (12.5 balls/s), tap for semi |
| Right click | Aim: tighter spread and a slight zoom |
| Shift | Sprint |
| Space | Jump |
| C / Ctrl | Crouch (hold or toggle) |
| Shift + C | Tactical slide while sprinting. It ends in a crouch if crouch is still held or toggled, or drops you prone if you press Z |
| Z | Prone (tiarap): crawl flat behind snakes and low bunkers. Toggle or hold. Jump stands you up |
| Q / E | Lean (peek) left / right, hold or toggle. The marker moves to that hand at the same time, so your body stays tucked behind the bunker. The lean stops short of bunker walls |
| M | Mute / unmute |
| R | Pour a 100-ball pod into the 200-ball hopper (4 pods). Clicking on an empty hopper reloads too |
| X / V | Swap the marker to your other hand without leaning. Shots leave from the active hand, and pressing the key for the hand you are already using does nothing |
| B | Switch between auto and semi |
| Tab | Scoreboard |
| Click / A / D | When eliminated: cycle the over-the-shoulder spectator camera between survivors (right click goes back) |
| F | FPS counter |
| Esc | Pause and settings menu: sensitivity, FOV, volume and mute, graphics quality, hold/toggle for crouch, prone and lean, and mode switching |

Touch devices get a movement stick, a drag-to-look area and on-screen buttons.

## Rules

**Speedball details:**
- **Reloads:** the hopper holds 200 balls, with 4 reserve pods of 100. A reload takes about 1.1 s: the lid flips, the support hand tips a pod in and the paint level drains, with synthesized cap-pop, pour-rattle and lid-snap sounds.
- **Goggle paint:** paint breaking close to your head, a bounce off your mask, or your own elimination puts semi-transparent spatter only around the edges of the goggles. The centre stays clear, and it fades on its own and resets each round.
- **Spectating:** after a short camera on whoever eliminated you, an over-the-shoulder camera follows surviving teammates (or anyone still alive), pulling in so it doesn't clip through bunkers.
- **Killfeed:** a compact feed in the top right, such as `[COBALT] Lina ➔ [CORAL] You`, with team-coloured tags. Entries fade out after about 5 s.

The hitbox resizes with your stance: standing, crouching, sliding, leaning, or lying flat when prone. One paint break eliminates a player. Paint splats reset at the start of every round. About 4% of hits bounce without breaking. A round ends when one team is fully eliminated. If time runs out first, the side with more players standing wins the round. If both sides are equal, the round is a draw.

## Project layout

```
src/template.html     HTML shell, HUD, menus, CSS
src/00_core.js        imports, helpers, constants, settings, synthesized Web Audio SFX
src/05_maps.js        the three arenas as data (bunkers, lanes, callout names, atmosphere)
src/10_world.js       renderer + post-processing, quality presets, lighting, sky, hills, pines,
                      per-map arena build, bunker types, colliders, raycasts, decals, particles
src/20_viewmodel.js   first-person marker + gloved hands, bob/sway/recoil/trigger/reload
src/30_avatar.js      third-person player model (bots and remote players)
src/40_physics.js     entities, accel/friction movement, slide, bunker sliding, lean clamp
src/50_combat.js      paintball projectiles (gravity + drag), impacts, hit detection
src/58_coach.js       adaptive AI: player profiles, team knowledge + callouts, counter-tactics
src/60_bots.js        bot players: breakout, cover, snap-shot peeks, roles, suppression, morale
src/70_net.js         transports (local tabs, WebSocket, Supabase, WebRTC mesh), presence,
                      ready state, host election, lobby
src/80_game.js        input, camera shake, HUD, match/round authority, state sync
src/90_ui.js          menus, settings, lobby, tournament model, touch, main loop
server/server.js      static server + room relay (Node, ws)
build.mjs             concatenates src/ into dist/index.html
```

Edit the files in `src/` and run `npm run build` to regenerate `dist/index.html`. `node build.mjs --local` writes `test/index.html`, which loads three.js from `node_modules` so you can test offline.

## Tuning

- Movement: `MOVE` in `src/40_physics.js`
- Ball speed and gravity: `BALL_SPEED`, `GRAV` in `src/00_core.js`
- Bot skill and adaptation per difficulty: `DIFF` in `src/60_bots.js`
- Maps: `MAPS` in `src/05_maps.js`
- Quality presets: `QUALITY` in `src/10_world.js`
