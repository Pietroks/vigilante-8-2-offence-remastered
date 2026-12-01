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

Salvage upgrades, earned Hotrod evolution, Quest completion and best Quest time are saved separately for each vehicle. The garage shows the saved progress. Health and weapon inventory are not saved; a fresh run resets the loadout.

Durability uses the original table's base/max armor progression ratio, normalized to the remaster's existing HP units. The 15 HP Hotrod bonus is an explicit remaster rule and survives model reloads and respawns. Native fields `hp_base` and `hp_armor_max` replace the previously misleading names `hp_stock`/`hp_upgraded` (retained only as compatibility aliases).

Service stations and other major landmarks stay destroyed during Quest. Station destruction objectives also keep a per-run completion record. Full decoding of the extra Quest object references/flags and exact original police-evasion conditions remains pending; these are not declared verified PS1 behavior.

Arena music starts with a shuffled track and advances automatically through the 15 arena tracks before reshuffling. The last arena track is remembered to avoid starting the next session with the same song. The garage retains its own looping theme; all 16 tracks remain manually selectable in the arena menu.

### Browser graphics balance

The default **Equilibrado** preset retains PBR vehicles, terrain detail, shadows, Bloom and FXAA. It prioritizes clarity around a 30 FPS budget on integrated graphics: no supersampling, a maximum of 2.07 million render pixels, and adaptive resolution limited to 90–100% of the capped resolution. Running at 30 FPS does not trigger a resolution reduction. The HTML HUD stays at display resolution. Resolution recovery is deliberately slower than reduction to avoid visible oscillation. This is a quality/performance policy, not a frame-rate cap or a guarantee of 30 FPS on every device.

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

### Native identity and modern driving

The four vehicle selection ratings are extracted as separate bytes at offsets 44–47 of each original vehicle record, matching the `SHELL.DLL` menu routine. Both extractors and the browser now use these ratings; previous 16-bit interpretations mixed fields and distorted vehicle differences. Modern driving formulas remain, using native relative ratings and a separate mass mapping.

Run `python tools/extract_presentation.py` to export all 55 complete original pilot images, native face icons, faction panels, biographies and official special names, and update soundtrack labels. Each pose contains both a TIM matte and an aligned MDEC color layer; the earlier matte-only export was incomplete. The garage and Quest briefing now display the color artwork. Track 17 has no title in the game's 15-entry table and receives a neutral label; its garage role remains a remaster choice.

Combat is still reconstructed: exact original special effects, damage, cooldowns and combo rules have not all been decoded. WHAMMY now separates each attacker's hits and awards a tier only once instead of repeating points on every bullet. See `docs/auditoria_e_roadmap.md` for the remaining native comparisons.

### Original dialogue and cinematics

The garage now has **Vitória / Derrota** dialogue previews and **Cenas originais**. All 18 XA banks provide 108 original result lines; Quest success/failure plays the matching outcome. The executable's result routine selects three even victory channels or three odd defeat channels. These short lines are not narration of the written Quest briefings.

All 26 STR movies are available on demand: intro, logos, demos and 15 pilot endings. Movies retain native dimensions/frame rate and use H.264/AAC. The complete media bundle adds about 93.1 MiB to the build, but is not downloaded at startup. The video player pauses the 3D game while open and releases its source on close. Endings are offered in the archive; finishing the Arizona prototype does not pretend to finish the full original campaign.

With the retail disc present and FFmpeg/FFprobe on PATH, regenerate with:

```bash
python tools/extract_native_media.py
python tools/audit_specials.py
```

The special audio audit covers all 18 native overlays and separates direct launch calls from later callbacks. Trigger playback now uses the verified launch samples instead of mixing flight/impact sounds with artificial delays. Full special behavior, later-stage audio, native damage and timing remain pending; the machine-readable evidence is in `docs/native_specials_audit.json`.

### Restored pilot artwork and Wheel O' Fortune

Pilot art now combines the original MDEC color image and its TIM matte. Native face sprites and the three faction frames are used in selection; the garage also exposes the original English biographies. All 18 special names come from `SHELL/OPTTABLE.TBL`, including Wheel O' Fortune, Mega Collider, Collector and Hard Time.

Torque's special now launches one native physical projectile rather than two instant area pulses. It selects the native rare model with a 1/4 chance and uses the stock/Hotrod bank matching the car; its impact audio is variant-specific. Speed/damage/lifetime remain remaster calibration, with full native timing and damage still pending. Regenerate the meshes with `python tools/remaster_combat_assets.py --specials-only`.

### Stability checks

C is hold-to-look-back; I toggles the arena camera. Menu inputs keep native keyboard behavior. Vehicle URL indices are normalized, failed model loads retain the previous selection, and asynchronous UI actions report loading failures. Replaced vehicles/worlds release instance materials and generated thruster effects while retaining shared cached geometry/textures. Balanced rendering is applied at startup.

To check referenced files, exact filename casing and optional HTTP delivery:

```bash
python tools/check_web_assets.py
python tools/check_web_assets.py --url http://127.0.0.1:5173/
```

The HTTP check expects a running dev/preview server. It checks static references; actual browser rendering, shader compilation and FPS require a separate runtime test.
