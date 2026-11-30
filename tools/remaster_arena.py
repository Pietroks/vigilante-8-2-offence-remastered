#!/usr/bin/env python3
"""
Vigilante 8: 2nd Offense (PS1 / SLUS_008.68) — Complete 3D Arena Extractor & HD Remaster Pipeline.

Decodes native in-game FORM:TERR arena files (e.g. LEVELS/ROUTE66.EXP — Meteor Crater, Route 40, Arizona)
using 100% native full-resolution assets from the level file + SHARED/COMMON.EXP[19] pickups:
  - 6x ZONE (64x64x4B) + ZMAP (32x32) stitched into continuous 192x128 heightfield + baked AO lightmap
  - XBMP (400x160 = 40 native 40x40 tiles) + XTIN (256x36B nibble-indexed tile table + D4 flip/rotate)
    repacked into a seam-free gutter-padded 4x HD PBR Terrain Atlas (Albedo + Tangent Normal + Roughness)
  - 29x JUNC + 25x RSEG cubic Bezier highways & dirt trails using native XRTP (64x32) road textures
  - 226x FORM:OBJ instances referencing native XOBF[0] landmarks (Observatory, 66 Drive-In Theatre,
    Service Station, Donut Shop, Fruit Stands, Billboards, Giant Burger, Rocket, Police Cars, Cacti,
    Meteorites, Alien Antenna, Road Signs) + SHARED/COMMON.EXP[19] pickups (Wrench, Special, Crates, Bombs)
  - XBGM (256x92) native Arizona desert horizon panorama upscaled cleanly to 4x HD

Exports dual PS1 (1999) + Remaster HD sets into web/public/assets/arenas/<slug>/ + arena.json
(with embedded heightmap & spawn points for real-time 60fps vehicle driving physics!).

Usage:
    python tools/remaster_arena.py --level ROUTE66
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

# Reuse verified TIM/LZSS, XOBF parser, PN-Triangle subdivision, PBR generator & GlbBuilder
sys.path.insert(0, str(Path(__file__).resolve().parent))
import remaster_vehicles as rv
from extract_quests import extract_route66_quests

ROOT = rv.ROOT
OUT_WEB_ARENAS = Path(__file__).resolve().parents[1] / 'web' / 'public' / 'assets' / 'arenas'
OUT_RAW_ARENAS = Path(__file__).resolve().parents[1] / 'assets_extracted' / 'arenas'
OUT_HD_ARENAS = Path(__file__).resolve().parents[1] / 'assets_remastered' / 'arenas'
AI_ARENA_DIR = Path(__file__).resolve().parents[1] / 'assets_remastered' / 'ai_overrides' / 'arenas'

CELL_SIZE = 4.0      # 65536 PS1 units * WORLD_SCALE (1/16384) = 4.0 meters per terrain cell
HEIGHT_SCALE = 0.125 # (h / 32.0) * 4.0m = h * 0.125m


# ---------------------------------------------------------------------------
# 1. IFF FORM:TERR Parser
# ---------------------------------------------------------------------------
def walk_iff(data: bytes, start: int = 0, end: int | None = None) -> list[tuple]:
    if end is None:
        end = len(data)
    pos = start
    out = []
    while pos + 8 <= end:
        tag = data[pos : pos + 4]
        size = struct.unpack_from(">I", data, pos + 4)[0]
        pstart = pos + 8
        pend = pstart + size
        if tag == b"FORM" and pstart + 4 <= end:
            sub = data[pstart : pstart + 4].decode("ascii", "replace")
            out.append((f"FORM:{sub}", size, pstart, walk_iff(data, pstart + 4, min(pend, end))))
        else:
            out.append((tag.decode("ascii", "replace"), size, pstart, []))
        pos = pend + (size & 1)
    return out


def parse_level_exp(exp_path: Path) -> dict:
    raw = exp_path.read_bytes()
    tree = walk_iff(raw)
    children = tree[0][3]

    title = exp_path.stem
    subtitle = ""
    cols = []
    suna = (0, 0, 0)
    zmap = None
    zones = []
    xtin = None
    xbmp = None
    xbgm = None
    xrtps = []
    juncs = []
    rsegs = []
    xobfs = []
    xobf_bins = []
    objs = []

    for tag, sz, off, ch in children:
        payload = raw[off : off + sz]
        if tag == "TITL":
            title = payload.split(b"\x00")[0].decode("ascii", "replace").strip()
        elif tag == "TEXT":
            subtitle = payload.split(b"\x00")[0].decode("ascii", "replace").strip().replace("\r\n", " — ")
        elif tag == "COLS":
            cols = [tuple(payload[i : i + 4]) for i in range(0, sz, 4)]
        elif tag == "SUNA":
            suna = struct.unpack_from(">4i", payload, 0)
        elif tag == "ZMAP":
            zmap = np.array(struct.unpack_from(">1024H", payload, 0), dtype=np.int32).reshape(32, 32)
        elif tag == "ZONE":
            zones.append(np.frombuffer(payload, dtype=np.uint8).reshape(64, 64, 4))
        elif tag == "XTIN":
            xtin = payload
        elif tag == "XBMP":
            xbmp = rv.decode_tim(payload)
        elif tag == "XBGM":
            for shift in (0, 4, 8):
                if shift + 8 <= sz and struct.unpack_from("<I", payload, shift)[0] == 0x10:
                    xbgm = rv.decode_tim(payload[shift:])
                    break
        elif tag == "XRTP":
            w_fp, l_fp = struct.unpack_from(">ii", payload, 0)
            tim_img = rv.decode_tim(payload[12:])
            xrtps.append({
                "width_cells": w_fp / 65536.0,
                "tile_len_cells": l_fp / 65536.0,
                "image": tim_img,
            })
        elif tag == "JUNC":
            jx, jz, jf = struct.unpack_from(">iiH", payload, 0)
            juncs.append({"x": jx / 65536.0, "z": jz / 65536.0, "flags": jf})
        elif tag == "RSEG":
            f0, f1, f2, j0, j1 = struct.unpack_from(">5H", payload, 0)
            t0x, t0z, t1x, t1z = struct.unpack_from(">4i", payload, 10)
            rsegs.append({
                "road_type": f0,
                "sub_type": f1,
                "j0": j0,
                "j1": j1,
                "t0": (t0x / 65536.0, t0z / 65536.0),
                "t1": (t1x / 65536.0, t1z / 65536.0),
            })
        elif tag == "FORM:XOBF":
            bin_c = [c for c in ch if c[0] == "BIN "]
            anm_c = [c for c in ch if c[0] == "ANM "]
            if bin_c:
                bdata = raw[bin_c[0][2] : bin_c[0][2] + bin_c[0][1]]
                adata = raw[anm_c[0][2] : anm_c[0][2] + anm_c[0][1]] if anm_c else None
                xobfs.append(rv.parse_xobf(bdata, adata))
                xobf_bins.append(bdata)
        elif tag == "FORM:OBJ ":
            head_c = [c for c in ch if c[0] == "HEAD"]
            if head_c:
                h = raw[head_c[0][2] : head_c[0][2] + head_c[0][1]]
                otype, oid, f1, f2 = struct.unpack_from(">4H", h, 0)
                ox, oy, oz = struct.unpack_from(">3i", h, 8)
                rx, ry, rz = struct.unpack_from(">3h", h, 20)
                part_idx = struct.unpack_from(">i", h, 26)[0]
                extra = struct.unpack_from(">i", h, 30)[0]
                name = h[34:].split(b"\x00")[0].decode("ascii", "replace")
                objs.append({
                    "type": otype,
                    "id": oid,
                    "f1": f1,
                    "f2": f2,
                    "pos_ps1": (ox, oy, oz),
                    "pos_cells": (ox / 65536.0, oy / 65536.0, oz / 65536.0),
                    "rot": (rx, ry, rz),
                    "part_idx": part_idx,
                    "extra": extra,
                    "name": name,
                })

    # Stitch active ZMAP rectangle into continuous terrain grids (x_z cell order verified!)
    nz_rows, nz_cols = np.where(zmap > 0)
    r0, r1 = int(nz_rows.min()), int(nz_rows.max())
    c0, c1 = int(nz_cols.min()), int(nz_cols.max())
    grid_z = (r1 - r0 + 1) * 64
    grid_x = (c1 - c0 + 1) * 64

    h_grid = np.zeros((grid_z, grid_x), dtype=np.float32)
    ao_grid = np.full((grid_z, grid_x), 128, dtype=np.uint8)
    tile_grid = np.zeros((grid_z, grid_x), dtype=np.uint8)

    for r in range(r0, r1 + 1):
        for c in range(c0, c1 + 1):
            zid = int(zmap[r, c])
            if zid <= 0 or zid > len(zones):
                continue
            arr = zones[zid - 1]  # shape (64, 64, 4) indexed [lx, lz]
            gz0 = (r - r0) * 64
            gx0 = (c - c0) * 64
            h = ((arr[:, :, 0].astype(np.int32) << 8) | arr[:, :, 1].astype(np.int32)).T
            h_grid[gz0 : gz0 + 64, gx0 : gx0 + 64] = h
            ao_grid[gz0 : gz0 + 64, gx0 : gx0 + 64] = arr[:, :, 2].T
            tile_grid[gz0 : gz0 + 64, gx0 : gx0 + 64] = arr[:, :, 3].T

    return {
        "title": title,
        "subtitle": subtitle,
        "cols": cols,
        "suna": suna,
        "zmap_origin_cell": (c0 * 64, r0 * 64),
        "grid_x": grid_x,
        "grid_z": grid_z,
        "h_grid": h_grid,
        "ao_grid": ao_grid,
        "tile_grid": tile_grid,
        "xtin": xtin,
        "xbmp": xbmp,
        "xbgm": xbgm,
        "xrtps": xrtps,
        "juncs": juncs,
        "rsegs": rsegs,
        "xobfs": xobfs,
        "xobf_bins": xobf_bins,
        "objs": objs,
    }


# ---------------------------------------------------------------------------
# 2. Level 2 HD Terrain & Road PBR Texture Remastering (Seam-Free Padded Atlas)
# ---------------------------------------------------------------------------
def _multi_octave_grain(h: int, w: int, seed: int) -> np.ndarray:
    """Fast deterministic multi-scale procedural rock/sand micro-detail (-1..+1) in numpy."""
    rng = np.random.default_rng(seed)
    fine = rng.standard_normal((h, w), dtype=np.float32)
    # Medium octave (1/2 scale) + coarse pebble octave (1/4 scale)
    med_raw = rng.standard_normal((max(h // 2, 2), max(w // 2, 2)), dtype=np.float32)
    med = np.array(
        Image.fromarray(((np.clip(med_raw, -3, 3) + 3.0) / 6.0 * 255).astype(np.uint8)).resize(
            (w, h), Image.Resampling.BILINEAR
        ),
        dtype=np.float32,
    ) / 127.5 - 1.0
    crs_raw = rng.standard_normal((max(h // 4, 2), max(w // 4, 2)), dtype=np.float32)
    crs = np.array(
        Image.fromarray(((np.clip(crs_raw, -3, 3) + 3.0) / 6.0 * 255).astype(np.uint8)).resize(
            (w, h), Image.Resampling.BICUBIC
        ),
        dtype=np.float32,
    ) / 127.5 - 1.0
    return 0.45 * fine + 0.35 * med + 0.20 * crs


def build_terrain_atlas_bundle(
    xbmp: Image.Image,
    hd_mode: bool,
    ai_dir: Path | None = None,
) -> dict:
    """
    Pack the 40 native 40x40 tiles of XBMP (10x4) into a gutter-padded texture atlas so
    WebGL mipmapping + 16x Anisotropic Filtering has ZERO tile-bleed seams!

    In HD mode:
      - Each native 40x40 tile is upscaled to 128x128 (or loaded from AI override if present)
      - Subtle desert rock/sand micro-detail is synthesized into albedo, Tangent Normal & Roughness maps
      - Surrounded by an 8px replicated gutter border -> 144x144 cell -> 1440x576 final atlas
    In PS1 mode:
      - Each native 40x40 tile gets a 2px gutter border -> 44x44 cell -> 440x176 crisp Nearest atlas
    """
    src_arr = np.array(xbmp.convert("RGB"), dtype=np.uint8)
    cols, rows = 10, 4
    tile_sz = 224 if hd_mode else 40
    gutter = 10 if hd_mode else 2
    cell = tile_sz + 2 * gutter

    atlas_rgb = np.zeros((rows * cell, cols * cell, 3), dtype=np.uint8)
    atlas_nrm = np.zeros((rows * cell, cols * cell, 3), dtype=np.uint8) if hd_mode else None
    atlas_mr = np.zeros((rows * cell, cols * cell, 3), dtype=np.uint8) if hd_mode else None

    for r in range(rows):
        for c in range(cols):
            raw_tile = Image.fromarray(src_arr[r * 40 : (r + 1) * 40, c * 40 : (c + 1) * 40])
            ai_tile = (ai_dir / f"terrain_r{r}_c{c}.png") if (hd_mode and ai_dir is not None) else None

            if not hd_mode:
                t_rgb = np.array(raw_tile, dtype=np.uint8)
                padded_rgb = np.pad(t_rgb, ((gutter, gutter), (gutter, gutter), (0, 0)), mode="edge")
                atlas_rgb[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = padded_rgb
                continue

            if ai_tile is not None and ai_tile.exists():
                up_rgb = np.array(
                    Image.open(ai_tile).convert("RGB").resize((tile_sz, tile_sz), Image.Resampling.LANCZOS),
                    dtype=np.float32,
                )
                is_ai = True
            else:
                # 3-stage Lanczos + edge clarity + PS3 desert pebble / cliff strata micro-detail
                t2 = raw_tile.resize((96, 96), Image.Resampling.LANCZOS).filter(
                    ImageFilter.UnsharpMask(radius=1.0, percent=145, threshold=2)
                )
                t4 = t2.resize((tile_sz, tile_sz), Image.Resampling.LANCZOS).filter(
                    ImageFilter.UnsharpMask(radius=0.85, percent=110, threshold=2)
                )
                up_rgb = np.array(t4, dtype=np.float32)
                grain = _multi_octave_grain(tile_sz, tile_sz, seed=1000 + r * 31 + c)
                # Row 2 tiles are Arizona stratified canyon cliff faces: inject horizontal rock bands!
                if r == 2 and c < 7:
                    yy = np.linspace(0.0, 1.0, tile_sz, dtype=np.float32)[:, None]
                    strata = np.sin(yy * 46.0 + c) * 0.55 + np.sin(yy * 112.0 + c * 2.3) * 0.45
                    up_rgb = np.clip(up_rgb + (grain * 6.0 + strata * 5.0)[:, :, None], 0, 255)
                else:
                    up_rgb = np.clip(up_rgb + grain[:, :, None] * 7.5, 0, 255)
                # Subtle warm desert contrast enhancement
                lum = (0.299 * up_rgb[:, :, 0] + 0.587 * up_rgb[:, :, 1] + 0.114 * up_rgb[:, :, 2])[:, :, None]
                up_rgb = np.clip(lum + (up_rgb - lum) * 1.13, 0, 255)
                is_ai = False

            t_rgb_u8 = up_rgb.astype(np.uint8)
            # Generate crisp desert rock/dirt Tangent Normal + Roughness PBR map for this tile!
            t_rgba = Image.fromarray(np.dstack([t_rgb_u8, np.full((tile_sz, tile_sz), 255, dtype=np.uint8)]))
            n_img, mr_img = generate_terrain_tile_pbr(t_rgba, seed=2000 + r * 31 + c, is_ai=is_ai)
            t_nrm = np.array(n_img, dtype=np.uint8)
            t_mr = np.array(mr_img, dtype=np.uint8)

            # Pad tile with edge replication so mipmaps never bleed neighbor tiles
            atlas_rgb[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = np.pad(
                t_rgb_u8, ((gutter, gutter), (gutter, gutter), (0, 0)), mode="edge"
            )
            atlas_nrm[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = np.pad(
                t_nrm, ((gutter, gutter), (gutter, gutter), (0, 0)), mode="edge"
            )
            atlas_mr[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = np.pad(
                t_mr, ((gutter, gutter), (gutter, gutter), (0, 0)), mode="edge"
            )

    albedo_img = Image.fromarray(atlas_rgb)
    normal_img = Image.fromarray(atlas_nrm) if atlas_nrm is not None else None
    mr_img = Image.fromarray(atlas_mr) if atlas_mr is not None else None
    return {
        "albedo": albedo_img,
        "normal": normal_img,
        "mr": mr_img,
        "cols": cols,
        "rows": rows,
        "tile_sz": tile_sz,
        "gutter": gutter,
        "cell": cell,
    }


def generate_terrain_tile_pbr(tile_rgba: Image.Image, seed: int, is_ai: bool = False) -> tuple[Image.Image, Image.Image]:
    """Generate tactile desert sand/gravel/rock Tangent Normal + Matte MetallicRoughness PBR maps."""
    arr = np.array(tile_rgba.convert("RGBA"), dtype=np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    h_px, w_px = lum.shape

    h_pil = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8))
    h_med = np.array(h_pil.filter(ImageFilter.GaussianBlur(radius=1.1)), dtype=np.float32) / 255.0
    h_fine = np.array(h_pil.filter(ImageFilter.GaussianBlur(radius=0.35)), dtype=np.float32) / 255.0
    height = 0.55 * h_med + 0.45 * h_fine

    # Add subtle micro pebble/sand slope bump
    micro = _multi_octave_grain(h_px, w_px, seed=seed) * (0.012 if is_ai else 0.022)
    height = np.clip(height + micro, 0.0, 1.0)

    hp = np.pad(height, 1, mode="edge")
    dx = (
        (hp[0:-2, 2:] + 2.0 * hp[1:-1, 2:] + hp[2:, 2:])
        - (hp[0:-2, 0:-2] + 2.0 * hp[1:-1, 0:-2] + hp[2:, 0:-2])
    ) * 0.25
    dy = (
        (hp[2:, 0:-2] + 2.0 * hp[2:, 1:-1] + hp[2:, 2:])
        - (hp[0:-2, 0:-2] + 2.0 * hp[0:-2, 1:-1] + hp[0:-2, 2:])
    ) * 0.25

    strength = 3.2
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    n_rgb = np.stack(
        [
            np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)

    # Desert terrain is non-metallic (0.02..0.06) and matte-rough (0.78..0.96); basalt/pebbles slightly less rough
    grad_mag = np.sqrt(dx * dx + dy * dy)
    crevice = np.clip(grad_mag * 2.8 + np.clip(0.28 - lum, 0.0, 0.28) * 1.8, 0.0, 1.0)
    sat = np.where(
        np.maximum(np.maximum(r, g), b) > 1e-4,
        (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) / np.maximum(np.maximum(np.maximum(r, g), b), 1e-4),
        0.0,
    )
    is_rock = np.clip(1.0 - sat * 3.0, 0.0, 1.0)
    roughness = np.clip(0.92 - 0.14 * is_rock + 0.06 * crevice, 0.72, 0.97)
    metallic = np.full_like(lum, 0.02)
    ao = np.clip(1.0 - 0.28 * crevice, 0.62, 1.0)

    mr_rgb = np.stack(
        [(ao * 255.0).astype(np.uint8), (roughness * 255.0).astype(np.uint8), (metallic * 255.0).astype(np.uint8)],
        axis=-1,
    )
    return Image.fromarray(n_rgb), Image.fromarray(mr_rgb)


def build_road_texture_bundle(raw_img: Image.Image, road_idx: int, hd_mode: bool, ai_dir: Path | None = None) -> dict:
    if not hd_mode:
        return {"albedo": raw_img, "pbr": {}}
    ai_file = (ai_dir / f"road_{road_idx:02d}.png") if ai_dir is not None else None
    if ai_file is not None and ai_file.exists():
        hd_img = rv.load_ai_override_texture(ai_file, raw_img, max_dim=1024, max_pixels=1024 * 512)
        is_ai = True
    else:
        hd_img = rv.upscale_texture_hd(raw_img, scale=4, max_dim=512)
        # Inject fine weathered asphalt / gravel micro-grain into opaque road pixels
        arr = np.array(hd_img, dtype=np.float32)
        grain = _multi_octave_grain(arr.shape[0], arr.shape[1], seed=3000 + road_idx)
        arr[:, :, :3] = np.clip(arr[:, :, :3] + grain[:, :, None] * 6.0, 0, 255)
        hd_img = Image.fromarray(arr.astype(np.uint8))
        is_ai = False
    n_img, mr_img = generate_terrain_tile_pbr(hd_img, seed=3100 + road_idx, is_ai=is_ai)
    # Slightly smoother weathered tarmac on road 0 (asphalt) so grazing desert sun gleams subtly
    if road_idx == 0:
        mr_arr = np.array(mr_img, dtype=np.float32)
        mr_arr[:, :, 1] = np.clip(mr_arr[:, :, 1] * 0.78, 128, 225)
        mr_img = Image.fromarray(mr_arr.astype(np.uint8))
    return {"albedo": hd_img, "pbr": {"road": (n_img, mr_img)}}


def export_ps3_detail_maps(ai_dir: Path | None, web_dir: Path) -> None:
    """
    Export seamless world-space PS3 detail albedo + tangent normal maps for the real-time
    Three.js Multi-Layer Terrain & Tri-Planar Cliff Strata & Cracked Asphalt shaders.
    """
    def save_detail_pair(src_path: Path | None, stem: str, seed: int, strength: float, fallback_rgb: tuple[int, int, int]) -> None:
        if src_path is not None and src_path.exists():
            img = Image.open(src_path).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
        else:
            g = _multi_octave_grain(512, 512, seed=seed)
            base = np.array(fallback_rgb, dtype=np.float32)[None, None, :]
            img = Image.fromarray(np.clip(base + g[:, :, None] * 26.0, 0, 255).astype(np.uint8))
        img.save(web_dir / f"{stem}_albedo.jpg", quality=88, optimize=True)

        # High-frequency Sobel tangent normal from detail albedo
        lum = np.array(img.convert("L"), dtype=np.float32) / 255.0
        hp = np.pad(lum, 1, mode="wrap")
        dx = ((hp[0:-2, 2:] + 2.0 * hp[1:-1, 2:] + hp[2:, 2:]) - (hp[0:-2, 0:-2] + 2.0 * hp[1:-1, 0:-2] + hp[2:, 0:-2])) * 0.25
        dy = ((hp[2:, 0:-2] + 2.0 * hp[2:, 1:-1] + hp[2:, 2:]) - (hp[0:-2, 0:-2] + 2.0 * hp[0:-2, 1:-1] + hp[0:-2, 2:])) * 0.25
        nx = -dx * strength
        ny = -dy * strength
        nz = np.ones_like(nx)
        inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
        n_rgb = np.stack([
            np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * inv * 0.5 + 0.5) * 255.0, 0, 255),
        ], axis=-1).astype(np.uint8)
        Image.fromarray(n_rgb).save(web_dir / f"{stem}_normal.png", optimize=True)

    g_src = (ai_dir / "detail_desert_ground.png") if ai_dir is not None else None
    c_src = (ai_dir / "detail_cliff_strata.png") if ai_dir is not None else None
    save_detail_pair(g_src, "detail_ground", seed=7701, strength=3.6, fallback_rgb=(142, 128, 112))
    save_detail_pair(c_src, "detail_cliff", seed=7702, strength=4.6, fallback_rgb=(148, 118, 96))

    # Crisp tileable tarmac aggregate + micro-crack normal map for Route 40 highways
    r0_src = (ai_dir / "road_00.png") if ai_dir is not None else None
    if r0_src is not None and r0_src.exists():
        # Crop clean central asphalt lane (avoiding yellow shoulders & dashed center stripe) -> 256x256 seamless!
        r0_im = Image.open(r0_src).convert("L")
        rw, rh = r0_im.size
        patch = r0_im.crop((int(rw * 0.22), 0, int(rw * 0.44), rh)).resize((256, 256), Image.Resampling.LANCZOS)
        lum = np.array(patch, dtype=np.float32) / 255.0
    else:
        lum = np.clip(0.5 + _multi_octave_grain(256, 256, seed=7703) * 0.18, 0.0, 1.0)
    hp = np.pad(lum, 1, mode="wrap")
    dx = ((hp[0:-2, 2:] + 2.0 * hp[1:-1, 2:] + hp[2:, 2:]) - (hp[0:-2, 0:-2] + 2.0 * hp[1:-1, 0:-2] + hp[2:, 0:-2])) * 0.25
    dy = ((hp[2:, 0:-2] + 2.0 * hp[2:, 1:-1] + hp[2:, 2:]) - (hp[0:-2, 0:-2] + 2.0 * hp[0:-2, 1:-1] + hp[0:-2, 2:])) * 0.25
    nx, ny, nz = -dx * 4.2, -dy * 4.2, np.ones_like(dx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    n_rgb = np.stack([
        np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * inv * 0.5 + 0.5) * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)
    Image.fromarray(n_rgb).save(web_dir / "detail_asphalt_normal.png", optimize=True)


# ---------------------------------------------------------------------------
# 3. Coordinate & Terrain Height Helpers (Right-Handed 180-deg Z Transform)
# ---------------------------------------------------------------------------
class ArenaCoordFrame:
    def __init__(self, lvl: dict) -> None:
        self.gx0, self.gz0 = lvl["zmap_origin_cell"]
        self.nx = lvl["grid_x"]
        self.nz = lvl["grid_z"]
        self.cx = self.gx0 + self.nx * 0.5
        self.cz = self.gz0 + self.nz * 0.5
        self.h_grid = lvl["h_grid"]
        # Put median desert basin floor at Y = 0.0m!
        self.h_ref = float(np.median(self.h_grid))
        self.y_ref_cells = self.h_ref / 32.0

    def ps1_cell_to_world(self, cx: float, cy_cells: float, cz: float) -> tuple[float, float, float]:
        return (
            -(cx - self.cx) * CELL_SIZE,
            -(cy_cells - self.y_ref_cells) * CELL_SIZE,
            (cz - self.cz) * CELL_SIZE,
        )

    def sample_height_world_at_cell(self, cx: float, cz: float) -> float:
        fx = max(0.0, min(cx - self.gx0, self.nx - 1.001))
        fz = max(0.0, min(cz - self.gz0, self.nz - 1.001))
        x0, z0 = int(fx), int(fz)
        x1, z1 = min(x0 + 1, self.nx - 1), min(z0 + 1, self.nz - 1)
        tx, tz = fx - x0, fz - z0
        h00 = float(self.h_grid[z0, x0])
        h10 = float(self.h_grid[z0, x1])
        h01 = float(self.h_grid[z1, x0])
        h11 = float(self.h_grid[z1, x1])
        h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz
        return -(h - self.h_ref) * HEIGHT_SCALE


# ---------------------------------------------------------------------------
# 4. Terrain GLB Builder (192x128 Heightfield + XTIN D4 UVs + Baked AO)
# ---------------------------------------------------------------------------
def _tile_uv_corners(atlas: dict, tile_byte: int, flags_byte: int) -> tuple[tuple[float, float], ...]:
    """
    Compute the 4 UV corners (TL, TR, BR, BL) inside the gutter-padded terrain atlas
    for XTIN tile_byte (hi nibble = row 0..3, lo nibble = col 0..9) and D4 symmetry flags_byte.
    """
    r = (tile_byte >> 4) & 0xF
    c = tile_byte & 0xF
    if r >= atlas["rows"] or c >= atlas["cols"]:
        r, c = 0, 0

    aw = float(atlas["cols"] * atlas["cell"])
    ah = float(atlas["rows"] * atlas["cell"])
    u0 = (c * atlas["cell"] + atlas["gutter"] + 0.5) / aw
    u1 = (c * atlas["cell"] + atlas["gutter"] + atlas["tile_sz"] - 0.5) / aw
    v0 = (r * atlas["cell"] + atlas["gutter"] + 0.5) / ah
    v1 = (r * atlas["cell"] + atlas["gutter"] + atlas["tile_sz"] - 0.5) / ah

    # Local corner coordinates in [0, 1]^2: (0,0)=TL, (1,0)=TR, (1,1)=BR, (0,1)=BL
    pts = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    f = flags_byte & 0x7
    out = []
    for lu, lv in pts:
        if f & 1:
            lu, lv = lv, lu
        if f & 2:
            lu = 1.0 - lu
        if f & 4:
            lv = 1.0 - lv
        out.append((u0 + lu * (u1 - u0), v0 + lv * (v1 - v0)))
    return tuple(out)


def build_terrain_glb(lvl: dict, frame: ArenaCoordFrame, atlas: dict, out_glb: Path, hd_mode: bool) -> dict:
    nx, nz = frame.nx, frame.nz
    h_grid = lvl["h_grid"]
    ao_grid = lvl["ao_grid"]
    tile_grid = lvl["tile_grid"]
    xtin = lvl["xtin"]

    # 1) Precompute 3D vertex positions (nz x nx) & smooth vertex normals
    xs = -(np.arange(nx, dtype=np.float32) + frame.gx0 - frame.cx) * CELL_SIZE
    zs = (np.arange(nz, dtype=np.float32) + frame.gz0 - frame.cz) * CELL_SIZE
    ys = -(h_grid - frame.h_ref) * HEIGHT_SCALE

    # Continuous surface normals via central finite differences
    # Note: X decreases as col index increases (-CELL_SIZE), Z increases as row index increases (+CELL_SIZE)
    dy_dcol = np.gradient(ys, axis=1) / (-CELL_SIZE)
    dy_drow = np.gradient(ys, axis=0) / CELL_SIZE
    vnx = -dy_dcol
    vny = np.ones_like(ys)
    vnz = -dy_drow
    vlen = np.sqrt(vnx * vnx + vny * vny + vnz * vnz + 1e-8)
    vnx /= vlen
    vny /= vlen
    vnz /= vlen

    # Pre-baked PS1 sun/building AO lightmap + PS3 curvature/cavity Ambient Occlusion on canyon crevices & rims!
    ao_norm = np.clip(ao_grid.astype(np.float32) / 145.0, 0.35, 1.05)
    if hd_mode:
        # Concave canyon bases/gullies darken gently; sunlit mesa rims catch slight highlight
        yp = np.pad(ys, 1, mode="edge")
        lap = (yp[:-2, 1:-1] + yp[2:, 1:-1] + yp[1:-1, :-2] + yp[1:-1, 2:]) * 0.25 - ys
        cavity_ao = np.clip(1.0 - lap * 0.085, 0.72, 1.10)
        ao_col = np.clip((0.56 + 0.44 * ao_norm) * cavity_ao, 0.46, 1.04)
    else:
        ao_col = np.clip(0.25 + 0.78 * ao_norm, 0.25, 1.0)

    # Precompute UV lookup for all 256 XTIN entries
    uv_lut = [_tile_uv_corners(atlas, xtin[i * 36 + 2], xtin[i * 36 + 3]) for i in range(256)]

    # 2) Emit (nz-1) x (nx-1) quads = 2 triangles each (vectorized numpy assembly!)
    q_z = nz - 1
    q_x = nx - 1
    n_quads = q_z * q_x
    n_verts = n_quads * 6

    # Grid indices for corners:
    # c00 = (z, x), c10 = (z, x+1), c11 = (z+1, x+1), c01 = (z+1, x)
    # Notice X goes right-to-left (x+1 has smaller world X than x), Z increases with z+1.
    # Vector (c01 - c00) = (0, dy, +4), Vector (c10 - c00) = (-4, dy, 0)
    # Cross((0,0,+4), (-4,0,0)) = (0, -16, 0) -> DOWN!
    # Cross((-4,0,0), (0,0,+4)) = (0, +16, 0) -> UP (CCW outward normal!)
    # So CCW outward triangles are: (c00, c10, c11) and (c00, c11, c01)!
    gx_i, gz_i = np.meshgrid(np.arange(q_x), np.arange(q_z))
    gx_f = gx_i.ravel()
    gz_f = gz_i.ravel()

    # 6 corner indices per quad: [00, 10, 11, 00, 11, 01]
    vx_idx = np.stack([gx_f, gx_f + 1, gx_f + 1, gx_f, gx_f + 1, gx_f], axis=1).ravel()
    vz_idx = np.stack([gz_f, gz_f, gz_f + 1, gz_f, gz_f + 1, gz_f + 1], axis=1).ravel()

    pos_arr = np.stack([xs[vx_idx], ys[vz_idx, vx_idx], zs[vz_idx]], axis=1).astype("<f4")
    nrm_arr = np.stack([vnx[vz_idx, vx_idx], vny[vz_idx, vx_idx], vnz[vz_idx, vx_idx]], axis=1).astype("<f4")
    c_val = ao_col[vz_idx, vx_idx]
    col_arr = np.stack([c_val, c_val, c_val], axis=1).astype("<f4")

    # UVs from tile_grid[gz, gx]
    tids = tile_grid[:q_z, :q_x].ravel()
    uv_lut_arr = np.array(uv_lut, dtype=np.float32)  # (256, 4, 2) -> corners [0,1,2,3]
    q_uvs = uv_lut_arr[tids]  # (n_quads, 4, 2)
    # Match corner order [00=0, 10=1, 11=2, 00=0, 11=2, 01=3]
    uv_arr = q_uvs[:, [0, 1, 2, 0, 2, 3], :].reshape(n_verts, 2).astype("<f4")

    # 3) Pack directly into GlbBuilder (fast numpy binary write!)
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    albedo_idx = builder.add_png_texture(("terrain_albedo",), atlas["albedo"])
    pbr: dict = {
        "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
        "baseColorTexture": {"index": albedo_idx},
        "metallicFactor": 1.0 if hd_mode else 0.0,
        "roughnessFactor": 1.0 if hd_mode else 0.96,
    }
    mat: dict = {"name": "terrain_mat", "pbrMetallicRoughness": pbr, "doubleSided": False}
    if hd_mode and atlas["normal"] is not None and atlas["mr"] is not None:
        n_idx = builder.add_png_texture(("terrain_normal",), atlas["normal"])
        mr_idx = builder.add_png_texture(("terrain_mr",), atlas["mr"])
        mat["normalTexture"] = {"index": n_idx, "scale": 0.95}
        pbr["metallicRoughnessTexture"] = {"index": mr_idx}
        mat["extras"] = {"isTerrain": True}

    mat_idx = len(builder.materials)
    builder.materials.append(mat)

    bv_pos = builder._append_bytes(pos_arr.tobytes(), target=34962)
    acc_pos = len(builder.accessors)
    builder.accessors.append({
        "bufferView": bv_pos,
        "componentType": 5126,
        "count": n_verts,
        "type": "VEC3",
        "min": pos_arr.min(axis=0).tolist(),
        "max": pos_arr.max(axis=0).tolist(),
    })

    bv_nrm = builder._append_bytes(nrm_arr.tobytes(), target=34962)
    acc_nrm = len(builder.accessors)
    builder.accessors.append({"bufferView": bv_nrm, "componentType": 5126, "count": n_verts, "type": "VEC3"})

    bv_col = builder._append_bytes(col_arr.tobytes(), target=34962)
    acc_col = len(builder.accessors)
    builder.accessors.append({"bufferView": bv_col, "componentType": 5126, "count": n_verts, "type": "VEC3"})

    bv_uv = builder._append_bytes(uv_arr.tobytes(), target=34962)
    acc_uv = len(builder.accessors)
    builder.accessors.append({"bufferView": bv_uv, "componentType": 5126, "count": n_verts, "type": "VEC2"})

    builder.meshes.append({
        "name": "terrain",
        "primitives": [{
            "attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm, "COLOR_0": acc_col, "TEXCOORD_0": acc_uv},
            "material": mat_idx,
            "mode": 4,
        }],
    })
    builder.nodes.append({"name": "terrain", "mesh": 0})
    builder.save_glb(out_glb)
    return {"tris": n_verts // 3, "file_size": out_glb.stat().st_size}


# ---------------------------------------------------------------------------
# 5. Cubic Bezier Road Ribbon GLB Builder (JUNC + RSEG + XRTP)
# ---------------------------------------------------------------------------
def build_roads_glb(
    lvl: dict,
    frame: ArenaCoordFrame,
    road_bundles: list[dict],
    out_glb: Path,
    hd_mode: bool,
) -> dict:
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    juncs = lvl["juncs"]
    rsegs = lvl["rsegs"]
    xrtps = lvl["xrtps"]

    # Create material for each XRTP road type (with wrapS=CLAMP, wrapT=REPEAT!)
    mat_ids = []
    for ri, bnd in enumerate(road_bundles):
        albedo_idx = builder.add_png_texture(("road_albedo", ri), bnd["albedo"])
        # Use sampler 1 (REPEAT on V so road stripes tile cleanly along the spline!)
        builder.textures[albedo_idx]["sampler"] = 1
        pbr: dict = {
            "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
            "baseColorTexture": {"index": albedo_idx},
            "metallicFactor": 1.0 if hd_mode else 0.0,
            "roughnessFactor": 1.0 if hd_mode else 0.94,
        }
        mat: dict = {
            "name": f"road_{ri}",
            "pbrMetallicRoughness": pbr,
            "alphaMode": "MASK",
            "alphaCutoff": 0.35,
            "doubleSided": True,
            "extras": {"isRoad": True},
        }
        if hd_mode and "road" in bnd["pbr"]:
            n_img, mr_img = bnd["pbr"]["road"]
            n_idx = builder.add_png_texture(("road_nrm", ri), n_img)
            mr_idx = builder.add_png_texture(("road_mr", ri), mr_img)
            builder.textures[n_idx]["sampler"] = 1
            builder.textures[mr_idx]["sampler"] = 1
            mat["normalTexture"] = {"index": n_idx, "scale": 0.85}
            pbr["metallicRoughnessTexture"] = {"index": mr_idx}
        mat_ids.append(len(builder.materials))
        builder.materials.append(mat)

    buckets: dict[int, dict] = {}
    road_tris = 0

    # Count junction valence so open-ended dirt road tips taper cleanly into the desert sand
    junc_deg: dict[int, int] = {}
    for seg in rsegs:
        junc_deg[seg["j0"]] = junc_deg.get(seg["j0"], 0) + 1
        junc_deg[seg["j1"]] = junc_deg.get(seg["j1"], 0) + 1

    for seg in rsegs:
        rt = min(seg["road_type"], len(xrtps) - 1)
        mat_idx = mat_ids[rt]
        bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True})

        p0 = (juncs[seg["j0"]]["x"], juncs[seg["j0"]]["z"])
        p3 = (juncs[seg["j1"]]["x"], juncs[seg["j1"]]["z"])
        p1 = (p0[0] + seg["t0"][0], p0[1] + seg["t0"][1])
        p2 = (p3[0] + seg["t1"][0], p3[1] + seg["t1"][1])
        taper_start = junc_deg.get(seg["j0"], 2) == 1
        taper_end = junc_deg.get(seg["j1"], 2) == 1

        # Estimate curve length in cells to pick smooth subdivision count
        approx_len = (
            math.hypot(p1[0] - p0[0], p1[1] - p0[1])
            + math.hypot(p2[0] - p1[0], p2[1] - p1[1])
            + math.hypot(p3[0] - p2[0], p3[1] - p2[1])
        )
        steps = max(10, min(64, int(round(approx_len * (1.8 if hd_mode else 1.0)))))
        half_w_cells = max(xrtps[rt]["width_cells"] * 0.5, 0.85)
        tile_len = max(xrtps[rt]["tile_len_cells"], 1.0)

        # Evaluate centerline points + tangents
        pts = []
        tans = []
        for s in range(steps + 1):
            t = s / float(steps)
            mt = 1.0 - t
            cx = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
            cz = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
            dx = 3 * mt**2 * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t**2 * (p3[0] - p2[0])
            dz = 3 * mt**2 * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t**2 * (p3[1] - p2[1])
            ln = math.hypot(dx, dz)
            if ln < 1e-5:
                dx, dz = p3[0] - p0[0], p3[1] - p0[1]
                ln = max(math.hypot(dx, dz), 1e-5)
            pts.append((cx, cz))
            tans.append((dx / ln, dz / ln))

        # Build terrain-conformed 3-strip cross-section (Left, Center, Right) so roads hug slopes cleanly!
        dist_v = 0.0
        prev_ring = None
        prev_v = 0.0
        road_tint = (0.94, 0.92, 0.90) if rt == 0 else (0.84, 0.80, 0.75)
        for s in range(steps + 1):
            cx, cz = pts[s]
            tx, tz = tans[s]
            if s > 0:
                dist_v += math.hypot(cx - pts[s - 1][0], cz - pts[s - 1][1]) / tile_len
            # Taper width & sink tip gently at dead-end dirt track endpoints so no blunt square edge shows
            w_mult = 1.0
            y_sink = 0.0
            if taper_start and s < 3:
                f = s / 3.0
                w_mult = 0.35 + 0.65 * f
                y_sink = (1.0 - f) * 0.10
            elif taper_end and s > steps - 3:
                f = (steps - s) / 3.0
                w_mult = 0.35 + 0.65 * f
                y_sink = (1.0 - f) * 0.10

            rx, rz = -tz, tx
            ring = []
            for frac, u_val in ((-1.0, 0.02), (0.0, 0.50), (1.0, 0.98)):
                sx = cx + rx * half_w_cells * w_mult * frac
                sz = cz + rz * half_w_cells * w_mult * frac
                wy = frame.sample_height_world_at_cell(sx, sz) + (0.14 if frac == 0.0 else 0.11) - y_sink
                wx = -(sx - frame.cx) * CELL_SIZE
                wz = (sz - frame.cz) * CELL_SIZE
                ring.append(((wx, wy, wz), u_val))

            if prev_ring is not None:
                for k in range(2):
                    (a0, ua0), (a1, ua1) = prev_ring[k], prev_ring[k + 1]
                    (b0, ub0), (b1, ub1) = ring[k], ring[k + 1]
                    n = (0.0, 1.0, 0.0)
                    bkt["pos"].extend((a0, b0, b1, a0, b1, a1))
                    bkt["nrm"].extend((n, n, n, n, n, n))
                    bkt["col"].extend((road_tint, road_tint, road_tint, road_tint, road_tint, road_tint))
                    bkt["uv"].extend(((ua0, prev_v), (ub0, dist_v), (ub1, dist_v), (ua0, prev_v), (ub1, dist_v), (ua1, prev_v)))
                    road_tris += 2

            prev_ring = ring
            prev_v = dist_v

    builder.add_mesh_node("roads", buckets)

    # Save with custom sampler[1] having wrapT = REPEAT (10497)
    bin_pad = (-len(builder.bin_chunks)) & 3
    if bin_pad:
        builder.bin_chunks.extend(b"\x00" * bin_pad)
    gltf = {
        "asset": {"version": "2.0", "generator": "V8-2ndOffense-ArenaPipeline"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(builder.nodes)))}],
        "nodes": builder.nodes,
        "meshes": builder.meshes,
        "materials": builder.materials,
        "samplers": [
            {
                "magFilter": 9729 if hd_mode else 9728,
                "minFilter": 9987 if hd_mode else 9728,
                "wrapS": 33071,
                "wrapT": 33071,
            },
            {
                "magFilter": 9729 if hd_mode else 9728,
                "minFilter": 9987 if hd_mode else 9728,
                "wrapS": 33071,
                "wrapT": 10497,
            },
        ],
        "textures": builder.textures,
        "images": builder.images,
        "accessors": builder.accessors,
        "bufferViews": builder.buffer_views,
        "buffers": [{"byteLength": len(builder.bin_chunks)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = (-len(json_bytes)) & 3
    if json_pad:
        json_bytes += b" " * json_pad
    total_len = 12 + 8 + len(json_bytes) + 8 + len(builder.bin_chunks)
    out = bytearray()
    out.extend(struct.pack("<III", 0x46546C67, 2, total_len))
    out.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    out.extend(json_bytes)
    out.extend(struct.pack("<II", len(builder.bin_chunks), 0x004E4942))
    out.extend(builder.bin_chunks)
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    out_glb.write_bytes(bytes(out))
    return {"tris": road_tris, "file_size": out_glb.stat().st_size}


# ---------------------------------------------------------------------------
# 6. Native PS1 off_cols Decoder & Placed 3D Landmarks GLB Builder
# ---------------------------------------------------------------------------
# Subdivide smooth curved landmarks (Observatory dome, Rocket, Burger, Police, Cacti) cleanly in HD;
# keep jagged rocky meteorites (11, 12) un-subdivided so open rock facets stay 100% watertight!
CURVED_LANDMARK_ROOTS = {0, 15, 20, 31, 32, 33}

# Breakable garage bay doors & detachable rooftop landmarks extracted as independent named glTF nodes!
# Maps (root_part_idx, child_part_idx) -> suffix
BREAKABLE_CHILD_PARTS = {
    (0, 38): "Observatory_FrontDoor",
    (0, 166): "Observatory_SideDoor",
    (14, 535): "ServiceStation_Door",
    (3, 195): "DonutShop_Donut",
}

# Authentic PS1 0xFxxx native collapsed rubble child part per destructible building root!
RUBBLE_CHILD_PARTS = {
    0: 45,    # Observatory -> p[45] (0xF004)
    3: 173,   # DonutShop -> p[173] (0xF012)
    4: 219,   # FruitStand-2 -> p[219] (0xF019)
    6: 295,   # Theatre -> p[295] (0xF021) blasted Drive-In screen!
    7: 315,   # Projectionbooth -> p[315] (0xF027)
    8: 332,   # Wall -> p[332] (0xF02B)
    9: 354,   # BoxOffice -> p[354] (0xF032)
    13: 468,  # CraterPlatform -> p[468] (0xF043)
    14: 554,  # ServiceStation -> p[554] (0xF04D)
    22: 752,  # Railing -> p[752] (0xF072)
    23: 763,  # Billboard -> p[763] (0xF078)
    29: 829,  # Pole -> p[829] (0xF08F)
    30: 848,  # vendingMachine_1 -> p[848] (0xF096)
    31: 872,  # Burger -> p[872] (0xF09E)
    34: 960,  # Dumpster -> p[960] (0xF0AA)
}

# Destructible buildings whose collapse clears their solid collision so cars can drive through the breach!
CLEAR_COL_ON_DESTROY_NAMES = {
    "Rocket",
    "Meteor_Ant",
    "Wall",
    "Billboard",
    "FruitStand-1",
    "FruitStand-2",
    "vendingMachine_1",
    "Dumpster",
    "DonutShop",
    "Burger",
    "BoxOffice",
    "Projectionbooth",
    "Theatre",
    "CraterPlatform",
}

# Smashable small props (shatter into splinters when rammed or shot!)
SMASHABLE_SMALL_NAMES = {
    "FruitStand-1",
    "Cactus1",
    "Cactus2",
    "Speaker",
    "Sign_Stop",
    "Sign_Arrow",
    "Sign_SpeedLimit",
    "Sign_MeteorCrater",
    "Pole",
    "Railing",
}

# Small smash-through / decorative props skipped from hard wall collision (authentic fluid PS1 feel)
SKIP_SOLID_COL_NAMES = {
    "MineEntry",
    "Railing",
    "Speaker",
    "Sign_Stop",
    "Sign_Arrow",
    "Sign_SpeedLimit",
    "Sign_MeteorCrater",
    "Pole",
    "Cactus1",
    "Cactus2",
    "SunLensFlare",
}


def parse_xobf_col_record(xobf_bin: bytes, off_cols: int, col_offs: tuple[int, ...], ci: int) -> list[dict]:
    """
    Decode a native Luxoflux PS1 XOBF off_cols entry into exact world-scale shapes:
      - type 1: axis-aligned box in part-local space (flags == 0 solid wall, flags > 0 trigger box)
      - type 2: convex half-space polyhedron of N planes (n . p <= d in part-local space)
    """
    if ci < 0 or ci + 1 >= len(col_offs):
        return []
    rec = xobf_bin[off_cols + col_offs[ci] : off_cols + col_offs[ci + 1]]
    ws = rv.WORLD_SCALE
    shapes: list[dict] = []
    pos = 0
    while pos + 4 <= len(rec):
        t, fl = struct.unpack_from("<HH", rec, pos)
        if t == 0:
            break
        if t == 1 and pos + 28 <= len(rec):
            x0c, y0c, z0c, x1c, y1c, z1c = struct.unpack_from("<6i", rec, pos + 4)
            wx0, wx1 = sorted((-x0c * ws, -x1c * ws))
            wy0, wy1 = sorted((-y0c * ws, -y1c * ws))
            wz0, wz1 = sorted((z0c * ws, z1c * ws))
            shapes.append({"type": 1, "flags": fl, "box": (wx0, wx1, wy0, wy1, wz0, wz1)})
            pos += 28
        elif t == 2 and pos + 4 + fl * 12 <= len(rec):
            planes = []
            for k in range(fl):
                nx, ny, nz, _pf, dist = struct.unpack_from("<hhhHi", rec, pos + 4 + k * 12)
                planes.append((-nx / 4096.0, -ny / 4096.0, nz / 4096.0, dist * ws))
            shapes.append({"type": 2, "planes": planes})
            pos += 4 + fl * 12
        else:
            break
    return shapes


def make_world_obb(
    name: str,
    lx0: float,
    lx1: float,
    ly0: float,
    ly1: float,
    lz0: float,
    lz1: float,
    wx: float,
    wy: float,
    wz: float,
    rot_m: list[float],
    prop_node: str | None = None,
    breakable: bool = False,
) -> dict:
    """Convert a template-local 3D box + instance world transform into a Y-rotated world OBB."""
    lcx = 0.5 * (lx0 + lx1)
    lcy = 0.5 * (ly0 + ly1)
    lcz = 0.5 * (lz0 + lz1)
    hx = max(0.08, 0.5 * (lx1 - lx0))
    hy = max(0.08, 0.5 * (ly1 - ly0))
    hz = max(0.08, 0.5 * (lz1 - lz0))
    rcx, rcy, rcz = rv.transform_point(rot_m, (lcx, lcy, lcz))
    cx = wx + rcx
    cy = wy + rcy
    cz = wz + rcz
    obb: dict = {
        "name": name,
        "cx": round(cx, 3),
        "cz": round(cz, 3),
        "hx": round(hx, 3),
        "hz": round(hz, 3),
        "minY": round(cy - hy, 3),
        "maxY": round(cy + hy, 3),
        "br": round(math.hypot(hx, hz), 3),
        "m00": round(rot_m[0], 5),
        "m02": round(rot_m[2], 5),
        "m20": round(rot_m[8], 5),
        "m22": round(rot_m[10], 5),
    }
    if prop_node:
        obb["propNode"] = prop_node
    if breakable:
        obb["breakable"] = True
    return obb


def make_radial_glow_sprite(size: int = 64) -> Image.Image:
    """Soft circular Gaussian light-glow sprite for PS1 additive lamp/siren quads (replaces flat squares)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    c = (size - 1) * 0.5
    r = np.sqrt((x - c) ** 2 + (y - c) ** 2) / c
    glow = np.clip(np.exp(-r * r * 4.2) * np.clip(1.0 - r, 0.0, 1.0), 0.0, 1.0)
    rgb = np.full((size, size, 3), 255, dtype=np.uint8)
    a = (glow * 255.0).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, a]))


