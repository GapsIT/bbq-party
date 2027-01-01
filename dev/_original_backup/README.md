# 🔥 Campfire BBQ — New Year's Eve Party Game

A lightweight multiplayer first-person 3D BBQ party game that runs entirely in the browser.
One file: **`index.html`**. No install, no sign-up, no backend.

Toss steak and sausages on the grill, time them perfectly, pull up a log around the campfire,
chat (with text and real voice chat), and count down to midnight with fireworks together.

- **Players:** up to 20 per room
- **Stack:** [Three.js](https://threejs.org/) (rendering) + [PeerJS](https://peerjs.com/) (WebRTC networking & voice), loaded from public CDNs
- **Needs:** a desktop browser (Chrome, Edge or Firefox recommended) with internet access

---

## Play right now

### Solo / same computer
Double-click `index.html`. You can host a room and test everything by yourself — invite links only
work when the page is served over `http://` or `https://`, but the room code always works.

### With friends (invite link)
Hosting needs an HTTPS address so that WebRTC voice, clipboard and invite links behave properly.
Any static host works — there is nothing to build or configure:

1. Upload `index.html` to any of these (all have free tiers):
   - **Netlify Drop** – drag the file onto <https://app.netlify.com/drop>
   - **Cloudflare Pages** – create a project and upload the file
   - **GitHub Pages** – commit `index.html` to a repo and enable Pages
   - **Vercel**, **Firebase Hosting**, or any web server you already have
2. Open your published URL, type a camp name and press **🔥 Host a party**.
3. Press **Copy invite** (or use the **Copy invite** button in the top-left HUD once in-game) and send
   the link to your friends. They can also just type the 5-character room code under **Join a party**.
4. Keep the host tab **open and visible** while playing — your browser slows down background tabs,
   and the host's browser runs the room.

Invite links look like `https://your-site.example/?room=ABC12`; opening one preselects
**Join a party** and fills in the room code.

> **Hosting locally on your network?** `http://localhost` is treated as secure by browsers, so
> `npx serve` / `python -m http.server` on `localhost` works for testing. To let other devices on
> your LAN join, the page must be on HTTPS (or use a tunnel such as `ngrok` / Cloudflare Tunnel).

---

## How to play

### Controls

| Key | Action |
| --- | --- |
| **W A S D** / arrow keys | Move (works without capturing the mouse) |
| **Mouse** | Look around — click the 3D view to capture the pointer, **Esc** to release it |
| **E** (or left click while captured) | Interact: sit / stand near a log, slap meat on the grill, pick up your meat, eat it |
| **Space** | Stand up from a log (movement keys also stand you up) |
| **Enter** or **T** | Open chat (Enter sends, Esc cancels) |
| **1 / 2 / 3** | Quick shouts: *Cheers! 🍻* / *Happy New Year! 🎆* / *Yum! 😋* |
| **V** | Toggle voice chat / mute your microphone |
| **M** | Mute or unmute game sound effects |
| **H** | Help & controls panel |
| **F** | Host only: launch a fireworks show |
| **Esc** | Release the mouse pointer (or close chat / help) |

### The grill

Walk up to the grill next to the campfire, aim at one of the **4 grill slots** and press **E** to slap
on a steak or sausage. Cooking is timed by the host's clock, so everyone sees the same doneness:

| Stage | Time on the grill | Points when eaten |
| --- | --- | --- |
| Raw | 0 – 5 s | 0 |
| Rare | 5 – 9.5 s | +1 |
| **Golden** | 9.5 – 16 s | **+3** |
| Burnt | after 16 s | 0 |

- **Golden** meat is worth the most — watch the sizzle and grab it at the right moment.
- Only the player who placed a piece can pick it up (others see a "cooking" notice).
- Press **E** on your own meat to pick it up, then **E** again to eat it.
- Burnt pieces are scraped off the grill automatically 24 seconds after they burn.

### Around the camp

- **Sit** by aiming at a free log around the campfire and pressing **E**. Six seats, first come first
  served. Seated players can still chat, eat and watch the fire; **Space** (or moving) stands up.
- **Chat** messages appear in the log and as speech bubbles above your character.
- **Grill Masters** scoreboard (top-right) ranks everyone by points; your row is highlighted.

### New Year's Eve

The countdown at the top of the screen points to **midnight in the host's time zone**. When it hits
zero the host automatically launches a 21-second fireworks show, and everyone sees the
**HAPPY NEW YEAR!** banner. Hosts can also press **F** or the **🎆 Launch fireworks** button at any
time to start a show manually. After midnight the countdown rolls over to the next midnight.

---

## Voice chat

- Voice chat is **on by default** (tickbox on the landing page). Open mic — press **V** to mute or
  unmute at any time. **Headphones are strongly recommended** to avoid echo.
- Allow microphone access when the browser asks. If you decline, the game still works — just
  without voice. Press **V** later to try enabling it again.
- **How it works:** every player sends one microphone stream to the host's browser over WebRTC. The
  host mixes everyone's audio with the Web Audio API and sends each guest a single mix containing
  everyone *except themselves* (no self-echo), plus their own monitor of the other players. That
  keeps upload bandwidth low even in a full 20-player room, at the cost of the host doing the
  relaying.
- A glowing indicator appears above characters while they are speaking, and the HUD shows your own
  mic state (**Mic on / Muted** for the host, **Voice on / Muted** for guests).
- **No TURN server is used** (only public STUN), so very strict networks — some office, hotel or
  mobile-carrier NATs — may block direct connections. If guests can't connect or voice dies while
  the connection stays up, try a different Wi-Fi or a phone hotspot. Everyone should be on a
  reasonably open network for best results.

---

## Hosting & joining notes

- **Room codes** are 5 characters from an unambiguous alphabet (no `0/O`, `1/I`). The underlying
  PeerJS id is `cfbbq-v1-<CODE>` on the public PeerJS cloud, so **codes are globally unique** — if a
  code is already taken, the host simply gets a "busy" message and can try again.
- **Capacity:** 20 players per room; extra joiners get a friendly "room is full" message.
- **Leaving:** guests can leave from the help panel (**H** → *Leave party*). The host leaving ends the
  room for everyone (**H** → *End party for everyone*, with a confirmation click). The host's tab
  also asks for confirmation before closing so nobody accidentally ends the party.
- **Disconnects:** if the host disappears, guests see "The host packed up". If a guest drops, others
  see them removed and their seat / grill slot is freed. A guest who lost connection can press
  **Rejoin** to reload straight into the invite screen for the same room.
- **Firewall/proxy:** the PeerJS cloud uses a secure WebSocket (`wss://0.peerjs.com`). Networks that
  block WebSockets or direct peer-to-peer UDP will prevent rooms from working; there is no relay
  server fallback.
- **Time:** the midnight countdown is computed from the host's clock, so guests in other time zones
  celebrate the host's midnight.

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| "Room not found" when joining | Check the code — rooms only exist while the host's tab is open. Ask the host to confirm it. |
| "That room code is busy" when hosting | Another room already uses that code. Press **Host a party** again to get a fresh one. |
| "This party is full (20 players max)" | The room already has 20 players. Ask the host to start a second room. |
| "Could not reach the party in time" / "The host did not answer in time" / "The matchmaking service took too long" | The PeerJS cloud or the host didn't answer in time — check your internet connection, make sure the host still has the game open, and try again. |
| Can't hear anyone | Allow mic permission, press **V**, check system output device; on the host, make sure the tab is not muted in the browser. |
| Invite button only copies the room code | You opened the page as a local `file://` — put `index.html` on any HTTPS static host to share clickable links. |
| Page stays on "Still loading…" | Three.js/PeerJS come from CDNs — check that `cdn.jsdelivr.net` and `unpkg.com` are reachable. |

---

## Project layout

```
index.html        ← the deliverable: one self-contained page (inline CSS + JS, CDN imports)
README.md
dev/              ← editable source parts + tiny build script (optional)
  build.mjs       ← concatenates the parts into ../index.html (Node 18+, no dependencies)
  style.css
  body.html
  js/01-boot.js        constants, state, UI refs, helpers
  js/02-world-core.js  renderer, sky, terrain, lake, campfire, grill
  js/03-world-decor.js seats, tents, banner, string lights, plants, fireworks
  js/04-characters.js  low-poly characters, name tags, speech bubbles, held items
  js/05-voice.js       procedural sound effects + host voice mixer / WebRTC call
  js/06-net-host.js    PeerJS helpers, host room logic, snapshots, game rules
  js/07-net-client.js  join flow, clock sync, client messages, leave/rejoin
  js/08-game-ui.js     HUD, landing wiring, input, interaction, render loop
```

To change the game, edit files under `dev/` and run:

```bash
node dev/build.mjs
```

The script has no npm dependencies; it just writes `../index.html`.

---

## Technical overview (for the curious)

- **Topology:** host-authoritative star. Only the host talks to the PeerJS signaling cloud; guests
  connect directly to the host's peer id. The host validates every action (seat distance, grill
  distance, ownership) and broadcasts 15 Hz position snapshots plus event messages (slots, grill
  doneness, chat, quick shouts, comments, fireworks, clock sync).
- **Clock sync:** guests ping the host and estimate an offset so the countdown and cooking prompts
  agree with the host's timer.
- **Rendering:** one `THREE.WebGLRenderer`, low-poly geometry, a seeded procedural campsite, canvas
  textures for the banner / name tags / speech bubbles, additive point-sprite fireworks, and a
  single `requestAnimationFrame` loop with a capped delta.
- **Audio:** all sound effects are synthesised with the Web Audio API (no audio files); voice uses
  `RTCPeerConnection`s created by PeerJS `call()`s plus a Web Audio mixer on the host.

## Known limitations

- Desktop keyboard + mouse only (no touch controls / mobile layout).
- The host's tab must stay open and in the foreground; background throttling will stall snapshots
  and cooking timers (they run on the host's timers).
- No TURN relay: strict NATs may prevent P2P connections or voice.
- Rooms live only as long as the host tab; there are no accounts, persistence, or matchmaking
  beyond the 5-character room code.
- The public PeerJS cloud and the CDNs are shared free services — if they are down or rate-limited,
  hosting/joining or loading will fail until they recover.
