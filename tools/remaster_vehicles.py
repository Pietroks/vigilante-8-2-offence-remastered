#!/usr/bin/env python3
"""
Vigilante 8: 2nd Offense (PS1 / SLUS_008.68) — Complete Vehicle Extractor & HD Remaster Pipeline.

Fixes all PS1 XOBF assembly quirks across all 18 vehicles:
  - Emits root-node meshes (fixes Dakota Stunt Cycle invisible motorcycle chassis)
  - Masks part.id & 0x07FF (restores Goliath Halftrack treads, Palomino XIII hover pods,
    Grubb Dual Loader jets, and Vertigo taillight glows)
  - Prevents nested 0x8000 suspension sockets from spawning duplicate wheels
  - Supports 6-wheel sockets 0x8000..0x8005 (Livingston Truck, Blue Burro Bus, Grubb Dual Loader)
  - Decodes type 0x0B textured Gouraud faces (Goliath treads & hover jets)
  - Converts overlapping type 0x0C/0x1C specular clearcoat passes into glossy PBR metadata on the
    underlying textured triangles (eliminating Z-fighting grey overlays on Thunderbolt, Excelsior,
    Palomino, Vertigo, Chrono Stinger, Marathon, El Guerrero, etc.)
  - Tags PS1 additive glow faces (semi=True, abr=1) via glTF material extras for true AdditiveBlending

Exports TWO sets of self-contained .glb assets for every vehicle (Stock Lv.1 + Hotrod Lv.2):
  1) PS1 Original (authentic geometry + raw TIM textures) -> web/public/assets/vehicles/ps1/
  2) Remaster HD (4x edge-aware HD upscaled textures + procedural Tangent Normal Maps +
     Metallic/Roughness PBR maps + crease-preserving PN-Triangle curved subdivision)
     -> web/public/assets/vehicles/hd/

Usage:
    python tools/remaster_vehicles.py
"""

from __future__ import annotations

import argparse
import collections
import copy
import io
import json
import math
import re
import struct
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from optimize_glb import optimize_glb_bytes, read_glb

ROOT = Path(__file__).resolve().parents[1] / 'extracted'
OUT_WEB_BASE = Path(__file__).resolve().parents[1] / 'web' / 'public' / 'assets' / 'vehicles'
OUT_RAW_TEX = Path(__file__).resolve().parents[1] / 'assets_extracted' / 'vehicles'
OUT_HD_TEX = Path(__file__).resolve().parents[1] / 'assets_remastered' / 'vehicles'
AI_OVERRIDE_DIR = Path(__file__).resolve().parents[1] / 'assets_remastered' / 'ai_overrides'

# Verified from SLUS_008.68 @ 0x8006B044
FACE_SIZES = [12, 32, 20, 32, 12, 24, 12, 24, 16, 28, 12, 28, 24, 24, 0, 24]
WORLD_SCALE = 1.0 / 16384.0
WHEEL_SOCKETS = (0x8000, 0x8001, 0x8002, 0x8003, 0x8004, 0x8005)


# ---------------------------------------------------------------------------
# 1. Luxoflux TIM LZSS Decompressor (verified from SLUS_008.68 @ 0x80021064)
# ---------------------------------------------------------------------------
def decompress_lux_lzss(comp: bytes, expected_len: int) -> bytes:
    ring = bytearray(2048)
    out = bytearray()
    s0 = 0
    i = 0
    s3 = 0x100
    n = len(comp)
    while len(out) < expected_len:
        if s3 & 0x100:
            if i >= n:
                break
            s3 = (comp[i] << 24) | 1
            i += 1
        if s3 & 0x80000000:
            if i >= n:
                break
            b = comp[i]
            i += 1
            ring[s0 & 0x7FF] = b
            s0 += 1
            out.append(b)
        else:
            if i + 1 >= n:
                break
            tok = comp[i] | (comp[i + 1] << 8)
            i += 2
            a0 = tok >> 5
            count = (tok & 0x1F) + 2
            for k in range(count):
                if len(out) >= expected_len:
                    break
                b = ring[(a0 + k) & 0x7FF]
                ring[s0 & 0x7FF] = b
                s0 += 1
                out.append(b)
        s3 = (s3 << 1) & 0xFFFFFFFF
    if len(out) < expected_len:
        out.extend(bytes(expected_len - len(out)))
    return bytes(out)


def bgr555_to_rgba(c: int) -> tuple[int, int, int, int]:
    if c == 0:
        return (0, 0, 0, 0)
    r = ((c >> 0) & 0x1F) * 255 // 31
    g = ((c >> 5) & 0x1F) * 255 // 31
    b = ((c >> 10) & 0x1F) * 255 // 31
    return (r, g, b, 255)


def decode_tim(raw: bytes) -> Image.Image:
    magic, flags = struct.unpack_from("<II", raw, 0)
    if magic != 0x10:
        raise ValueError(f"Invalid TIM magic: 0x{magic:08X}")
    bpp = flags & 0x3
    has_clut = bool(flags & 0x8)
    compressed = bool(flags & 0x10)

    pos = 8
    palette: list[tuple[int, int, int, int]] = []
    if has_clut:
        clut_bnum, _cx, _cy, cw, ch = struct.unpack_from("<IHHHH", raw, pos)
        for ci in range(cw * ch):
            palette.append(bgr555_to_rgba(struct.unpack_from("<H", raw, pos + 12 + ci * 2)[0]))
        pos += clut_bnum

    px_bnum, _px, _py, pw, ph = struct.unpack_from("<IHHHH", raw, pos)
    expected_len = pw * 2 * ph
    px_payload = raw[pos + 12 : pos + px_bnum]
    px_bytes = decompress_lux_lzss(px_payload, expected_len) if compressed else px_payload[:expected_len]

    if bpp == 0:
        width = pw * 4
        rgba = bytearray(width * ph * 4)
        idx_out = 0
        plen = len(palette)
        for byte in px_bytes:
            c0 = palette[byte & 0xF] if (byte & 0xF) < plen else (255, 0, 255, 255)
            c1 = palette[(byte >> 4) & 0xF] if ((byte >> 4) & 0xF) < plen else (255, 0, 255, 255)
            rgba[idx_out : idx_out + 4] = bytes(c0)
            rgba[idx_out + 4 : idx_out + 8] = bytes(c1)
            idx_out += 8
        return Image.frombytes("RGBA", (width, ph), bytes(rgba))

    if bpp == 1:
        width = pw * 2
        rgba = bytearray(width * ph * 4)
        idx_out = 0
        plen = len(palette)
        for byte in px_bytes:
            c = palette[byte] if byte < plen else (255, 0, 255, 255)
            rgba[idx_out : idx_out + 4] = bytes(c)
            idx_out += 4
        return Image.frombytes("RGBA", (width, ph), bytes(rgba))

    if bpp == 2:
        width = pw
        rgba = bytearray(width * ph * 4)
        idx_out = 0
        for pi in range(width * ph):
            rgba[idx_out : idx_out + 4] = bytes(bgr555_to_rgba(struct.unpack_from("<H", px_bytes, pi * 2)[0]))
            idx_out += 4
        return Image.frombytes("RGBA", (width, ph), bytes(rgba))

    raise ValueError(f"Unsupported TIM bpp: {bpp}")