def build_props_glb(
    lvl: dict,
    frame: ArenaCoordFrame,
    lvl_xobf: dict,
    lvl_xobf_bin: bytes,
    lvl_tex_bundles: list[dict],
    com_xobf: dict,
    com_tex_bundles: list[dict],
    wheels_xobf: dict,
    wheel_tex_bundles: list[dict],
    out_glb: Path,
    hd_mode: bool,
) -> tuple[dict, list[dict], list[dict], list[dict]]:
    """
    Build every unique landmark/pickup template once as a glTF mesh, then instance it via glTF nodes
    for all placed FORM:OBJ objects! Instancing keeps GLB compact & 60fps fast!
    Also extracts:
      - Exact native PS1 off_cols 3D OBB boxes (col_boxes) and 3D convex polyhedra (col_convex)
      - Independent breakable garage door nodes for Observatory & ServiceStation (breakable_doors)
      - Pure pitch-black portal doorway backwalls for MineEntry & Observatory garage bays
    """
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    glow_bundle = {"albedo": make_radial_glow_sprite(64), "pbr": {}}

    # Decode off_cols table header from XOBF[0]
    _nm, _om, num_cols, off_cols, _nt, _ot, _np, _fl = struct.unpack_from("<8I", lvl_xobf_bin, 0)
    col_offs = struct.unpack_from(f"<{num_cols + 1}I", lvl_xobf_bin, off_cols)

    pitch_black_mat_idx: int | None = None
    dynamic_slot_mats: dict[str, int] = {}

    def get_pitch_black_mat() -> int:
        nonlocal pitch_black_mat_idx
        if pitch_black_mat_idx is None:
            pitch_black_mat_idx = len(builder.materials)
            builder.materials.append({
                "name": "pitch_black_portal",
                "pbrMetallicRoughness": {
                    "baseColorFactor": [0.0, 0.0, 0.0, 1.0],
                    "metallicFactor": 0.0,
                    "roughnessFactor": 1.0,
                },
                "doubleSided": True,
                "extras": {"pitchBlackPortal": True},
            })
        return pitch_black_mat_idx

    def get_dynamic_slot_mat(slot_name: str, default_tid: int, tex_bundles: list[dict], emissive_strength: float = 0.0) -> int:
        if slot_name in dynamic_slot_mats:
            return dynamic_slot_mats[slot_name]
        bnd = tex_bundles[default_tid]
        alb_idx = builder.add_png_texture(("dyn", slot_name), bnd["albedo"])
        pbr: dict = {
            "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
            "baseColorTexture": {"index": alb_idx},
            "metallicFactor": 0.05,
            "roughnessFactor": 0.72 if hd_mode else 0.94,
        }
        mat: dict = {
            "name": slot_name,
            "pbrMetallicRoughness": pbr,
            "doubleSided": True,
            "extras": {"dynamicSlot": slot_name},
        }
        if hd_mode and "base" in bnd.get("pbr", {}):
            n_img, _mr_img = bnd["pbr"]["base"]
            n_idx = builder.add_png_texture(("dyn_nrm", slot_name), n_img)
            mat["normalTexture"] = {"index": n_idx, "scale": 0.65}
        if emissive_strength > 0.0 and hd_mode:
            mat["emissiveTexture"] = {"index": alb_idx}
            mat["emissiveFactor"] = [emissive_strength, emissive_strength, emissive_strength]
        idx = len(builder.materials)
        builder.materials.append(mat)
        dynamic_slot_mats[slot_name] = idx
        return idx

    def emit_prop_mesh(buckets: dict, xobf: dict, tex_bundles: list[dict], bank_name: str, midx: int, wm: list[float]) -> None:
        if midx < 0 or midx >= len(xobf["meshes"]):
            return
        mesh = xobf["meshes"][midx]
        # Replace broken PS1 additive slot-0 (tid=0, type 0x0F or 0x03) sprite squares with clean circular glow,
        # map Billboard dynamic ad slot (mesh 119, tid=0, type=0x07) -> tex[101] & Theatre Movie Screen (mesh 32, tid=0, type=0x0F) -> tex[34],
        # and force untextured pure-black portal doorway walls (MineEntry & Observatory bays) to pitch_black_portal!
        has_special_face = (midx in (32, 119)) or any(
            ((f["type"] in (0x03, 0x0F)) and f["semi"] and f["abr"] == 1 and f["tex_id"] == 0)
            or (f["tex_id"] is None and max(f["colors"][0] + f["colors"][1] + f["colors"][2]) <= 0.02)
            for f in mesh["faces"]
        )
        if not has_special_face:
            rv.emit_mesh_into_buckets(builder, buckets, xobf, tex_bundles, bank_name, midx, wm, is_wheel=False)
            return

        verts = mesh["verts"]
        raw_textures = xobf["textures"]
        for face in mesh["faces"]:
            is_billboard_ad = (midx == 119 and face["tex_id"] == 0 and face["type"] == 0x07)
            is_theatre_screen = (midx == 32 and face["tex_id"] == 0 and face["type"] == 0x0F)
            is_slot0 = (not is_theatre_screen) and (face["type"] in (0x03, 0x0F)) and face["semi"] and face["abr"] == 1 and face["tex_id"] == 0
            if is_slot0 and face["type"] == 0x03:
                # Skip midday opaque white Drive-In projector cone veil so the giant movie screen stays crystal clear!
                continue
            v0, v1, v2 = face["verts"]
            if v0 >= len(verts) or v1 >= len(verts) or v2 >= len(verts):
                continue
            p0 = rv.transform_point(wm, verts[v0])
            p1 = rv.transform_point(wm, verts[v2])
            p2 = rv.transform_point(wm, verts[v1])
            if face["norms"] is not None:
                n0 = rv.transform_dir(wm, face["norms"][0])
                n1 = rv.transform_dir(wm, face["norms"][2])
                n2 = rv.transform_dir(wm, face["norms"][1])
            else:
                fn = rv.compute_face_normal(p0, p1, p2)
                n0 = n1 = n2 = fn

            is_pitch_black = (
                face["tex_id"] is None
                and max(face["colors"][0] + face["colors"][1] + face["colors"][2]) <= 0.02
            )

            if is_billboard_ad:
                # Authentic PS1 ROUTE66.DLL @ 0x4500 Billboard Ad face (exact 192x128 UVs!)
                mat_idx = get_dynamic_slot_mat("billboard_ad_slot", 101, tex_bundles, emissive_strength=0.0)
                tw, th = raw_textures[101].size
                (u0, v0t), (u1, v1t), (u2, v2t) = face["raw_uvs"]
                uvs = (
                    (min((u0 + 0.5) / tw, 1.0), min((v0t + 0.5) / th, 1.0)),
                    (min((u1 + 0.5) / tw, 1.0), min((v1t + 0.5) / th, 1.0)),
                    (min((u2 + 0.5) / tw, 1.0), min((v2t + 0.5) / th, 1.0)),
                )
                bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True})
                c0, c1, c2 = face["colors"]
                bkt["pos"].extend((p0, p1, p2))
                bkt["nrm"].extend((n0, n1, n2))
                bkt["col"].extend((c0, c2, c1))
                bkt["uv"].extend((uvs[0], uvs[2], uvs[1]))
            elif is_theatre_screen:
                # Authentic PS1 ROUTE66.DLL @ 0x4F54 66 Drive-In Film Countdown Movie Screen (exact 52x50 UVs!)
                mat_idx = get_dynamic_slot_mat("theatre_screen_slot", 34, tex_bundles, emissive_strength=0.42)
                tw, th = raw_textures[34].size
                (u0, v0t), (u1, v1t), (u2, v2t) = face["raw_uvs"]
                uvs = (
                    (min((u0 + 0.5) / tw, 1.0), min((v0t + 0.5) / th, 1.0)),
                    (min((u1 + 0.5) / tw, 1.0), min((v1t + 0.5) / th, 1.0)),
                    (min((u2 + 0.5) / tw, 1.0), min((v2t + 0.5) / th, 1.0)),
                )
                bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True})
                bkt["pos"].extend((p0, p1, p2))
                bkt["nrm"].extend((n0, n1, n2))
                bkt["col"].extend(((1.0, 1.0, 1.0), (1.0, 1.0, 1.0), (1.0, 1.0, 1.0)))
                bkt["uv"].extend((uvs[0], uvs[2], uvs[1]))
            elif is_pitch_black:
                mat_idx = get_pitch_black_mat()
                bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": False})
                bkt["pos"].extend((p0, p1, p2))
                bkt["nrm"].extend((n0, n1, n2))
                bkt["col"].extend(((0.0, 0.0, 0.0), (0.0, 0.0, 0.0), (0.0, 0.0, 0.0)))
            elif is_slot0:
                if face["type"] == 0x0F:
                    mat_idx = builder.get_material(
                        tex_key=("fx", 999),
                        tex_bundle=glow_bundle,
                        chrome=False,
                        clearcoat=False,
                        semi=True,
                        abr=1,
                        is_wheel=False,
                    )
                    uvs = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0))
                else:
                    mat_idx = builder.get_material(
                        tex_key=None,
                        tex_bundle=None,
                        chrome=False,
                        clearcoat=False,
                        semi=True,
                        abr=1,
                        is_wheel=False,
                    )
                    uvs = None
                c0, c1, c2 = face["colors"]
                if face["type"] == 0x03:
                    c0 = (c0[0] * 0.22, c0[1] * 0.22, c0[2] * 0.25)
                    c1 = (c1[0] * 0.22, c1[1] * 0.22, c1[2] * 0.25)
                    c2 = (c2[0] * 0.22, c2[1] * 0.22, c2[2] * 0.25)
                bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": uvs is not None})
                bkt["pos"].extend((p0, p1, p2))
                bkt["nrm"].extend((n0, n1, n2))
                bkt["col"].extend((c0, c2, c1))
                if bkt["has_uv"]:
                    bkt["uv"].extend((uvs[0], uvs[2], uvs[1]))
            else:
                tid = face["tex_id"]
                uvs = None
                if tid is not None and 0 <= tid < len(raw_textures):
                    tw, th = raw_textures[tid].size
                    if face["raw_uvs"] is not None:
                        (u0, v0t), (u1, v1t), (u2, v2t) = face["raw_uvs"]
                        uvs = (
                            (min((u0 + 0.5) / tw, 1.0), min((v0t + 0.5) / th, 1.0)),
                            (min((u1 + 0.5) / tw, 1.0), min((v1t + 0.5) / th, 1.0)),
                            (min((u2 + 0.5) / tw, 1.0), min((v2t + 0.5) / th, 1.0)),
                        )
                else:
                    tid = None
                is_glass = bool(face.get("glass_recess")) or (face["chrome"] and face.get("env_tid") == 0x3FFF)
                mat_idx = builder.get_material(
                    tex_key=(bank_name, tid) if tid is not None else None,
                    tex_bundle=tex_bundles[tid] if tid is not None else None,
                    chrome=face["chrome"],
                    clearcoat=face["clearcoat"],
                    semi=face["semi"],
                    abr=face["abr"],
                    is_wheel=False,
                    is_glass=is_glass,
                )
                bkt = buckets.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": tid is not None})
                c0, c1, c2 = face["colors"]
                bkt["pos"].extend((p0, p1, p2))
                bkt["nrm"].extend((n0, n1, n2))
                bkt["col"].extend((c0, c2, c1))
                if bkt["has_uv"]:
                    bkt["uv"].extend((uvs[0], uvs[2], uvs[1]) if uvs else ((0.0, 0.0), (0.0, 0.0), (0.0, 0.0)))

    def build_template_mesh(
        bank_name: str,
        xobf: dict,
        tex_bundles: list[dict],
        root_idx: int,
        subdivide: bool,
        skip_parts: set[int] | None = None,
        single_part_only: bool = False,
        allow_rubble_root: bool = False,
    ) -> tuple[int | None, tuple | None]:
        parts = xobf["parts"]
        if root_idx < 0 or root_idx >= len(parts):
            return None, None
        buckets: dict[int, dict] = {}
        visited: set[int] = set()
        skip_set = skip_parts or set()

        def is_mesh_part(pid: int) -> bool:
            return (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF

        def walk(idx: int, parent_m: list[float], follow_sib: bool) -> None:
            cur = idx
            while 0 <= cur < len(parts) and cur not in visited:
                visited.add(cur)
                p = parts[cur]
                if cur in skip_set:
                    if not follow_sib:
                        break
                    cur = p["next"]
                    continue
                lm = rv.mat4_from_ps1_trs(p["pos"], p["rot"])
                wm = rv.mat4_mul(parent_m, lm)
                pid = p["id"]
                if is_mesh_part(pid):
                    midx = pid & 0x07FF
                    if midx < len(xobf["meshes"]):
                        emit_prop_mesh(buckets, xobf, tex_bundles, bank_name, midx, wm)
                elif pid in rv.WHEEL_SOCKETS and wheels_xobf is not None:
                    is_left = pid in (0x8000, 0x8002, 0x8004)
                    w_local = rv.mat4_from_ps1_trs((0, 0, 0), (0, 2048 if is_left else 0, 0))
                    w_world = rv.mat4_identity()
                    w_world[3], w_world[7], w_world[11] = wm[3], wm[7], wm[11]
                    w_world = rv.mat4_mul(w_world, w_local)
                    rv.emit_mesh_into_buckets(
                        builder, buckets, wheels_xobf, wheel_tex_bundles, "wheel", 0, w_world, is_wheel=True
                    )
                if p["child"] >= 0:
                    walk(p["child"], wm, follow_sib=True)
                if not follow_sib:
                    break
                cur = p["next"]

        rp = parts[root_idx]
        visited.add(root_idx)
        ident = rv.mat4_identity()
        rpid = rp["id"]
        if is_mesh_part(rpid) or (allow_rubble_root and (rpid & 0xF000) == 0xF000 and (rpid & 0x07FF) != 0x07FF):
            rmidx = rpid & 0x07FF
            if rmidx < len(xobf["meshes"]):
                emit_prop_mesh(buckets, xobf, tex_bundles, bank_name, rmidx, ident)
        if not single_part_only and rp["child"] >= 0:
            walk(rp["child"], ident, follow_sib=True)

        if not buckets:
            return None, None

        if hd_mode and subdivide:
            buckets = rv.subdivide_buckets_pn(buckets, levels=1, crease_deg=54.0, curvature_weight=0.13)

        xs, ys, zs = [], [], []
        for bkt in buckets.values():
            for px, py, pz in bkt["pos"]:
                xs.append(px); ys.append(py); zs.append(pz)
        bbox = (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)) if xs else None

        primitives = []
        for mat_idx, bkt in buckets.items():
            pos_list = bkt["pos"]
            if not pos_list:
                continue
            count = len(pos_list)
            pos_arr = np.asarray(pos_list, dtype="<f4")
            bv_pos = builder._append_bytes(pos_arr.tobytes(), target=34962)
            acc_pos = len(builder.accessors)
            builder.accessors.append({
                "bufferView": bv_pos,
                "componentType": 5126,
                "count": count,
                "type": "VEC3",
                "min": pos_arr.min(axis=0).tolist(),
                "max": pos_arr.max(axis=0).tolist(),
            })
            nrm_arr = np.asarray(bkt["nrm"], dtype="<f4")
            bv_nrm = builder._append_bytes(nrm_arr.tobytes(), target=34962)
            acc_nrm = len(builder.accessors)
            builder.accessors.append({"bufferView": bv_nrm, "componentType": 5126, "count": count, "type": "VEC3"})
            col_arr = np.asarray(bkt["col"], dtype="<f4")
            bv_col = builder._append_bytes(col_arr.tobytes(), target=34962)
            acc_col = len(builder.accessors)
            builder.accessors.append({"bufferView": bv_col, "componentType": 5126, "count": count, "type": "VEC3"})
            attrs = {"POSITION": acc_pos, "NORMAL": acc_nrm, "COLOR_0": acc_col}
            if bkt["has_uv"]:
                uv_arr = np.asarray(bkt["uv"], dtype="<f4")
                bv_uv = builder._append_bytes(uv_arr.tobytes(), target=34962)
                acc_uv = len(builder.accessors)
                builder.accessors.append({"bufferView": bv_uv, "componentType": 5126, "count": count, "type": "VEC2"})
                attrs["TEXCOORD_0"] = acc_uv
            primitives.append({"attributes": attrs, "material": mat_idx, "mode": 4})

        if not primitives:
            return None, None
        mesh_idx = len(builder.meshes)
        builder.meshes.append({"name": f"{bank_name}_p{root_idx}", "primitives": primitives})
        return mesh_idx, bbox

    def collect_template_col_shapes(root_idx: int) -> tuple[list[dict], list[dict]]:
        """Walk intact (pid < 0x8000) parts of root_idx and collect template-local boxes & convex hulls from off_cols."""
        parts = lvl_xobf["parts"]
        local_boxes: list[dict] = []
        local_convex: list[dict] = []
        visited: set[int] = set()

        def walk_c(idx: int, parent_m: list[float], follow_sib: bool) -> None:
            cur = idx
            while 0 <= cur < len(parts) and cur not in visited:
                visited.add(cur)
                p = parts[cur]
                pid = p["id"]
                if (pid & 0x8000) == 0:
                    wm = rv.mat4_identity() if cur == root_idx else rv.mat4_mul(parent_m, rv.mat4_from_ps1_trs(p["pos"], p["rot"]))
                    ci = p["cidx"]
                    door_tag = BREAKABLE_CHILD_PARTS.get((root_idx, cur))
                    if 0 <= ci < num_cols:
                        shapes = parse_xobf_col_record(lvl_xobf_bin, off_cols, col_offs, ci)
                        # Mesh bounds in template-local space (used for convex hull Y-span & broad-phase)
                        midx = pid & 0x07FF
                        mesh_bounds = None
                        if midx != 0x07FF and midx < len(lvl_xobf["meshes"]):
                            tvs = [rv.transform_point(wm, v) for v in lvl_xobf["meshes"][midx]["verts"]]
                            if tvs:
                                mesh_bounds = (
                                    min(v[0] for v in tvs), max(v[0] for v in tvs),
                                    min(v[1] for v in tvs), max(v[1] for v in tvs),
                                    min(v[2] for v in tvs), max(v[2] for v in tvs),
                                )
                        seen_box_keys: set[tuple] = set()
                        for s in shapes:
                            if s["type"] == 1:
                                if s["flags"] != 0:
                                    continue  # trigger volume, NOT a solid wall!
                                b = s["box"]
                                cs = [(x, y, z) for x in (b[0], b[1]) for y in (b[2], b[3]) for z in (b[4], b[5])]
                                tcs = [rv.transform_point(wm, c) for c in cs]
                                lx0 = min(c[0] for c in tcs); lx1 = max(c[0] for c in tcs)
                                ly0 = min(c[1] for c in tcs); ly1 = max(c[1] for c in tcs)
                                lz0 = min(c[2] for c in tcs); lz1 = max(c[2] for c in tcs)
                                # Skip degenerate 0-thickness decoration planes
                                if (lx1 - lx0) < 0.05 and (lz1 - lz0) < 0.05:
                                    continue
                                bkey = (round(lx0, 1), round(lx1, 1), round(ly0, 1), round(ly1, 1), round(lz0, 1), round(lz1, 1))
                                if bkey in seen_box_keys:
                                    continue
                                seen_box_keys.add(bkey)
                                local_boxes.append({
                                    "bounds": (lx0, lx1, ly0, ly1, lz0, lz1),
                                    "door_tag": door_tag,
                                })
                            elif s["type"] == 2:
                                # Transform half-space planes from part-local to template-local via wm
                                tx, ty, tz = wm[3], wm[7], wm[11]
                                t_planes = []
                                top_y_cap = None
                                for nx, ny, nz, d in s["planes"]:
                                    tnx, tny, tnz = rv.transform_dir(wm, (nx, ny, nz))
                                    td = d + tnx * tx + tny * ty + tnz * tz
                                    t_planes.append([round(tnx, 5), round(tny, 5), round(tnz, 5), round(td, 3)])
                                    if tny > 0.75:
                                        cap_val = td / tny
                                        top_y_cap = cap_val if top_y_cap is None else min(top_y_cap, cap_val)
                                if mesh_bounds is not None:
                                    mx0, mx1, my0, my1, mz0, mz1 = mesh_bounds
                                else:
                                    mx0, mx1, my0, my1, mz0, mz1 = -16.0, 16.0, -16.0, 16.0, -16.0, 16.0
                                ly_max = min(my1, top_y_cap) if top_y_cap is not None else my1
                                local_convex.append({
                                    "planes": t_planes,
                                    "bounds": (mx0, mx1, my0, ly_max, mz0, mz1),
                                })
                    if p["child"] >= 0:
                        walk_c(p["child"], wm, follow_sib=True)
                if not follow_sib:
                    break
                cur = p["next"]

        walk_c(root_idx, rv.mat4_identity(), follow_sib=False)
        return local_boxes, local_convex

    template_cache: dict[tuple, tuple[int | None, tuple | None]] = {}
    template_cols_cache: dict[int, tuple[list[dict], list[dict]]] = {}
    col_boxes: list[dict] = []
    col_convex: list[dict] = []
    breakable_doors: list[dict] = []
    donut_nodes: dict[int, dict] = {}
    rubble_nodes: dict[int, str] = {}
    placed_count = 0

    def mat4_to_quat_xyzw(m: list[float]) -> list[float]:
        m00, m01, m02 = m[0], m[1], m[2]
        m10, m11, m12 = m[4], m[5], m[6]
        m20, m21, m22 = m[8], m[9], m[10]
        tr = m00 + m11 + m22
        if tr > 0:
            s = math.sqrt(tr + 1.0) * 2.0
            qw = 0.25 * s
            qx = (m21 - m12) / s
            qy = (m02 - m20) / s
            qz = (m10 - m01) / s
        elif m00 > m11 and m00 > m22:
            s = math.sqrt(1.0 + m00 - m11 - m22) * 2.0
            qw = (m21 - m12) / s
            qx = 0.25 * s
            qy = (m01 + m10) / s
            qz = (m02 + m20) / s
        elif m11 > m22:
            s = math.sqrt(1.0 + m11 - m00 - m22) * 2.0
            qw = (m02 - m20) / s
            qx = (m01 + m10) / s
            qy = 0.25 * s
            qz = (m12 + m21) / s
        else:
            s = math.sqrt(1.0 + m22 - m00 - m11) * 2.0
            qw = (m10 - m01) / s
            qx = (m02 + m20) / s
            qy = (m12 + m21) / s
            qz = 0.25 * s
        ln = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
        return [qx / ln, qy / ln, qz / ln, qw / ln]

    for oi, obj in enumerate(lvl["objs"]):
        pi = obj["part_idx"]
        name = obj["name"]
        # Skip SunLensFlare (rendered as PS3 optical sun flare) & Police (spawned dynamically as chasing cruisers!)
        if pi < 0 or pi >= 0x10000 or name in ("SunLensFlare", "Police"):
            continue

        bank_name = "lvl"
        local_pi = pi
        skip_parts = {cp for (rp_i, cp) in BREAKABLE_CHILD_PARTS if rp_i == local_pi}
        ckey = (bank_name, local_pi, "intact")
        if ckey not in template_cache:
            template_cache[ckey] = build_template_mesh(
                bank_name,
                lvl_xobf,
                lvl_tex_bundles,
                local_pi,
                subdivide=(local_pi in CURVED_LANDMARK_ROOTS),
                skip_parts=skip_parts,
            )
        mesh_idx, bbox = template_cache[ckey]
        if mesh_idx is None:
            continue

        wx, wy, wz = frame.ps1_cell_to_world(*obj["pos_cells"])
        gy = frame.sample_height_world_at_cell(obj["pos_cells"][0], obj["pos_cells"][2])
        rot_m = rv.mat4_from_ps1_trs((0, 0, 0), obj["rot"])
        quat = mat4_to_quat_xyzw(rot_m)

        node_name = f"obj_{name}_{oi}"
        builder.nodes.append({
            "name": node_name,
            "mesh": mesh_idx,
            "translation": [round(wx, 3), round(wy, 3), round(wz, 3)],
            "rotation": [round(q, 5) for q in quat],
        })
        placed_count += 1

        # Emit authentic native PS1 0xFxxx collapsed rubble node (hidden at runtime until building is destroyed!)
        if local_pi in RUBBLE_CHILD_PARTS:
            r_pi = RUBBLE_CHILD_PARTS[local_pi]
            r_ckey = (bank_name, r_pi, "rubble")
            if r_ckey not in template_cache:
                template_cache[r_ckey] = build_template_mesh(
                    bank_name,
                    lvl_xobf,
                    lvl_tex_bundles,
                    r_pi,
                    subdivide=False,
                    allow_rubble_root=True,
                )
            r_mesh_idx, _ = template_cache[r_ckey]
            if r_mesh_idx is not None:
                rp_info = lvl_xobf["parts"][r_pi]
                r_lm = rv.mat4_from_ps1_trs(rp_info["pos"], rp_info["rot"])
                rrx, rry, rrz = rv.transform_point(rot_m, (r_lm[3], r_lm[7], r_lm[11]))
                r_rot_m = rv.mat4_mul(rot_m, rv.mat4_from_ps1_trs((0, 0, 0), rp_info["rot"]))
                r_quat = mat4_to_quat_xyzw(r_rot_m)
                r_node_name = f"rubble_{name}_{oi}"
                builder.nodes.append({
                    "name": r_node_name,
                    "mesh": r_mesh_idx,
                    "translation": [round(wx + rrx, 3), round(wy + rry, 3), round(wz + rrz, 3)],
                    "rotation": [round(q, 5) for q in r_quat],
                })
                rubble_nodes[oi] = r_node_name

        # Emit independent breakable garage door nodes & detachable Giant Rooftop Donuts!
        door_nodes_for_inst: dict[str, str] = {}
        for (rp_i, child_pi), d_suffix in BREAKABLE_CHILD_PARTS.items():
            if rp_i != local_pi:
                continue
            is_donut = d_suffix == "DonutShop_Donut"
            d_ckey = (bank_name, child_pi, "child")
            if d_ckey not in template_cache:
                template_cache[d_ckey] = build_template_mesh(
                    bank_name,
                    lvl_xobf,
                    lvl_tex_bundles,
                    child_pi,
                    subdivide=is_donut,
                    single_part_only=True,
                )
            d_mesh_idx, _ = template_cache[d_ckey]
            if d_mesh_idx is None:
                continue
            cp = lvl_xobf["parts"][child_pi]
            c_lm = rv.mat4_from_ps1_trs(cp["pos"], cp["rot"])
            rcx, rcy, rcz = rv.transform_point(rot_m, (c_lm[3], c_lm[7], c_lm[11]))
            d_rot_m = rv.mat4_mul(rot_m, rv.mat4_from_ps1_trs((0, 0, 0), cp["rot"]))
            d_quat = mat4_to_quat_xyzw(d_rot_m)
            d_node_name = f"obj_{d_suffix}" if rp_i == 0 else f"obj_{d_suffix}_{oi}"
            builder.nodes.append({
                "name": d_node_name,
                "mesh": d_mesh_idx,
                "translation": [round(wx + rcx, 3), round(wy + rcy, 3), round(wz + rcz, 3)],
                "rotation": [round(q, 5) for q in d_quat],
            })
            if is_donut:
                donut_nodes[oi] = {
                    "node_name": d_node_name,
                    "x": round(wx + rcx, 2),
                    "y": round(wy + rcy, 2),
                    "z": round(wz + rcz, 2),
                }
            else:
                door_nodes_for_inst[d_suffix] = d_node_name
                breakable_doors.append({
                    "node_name": d_node_name,
                    "kind": d_suffix,
                    "x": round(wx + rcx, 2),
                    "y": round(wy + rcy, 2),
                    "z": round(wz + rcz, 2),
                    "hp": 18,
                })

        # Emit EXACT native PS1 off_cols 3D OBBs & Convex Polyhedra!
        if name == "MineEntry":
            # Keep the center dark tunnel opening (-4.0..+8.0) 100% open; add thin OBBs ONLY for left/right timber pillars!
            col_boxes.append(make_world_obb("MineEntry_PillarL", -7.40, -4.15, -5.69, 5.50, -4.00, 2.38, wx, wy, wz, rot_m))
            col_boxes.append(make_world_obb("MineEntry_PillarR",  8.15, 11.38, -5.69, 5.50, -4.00, 2.38, wx, wy, wz, rot_m))
        elif name not in SKIP_SOLID_COL_NAMES:
            if local_pi not in template_cols_cache:
                template_cols_cache[local_pi] = collect_template_col_shapes(local_pi)
            t_boxes, t_convex = template_cols_cache[local_pi]
            is_clearable_prop = name in CLEAR_COL_ON_DESTROY_NAMES

            for tb in t_boxes:
                lx0, lx1, ly0, ly1, lz0, lz1 = tb["bounds"]
                d_tag = tb["door_tag"]
                if d_tag == "DonutShop_Donut":
                    continue  # Rooftop donut is high up & handled dynamically when rolling!
                if d_tag and d_tag in door_nodes_for_inst:
                    p_node = door_nodes_for_inst[d_tag]
                    is_brk = True
                elif is_clearable_prop:
                    p_node = node_name
                    is_brk = False
                else:
                    p_node = None
                    is_brk = False
                obb = make_world_obb(name, lx0, lx1, ly0, ly1, lz0, lz1, wx, wy, wz, rot_m, p_node, is_brk)
                if name == "CraterPlatform" and obb["minY"] > 2.0 and obb["maxY"] < 4.0 and obb["hx"] >= 6.0:
                    obb["drivableDeck"] = True
                col_boxes.append(obb)

            for tc in t_convex:
                mx0, mx1, my0, ly_max, mz0, mz1 = tc["bounds"]
                world_max_y = wy + ly_max
                world_min_y = wy + my0
                # Skip ultra-low <0.45m decorative floor trims (e.g. ServiceStation 32cm pump curb) so wheels never snag
                if world_max_y - gy < 0.45:
                    continue
                lcx = 0.5 * (mx0 + mx1)
                lcz = 0.5 * (mz0 + mz1)
                rcx, _rcy, rcz = rv.transform_point(rot_m, (lcx, 0.0, lcz))
                br = math.hypot(0.5 * (mx1 - mx0), 0.5 * (mz1 - mz0))
                cv_entry: dict = {
                    "name": name,
                    "wx": round(wx, 3),
                    "wy": round(wy, 3),
                    "wz": round(wz, 3),
                    "cx": round(wx + rcx, 3),
                    "cz": round(wz + rcz, 3),
                    "br": round(br, 3),
                    "minY": round(world_min_y, 3),
                    "maxY": round(world_max_y, 3),
                    "m00": round(rot_m[0], 5),
                    "m02": round(rot_m[2], 5),
                    "m20": round(rot_m[8], 5),
                    "m22": round(rot_m[10], 5),
                    "planes": tc["planes"],
                }
                if is_clearable_prop:
                    cv_entry["propNode"] = node_name
                col_convex.append(cv_entry)

    builder.save_glb(out_glb)
    return {
        "instances": placed_count,
        "unique_templates": len(template_cache),
        "rubble_count": len(rubble_nodes),
        "file_size": out_glb.stat().st_size,
    }, col_boxes, col_convex, breakable_doors, donut_nodes, rubble_nodes


