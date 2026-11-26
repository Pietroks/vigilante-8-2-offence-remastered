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

ROOT = rv.ROOT
OUT_WEB_ARENAS = Path(r"F:\engenharia_reversa\web\public\assets\arenas")
OUT_RAW_ARENAS = Path(r"F:\engenharia_reversa\assets_extracted\arenas")
OUT_HD_ARENAS = Path(r"F:\engenharia_reversa\assets_remastered\arenas")
AI_ARENA_DIR = Path(r"F:\engenharia_reversa\assets_remastered\ai_overrides\arenas")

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
    tile_sz = 160 if hd_mode else 40
    gutter = 8 if hd_mode else 2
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
                # 2-stage Lanczos + edge clarity + tactile desert sand/gravel micro-detail
                t2 = raw_tile.resize((80, 80), Image.Resampling.LANCZOS).filter(
                    ImageFilter.UnsharpMask(radius=1.0, percent=135, threshold=2)
                )
                t4 = t2.resize((tile_sz, tile_sz), Image.Resampling.LANCZOS).filter(
                    ImageFilter.UnsharpMask(radius=0.8, percent=95, threshold=2)
                )
                up_rgb = np.array(t4, dtype=np.float32)
                grain = _multi_octave_grain(tile_sz, tile_sz, seed=1000 + r * 31 + c)
                # Modulate albedo gently (±6.5 brightness) so desert dirt/rock feels granular up close
                up_rgb = np.clip(up_rgb + grain[:, :, None] * 6.5, 0, 255)
                # Subtle warm desert contrast enhancement
                lum = (0.299 * up_rgb[:, :, 0] + 0.587 * up_rgb[:, :, 1] + 0.114 * up_rgb[:, :, 2])[:, :, None]
                up_rgb = np.clip(lum + (up_rgb - lum) * 1.10, 0, 255)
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
        hd_img = rv.load_ai_override_texture(ai_file, raw_img, max_dim=512)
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
        mr_arr[:, :, 1] = np.clip(mr_arr[:, :, 1] * 0.85, 160, 240)
        mr_img = Image.fromarray(mr_arr.astype(np.uint8))
    return {"albedo": hd_img, "pbr": {"road": (n_img, mr_img)}}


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

    # Pre-baked PS1 sun/building AO lightmap (b2: ~128 neutral, <60 building shadow, >160 bright sun slope)
    # In HD mode, keep shadows crisp & subtle (0.62..1.0) so real-time Three.js lighting + shadows lead!
    ao_norm = np.clip(ao_grid.astype(np.float32) / 145.0, 0.35, 1.05)
    if hd_mode:
        ao_col = np.clip(0.58 + 0.42 * ao_norm, 0.56, 1.0)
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
# 6. Placed 3D Landmarks, Buildings & Pickups GLB Builder (FORM:OBJ -> XOBF)
# ---------------------------------------------------------------------------
# Subdivide smooth curved landmarks (Observatory dome, Rocket, Burger, Police, Cacti) cleanly in HD;
# keep jagged rocky meteorites (11, 12) un-subdivided so open rock facets stay 100% watertight!
CURVED_LANDMARK_ROOTS = {0, 15, 20, 31, 32, 33}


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
    lvl_tex_bundles: list[dict],
    com_xobf: dict,
    com_tex_bundles: list[dict],
    wheels_xobf: dict,
    wheel_tex_bundles: list[dict],
    out_glb: Path,
    hd_mode: bool,
) -> tuple[dict, list[dict]]:
    """
    Build every unique landmark/pickup template once as a glTF mesh, then instance it via glTF nodes
    for all 217 placed FORM:OBJ objects! Instancing keeps GLB compact & 60fps fast!
    Attaches real wheels to parked Police cars (0x8000..0x8003) and turns PS1 additive 0x0F lamp/siren
    slot-0 squares into soft circular radial light glows.
    """
    builder = rv.GlbBuilder(hd_mode=hd_mode)
    glow_bundle = {"albedo": make_radial_glow_sprite(64), "pbr": {}}

    def emit_prop_mesh(buckets: dict, xobf: dict, tex_bundles: list[dict], bank_name: str, midx: int, wm: list[float]) -> None:
        if midx < 0 or midx >= len(xobf["meshes"]):
            return
        mesh = xobf["meshes"][midx]
        # Replace broken PS1 additive slot-0 (tid=0, type 0x0F or 0x03) sprite squares with clean circular glow!
        has_slot0_glow = any((f["type"] in (0x03, 0x0F)) and f["semi"] and f["abr"] == 1 and f["tex_id"] == 0 for f in mesh["faces"])
        if not has_slot0_glow:
            rv.emit_mesh_into_buckets(builder, buckets, xobf, tex_bundles, bank_name, midx, wm, is_wheel=False)
            return

        # Emit normal faces and circular glow faces separately (skipping ugly untextured square wall-bleed!)
        verts = mesh["verts"]
        raw_textures = xobf["textures"]
        for face in mesh["faces"]:
            is_slot0 = (face["type"] in (0x03, 0x0F)) and face["semi"] and face["abr"] == 1 and face["tex_id"] == 0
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

            if is_slot0:
                if face["type"] == 0x0F:
                    # Soft circular radial light glow halo (for Police red/blue sirens & lamps!)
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
                    # Soft translucent Drive-In projector beam (untextured additive)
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

    def build_template_mesh(bank_name: str, xobf: dict, tex_bundles: list[dict], root_idx: int, subdivide: bool) -> tuple[int | None, tuple | None]:
        parts = xobf["parts"]
        if root_idx < 0 or root_idx >= len(parts):
            return None, None
        buckets: dict[int, dict] = {}
        visited: set[int] = set()

        def is_mesh_part(pid: int) -> bool:
            return (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF

        def walk(idx: int, parent_m: list[float], follow_sib: bool) -> None:
            cur = idx
            while 0 <= cur < len(parts) and cur not in visited:
                visited.add(cur)
                p = parts[cur]
                lm = rv.mat4_from_ps1_trs(p["pos"], p["rot"])
                wm = rv.mat4_mul(parent_m, lm)
                pid = p["id"]
                if is_mesh_part(pid):
                    midx = pid & 0x07FF
                    if midx < len(xobf["meshes"]):
                        emit_prop_mesh(buckets, xobf, tex_bundles, bank_name, midx, wm)
                elif pid in rv.WHEEL_SOCKETS and wheels_xobf is not None:
                    # Attach classic patrol car wheel (mesh 0) onto parked Police cars (root[20])!
                    is_left = pid in (0x8000, 0x8002, 0x8004)
                    w_local = rv.mat4_from_ps1_trs((0, 0, 0), (0, 2048 if is_left else 0, 0))
                    # Ignore strange socket pitch/roll on Police (use socket translation only!)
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
        if is_mesh_part(rp["id"]):
            rmidx = rp["id"] & 0x07FF
            if rmidx < len(xobf["meshes"]):
                emit_prop_mesh(buckets, xobf, tex_bundles, bank_name, rmidx, ident)
        if rp["child"] >= 0:
            walk(rp["child"], ident, follow_sib=True)

        if not buckets:
            return None, None

        if hd_mode and subdivide:
            buckets = rv.subdivide_buckets_pn(buckets, levels=1, crease_deg=54.0, curvature_weight=0.13)

        # Compute local bounding box for collider generation
        xs, ys, zs = [], [], []
        for bkt in buckets.values():
            for px, py, pz in bkt["pos"]:
                xs.append(px); ys.append(py); zs.append(pz)
        bbox = (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)) if xs else None

        # Create glTF mesh directly (instanced by multiple nodes below!)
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

    template_cache: dict[tuple[str, int], tuple[int | None, tuple | None]] = {}
    colliders: list[dict] = []
    placed_count = 0

    def mat4_to_quat_xyzw(m: list[float]) -> list[float]:
        # Extract unit quaternion from upper-left 3x3 of row-major 4x4 matrix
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
        # Skip spawn placeholders (-1), 2D SunLensFlare (part 2), and dynamic combat pickups/crates (pi >= 0x10000)
        # Note: dynamic crates & pickups are spawned live by ArenaCombatSystem using real 3D crates & medallions!
        if pi < 0 or pi >= 0x10000 or name == "SunLensFlare":
            continue

        bank_name = "lvl"
        local_pi = pi
        ckey = (bank_name, local_pi)
        if ckey not in template_cache:
            template_cache[ckey] = build_template_mesh(
                bank_name,
                lvl_xobf,
                lvl_tex_bundles,
                local_pi,
                subdivide=(local_pi in CURVED_LANDMARK_ROOTS),
            )
        mesh_idx, bbox = template_cache[ckey]
        if mesh_idx is None:
            continue

        wx, wy, wz = frame.ps1_cell_to_world(*obj["pos_cells"])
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

        # Emit simple circle collider for large solid buildings/rocks (skip small signs, speakers, railings)
        if bbox is not None and name not in ("Railing", "Speaker", "Sign_Stop", "Sign_Arrow", "Sign_SpeedLimit", "Sign_MeteorCrater", "Pole", "Cactus1", "Cactus2"):
            span_x = bbox[1] - bbox[0]
            span_z = bbox[5] - bbox[4]
            rad = max(span_x, span_z) * 0.36
            if 1.8 <= rad <= 32.0:
                colliders.append({
                    "name": name,
                    "x": round(wx, 2),
                    "z": round(wz, 2),
                    "r": round(rad, 2),
                })

    builder.save_glb(out_glb)
    return {
        "instances": placed_count,
        "unique_templates": len(template_cache),
        "file_size": out_glb.stat().st_size,
    }, colliders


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

    # 1) Skybox Panorama (native PS1 + 4x HD)
    if lvl["xbgm"] is not None:
        lvl["xbgm"].save(web_dir / "sky_ps1.png")
        sky_hd = lvl["xbgm"].convert("RGB").resize((1024, 368), Image.Resampling.LANCZOS)
        sky_hd = sky_hd.filter(ImageFilter.UnsharpMask(radius=1.0, percent=75, threshold=2))
        sky_hd.save(web_dir / "sky_hd.png")
        sky_hd.save(hd_dir / "sky_hd_4x.png")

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

    # 4) 3D Landmarks, Buildings & Pickups GLBs (PS1 + HD PBR + Smoked Glass + Clearcoat)
    print("Upscaling & generating PBR maps for native building & pickup textures...")
    lvl_tex_ps1, _ = rv.prepare_texture_bundles(lvl_xobf["textures"], hd_mode=False)
    lvl_tex_hd, lvl_ai = rv.prepare_texture_bundles(
        lvl_xobf["textures"], hd_mode=True, ai_override_dir=ai_dir, ai_prefix="prop"
    )
    # Only prepare pickup textures actually referenced by OBJs (saves time & memory!)
    com_tex_ps1, _ = rv.prepare_texture_bundles(com_xobf["textures"], hd_mode=False)
    com_tex_hd, _ = rv.prepare_texture_bundles(com_xobf["textures"], hd_mode=True)
    whl_tex_ps1, _ = rv.prepare_texture_bundles(wheels_xobf["textures"], hd_mode=False, is_wheel_lib=True)
    whl_tex_hd, _ = rv.prepare_texture_bundles(wheels_xobf["textures"], hd_mode=True, is_wheel_lib=True)

    p_ps1_meta, _ = build_props_glb(lvl, frame, lvl_xobf, lvl_tex_ps1, com_xobf, com_tex_ps1, wheels_xobf, whl_tex_ps1, web_dir / "props_ps1.glb", hd_mode=False)
    p_hd_meta, colliders = build_props_glb(lvl, frame, lvl_xobf, lvl_tex_hd, com_xobf, com_tex_hd, wheels_xobf, whl_tex_hd, web_dir / "props_hd.glb", hd_mode=True)
    print(
        f"  Props   {p_hd_meta['instances']} instances ({p_hd_meta['unique_templates']} templates) | "
        f"PS1={p_ps1_meta['file_size']/1024:.0f} KB | HD={p_hd_meta['file_size']/1024:.0f} KB (AI={lvl_ai})"
    )

    # 5) Collect authentic player spawn points, iconic landmarks, and real crate/pickup spawns!
    spawns = []
    landmarks = {}
    pickup_spawns = []
    for obj in lvl["objs"]:
        wx, wy, wz = frame.ps1_cell_to_world(*obj["pos_cells"])
        gy = frame.sample_height_world_at_cell(obj["pos_cells"][0], obj["pos_cells"][2])
        yaw = -(obj["rot"][1] * (2.0 * math.pi / 4096.0))
        if obj["name"] == "Placeholder":
            spawns.append({"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2), "yaw": round(yaw, 4)})
        elif obj["part_idx"] >= 0x10000:
            nm = obj["name"]
            kind = "crate"
            if nm == "PU_Health":
                kind = "wrench"
            elif nm == "I_Special":
                kind = "shield"
            elif nm == "Q_GasCan":
                kind = "special"
            elif nm == "Q_Bomb":
                kind = "crate"
            pickup_spawns.append({
                "name": nm,
                "kind": kind,
                "x": round(wx, 2),
                "y": round(gy, 2),
                "z": round(wz, 2),
                "yaw": round(yaw, 3),
            })
        elif obj["name"] in ("Observatory", "Theatre", "ServiceStation", "Meteor_Ant", "Burger", "Rocket") and obj["name"] not in landmarks:
            landmarks[obj["name"]] = {"x": round(wx, 2), "y": round(gy, 2), "z": round(wz, 2)}

    # Compact quantized heightfield (int16 cm relative to y=0 -> ~48 KB JSON or compact flat array)
    ys_world = -(lvl["h_grid"] - frame.h_ref) * HEIGHT_SCALE
    h_cm = np.round(ys_world * 100.0).astype(int).ravel().tolist()

    # Palette colors from COLS chunk
    def hex_col(idx: int, fallback: str) -> str:
        if idx < len(lvl["cols"]):
            r, g, b, _ = lvl["cols"][idx]
            return f"#{r:02x}{g:02x}{b:02x}"
        return fallback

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
        "colliders": colliders,
        "assets": {
            "ps1": {
                "terrain": f"assets/arenas/{slug}/terrain_ps1.glb",
                "roads": f"assets/arenas/{slug}/roads_ps1.glb",
                "props": f"assets/arenas/{slug}/props_ps1.glb",
                "sky": f"assets/arenas/{slug}/sky_ps1.png",
                "total_tris": t_ps1_meta["tris"] + r_ps1_meta["tris"],
                "total_size": t_ps1_meta["file_size"] + r_ps1_meta["file_size"] + p_ps1_meta["file_size"],
            },
            "hd": {
                "terrain": f"assets/arenas/{slug}/terrain_hd.glb",
                "roads": f"assets/arenas/{slug}/roads_hd.glb",
                "props": f"assets/arenas/{slug}/props_hd.glb",
                "sky": f"assets/arenas/{slug}/sky_hd.png",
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
    print(f"  Spawns   : {len(spawns)} | Landmarks: {list(landmarks.keys())} | Colliders: {len(colliders)}")
    print(f"  Web Dir  : {web_dir}")


if __name__ == "__main__":
    main()