# ---------------------------------------------------------------------------
# 2. HD Texture Upscaling (4x Edge-Aware + Alpha Bleed) & Procedural PBR Maps
# ---------------------------------------------------------------------------
def bleed_alpha_rgb(arr: np.ndarray, iterations: int = 3) -> np.ndarray:
    """Dilate RGB values from opaque pixels into transparent pixels to prevent black halo fringes."""
    out = arr.copy()
    mask = out[:, :, 3] > 0
    if mask.all() or not mask.any():
        return out
    rgb = out[:, :, :3].astype(np.float32)
    valid = mask.copy()
    for _ in range(iterations):
        # 4-neighbor average into invalid pixels
        acc = np.zeros_like(rgb)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            shifted_v = np.roll(np.roll(valid, dy, axis=0), dx, axis=1)
            shifted_c = np.roll(np.roll(rgb, dy, axis=0), dx, axis=1)
            # Zero out wrap-around edge
            if dy == -1: shifted_v[-1, :] = False
            elif dy == 1: shifted_v[0, :] = False
            if dx == -1: shifted_v[:, -1] = False
            elif dx == 1: shifted_v[:, 0] = False
            acc += shifted_c * shifted_v[:, :, None]
            cnt += shifted_v
        fill = (~valid) & (cnt > 0)
        if not fill.any():
            break
        rgb[fill] = acc[fill] / cnt[fill, None]
        valid[fill] = True
    out[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    return out


def upscale_texture_hd(img: Image.Image, scale: int = 4, max_dim: int = 512) -> Image.Image:
    """
    Multi-stage HD texture upscaler tailored for PS1 low-res textures:
      - Alpha color-bleed padding prevents dark outline halos around grilles/wheels
      - Stage 1: 2x Lanczos + edge-enhancing contrast restoration
      - Stage 2: target Lanczos (capped by max_dim) + fine micro-detail sharpen
      - Clean alpha reconstruction preserves crisp transparent cutouts
    """
    arr = np.array(img.convert("RGBA"), dtype=np.uint8)
    has_alpha = bool((arr[:, :, 3] < 255).any())

    if has_alpha:
        padded = bleed_alpha_rgb(arr, iterations=4)
        rgb_img = Image.fromarray(padded[:, :, :3])
        a_img = Image.fromarray(arr[:, :, 3])
    else:
        rgb_img = Image.fromarray(arr[:, :, :3])
        a_img = None

    w, h = img.size
    tw = max(w * scale, 8)
    th = max(h * scale, 8)
    long_edge = max(tw, th)
    if long_edge > max_dim:
        f = max_dim / float(long_edge)
        tw = max(int(round(tw * f)), 8)
        th = max(int(round(th * f)), 8)

    if scale >= 4 and max(w * 2, h * 2) < max(tw, th):
        s1_w, s1_h = max(w * 2, 4), max(h * 2, 4)
        up1 = rgb_img.resize((s1_w, s1_h), Image.Resampling.LANCZOS)
        up1 = up1.filter(ImageFilter.UnsharpMask(radius=1.0, percent=135, threshold=2))
    else:
        up1 = rgb_img

    up2 = up1.resize((tw, th), Image.Resampling.LANCZOS)
    up2 = up2.filter(ImageFilter.UnsharpMask(radius=0.85, percent=105, threshold=2))

    rgb_hd = np.array(up2, dtype=np.float32)

    # Subtle vibrance boost (+9% on colorful paint while keeping neutrals clean)
    lum = (0.299 * rgb_hd[:, :, 0] + 0.587 * rgb_hd[:, :, 1] + 0.114 * rgb_hd[:, :, 2])[:, :, None]
    rgb_hd = np.clip(lum + (rgb_hd - lum) * 1.09, 0, 255).astype(np.uint8)

    if a_img is not None:
        a_up = np.array(a_img.resize((tw, th), Image.Resampling.BICUBIC), dtype=np.float32)
        a_sharp = np.clip((a_up - 127.5) * 2.35 + 127.5, 0, 255).astype(np.uint8)
        out = np.dstack([rgb_hd, a_sharp])
    else:
        out = np.dstack([rgb_hd, np.full((th, tw), 255, dtype=np.uint8)])

    return Image.fromarray(out)


def load_ai_override_texture(
    ai_path: Path,
    native_ref: Image.Image,
    max_dim: int = 768,
    max_pixels: int = 512 * 512,
    native_regions: list | None = None,
    lock_native_structure: bool = False,
) -> Image.Image:
    """
    Load an AI-remastered photorealistic albedo texture and lock it cleanly to the native
    PS1 UV aspect ratio and exact original alpha cutout mask (zero dark halos!).
    """
    ref_arr = np.array(native_ref.convert("RGBA"), dtype=np.uint8)
    has_alpha = bool((ref_arr[:, :, 3] < 255).any())
    rw, rh = native_ref.size

    # Preserve exact native aspect ratio: wide 4:1 panels get up to 768px wide, squares cap at 512x512
    scale_dim = max_dim / float(max(rw, rh))
    scale_area = math.sqrt(max_pixels / float(max(rw * rh, 1)))
    scale = min(scale_dim, scale_area)
    tw = max(int(round(rw * scale)), 16)
    th = max(int(round(rh * scale)), 16)

    ai_rgb = Image.open(ai_path).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
    ai_rgb = ai_rgb.filter(ImageFilter.UnsharpMask(radius=0.7, percent=70, threshold=2))
    rgb_arr = np.array(ai_rgb, dtype=np.uint8)
    if lock_native_structure:
        # Transfer fine surface detail only. The original supplies every large
        # shape, color, stripe and part outline, so generated hardware/lettering
        # cannot redefine the UV drawing. Limit the residual to avoid halos.
        source = np.array(native_ref.convert('RGB').resize((tw, th), Image.Resampling.LANCZOS), dtype=np.float32)
        smooth = np.array(ai_rgb.filter(ImageFilter.GaussianBlur(max(1, tw / rw))), dtype=np.float32)
        detail = np.clip(rgb_arr.astype(np.float32) - smooth, -12, 12) * .45
        rgb_arr = np.clip(source + detail, 0, 255).astype(np.uint8)
    # Printed identity is source data, not something a generative restoration
    # may rewrite. Restore selected labels/emblems from the best native twin.
    if native_regions:
        source_rgb = np.array(native_ref.convert('RGB').resize((tw, th), Image.Resampling.LANCZOS))
        for region in native_regions:
            u0, v0, u1, v1 = region['rect']
            if not 0 <= u0 < u1 <= 1 or not 0 <= v0 < v1 <= 1:
                raise ValueError('Native identity region must be a normalized UV rectangle')
            x0, x1, y0, y1 = round(u0 * tw), round(u1 * tw), round(v0 * th), round(v1 * th)
            feather = float(region.get('feather_fraction', 0))
            if not 0 <= feather < .5:
                raise ValueError('Native identity feather must be between zero and 0.5')
            if feather > 0:
                height, width = y1 - y0, x1 - x0
                yy, xx = np.mgrid[:height, :width]
                edge = np.minimum(np.minimum(xx, width - 1 - xx), np.minimum(yy, height - 1 - yy))
                weight = np.clip(edge / max(1, min(width, height) * feather), 0, 1)[..., None]
                area = rgb_arr[y0:y1, x0:x1]
                rgb_arr[y0:y1, x0:x1] = np.round(source_rgb[y0:y1, x0:x1] * weight + area * (1 - weight)).astype(np.uint8)
            else:
                rgb_arr[y0:y1, x0:x1] = source_rgb[y0:y1, x0:x1]

    if has_alpha:
        a_img = Image.fromarray(ref_arr[:, :, 3])
        a_up = np.array(a_img.resize((tw, th), Image.Resampling.BICUBIC), dtype=np.float32)
        a_sharp = np.clip((a_up - 127.5) * 2.4 + 127.5, 0, 255).astype(np.uint8)
        rgba = np.dstack([rgb_arr, a_sharp])
        # Bleed opaque AI colors slightly across transparent borders for clean mipmapping
        rgba = bleed_alpha_rgb(rgba, iterations=4)
        return Image.fromarray(rgba)
    else:
        rgba = np.dstack([rgb_arr, np.full((th, tw), 255, dtype=np.uint8)])
        return Image.fromarray(rgba)


def _pad_right_to_match_shell_uv(cimg: Image.Image, simg: Image.Image, pad_w: int) -> Image.Image:
    """
    Replicate Luxoflux's 4px PS1 TIM right-edge padding on a 2x-larger native texture so
    normalized UVs from SHELL/VEHICLES.EXP map pixel-for-pixel with zero horizontal stretch.
    """
    if pad_w <= 0:
        return cimg
    c_arr = np.array(cimg.convert("RGBA"), dtype=np.uint8)
    s_arr = np.array(simg.convert("RGBA"), dtype=np.uint8)
    ch, cw, _ = c_arr.shape
    # If SHELL's right padding columns are transparent, pad transparently; else replicate edge color
    shell_pad_cols = max(pad_w // 2, 1)
    if (s_arr[:, -shell_pad_cols:, 3] == 0).all():
        pad_block = np.zeros((ch, pad_w, 4), dtype=np.uint8)
    else:
        pad_block = np.repeat(c_arr[:, -1:, :], pad_w, axis=1)
    return Image.fromarray(np.concatenate([c_arr, pad_block], axis=1))


def match_native_highres_textures(
    shell_textures: list[Image.Image],
    cand_pools: list[tuple[str, list[Image.Image]]],
) -> tuple[list[Image.Image], list[str]]:
    """
    Match low-resolution SHELL/VEHICLES.EXP menu thumbnails against their true 4x-pixel
    native in-game twins inside SHARED/COMMON.EXP and SHARED/HOTRODS.EXP.

    Handles Luxoflux's exact PS1 4bpp 4-pixel right-padding quirk: when a native texture width
    is 4 mod 8 (e.g. 52, 68, 100, 188), halving yields an odd multiple of 2 (26, 34, 50, 94)
    which Luxoflux right-padded by +2px in SHELL (28, 36, 52, 96). We match against the true
    unpadded sub-rect AND pad the native texture by the exact 2x right-margin so normalized UVs
    stay 100% locked with zero horizontal drift!
    """
    upgraded: list[Image.Image] = []
    sources: list[str] = []

    pool_items: list[tuple[str, int, Image.Image, int, int]] = []
    for tag, imgs in cand_pools:
        for ci, cimg in enumerate(imgs):
            pool_items.append((tag, ci, cimg, cimg.size[0], cimg.size[1]))

    for si, simg in enumerate(shell_textures):
        rw, rh = simg.size
        s_arr = np.array(simg.convert("RGBA"), dtype=np.float32) / 255.0
        s_ar = rw / max(rh, 1)
        narrow = rw <= 8 or rh <= 8

        best_mse = 1e9
        best_img: Image.Image | None = None
        best_src = "shell"
        best_pad_w = 0

        for tag, ci, cimg, cw, ch in pool_items:
            if cw * ch <= rw * rh:
                continue

            # Mode A: Exact PS1 4px TIM right-padding match (cw // 2 is 1..3 px narrower than rw, ch ~ 2*rh)
            unpad_w = cw // 2
            if 4 <= unpad_w < rw and (rw - unpad_w) <= 3 and abs(ch - rh * 2) <= 2:
                c_small = (
                    np.array(cimg.resize((unpad_w, rh), Image.Resampling.LANCZOS).convert("RGBA"), dtype=np.float32)
                    / 255.0
                )
                s_sub = s_arr[:, :unpad_w, :]
                diff_rgb = s_sub[:, :, :3] - c_small[:, :, :3]
                diff_a = s_sub[:, :, 3] - c_small[:, :, 3]
                mse_pad = float(np.mean(diff_rgb * diff_rgb) + 0.5 * np.mean(diff_a * diff_a))
                if mse_pad < best_mse:
                    best_mse = mse_pad
                    best_img = cimg
                    best_src = f"{tag}[{ci}]+pad"
                    best_pad_w = rw * 2 - cw

            # Mode B: Standard aspect-matched full-frame comparison
            c_ar = cw / max(ch, 1)
            ar_ratio = c_ar / max(s_ar, 1e-4)
            if narrow:
                if not (0.40 <= ar_ratio <= 2.50):
                    continue
            else:
                if not (0.76 <= ar_ratio <= 1.32):
                    continue

            c_small = np.array(cimg.resize((rw, rh), Image.Resampling.LANCZOS).convert("RGBA"), dtype=np.float32) / 255.0
            diff_rgb = s_arr[:, :, :3] - c_small[:, :, :3]
            diff_a = s_arr[:, :, 3] - c_small[:, :, 3]
            mse = float(np.mean(diff_rgb * diff_rgb) + 0.5 * np.mean(diff_a * diff_a))
            if mse < best_mse:
                best_mse = mse
                best_img = cimg
                best_src = f"{tag}[{ci}]"
                best_pad_w = 0

        thresh = 0.045 if narrow else 0.032
        if best_img is not None and best_mse < thresh:
            final_img = _pad_right_to_match_shell_uv(best_img, simg, best_pad_w) if best_pad_w > 0 else best_img
            upgraded.append(final_img)
            sources.append(best_src)
        else:
            upgraded.append(simg)
            sources.append("shell")

    return upgraded, sources


def generate_pbr_maps(
    hd_img: Image.Image,
    is_wheel: bool = False,
    clearcoat: bool = False,
    chrome: bool = False,
    is_ai: bool = False,
    surface_profile: dict | None = None,
) -> tuple[Image.Image, Image.Image]:
    """
    Generate procedural Tangent-Space Normal Map and glTF MetallicRoughness Map (G=rough, B=metal)
    from an HD/AI albedo texture, enhanced with deterministic high-frequency physical micro-grain.
    """
    arr = np.array(hd_img.convert("RGBA"), dtype=np.float32) / 255.0
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    h_px, w_px = lum.shape

    # Compute HSV-like chroma/saturation
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    sat = np.where(cmax > 1e-4, (cmax - cmin) / np.maximum(cmax, 1e-4), 0.0)

    # 1) Multi-scale Tangent-Space Normal Map via padded Sobel gradients
    h_pil = Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8))
    h_med = np.array(h_pil.filter(ImageFilter.GaussianBlur(radius=1.2 if is_ai else 1.0)), dtype=np.float32) / 255.0
    h_fine = np.array(h_pil.filter(ImageFilter.GaussianBlur(radius=0.35)), dtype=np.float32) / 255.0
    height = (0.55 * h_med + 0.45 * h_fine) if is_ai else (0.65 * h_med + 0.35 * h_fine)

    hp = np.pad(height, 1, mode="edge")
    dx = (
        (hp[0:-2, 2:] + 2.0 * hp[1:-1, 2:] + hp[2:, 2:])
        - (hp[0:-2, 0:-2] + 2.0 * hp[1:-1, 0:-2] + hp[2:, 0:-2])
    ) * 0.25
    dy = (
        (hp[2:, 0:-2] + 2.0 * hp[2:, 1:-1] + hp[2:, 2:])
        - (hp[0:-2, 0:-2] + 2.0 * hp[0:-2, 1:-1] + hp[0:-2, 2:])
    ) * 0.25

    # 2) Metallic-Roughness Map (glTF convention: R=AO/unused, G=Roughness, B=Metallic)
    grad_mag = np.sqrt(dx * dx + dy * dy)
    crevice = np.clip(grad_mag * 2.6 + np.clip(0.22 - lum, 0.0, 0.22) * 2.0, 0.0, 1.0)

    # Detect warm brown/orange rust/mud pixels so rust stays matte while clean paint/chrome gleams!
    is_rust_or_mud = np.clip((r - b) * 2.6, 0.0, 1.0) * np.clip(0.68 - lum, 0.0, 1.0) * 1.6
    is_rust_or_mud = np.clip(is_rust_or_mud, 0.0, 1.0)

    if is_wheel:
        # Bright neutral pixels = polished alloy/chrome rim; dark pixels = matte rubber tire!
        is_rim = np.clip((lum - 0.30) * 3.2, 0.0, 1.0) * np.clip(1.0 - sat * 2.2, 0.0, 1.0)
        metallic = 0.02 + 0.86 * is_rim
        roughness = 0.88 - 0.64 * is_rim + 0.08 * crevice
    elif chrome:
        metallic = np.full_like(lum, 0.92)
        roughness = np.clip(0.14 + 0.22 * crevice, 0.10, 0.52)
    elif clearcoat:
        # Glossy automotive paint (with Three.js MeshPhysicalMaterial clearcoat on top!)
        is_trim = np.clip((lum - 0.56) * 2.6, 0.0, 1.0) * np.clip(1.0 - sat * 2.5, 0.0, 1.0)
        metallic = 0.24 + 0.60 * is_trim - 0.16 * crevice - 0.18 * is_rust_or_mud
        roughness = 0.26 + 0.32 * crevice + 0.42 * is_rust_or_mud - 0.10 * is_trim
    else:
        # Standard painted metal / industrial / rust / fabric
        is_metal_hl = np.clip((lum - 0.44) * 2.3, 0.0, 1.0) * np.clip(1.0 - sat * 2.0, 0.0, 1.0)
        metallic = 0.12 + 0.68 * is_metal_hl * (1.0 - 0.7 * is_rust_or_mud)
        roughness = 0.56 - 0.30 * is_metal_hl + 0.22 * crevice + 0.26 * is_rust_or_mud

    # 3) Deterministic high-frequency micro-surface grain (tangible close-up rubber/metal/rust texture!)
    seed = int((w_px * 73856093 ^ h_px * 19349663 ^ int(float(lum.mean()) * 100000)) & 0xFFFFFFFF)
    rng = np.random.default_rng(seed)
    grain_x = rng.standard_normal((h_px, w_px), dtype=np.float32)
    grain_y = rng.standard_normal((h_px, w_px), dtype=np.float32)
    grain_r = rng.standard_normal((h_px, w_px), dtype=np.float32)

    # Rougher surfaces (rubber, mud, rust, raw iron) receive stronger micro-normal grain; smooth paint stays sleek
    rough_weight = np.clip((roughness - 0.22) * 1.35, 0.0, 1.0)
    micro_amp = (0.045 if is_wheel else 0.032) * rough_weight

    strength = 2.85 if is_wheel else (2.15 if is_ai else (1.65 if clearcoat else 2.20))
    rough_grain = 0.022 * (0.4 + rough_weight)
    if surface_profile:
        # Explicit surface identity replaces brightness-based guessing. White
        # enamel is a dielectric; its printed decals must not become embossing.
        roles = {
            'paint': (0.0, 0.34, 0.12, 0.002, 0.004),
            'weathered_paint': (0.0, 0.65, 0.24, 0.004, 0.008),
            'steel': (0.88, 0.46, 1.1, 0.008, 0.008),
            'chrome': (0.94, 0.22, 0.28, 0.003, 0.004),
            'rubber': (0.0, 0.88, 0.35, 0.012, 0.008),
            'glass': (0.0, 0.16, 0.08, 0.001, 0.002),
        }
        role = surface_profile.get('role')
        if role not in roles:
            raise ValueError(f'Unknown surface role: {role}')
        metallic, roughness, strength, micro_amp, rough_grain = [
            np.full_like(lum, value) for value in roles[role]]
        for region in surface_profile.get('regions', []):
            values = roles[region['role']]
            u0, v0, u1, v1 = region['rect']
            if not 0 <= u0 < u1 <= 1 or not 0 <= v0 < v1 <= 1:
                raise ValueError('Surface region must be a normalized UV rectangle')
            area = (slice(round(v0 * h_px), round(v1 * h_px)), slice(round(u0 * w_px), round(u1 * w_px)))
            for field, value in zip((metallic, roughness, strength, micro_amp, rough_grain), values):
                field[area] = value
    nx = -dx * strength + grain_x * micro_amp
    ny = -dy * strength + grain_y * micro_amp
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
    normal_img = Image.fromarray(n_rgb)

    ao = np.clip(1.0 - 0.30 * crevice, 0.55, 1.0)
    metallic = np.clip(metallic, 0.0, 0.95)
    roughness = np.clip(roughness + grain_r * rough_grain, 0.12, 0.96)

    mr_rgb = np.stack(
        [
            (ao * 255.0).astype(np.uint8),
            (roughness * 255.0).astype(np.uint8),
            (metallic * 255.0).astype(np.uint8),
        ],
        axis=-1,
    )
    mr_img = Image.fromarray(mr_rgb)
    return normal_img, mr_img


# ---------------------------------------------------------------------------
# 3. XOBF + ANM Parser (ALL 16 face types + ANM texture flipbooks + clearcoat merge)
# ---------------------------------------------------------------------------
def extract_xobf_entries(exp_path: Path) -> list[tuple[bytes, bytes | None]]:
    """Extract (BIN_payload, ANM_payload_or_None) for every FORM:XOBF inside an .EXP file."""
    raw = exp_path.read_bytes()
    out: list[tuple[bytes, bytes | None]] = []
    pos = 0
    while True:
        idx = raw.find(b"XOBF", pos)
        if idx < 0:
            break
        if idx < 8 or raw[idx - 8 : idx - 4] != b"FORM":
            pos = idx + 4
            continue
        fsize = struct.unpack_from(">I", raw, idx - 4)[0]
        end = min(idx - 4 + fsize, len(raw))
        p = idx + 4
        bin_d = None
        anm_d = None
        while p + 8 <= end:
            tag = raw[p : p + 4]
            sz = struct.unpack_from(">I", raw, p + 4)[0]
            payload = raw[p + 8 : p + 8 + sz]
            if tag == b"BIN ":
                bin_d = payload
            elif tag == b"ANM ":
                anm_d = payload
            p += 8 + sz + (sz & 1)
        if bin_d is not None:
            out.append((bin_d, anm_d))
        pos = end + (fsize & 1)
    return out


