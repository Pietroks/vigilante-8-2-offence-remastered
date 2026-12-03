#!/usr/bin/env python3
"""
Vigilante 8: 2nd Offense (PS1 / SLUS_008.68) — Authentic Combat Assets Extractor & HD Remaster.

Extracts and remasters (dual PS1 + 4x HD PBR) 100% native combat assets directly from:
  - SHARED/COMMON.EXP[19] (153 meshes, 224 parts, 228 textures, 79 ANM flipbooks):
      * 6 Mounted 3D Weapons (MG turret, Bull's Eye 6-tube Rocket Pod, Interceptor Missile Rack,
        Bruiser Cannon w/ separate recoiling barrel, Sky Hammer Mortar w/ separate recoiling tube,
        Roadkill Rear-Bumper Mine Dropper) — preserving authentic PS1 muzzle markers!
      * 5 Real 3D Projectiles (Rocket w/ exhaust flame, Interceptor Homing Missile, Cannon Shell,
        Sky Hammer Finned Mortar Bomb, 2-frame Blinking Roadkill Land Mine)
      * 3D Animated Green Forcefield Shield Dome (6 frames, tex 214..219)
      * 10 Multi-frame Animated PS1 VFX Flipbook Sprite Sheets (Iconic Mushroom Fireball,
        Concussion Blast, Impact Fireball, 14-frame Burning-Car Fire Column, 10-frame Billowing
        Smoke Cloud, Exhaust/Dust Puff, MG Star Muzzle Flash, Rocket Launch Puff, Shrapnel Sparks,
        Shockwave Smoke Ring)
  - SHARED/HUD.TBL (9 TIMs):
      * Native PS1 Weapon, Powerup & Totaled HUD Icons (4x crisp upscaled)
      * Stenciled onto 3D Destructible Military Weapon Crates & Floating Powerup Medallions
  - SHARED/COMMON.EXP[0..17]:
      * Exact PS1 Vehicle Weapon Hardpoint Sockets (0x8010..0x8016, 0x801F) aligned 1:1 into every
        exported vehicle GLB's grounded local coordinate frame and saved into vehicles/manifest.json!

Outputs into:
  - web/public/assets/combat/{hd,ps1}/*.glb
  - web/public/assets/combat/vfx/{hd,ps1}/*.png
  - web/public/assets/combat/hud/*.png
  - web/public/assets/combat/combat_manifest.json
"""

from __future__ import annotations

import json
import math
import struct
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import remaster_vehicles as rv

OUT_COMBAT = Path(__file__).resolve().parents[1] / 'web' / 'public' / 'assets' / 'combat'
VEH_MANIFEST = Path(__file__).resolve().parents[1] / 'web' / 'public' / 'assets' / 'vehicles' / 'manifest.json'


# ---------------------------------------------------------------------------
# 1. Native HUD.TBL Icon Extractor (Crisp 4x Upscale w/ Clean Transparency)
# ---------------------------------------------------------------------------
def extract_hud_icons(out_hud_dir: Path) -> dict[str, Image.Image]:
    out_hud_dir.mkdir(parents=True, exist_ok=True)
    hud_raw = (rv.ROOT / "SHARED/HUD.TBL").read_bytes()
    cnt = struct.unpack_from("<I", hud_raw, 0)[0]
    offs = struct.unpack_from(f"<{cnt + 1}I", hud_raw, 4)
    tims = [rv.decode_tim(hud_raw[offs[i] : offs[i + 1]]) for i in range(cnt)]

    # HUD[4]: 40x176 = 11 icons of 40x16 stacked vertically
    strip_wep = tims[4].convert("RGBA")
    wep_names = [
        "rockets",  # row 0: Bull's Eye Rocket (red)
        "homing",   # row 1: Interceptor Homing Missile (green)
        "cannon",   # row 2: Bruiser Cannon Turret (green)
        "mortar",   # row 3: Sky Hammer Mortar Shell (green)
        "mines",    # row 4: Roadkill Land Mine (red)
        "mg",       # row 5: Machine Gun / Secondary Gun (red)
        "special",  # row 6: SPECIAL banner (green)
        "briefcase",
        "gascan",
        "bomb",
        "toolbox",
    ]
    raw_icons: dict[str, Image.Image] = {}
    for row, name in enumerate(wep_names):
        crop = strip_wep.crop((0, row * 16, 40, (row + 1) * 16))
        raw_icons[name] = crop

    # HUD[5]: 24x96 = 6 icons of 24x16 stacked vertically
    strip_pu = tims[5].convert("RGBA")
    pu_names = ["wrench", "shield", "whammy", "hover", "pontoon", "ski"]
    for row, name in enumerate(pu_names):
        crop = strip_pu.crop((0, row * 16, 24, (row + 1) * 16))
        raw_icons[name] = crop

    # HUD[6]: 32x15 Totaled car w/ red X
    raw_icons["totaled"] = tims[6].convert("RGBA")

    # Save crisp 4x icons (Nearest 4x keeps authentic PS1 iconic silhouettes razor sharp!)
    for name, img in raw_icons.items():
        w, h = img.size
        up = img.resize((w * 4, h * 4), Image.Resampling.NEAREST)
        up.save(out_hud_dir / f"icon_{name}.png")

    # Also export native PS1 HUD structural bezels/frames from SHARED/HUD.TBL (4x crisp + subtle HD smooth!)
    hud_frames = {
        "radar_bezel": tims[0].convert("RGBA"),  # 64x55 iconic round green/steel radar bezel
        "weapon_pod":  tims[1].convert("RGBA"),  # 84x34 twin-pod weapon dashboard housing
        "armor_frame": tims[2].convert("RGBA"),  # 16x49 vertical armor capsule frame
        "armor_bars":  tims[3].convert("RGBA"),  # 8x42 18-segment green->red armor bar fill
        "led_green":   tims[7].convert("RGBA"),  # 12x6 green slot LED
        "led_amber":   tims[8].convert("RGBA"),  # 12x6 amber active slot LED
    }
    for fname, fimg in hud_frames.items():
        w, h = fimg.size
        # Nearest 4x preserves exact PS1 bezel art cleanly in both PS1 and Remaster HUD!
        fimg.resize((w * 4, h * 4), Image.Resampling.NEAREST).save(out_hud_dir / f"hud_{fname}.png")

    return raw_icons


# ---------------------------------------------------------------------------
# 2. Authentic PS1 VFX Flipbook Sprite Sheets (SHARED/COMMON.EXP[19])
# ---------------------------------------------------------------------------
VFX_FLIPBOOKS = {
    # name: (frame_tids, fps, additive, default_scale)
    "explosion_big":   ([118, 119, 120, 121, 122, 123], 14, True,  12.0),  # Iconic V8 mushroom fireball!
    "explosion_burst": ([109, 110, 111, 112, 113, 114, 115, 116, 117], 18, True, 9.5),
    "fireball":        ([58, 59, 60, 61, 62, 63, 64, 65, 66, 67], 18, True, 7.5),
    "flame_loop":      ([68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81], 16, True, 3.6),
    "smoke_cloud":     ([126, 127, 128, 129, 130, 131, 132, 133, 134, 135], 12, False, 8.5),
    "smoke_puff":      ([35, 36, 37, 38, 39, 40, 41, 42], 14, False, 3.2),
    "muzzle_mg":       ([14, 15, 0, 1], 28, True, 1.9),
    "muzzle_rocket":   ([19, 20, 21, 22, 23, 24, 25, 26], 22, True, 2.8),
    "sparks":          ([137, 138, 139, 140, 141, 142, 143, 144], 20, True, 5.2),
    "ring":            ([6, 7, 8, 9, 10, 11, 12, 13], 18, True, 6.0),
    "shield_pulse":    ([214, 215, 216, 217, 218, 219], 12, True, 4.0),
}


