# Vigilante 8: 2nd Offense — WebGL HD Remaster & Reverse Engineering

Reverse engineering of **Vigilante 8: 2nd Offense (PS1 / `SLUS_008.68`)** with a playable **Three.js / WebGL HD Remaster** (plus live `REMASTER HD` ↔ `PS1 (1999)` mode toggle).

## Features

- **18 Playable Vehicles (Stock Lv.1 & Hotrod Lv.2):** Decoded from `SHELL/VEHICLES.EXP`, upgraded to 4× native in-game textures from `SHARED/COMMON.EXP` & `SHARED/HOTRODS.EXP`, PBR Normal/Metallic-Roughness maps, PN-Triangle subdivision, automotive clearcoat, 2-node steering knuckles, animated Goliath treads, and volumetric 3D plasma thrusters.
- **Playable Arena — Meteor Crater (Route 40, Arizona):** Decoded natively from `LEVELS/ROUTE66.EXP` (192×128 heightfield + baked AO, gutter-padded 4× PBR terrain atlas, cubic Bézier roads, 152 placed 3D landmarks, Arizona horizon sky dome).
- **Authentic PS1 Combat Loop (`SHARED/COMMON.EXP[19]` + `SHARED/HUD.TBL`):**
  - Start with Machine Gun (`∞`) only + 3 empty weapon hardpoint slots.
  - Destructible 3D Military Weapon Crates (shoot open to drop the spinning 3D weapon, or ram to smash & equip) + Repair Wrench, Shield & Special pickups.
  - Physical 3D weapon mounting onto each vehicle's exact PS1 hardpoints (`0x8010..0x8016`), barrel recoil animations, real 3D projectiles, animated 3D Green Forcefield Shield Dome, 11 native PS1 VFX flipbook sheets (mushroom fireball, burning flames, smoke, sparks, muzzle flash), and native HUD icons.

## Quick Start

```bash
cd web
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` for the **Garage** or `http://127.0.0.1:5173/?mode=arena` to drop straight into **Meteor Crater**.

### Controls (Arena)
- **`WASD` / Arrow Keys:** Drive • **`Shift`:** Nitro • **`Space`:** Drift
- **Left Click / `F`:** Fire • **Right Click / `G`:** Special Salvo
- **`1`–`4` / `Q` `E` / Scroll:** Switch between Machine Gun & 3 mounted weapon slots • **`X`:** Drop active weapon
- **`R`:** Toggle `REMASTER HD` ↔ `PS1 (1999)` • **`U`:** Toggle Stock / Hotrod • **`C`:** Chase / Free camera • **`H`:** Toggle HUD

## Pipeline Tools (`tools/`)

Python dependencies: `python -m pip install -r tools/requirements.txt`.
Run scripts from any directory; input/output paths are resolved from the repository location.
The audio pipeline also requires FFmpeg on `PATH` (the existing Windows fallback remains supported).

- `tools/remaster_vehicles.py` — Extracts & remasters all 18 vehicles (PS1 + HD PBR GLBs)
- `tools/remaster_arena.py` — Extracts & remasters `LEVELS/ROUTE66.EXP` arena
- `tools/remaster_combat_assets.py` — Extracts & remasters 3D weapons, projectiles, crates, VFX flipbooks, HUD icons & hardpoints
- `tools/extract_quests.py` — Exports the three Arizona faction objectives, their object IDs and pilot briefings from `QUEST.BIN`. The three bonus pilots have no briefing records on this disc.
- `tools/optimize_glb.py` — Lossless WebP compression and buffer deduplication for generated HD GLBs. Also runs automatically when HD models are rebuilt. Preserves image dimensions and decoded RGBA pixels; does not reduce VRAM texture sizes.

### Quest rules

- Vigilantes: collect two briefcases, protect the Observatory and eliminate all rivals.
- Coyotes: collect three bombs, destroy both service stations and eliminate all rivals.
- Drifters: collect two fuel cans, eliminate all rivals and finish without an active police pursuit.

Quest has a terminal victory/defeat state and no player respawn. Use **Reiniciar missão** to rebuild the arena and start again, or **Garagem** to leave. Changing the selected vehicle ends the current Quest; switching HD/PS1 rebuilds and restarts it. Free-for-all retains automatic respawns.

Arena music starts with a shuffled track and advances automatically through the 15 arena tracks before reshuffling. The last arena track is remembered to avoid starting the next session with the same song. The garage retains its own looping theme; all 16 tracks remain manually selectable in the arena menu.

### Browser graphics balance

The default **Equilibrado** preset retains PBR vehicles, terrain detail, shadows, Bloom and FXAA. It adapts internal resolution between 82% and 100% of its capped resolution, with a maximum of 2.07 million render pixels. The HTML HUD stays at display resolution. Resolution recovery is deliberately slower than reduction to avoid visible oscillation. This targets smoother play; it does not guarantee 60 FPS on every device.

Repeated opaque arena props use instancing while preserving destruction/respawn nodes. Native world materials use standard PBR; vehicle paint retains physical materials. Balanced shadows refresh at 20 Hz, cosmetic particles run once per displayed frame, and HUD updates are capped at 30 Hz. Gameplay still simulates at 60 Hz. Particle/light budgets scale with the preset; stable blast-light and headlight counts avoid day/night and explosion shader variants.

Use **Alto** for fixed resolution, **Ultra** for GTAO and distant shadows, or **Leve** for weaker devices. In **Menu / Mapa → Diagnóstico de desempenho**, compare FPS, p95 frame time, draw calls and internal resolution after the initial loading/shader warmup. Combat and window size affect results. Direct comparisons can use `?mode=arena&quality=balanced` or `quality=high`.

### Checks

```bash
cd web
npm test
npm run build
cd ..
python -m unittest discover -s tools -p test_pipeline.py -v
```

The fixed simulation step is 1/60 s; FPS uses actual elapsed frame time. Hidden tabs pause gameplay, and catch-up is bounded to 250 ms after a long stall. In browser developer tools, `window.__V8_DEBUG.getPerformanceSnapshot()` reports FPS, draw calls, triangles, textures, geometries and shader programs. Render counts include postprocessing passes. Measurements depend on hardware, preset and combat load; asset extraction alone does not establish full mechanical parity with the PS1 game.