def extract_xobf_bins(exp_path: Path) -> list[bytes]:
    return [b for b, _ in extract_xobf_entries(exp_path)]


def parse_anm_textures(anm_data: bytes | None, num_parts: int) -> dict[int, dict[int, list[int]]]:
    """
    Parse Luxoflux ANM chunk for SET_ANIM_TEXTURE (opcode 0x0010) keyframes per part index.
    Returns: { part_index: { slot_id: [tex_id_frame0, tex_id_frame1, ...] } }
    """
    if not anm_data or len(anm_data) < 8:
        return {}
    result: dict[int, dict[int, list[int]]] = {}
    for pi in range(num_parts):
        hdr_off = (pi + 1) * 4
        if hdr_off + 4 > len(anm_data):
            break
        toff = struct.unpack_from("<I", anm_data, hdr_off)[0]
        if toff == 0 or toff + 8 > len(anm_data):
            continue
        k = toff
        slots: dict[int, list[int]] = {}
        while k + 4 <= len(anm_data):
            _ft, op = struct.unpack_from("<HH", anm_data, k)
            if op >= 0x8000:
                break
            if op == 0x10 and k + 8 <= len(anm_data):
                slot, tid = struct.unpack_from("<HH", anm_data, k + 4)
                slots.setdefault(slot & 0x7FFF, []).append(tid)
                k += 8
            else:
                break
        if slots:
            # Strip trailing loop-duplicate frame (e.g. [3, 4, 5, 3] -> [3, 4, 5])
            cleaned = {}
            for s, frames in slots.items():
                if len(frames) > 1 and frames[-1] == frames[0]:
                    frames = frames[:-1]
                cleaned[s] = frames
            result[pi] = cleaned
    return result


def parse_xobf(bin_data: bytes, anm_data: bytes | None = None) -> dict:
    num_meshes, off_meshes, num_cols, off_cols, num_tex, off_tex, num_parts, flags = struct.unpack_from(
        "<8I", bin_data, 0
    )

    parts = []
    for pi in range(num_parts):
        pid, cidx, x, y, z, rx, ry, rz, extra, nxt, chd = struct.unpack_from(
            "<Hhiiihhhhhh", bin_data, 0x1C + pi * 28
        )
        parts.append(
            {
                "index": pi,
                "id": pid,
                "cidx": cidx,
                "pos": (x, y, z),
                "rot": (rx, ry, rz),
                "extra": extra & 0xFFFF,
                "next": nxt,
                "child": chd,
            }
        )

    tex_offs = struct.unpack_from(f"<{num_tex + 1}I", bin_data, off_tex)
    textures = [decode_tim(bin_data[off_tex + tex_offs[ti] : off_tex + tex_offs[ti + 1]]) for ti in range(num_tex)]

    mesh_offs = struct.unpack_from(f"<{num_meshes + 1}I", bin_data, off_meshes)
    meshes = []

    def ps1_col(r: int, g: int, b: int) -> tuple[float, float, float]:
        return (min(r / 128.0, 1.0), min(g / 128.0, 1.0), min(b / 128.0, 1.0))

    for mi in range(num_meshes):
        m = bin_data[off_meshes + mesh_offs[mi] : off_meshes + mesh_offs[mi + 1]]
        nv, ov, nn, on, nf, of, sh, hi, rad = struct.unpack_from("<6IBBH", m, 0)
        shift = 16 - sh

        # Proper 180-deg Z rotation (-x, -y, z) preserves right-handedness (det=+1)
        # so all vehicle decals, numbers ("3", "13", "THE END IS NEAR"), sidecars, and
        # steering wheels appear un-mirrored!
        verts = []
        for vi in range(nv):
            vx, vy, vz, _ = struct.unpack_from("<hhhh", m, ov + vi * 8)
            verts.append((-(vx << shift) * WORLD_SCALE, -(vy << shift) * WORLD_SCALE, (vz << shift) * WORLD_SCALE))

        norms = []
        for ni in range(nn):
            nx, ny, nz, _ = struct.unpack_from("<hhhh", m, on + ni * 8)
            fx, fy, fz = -float(nx), -float(ny), float(nz)
            ln = math.sqrt(fx * fx + fy * fy + fz * fz)
            norms.append((fx / ln, fy / ln, fz / ln) if ln > 1e-6 else (0.0, 1.0, 0.0))

        # Pass 1: parse all faces, separating base faces from type 0x0C env-map/clearcoat overlays
        base_faces = []
        base_tri_index: dict[tuple[int, int, int], list[int]] = collections.defaultdict(list)
        env_faces = []

        fp = of
        for _fi in range(nf):
            r0, g0, b0, cmd = m[fp], m[fp + 1], m[fp + 2], m[fp + 3]
            ft = cmd & 0x0F
            semi = bool(cmd & 0x10)
            double_sided = bool(cmd & 0x40)
            v0, v1, v2 = struct.unpack_from("<HHH", m, fp + 4)

            if ft == 0xA:
                cnt = struct.unpack_from("<H", m, fp + 10)[0]
                fp += 12 + cnt * 8
                continue

            fsz = FACE_SIZES[ft]
            c0 = ps1_col(r0, g0, b0)
            c1 = c0
            c2 = c0

            face_norms = None
            if ft in (4, 5, 7):
                n0 = struct.unpack_from("<H", m, fp + 10)[0]
                if n0 < len(norms):
                    face_norms = (norms[n0], norms[n0], norms[n0])
            elif ft in (8, 9, 11, 12):
                n0, n1, n2 = struct.unpack_from("<HHH", m, fp + 10)
                if n0 < len(norms) and n1 < len(norms) and n2 < len(norms):
                    face_norms = (norms[n0], norms[n1], norms[n2])

            if ft in (1, 3):
                c1 = ps1_col(m[fp + 24], m[fp + 25], m[fp + 26])
                c2 = ps1_col(m[fp + 28], m[fp + 29], m[fp + 30])
            elif ft == 2:
                c1 = ps1_col(m[fp + 12], m[fp + 13], m[fp + 14])
                c2 = ps1_col(m[fp + 16], m[fp + 17], m[fp + 18])

            tex_id = None
            abr = 0
            raw_uvs = None
            is_anim_slot = ft == 0x0B

            # Include type 0x0B (11) as animated textured Gouraud (same 28B layout as type 0x09!)
            if ft in (1, 3, 5, 7, 9, 11, 13, 15):
                uoff = 16 if ft in (9, 11) else 12
                u0, v0t = m[fp + uoff], m[fp + uoff + 1]
                u1, v1t = m[fp + uoff + 4], m[fp + uoff + 5]
                u2, v2t = m[fp + uoff + 8], m[fp + uoff + 9]
                tword = struct.unpack_from("<H", m, fp + uoff + 10)[0]
                tid = tword & 0x3FFF
                abr = (tword >> 14) & 3
                tex_id = tid
                raw_uvs = ((u0, v0t), (u1, v1t), (u2, v2t))

            face_rec = {
                "type": ft,
                "verts": (v0, v1, v2),
                "norms": face_norms,
                "colors": (c0, c1, c2),
                "tex_id": tex_id,
                "raw_uvs": raw_uvs,
                "is_anim_slot": is_anim_slot,
                "semi": semi,
                "abr": abr,
                "chrome": False,
                "clearcoat": False,
                "double_sided": double_sided,
                "raw_rgb": (r0, g0, b0),
            }

            if ft == 0xC:
                tword = struct.unpack_from("<H", m, fp + 16)[0]
                face_rec["env_tid"] = tword & 0x3FFF
                face_rec["abr"] = (tword >> 14) & 3
                env_faces.append(face_rec)
            else:
                tri_key = tuple(sorted((v0, v1, v2)))
                base_tri_index[tri_key].append(len(base_faces))
                base_faces.append(face_rec)

            fp += fsz

        # Pass 2: merge overlapping 0x1C clearcoat onto base triangles,
        # while KEEPING 0x0C (0x3FFF) reflective glass panes behind alpha-cutout window frames!
        for ef in env_faces:
            tri_key = tuple(sorted(ef["verts"]))
            is_clearcoat_pass = ef["semi"]  # cmd == 0x1C (0x7FFE additive clearcoat pass)
            if is_clearcoat_pass and tri_key in base_tri_index:
                # Promote underlying base triangle(s) to glossy clear-coat paint (zero Z-fighting!)
                for b_idx in base_tri_index[tri_key]:
                    base_faces[b_idx]["clearcoat"] = True
            else:
                # Either standalone reflective chrome/glass OR 0x0C glass pane behind alpha-cutout window frame!
                rr, gg, bb = ef["raw_rgb"]
                behind_frame = (not is_clearcoat_pass) and (tri_key in base_tri_index)
                if behind_frame:
                    # Tinted automotive glass pane recessed slightly behind the window frame/grille
                    cr = min(max(rr / 128.0 * 0.95, 0.16), 0.58)
                    cg = min(max(gg / 128.0 * 0.98, 0.18), 0.62)
                    cb = min(max(bb / 128.0 * 1.08, 0.22), 0.72)
                    ef["glass_recess"] = True
                else:
                    lift = 1.28 if ef["env_tid"] == 0x3FFF else 1.45
                    cr = min(max(rr / 128.0 * lift, 0.24), 0.82)
                    cg = min(max(gg / 128.0 * lift, 0.24), 0.82)
                    cb = min(max(bb / 128.0 * lift, 0.28), 0.86)
                    ef["glass_recess"] = False
                ef["colors"] = ((cr, cg, cb), (cr, cg, cb), (cr, cg, cb))
                ef["chrome"] = True
                ef["semi"] = False
                ef["abr"] = 0
                base_faces.append(ef)

        meshes.append({"verts": verts, "norms": norms, "faces": base_faces, "sh": sh, "hi": hi, "rad": rad})

    anim_textures = parse_anm_textures(anm_data, num_parts)
    return {"parts": parts, "meshes": meshes, "textures": textures, "anim_textures": anim_textures}


# ---------------------------------------------------------------------------
# 4. 3D Transform & Crease-Preserving PN-Triangle Curved Subdivision
# ---------------------------------------------------------------------------
def mat4_identity() -> list[float]:
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat4_mul(a: list[float], b: list[float]) -> list[float]:
    out = [0.0] * 16
    for r in range(4):
        for c in range(4):
            out[r * 4 + c] = (
                a[r * 4 + 0] * b[0 * 4 + c]
                + a[r * 4 + 1] * b[1 * 4 + c]
                + a[r * 4 + 2] * b[2 * 4 + c]
                + a[r * 4 + 3] * b[3 * 4 + c]
            )
    return out


def mat4_from_ps1_trs(pos: tuple[int, int, int], rot: tuple[int, int, int]) -> list[float]:
    """Proper 180-deg Z rotation (-x, -y, z) preserves right-handedness (det=+1)."""
    tx = -pos[0] * WORLD_SCALE
    ty = -pos[1] * WORLD_SCALE
    tz = pos[2] * WORLD_SCALE

    # Conjugate of RotMatrixYXZ under Q = diag(-1, -1, 1): Rx(-a), Ry(-a), Rz(+a)
    ax = -(rot[0] * (2.0 * math.pi / 4096.0))
    ay = -(rot[1] * (2.0 * math.pi / 4096.0))
    az = +(rot[2] * (2.0 * math.pi / 4096.0))

    cx, sx = math.cos(ax), math.sin(ax)
    cy, sy = math.cos(ay), math.sin(ay)
    cz, sz = math.cos(az), math.sin(az)

    rx_m = [1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1]
    ry_m = [cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1]
    rz_m = [cz, -sz, 0, 0, sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

    r = mat4_mul(mat4_mul(ry_m, rx_m), rz_m)
    r[3], r[7], r[11] = tx, ty, tz
    return r


def transform_point(m: list[float], p: tuple[float, float, float]) -> tuple[float, float, float]:
    x, y, z = p
    return (
        m[0] * x + m[1] * y + m[2] * z + m[3],
        m[4] * x + m[5] * y + m[6] * z + m[7],
        m[8] * x + m[9] * y + m[10] * z + m[11],
    )


def transform_dir(m: list[float], d: tuple[float, float, float]) -> tuple[float, float, float]:
    x, y, z = d
    nx = m[0] * x + m[1] * y + m[2] * z
    ny = m[4] * x + m[5] * y + m[6] * z
    nz = m[8] * x + m[9] * y + m[10] * z
    ln = math.sqrt(nx * nx + ny * ny + nz * nz)
    return (nx / ln, ny / ln, nz / ln) if ln > 1e-6 else (0.0, 1.0, 0.0)


def compute_face_normal(
    p0: tuple[float, float, float], p1: tuple[float, float, float], p2: tuple[float, float, float]
) -> tuple[float, float, float]:
    e1 = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
    e2 = (p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])
    cx = e1[1] * e2[2] - e1[2] * e2[1]
    cy = e1[2] * e2[0] - e1[0] * e2[2]
    cz = e1[0] * e2[1] - e1[1] * e2[0]
    ln = math.sqrt(cx * cx + cy * cy + cz * cz)
    return (cx / ln, cy / ln, cz / ln) if ln > 1e-8 else (0.0, 1.0, 0.0)


def v_norm(v: tuple[float, float, float]) -> tuple[float, float, float]:
    ln = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (v[0] / ln, v[1] / ln, v[2] / ln) if ln > 1e-8 else (0.0, 1.0, 0.0)