# ---------------------------------------------------------------------------
# 6b. Articulated Giant Alien Ant (root=17) & Dynamic Highway Patrol Police (root=20)
# ---------------------------------------------------------------------------
def _mat4_to_quat_xyzw(m: list[float]) -> list[float]:
    m00, m01, m02 = m[0], m[1], m[2]
    m10, m11, m12 = m[4], m[5], m[6]
    m20, m21, m22 = m[8], m[9], m[10]
    tr = m00 + m11 + m22
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2.0
        qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s
    elif m00 > m11 and m00 > m22:
        s = math.sqrt(1.0 + m00 - m11 - m22) * 2.0
        qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s
    elif m11 > m22:
        s = math.sqrt(1.0 + m11 - m00 - m22) * 2.0
        qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s
    else:
        s = math.sqrt(1.0 + m22 - m00 - m11) * 2.0
        qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s
    ln = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
    return [qx / ln, qy / ln, qz / ln, qw / ln]


def build_giant_ant_glb(lvl_xobf: dict, lvl_tex_bundles: list[dict], out_glb: Path, hd_mode: bool) -> dict:
    """
    Export the authentic articulated Giant Alien Ant from ROUTE66.EXP XOBF[0] root=17!
    Preserves exact hierarchical joints so all 6 legs walk, mandibles chomp, antennae twitch & eyes glow green!
    """
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    parts = lvl_xobf["parts"]
    ws = rv.WORLD_SCALE

    ant_part_names = {
        680: "ant_thorax",
        682: "ant_head",
        683: "ant_eye_l",
        685: "ant_mandible_l",
        686: "ant_mandible_r",
        687: "ant_eye_r",
        688: "ant_antenna_l",
        689: "ant_antenna_r",
        690: "ant_abdomen",
        691: "ant_leg_0",
        692: "ant_leg_1",
        693: "ant_leg_2",
        694: "ant_leg_3",
        695: "ant_leg_4",
        696: "ant_leg_5",
    }

    def add_single_part_mesh(pidx: int, sub: bool = True) -> int | None:
        p = parts[pidx]
        midx = p["id"] & 0x07FF
        if midx >= len(lvl_xobf["meshes"]) or midx == 0x07FF:
            return None
        buckets: dict[int, dict] = {}
        rv.emit_mesh_into_buckets(builder, buckets, lvl_xobf, lvl_tex_bundles, "ant", midx, rv.mat4_identity(), is_wheel=False)
        if not buckets:
            return None
        if hd_mode and sub and pidx not in (683, 687):
            buckets = rv.subdivide_buckets_pn(buckets, levels=1, crease_deg=55.0, curvature_weight=0.14)
        mesh_idx = builder.add_mesh_node(ant_part_names.get(pidx, f"ant_p{pidx}"), buckets)
        # remove auto-appended node because we construct the articulated hierarchy manually below!
        node_entry = builder.nodes.pop()
        return node_entry["mesh"]

    def make_trs(pidx: int) -> tuple[list[float], list[float]]:
        p = parts[pidx]
        tx, ty, tz = -p["pos"][0] * ws, -p["pos"][1] * ws, p["pos"][2] * ws
        rm = rv.mat4_from_ps1_trs((0, 0, 0), p["rot"])
        return [round(tx, 4), round(ty, 4), round(tz, 4)], [round(q, 5) for q in _mat4_to_quat_xyzw(rm)]

    # Build hierarchical nodes matching exact PS1 skeleton:
    # ant_root -> ant_thorax (680) -> [ant_head (682) -> eyes/mandibles/antennae, ant_abdomen (690), ant_leg_0..5 (691..696)]
    def build_node(pidx: int, child_pidxs: list[int], override_t: list[float] | None = None) -> int:
        mi = add_single_part_mesh(pidx, sub=True)
        t, q = make_trs(pidx)
        if override_t is not None:
            t = override_t
        ch_indices = [build_node(cp, []) for cp in child_pidxs]
        nd: dict = {"name": ant_part_names[pidx], "translation": t, "rotation": q}
        if mi is not None:
            nd["mesh"] = mi
        if ch_indices:
            nd["children"] = ch_indices
        idx = len(builder.nodes)
        builder.nodes.append(nd)
        return idx

    head_idx = build_node(682, [683, 685, 686, 687, 688, 689], override_t=[0.0, 0.28, 0.39])
    abdomen_idx = build_node(690, [])
    leg_indices = [build_node(lp, []) for lp in (691, 692, 693, 694, 695, 696)]

    thorax_mi = add_single_part_mesh(680, sub=True)
    # Place thorax at natural standing clearance (~3.6m above desert floor so 6 legs touch ground!)
    thorax_node: dict = {
        "name": "ant_thorax",
        "mesh": thorax_mi,
        "translation": [0.0, 3.65, 0.0],
        "children": [head_idx, abdomen_idx, *leg_indices],
    }
    thorax_idx = len(builder.nodes)
    builder.nodes.append(thorax_node)

    # Save with only thorax root in scene so child transforms stay cleanly hierarchical!
    bin_pad = (-len(builder.bin_chunks)) & 3
    if bin_pad:
        builder.bin_chunks.extend(b"\x00" * bin_pad)
    gltf = {
        "asset": {"version": "2.0", "generator": "V8-2ndOffense-GiantAnt"},
        "scene": 0,
        "scenes": [{"nodes": [thorax_idx]}],
        "nodes": builder.nodes,
        "meshes": builder.meshes,
        "materials": builder.materials,
        "samplers": [{"magFilter": 9729 if hd_mode else 9728, "minFilter": 9987 if hd_mode else 9728, "wrapS": 33071, "wrapT": 33071}],
        "textures": builder.textures,
        "images": builder.images,
        "accessors": builder.accessors,
        "bufferViews": builder.buffer_views,
        "buffers": [{"byteLength": len(builder.bin_chunks)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = (-len(json_bytes)) & 3
    if json_pad:
        json_bytes += b" " * json_pad
    total_len = 12 + 8 + len(json_bytes) + 8 + len(builder.bin_chunks)
    out = bytearray()
    out.extend(struct.pack("<III", 0x46546C67, 2, total_len))
    out.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    out.extend(json_bytes)
    out.extend(struct.pack("<II", len(builder.bin_chunks), 0x004E4942))
    out.extend(builder.bin_chunks)
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    out_glb.write_bytes(bytes(out))
    return {"file_size": out_glb.stat().st_size}


def build_police_glb(
    lvl_xobf: dict,
    lvl_tex_bundles: list[dict],
    wheels_xobf: dict,
    wheel_tex_bundles: list[dict],
    out_glb: Path,
    out_dmg_glb: Path,
    hd_mode: bool,
) -> dict:
    """
    Export authentic Highway Patrol Police Cruiser (ROUTE66.EXP root=20) as a drivable 3D rig
    with 4 independent spinning/steering wheels + flashing RED & BLUE roof siren flares (tex[85]/tex[86]),
    plus its smashed/wrecked twin (p[750], mesh 111)!
    """
    parts = lvl_xobf["parts"]
    ws = rv.WORLD_SCALE

    def build_one(body_midx: int, out_path: Path, with_sirens: bool) -> int:
        builder = rv.GlbBuilder(hd_mode=hd_mode)
        # 1) Cruiser body raised by +0.58m so wheels sit cleanly on y=0 ground!
        body_y_off = 0.62
        body_m = rv.mat4_identity()
        body_m[7] = body_y_off
        buckets: dict[int, dict] = {}
        rv.emit_mesh_into_buckets(builder, buckets, lvl_xobf, lvl_tex_bundles, "pol", body_midx, body_m, is_wheel=False)
        if hd_mode:
            buckets = rv.subdivide_buckets_pn(buckets, levels=1, crease_deg=54.0, curvature_weight=0.14)
        builder.add_mesh_node("police_body", buckets)

        # 2) 4 independent wheel nodes at exact native sockets p[746..749]!
        wheel_defs = [
            (746, "wheel_fl", True),
            (747, "wheel_fr", False),
            (748, "wheel_rl", True),
            (749, "wheel_rr", False),
        ]
        for wp_idx, wname, is_left in wheel_defs:
            wp = parts[wp_idx]
            wx, wy, wz = -wp["pos"][0] * ws, -wp["pos"][1] * ws + body_y_off, wp["pos"][2] * ws
            w_local = rv.mat4_from_ps1_trs((0, 0, 0), (0, 2048 if is_left else 0, 0))
            wb: dict[int, dict] = {}
            rv.emit_mesh_into_buckets(builder, wb, wheels_xobf, wheel_tex_bundles, "wheel", 0, w_local, is_wheel=True)
            builder.add_mesh_node(wname, wb, translation=[round(wx, 4), round(max(wy, 0.36), 4), round(wz, 4)])

        # 3) Flashing Roof Siren Flares (p[744] BLUE tex[85], p[745] RED tex[86])!
        if with_sirens:
            bar_p = parts[743]
            bx, by, bz = -bar_p["pos"][0] * ws, -bar_p["pos"][1] * ws + body_y_off, bar_p["pos"][2] * ws
            for sp_idx, sname, tid in ((744, "siren_blue", 85), (745, "siren_red", 86)):
                sp = parts[sp_idx]
                sx = bx - sp["pos"][0] * ws
                sy = by - sp["pos"][1] * ws
                sz = bz + sp["pos"][2] * ws
                sb: dict[int, dict] = {}
                mat_idx = builder.get_material(
                    tex_key=("siren", tid),
                    tex_bundle=lvl_tex_bundles[tid],
                    chrome=False,
                    clearcoat=False,
                    semi=True,
                    abr=1,
                    is_wheel=False,
                )
                r = 0.42
                # Crossed additive light flare planes so siren glows cleanly from 360 degrees!
                bkt = sb.setdefault(mat_idx, {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": True})
                for pts in (
                    ((-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)),
                    ((0, -r, -r), (0, -r, r), (0, r, r), (0, r, -r)),
                ):
                    p0, p1, p2, p3 = pts
                    bkt["pos"].extend((p0, p1, p2, p0, p2, p3))
                    bkt["nrm"].extend(((0, 0, 1),) * 6)
                    bkt["col"].extend(((1.0, 1.0, 1.0),) * 6)
                    bkt["uv"].extend(((0, 1), (1, 1), (1, 0), (0, 1), (1, 0), (0, 0)))
                builder.add_mesh_node(sname, sb, translation=[round(sx, 4), round(sy, 4), round(sz, 4)])

        builder.save_glb(out_path)
        return out_path.stat().st_size

    s1 = build_one(108, out_glb, with_sirens=True)
    s2 = build_one(111, out_dmg_glb, with_sirens=False)
    return {"file_size": s1, "dmg_size": s2}


# ---------------------------------------------------------------------------
# 7. Main Pipeline Entrypoint
# ---------------------------------------------------------------------------
def main() -> None:
    parser = argparse.ArgumentParser(description="V8: 2nd Offense Arena 3D Extractor & HD Remaster")
    parser.add_argument("--level", default="ROUTE66", help="Level filename stem inside LEVELS/ (default: ROUTE66)")
    args = parser.parse_args()

    t0 = time.perf_counter()
    exp_path = ROOT / "LEVELS" / f"{args.level.upper()}.EXP"
    assert exp_path.exists(), f"Missing level file: {exp_path}"
    slug = args.level.lower()

    print(f"Parsing native in-game level: {exp_path}")
    lvl = parse_level_exp(exp_path)
    frame = ArenaCoordFrame(lvl)
    print(
        f"  Title: {lvl['title']} ({lvl['subtitle']})\n"
        f"  Terrain: {frame.nx}x{frame.nz} cells ({frame.nx*CELL_SIZE:.0f}m x {frame.nz*CELL_SIZE:.0f}m) | "
        f"Roads: {len(lvl['rsegs'])} segs ({len(lvl['juncs'])} juncs) | "
        f"Objects: {len(lvl['objs'])} instances | XOBF[0] tex={len(lvl['xobfs'][0]['textures'])}"
    )

    # Load SHARED/COMMON.EXP[19] (pickups) + SHELL/VEHICLES.EXP[18] (native wheels for parked Police cars)
    com_ents = rv.extract_xobf_entries(ROOT / "SHARED/COMMON.EXP")
    com_xobf = rv.parse_xobf(com_ents[19][0], com_ents[19][1])
    veh_ents = rv.extract_xobf_entries(ROOT / "SHELL/VEHICLES.EXP")
    wheels_xobf = rv.parse_xobf(veh_ents[18][0], veh_ents[18][1])
    lvl_xobf = lvl["xobfs"][0]
    lvl_xobf_bin = lvl["xobf_bins"][0]

    # Save raw extracted native textures for inspection
    raw_dir = OUT_RAW_ARENAS / slug
    hd_dir = OUT_HD_ARENAS / slug
    web_dir = OUT_WEB_ARENAS / slug
    ai_dir = AI_ARENA_DIR / slug
    for d in (raw_dir, hd_dir, web_dir):
        d.mkdir(parents=True, exist_ok=True)

    lvl["xbmp"].save(raw_dir / "xbmp_terrain_native.png")
    if lvl["xbgm"] is not None:
        lvl["xbgm"].save(raw_dir / "xbgm_sky_native.png")
    for ri, xr in enumerate(lvl["xrtps"]):
        xr["image"].save(raw_dir / f"xrtp_road_{ri:02d}_native.png")

    # 1) Skybox Panorama (native PS1 + PS3 AI-remastered 2048x736 HD) + PS3 Seamless Detail Maps!
    if lvl["xbgm"] is not None:
        lvl["xbgm"].save(web_dir / "sky_ps1.png")
        ai_sky = ai_dir / "sky_hd_ai.png"
        if ai_sky.exists():
            sky_hd = Image.open(ai_sky).convert("RGB").resize((2048, 736), Image.Resampling.LANCZOS)
            print("  Sky HD  : loaded PS3 AI-remastered golden-hour Arizona panorama (2048x736)")
        else:
            sky_hd = lvl["xbgm"].convert("RGB").resize((1024, 368), Image.Resampling.LANCZOS)
            sky_hd = sky_hd.filter(ImageFilter.UnsharpMask(radius=1.0, percent=75, threshold=2))
        sky_hd.save(web_dir / "sky_hd.png", optimize=True)
        sky_hd.save(hd_dir / "sky_hd_4x.png")

    export_ps3_detail_maps(ai_dir, web_dir)
    print("  Details : exported PS3 world-space desert ground, cliff strata & cracked asphalt maps")

    # 2) Terrain Atlases (PS1 + HD PBR gutter-padded) & Terrain GLBs
    print("Building terrain atlases & heightfield GLBs (PS1 + HD PBR)...")
    atlas_ps1 = build_terrain_atlas_bundle(lvl["xbmp"], hd_mode=False)
    atlas_hd = build_terrain_atlas_bundle(lvl["xbmp"], hd_mode=True, ai_dir=ai_dir)
    atlas_hd["albedo"].save(hd_dir / "terrain_atlas_albedo_hd.png")
    atlas_hd["normal"].save(hd_dir / "terrain_atlas_normal_hd.png")
    atlas_hd["mr"].save(hd_dir / "terrain_atlas_metalrough_hd.png")

    t_ps1_meta = build_terrain_glb(lvl, frame, atlas_ps1, web_dir / "terrain_ps1.glb", hd_mode=False)
    t_hd_meta = build_terrain_glb(lvl, frame, atlas_hd, web_dir / "terrain_hd.glb", hd_mode=True)
    print(f"  Terrain PS1={t_ps1_meta['tris']} tris ({t_ps1_meta['file_size']/1024:.0f} KB) | HD={t_hd_meta['tris']} tris ({t_hd_meta['file_size']/1024:.0f} KB)")

    # 3) Cubic Bezier Roads GLBs (PS1 + HD PBR)
    print("Building Bezier roads GLBs (PS1 + HD PBR)...")
    r_bnd_ps1 = [build_road_texture_bundle(xr["image"], i, hd_mode=False) for i, xr in enumerate(lvl["xrtps"])]
    r_bnd_hd = [build_road_texture_bundle(xr["image"], i, hd_mode=True, ai_dir=ai_dir) for i, xr in enumerate(lvl["xrtps"])]
    for ri, bnd in enumerate(r_bnd_hd):
        bnd["albedo"].save(hd_dir / f"road_{ri:02d}_albedo_hd.png")
    r_ps1_meta = build_roads_glb(lvl, frame, r_bnd_ps1, web_dir / "roads_ps1.glb", hd_mode=False)
    r_hd_meta = build_roads_glb(lvl, frame, r_bnd_hd, web_dir / "roads_hd.glb", hd_mode=True)
    print(f"  Roads   PS1={r_ps1_meta['tris']} tris ({r_ps1_meta['file_size']/1024:.0f} KB) | HD={r_hd_meta['tris']} tris ({r_hd_meta['file_size']/1024:.0f} KB)")

    # 4) 3D Landmarks, Buildings, Rubble, Giant Alien Ant & Highway Patrol Police Cruisers!
    print("Upscaling & generating PBR maps for native building, Ant, Police & signage textures...")
    lvl_tex_ps1, _ = rv.prepare_texture_bundles(lvl_xobf["textures"], hd_mode=False)
    lvl_tex_hd, lvl_ai = rv.prepare_texture_bundles(
        lvl_xobf["textures"], hd_mode=True, ai_override_dir=ai_dir, ai_prefix="prop"
    )
    # Unused placeholder lists (pickups are now extracted natively from ROUTE66 XOBF[1] by remaster_combat_assets.py)
    com_tex_ps1, com_tex_hd = [], []
    whl_tex_ps1, _ = rv.prepare_texture_bundles(wheels_xobf["textures"], hd_mode=False, is_wheel_lib=True)
    whl_tex_hd, _ = rv.prepare_texture_bundles(wheels_xobf["textures"], hd_mode=True, is_wheel_lib=True)

    p_ps1_meta, _, _, _, _, _ = build_props_glb(lvl, frame, lvl_xobf, lvl_xobf_bin, lvl_tex_ps1, com_xobf, com_tex_ps1, wheels_xobf, whl_tex_ps1, web_dir / "props_ps1.glb", hd_mode=False)
    p_hd_meta, col_boxes, col_convex, breakable_doors, donut_nodes, rubble_nodes = build_props_glb(lvl, frame, lvl_xobf, lvl_xobf_bin, lvl_tex_hd, com_xobf, com_tex_hd, wheels_xobf, whl_tex_hd, web_dir / "props_hd.glb", hd_mode=True)
    print(
        f"  Props   {p_hd_meta['instances']} instances ({p_hd_meta['unique_templates']} templates, {p_hd_meta['rubble_count']} rubble nodes) | "
        f"PS1={p_ps1_meta['file_size']/1024:.0f} KB | HD={p_hd_meta['file_size']/1024:.0f} KB (AI={lvl_ai}) | "
        f"off_cols: {len(col_boxes)} OBBs + {len(col_convex)} Convex + {len(breakable_doors)} Doors + {len(donut_nodes)} Donuts"
    )

    # 4b) Export Articulated Giant Alien Ant (root=17) & Dynamic Highway Patrol Police Cruisers (root=20)!
    ant_ps1 = build_giant_ant_glb(lvl_xobf, lvl_tex_ps1, web_dir / "ant_ps1.glb", hd_mode=False)
    ant_hd = build_giant_ant_glb(lvl_xobf, lvl_tex_hd, web_dir / "ant_hd.glb", hd_mode=True)
    pol_ps1 = build_police_glb(lvl_xobf, lvl_tex_ps1, wheels_xobf, whl_tex_ps1, web_dir / "police_ps1.glb", web_dir / "police_dmg_ps1.glb", hd_mode=False)
    pol_hd = build_police_glb(lvl_xobf, lvl_tex_hd, wheels_xobf, whl_tex_hd, web_dir / "police_hd.glb", web_dir / "police_dmg_hd.glb", hd_mode=True)
    print(
        f"  Actors  Giant Ant (PS1={ant_ps1['file_size']//1024}KB / HD={ant_hd['file_size']//1024}KB) | "
        f"Police Cruiser (PS1={pol_ps1['file_size']//1024}KB / HD={pol_hd['file_size']//1024}KB)"
    )

    # 4c) Export 3-Frame Animated Billboard Ad Posters (tex[101], tex[102], tex[100]) & 66 Drive-In Film Countdown (tex[34..37, 24])!
    ads_dir = web_dir / "ads"
    scr_dir = web_dir / "screen"
    ads_dir.mkdir(parents=True, exist_ok=True)
    scr_dir.mkdir(parents=True, exist_ok=True)
    ad_tids = [101, 102, 100]
    scr_tids = [34, 35, 36, 37, 24]
    ad_urls_ps1, ad_urls_hd = [], []
    for ai_i, tid in enumerate(ad_tids):
        lvl_tex_ps1[tid]["albedo"].convert("RGB").save(ads_dir / f"ad_{ai_i}_ps1.png")
        lvl_tex_hd[tid]["albedo"].convert("RGB").save(ads_dir / f"ad_{ai_i}_hd.png", optimize=True)
        ad_urls_ps1.append(f"assets/arenas/{slug}/ads/ad_{ai_i}_ps1.png")
        ad_urls_hd.append(f"assets/arenas/{slug}/ads/ad_{ai_i}_hd.png")
    scr_urls_ps1, scr_urls_hd = [], []
    for si_i, tid in enumerate(scr_tids):
        lvl_tex_ps1[tid]["albedo"].convert("RGB").save(scr_dir / f"frame_{si_i}_ps1.png")
        lvl_tex_hd[tid]["albedo"].convert("RGB").save(scr_dir / f"frame_{si_i}_hd.png", optimize=True)
        scr_urls_ps1.append(f"assets/arenas/{slug}/screen/frame_{si_i}_ps1.png")
        scr_urls_hd.append(f"assets/arenas/{slug}/screen/frame_{si_i}_hd.png")

    # 5) Collect spawns, landmarks, real pickups, EXACT ROUTE66.DLL portals (3x MineEntry + 2x Observatory Garage Bays),
    #    Service Station canopy repair bays, Police Speed Traps, Animated Billboards, Drive-In Screen & Destructible Buildings!
    spawns = []
    landmarks = {}
    pickup_spawns = []
    portals = []
    portal_exits: dict[str, dict] = {}
    service_stations = []
    interactive_props = []
    police_spawns = []
    speed_traps = []
    billboard_nodes = []
    destructible_props = []
    theatre_info: dict = {}
    quest_gas_cans = []
    quest_bombs = []
    quest_meteors = []

    for oi, obj in enumerate(lvl["objs"]):
        wx, wy, wz = frame.ps1_cell_to_world(*obj["pos_cells"])
        gy = frame.sample_height_world_at_cell(obj["pos_cells"][0], obj["pos_cells"][2])
        rot_m = rv.mat4_from_ps1_trs((0, 0, 0), obj["rot"])
        fwd_w = rv.transform_dir(rot_m, (0.0, 0.0, 1.0))
        yaw = math.atan2(fwd_w[0], fwd_w[2])
        nm = obj["name"]

        if nm == "Q_GasCan":
            quest_gas_cans.append({"oid": obj["id"], "x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)})
        elif nm == "Q_Bomb":
            quest_bombs.append({"oid": obj["id"], "x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)})
        elif nm == "Meteor_small":
            quest_meteors.append({"oid": obj["id"], "x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)})

        if nm == "Placeholder":
            spawns.append({"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2), "yaw": round(yaw, 4)})
        elif obj["part_idx"] >= 0x10000:
            # 100% Authentic SLUS_008.68 (@ 0x8004A970 / 0x8004AB18) pickup bitmask decoder!
            oid = obj["id"]
            f1 = obj.get("f1", 0)
            f2 = obj.get("f2", 0)
            # Exclude 4x Portal Exit Cinematic Cameras (0x0201..0x0204) & 10x Quest-mode objects (>= 0x2710)!
            if (0x0201 <= oid <= 0x0204) or oid >= 0x2710:
                continue
            # Exclude embedded destructible-landmark drops (Theatre 0x003E & Meteor_Ant 0x0121 — spawned on destruction!)
            if oid in (0x003E, 0x0121):
                continue

            # Decode exact SLUS_008.68 0x80063FA4 bitmask -> item pool
            pool = []
            if f1 & 0x0008: pool.append("double")
            if f1 & 0x0010: pool.append("shield")
            if f1 & 0x0020: pool.append("jammer")
            if f1 & 0x0040: pool.append("wrench")
            if f1 & 0x0080: pool.append("hover")
            if f1 & 0x0200: pool.append("rockets")
            if f1 & 0x0400: pool.append("mortar")
            if f1 & 0x0800: pool.append("cannon")
            if f1 & 0x1000: pool.append("homing")
            if f1 & 0x2000: pool.append("mines")
            if f1 & 0x4000: pool.append("flamer")
            if f1 & 0x8000: pool.append("special")

            is_brown_crate = bool((f1 & 0x8000) and (f1 & 0x7E00))
            is_open_weapon = bool((f1 & 0x7E00) and not (f1 & 0x8000))
            is_green_special = (obj["part_idx"] == 0x10006) or (pool == ["special"]) or (set(pool) == {"hover", "special"})

            if is_brown_crate:
                kind = "brown_crate"
            elif is_green_special:
                kind = "green_special"
            elif is_open_weapon:
                kind = "wep_pickup"
            elif pool == ["wrench"] or nm == "PU_Health":
                kind = "wrench"
            elif pool == ["hover"]:
                kind = "hover"
            elif pool:
                kind = "powerup_mix"
            else:
                continue

            # Preserve true PS1 mid-air elevation on CraterPlatform jumps (+3.38m) & South Mesa cliff jumps (+14.71m)!
            elevated = ((f2 & 1) == 0) or (abs(wy - gy) > 1.5)
            py_val = wy if elevated else gy
            pickup_spawns.append({
                "name": nm,
                "oid": oid,
                "f1": f1,
                "f2": f2,
                "kind": kind,
                "pool": pool,
                "elevated": elevated,
                "x": round(wx, 2),
                "y": round(py_val, 2),
                "z": round(wz, 2),
                "yaw": round(yaw, 3),
            })
        elif nm == "MineEntry":
            # Authentic PS1 Mine Tunnel Entrance (ROUTE66.DLL @ 0x378C):
            #   - Visual: native timber frame + pitch-black mouth at local Z=0 (NO glowing vortex!)
            #   - Trigger: exact native off_cols BOX fl=1 X=(-2.79..6.91), Y=(-5.69..2.66), Z=(-19.96..1.12)
            #   - Routing (exact ROUTE66.DLL @ 0x38B0):
            #       0x51 -> 50% Observatory Front Garage (0x8004), 25% Mine 0x52, 25% Mine 0x53
            #       0x52 -> 100% Mine 0x53
            #       0x53 -> 100% Mine 0x52
            oid = obj["id"]
            pid = f"mine_{oid:04x}"
            trig_obb = make_world_obb(f"trig_{pid}", -2.79, 6.91, -5.69, 2.66, -19.96, 1.12, wx, wy, wz, rot_m)
            # Radar marker sits at the wooden arch entrance (local X=2.09, Z=+1.5)
            mx_off, _, mz_off = rv.transform_point(rot_m, (2.09, 0.0, 1.5))
            # Exit bursts straight out of the pitch-black mouth along +Z (local Z=+3.2)
            ex_off, _, ez_off = rv.transform_point(rot_m, (2.09, 0.0, 3.2))
            exit_x, exit_z = wx + ex_off, wz + ez_off
            exit_gy = frame.sample_height_world_at_cell(
                frame.cx - exit_x / CELL_SIZE, frame.cz + exit_z / CELL_SIZE
            )
            mine_labels = {
                0x51: "Mina Norte (Observatório)",
                0x52: "Mina Leste (Cânion)",
                0x53: "Mina Oeste (Deserto)",
            }
            if oid == 0x51:
                links = [
                    {"target": "obs_front_exit", "weight": 2},
                    {"target": "mine_0052", "weight": 1},
                    {"target": "mine_0053", "weight": 1},
                ]
            elif oid == 0x52:
                links = [{"target": "mine_0053", "weight": 1}]
            else:
                links = [{"target": "mine_0052", "weight": 1}]

            label = mine_labels.get(oid, f"Mina #{len(portals) + 1}")
            portals.append({
                "id": pid,
                "kind": "mine",
                "name": label,
                "x": round(wx + mx_off, 2),
                "y": round(gy, 2),
                "z": round(wz + mz_off, 2),
                "exit_x": round(exit_x, 2),
                "exit_y": round(exit_gy, 2),
                "exit_z": round(exit_z, 2),
                "exit_yaw": round(yaw, 4),
                "trigger": trig_obb,
                "links": links,
            })
            portal_exits[pid] = {
                "id": pid,
                "name": label,
                "x": round(exit_x, 2),
                "y": round(exit_gy, 2),
                "z": round(exit_z, 2),
                "yaw": round(yaw, 4),
                "speed": 30.0,
                "vy": 1.2,
            }
            if oid == 0x51 or "MinePortal" not in landmarks:
                landmarks["MinePortal"] = {
                    "x": round(wx + mx_off, 2),
                    "y": round(gy, 2),
                    "z": round(wz + mz_off, 2),
                    "exit_yaw": round(yaw, 4),
                }
        elif nm == "Observatory":
            landmarks["Observatory"] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)}
            # Authentic PS1 Observatory Garage Bay Portals (ROUTE66.DLL @ 0x31D0):
            #   1) Front Garage Bay (p[163] fl=3 behind breakable door p[38]):
            #      Driving into pitch-black front bay warps to Roof Telescope Dome (0x8005) and launches across desert!
            #   2) West Side Garage Bay (p[164] fl=4 behind breakable door p[166]):
            #      Driving into pitch-black side bay warps to one of the 3 Mine Tunnels (0x51/0x52/0x53)!
            #   3) Exit socket 0x8004 (used by Mine 0x51 -> Observatory Front Garage, automatically smashing Front Door!):
            front_trig = make_world_obb("trig_obs_front", -1.42, 5.36, -18.53, -11.03, -2.77, 2.75, wx, wy, wz, rot_m)
            side_trig = make_world_obb("trig_obs_side", -19.41, -12.63, -18.53, -11.03, -5.84, 1.60, wx, wy, wz, rot_m)
            f_off = rv.transform_point(rot_m, (1.99, 0.0, 6.0))
            s_off = rv.transform_point(rot_m, (-22.0, 0.0, -2.02))
            portals.append({
                "id": "obs_front_bay",
                "kind": "garage",
                "name": "Garagem Frontal do Observatório",
                "doorNode": "obj_Observatory_FrontDoor",
                "x": round(wx + f_off[0], 2),
                "y": round(gy, 2),
                "z": round(wz + f_off[2], 2),
                "exit_yaw": round(yaw, 4),
                "trigger": front_trig,
                "links": [{"target": "obs_roof_cannon", "weight": 1}],
            })
            portals.append({
                "id": "obs_side_bay",
                "kind": "garage",
                "name": "Garagem Lateral do Observatório",
                "doorNode": "obj_Observatory_SideDoor",
                "x": round(wx + s_off[0], 2),
                "y": round(gy, 2),
                "z": round(wz + s_off[2], 2),
                "exit_yaw": round(yaw - math.pi * 0.5, 4),
                "trigger": side_trig,
                "links": [
                    {"target": "mine_0051", "weight": 1},
                    {"target": "mine_0052", "weight": 1},
                    {"target": "mine_0053", "weight": 1},
                ],
            })
            # Exit: Observatory Front Garage Bay (socket 0x8004 -> shoots out +Z onto driveway!)
            ex_f = rv.transform_point(rot_m, (1.97, 0.0, 4.5))
            ex_fx, ex_fz = wx + ex_f[0], wz + ex_f[2]
            ex_fgy = frame.sample_height_world_at_cell(
                frame.cx - ex_fx / CELL_SIZE, frame.cz + ex_fz / CELL_SIZE
            )
            portal_exits["obs_front_exit"] = {
                "id": "obs_front_exit",
                "name": "Garagem do Observatório",
                "x": round(ex_fx, 2),
                "y": round(ex_fgy, 2),
                "z": round(ex_fz, 2),
                "yaw": round(yaw, 4),
                "speed": 30.0,
                "vy": 1.2,
                "breakDoor": "obj_Observatory_FrontDoor",
            }
            # Exit: Observatory Roof Telescope Cannon (socket 0x8005 -> launches sky-high from dome!)
            ex_r = rv.transform_point(rot_m, (20.68, 16.85, 1.5))
            portal_exits["obs_roof_cannon"] = {
                "id": "obs_roof_cannon",
                "name": "Cúpula do Observatório (Canhão)",
                "x": round(wx + ex_r[0], 2),
                "y": round(wy + ex_r[1], 2),
                "z": round(wz + ex_r[2], 2),
                "yaw": round(yaw, 4),
                "speed": 36.0,
                "vy": 10.5,
                "isAerialLaunch": True,
            }
        elif nm == "ServiceStation":
            # Exact native PS1 Repair Bay Trigger p[540] fl=4 right under the drive-through gas canopy!
            bay_trig = make_world_obb("trig_station_bay", 2.49, 9.54, -4.48, -0.08, -7.74, -1.48, wx, wy, wz, rot_m)
            bay_off = rv.transform_point(rot_m, (6.02, 0.0, -4.68))
            bx, bz = wx + bay_off[0], wz + bay_off[2]
            bgy = frame.sample_height_world_at_cell(frame.cx - bx / CELL_SIZE, frame.cz + bz / CELL_SIZE)
            service_stations.append({
                "name": f"Service Station #{len(service_stations) + 1}",
                "x": round(bx, 2),
                "y": round(bgy, 2),
                "z": round(bz, 2),
                "radius": 9.5,
                "trigger": bay_trig,
            })
            if nm not in landmarks:
                landmarks[nm] = {"x": round(bx, 2), "y": round(bgy, 2), "z": round(bz, 2), "yaw": round(yaw, 4)}
        elif nm in ("Rocket", "Meteor_Ant"):
            interactive_props.append({
                "kind": "rocket" if nm == "Rocket" else "meteor_ant",
                "node_name": f"obj_{nm}_{oi}",
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "hp": max(45, obj["extra"]),
            })
            if nm not in landmarks:
                landmarks[nm] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)}
        elif nm == "Billboard":
            billboard_nodes.append(f"obj_{nm}_{oi}")
            if "Billboard" not in landmarks:
                landmarks["Billboard"] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2), "yaw": round(yaw, 4)}
        elif nm == "Theatre":
            landmarks["Theatre"] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)}
            theatre_info["theatre_node"] = f"obj_{nm}_{oi}"
            interactive_props.append({
                "kind": "theatre",
                "node_name": f"obj_{nm}_{oi}",
                "rubble_node": rubble_nodes.get(oi),
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "hp": 110,
            })
        elif nm == "Projectionbooth":
            theatre_info["projectionbooth_node"] = f"obj_{nm}_{oi}"
            theatre_info["booth_pos"] = [round(wx, 2), round(gy + 3.0, 2), round(wz, 2)]
        elif nm == "Police":
            police_spawns.append({
                "oid": obj["id"],
                "name": f"Highway Patrol #{len(police_spawns) + 1}",
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "yaw": round(yaw, 4),
                "hp": 120,
            })
        elif nm == "Sign_SpeedLimit":
            speed_traps.append({
                "oid": obj["id"],
                "node_name": f"obj_{nm}_{oi}",
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "yaw": round(yaw, 4),
            })
        elif nm == "DonutShop":
            if "DonutShop" not in landmarks:
                landmarks["DonutShop"] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2), "yaw": round(yaw, 4)}
        elif nm == "Burger" and nm not in landmarks:
            landmarks[nm] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)}

        # Register EVERY destructible building (with native 0xFxxx rubble!) & smashable desert prop!
        if (oi in rubble_nodes or nm in SMASHABLE_SMALL_NAMES) and nm not in ("Rocket", "Meteor_Ant", "Theatre", "Police"):
            hp_map = {
                "Observatory": 260,
                "ServiceStation": 220,
                "DonutShop": 85,
                "Burger": 110,
                "BoxOffice": 90,
                "CraterPlatform": 130,
                "Projectionbooth": 70,
                "Billboard": 55,
                "Wall": 40,
                "FruitStand-1": 28,
                "FruitStand-2": 32,
                "vendingMachine_1": 26,
                "Dumpster": 28,
                "Pole": 24,
                "Railing": 22,
            }
            rad_map = {
                "Observatory": 22.0,
                "ServiceStation": 14.0,
                "DonutShop": 9.5,
                "Burger": 10.5,
                "BoxOffice": 9.5,
                "CraterPlatform": 12.0,
                "Projectionbooth": 6.5,
                "Billboard": 8.0,
                "Wall": 6.5,
                "FruitStand-1": 4.2,
                "FruitStand-2": 4.5,
                "vendingMachine_1": 2.4,
                "Dumpster": 2.6,
                "Pole": 2.2,
                "Railing": 4.2,
            }
            d_entry = {
                "kind": nm,
                "node_name": f"obj_{nm}_{oi}",
                "rubble_node": rubble_nodes.get(oi),
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "yaw": round(yaw, 4),
                "hp": hp_map.get(nm, 16),
                "radius": rad_map.get(nm, 2.2),
                "ram_smash": nm in SMASHABLE_SMALL_NAMES,
                "clear_col": nm in CLEAR_COL_ON_DESTROY_NAMES,
            }
            if oi in donut_nodes:
                d_entry["donut"] = donut_nodes[oi]
            destructible_props.append(d_entry)

    # Sample native Bezier road centerlines & major building footprints for the remastered HD Vector Radar!
    minimap_roads = []
    juncs = lvl["juncs"]
    for seg in lvl["rsegs"]:
        p0 = (juncs[seg["j0"]]["x"], juncs[seg["j0"]]["z"])
        p3 = (juncs[seg["j1"]]["x"], juncs[seg["j1"]]["z"])
        p1 = (p0[0] + seg["t0"][0], p0[1] + seg["t0"][1])
        p2 = (p3[0] + seg["t1"][0], p3[1] + seg["t1"][1])
        pts_w = []
        steps = 12
        for s in range(steps + 1):
            t = s / float(steps)
            mt = 1.0 - t
            cx = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
            cz = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
            rwx, _, rwz = frame.ps1_cell_to_world(cx, 0.0, cz)
            pts_w.append([round(rwx, 1), round(rwz, 1)])
        minimap_roads.append({"type": seg["road_type"], "pts": pts_w})

    minimap_buildings = [
        {
            "cx": b["cx"],
            "cz": b["cz"],
            "hx": b["hx"],
            "hz": b["hz"],
            "m00": b["m00"],
            "m02": b["m02"],
            "m20": b["m20"],
            "m22": b["m22"],
        }
        for b in col_boxes
        if b["name"] in ("Observatory", "Theatre", "BoxOffice", "ServiceStation", "DonutShop", "CraterPlatform")
        and b["hx"] * b["hz"] >= 6.0
        and not b.get("breakable")
    ]

    # Compact quantized heightfield (int16 cm relative to y=0 -> ~48 KB JSON or compact flat array)
    ys_world = -(lvl["h_grid"] - frame.h_ref) * HEIGHT_SCALE
    h_cm = np.round(ys_world * 100.0).astype(int).ravel().tolist()

    # Palette colors from COLS chunk
    def hex_col(idx: int, fallback: str) -> str:
        if idx < len(lvl["cols"]):
            r, g, b, _ = lvl["cols"][idx]
            return f"#{r:02x}{g:02x}{b:02x}"
        return fallback

    # Build connected AI road navigation graph from the 25 exact PS1 RSEG road splines
    ai_road_nodes: list[dict] = []
    ai_road_adj: list[list[int]] = []

    def _find_or_add_road_node(rx: float, rz: float) -> int:
        for idx, nd in enumerate(ai_road_nodes):
            if math.hypot(nd["x"] - rx, nd["z"] - rz) < 4.5:
                return idx
        idx = len(ai_road_nodes)
        ai_road_nodes.append({"x": round(rx, 2), "z": round(rz, 2)})
        ai_road_adj.append([])
        return idx

    for r_entry in minimap_roads:
        pts = r_entry.get("pts", r_entry) if isinstance(r_entry, dict) else r_entry
        if not pts or len(pts) < 2:
            continue
        prev_id = _find_or_add_road_node(pts[0][0], pts[0][1])
        acc_d = 0.0
        lx, lz = pts[0][0], pts[0][1]
        for k in range(1, len(pts)):
            px, pz = pts[k][0], pts[k][1]
            acc_d += math.hypot(px - lx, pz - lz)
            lx, lz = px, pz
            if acc_d >= 32.0 or k == len(pts) - 1:
                nid = _find_or_add_road_node(px, pz)
                if nid != prev_id:
                    if nid not in ai_road_adj[prev_id]:
                        ai_road_adj[prev_id].append(nid)
                    if prev_id not in ai_road_adj[nid]:
                        ai_road_adj[nid].append(prev_id)
                prev_id = nid
                acc_d = 0.0

    arena_meta = {
        "slug": slug,
        "title": lvl["title"],
        "subtitle": lvl["subtitle"],
        "source_file": f"LEVELS/{exp_path.name}",
        "colors": {
            "sky_top": hex_col(4, "#feefbc"),
            "horizon": hex_col(1, "#ffd59a"),
            "fog": hex_col(0, "#eee2c1"),
            "ground": hex_col(2, "#7e6248"),
        },
        "world": {
            "nx": frame.nx,
            "nz": frame.nz,
            "cell_size": CELL_SIZE,
            "min_x": round(-(frame.gx0 + frame.nx - 1 - frame.cx) * CELL_SIZE, 2),
            "max_x": round(-(frame.gx0 - frame.cx) * CELL_SIZE, 2),
            "min_z": round((frame.gz0 - frame.cz) * CELL_SIZE, 2),
            "max_z": round((frame.gz0 + frame.nz - 1 - frame.cz) * CELL_SIZE, 2),
            "origin_x": round(-(frame.gx0 - frame.cx) * CELL_SIZE, 2),
            "origin_z": round((frame.gz0 - frame.cz) * CELL_SIZE, 2),
            "height_scale_cm": 0.01,
            "heights_cm": h_cm,
        },
        "spawns": spawns,
        "landmarks": landmarks,
        "pickup_spawns": pickup_spawns,
        "portals": portals,
        "portal_exits": portal_exits,
        "service_stations": service_stations,
        "interactive_props": interactive_props,
        "destructible_props": destructible_props,
        "police_spawns": police_spawns,
        "speed_traps": speed_traps,
        "billboard_nodes": billboard_nodes,
        "theatre_info": theatre_info,
        "breakable_doors": breakable_doors,
        "col_boxes": col_boxes,
        "col_convex": col_convex,
        "minimap_roads": minimap_roads,
        "minimap_buildings": minimap_buildings,
        "quest_objects": {
            "gas_cans": quest_gas_cans,
            "bombs": quest_bombs,
            "meteors": quest_meteors,
        },
        **({"quest_definitions": extract_route66_quests()} if slug == "route66" else {}),
        "ai_road_graph": {
            "nodes": ai_road_nodes,
            "adj": ai_road_adj,
        },
        "assets": {
            "ps1": {
                "terrain": f"assets/arenas/{slug}/terrain_ps1.glb",
                "roads": f"assets/arenas/{slug}/roads_ps1.glb",
                "props": f"assets/arenas/{slug}/props_ps1.glb",
                "ant": f"assets/arenas/{slug}/ant_ps1.glb",
                "police": f"assets/arenas/{slug}/police_ps1.glb",
                "police_dmg": f"assets/arenas/{slug}/police_dmg_ps1.glb",
                "sky": f"assets/arenas/{slug}/sky_ps1.png",
                "ads": ad_urls_ps1,
                "screen": scr_urls_ps1,
                "total_tris": t_ps1_meta["tris"] + r_ps1_meta["tris"],
                "total_size": t_ps1_meta["file_size"] + r_ps1_meta["file_size"] + p_ps1_meta["file_size"],
            },
            "hd": {
                "terrain": f"assets/arenas/{slug}/terrain_hd.glb",
                "roads": f"assets/arenas/{slug}/roads_hd.glb",
                "props": f"assets/arenas/{slug}/props_hd.glb",
                "ant": f"assets/arenas/{slug}/ant_hd.glb",
                "police": f"assets/arenas/{slug}/police_hd.glb",
                "police_dmg": f"assets/arenas/{slug}/police_dmg_hd.glb",
                "sky": f"assets/arenas/{slug}/sky_hd.png",
                "ads": ad_urls_hd,
                "screen": scr_urls_hd,
                "total_tris": t_hd_meta["tris"] + r_hd_meta["tris"],
                "total_size": t_hd_meta["file_size"] + r_hd_meta["file_size"] + p_hd_meta["file_size"],
                "native_terrain_tiles": 40,
                "native_prop_textures": len(lvl_xobf["textures"]),
                "prop_instances": p_hd_meta["instances"],
            },
        },
    }
    (web_dir / "arena.json").write_text(json.dumps(arena_meta, separators=(",", ":")), encoding="utf-8")

    elapsed = time.perf_counter() - t0
    print(f"\nArena '{lvl['title']}' remaster finished in {elapsed:.1f}s!")
    print(
        f"  Spawns   : {len(spawns)} | Landmarks: {list(landmarks.keys())} | "
        f"Portals: {len(portals)} | OBBs: {len(col_boxes)} | Convex: {len(col_convex)} | Doors: {len(breakable_doors)}"
    )
    print(f"  Web Dir  : {web_dir}")


if __name__ == "__main__":
    main()