def _clean_vfx_frame(img: Image.Image, additive: bool, hd_mode: bool) -> Image.Image:
    """
    Convert PS1 VFX TIM frame to clean RGBA with smooth feathered alpha for additive/smoke sprites.
    On PS1, additive sprites (abr=1) use pure black (0,0,0) as zero light; non-additive smoke frames
    often encode intensity as grayscale on black background so luminance drives soft smoke alpha!
    """
    arr = np.array(img.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    mx = np.maximum(np.maximum(r, g), b)

    if additive:
        # Suppress faint black quantization box so additive sprites blend invisibly at edges
        alpha = np.clip((mx - 10.0) / 28.0, 0.0, 1.0) * (a / 255.0)
        # Boost hot emissive core slightly in HD mode so UnrealBloom pops like real fire!
        boost = 1.15 if hd_mode else 1.0
        rgb = np.clip(arr[:, :, :3] * boost, 0, 255)
        rgba = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)
    else:
        # Smoke / dust flipbooks: luminance controls soft translucent plume alpha (no black square!)
        alpha = np.clip((mx - 8.0) / 145.0, 0.0, 0.92) * (a / 255.0)
        # Keep warm dusty smoke colors while lifting dark shadow smoke cleanly
        rgb = np.clip(arr[:, :, :3] * 1.15 + 18.0, 0, 255)
        rgba = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)

    out = Image.fromarray(rgba)
    if hd_mode:
        w, h = out.size
        # Smooth 4x upscale + subtle optical glow softness (no blocky pixels in HD explosions!)
        padded = rv.bleed_alpha_rgb(np.array(out, dtype=np.uint8), iterations=3)
        rgb_up = Image.fromarray(padded[:, :, :3]).resize((w * 4, h * 4), Image.Resampling.LANCZOS)
        rgb_up = rgb_up.filter(ImageFilter.UnsharpMask(radius=1.0, percent=85, threshold=2))
        a_up = Image.fromarray(padded[:, :, 3]).resize((w * 4, h * 4), Image.Resampling.BICUBIC)
        out = Image.fromarray(np.dstack([np.array(rgb_up), np.array(a_up)]))
    return out


def export_vfx_flipbooks(c19: dict, out_vfx_dir: Path) -> dict:
    vfx_meta = {}
    for q_name, hd_mode in (("ps1", False), ("hd", True)):
        qdir = out_vfx_dir / q_name
        qdir.mkdir(parents=True, exist_ok=True)
        for name, (tids, fps, additive, scale) in VFX_FLIPBOOKS.items():
            frames = [_clean_vfx_frame(c19["textures"][tid], additive, hd_mode) for tid in tids]
            fw = max(f.size[0] for f in frames)
            fh = max(f.size[1] for f in frames)
            sheet = Image.new("RGBA", (fw * len(frames), fh), (0, 0, 0, 0))
            for i, fr in enumerate(frames):
                ox = i * fw + (fw - fr.size[0]) // 2
                oy = (fh - fr.size[1]) // 2
                sheet.alpha_composite(fr, (ox, oy))
            fname = f"vfx_{name}.png"
            sheet.save(qdir / fname)
            if hd_mode:
                vfx_meta[name] = {
                    "frames": len(frames),
                    "fps": fps,
                    "additive": additive,
                    "scale": scale,
                    "aspect": round(fw / max(fh, 1), 3),
                    "hd": f"assets/combat/vfx/hd/{fname}",
                    "ps1": f"assets/combat/vfx/ps1/{fname}",
                }
    return vfx_meta