def subdivide_buckets_pn(
    buckets: dict[int, dict],
    levels: int = 1,
    crease_deg: float = 52.0,
    curvature_weight: float = 0.14,
    flat_materials: set[int] | None = None,
) -> dict[int, dict]:
    """
    Crack-free, crease-preserving curved PN-Triangle / Hermite edge subdivision across all
    material buckets of an assembly simultaneously.

    - Welds vertices by quantized 3D position so seams between different materials/sub-meshes
      stay 100% watertight with zero cracks.
    - Preserves sharp edges (> crease_deg) so truck cabs, windows, and bumpers stay crisp.
    - Curves smooth edges (<= crease_deg) outward along welded vertex normals so PS1 octagon
      wheels become perfectly round and fenders/hoods become sleek & smooth!
    """
    cos_thresh = math.cos(math.radians(crease_deg))

    cur_buckets = buckets
    for _lvl in range(levels):
        # 1) Build welded vertex table & edge adjacency across ALL material buckets
        def qkey(p: tuple[float, float, float]) -> tuple[int, int, int]:
            return (round(p[0] * 2000.0), round(p[1] * 2000.0), round(p[2] * 2000.0))

        # Accumulate smooth vertex normals & edge face-normals
        v_norm_acc: dict[tuple[int, int, int], list[float]] = collections.defaultdict(lambda: [0.0, 0.0, 0.0])
        edge_fnorms: dict[tuple[tuple[int, int, int], tuple[int, int, int]], list[tuple[float, float, float]]] = (
            collections.defaultdict(list)
        )

        flat_edges = set()
        for material_index, bkt in cur_buckets.items():
            pos = bkt["pos"]
            nrm = bkt["nrm"]
            ntris = len(pos) // 3
            for t in range(ntris):
                p0, p1, p2 = pos[t * 3], pos[t * 3 + 1], pos[t * 3 + 2]
                fn = compute_face_normal(p0, p1, p2)
                k0, k1, k2 = qkey(p0), qkey(p1), qkey(p2)

                # Weight smooth normal by original PS1 normal if aligned with geometric normal
                for k, orig_n in ((k0, nrm[t * 3]), (k1, nrm[t * 3 + 1]), (k2, nrm[t * 3 + 2])):
                    acc = v_norm_acc[k]
                    acc[0] += orig_n[0]
                    acc[1] += orig_n[1]
                    acc[2] += orig_n[2]

                for ka, kb in ((k0, k1), (k1, k2), (k2, k0)):
                    ek = (ka, kb) if ka <= kb else (kb, ka)
                    edge_fnorms[ek].append(fn)
                    if material_index in (flat_materials or ()):
                        flat_edges.add(ek)

        smooth_vnorm = {k: v_norm((v[0], v[1], v[2])) for k, v in v_norm_acc.items()}

        # Determine which edges are smooth (curved) vs sharp (linear)
        smooth_edges: set[tuple[tuple[int, int, int], tuple[int, int, int]]] = set()
        for ek, fns in edge_fnorms.items():
            if len(fns) >= 2 and ek not in flat_edges:
                # Check minimum dot product among incident face normals
                n_ref = fns[0]
                is_smooth = all(
                    (n_ref[0] * n[0] + n_ref[1] * n[1] + n_ref[2] * n[2]) >= cos_thresh for n in fns[1:]
                )
                if is_smooth:
                    smooth_edges.add(ek)

        # Cache edge midpoints so shared edges always produce bit-identical 3D positions
        edge_mid_cache: dict[tuple[tuple[int, int, int], tuple[int, int, int]], tuple[float, float, float]] = {}

        def get_edge_mid(
            pa: tuple[float, float, float],
            pb: tuple[float, float, float],
            ka: tuple[int, int, int],
            kb: tuple[int, int, int],
        ) -> tuple[float, float, float]:
            ek = (ka, kb) if ka <= kb else (kb, ka)
            cached = edge_mid_cache.get(ek)
            if cached is not None:
                return cached

            mx = 0.5 * (pa[0] + pb[0])
            my = 0.5 * (pa[1] + pb[1])
            mz = 0.5 * (pa[2] + pb[2])

            if ek in smooth_edges:
                na = smooth_vnorm[ka]
                nb = smooth_vnorm[kb]
                # Ensure na and nb point generally in same hemisphere
                if (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]) > 0.25:
                    dx, dy, dz = pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]
                    da = dx * na[0] + dy * na[1] + dz * na[2]
                    db = dx * nb[0] + dy * nb[1] + dz * nb[2]
                    # Cubic Hermite / PN curved offset outward along smooth normals
                    ox = curvature_weight * (db * nb[0] - da * na[0])
                    oy = curvature_weight * (db * nb[1] - da * na[1])
                    oz = curvature_weight * (db * nb[2] - da * na[2])
                    # Safety clamp: never displace midpoint by more than 22% of edge length
                    elen = math.sqrt(dx * dx + dy * dy + dz * dz)
                    olen = math.sqrt(ox * ox + oy * oy + oz * oz)
                    max_o = elen * 0.22
                    if olen > max_o and olen > 1e-8:
                        s = max_o / olen
                        ox, oy, oz = ox * s, oy * s, oz * s
                    mx += ox
                    my += oy
                    mz += oz

            res = (mx, my, mz)
            edge_mid_cache[ek] = res
            return res

        # 2) Emit 4 sub-triangles per input triangle
        next_buckets: dict[int, dict] = {}
        for mat_idx, bkt in cur_buckets.items():
            pos = bkt["pos"]
            nrm = bkt["nrm"]
            col = bkt["col"]
            uv = bkt["uv"]
            has_uv = bkt["has_uv"]
            ntris = len(pos) // 3

            npos, nnrm, ncol, nuv = [], [], [], []
            for t in range(ntris):
                i0, i1, i2 = t * 3, t * 3 + 1, t * 3 + 2
                p0, p1, p2 = pos[i0], pos[i1], pos[i2]
                n0, n1, n2 = nrm[i0], nrm[i1], nrm[i2]
                c0, c1, c2 = col[i0], col[i1], col[i2]
                k0, k1, k2 = qkey(p0), qkey(p1), qkey(p2)

                m01 = get_edge_mid(p0, p1, k0, k1)
                m12 = get_edge_mid(p1, p2, k1, k2)
                m20 = get_edge_mid(p2, p0, k2, k0)

                nm01 = v_norm((n0[0] + n1[0], n0[1] + n1[1], n0[2] + n1[2]))
                nm12 = v_norm((n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]))
                nm20 = v_norm((n2[0] + n0[0], n2[1] + n0[1], n2[2] + n0[2]))

                cm01 = (0.5 * (c0[0] + c1[0]), 0.5 * (c0[1] + c1[1]), 0.5 * (c0[2] + c1[2]))
                cm12 = (0.5 * (c1[0] + c2[0]), 0.5 * (c1[1] + c2[1]), 0.5 * (c1[2] + c2[2]))
                cm20 = (0.5 * (c2[0] + c0[0]), 0.5 * (c2[1] + c0[1]), 0.5 * (c2[2] + c0[2]))

                # 4 sub-triangles preserving CCW winding
                npos.extend((p0, m01, m20,  m01, p1, m12,  m20, m12, p2,  m01, m12, m20))
                nnrm.extend((n0, nm01, nm20,  nm01, n1, nm12,  nm20, nm12, n2,  nm01, nm12, nm20))
                ncol.extend((c0, cm01, cm20,  cm01, c1, cm12,  cm20, cm12, c2,  cm01, cm12, cm20))

                if has_uv:
                    u0, u1, u2 = uv[i0], uv[i1], uv[i2]
                    um01 = (0.5 * (u0[0] + u1[0]), 0.5 * (u0[1] + u1[1]))
                    um12 = (0.5 * (u1[0] + u2[0]), 0.5 * (u1[1] + u2[1]))
                    um20 = (0.5 * (u2[0] + u0[0]), 0.5 * (u2[1] + u0[1]))
                    nuv.extend((u0, um01, um20,  um01, u1, um12,  um20, um12, u2,  um01, um12, um20))

            next_buckets[mat_idx] = {"pos": npos, "nrm": nnrm, "col": ncol, "uv": nuv, "has_uv": has_uv}
        cur_buckets = next_buckets

    return cur_buckets


