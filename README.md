# Stormline

A co-op storm-chasing game for 1 to 8 players in the browser. Chase supercells across the plains, get the data, and make it back alive.

## Run it

You need Node.js 18 or newer. There is nothing to install.

```
node server.js
```

Then open http://localhost:8080. Set a different port with `PORT=3000 node server.js`.

## Play with friends

1. One person clicks **Create crew** and shares the 4-letter crew code.
2. Everyone else opens the same address and clicks **Join crew** with that code.
3. In the lobby, each player clicks the seats they want. Empty seats run on autopilot.
4. The host picks the mode (Story campaign, Quick chase, Storm Season) and difficulty, then starts.

The lobby shows a 6-letter campaign code. Type it in **Create crew** next time to carry on the same campaign.

### Friends on the same Wi-Fi
Friends open `http://YOUR-COMPUTER-IP:8080` (find your IP in your network settings). Your firewall may ask to allow Node.

### Friends anywhere: Render (free)
This repo includes `render.yaml`, so Render can set everything up:
1. Sign in at render.com with GitHub and give Render access to this repo.
2. Choose **New > Blueprint** and pick this repo. Render reads `render.yaml` (free plan, Frankfurt region) and starts the game.
3. Share the `https://stormline-xxxx.onrender.com` address it gives you.

On the free plan the server sleeps after 15 minutes with nobody connected, and the first visit after that takes about a minute. Restarts wipe the server's files, so the host's browser keeps a copy of the campaign: create the crew with the same campaign code from the same browser and it carries on.

### Other ways to host
The server has to be reachable from the internet. Any of these work:
- **A Node host** such as Render, Railway or Fly.io: point it at this folder, start command `node server.js`. It reads `PORT` from the host. These need an account, and some free tiers sleep when idle or wipe the `saves/` folder on restart.
- **A tunnel** from your own computer, such as Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:8080`) or ngrok. Keep your computer on while you play.
- **Your own server or VPS**: run `node server.js` behind any reverse proxy that passes WebSockets on `/ws`.

## The seven seats

| Key | Seat | Job |
|---|---|---|
| 1 | Driver | Drives the van (WASD or arrows, Space handbrake, Shift boost) |
| 2 | Navigator | Plans routes on the county map, scouts for flooded or closed roads |
| 3 | Radar | Charges radar sweeps (hold Space) and tags the hook echo so everyone sees the tornado's track |
| 4 | Spotter | Binoculars: tags hazards on the road and confirms funnels |
| 5 | Photographer | Frames and focuses shots of the tornado, graded S to D |
| 6 | Probe Tech | Arms probes (P + arrow code) in the tornado's path |
| 7 | Mechanic / Medic | Repairs engine, tires, glass and radar dish, and calms shaken crewmates |

One player can hold several seats and switch with 1 to 7. Other keys: G ping, T chat, E head home from a shelter, Tab overview camera, M hide the map.

## Modes
- **Story campaign**: 8 chapters with Lantern Storm Lab, a rival crew, crew votes between chapters and three endings.
- **Quick chase**: one random chase.
- **Storm Season**: endless rounds that get harder; best runs are saved.
- Three difficulties: Calm, Severe, Extreme. Every chase has a new random map, storms and road closures.

## Files
- `server.js`: web server, WebSocket rooms, saves (no dependencies)
- `shared/sim.js`: the game rules, run by the server and by solo mode
- `shared/story.js`: chapters, characters, crew decisions, endings
- `public/`: the browser client (three.js, models in `public/assets`)
- `tools/glb2json.js`: converts models to .json for static hosts that refuse .glb files (the game loads either)
- `test/`: `node test/sim-test.js` (autopilot runs every chapter) and `node test/multiplayer-test.js` (7 simulated players over real WebSockets; needs Node 22+)

See CREDITS.md for asset licenses.