# ---------------------------------------------------------------------------
# 3. Export Authentic 3D Weapons, Projectiles & Forcefield Shield from COMMON[19]
# ---------------------------------------------------------------------------
def _export_c19_part_glb(
    c19: dict,
    tex_bundles: list[dict],
    root_part_idx: int,
    out_glb: Path,
    hd_mode: bool,
    split_children: bool = False,
    subdivide: bool = False,
    anim_frame_override: int | None = None,
    export_all_anm_frames: bool = False,
    center_xz: bool = False,
    force_additive_tex: list[int] | None = None,
) -> dict:
    """
    Export a 3D weapon / projectile / shield subtree from SHARED/COMMON.EXP[19] into a clean GLB.
    - Preserves child mesh nodes (e.g. recoiling cannon barrel & mortar tube) when split_children=True!
    - Preserves 0x8000 / 0x8001 muzzle markers as empty nodes ("muzzle")!
    - Supports multi-frame ANM flipbook nodes (blinking Roadkill mine, 6-frame Forcefield Shield)!
    """
    parts = c19["parts"]
    anim_textures = c19.get("anim_textures", {})
    builder = rv.GlbBuilder(hd_mode=hd_mode)

    def is_mesh_part(pid: int) -> bool:
        return (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF

    # Collect subtree parts relative to root part (ignoring root's arbitrary showcase translation!)
    node_entries: list[tuple[str, dict[int, dict], tuple[float, float, float]]] = []
    markers: list[tuple[str, tuple[float, float, float]]] = []

    def emit_part_into(buckets: dict, pi: int, wm: list[float], frame_idx: int = 0) -> None:
        p = parts[pi]
        pid = p["id"]
        if not is_mesh_part(pid):
            return
        midx = pid & 0x07FF
        if midx >= len(c19["meshes"]):
            return
        part_anim = anim_textures.get(pi)
        if force_additive_tex is not None:
            # Forcefield Shield Dome: map slots 0..3 cleanly to shield sweep texture frame
            tid_f = force_additive_tex[frame_idx % len(force_additive_tex)]
            part_anim = {0: [tid_f], 1: [tid_f], 2: [tid_f], 3: [tid_f]}
        rv.emit_mesh_into_buckets(
            builder,
            buckets,
            c19,
            tex_bundles,
            "c19",
            midx,
            wm,
            is_wheel=False,
            anim_slots=part_anim,
            anim_frame=frame_idx if anim_frame_override is None else anim_frame_override,
        )

    rp = parts[root_part_idx]
    ident = rv.mat4_identity()

    if export_all_anm_frames:
        # Export separate toggleable frame nodes (anim_fx_p<root>_f<i>_of_<N>)
        if force_additive_tex is not None:
            n_frames = len(force_additive_tex)
        else:
            pa = anim_textures.get(root_part_idx, {})
            n_frames = max((len(v) for v in pa.values()), default=1)
        for fi in range(n_frames):
            fbkt: dict[int, dict] = {}
            emit_part_into(fbkt, root_part_idx, ident, frame_idx=fi)
            if hd_mode and subdivide and fbkt:
                fbkt = rv.subdivide_buckets_pn(fbkt, levels=1, crease_deg=55.0, curvature_weight=0.14)
            node_entries.append((f"anim_fx_p{root_part_idx}_f{fi}_of_{n_frames}", fbkt, (0.0, 0.0, 0.0)))
    elif split_children:
        # Base mesh at root, recoiling barrel/tube at child, muzzle marker at grandchild!
        base_bkt: dict[int, dict] = {}
        emit_part_into(base_bkt, root_part_idx, ident, 0)
        if base_bkt:
            node_entries.append(("base", base_bkt, (0.0, 0.0, 0.0)))

        def walk_split(idx: int, parent_m: list[float], depth: int) -> None:
            cur = idx
            seen = set()
            while 0 <= cur < len(parts) and cur not in seen:
                seen.add(cur)
                cp = parts[cur]
                lm = rv.mat4_from_ps1_trs(cp["pos"], cp["rot"])
                wm = rv.mat4_mul(parent_m, lm)
                if is_mesh_part(cp["id"]):
                    cbkt: dict[int, dict] = {}
                    # Emit in local frame around child pivot so runtime recoil moves cleanly!
                    loc_ident = rv.mat4_identity()
                    emit_part_into(cbkt, cur, loc_ident, 0)
                    if hd_mode and subdivide and cbkt:
                        cbkt = rv.subdivide_buckets_pn(cbkt, levels=1, crease_deg=54.0, curvature_weight=0.12)
                    if cbkt:
                        node_entries.append(("barrel", cbkt, (wm[3], wm[7], wm[11])))
                    if cp["child"] >= 0:
                        walk_split(cp["child"], wm, depth + 1)
                elif cp["id"] in (0x8000, 0x8001):
                    markers.append(("muzzle", (wm[3], wm[7], wm[11])))
                cur = cp["next"]

        if rp["child"] >= 0:
            walk_split(rp["child"], ident, 1)
    else:
        # Single merged mesh + muzzle markers
        merged_bkt: dict[int, dict] = {}
        emit_part_into(merged_bkt, root_part_idx, ident, 0)

        def walk_merge(idx: int, parent_m: list[float]) -> None:
            cur = idx
            seen = set()
            while 0 <= cur < len(parts) and cur not in seen:
                seen.add(cur)
                cp = parts[cur]
                lm = rv.mat4_from_ps1_trs(cp["pos"], cp["rot"])
                wm = rv.mat4_mul(parent_m, lm)
                if is_mesh_part(cp["id"]):
                    emit_part_into(merged_bkt, cur, wm, 0)
                elif cp["id"] in (0x8000, 0x8001):
                    markers.append(("muzzle", (wm[3], wm[7], wm[11])))
                if cp["child"] >= 0:
                    walk_merge(cp["child"], wm)
                cur = cp["next"]

        if rp["child"] >= 0:
            walk_merge(rp["child"], ident)

        if hd_mode and subdivide and merged_bkt:
            merged_bkt = rv.subdivide_buckets_pn(merged_bkt, levels=1, crease_deg=55.0, curvature_weight=0.12)
        if merged_bkt:
            node_entries.append(("body", merged_bkt, (0.0, 0.0, 0.0)))

    # Optional centering (useful for standalone projectiles / Bull's Eye pod!)
    off_x = off_z = 0.0
    if center_xz and node_entries:
        xs, zs = [], []
        for _nm, bkt, (tx, ty, tz) in node_entries:
            for b in bkt.values():
                for px, py, pz in b["pos"]:
                    xs.append(px + tx)
                    zs.append(pz + tz)
        if xs:
            off_x = -0.5 * (min(xs) + max(xs))
            off_z = -0.5 * (min(zs) + max(zs))

    tris = 0
    for nm, bkt, (tx, ty, tz) in node_entries:
        builder.add_mesh_node(nm, bkt, translation=(tx + off_x, ty, tz + off_z))
        if "_f" not in nm or "_f0_" in nm:
            tris += sum(len(b["pos"]) // 3 for b in bkt.values())
    for mnm, (mx, my, mz) in markers:
        builder.add_empty_node(mnm, translation=(mx + off_x, my, mz + off_z))

    builder.save_glb(out_glb)
    return {"tris": tris, "file_size": out_glb.stat().st_size, "muzzle": [(round(mx + off_x, 3), round(my, 3), round(mz + off_z, 3)) for _, (mx, my, mz) in markers]}


# ---------------------------------------------------------------------------
# 4. 3D Destructible Military Weapon Crates & Powerup Medallions (Native HUD Icons!)
# ---------------------------------------------------------------------------
def _make_crate_face_texture(icon_img: Image.Image, accent_rgb: tuple[int, int, int], hd_mode: bool) -> tuple[Image.Image, Image.Image | None, Image.Image | None]:
    """
    Build an authentic weathered military olive-wood & steel-banded Vigilante 8 weapon crate
    texture with the native PS1 HUD weapon icon crisply stenciled in the center!
    """
    sz = 256 if hd_mode else 64
    rng = np.random.default_rng(7700 + accent_rgb[0] * 13 + accent_rgb[1])

    # Olive military crate planks base with horizontal wood grain
    base = np.zeros((sz, sz, 3), dtype=np.float32)
    y_idx = np.arange(sz)[:, None]
    x_idx = np.arange(sz)[None, :]
    grain = np.sin(y_idx * 0.45 + rng.standard_normal((sz, 1)) * 0.6) * 6.0 + rng.standard_normal((sz, sz)) * 5.0
    # Warm olive-tan military munitions wood (distinct from desert sand!)
    base[:, :, 0] = np.clip(92 + grain, 48, 138)
    base[:, :, 1] = np.clip(82 + grain * 0.9, 44, 126)
    base[:, :, 2] = np.clip(54 + grain * 0.7, 28, 90)

    # Plank seams (4 horizontal wooden slats)
    plank_h = sz // 4
    for p in range(1, 4):
        py = p * plank_h
        base[max(0, py - 2) : min(sz, py + 2), :, :] *= 0.42

    # Heavy riveted gunmetal steel frame border + diagonal X brace shadow
    bw = max(4, sz // 11)
    steel = np.array([56.0, 62.0, 68.0], dtype=np.float32)
    base[:bw, :, :] = steel
    base[-bw:, :, :] = steel
    base[:, :bw, :] = steel
    base[:, -bw:, :] = steel

    # Inner colored hazard stripe trim along frame edge (instant weapon-class readability from afar!)
    hw = max(2, sz // 28)
    ar, ag, ab = accent_rgb
    base[bw : bw + hw, bw:-bw, :] = [ar, ag, ab]
    base[-bw - hw : -bw, bw:-bw, :] = [ar, ag, ab]
    base[bw:-bw, bw : bw + hw, :] = [ar, ag, ab]
    base[bw:-bw, -bw - hw : -bw, :] = [ar, ag, ab]

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert("RGBA")
    draw = ImageDraw.Draw(img)

    # Corner steel bolts
    r_bolt = max(1, sz // 48)
    for bx in (bw // 2, sz - bw // 2):
        for by in (bw // 2, sz - bw // 2):
            draw.ellipse((bx - r_bolt, by - r_bolt, bx + r_bolt, by + r_bolt), fill=(155, 165, 175, 255))

    # Dark circular stencil backing medallion behind native PS1 weapon icon
    pad_c = int(sz * 0.19)
    draw.rounded_rectangle(
        (pad_c, pad_c, sz - pad_c, sz - pad_c),
        radius=max(4, sz // 18),
        fill=(22, 24, 28, 220),
        outline=(ar, ag, ab, 255),
        width=max(2, sz // 52),
    )

    # Composite native PS1 HUD weapon icon cleanly centered and bright!
    iw, ih = icon_img.size
    target_w = int(sz * 0.56)
    target_h = max(4, int(round(target_w * ih / max(iw, 1))))
    if target_h > int(sz * 0.48):
        target_h = int(sz * 0.48)
        target_w = max(4, int(round(target_h * iw / max(ih, 1))))
    ic_arr = np.array(icon_img.convert("RGBA"), dtype=np.float32)
    # Brighten dark PS1 HUD icon palette slightly so it pops vividly against dark stencil backing
    ic_arr[:, :, :3] = np.clip(ic_arr[:, :, :3] * 1.45 + 24.0, 0, 255)
    ic_bright = Image.fromarray(ic_arr.astype(np.uint8)).resize((target_w, target_h), Image.Resampling.NEAREST)
    img.alpha_composite(ic_bright, ((sz - target_w) // 2, (sz - target_h) // 2))

    if not hd_mode:
        return img, None, None
    n_img, mr_img = rv.generate_pbr_maps(img, is_wheel=False, clearcoat=False, is_ai=False)
    return img, n_img, mr_img


def _make_crate_top_texture(accent_rgb: tuple[int, int, int], hd_mode: bool) -> tuple[Image.Image, Image.Image | None, Image.Image | None]:
    sz = 256 if hd_mode else 64
    rng = np.random.default_rng(8811 + accent_rgb[0])
    base = np.zeros((sz, sz, 3), dtype=np.float32)
    grain = rng.standard_normal((sz, sz)) * 6.0
    base[:, :, 0] = np.clip(84 + grain, 44, 128)
    base[:, :, 1] = np.clip(76 + grain, 40, 118)
    base[:, :, 2] = np.clip(50 + grain, 26, 86)
    bw = max(4, sz // 11)
    base[:bw, :, :] = [56, 62, 68]
    base[-bw:, :, :] = [56, 62, 68]
    base[:, :bw, :] = [56, 62, 68]
    base[:, -bw:, :] = [56, 62, 68]
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert("RGBA")
    draw = ImageDraw.Draw(img)
    ar, ag, ab = accent_rgb
    # Crossed crate straps + glowing center diamond
    draw.line((bw, bw, sz - bw, sz - bw), fill=(48, 52, 58, 255), width=max(3, sz // 22))
    draw.line((sz - bw, bw, bw, sz - bw), fill=(48, 52, 58, 255), width=max(3, sz // 22))
    mid = sz // 2
    r = sz // 7
    draw.polygon([(mid, mid - r), (mid + r, mid), (mid, mid + r), (mid - r, mid)], fill=(ar, ag, ab, 255), outline=(255, 255, 255, 220))
    if not hd_mode:
        return img, None, None
    n_img, mr_img = rv.generate_pbr_maps(img, is_wheel=False, clearcoat=False, is_ai=False)
    return img, n_img, mr_img


def export_weapon_crate_glb(
    icon_img: Image.Image,
    accent_rgb: tuple[int, int, int],
    out_glb: Path,
    hd_mode: bool,
    size: float = 1.68,
) -> dict:
    """Export a 3D beveled-look wooden/steel military Weapon Crate with native PS1 stencil icon on all 4 sides."""
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    side_alb, side_nrm, side_mr = _make_crate_face_texture(icon_img, accent_rgb, hd_mode)
    top_alb, top_nrm, top_mr = _make_crate_top_texture(accent_rgb, hd_mode)

    side_bnd = {"albedo": side_alb, "pbr": {"std": (side_nrm, side_mr)} if hd_mode else {}}
    top_bnd = {"albedo": top_alb, "pbr": {"std": (top_nrm, top_mr)} if hd_mode else {}}

    mat_side = builder.get_material(("crate_side", 0), side_bnd, False, False, False, 0, False)
    mat_top = builder.get_material(("crate_top", 0), top_bnd, False, False, False, 0, False)

    h = size * 0.5
    buckets: dict[int, dict] = {
        mat_side: {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True},
        mat_top: {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True},
    }
    white = (1.0, 1.0, 1.0)
    # 4 vertical faces (y: 0..size so crate sits cleanly on the ground!)
    side_faces = [
        ((-h, 0, h), (h, 0, h), (h, size, h), (-h, size, h), (0, 0, 1)),
        ((h, 0, -h), (-h, 0, -h), (-h, size, -h), (h, size, -h), (0, 0, -1)),
        ((h, 0, h), (h, 0, -h), (h, size, -h), (h, size, h), (1, 0, 0)),
        ((-h, 0, -h), (-h, 0, h), (-h, size, h), (-h, size, -h), (-1, 0, 0)),
    ]
    for p0, p1, p2, p3, n in side_faces:
        b = buckets[mat_side]
        b["pos"].extend((p0, p1, p2, p0, p2, p3))
        b["nrm"].extend((n, n, n, n, n, n))
        b["col"].extend((white, white, white, white, white, white))
        b["uv"].extend(((0, 1), (1, 1), (1, 0), (0, 1), (1, 0), (0, 0)))

    # Top + Bottom faces
    top_faces = [
        ((-h, size, h), (h, size, h), (h, size, -h), (-h, size, -h), (0, 1, 0)),
        ((-h, 0, -h), (h, 0, -h), (h, 0, h), (-h, 0, h), (0, -1, 0)),
    ]
    for p0, p1, p2, p3, n in top_faces:
        b = buckets[mat_top]
        b["pos"].extend((p0, p1, p2, p0, p2, p3))
        b["nrm"].extend((n, n, n, n, n, n))
        b["col"].extend((white, white, white, white, white, white))
        b["uv"].extend(((0, 1), (1, 1), (1, 0), (0, 1), (1, 0), (0, 0)))

    builder.add_mesh_node("crate", buckets)
    builder.save_glb(out_glb)
    return {"tris": 12, "file_size": out_glb.stat().st_size}


def export_powerup_medallion_glb(
    icon_img: Image.Image,
    rim_rgb: tuple[float, float, float],
    out_glb: Path,
    hd_mode: bool,
    radius: float = 0.85,
) -> dict:
    """
    Export a glowing 3D spinning octagonal pickup emblem (Repair Wrench, Green Shield, Special/Whammy)
    featuring the native PS1 HUD.TBL icon crisp on BOTH front and back faces with a thick metallic rim!
    """
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    sz = 128 if hd_mode else 32
    face_img = Image.new("RGBA", (sz, sz), (16, 22, 28, 255))
    draw = ImageDraw.Draw(face_img)
    r_c = (int(rim_rgb[0] * 255), int(rim_rgb[1] * 255), int(rim_rgb[2] * 255), 255)
    draw.ellipse((4, 4, sz - 5, sz - 5), fill=(18, 24, 34, 255), outline=r_c, width=max(3, sz // 14))
    iw, ih = icon_img.size
    tw = int(sz * 0.68)
    th = max(4, int(round(tw * ih / max(iw, 1))))
    if th > int(sz * 0.68):
        th = int(sz * 0.68)
        tw = max(4, int(round(th * iw / max(ih, 1))))
    ic_arr = np.array(icon_img.convert("RGBA"), dtype=np.float32)
    ic_arr[:, :, :3] = np.clip(ic_arr[:, :, :3] * 1.45 + 22.0, 0, 255)
    ic_up = Image.fromarray(ic_arr.astype(np.uint8)).resize((tw, th), Image.Resampling.NEAREST)
    face_img.alpha_composite(ic_up, ((sz - tw) // 2, (sz - th) // 2))

    pbr = {"clearcoat": rv.generate_pbr_maps(face_img, clearcoat=True)} if hd_mode else {}
    mat_face = builder.get_material(("pu_face", 0), {"albedo": face_img, "pbr": pbr}, False, True, False, 0, False)
    mat_rim = builder.get_material(None, None, True, False, False, 0, False)

    buckets: dict[int, dict] = {
        mat_face: {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True},
        mat_rim: {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": False},
    }
    segs = 12 if hd_mode else 8
    half_d = 0.16
    white = (1.0, 1.0, 1.0)
    bf = buckets[mat_face]
    br = buckets[mat_rim]
    for i in range(segs):
        a0 = (2.0 * math.pi * i) / segs
        a1 = (2.0 * math.pi * (i + 1)) / segs
        x0, y0 = math.cos(a0) * radius, math.sin(a0) * radius
        x1, y1 = math.cos(a1) * radius, math.sin(a1) * radius
        u0, v0 = 0.5 + math.cos(a0) * 0.48, 0.5 - math.sin(a0) * 0.48
        u1, v1 = 0.5 + math.cos(a1) * 0.48, 0.5 - math.sin(a1) * 0.48

        # Front (+Z)
        bf["pos"].extend(((0, 0, half_d), (x0, y0, half_d), (x1, y1, half_d)))
        bf["nrm"].extend(((0, 0, 1), (0, 0, 1), (0, 0, 1)))
        bf["col"].extend((white, white, white))
        bf["uv"].extend(((0.5, 0.5), (u0, v0), (u1, v1)))

        # Back (-Z)
        bf["pos"].extend(((0, 0, -half_d), (x1, y1, -half_d), (x0, y0, -half_d)))
        bf["nrm"].extend(((0, 0, -1), (0, 0, -1), (0, 0, -1)))
        bf["col"].extend((white, white, white))
        bf["uv"].extend(((0.5, 0.5), (1.0 - u1, v1), (1.0 - u0, v0)))

        # Metallic rim band
        nx0, ny0 = math.cos(a0), math.sin(a0)
        nx1, ny1 = math.cos(a1), math.sin(a1)
        br["pos"].extend(((x0, y0, -half_d), (x1, y1, -half_d), (x1, y1, half_d), (x0, y0, -half_d), (x1, y1, half_d), (x0, y0, half_d)))
        br["nrm"].extend(((nx0, ny0, 0), (nx1, ny1, 0), (nx1, ny1, 0), (nx0, ny0, 0), (nx1, ny1, 0), (nx0, ny0, 0)))
        br["col"].extend((rim_rgb, rim_rgb, rim_rgb, rim_rgb, rim_rgb, rim_rgb))

    builder.add_mesh_node("powerup", buckets)
    builder.save_glb(out_glb)
    return {"tris": segs * 4, "file_size": out_glb.stat().st_size}


# ---------------------------------------------------------------------------
# 5. Patch Exact PS1 Weapon Hardpoints (0x8010..0x8016, 0x801F) into manifest.json
# ---------------------------------------------------------------------------
def compute_and_patch_vehicle_hardpoints(com_ents: list) -> None:
    """
    Compute each of the 18 vehicles' authentic PS1 weapon hardpoint sockets:
      - Stock (Lv.1) from SHARED/COMMON.EXP[0..17]
      - Hotrod (Lv.2) from SHARED/HOTRODS.EXP[0..17]
    and transform them into the exact centered/grounded GLB local frame of every vehicle variant!
    """
    veh_ents = rv.extract_xobf_entries(rv.ROOT / "SHELL/VEHICLES.EXP")
    hot_ents = rv.extract_xobf_entries(rv.ROOT / "SHARED/HOTRODS.EXP")
    wheels_xobf = rv.parse_xobf(veh_ents[18][0], veh_ents[18][1])
    manifest = json.loads(VEH_MANIFEST.read_text(encoding="utf-8"))

    SOCKET_NAMES = {
        0x8010: "bumper",
        0x8011: "rockets",  # Bull's Eye Rocket Pod
        0x8012: "homing",   # Interceptor Missile Rack
        0x8013: "cannon",   # Bruiser Cannon Turret
        0x8014: "mortar",   # Sky Hammer Mortar
        0x8015: "mines",    # Roadkill Mine Dropper (rear bumper!)
        0x8016: "mg",       # Hood / Front Machine Gun Turret!
        0x801F: "special",  # Special weapon / antenna socket
    }

    def get_common_sockets(cx: dict) -> dict[int, tuple[float, float, float]]:
        out: dict[int, tuple[float, float, float]] = {}
        parts = cx["parts"]
        if not parts:
            return out

        def walk(idx: int, pm: list[float]) -> None:
            cur = idx
            seen = set()
            while 0 <= cur < len(parts) and cur not in seen:
                seen.add(cur)
                p = parts[cur]
                wm = rv.mat4_mul(pm, rv.mat4_from_ps1_trs(p["pos"], p["rot"]))
                if p["id"] in SOCKET_NAMES and p["id"] not in out:
                    out[p["id"]] = (wm[3], wm[7], wm[11])
                if p["child"] >= 0:
                    walk(p["child"], wm)
                cur = p["next"]

        if parts[0]["child"] >= 0:
            walk(parts[0]["child"], rv.mat4_identity())
        return out

    def compute_variant_centering(veh_xobf: dict, root_idx: int, fw_idx: int, rw_idx: int, wide_rear: bool, veh_idx: int) -> tuple[float, float, float, float]:
        """Reproduce the exact (cx, ground_y, cz, hover_lift) offset used by build_vehicle_variant_glb!"""
        parts = veh_xobf["parts"]
        min_x = min_y = min_z = 1e9
        max_x = max_y = max_z = -1e9
        has_thrusters = False
        visited: set[int] = set()

        def is_mesh(pid: int) -> bool:
            return (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF

        def upd(pt: tuple[float, float, float]) -> None:
            nonlocal min_x, max_x, min_y, max_y, min_z, max_z
            x, y, z = pt
            if x < min_x: min_x = x
            if x > max_x: max_x = x
            if y < min_y: min_y = y
            if y > max_y: max_y = y
            if z < min_z: min_z = z
            if z > max_z: max_z = z

        def scan_mesh(xobf: dict, midx: int, wm: list[float]) -> None:
            if midx < 0 or midx >= len(xobf["meshes"]):
                return
            verts = xobf["meshes"][midx]["verts"]
            for f in xobf["meshes"][midx]["faces"]:
                for vi in f["verts"]:
                    if vi < len(verts):
                        upd(rv.transform_point(wm, verts[vi]))

        def blocks_wheel(cidx: int) -> bool:
            cur = cidx
            s = set()
            while 0 <= cur < len(parts) and cur not in s:
                s.add(cur)
                cpid = parts[cur]["id"]
                if is_mesh(cpid) or cpid == 0x07FF:
                    return True
                cur = parts[cur]["next"]
            return False

        def walk(idx: int, pm: list[float], follow_sib: bool, under_w: bool) -> None:
            nonlocal has_thrusters
            cur = idx
            while 0 <= cur < len(parts) and cur not in visited:
                visited.add(cur)
                p = parts[cur]
                wm = rv.mat4_mul(pm, rv.mat4_from_ps1_trs(p["pos"], p["rot"]))
                pid = p["id"]
                if is_mesh(pid):
                    midx = pid & 0x07FF
                    if midx < len(veh_xobf["meshes"]):
                        m = veh_xobf["meshes"][midx]
                        if veh_idx in (6, 13) and (pid & 0x0800) and m["faces"] and all((f["type"] in (0xD, 0xF)) and f["semi"] for f in m["faces"]):
                            has_thrusters = True
                        else:
                            scan_mesh(veh_xobf, midx, wm)
                is_ws = (pid in rv.WHEEL_SOCKETS) and (not under_w)
                if is_ws and not blocks_wheel(p["child"]):
                    is_f = pid in (0x8000, 0x8001)
                    is_l = pid in (0x8000, 0x8002, 0x8004)
                    wi = fw_idx if is_f else rw_idx
                    if wide_rear and (not is_f) and (wi + 2) < len(wheels_xobf["meshes"]):
                        wi += 2
                    wl = rv.mat4_from_ps1_trs((0, 0, 0), (0, 2048 if is_l else 0, 0))
                    ww = rv.mat4_identity()
                    ww[3], ww[7], ww[11] = wm[3], wm[7], wm[11]
                    scan_mesh(wheels_xobf, wi, rv.mat4_mul(ww, wl))
                if p["child"] >= 0:
                    walk(p["child"], wm, True, under_w or is_ws)
                if not follow_sib:
                    break
                cur = p["next"]

        rp = parts[root_idx]
        visited.add(root_idx)
        ident = rv.mat4_identity()
        if is_mesh(rp["id"]):
            scan_mesh(veh_xobf, rp["id"] & 0x07FF, ident)
        if rp["child"] >= 0:
            walk(rp["child"], ident, True, False)

        if min_y > 1e8:
            min_y = 0.0
        cx = 0.5 * (min_x + max_x) if min_x < 1e8 else 0.0
        cz = 0.5 * (min_z + max_z) if min_z < 1e8 else 0.0
        hover_lift = 0.56 if has_thrusters else 0.0
        return cx, -min_y, cz, hover_lift

    for v in manifest["vehicles"]:
        vi = v["index"]
        vx = rv.parse_xobf(veh_ents[vi][0], veh_ents[vi][1])
        com_socks = get_common_sockets(rv.parse_xobf(com_ents[vi][0], com_ents[vi][1]))
        hot_socks = get_common_sockets(rv.parse_xobf(hot_ents[vi][0], hot_ents[vi][1])) if vi < len(hot_ents) else com_socks
        parts = vx["parts"]
        root0 = 0
        root1 = parts[0]["next"] if parts and parts[0]["next"] >= 0 else -1

        var_hardpoints = {}
        for var_name, r_idx, wide_r in (
            [("upgraded", root0, True), ("stock", root1, False)] if root1 >= 0 else [("stock", root0, False)]
        ):
            cx, gy, cz, h_lift = compute_variant_centering(
                vx, r_idx, v["front_wheel_mesh"], v["rear_wheel_mesh"], wide_r, vi
            )
            raw_socks = hot_socks if var_name == "upgraded" else com_socks
            hp_hd = {}
            hp_ps1 = {}
            for sid, sname in SOCKET_NAMES.items():
                if sid in raw_socks:
                    sx, sy, sz = raw_socks[sid]
                    hp_ps1[sname] = [round(sx - cx, 3), round(sy + gy, 3), round(sz - cz, 3)]
                    hp_hd[sname] = [round(sx - cx, 3), round(sy + gy + h_lift, 3), round(sz - cz, 3)]
            var_hardpoints[var_name] = {"hd": hp_hd, "ps1": hp_ps1}

        v["hardpoints"] = var_hardpoints

    VEH_MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Patched exact PS1 weapon hardpoints for all {len(manifest['vehicles'])} vehicles into {VEH_MANIFEST}")


def _export_xobf1_pickup_glb(
    x1: dict,
    tex_bundles: list[dict],
    part_idx: int,
    out_glb: Path,
    hd_mode: bool,
    scale: float = 0.62,
    ground_y: bool = False,
    subdivide: bool = False,
    rot_y_deg: float = 0.0,
) -> dict:
    """
    Export a 100% NATIVE PS1 3D pickup/crate/salvage/powerup mesh from LEVELS/ROUTE66.EXP -> XOBF[1]!
    Centers X/Z (and grounds bottom at Y=0 when ground_y=True, e.g. for 3D Brown '?' & Green 'U.S. ARMY' crates!).
    """
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    p = x1["parts"][part_idx]
    midx = p["id"] & 0x07FF
    bkt: dict[int, dict] = {}
    rot_m = rv.mat4_from_ps1_trs((0, 0, 0), (0, int(round(rot_y_deg * 4096.0 / 360.0)), 0))
    rv.emit_mesh_into_buckets(builder, bkt, x1, tex_bundles, "r66_x1", midx, rot_m, is_wheel=False)

    if hd_mode and subdivide and bkt:
        bkt = rv.subdivide_buckets_pn(bkt, levels=1, crease_deg=54.0, curvature_weight=0.14)

    # Compute bounds & normalize scale + center cleanly
    xs, ys, zs = [], [], []
    for b in bkt.values():
        for px, py, pz in b["pos"]:
            xs.append(px); ys.append(py); zs.append(pz)
    cx = 0.5 * (min(xs) + max(xs)) if xs else 0.0
    cy = min(ys) if (ys and ground_y) else (0.5 * (min(ys) + max(ys)) if ys else 0.0)
    cz = 0.5 * (min(zs) + max(zs)) if zs else 0.0

    for b in bkt.values():
        b["pos"] = [((px - cx) * scale, (py - cy) * scale, (pz - cz) * scale) for px, py, pz in b["pos"]]

    tris = sum(len(b["pos"]) // 3 for b in bkt.values())
    builder.add_mesh_node(f"x1_p{part_idx}", bkt)
    builder.save_glb(out_glb)
    return {"tris": tris, "file_size": out_glb.stat().st_size}


# ---------------------------------------------------------------------------
# 6. Main Entrypoint
# ---------------------------------------------------------------------------
def export_native_special_projectiles(manifest: dict) -> None:
    """TBOLT.DLL 0x568..0x588 selects car-bank root 3, or root 2 on rand&3==0.

    0x80042478 reads the current car's bank, so stock and Hotrod are distinct.
    Preserve both native meshes; do not substitute generic rockets or shock rings.
    """
    for variant, filename in [('stock', 'COMMON.EXP'), ('upgraded', 'HOTRODS.EXP')]:
        entries = rv.extract_xobf_entries(rv.ROOT / 'SHARED' / filename)
        bank = rv.parse_xobf(*entries[1])
        for quality, hd in [('ps1', False), ('hd', True)]:
            textures, _ = rv.prepare_texture_bundles(bank['textures'], hd_mode=hd)
            for form, part in [('regular', 3), ('rare', 2)]:
                key = f'wheel_fortune_{variant}_{form}'
                path = OUT_COMBAT / quality / f'proj_{key}.glb'
                meta = _export_c19_part_glb(bank, textures, part, path, hd, center_xz=True)
                entry = manifest['projectiles'].setdefault(key, {})
                entry[quality] = path.relative_to(OUT_COMBAT.parent.parent).as_posix()
                entry.update(native_source=f'SHARED/{filename}', bank_index=1, root_part=part, tris=meta['tris'])
    manifest.setdefault('native_specials', {})['wheel_fortune'] = dict(
        source='SHARED/TBOLT.DLL', fire_entry='0x540',
        rare_probability=[1, 4], regular_part=3, rare_part=2,
        regular_impulse_units=64, rare_impulse_units=96,
        launcher_verified=True, damage_timing_verified=False)
    # Direct car-bank model selections in the retail firing callbacks.
    # Never infer model roots from the English weapon name.
    native_parts = {10: [('rift_blade', 2)], 14: [('hard_time', 1), ('hard_time_burst', 2)],
                    0: [('tantrum', 2)], 3: [('tow_hook', 2), ('tow_link', 3)],
                    4: [('rolling_thunder', 1)],
                    5: [('invasion_ufo', 3)],
                    6: [('mega_seg', 1), ('mega_tip', 2), ('mega_emitter', 3)],
                    7: [('lemming_missile', 1)],
                    9: [('chain_bolt', 1), ('chain_flare', 2), ('chain_aura', 3)],
                    11: [('disco_ball', 4), ('disco_ray_0', 3), ('disco_ray_1', 1), ('disco_ray_2', 2)],
                    15: [('star_sat', 1), ('star_reticle', 2), ('star_lock', 3), ('star_beam', 4), ('star_scorch', 5)],
                    16: [('hades_ring', 1), ('hades_orb', 2), ('hades_portal', 3)],
                    17: [('tribal_eagle', 1), ('tribal_glide', 2), ('tribal_trail', 3), ('tribal_debris_a', 4), ('tribal_debris_b', 5), ('tribal_tornado', 7)]}
    for variant, filename in [('stock', 'COMMON.EXP'), ('upgraded', 'HOTRODS.EXP')]:
        entries = rv.extract_xobf_entries(rv.ROOT / 'SHARED' / filename)
        for bank_index, parts in native_parts.items():
            bank = rv.parse_xobf(*entries[bank_index])
            for quality, hd in [('ps1', False), ('hd', True)]:
                textures, _ = rv.prepare_texture_bundles(bank['textures'], hd_mode=hd)
                for name, root in parts:
                    key = f'{name}_{variant}'
                    path = OUT_COMBAT / quality / f'proj_{key}.glb'
                    meta = _export_c19_part_glb(bank, textures, root, path, hd, center_xz=True)
                    entry = manifest['projectiles'].setdefault(key, {})
                    entry[quality] = path.relative_to(OUT_COMBAT.parent.parent).as_posix()
                    entry.update(native_source=f'SHARED/{filename}', bank_index=bank_index, root_part=root, tris=meta['tris'])
    # BUS.DLL 0x270..0x284 spawns COMMON.EXP[19] part 11 (native Smog Check gas cloud).
    com_entries = rv.extract_xobf_entries(rv.ROOT / 'SHARED' / 'COMMON.EXP')
    c19_bank = rv.parse_xobf(*com_entries[19])
    for quality, hd in [('ps1', False), ('hd', True)]:
        textures, _ = rv.prepare_texture_bundles(c19_bank['textures'], hd_mode=hd)
        path = OUT_COMBAT / quality / 'proj_smog_cloud.glb'
        meta = _export_c19_part_glb(c19_bank, textures, 11, path, hd, center_xz=True)
        entry = manifest['projectiles'].setdefault('smog_cloud', {})
        entry[quality] = path.relative_to(OUT_COMBAT.parent.parent).as_posix()
        entry.update(native_source='SHARED/COMMON.EXP', bank_index=19, root_part=11, tris=meta['tris'])
    # Blazin' Glory clones the original bike model, rather than generic rockets.
    vehicles = json.loads((OUT_COMBAT.parent / 'vehicles' / 'manifest.json').read_text())['vehicles']
    for variant in ['stock', 'upgraded']:
        manifest['projectiles'][f'blazin_glory_{variant}'] = {
            quality: vehicles[2]['variants'][variant][quality]['file'] for quality in ['ps1', 'hd']}


def main() -> None:
    t0 = time.perf_counter()
    print("Loading SHARED/COMMON.EXP, LEVELS/ROUTE66.EXP (XOBF[1]) & SHARED/HUD.TBL...")
    com_ents = rv.extract_xobf_entries(rv.ROOT / "SHARED/COMMON.EXP")
    c19 = rv.parse_xobf(com_ents[19][0], com_ents[19][1])

    # Load authentic native 3D pickup/crate library from LEVELS/ROUTE66.EXP -> FORM:XOBF[1]!
    r66_xobfs = rv.extract_xobf_entries(rv.ROOT / "LEVELS/ROUTE66.EXP")
    x1 = rv.parse_xobf(r66_xobfs[1][0], r66_xobfs[1][1])
    x1_tex_ps1, _ = rv.prepare_texture_bundles(x1["textures"], hd_mode=False)
    x1_tex_hd, _ = rv.prepare_texture_bundles(x1["textures"], hd_mode=True)

    # 1) Native HUD.TBL Icons + Structural Bezels
    raw_icons = extract_hud_icons(OUT_COMBAT / "hud")
    print(f"  Extracted {len(raw_icons)} native PS1 HUD icons + 6 HUD.TBL frames -> {OUT_COMBAT / 'hud'}")

    # 2) Authentic Animated VFX Flipbook Sprite Sheets
    vfx_meta = export_vfx_flipbooks(c19, OUT_COMBAT / "vfx")
    print(f"  Exported {len(vfx_meta)} animated PS1 VFX flipbook sheets (PS1 + 4x HD)")

    # 3) Prepare COMMON[19] texture bundles (only textures 191..227 + 0..16 needed for 3D weapons/projectiles/shield!)
    print("Preparing 4x HD PBR textures for COMMON.EXP[19] 3D weapons & XOBF[1] native crates/pickups...")
    tex_ps1, _ = rv.prepare_texture_bundles(c19["textures"], hd_mode=False)
    tex_hd = [{"albedo": im, "pbr": {}, "ai": False} for im in c19["textures"]]
    used_tids = list(range(191, len(c19["textures"]))) + [0, 1, 2, 3, 14, 15, 16]
    for ti in used_tids:
        if ti < len(c19["textures"]):
            hd_im = rv.upscale_texture_hd(c19["textures"][ti], scale=4, max_dim=256)
            pbr = {
                "std": rv.generate_pbr_maps(hd_im, is_wheel=False, clearcoat=False),
                "clearcoat": rv.generate_pbr_maps(hd_im, is_wheel=False, clearcoat=True),
                "wheel": rv.generate_pbr_maps(hd_im, is_wheel=True),
            }
            tex_hd[ti] = {"albedo": hd_im, "pbr": pbr, "ai": False}

    # 4) Export 6 Mounted 3D Weapons + Brimstone Burner (Flamer) + 5 Real 3D Projectiles + Shield
    weapons_spec = {
        # id: (c19_root_part, split_children, subdivide, center_xz)
        "mg":      (206, False, False, False),
        "rockets": (172, False, False, True),
        "homing":  (184, False, False, False),
        "cannon":  (176, True,  False, False),  # base + recoiling barrel!
        "mortar":  (179, True,  False, False),  # base + recoiling mortar tube!
        "mines":   (208, False, False, False),
    }
    projectiles_spec = {
        # id: (c19_root_part, subdivide, export_all_anm)
        "rocket": (174, False, False),
        "homing": (186, False, False),
        "cannon": (197, True,  False),
        "mortar": (188, False, False),
        "mine":   (191, False, True),  # 2-frame blinking olive <-> red armed mine!
    }

    # 100% NATIVE PS1 3D Crates, Powerups, Floating Weapon Pickups & Yellow Salvage Coins from ROUTE66 XOBF[1]!
    x1_crates_spec = {
        # kind: (x1_part_idx, scale, ground_y, subdivide)
        "brown": (5, 0.56, True, False),   # Native PS1 Brown '?' Surprise Crate (x1[4,5])!
        "green": (6, 0.60, True, False),   # Native PS1 Green 'U.S. ARMY' Special Crate (x1[6,7])!
    }
    x1_powerups_spec = {
        "wrench":  (0, 0.52, False, True),   # Native 3D Chrome Repair Wrench (PU_Health)
        "jammer":  (2, 0.55, False, False),  # Native 3D Yellow Zig-Zag Radar Jammer (PU_RadarJammer)
        "double":  (3, 0.55, False, False),  # Native 3D Blue/Cyan 'X' 2x Damage (PU_WeaponUpgrade)
        "shield":  (4, 0.52, False, False),  # Native 3D Green Diamond Shield (PU_Shield)
        "hover":   (8, 0.56, False, False),  # Native 3D Blue Hover Pod Upgrade (I_Hover, x1[8])
    }
    x1_quest_spec = {
        "briefcase": (20, 0.56, False, False), # Native 3D Quest Briefcase (x1[20], 0x10014)
        "gascan":    (21, 0.58, False, False), # Native 3D Quest Gas Can (x1[21], 0x10015)
        "bomb":      (22, 0.58, False, False), # Native 3D Quest Booby-Trap Bomb (x1[22], 0x10016)
    }
    x1_weapon_pickups_spec = {
        "homing":  (10, 0.56, False, False), # Native 3D Interceptor Missile pickup
        "cannon":  (11, 0.56, False, False), # Native 3D Bruiser Cannon pickup
        "rockets": (12, 0.60, False, False), # Native 3D Bull's Eye Rocket Pod pickup
        "mines":   (13, 0.65, False, False), # Native 3D Roadkill Mine Dropper pickup
        "mortar":  (14, 0.56, False, False), # Native 3D Sky Hammer Mortar pickup
        "flamer":  (15, 0.52, False, False), # Native 3D Brimstone Burner pickup
    }
    x1_salvage_spec = {
        "speed": (16, 0.36, False, False),   # Yellow Top Speed Arrow Salvage Coin
        "accel": (17, 0.36, False, False),   # Yellow Acceleration Gauge Salvage Coin
        "armor": (18, 0.36, False, False),   # Yellow Armor Wrench Salvage Coin
        "avoid": (19, 0.36, False, False),   # Yellow Avoidance Crosshair Salvage Coin
    }

    manifest_out: dict = {
        "weapons": {},
        "projectiles": {},
        "crates": {},
        "powerups": {},
        "quest_items": {},
        "weapon_pickups": {},
        "salvage": {},
        "fx": {},
        "vfx": vfx_meta,
        "hud_icons": {k: f"assets/combat/hud/icon_{k}.png" for k in raw_icons},
        "hud_frames": {
            "radar_bezel": "assets/combat/hud/hud_radar_bezel.png",
            "weapon_pod":  "assets/combat/hud/hud_weapon_pod.png",
            "armor_frame": "assets/combat/hud/hud_armor_frame.png",
            "armor_bars":  "assets/combat/hud/hud_armor_bars.png",
            "led_green":   "assets/combat/hud/hud_led_green.png",
            "led_amber":   "assets/combat/hud/hud_led_amber.png",
        },
    }

    for q_name, hd_mode, tb, x1_tb in (("ps1", False, tex_ps1, x1_tex_ps1), ("hd", True, tex_hd, x1_tex_hd)):
        qdir = OUT_COMBAT / q_name
        qdir.mkdir(parents=True, exist_ok=True)

        for wid, (rpi, split_c, sub_d, ctr) in weapons_spec.items():
            fname = f"wep_{wid}.glb"
            meta = _export_c19_part_glb(c19, tb, rpi, qdir / fname, hd_mode, split_children=split_c, subdivide=sub_d, center_xz=ctr)
            manifest_out["weapons"].setdefault(wid, {})[q_name] = f"assets/combat/{q_name}/{fname}"
            if hd_mode:
                manifest_out["weapons"][wid]["muzzle"] = meta["muzzle"][0] if meta["muzzle"] else [0.0, 0.2, 0.9]
                manifest_out["weapons"][wid]["tris"] = meta["tris"]

        # Mounted Brimstone Burner (Flamethrower) built cleanly from XOBF[1] p[15] scaled to car hardpoint!
        fl_name = "wep_flamer.glb"
        fl_meta = _export_xobf1_pickup_glb(x1, x1_tb, 15, qdir / fl_name, hd_mode, scale=0.38, ground_y=True, subdivide=False)
        manifest_out["weapons"].setdefault("flamer", {})[q_name] = f"assets/combat/{q_name}/{fl_name}"
        if hd_mode:
            manifest_out["weapons"]["flamer"]["muzzle"] = [0.0, 0.28, 0.95]
            manifest_out["weapons"]["flamer"]["tris"] = fl_meta["tris"]

        for pid, (rpi, sub_d, all_anm) in projectiles_spec.items():
            fname = f"proj_{pid}.glb"
            _export_c19_part_glb(c19, tb, rpi, qdir / fname, hd_mode, subdivide=sub_d, export_all_anm_frames=all_anm, center_xz=True)
            manifest_out["projectiles"].setdefault(pid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

        # 3D Green Forcefield Shield Dome (p[205], 6 animated frames tex 214..219!)
        sh_name = "fx_shield.glb"
        _export_c19_part_glb(
            c19, tb, 205, qdir / sh_name, hd_mode,
            subdivide=True, export_all_anm_frames=True, force_additive_tex=[214, 215, 216, 217, 218, 219]
        )
        manifest_out["fx"].setdefault("shield", {})[q_name] = f"assets/combat/{q_name}/{sh_name}"

        # 100% Native PS1 3D Crates (Brown '?' Surprise Crate & Green 'U.S. ARMY' Special Crate!)
        for cid, (pi, sc, gy, sub) in x1_crates_spec.items():
            fname = f"crate_{cid}.glb"
            _export_xobf1_pickup_glb(x1, x1_tb, pi, qdir / fname, hd_mode, scale=sc, ground_y=gy, subdivide=sub)
            manifest_out["crates"].setdefault(cid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

        # 100% Native PS1 3D Powerups (Chrome Wrench, Yellow Radar Jammer, Blue X 2x Damage, Green Diamond Shield, Blue Hover Pod)
        for puid, (pi, sc, gy, sub) in x1_powerups_spec.items():
            fname = f"pickup_{puid}.glb"
            _export_xobf1_pickup_glb(x1, x1_tb, pi, qdir / fname, hd_mode, scale=sc, ground_y=gy, subdivide=sub)
            manifest_out["powerups"].setdefault(puid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

        # 100% Native PS1 3D Quest Objectives (Briefcase, Gas Can, Booby-Trap Bomb from ROUTE66 XOBF[1] p[20..22])
        for qid, (pi, sc, gy, sub) in x1_quest_spec.items():
            fname = f"quest_{qid}.glb"
            _export_xobf1_pickup_glb(x1, x1_tb, pi, qdir / fname, hd_mode, scale=sc, ground_y=gy, subdivide=sub)
            manifest_out["quest_items"].setdefault(qid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

        # 100% Native PS1 3D Floating Weapon Pickups (higher-res XOBF[1] textures!)
        for wpid, (pi, sc, gy, sub) in x1_weapon_pickups_spec.items():
            fname = f"drop_{wpid}.glb"
            _export_xobf1_pickup_glb(x1, x1_tb, pi, qdir / fname, hd_mode, scale=sc, ground_y=gy, subdivide=sub)
            manifest_out["weapon_pickups"].setdefault(wpid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

        # 100% Native PS1 3D Yellow Salvage Upgrade Coins (dropped on enemy TOTALED!)
        for svid, (pi, sc, gy, sub) in x1_salvage_spec.items():
            fname = f"salvage_{svid}.glb"
            _export_xobf1_pickup_glb(x1, x1_tb, pi, qdir / fname, hd_mode, scale=sc, ground_y=gy, subdivide=sub)
            manifest_out["salvage"].setdefault(svid, {})[q_name] = f"assets/combat/{q_name}/{fname}"

    export_native_special_projectiles(manifest_out)
    (OUT_COMBAT / "combat_manifest.json").write_text(json.dumps(manifest_out, indent=2), encoding="utf-8")

    # 5) Patch exact PS1 weapon hardpoints for ALL 18 cars (COMMON for Stock, HOTRODS for Hotrod!)
    compute_and_patch_vehicle_hardpoints(com_ents)

    elapsed = time.perf_counter() - t0
    print(f"\nAuthentic PS1 Combat Assets Pipeline finished in {elapsed:.1f}s!")
    print(f"  Weapons       : {list(manifest_out['weapons'].keys())}")
    print(f"  Projectiles   : {list(manifest_out['projectiles'].keys())}")
    print(f"  Native Crates : {list(manifest_out['crates'].keys())} (from ROUTE66 XOBF[1] p[5,6])")
    print(f"  Native Pickups: {list(manifest_out['powerups'].keys())} + {list(manifest_out['weapon_pickups'].keys())}")
    print(f"  Salvage Coins : {list(manifest_out['salvage'].keys())}")
    print(f"  VFX Sheets    : {len(vfx_meta)} animated flipbooks | HUD frames: {len(manifest_out['hud_frames'])}")
    print(f"  Output Dir    : {OUT_COMBAT}")


if __name__ == "__main__":
    if '--specials-only' in sys.argv:
        manifest_path = OUT_COMBAT / 'combat_manifest.json'
        manifest = json.loads(manifest_path.read_text())
        export_native_special_projectiles(manifest)
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
        print('Exported native Wheel O\' Fortune projectiles (stock/Hotrod, regular/rare, PS1/HD).')
    else:
        main()