# ---------------------------------------------------------------------------
# 5. glTF 2.0 (.glb) Builder (supports Normal Maps, MetallicRoughness Maps, Additive Extras)
# ---------------------------------------------------------------------------
class GlbBuilder:
    def __init__(self, hd_mode: bool = False, surface_profiles: dict | None = None) -> None:
        self.hd_mode = hd_mode
        self.surface_profiles = surface_profiles or {}
        self.bin_chunks = bytearray()
        self.buffer_views: list[dict] = []
        self.accessors: list[dict] = []
        self.images: list[dict] = []
        self.textures: list[dict] = []
        self.materials: list[dict] = []
        self.meshes: list[dict] = []
        self.nodes: list[dict] = []
        self._tex_cache: dict[tuple, int] = {}
        self._mat_cache: dict[tuple, int] = {}

    def _append_bytes(self, data: bytes, target: int | None = None) -> int:
        pad = (-len(self.bin_chunks)) & 3
        if pad:
            self.bin_chunks.extend(b"\x00" * pad)
        offset = len(self.bin_chunks)
        self.bin_chunks.extend(data)
        bv: dict = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        idx = len(self.buffer_views)
        self.buffer_views.append(bv)
        return idx

    def add_png_texture(self, key: tuple, img: Image.Image) -> int:
        if key in self._tex_cache:
            return self._tex_cache[key]
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        bv = self._append_bytes(buf.getvalue())
        img_idx = len(self.images)
        self.images.append({"bufferView": bv, "mimeType": "image/png"})
        tex_idx = len(self.textures)
        self.textures.append({"sampler": 0, "source": img_idx})
        self._tex_cache[key] = tex_idx
        return tex_idx

    def get_material(
        self,
        tex_key: tuple[str, int] | None,
        tex_bundle: dict | None,
        chrome: bool,
        clearcoat: bool,
        semi: bool,
        abr: int,
        is_wheel: bool,
        is_glass: bool = False,
    ) -> int:
        mkey = (tex_key, chrome, clearcoat, semi, abr, is_wheel, is_glass)
        if mkey in self._mat_cache:
            return self._mat_cache[mkey]

        is_additive = semi and abr == 1
        alpha_factor = 0.55 if (semi and abr == 0) else 1.0

        if self.hd_mode:
            if is_glass:
                metal, rough = 0.16, 0.05
            elif chrome:
                metal, rough = 0.92, 0.14
            elif clearcoat:
                metal, rough = 1.0, 1.0  # driven by metallicRoughnessTexture if textured
            elif tex_bundle is not None:
                metal, rough = 1.0, 1.0  # driven by metallicRoughnessTexture
            else:
                metal, rough = 0.25, 0.45
        else:
            metal = 0.85 if chrome else (0.35 if clearcoat else 0.12)
            rough = 0.18 if chrome else (0.28 if clearcoat else 0.68)

        pbr: dict = {
            "baseColorFactor": [1.0, 1.0, 1.0, alpha_factor],
            "metallicFactor": metal,
            "roughnessFactor": rough,
        }
        mat: dict = {"pbrMetallicRoughness": pbr, "doubleSided": True}

        if tex_key is not None and tex_bundle is not None:
            albedo_img = tex_bundle["albedo"]
            t_idx = self.add_png_texture(("albedo", *tex_key), albedo_img)
            pbr["baseColorTexture"] = {"index": t_idx}

            if self.hd_mode and not is_additive:
                # Attach Procedural Normal Map + MetallicRoughness PBR Map!
                role = "wheel" if is_wheel else ("clearcoat" if clearcoat else "std")
                n_img, mr_img = tex_bundle["pbr"][role]
                n_idx = self.add_png_texture(("normal", role, *tex_key), n_img)
                mr_idx = self.add_png_texture(("mr", role, *tex_key), mr_img)
                mat["normalTexture"] = {"index": n_idx, "scale": 0.95 if is_wheel else 0.72}
                pbr["metallicRoughnessTexture"] = {"index": mr_idx}
                pbr["metallicFactor"] = 1.0
                pbr["roughnessFactor"] = 1.0

            alpha_ext = albedo_img.getchannel("A").getextrema()
            if alpha_ext[0] < 255 and not semi:
                mat["alphaMode"] = "MASK"
                mat["alphaCutoff"] = 0.45

        extras: dict = {}
        if semi:
            mat["alphaMode"] = "BLEND"
            if is_additive:
                mat["emissiveFactor"] = [0.45, 0.55, 0.7]
                extras["ps1Blend"] = "additive"
        if clearcoat:
            extras["clearcoat"] = True
        if is_glass and self.hd_mode:
            extras["isGlass"] = True
        if is_wheel and self.hd_mode:
            extras["isWheel"] = True
        if self.hd_mode:
            appearance = (tex_bundle or {}).get('surface_profile', {}).get('appearance')
            if is_glass:
                appearance = self.surface_profiles.get('glass', appearance)
            elif is_wheel and self.surface_profiles.get('wheel'):
                appearance = self.surface_profiles['wheel']
            elif tex_bundle is None:
                kind = 'wheel_untextured' if is_wheel else 'chrome_untextured' if chrome else 'untextured'
                appearance = self.surface_profiles.get(kind, appearance)
            if appearance:
                extras['remasterSurface'] = appearance
        if extras:
            mat["extras"] = extras

        mat_idx = len(self.materials)
        self.materials.append(mat)
        self._mat_cache[mkey] = mat_idx
        return mat_idx

    def add_mesh_node(
        self, name: str, grouped_tris: dict[int, dict], translation: tuple[float, float, float] = (0, 0, 0)
    ) -> int | None:
        primitives = []
        for mat_idx, bucket in grouped_tris.items():
            pos_list = bucket["pos"]
            if not pos_list:
                continue
            nrm_list = bucket["nrm"]
            col_list = bucket["col"]
            uv_list = bucket["uv"]
            has_uv = bucket["has_uv"]
            count = len(pos_list)

            pos_arr = np.asarray(pos_list, dtype="<f4")
            min_p = pos_arr.min(axis=0).tolist()
            max_p = pos_arr.max(axis=0).tolist()
            bv_pos = self._append_bytes(pos_arr.tobytes(), target=34962)
            acc_pos = len(self.accessors)
            self.accessors.append(
                {
                    "bufferView": bv_pos,
                    "componentType": 5126,
                    "count": count,
                    "type": "VEC3",
                    "min": min_p,
                    "max": max_p,
                }
            )

            nrm_arr = np.asarray(nrm_list, dtype="<f4")
            bv_nrm = self._append_bytes(nrm_arr.tobytes(), target=34962)
            acc_nrm = len(self.accessors)
            self.accessors.append({"bufferView": bv_nrm, "componentType": 5126, "count": count, "type": "VEC3"})

            col_arr = np.asarray(col_list, dtype="<f4")
            bv_col = self._append_bytes(col_arr.tobytes(), target=34962)
            acc_col = len(self.accessors)
            self.accessors.append({"bufferView": bv_col, "componentType": 5126, "count": count, "type": "VEC3"})

            attrs = {"POSITION": acc_pos, "NORMAL": acc_nrm, "COLOR_0": acc_col}

            if has_uv:
                uv_arr = np.asarray(uv_list, dtype="<f4")
                bv_uv = self._append_bytes(uv_arr.tobytes(), target=34962)
                acc_uv = len(self.accessors)
                self.accessors.append({"bufferView": bv_uv, "componentType": 5126, "count": count, "type": "VEC2"})
                attrs["TEXCOORD_0"] = acc_uv

            primitives.append({"attributes": attrs, "material": mat_idx, "mode": 4})

        if not primitives:
            return None

        mesh_idx = len(self.meshes)
        self.meshes.append({"name": name, "primitives": primitives})
        node: dict = {"name": name, "mesh": mesh_idx}
        if translation != (0, 0, 0):
            node["translation"] = list(translation)
        node_idx = len(self.nodes)
        self.nodes.append(node)
        return node_idx

    def add_empty_node(self, name: str, translation: tuple[float, float, float]) -> int:
        node: dict = {"name": name, "translation": [float(translation[0]), float(translation[1]), float(translation[2])]}
        node_idx = len(self.nodes)
        self.nodes.append(node)
        return node_idx

    def save_glb(self, out_path: Path) -> None:
        bin_pad = (-len(self.bin_chunks)) & 3
        if bin_pad:
            self.bin_chunks.extend(b"\x00" * bin_pad)

        gltf = {
            "asset": {"version": "2.0", "generator": "V8-2ndOffense-RemasterPipeline"},
            "scene": 0,
            "scenes": [{"nodes": list(range(len(self.nodes)))}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "samplers": [
                {
                    "magFilter": 9729 if self.hd_mode else 9728,
                    "minFilter": 9987 if self.hd_mode else 9728,
                    "wrapS": 33071,
                    "wrapT": 33071,
                }
            ],
            "textures": self.textures,
            "images": self.images,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": len(self.bin_chunks)}],
        }

        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        json_pad = (-len(json_bytes)) & 3
        if json_pad:
            json_bytes += b" " * json_pad

        total_len = 12 + 8 + len(json_bytes) + 8 + len(self.bin_chunks)
        out = bytearray()
        out.extend(struct.pack("<III", 0x46546C67, 2, total_len))
        out.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        out.extend(json_bytes)
        out.extend(struct.pack("<II", len(self.bin_chunks), 0x004E4942))
        out.extend(self.bin_chunks)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(optimize_glb_bytes(bytes(out)) if self.hd_mode else bytes(out))


# ---------------------------------------------------------------------------
# 6. Vehicle Roster & Fixed Assembly Builder (Dual PS1 + Remaster HD)
# ---------------------------------------------------------------------------
def read_vehicle_roster_from_exe() -> list[dict]:
    exe = (ROOT / "SLUS_008.68").read_bytes()
    code = exe[0x800:]
    base = 0x80010000

    def read_cstr(ram_addr: int) -> str:
        off = ram_addr - base
        end = code.find(b"\x00", off)
        return code[off:end].decode("ascii", "replace")

    roster = []
    for i in range(18):
        _p_short, p_dll, p_driver, p_veh = struct.unpack_from("<4I", code, 0x8006383C - base + i * 16)
        spec_off = 0x80063A80 - base + i * 48
        u = struct.unpack_from("<24H", code, spec_off)
        fw, rw = u[0], u[1]
        # SHELL.DLL file 0x6E78..0x7184 reads four u8 ratings at offset 44+i.
        # They are separate bytes, not u16[22]/u16[23] or physics parameters.
        # Offset 42 is kept separately for the remaster's existing mass mapping.
        #   u[12], u[13] = base / maximum armor-salvage durability.
        #   SLUS 0x8003CC70..0x8003CCAC interpolates by salvage armor percentage;
        #   0x8003C404 writes the resulting HP. These are not Stock/Hotrod variants.
        slug = re.sub(r"[^a-z0-9]+", "_", read_cstr(p_veh).lower()).strip("_")
        roster.append(
            {
                "index": i,
                "slug": slug,
                "name": read_cstr(p_veh),
                "driver": read_cstr(p_driver),
                "dll": read_cstr(p_dll),
                "front_wheel_mesh": fw,
                "rear_wheel_mesh": rw,
                "raw_stats": {
                    "top_speed": code[spec_off + 44],
                    "acceleration": code[spec_off + 45],
                    "armor": code[spec_off + 46],
                    "avoidance": code[spec_off + 47],
                    "mass": u[21],
                    "hp_base": u[12],
                    "hp_armor_max": u[13],
                    "hp_stock": u[12],  # Legacy aliases; kept for older manifests/clients.
                    "hp_upgraded": u[13],
                },
            }
        )
    return roster


def prepare_texture_bundles(
    textures: list[Image.Image],
    hd_mode: bool,
    is_wheel_lib: bool = False,
    native_hd_textures: list[Image.Image] | None = None,
    native_sources: list[str] | None = None,
    ai_override_dir: Path | None = None,
    ai_prefix: str = "tex",
    fallback_ai_override_dir: Path | None = None,
    ai_max_dim: int = 768,
    ai_texture_limits: dict | None = None,
    surface_profiles: dict | None = None,
    native_texture_scale: int = 4,
) -> tuple[list[dict], int]:
    bundles = []
    ai_used = 0
    for ti, img in enumerate(textures):
        if not hd_mode:
            bundles.append({"albedo": img, "pbr": {}, "ai": False})
        else:
            src_img = native_hd_textures[ti] if native_hd_textures is not None else img
            src_tag = native_sources[ti] if native_sources is not None else "shell"
            ai_file = (ai_override_dir / f"{ai_prefix}_{ti:02d}.png") if ai_override_dir is not None else None
            if (ai_file is None or not ai_file.exists()) and fallback_ai_override_dir is not None:
                ai_file = fallback_ai_override_dir / f"{ai_prefix}_{ti:02d}.png"

            if ai_file is not None and ai_file.exists():
                limits = (ai_texture_limits or {}).get(str(ti), {})
                hd_img = load_ai_override_texture(ai_file, src_img,
                    max_dim=min(ai_max_dim, int(limits.get('max_dim', ai_max_dim))),
                    max_pixels=min(512 * 512, int(limits.get('max_pixels', 512 * 512))),
                    native_regions=limits.get('native_regions'),
                    lock_native_structure=bool(limits.get('lock_native_structure', False)))
                is_ai = True
                ai_used += 1
            else:
                # Native 4x twins (COMMON/HOTRODS) are already 2x linear -> upscale 2x more (=4x linear vs SHELL!)
                up_scale = max(1, native_texture_scale // 2) if src_tag != "shell" else native_texture_scale
                hd_img = upscale_texture_hd(src_img, scale=up_scale, max_dim=512)
                is_ai = False

            profile = (surface_profiles or {}).get('textures', {}).get(str(ti))
            if is_wheel_lib:
                pbr = {"wheel": generate_pbr_maps(hd_img, is_wheel=True, is_ai=is_ai)}
            else:
                pbr = {
                    "std": generate_pbr_maps(hd_img, is_wheel=False, clearcoat=False, is_ai=is_ai, surface_profile=profile),
                    "clearcoat": generate_pbr_maps(hd_img, is_wheel=False, clearcoat=True, is_ai=is_ai, surface_profile=profile),
                    "wheel": generate_pbr_maps(hd_img, is_wheel=True, is_ai=is_ai, surface_profile=profile),
                }
            bundle = {"albedo": hd_img, "pbr": pbr, "ai": is_ai}
            if profile:
                bundle['surface_profile'] = profile
            bundles.append(bundle)
    return bundles, ai_used


def emit_mesh_into_buckets(
    builder: GlbBuilder,
    buckets: dict[int, dict],
    xobf: dict,
    tex_bundles: list[dict],
    tex_namespace: str,
    mesh_idx: int,
    world_mat: list[float],
    is_wheel: bool = False,
    anim_slots: dict[int, list[int]] | None = None,
    anim_frame: int = 0,
) -> int:
    if mesh_idx < 0 or mesh_idx >= len(xobf["meshes"]):
        return 0
    mesh = xobf["meshes"][mesh_idx]
    verts = mesh["verts"]
    raw_textures = xobf["textures"]
    tris_added = 0

    for face in mesh["faces"]:
        v0, v1, v2 = face["verts"]
        if v0 >= len(verts) or v1 >= len(verts) or v2 >= len(verts):
            continue
        # Swap (v1, v2) to convert PS1 CW winding into standard glTF outward-facing CCW winding
        p0 = transform_point(world_mat, verts[v0])
        p1 = transform_point(world_mat, verts[v2])
        p2 = transform_point(world_mat, verts[v1])

        if face["norms"] is not None:
            n0 = transform_dir(world_mat, face["norms"][0])
            n1 = transform_dir(world_mat, face["norms"][2])
            n2 = transform_dir(world_mat, face["norms"][1])
        else:
            fn = compute_face_normal(p0, p1, p2)
            n0 = n1 = n2 = fn

        # Recess 0x0C glass panes 6mm inward behind alpha-cutout window frames (zero Z-fighting!)
        if face.get("glass_recess"):
            recess = 0.006
            p0 = (p0[0] - n0[0] * recess, p0[1] - n0[1] * recess, p0[2] - n0[2] * recess)
            p1 = (p1[0] - n1[0] * recess, p1[1] - n1[1] * recess, p1[2] - n1[2] * recess)
            p2 = (p2[0] - n2[0] * recess, p2[1] - n2[1] * recess, p2[2] - n2[2] * recess)

        # Resolve texture ID (handling ANM flipbook slots for type 0x0B & animated 0x0F sprites!)
        tid = face["tex_id"]
        if tid is not None and anim_slots is not None and (face["is_anim_slot"] or face["type"] in (0xD, 0xF)):
            if tid in anim_slots and anim_slots[tid]:
                frames = anim_slots[tid]
                tid = frames[anim_frame % len(frames)]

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

        tex_key = (tex_namespace, tid) if tid is not None else None
        tex_bundle = tex_bundles[tid] if tid is not None else None

        is_glass = bool(face.get("glass_recess")) or (face["chrome"] and face.get("env_tid") == 0x3FFF)
        mat_idx = builder.get_material(
            tex_key=tex_key,
            tex_bundle=tex_bundle,
            chrome=face["chrome"],
            clearcoat=face["clearcoat"],
            semi=face["semi"],
            abr=face["abr"],
            is_wheel=is_wheel,
            is_glass=is_glass,
        )

        bkt = buckets.get(mat_idx)
        if bkt is None:
            bkt = {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": tid is not None}
            buckets[mat_idx] = bkt

        c0, c1, c2 = face["colors"]
        bkt["pos"].extend((p0, p1, p2))
        bkt["nrm"].extend((n0, n1, n2))
        bkt["col"].extend((c0, c2, c1))
        if bkt["has_uv"]:
            if uvs is not None:
                u0, u1, u2 = uvs
                bkt["uv"].extend((u0, u2, u1))
            else:
                bkt["uv"].extend(((0.0, 0.0), (0.0, 0.0), (0.0, 0.0)))
        tris_added += 1

    return tris_added


def _emit_cylinder_tube(
    bkt: dict,
    p_a: tuple[float, float, float],
    p_b: tuple[float, float, float],
    radius: float,
    color: tuple[float, float, float],
    segs: int = 10,
) -> None:
    """Emit a smooth solid 3D steel tube between p_a and p_b into a material bucket."""
    dx, dy, dz = p_b[0] - p_a[0], p_b[1] - p_a[1], p_b[2] - p_a[2]
    ln = math.sqrt(dx * dx + dy * dy + dz * dz)
    if ln < 1e-4:
        return
    ax, ay, az = dx / ln, dy / ln, dz / ln
    # Build orthonormal basis (u, v) perpendicular to axis
    ref = (0.0, 1.0, 0.0) if abs(ay) < 0.85 else (1.0, 0.0, 0.0)
    ux = ay * ref[2] - az * ref[1]
    uy = az * ref[0] - ax * ref[2]
    uz = ax * ref[1] - ay * ref[0]
    ul = math.sqrt(ux * ux + uy * uy + uz * uz)
    ux, uy, uz = ux / ul, uy / ul, uz / ul
    vx = ay * uz - az * uy
    vy = az * ux - ax * uz
    vz = ax * uy - ay * ux

    ring_a, ring_b, norms = [], [], []
    for i in range(segs):
        ang = (2.0 * math.pi * i) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        nx = ca * ux + sa * vx
        ny = ca * uy + sa * vy
        nz = ca * uz + sa * vz
        norms.append((nx, ny, nz))
        ring_a.append((p_a[0] + nx * radius, p_a[1] + ny * radius, p_a[2] + nz * radius))
        ring_b.append((p_b[0] + nx * radius, p_b[1] + ny * radius, p_b[2] + nz * radius))

    for i in range(segs):
        j = (i + 1) % segs
        a0, a1 = ring_a[i], ring_a[j]
        b0, b1 = ring_b[i], ring_b[j]
        n0, n1 = norms[i], norms[j]
        bkt["pos"].extend((a0, b0, b1, a0, b1, a1))
        bkt["nrm"].extend((n0, n0, n1, n0, n1, n1))
        bkt["col"].extend((color, color, color, color, color, color))


def _emit_box(
    bkt: dict,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    color: tuple[float, float, float],
) -> None:
    """Emit an axis-aligned solid box (for chassis frame rails / differential housing)."""
    faces = [
        # (p0, p1, p2, p3, normal)
        ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (0.0, 0.0, 1.0)),
        ((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (0.0, 0.0, -1.0)),
        ((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), (0.0, 1.0, 0.0)),
        ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (0.0, -1.0, 0.0)),
        ((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (1.0, 0.0, 0.0)),
        ((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (-1.0, 0.0, 0.0)),
    ]
    for p0, p1, p2, p3, n in faces:
        bkt["pos"].extend((p0, p1, p2, p0, p2, p3))
        bkt["nrm"].extend((n, n, n, n, n, n))
        bkt["col"].extend((color, color, color, color, color, color))


def add_hd_undercarriage_and_axles(
    builder: GlbBuilder,
    body_buckets: dict[int, dict],
    axle_sockets: dict[int, tuple[float, float, float]],
    body_bounds: tuple[float, float, float, float, float, float],
) -> None:
    """
    Generate realistic Remaster HD axles, differential housings, coilover suspension struts,
    and dark steel ladder frame rails connecting every wheel hub cleanly to the chassis.
    Only applied in HD mode on standard 4/6-wheeled cars/trucks (skipped on bikes & hover cars).
    """
    pairs = []
    for l_id, r_id in ((0x8000, 0x8001), (0x8002, 0x8003), (0x8004, 0x8005)):
        if l_id in axle_sockets and r_id in axle_sockets:
            pl, pr = axle_sockets[l_id], axle_sockets[r_id]
            # Only connect true opposing axle hubs (same Z axis; skips staggered motorcycle+sidecar)
            if abs(pl[2] - pr[2]) < 0.25:
                pairs.append((l_id, pl, pr))
    if not pairs:
        return

    bx0, bx1, by0, by1, bz0, bz1 = body_bounds
    # Dark gunmetal steel material for undercarriage & axles
    mat_steel = builder.get_material(
        tex_key=None, tex_bundle=None, chrome=False, clearcoat=False, semi=False, abr=0, is_wheel=False
    )
    bkt = body_buckets.get(mat_steel)
    if bkt is None:
        bkt = {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": False}
        body_buckets[mat_steel] = bkt

    steel_dark = (0.14, 0.15, 0.17)
    steel_mid = (0.24, 0.25, 0.28)
    strut_col = (0.34, 0.36, 0.40)

    # Compute safe underbody anchor height (embedded slightly inside the lower chassis)
    is_heavy_6w = len(pairs) >= 3
    body_floor_y = by0 + min(0.24 if is_heavy_6w else 0.22, (by1 - by0) * 0.16)
    rail_y_top = body_floor_y + (0.11 if is_heavy_6w else 0.08)
    rail_y_bot = body_floor_y - (0.09 if is_heavy_6w else 0.06)

    axle_r = 0.082 if is_heavy_6w else 0.062
    diff_half = 0.18 if is_heavy_6w else 0.14
    strut_r = 0.058 if is_heavy_6w else 0.048
    arm_r = 0.046 if is_heavy_6w else 0.036
    rail_half_t = 0.095 if is_heavy_6w else 0.07
    shaft_r = 0.058 if is_heavy_6w else 0.045

    z_axles = []
    half_tracks = []
    for l_id, p_l, p_r in pairs:
        mid_x = 0.5 * (p_l[0] + p_r[0])
        mid_y = 0.5 * (p_l[1] + p_r[1])
        mid_z = 0.5 * (p_l[2] + p_r[2])
        z_axles.append(mid_z)
        half_tracks.append(0.5 * abs(p_l[0] - p_r[0]))

        # 1) Solid axle shaft connecting left & right wheel hubs
        _emit_cylinder_tube(bkt, p_l, p_r, radius=axle_r, color=steel_dark, segs=10)

        # 2) Rear/mid differential pumpkin housing
        if l_id in (0x8002, 0x8004):
            _emit_box(
                bkt,
                mid_x - diff_half,
                mid_x + diff_half,
                mid_y - diff_half * 0.92,
                mid_y + diff_half * 0.92,
                mid_z - diff_half,
                mid_z + diff_half,
                steel_mid,
            )

        # 3) Suspension control arms & angled coilover shock struts from each wheel hub up into chassis
        for px, py, pz in (p_l, p_r):
            sign = 1.0 if px >= mid_x else -1.0
            inboard_x = mid_x + sign * max(abs(px - mid_x) * 0.52, 0.28)
            hub_inner = (px - sign * 0.14, py, pz)
            # Upper shock tower inside wheel arch (reaches solidly into the frame rail!)
            tower_top = (inboard_x, max(rail_y_top, py + 0.28), pz)
            _emit_cylinder_tube(bkt, hub_inner, tower_top, radius=strut_r, color=strut_col, segs=8)
            # Lower A-arm connecting hub horizontally to chassis rail
            arm_anchor_f = (inboard_x, max(rail_y_bot, py + 0.06), pz + 0.22)
            arm_anchor_r = (inboard_x, max(rail_y_bot, py + 0.06), pz - 0.22)
            _emit_cylinder_tube(bkt, hub_inner, arm_anchor_f, radius=arm_r, color=steel_dark, segs=6)
            _emit_cylinder_tube(bkt, hub_inner, arm_anchor_r, radius=arm_r, color=steel_dark, segs=6)

    # 4) Twin longitudinal chassis ladder frame rails & central driveshaft between front and rear axles
    if len(z_axles) >= 2:
        z_min, z_max = min(z_axles), max(z_axles)
        rail_half_w = min(min(half_tracks) * 0.56, max((bx1 - bx0) * 0.30, 0.32))
        cx = 0.5 * (bx0 + bx1)
        for sign in (-1.0, 1.0):
            rx = cx + sign * rail_half_w
            _emit_box(bkt, rx - rail_half_t, rx + rail_half_t, rail_y_bot, rail_y_top, z_min - 0.32, z_max + 0.32, steel_dark)
        # Central floor skid pan (thin dark belly plate so light doesn't leak awkwardly through hollow underside)
        _emit_box(
            bkt,
            cx - rail_half_w,
            cx + rail_half_w,
            rail_y_bot + 0.02,
            rail_y_top,
            z_min - 0.18,
            z_max + 0.18,
            (0.09, 0.10, 0.12),
        )
        # Driveshaft running between axles
        avg_axle_y = sum(0.5 * (p_l[1] + p_r[1]) for _, p_l, p_r in pairs) / len(pairs)
        _emit_cylinder_tube(
            bkt, (cx, avg_axle_y + 0.02, z_min), (cx, avg_axle_y + 0.02, z_max), radius=shaft_r, color=steel_mid, segs=8
        )


def _emit_thruster_nozzle_collar(
    builder: GlbBuilder,
    body_buckets: dict[int, dict],
    pos: tuple[float, float, float],
    radius: float = 0.28,
) -> None:
    """Emit a sleek sculpted dark titanium hover-thruster nozzle bell right above the plasma emitter."""
    mat_steel = builder.get_material(
        tex_key=None, tex_bundle=None, chrome=False, clearcoat=False, semi=False, abr=0, is_wheel=False
    )
    bkt = body_buckets.get(mat_steel)
    if bkt is None:
        bkt = {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": False}
        body_buckets[mat_steel] = bkt

    px, py, pz = pos
    segs = 14
    r_top = radius * 0.78
    r_bot = radius * 1.05
    y_top = py + 0.16
    y_bot = py - 0.02
    c_outer = (0.20, 0.22, 0.26)
    c_inner = (0.08, 0.12, 0.16)

    for i in range(segs):
        j = (i + 1) % segs
        a0 = (2.0 * math.pi * i) / segs
        a1 = (2.0 * math.pi * j) / segs
        ca0, sa0 = math.cos(a0), math.sin(a0)
        ca1, sa1 = math.cos(a1), math.sin(a1)
        t0 = (px + ca0 * r_top, y_top, pz + sa0 * r_top)
        t1 = (px + ca1 * r_top, y_top, pz + sa1 * r_top)
        b0 = (px + ca0 * r_bot, y_bot, pz + sa0 * r_bot)
        b1 = (px + ca1 * r_bot, y_bot, pz + sa1 * r_bot)
        n0 = v_norm((ca0, -0.25, sa0))
        n1 = v_norm((ca1, -0.25, sa1))
        bkt["pos"].extend((t0, b0, b1, t0, b1, t1))
        bkt["nrm"].extend((n0, n0, n1, n0, n1, n1))
        bkt["col"].extend((c_outer, c_inner, c_inner, c_outer, c_inner, c_outer))


def _connect_hover_nozzle_mounts(builder, body_buckets, markers):
    """Join front collars to the nearest gold pod surface, never a tall roof post."""
    triangles = []
    for bucket in body_buckets.values():
        for i in range(0, len(bucket['pos']), 3):
            colors = np.asarray(bucket['col'][i:i + 3])
            # Do not mistake an existing dark titanium collar for its gold pod.
            if np.max(colors[:, 0]) < .30 and np.max(colors[:, 1]) < .30 and np.max(colors[:, 2]) < .35:
                continue
            triangles.append(np.asarray(bucket['pos'][i:i + 3], dtype=float))

    def closest(point, a, b, c):
        ab, ac = b - a, c - a
        normal = np.cross(ab, ac)
        norm2 = float(np.dot(normal, normal))
        candidates = []
        if norm2 > 1e-12:
            projected = point - normal * np.dot(point - a, normal) / norm2
            d00, d01, d11 = np.dot(ab, ab), np.dot(ab, ac), np.dot(ac, ac)
            d20, d21 = np.dot(projected - a, ab), np.dot(projected - a, ac)
            denom = d00 * d11 - d01 * d01
            if abs(denom) > 1e-12:
                u, v = (d11 * d20 - d01 * d21) / denom, (d00 * d21 - d01 * d20) / denom
                if u >= -1e-7 and v >= -1e-7 and u + v <= 1 + 1e-7:
                    candidates.append(projected)
        for x, y in [(a, b), (b, c), (c, a)]:
            edge = y - x
            t = np.clip(np.dot(point - x, edge) / max(1e-12, np.dot(edge, edge)), 0, 1)
            candidates.append(x + edge * t)
        return min(candidates, key=lambda q: float(np.dot(q - point, q - point)))

    mounts = []
    for name, (px, py, pz), _radius in markers:
        if pz <= 0:
            continue  # Original rear collars already meet their pods.
        lower = np.array([px, py + .12, pz])
        candidates = []
        for triangle in triangles:
            contact = closest(lower, *triangle)
            distance = float(np.linalg.norm(contact - lower))
            if lower[1] - .01 <= contact[1] <= lower[1] + .45 and .03 < distance <= .45:
                candidates.append((distance, contact))
        if not candidates:
            raise ValueError(f'No nearby pod surface for {name}')
        distance, contact = min(candidates, key=lambda item: item[0])
        upper = contact + (contact - lower) / distance * .025
        material = builder.get_material(tex_key=None, tex_bundle=None, chrome=False,
            clearcoat=False, semi=False, abr=0, is_wheel=False)
        _emit_cylinder_tube(body_buckets[material], tuple(lower), tuple(upper), radius=.075,
                            color=(.20, .22, .26), segs=10)
        mounts.append(dict(name=name, lower=lower.tolist(), upper=upper.tolist(),
                           contact=contact.tolist(), radius=.075))
    return mounts


def _rotate_rest_point(point, pitch):
    x, y, z = point
    c, s = math.cos(pitch), math.sin(pitch)
    return (x, y * c - z * s, y * s + z * c)


def _align_four_wheel_rest_pose(body_buckets, anim_nodes, wheel_nodes):
    """Level the tire contact patches by rigidly pitching the entire assembly.

    Front/rear tires have different radii and source hub heights. Moving only
    hubs or scaling tires would detach axles or alter the original wheel shape.
    """
    clouds = []
    for name, buckets, origin, _shared in wheel_nodes:
        points = np.array([p for b in buckets.values() for p in b['pos']], dtype=float) + origin
        clouds.append((name, points))
    front = np.concatenate([p for name, p in clouds if name.startswith('wheel_f')])
    rear = np.concatenate([p for name, p in clouds if name.startswith('wheel_r')])

    def gap(pitch):
        c, s = math.cos(pitch), math.sin(pitch)
        return float(np.min(front[:, 1] * c - front[:, 2] * s) - np.min(rear[:, 1] * c - rear[:, 2] * s))

    low, high = -.15, .15
    if not gap(low) >= 0 >= gap(high):
        raise ValueError('Cannot align original tire contacts within a safe neutral pitch')
    for _ in range(50):
        middle = (low + high) / 2
        if gap(middle) > 0:
            low = middle
        else:
            high = middle
    pitch = (low + high) / 2
    seen = set()

    def rotate_buckets(buckets):
        if id(buckets) in seen:
            return
        seen.add(id(buckets))
        for bucket in buckets.values():
            for key in ['pos', 'nrm']:
                bucket[key] = [_rotate_rest_point(v, pitch) for v in bucket[key]]

    rotate_buckets(body_buckets)
    for _name, buckets in anim_nodes:
        rotate_buckets(buckets)
    result = []
    for name, buckets, origin, shared in wheel_nodes:
        rotate_buckets(buckets)
        result.append((name, buckets, _rotate_rest_point(origin, pitch), shared))
    return pitch, result


def build_vehicle_variant_glb(
    veh_xobf: dict,
    veh_tex_bundles: list[dict],
    wheels_xobf: dict,
    wheel_tex_bundles: list[dict],
    root_part_idx: int,
    front_wheel_mesh: int,
    rear_wheel_mesh: int,
    out_glb: Path,
    hd_mode: bool = False,
    use_wide_rear: bool = False,
    veh_index: int = -1,
    surface_profiles: dict | None = None,
    preserve_native_geometry: bool = False,
) -> dict:
    parts = veh_xobf["parts"]
    anim_textures = veh_xobf.get("anim_textures", {})
    builder = GlbBuilder(hd_mode=hd_mode, surface_profiles=surface_profiles)
    body_buckets: dict[int, dict] = {}
    wheel_nodes_data: list[tuple[str, dict[int, dict], tuple[float, float, float], bool]] = []
    # Animated flipbook nodes: list of (node_name, buckets_dict)
    anim_nodes_data: list[tuple[str, dict[int, dict]]] = []
    # Volumetric 3D thruster emitter markers (HD mode): list of (name, (x, y, z), radius)
    thruster_markers: list[tuple[str, tuple[float, float, float], float]] = []
    axle_sockets: dict[int, tuple[float, float, float]] = {}

    visited: set[int] = set()

    def is_mesh_part(pid: int) -> bool:
        return (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF

    def is_hover_thruster_sprite(part_idx: int, pid: int, midx: int) -> str | None:
        """
        Detect PS1 flat 2D hover-thruster billboard/cone sprites so Remaster HD can replace them
        with real-time volumetric 3D plasma thruster shaders!
        Returns thruster color theme ("cyan" or "amber") or None.
        """
        if not hd_mode:
            return None
        if midx >= len(veh_xobf["meshes"]):
            return None
        mesh = veh_xobf["meshes"][midx]
        if not mesh["faces"]:
            return None
        all_additive_f = all((f["type"] in (0xD, 0xF)) and f["semi"] for f in mesh["faces"])
        if not all_additive_f or (pid & 0x0800) == 0:
            return None
        # Palomino XIII (6): 4 hover pods (each has a 4-tri cone + 2-tri quad -> spawn 1 cyan thruster per pod!)
        if veh_index == 6:
            return "cyan"
        # Grubb Dual Loader Stock (13): 6 hover jet quads -> spawn 6 fiery industrial amber-cyan rockets!
        if veh_index == 13:
            return "amber"
        return None

    def subtree_blocks_shared_wheel(child_idx: int) -> bool:
        cur = child_idx
        seen_local = set()
        while 0 <= cur < len(parts) and cur not in seen_local:
            seen_local.add(cur)
            cp = parts[cur]
            cpid = cp["id"]
            if is_mesh_part(cpid) or cpid == 0x07FF:
                return True
            cur = cp["next"]
        return False

    seen_palomino_sockets: set[tuple[int, int, int]] = set()
    custom_wheel_groups: dict[tuple[str, int], tuple[dict[int, dict], tuple[float, float, float]]] = {}
    SOCKET_LABELS = {
        0x8000: "wheel_fl",
        0x8001: "wheel_fr",
        0x8002: "wheel_rl",
        0x8003: "wheel_rr",
        0x8004: "wheel_ml",
        0x8005: "wheel_mr",
    }

    def walk_node(
        idx: int,
        parent_mat: list[float],
        follow_siblings: bool,
        under_wheel: bool,
        wheel_origin: tuple[float, float, float] | None = None,
        wheel_socket_info: tuple[str, int] | None = None,
    ) -> None:
        cur = idx
        while 0 <= cur < len(parts) and cur not in visited:
            visited.add(cur)
            p = parts[cur]
            local_m = mat4_from_ps1_trs(p["pos"], p["rot"])
            world_m = mat4_mul(parent_mat, local_m)
            pid = p["id"]

            # 1) Regular or 0x0800-flagged mesh part
            if is_mesh_part(pid):
                midx = pid & 0x07FF
                if midx < len(veh_xobf["meshes"]):
                    thruster_theme = is_hover_thruster_sprite(cur, pid, midx)
                    if thruster_theme is not None:
                        # Replace ugly flat 2D square sprite with a real-time 3D volumetric plasma thruster!
                        if thruster_theme == "cyan" and wheel_origin is not None:
                            # Palomino has 2 sprite meshes per pod (cone + quad); deduplicate to 1 thruster per pod!
                            skey = (round(wheel_origin[0] * 10), round(wheel_origin[1] * 10), round(wheel_origin[2] * 10))
                            if skey not in seen_palomino_sockets:
                                seen_palomino_sockets.add(skey)
                                # Position emitter right at the underside of Palomino's hover pod
                                emit_pos = (wheel_origin[0], wheel_origin[1] + 0.16, wheel_origin[2])
                                thruster_markers.append((f"thruster_cyan_{len(thruster_markers)}", emit_pos, 0.27))
                                _emit_thruster_nozzle_collar(builder, body_buckets, emit_pos, radius=0.27)
                        elif thruster_theme == "amber":
                            # Grubb Dual Loader Stock: 6 thruster pods under the truck bed
                            emit_pos = (world_m[3], world_m[7] + 0.08, world_m[11])
                            thruster_markers.append((f"thruster_amber_{len(thruster_markers)}", emit_pos, 0.36))
                            _emit_thruster_nozzle_collar(builder, body_buckets, emit_pos, radius=0.36)
                    else:
                        part_anim = anim_textures.get(cur)
                        # Multi-frame animated part (Goliath treads [3,4,5], Palomino canopy [14..18], Tsunami [19..23])!
                        max_frames = max((len(v) for v in part_anim.values()), default=1) if part_anim else 1
                        is_centered_wheel = abs(p["pos"][1]) < 500 and abs(p["pos"][2]) < 500

                        if max_frames > 1:
                            anim_kind = "tread" if (veh_index == 16 and (pid & 0x0800)) else "fx"
                            for f_idx in range(max_frames):
                                f_bkt: dict[int, dict] = {}
                                emit_mesh_into_buckets(
                                    builder,
                                    f_bkt,
                                    veh_xobf,
                                    veh_tex_bundles,
                                    "veh",
                                    midx,
                                    world_m,
                                    is_wheel=(anim_kind == "tread"),
                                    anim_slots=part_anim,
                                    anim_frame=f_idx,
                                )
                                anim_nodes_data.append((f"anim_{anim_kind}_p{cur}_f{f_idx}_of_{max_frames}", f_bkt))
                        elif under_wheel and wheel_origin is not None and (pid & 0x0800) == 0 and is_centered_wheel:
                            rel_m = list(world_m)
                            rel_m[3] -= wheel_origin[0]
                            rel_m[7] -= wheel_origin[1]
                            rel_m[11] -= wheel_origin[2]
                            s_key = wheel_socket_info if wheel_socket_info is not None else ("wheel_custom", cur)
                            if s_key not in custom_wheel_groups:
                                custom_wheel_groups[s_key] = ({}, wheel_origin)
                            w_bkt = custom_wheel_groups[s_key][0]
                            emit_mesh_into_buckets(
                                builder,
                                w_bkt,
                                veh_xobf,
                                veh_tex_bundles,
                                "veh",
                                midx,
                                rel_m,
                                is_wheel=True,
                                anim_slots=part_anim,
                            )
                        else:
                            emit_mesh_into_buckets(
                                builder,
                                body_buckets,
                                veh_xobf,
                                veh_tex_bundles,
                                "veh",
                                midx,
                                world_m,
                                is_wheel=False,
                                anim_slots=part_anim,
                            )

            # 2) Top-level wheel socket ONLY
            is_wheel_socket = (pid in WHEEL_SOCKETS) and (not under_wheel)
            next_wheel_origin = wheel_origin
            next_wheel_socket_info = wheel_socket_info
            if is_wheel_socket:
                next_wheel_origin = (world_m[3], world_m[7], world_m[11])
                w_label = SOCKET_LABELS[pid]
                next_wheel_socket_info = (w_label, cur)
                has_empty_blocker = False
                ch_scan = p["child"]
                while 0 <= ch_scan < len(parts):
                    if parts[ch_scan]["id"] == 0x07FF:
                        has_empty_blocker = True
                        break
                    ch_scan = parts[ch_scan]["next"]
                if not has_empty_blocker:
                    axle_sockets[pid] = next_wheel_origin

                if not subtree_blocks_shared_wheel(p["child"]):
                    is_front = pid in (0x8000, 0x8001)
                    is_left = pid in (0x8000, 0x8002, 0x8004)
                    w_idx = front_wheel_mesh if is_front else rear_wheel_mesh
                    if use_wide_rear and (not is_front) and (w_idx + 2) < len(wheels_xobf["meshes"]):
                        w_idx = w_idx + 2
                    if 0 <= w_idx < len(wheels_xobf["meshes"]):
                        w_buckets: dict[int, dict] = {}
                        rot_y = 2048 if is_left else 0
                        w_local = mat4_from_ps1_trs((0, 0, 0), (0, rot_y, 0))
                        emit_mesh_into_buckets(
                            builder, w_buckets, wheels_xobf, wheel_tex_bundles, "wheel", w_idx, w_local, is_wheel=True
                        )
                        wheel_nodes_data.append((f"{w_label}_{cur}", w_buckets, next_wheel_origin, True))

            if p["child"] >= 0:
                walk_node(
                    p["child"],
                    world_m,
                    follow_siblings=True,
                    under_wheel=(under_wheel or is_wheel_socket),
                    wheel_origin=next_wheel_origin,
                    wheel_socket_info=next_wheel_socket_info,
                )

            if not follow_siblings:
                break
            cur = p["next"]

    root_p = parts[root_part_idx]
    root_mat = mat4_identity()
    visited.add(root_part_idx)
    if is_mesh_part(root_p["id"]):
        root_midx = root_p["id"] & 0x07FF
        if root_midx < len(veh_xobf["meshes"]):
            emit_mesh_into_buckets(
                builder,
                body_buckets,
                veh_xobf,
                veh_tex_bundles,
                "veh",
                root_midx,
                root_mat,
                is_wheel=False,
                anim_slots=anim_textures.get(root_part_idx),
            )

    if root_p["child"] >= 0:
        walk_node(root_p["child"], root_mat, follow_siblings=True, under_wheel=False)

    # Flush merged custom wheels (preserving exact PS1 FL/FR/RL/RR/ML/MR socket labels for steering!)
    for (w_label, scur), (w_bkt, w_origin) in custom_wheel_groups.items():
        if w_bkt:
            wheel_nodes_data.append((f"{w_label}_{scur}", w_bkt, w_origin, False))

    geometry_features = None
    far_body = None
    detail_source = None
    if hd_mode and veh_index == 7:
        from guerrero_geometry import rebuild_windows
        geometry_features = {'windows': rebuild_windows(builder, body_buckets)}
        detail_source = copy.deepcopy(body_buckets)
        far_body = subdivide_buckets_pn(copy.deepcopy(body_buckets), levels=1, crease_deg=52., curvature_weight=.14)

    # Apply Crease-Preserving PN-Triangle Curved Subdivision in HD Remaster mode!
    if hd_mode and not preserve_native_geometry:
        body_buckets = subdivide_buckets_pn(body_buckets, levels=2 if veh_index == 7 else 1,
            crease_deg=70.0 if veh_index == 7 else 52.0, curvature_weight=0.20 if veh_index == 7 else 0.14,
            flat_materials={mi for key,mi in builder._mat_cache.items() if key[0] in [('veh',8),('veh',24)]}
                if veh_index == 7 else None)
        if veh_index == 7:
            from guerrero_geometry import crown_roof, add_native_details
            crown_roof(builder, body_buckets)
            geometry_features.update(add_native_details(builder, body_buckets, _emit_cylinder_tube, detail_source))

        b_xs, b_ys, b_zs = [], [], []
        for bkt in body_buckets.values():
            for px, py, pz in bkt["pos"]:
                b_xs.append(px); b_ys.append(py); b_zs.append(pz)
        if b_xs and axle_sockets:
            add_hd_undercarriage_and_axles(
                builder,
                body_buckets,
                axle_sockets,
                (min(b_xs), max(b_xs), min(b_ys), max(b_ys), min(b_zs), max(b_zs)),
            )
            if far_body is not None:
                add_hd_undercarriage_and_axles(builder, far_body, axle_sockets,
                    (min(b_xs), max(b_xs), min(b_ys), max(b_ys), min(b_zs), max(b_zs)))

        # Subdivide animated nodes (e.g. Goliath tank treads & Palomino energy dome) cleanly too!
        anim_nodes_data = [
            (aname, subdivide_buckets_pn(abkt, levels=1, crease_deg=52.0, curvature_weight=0.13))
            for aname, abkt in anim_nodes_data
        ]

        new_wheel_nodes = []
        for wname, wbkt, wpos, is_shared in wheel_nodes_data:
            if veh_index == 7:
                from guerrero_geometry import rounded_wheel
                wbkt_hd = rounded_wheel(builder, wbkt)
            else:
                wbkt_hd = subdivide_buckets_pn(wbkt, levels=2, crease_deg=56.0, curvature_weight=0.145)
            new_wheel_nodes.append((wname, wbkt_hd, wpos, is_shared))
        wheel_nodes_data = new_wheel_nodes

    # Fit necks against the FINAL curved pod surfaces, not the coarse triangles:
    # PN curvature can otherwise leave the front collars detached after export.
    nozzle_mounts = _connect_hover_nozzle_mounts(builder, body_buckets, thruster_markers) if hd_mode and veh_index == 6 else []

    if far_body is not None:
        anim_nodes_data.append(('lod_far_chassis', far_body))
    neutral_pitch = None
    if hd_mode and veh_index == 7:
        neutral_pitch, wheel_nodes_data = _align_four_wheel_rest_pose(body_buckets, anim_nodes_data, wheel_nodes_data)

    # Ground vehicle at Y = 0 (or hover +0.52m if volumetric thrusters are active in HD!) and center X / Z
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    body_tris = 0
    wheel_tris = 0

    def scan_bounds(buckets: dict[int, dict], offset: tuple[float, float, float] = (0, 0, 0), count_tris: bool = True) -> int:
        nonlocal min_x, max_x, min_y, max_y, min_z, max_z
        ox, oy, oz = offset
        tris = 0
        for bkt in buckets.values():
            if count_tris:
                tris += len(bkt["pos"]) // 3
            for px, py, pz in bkt["pos"]:
                x, y, z = px + ox, py + oy, pz + oz
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y
                if z < min_z: min_z = z
                if z > max_z: max_z = z
        return tris

    body_tris = scan_bounds(body_buckets)
    for aname, abkt in anim_nodes_data:
        # Only count frame 0 toward displayed active triangle count (frames 1..N are hidden swap frames)
        body_tris += scan_bounds(abkt, count_tris=("_f0_" in aname))
    for _wname, wbkt, wpos, _ in wheel_nodes_data:
        wheel_tris += scan_bounds(wbkt, wpos)

    if min_y > 1e8:
        min_y = 0.0
    hover_lift = 0.56 if (hd_mode and thruster_markers) else 0.0
    ground_y = -min_y + hover_lift
    cx = 0.5 * (min_x + max_x) if min_x < 1e8 else 0.0
    cz = 0.5 * (min_z + max_z) if min_z < 1e8 else 0.0

    builder.add_mesh_node("chassis", body_buckets, translation=(-cx, ground_y, -cz))
    for aname, abkt in anim_nodes_data:
        builder.add_mesh_node(aname, abkt, translation=(-cx, ground_y, -cz))
    if far_body is not None:
        for node in builder.nodes:
            if node['name'] in ['chassis', 'lod_far_chassis']:
                node['extras'] = {'vehicleLod': {'group': 'body',
                    'distance': 24 if node['name'] == 'lod_far_chassis' else 0}}
    for wname, wbkt, (wx, wy, wz), _ in wheel_nodes_data:
        builder.add_mesh_node(wname, wbkt, translation=(wx - cx, wy + ground_y, wz - cz))
    for tname, (tx, ty, tz), _rad in thruster_markers:
        builder.add_empty_node(tname, translation=(tx - cx, ty + ground_y, tz - cz))

    builder.save_glb(out_glb)
    return {
        "body_tris": body_tris,
        "wheel_tris": wheel_tris,
        "total_tris": body_tris + wheel_tris,
        "shared_wheels": len(wheel_nodes_data),
        "thrusters": len(thruster_markers),
        "dimensions": {
            "width": round(max_x - min_x, 3) if min_x < 1e8 else 0.0,
            "height": round(max_y - min_y + hover_lift, 3) if min_y < 1e8 else 0.0,
            "length": round(max_z - min_z, 3) if min_z < 1e8 else 0.0,
        },
        "file_size": out_glb.stat().st_size,
        **({'geometry_features': geometry_features,
            'lod_far_body_tris': sum(len(b['pos']) // 3 for b in far_body.values())}
           if geometry_features else {}),
        **({'neutral_pose': {'pitch_radians': neutral_pitch, 'chassis_translation': [-cx, ground_y, -cz]}}
           if neutral_pitch is not None else {}),
        **({'thruster_mounts': [dict(m, lower=[m['lower'][0] - cx, m['lower'][1] + ground_y, m['lower'][2] - cz],
                                    upper=[m['upper'][0] - cx, m['upper'][1] + ground_y, m['upper'][2] - cz],
                                    contact=[m['contact'][0] - cx, m['contact'][1] + ground_y, m['contact'][2] - cz])
                               for m in nozzle_mounts]} if nozzle_mounts else {}),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="V8: 2nd Offense Vehicle Extractor & HD Remaster Pipeline")
    parser.add_argument(
        "--only",
        type=int,
        nargs="+",
        default=None,
        help="Rebuild only specific vehicle indices (0..17), preserving existing manifest entries for others.",
    )
    parser.add_argument(
        "--no-native-hd",
        action="store_true",
        help="Disable 4x native in-game texture matching from SHARED/COMMON.EXP and SHARED/HOTRODS.EXP.",
    )
    args = parser.parse_args()
    only_set = set(args.only) if args.only is not None else None
    use_native_hd = not args.no_native_hd

    t0 = time.perf_counter()
    roster = read_vehicle_roster_from_exe()
    xobf_entries = extract_xobf_entries(ROOT / "SHELL/VEHICLES.EXP")
    assert len(xobf_entries) == 19, f"Expected 19 XOBFs, got {len(xobf_entries)}"

    common_entries = extract_xobf_entries(ROOT / "SHARED/COMMON.EXP") if use_native_hd else []
    hotrod_entries = extract_xobf_entries(ROOT / "SHARED/HOTRODS.EXP") if use_native_hd else []

    wheels_xobf = parse_xobf(xobf_entries[18][0], xobf_entries[18][1])
    print(f"Loaded wheel library: {len(wheels_xobf['meshes'])} meshes, {len(wheels_xobf['textures'])} textures")

    # Prepare raw PS1, pure-native HD, and AI-enhanced HD wheel texture bundles
    wheel_bundles_ps1, _ = prepare_texture_bundles(wheels_xobf["textures"], hd_mode=False, is_wheel_lib=True)
    wheel_bundles_hd_native, _ = prepare_texture_bundles(wheels_xobf["textures"], hd_mode=True, is_wheel_lib=True)
    wheel_bundles_hd_ai, wheel_ai_cnt = prepare_texture_bundles(
        wheels_xobf["textures"],
        hd_mode=True,
        is_wheel_lib=True,
        ai_override_dir=AI_OVERRIDE_DIR / "_wheels",
        ai_prefix="wheel",
    )
    if wheel_ai_cnt:
        print(f"  Loaded {wheel_ai_cnt} AI wheel override(s) (applied to vehicles with AI body overrides)")

    # Save HD wheel textures + PBR maps to assets_remastered/_wheels/
    w_hd_dir = OUT_HD_TEX / "_wheels"
    w_hd_dir.mkdir(parents=True, exist_ok=True)
    for ti, bnd in enumerate(wheel_bundles_hd_native):
        bnd["albedo"].save(w_hd_dir / f"wheel_{ti:02d}_albedo_4x.png")
        n_img, mr_img = bnd["pbr"]["wheel"]
        n_img.save(w_hd_dir / f"wheel_{ti:02d}_normal.png")
        mr_img.save(w_hd_dir / f"wheel_{ti:02d}_metalrough.png")

    ps1_dir = OUT_WEB_BASE / "ps1"
    hd_dir = OUT_WEB_BASE / "hd"
    ps1_dir.mkdir(parents=True, exist_ok=True)
    hd_dir.mkdir(parents=True, exist_ok=True)

    # Load existing manifest to preserve untouched entries and weapon hardpoints across rebuilds
    manifest_path = OUT_WEB_BASE / "manifest.json"
    existing_by_idx: dict[int, dict] = {}
    if manifest_path.exists():
        prev = json.loads(manifest_path.read_text(encoding="utf-8"))
        for v in prev.get("vehicles", []):
            existing_by_idx[v["index"]] = v

    manifest_vehicles = []
    for info in roster:
        vi = info["index"]
        slug = info["slug"]
        if only_set is not None and vi not in only_set:
            if vi in existing_by_idx:
                manifest_vehicles.append(existing_by_idx[vi])
            continue

        bin_d, anm_d = xobf_entries[vi]
        veh_xobf = parse_xobf(bin_d, anm_d)
        parts = veh_xobf["parts"]

        # Match 4x native in-game textures from SHARED/COMMON.EXP and SHARED/HOTRODS.EXP!
        native_hd_tex = None
        native_srcs = None
        native_upgraded_cnt = 0
        if use_native_hd and vi < len(common_entries) and vi < len(hotrod_entries):
            com_xobf = parse_xobf(common_entries[vi][0], common_entries[vi][1])
            hot_xobf = parse_xobf(hotrod_entries[vi][0], hotrod_entries[vi][1])
            native_hd_tex, native_srcs = match_native_highres_textures(
                veh_xobf["textures"],
                [("COMMON", com_xobf["textures"]), ("HOTRODS", hot_xobf["textures"])],
            )
            native_upgraded_cnt = sum(1 for s in native_srcs if s != "shell")

        tex_ps1, _ = prepare_texture_bundles(veh_xobf["textures"], hd_mode=False)
        limits_path = AI_OVERRIDE_DIR / f"{vi:02d}_{slug}" / "texture_limits.json"
        texture_limits = json.loads(limits_path.read_text(encoding="utf-8")) if limits_path.is_file() else {}
        profiles_path = AI_OVERRIDE_DIR / f"{vi:02d}_{slug}" / 'surface_profiles.json'
        surface_profiles = json.loads(profiles_path.read_text(encoding='utf-8')) if profiles_path.is_file() else {}
        preserve_native_geometry = vi == 5
        tex_hd, ai_cnt = prepare_texture_bundles(
            veh_xobf["textures"],
            hd_mode=True,
            native_hd_textures=native_hd_tex,
            native_sources=native_srcs,
            ai_override_dir=AI_OVERRIDE_DIR / f"{vi:02d}_{slug}",
            ai_prefix="tex",
            ai_texture_limits=texture_limits,
            surface_profiles=surface_profiles,
            native_texture_scale=8 if (preserve_native_geometry or vi in (4, 6, 7, 8)) else 4,
        )

        # Wheel UVs differ between cars. Local overrides refine this vehicle's
        # original rims without replacing other cars' wheel designs or assets.
        vehicle_wheels_hd = wheel_bundles_hd_native if preserve_native_geometry else wheel_bundles_hd_ai
        vehicle_wheel_dir = AI_OVERRIDE_DIR / f"{vi:02d}_{slug}" / "_wheels"
        if vehicle_wheel_dir.is_dir():
            vehicle_wheels_hd, _ = prepare_texture_bundles(
                wheels_xobf["textures"], hd_mode=True, is_wheel_lib=True,
                ai_override_dir=vehicle_wheel_dir, ai_prefix="wheel",
                fallback_ai_override_dir=AI_OVERRIDE_DIR / "_wheels",
                ai_max_dim=384,
                ai_texture_limits=json.loads((vehicle_wheel_dir / 'texture_limits.json').read_text())
                    if (vehicle_wheel_dir / 'texture_limits.json').is_file() else None,
            )

        # Save HD albedo + normal + metalrough maps for inspection / editing
        v_hd_dir = OUT_HD_TEX / f"{vi:02d}_{slug}"
        v_hd_dir.mkdir(parents=True, exist_ok=True)
        for ti, bnd in enumerate(tex_hd):
            bnd["albedo"].save(v_hd_dir / f"tex_{ti:02d}_albedo_4x.png")
            n_img, mr_img = bnd["pbr"]["clearcoat"]
            n_img.save(v_hd_dir / f"tex_{ti:02d}_normal.png")
            mr_img.save(v_hd_dir / f"tex_{ti:02d}_metalrough.png")

        root0 = 0
        root1 = parts[0]["next"] if parts and parts[0]["next"] >= 0 else -1

        variants_ps1: dict = {}
        variants_hd: dict = {}

        for var_name, root_idx, wide_rear in (
            [("upgraded", root0, True), ("stock", root1, False)] if root1 >= 0 else [("stock", root0, False)]
        ):
            glb_ps1 = ps1_dir / f"{slug}_{var_name}.glb"
            glb_hd = hd_dir / f"{slug}_{var_name}.glb"

            m_ps1 = build_vehicle_variant_glb(
                veh_xobf,
                tex_ps1,
                wheels_xobf,
                wheel_bundles_ps1,
                root_idx,
                info["front_wheel_mesh"],
                info["rear_wheel_mesh"],
                glb_ps1,
                hd_mode=False,
                use_wide_rear=wide_rear,
                veh_index=vi,
            )
            m_hd = build_vehicle_variant_glb(
                veh_xobf,
                tex_hd,
                wheels_xobf,
                vehicle_wheels_hd if ai_cnt > 0 else wheel_bundles_hd_native,
                root_idx,
                info["front_wheel_mesh"],
                info["rear_wheel_mesh"],
                glb_hd,
                hd_mode=True,
                use_wide_rear=wide_rear,
                veh_index=vi,
                surface_profiles=surface_profiles,
                preserve_native_geometry=preserve_native_geometry,
            )
            if preserve_native_geometry:
                # Identical native geometry and assembly, with upgraded images/materials.
                # No authored fenders, chassis extensions, new axles or subdivision.
                m_hd.update(geometry_source='native_preserved', source_textures_processed=len(tex_hd),
                            wheel_anchors=[{'name': n['name'], 'position': n['translation']}
                                           for n in read_glb(glb_hd.read_bytes())[0]['nodes']
                                           if n['name'].startswith('wheel_')],
                            collision_center_z=0)
            elif vi in (4, 6, 7, 8):
                # Record subdivided HD geometry while retaining imported control
                # pivots. Palomino has jet emitters instead of wheel nodes.
                m_hd.update(geometry_source='hd_remaster_subdivided', source_textures_processed=len(tex_hd),
                            wheel_anchors=[{'name': n['name'], 'position': n['translation']}
                                           for n in read_glb(glb_hd.read_bytes())[0]['nodes']
                                           if n['name'].startswith('wheel_')],
                            collision_center_z=0)
            variants_ps1[var_name] = {"file": f"assets/vehicles/ps1/{glb_ps1.name}", **m_ps1}
            variants_hd[var_name] = {"file": f"assets/vehicles/hd/{glb_hd.name}", **m_hd}

        entry = {
            **info,
            "textures_count": len(veh_xobf["textures"]),
            "native_hd_matched": native_upgraded_cnt,
            "ai_overrides_count": ai_cnt,
            "meshes_count": len(veh_xobf["meshes"]),
            "variants": {
                k: {
                    "ps1": variants_ps1[k],
                    "hd": variants_hd[k],
                }
                for k in variants_ps1
            },
        }
        if vi in existing_by_idx and "hardpoints" in existing_by_idx[vi]:
            entry["hardpoints"] = existing_by_idx[vi]["hardpoints"]
            if preserve_native_geometry:
                for points in entry['hardpoints'].values():
                    points['hd'] = dict(points['ps1'])
            elif vi == 7:
                for variant, points in entry['hardpoints'].items():
                    source_doc = read_glb((OUT_WEB_BASE.parents[1] / variants_ps1[variant]['file']).read_bytes())[0]
                    source_origin = next(n['translation'] for n in source_doc['nodes'] if n['name'] == 'chassis')
                    pose = variants_hd[variant]['neutral_pose']
                    points['hd'] = {name: [round(float(value), 6) for value in
                        np.array(_rotate_rest_point(np.array(position) - source_origin, pose['pitch_radians']))
                        + pose['chassis_translation']] for name, position in points['ps1'].items()}
        manifest_vehicles.append(entry)

        u_ps1 = variants_ps1.get("upgraded", variants_ps1["stock"])
        u_hd = variants_hd.get("upgraded", variants_hd["stock"])
        print(
            f"  [{vi:02d}] {info['name']:19s} | "
            f"PS1={u_ps1['total_tris']:4d} tris ({u_ps1['shared_wheels']}w) -> "
            f"HD={u_hd['total_tris']:5d} tris ({u_hd['file_size']/1024:6.1f} KB) | "
            f"tex={len(veh_xobf['textures']):2d} (native4x={native_upgraded_cnt}, AI={ai_cnt})"
        )

    manifest_path.write_text(json.dumps({"vehicles": manifest_vehicles}, indent=2), encoding="utf-8")
    elapsed = time.perf_counter() - t0
    print(f"\nRemaster pipeline finished in {elapsed:.1f}s!")
    print(f"  PS1 GLBs : {ps1_dir}")
    print(f"  HD  GLBs : {hd_dir}")
    print(f"  HD  Maps : {OUT_HD_TEX}")


if __name__ == "__main__":
    main()
