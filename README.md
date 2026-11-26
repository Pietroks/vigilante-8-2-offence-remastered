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

- `tools/remaster_vehicles.py` — Extracts & remasters all 18 vehicles (PS1 + HD PBR GLBs)
- `tools/remaster_arena.py` — Extracts & remasters `LEVELS/ROUTE66.EXP` arena
- `tools/remaster_combat_assets.py` — Extracts & remasters 3D weapons, projectiles, crates, VFX flipbooks, HUD icons & hardpoints
