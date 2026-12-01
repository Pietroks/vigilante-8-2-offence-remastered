#!/usr/bin/env python3
"""
Vigilante 8: 2nd Offense (PS1 / SLUS_008.68) — Vehicle & Texture Extractor.

Decodes Luxoflux FORM:XOBF 3D models and LZSS-compressed PS1 .TIM textures from
SHELL/VEHICLES.EXP (all 18 vehicles + wheel library in XOBF[18]) using the
official vehicle roster & spec table in SLUS_008.68, and exports self-contained
glTF 2.0 binary (.glb) models + RGBA PNG textures + manifest JSON.

Usage:
    python tools/extract_vehicles.py
"""

from __future__ import annotations

import io
import json
import math
import re
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / 'extracted'
OUT_WEB_ASSETS = Path(__file__).resolve().parents[1] / 'web' / 'public' / 'assets' / 'vehicles'
OUT_TEXTURES = Path(__file__).resolve().parents[1] / 'assets_extracted' / 'vehicles'

# Verified from SLUS_008.68 @ 0x8006B044
FACE_SIZES = [12, 32, 20, 32, 12, 24, 12, 24, 16, 28, 12, 28, 24, 24, 0, 24]

# Scale factor: 16.16 fixed-point world units -> meters (~16384 units = 1.0 m)
WORLD_SCALE = 1.0 / 16384.0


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
    """Convert PS1 16-bit ABGR1555 pixel/CLUT entry to 8-bit RGBA."""
    if c == 0:
        return (0, 0, 0, 0)  # PS1 transparent black
    r = ((c >> 0) & 0x1F) * 255 // 31
    g = ((c >> 5) & 0x1F) * 255 // 31
    b = ((c >> 10) & 0x1F) * 255 // 31
    return (r, g, b, 255)


def decode_tim(raw: bytes) -> Image.Image:
    """Decode a standard or Luxoflux LZSS-compressed PS1 TIM texture to RGBA PIL Image."""
    magic, flags = struct.unpack_from("<II", raw, 0)
    if magic != 0x10:
        raise ValueError(f"Invalid TIM magic: 0x{magic:08X}")

    bpp = flags & 0x3  # 0=4bpp, 1=8bpp, 2=16bpp, 3=24bpp
    has_clut = bool(flags & 0x8)
    compressed = bool(flags & 0x10)

    pos = 8
    palette: list[tuple[int, int, int, int]] = []
    if has_clut:
        clut_bnum, _cx, _cy, cw, ch = struct.unpack_from("<IHHHH", raw, pos)
        num_colors = cw * ch
        for ci in range(num_colors):
            c16 = struct.unpack_from("<H", raw, pos + 12 + ci * 2)[0]
            palette.append(bgr555_to_rgba(c16))
        pos += clut_bnum

    px_bnum, _px, _py, pw, ph = struct.unpack_from("<IHHHH", raw, pos)
    expected_len = pw * 2 * ph
    px_payload = raw[pos + 12 : pos + px_bnum]
    px_bytes = decompress_lux_lzss(px_payload, expected_len) if compressed else px_payload[:expected_len]

    if bpp == 0:  # 4-bit indexed (4 pixels per 16-bit word -> 2 pixels per byte)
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

    if bpp == 1:  # 8-bit indexed
        width = pw * 2
        rgba = bytearray(width * ph * 4)
        idx_out = 0
        plen = len(palette)
        for byte in px_bytes:
            c = palette[byte] if byte < plen else (255, 0, 255, 255)
            rgba[idx_out : idx_out + 4] = bytes(c)
            idx_out += 4
        return Image.frombytes("RGBA", (width, ph), bytes(rgba))

    if bpp == 2:  # 16-bit direct BGR555
        width = pw
        rgba = bytearray(width * ph * 4)
        idx_out = 0
        for pi in range(width * ph):
            c16 = struct.unpack_from("<H", px_bytes, pi * 2)[0]
            rgba[idx_out : idx_out + 4] = bytes(bgr555_to_rgba(c16))
            idx_out += 4
        return Image.frombytes("RGBA", (width, ph), bytes(rgba))

    raise ValueError(f"Unsupported TIM bpp mode: {bpp}")


# ---------------------------------------------------------------------------
# 2. XOBF Parser (parts, sub-meshes, textures)
# ---------------------------------------------------------------------------
def extract_xobf_bins(exp_path: Path) -> list[bytes]:
    raw = exp_path.read_bytes()
    out = []
    pos = 0
    while True:
        idx = raw.find(b"XOBFBIN ", pos)
        if idx < 0:
            break
        sz = struct.unpack_from(">I", raw, idx + 8)[0]
        out.append(raw[idx + 12 : idx + 12 + sz])
        pos = idx + 12 + sz
    return out


def parse_xobf(bin_data: bytes) -> dict:
    num_meshes, off_meshes, num_cols, off_cols, num_tex, off_tex, num_parts, flags = struct.unpack_from(
        "<8I", bin_data, 0
    )

    # Parts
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

    # Textures
    tex_offs = struct.unpack_from(f"<{num_tex + 1}I", bin_data, off_tex)
    textures: list[Image.Image] = []
    for ti in range(num_tex):
        t_raw = bin_data[off_tex + tex_offs[ti] : off_tex + tex_offs[ti + 1]]
        textures.append(decode_tim(t_raw))

    # Meshes
    mesh_offs = struct.unpack_from(f"<{num_meshes + 1}I", bin_data, off_meshes)
    meshes = []
    for mi in range(num_meshes):
        m = bin_data[off_meshes + mesh_offs[mi] : off_meshes + mesh_offs[mi + 1]]
        nv, ov, nn, on, nf, of, sh, hi, rad = struct.unpack_from("<6IBBH", m, 0)
        shift = 16 - sh

        # Vertices in Three.js/glTF metric coords: (x, -y, z) * WORLD_SCALE
        verts = []
        for vi in range(nv):
            vx, vy, vz, _ = struct.unpack_from("<hhhh", m, ov + vi * 8)
            wx = (vx << shift) * WORLD_SCALE
            wy = -(vy << shift) * WORLD_SCALE
            wz = (vz << shift) * WORLD_SCALE
            verts.append((wx, wy, wz))

        # Normals in Three.js/glTF coords: (nx, -ny, nz) normalized
        norms = []
        for ni in range(nn):
            nx, ny, nz, _ = struct.unpack_from("<hhhh", m, on + ni * 8)
            fx, fy, fz = float(nx), -float(ny), float(nz)
            ln = math.sqrt(fx * fx + fy * fy + fz * fz)
            if ln > 1e-6:
                norms.append((fx / ln, fy / ln, fz / ln))
            else:
                norms.append((0.0, 1.0, 0.0))

        # Faces
        faces = []
        fp = of
        for _fi in range(nf):
            r0, g0, b0, cmd = m[fp], m[fp + 1], m[fp + 2], m[fp + 3]
            ft = cmd & 0x0F
            semi = bool(cmd & 0x10)
            double_sided = bool(cmd & 0x40)
            v0, v1, v2 = struct.unpack_from("<HHH", m, fp + 4)

            fsz = FACE_SIZES[ft]
            if ft == 0xA:
                cnt = struct.unpack_from("<H", m, fp + 10)[0]
                fp += 12 + cnt * 8
                continue

            # PS1 neutral color is 0x80 (128 = 1.0x), 0xFF is 2x overbright
            def ps1_col(r: int, g: int, b: int) -> tuple[float, float, float]:
                return (min(r / 128.0, 1.0), min(g / 128.0, 1.0), min(b / 128.0, 1.0))

            c0 = ps1_col(r0, g0, b0)
            c1 = c0
            c2 = c0

            # Normals
            face_norms = None
            if ft in (4, 5, 7):
                n0 = struct.unpack_from("<H", m, fp + 10)[0]
                if n0 < len(norms):
                    face_norms = (norms[n0], norms[n0], norms[n0])
            elif ft in (8, 9, 11, 12):
                n0, n1, n2 = struct.unpack_from("<HHH", m, fp + 10)
                if n0 < len(norms) and n1 < len(norms) and n2 < len(norms):
                    face_norms = (norms[n0], norms[n1], norms[n2])

            # Per-vertex colors for Gouraud unlit types (1, 2, 3)
            if ft in (1, 3):
                c1 = ps1_col(m[fp + 24], m[fp + 25], m[fp + 26])
                c2 = ps1_col(m[fp + 28], m[fp + 29], m[fp + 30])
            elif ft == 2:
                c1 = ps1_col(m[fp + 12], m[fp + 13], m[fp + 14])
                c2 = ps1_col(m[fp + 16], m[fp + 17], m[fp + 18])

            # Texture & UVs
            tex_id = None
            abr = 0
            uvs = None
            chrome = ft in (11, 12)
            unlit = ft in (0, 1, 2, 3, 6, 13, 15)

            if ft in (1, 3, 5, 7, 9, 13, 15):
                uoff = 16 if ft == 9 else 12
                u0, v0t = m[fp + uoff], m[fp + uoff + 1]
                u1, v1t = m[fp + uoff + 4], m[fp + uoff + 5]
                u2, v2t = m[fp + uoff + 8], m[fp + uoff + 9]
                tword = struct.unpack_from("<H", m, fp + uoff + 10)[0]
                tid = tword & 0x3FFF
                abr = (tword >> 14) & 3
                if tid < len(textures):
                    tex_id = tid
                    tw, th = textures[tid].size
                    # Center-texel offset prevents edge bleeding on tiny PS1 textures
                    uvs = (
                        ((u0 + 0.5) / tw, (v0t + 0.5) / th),
                        ((u1 + 0.5) / tw, (v1t + 0.5) / th),
                        ((u2 + 0.5) / tw, (v2t + 0.5) / th),
                    )

            faces.append(
                {
                    "type": ft,
                    "verts": (v0, v1, v2),
                    "norms": face_norms,
                    "colors": (c0, c1, c2),
                    "tex_id": tex_id,
                    "uvs": uvs,
                    "semi": semi,
                    "abr": abr,
                    "chrome": chrome,
                    "unlit": unlit,
                    "double_sided": double_sided,
                }
            )
            fp += fsz

        meshes.append({"verts": verts, "norms": norms, "faces": faces, "sh": sh, "hi": hi, "rad": rad})

    return {"parts": parts, "meshes": meshes, "textures": textures}


# ---------------------------------------------------------------------------
# 3. 3D Math Helpers (PS1 Euler Rotations & Transform Matrices)
# ---------------------------------------------------------------------------
def mat4_identity() -> list[float]:
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat4_mul(a: list[float], b: list[float]) -> list[float]:
    # Row-major 4x4 multiplication A * B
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
    """Build row-major 4x4 matrix in glTF coords (x, -y, z) from PS1 part pos & rot (4096 = 2*pi)."""
    tx = pos[0] * WORLD_SCALE
    ty = -pos[1] * WORLD_SCALE
    tz = pos[2] * WORLD_SCALE

    # Under Y -> -Y reflection: Rx(a) -> Rx(-a), Ry(a) -> Ry(+a), Rz(a) -> Rz(-a)
    ax = -(rot[0] * (2.0 * math.pi / 4096.0))
    ay = +(rot[1] * (2.0 * math.pi / 4096.0))
    az = -(rot[2] * (2.0 * math.pi / 4096.0))

    cx, sx = math.cos(ax), math.sin(ax)
    cy, sy = math.cos(ay), math.sin(ay)
    cz, sz = math.cos(az), math.sin(az)

    rx_m = [1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1]
    ry_m = [cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1]
    rz_m = [cz, -sz, 0, 0, sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

    # PS1 RotMatrixYXZ -> R = Ry * Rx * Rz
    r = mat4_mul(mat4_mul(ry_m, rx_m), rz_m)
    r[3] = tx
    r[7] = ty
    r[11] = tz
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


# ---------------------------------------------------------------------------
# 4. Self-contained glTF 2.0 (.glb) Builder
# ---------------------------------------------------------------------------
class GlbBuilder:
    """Minimal, spec-compliant glTF 2.0 binary (.glb) writer with PNG textures & PBR materials."""

    def __init__(self) -> None:
        self.bin_chunks = bytearray()
        self.buffer_views: list[dict] = []
        self.accessors: list[dict] = []
        self.images: list[dict] = []
        self.textures: list[dict] = []
        self.materials: list[dict] = []
        self.meshes: list[dict] = []
        self.nodes: list[dict] = []
        self._tex_cache: dict[tuple[str, int], int] = {}
        self._mat_cache: dict[tuple, int] = {}

    def _append_bytes(self, data: bytes, target: int | None = None) -> int:
        # 4-byte align start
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

    def add_image_texture(self, key: tuple[str, int], img: Image.Image) -> int:
        if key in self._tex_cache:
            return self._tex_cache[key]
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        png_bytes = buf.getvalue()
        bv = self._append_bytes(png_bytes)
        img_idx = len(self.images)
        self.images.append({"bufferView": bv, "mimeType": "image/png"})
        tex_idx = len(self.textures)
        self.textures.append({"sampler": 0, "source": img_idx})
        self._tex_cache[key] = tex_idx
        return tex_idx

    def get_material(
        self,
        tex_key: tuple[str, int] | None,
        tex_img: Image.Image | None,
        chrome: bool,
        semi: bool,
        abr: int,
        double_sided: bool,
    ) -> int:
        mkey = (tex_key, chrome, semi, abr, double_sided)
        if mkey in self._mat_cache:
            return self._mat_cache[mkey]

        pbr: dict = {
            "baseColorFactor": [1.0, 1.0, 1.0, 0.55 if (semi and abr == 0) else 1.0],
            "metallicFactor": 0.85 if chrome else 0.18,
            "roughnessFactor": 0.22 if chrome else 0.62,
        }
        mat: dict = {
            "pbrMetallicRoughness": pbr,
            "doubleSided": True,  # PS1 models frequently have thin fenders/trim/antennas
        }
        if tex_key is not None and tex_img is not None:
            t_idx = self.add_image_texture(tex_key, tex_img)
            pbr["baseColorTexture"] = {"index": t_idx}
            # Check if texture has transparent pixels (e.g. grille, decals, wheels)
            alpha_ext = tex_img.getchannel("A").getextrema()
            if alpha_ext[0] < 255 and not semi:
                mat["alphaMode"] = "MASK"
                mat["alphaCutoff"] = 0.5
        if semi:
            mat["alphaMode"] = "BLEND"
            if abr == 1:  # Additive lights/flames/glow
                mat["emissiveFactor"] = [0.7, 0.65, 0.5]
        mat_idx = len(self.materials)
        self.materials.append(mat)
        self._mat_cache[mkey] = mat_idx
        return mat_idx

    def add_mesh_node(self, name: str, grouped_tris: dict[tuple, dict], translation: tuple[float, float, float] = (0, 0, 0)) -> int | None:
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

            # Pack POSITION
            pos_bytes = bytearray(count * 12)
            min_p = [1e9, 1e9, 1e9]
            max_p = [-1e9, -1e9, -1e9]
            for i, (x, y, z) in enumerate(pos_list):
                struct.pack_into("<fff", pos_bytes, i * 12, x, y, z)
                if x < min_p[0]: min_p[0] = x
                if y < min_p[1]: min_p[1] = y
                if z < min_p[2]: min_p[2] = z
                if x > max_p[0]: max_p[0] = x
                if y > max_p[1]: max_p[1] = y
                if z > max_p[2]: max_p[2] = z
            bv_pos = self._append_bytes(bytes(pos_bytes), target=34962)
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

            # Pack NORMAL
            nrm_bytes = bytearray(count * 12)
            for i, (nx, ny, nz) in enumerate(nrm_list):
                struct.pack_into("<fff", nrm_bytes, i * 12, nx, ny, nz)
            bv_nrm = self._append_bytes(bytes(nrm_bytes), target=34962)
            acc_nrm = len(self.accessors)
            self.accessors.append(
                {"bufferView": bv_nrm, "componentType": 5126, "count": count, "type": "VEC3"}
            )

            # Pack COLOR_0
            col_bytes = bytearray(count * 12)
            for i, (r, g, b) in enumerate(col_list):
                struct.pack_into("<fff", col_bytes, i * 12, r, g, b)
            bv_col = self._append_bytes(bytes(col_bytes), target=34962)
            acc_col = len(self.accessors)
            self.accessors.append(
                {"bufferView": bv_col, "componentType": 5126, "count": count, "type": "VEC3"}
            )

            attrs = {"POSITION": acc_pos, "NORMAL": acc_nrm, "COLOR_0": acc_col}

            if has_uv:
                uv_bytes = bytearray(count * 8)
                for i, (u, v) in enumerate(uv_list):
                    struct.pack_into("<ff", uv_bytes, i * 8, u, v)
                bv_uv = self._append_bytes(bytes(uv_bytes), target=34962)
                acc_uv = len(self.accessors)
                self.accessors.append(
                    {"bufferView": bv_uv, "componentType": 5126, "count": count, "type": "VEC2"}
                )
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

    def save_glb(self, out_path: Path) -> None:
        # Pad bin buffer to 4 bytes
        bin_pad = (-len(self.bin_chunks)) & 3
        if bin_pad:
            self.bin_chunks.extend(b"\x00" * bin_pad)

        gltf = {
            "asset": {"version": "2.0", "generator": "V8-2ndOffense-Extractor"},
            "scene": 0,
            "scenes": [{"nodes": list(range(len(self.nodes)))}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "samplers": [
                {
                    "magFilter": 9729,  # LINEAR (can switch to NEAREST in viewer for PS1 mode!)
                    "minFilter": 9987,  # LINEAR_MIPMAP_LINEAR
                    "wrapS": 33071,     # CLAMP_TO_EDGE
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
        out.extend(struct.pack("<III", 0x46546C67, 2, total_len))  # 'glTF', v2, length
        out.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))  # 'JSON'
        out.extend(json_bytes)
        out.extend(struct.pack("<II", len(self.bin_chunks), 0x004E4942))  # 'BIN\0'
        out.extend(self.bin_chunks)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(bytes(out))


# ---------------------------------------------------------------------------
# 5. Vehicle Metadata Reader (from SLUS_008.68) & Assembly Builder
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
    # Table at 0x8006383C: 18 entries x 16 bytes [short_driver, dll_name, full_driver, vehicle_name]
    # Spec table at 0x80063A80: 18 entries x 48 bytes
    for i in range(18):
        p_short, p_dll, p_driver, p_veh = struct.unpack_from("<4I", code, 0x8006383C - base + i * 16)
        spec_off = 0x80063A80 - base + i * 48
        fw, rw = struct.unpack_from("<2H", code, spec_off)
        st_spd, st_acc, st_arm, st_avd = struct.unpack_from("<4B", code, spec_off + 44)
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
                    "top_speed": st_spd,
                    "acceleration": st_acc,
                    "armor": st_arm,
                    "avoidance": st_avd,
                    "mass": struct.unpack_from('<H', code, spec_off + 42)[0],
                    "hp_base": struct.unpack_from('<H', code, spec_off + 24)[0],
                    "hp_armor_max": struct.unpack_from('<H', code, spec_off + 26)[0],
                },
            }
        )
    return roster


def emit_mesh_into_buckets(
    builder: GlbBuilder,
    buckets: dict[int, dict],
    xobf: dict,
    tex_namespace: str,
    mesh_idx: int,
    world_mat: list[float],
) -> int:
    if mesh_idx < 0 or mesh_idx >= len(xobf["meshes"]):
        return 0
    mesh = xobf["meshes"][mesh_idx]
    verts = mesh["verts"]
    textures = xobf["textures"]
    tris_added = 0

    for face in mesh["faces"]:
        v0, v1, v2 = face["verts"]
        if v0 >= len(verts) or v1 >= len(verts) or v2 >= len(verts):
            continue
        p0 = transform_point(world_mat, verts[v0])
        p1 = transform_point(world_mat, verts[v1])
        p2 = transform_point(world_mat, verts[v2])

        if face["norms"] is not None:
            n0 = transform_dir(world_mat, face["norms"][0])
            n1 = transform_dir(world_mat, face["norms"][1])
            n2 = transform_dir(world_mat, face["norms"][2])
        else:
            fn = compute_face_normal(p0, p1, p2)
            n0 = n1 = n2 = fn

        tid = face["tex_id"]
        tex_key = (tex_namespace, tid) if tid is not None else None
        tex_img = textures[tid] if tid is not None else None

        mat_idx = builder.get_material(
            tex_key=tex_key,
            tex_img=tex_img,
            chrome=face["chrome"],
            semi=face["semi"],
            abr=face["abr"],
            double_sided=face["double_sided"],
        )

        bkt = buckets.get(mat_idx)
        if bkt is None:
            bkt = {"pos": [], "nrm": [], "col": [], "uv": [], "has_uv": tid is not None}
            buckets[mat_idx] = bkt

        bkt["pos"].extend((p0, p1, p2))
        bkt["nrm"].extend((n0, n1, n2))
        bkt["col"].extend(face["colors"])
        if bkt["has_uv"]:
            if face["uvs"] is not None:
                bkt["uv"].extend(face["uvs"])
            else:
                bkt["uv"].extend(((0.0, 0.0), (0.0, 0.0), (0.0, 0.0)))
        tris_added += 1

    return tris_added


def build_vehicle_variant_glb(
    veh_xobf: dict,
    wheels_xobf: dict,
    root_part_idx: int,
    front_wheel_mesh: int,
    rear_wheel_mesh: int,
    out_glb: Path,
    use_wide_rear: bool = False,
) -> dict:
    """Assemble one vehicle variant (stock or hotrod) + wheels into a single grounded .glb."""
    parts = veh_xobf["parts"]
    builder = GlbBuilder()
    body_buckets: dict[int, dict] = {}
    wheel_nodes_data: list[tuple[str, dict[int, dict], tuple[float, float, float]]] = []

    visited: set[int] = set()
    body_tris = 0
    wheel_tris = 0
    min_y = 1e9
    max_y = -1e9
    min_x = 1e9
    max_x = -1e9
    min_z = 1e9
    max_z = -1e9

    def track_bounds(buckets: dict[int, dict], offset: tuple[float, float, float] = (0, 0, 0)) -> None:
        nonlocal min_x, max_x, min_y, max_y, min_z, max_z
        ox, oy, oz = offset
        for bkt in buckets.values():
            for px, py, pz in bkt["pos"]:
                x, y, z = px + ox, py + oy, pz + oz
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y
                if z < min_z: min_z = z
                if z > max_z: max_z = z

    # Traverse children of the selected root variant (do NOT follow root's `next`, which is the other variant!)
    def walk_node(idx: int, parent_mat: list[float], follow_siblings: bool) -> None:
        nonlocal body_tris, wheel_tris
        cur = idx
        while 0 <= cur < len(parts) and cur not in visited:
            visited.add(cur)
            p = parts[cur]
            local_m = mat4_from_ps1_trs(p["pos"], p["rot"])
            world_m = mat4_mul(parent_mat, local_m)
            pid = p["id"]

            # 1) Regular sub-mesh node (0 <= pid < num_meshes and pid != 0x07FF)
            if pid < 0x07FF and pid < len(veh_xobf["meshes"]):
                body_tris += emit_mesh_into_buckets(builder, body_buckets, veh_xobf, "veh", pid, world_m)

            # 2) Wheel mount socket (0x8000=FL, 0x8001=FR, 0x8002=RL, 0x8003=RR)
            # Only attach shared wheel if the socket doesn't already have its own child wheel mesh
            # (Dakota Stunt Cycle has its own wheels built as child meshes under 0x8000..0x8003!)
            elif pid in (0x8000, 0x8001, 0x8002, 0x8003):
                # Check if child subtree contains an actual mesh (< 0x07FF)
                has_custom_wheel_mesh = False
                ch = p["child"]
                while 0 <= ch < len(parts):
                    if parts[ch]["id"] < 0x07FF:
                        has_custom_wheel_mesh = True
                        break
                    ch = parts[ch]["next"]

                if not has_custom_wheel_mesh:
                    is_rear = pid in (0x8002, 0x8003)
                    is_left = pid in (0x8000, 0x8002)
                    w_idx = rear_wheel_mesh if is_rear else front_wheel_mesh
                    if use_wide_rear and is_rear and (w_idx + 2) < len(wheels_xobf["meshes"]):
                        # Prefer wide rear wheel (+2) for upgraded hotrod variant if available
                        w_idx_candidate = w_idx + 2
                        if w_idx_candidate < len(wheels_xobf["meshes"]):
                            w_idx = w_idx_candidate
                    if 0 <= w_idx < len(wheels_xobf["meshes"]):
                        w_buckets: dict[int, dict] = {}
                        # Rotate left wheels 180 deg around Y so outer hub faces -X!
                        rot_y = 2048 if is_left else 0
                        w_local = mat4_from_ps1_trs((0, 0, 0), (0, rot_y, 0))
                        # Place wheel node at socket position so viewer can spin wheels independently!
                        w_pos = (world_m[3], world_m[7], world_m[11])
                        wheel_tris += emit_mesh_into_buckets(
                            builder, w_buckets, wheels_xobf, "wheel", w_idx, w_local
                        )
                        w_label = {0x8000: "wheel_fl", 0x8001: "wheel_fr", 0x8002: "wheel_rl", 0x8003: "wheel_rr"}[pid]
                        wheel_nodes_data.append((f"{w_label}_{cur}", w_buckets, w_pos))

            # Recurse into children
            if p["child"] >= 0:
                walk_node(p["child"], world_m, follow_siblings=True)

            if not follow_siblings:
                break
            cur = p["next"]

    # Root itself has a translation (often center-of-mass offset); start at identity for root
    # and walk its children with identity so all cars sit centered around X=0, Z=0
    root_p = parts[root_part_idx]
    root_mat = mat4_identity()
    if root_p["child"] >= 0:
        walk_node(root_p["child"], root_mat, follow_siblings=True)

    # Compute combined bounds so we ground the vehicle cleanly at Y = 0!
    track_bounds(body_buckets)
    for _wname, wbkt, wpos in wheel_nodes_data:
        track_bounds(wbkt, wpos)

    if min_y > 1e8:
        min_y = 0.0
    ground_shift_y = -min_y
    center_x = 0.5 * (min_x + max_x) if min_x < 1e8 else 0.0
    center_z = 0.5 * (min_z + max_z) if min_z < 1e8 else 0.0

    builder.add_mesh_node("chassis", body_buckets, translation=(-center_x, ground_shift_y, -center_z))
    for wname, wbkt, (wx, wy, wz) in wheel_nodes_data:
        builder.add_mesh_node(
            wname, wbkt, translation=(wx - center_x, wy + ground_shift_y, wz - center_z)
        )

    builder.save_glb(out_glb)
    return {
        "body_tris": body_tris,
        "wheel_tris": wheel_tris,
        "total_tris": body_tris + wheel_tris,
        "wheels": len(wheel_nodes_data),
        "dimensions": {
            "width": round(max_x - min_x, 3) if min_x < 1e8 else 0.0,
            "height": round(max_y - min_y, 3) if min_y < 1e8 else 0.0,
            "length": round(max_z - min_z, 3) if min_z < 1e8 else 0.0,
        },
        "file_size": out_glb.stat().st_size,
    }


def main() -> None:
    roster = read_vehicle_roster_from_exe()
    xobf_bins = extract_xobf_bins(ROOT / "SHELL/VEHICLES.EXP")
    assert len(xobf_bins) == 19, f"Expected 19 XOBFs in SHELL/VEHICLES.EXP, got {len(xobf_bins)}"

    wheels_xobf = parse_xobf(xobf_bins[18])
    print(f"Loaded wheel library (XOBF[18]): {len(wheels_xobf['meshes'])} meshes, {len(wheels_xobf['textures'])} textures")

    OUT_WEB_ASSETS.mkdir(parents=True, exist_ok=True)
    OUT_TEXTURES.mkdir(parents=True, exist_ok=True)

    # Save wheel textures for inspection
    wheel_tex_dir = OUT_TEXTURES / "_wheels"
    wheel_tex_dir.mkdir(parents=True, exist_ok=True)
    for ti, img in enumerate(wheels_xobf["textures"]):
        img.save(wheel_tex_dir / f"wheel_tex_{ti:02d}.png")

    manifest_vehicles = []
    for info in roster:
        vi = info["index"]
        slug = info["slug"]
        veh_xobf = parse_xobf(xobf_bins[vi])
        parts = veh_xobf["parts"]

        # Save all extracted raw PNG textures for this vehicle (useful for HD upscaling later!)
        v_tex_dir = OUT_TEXTURES / f"{vi:02d}_{slug}"
        v_tex_dir.mkdir(parents=True, exist_ok=True)
        for ti, img in enumerate(veh_xobf["textures"]):
            img.save(v_tex_dir / f"tex_{ti:02d}_{img.width}x{img.height}.png")

        # Identify the two top-level variant roots in SHELL/VEHICLES.EXP:
        # part[0] is top-level root 0, and part[0].next is top-level root 1 (if present).
        # Let's check which one has more triangles/parts: in V8:2O SHELL/VEHICLES.EXP,
        # root 0 has the upgraded/salvage accessories (spoilers/bumpers/wings) -> "upgraded"
        # root 1 is the stock variant -> "stock"
        root0 = 0
        root1 = parts[0]["next"] if parts and parts[0]["next"] >= 0 else -1

        variants_meta = {}
        if root1 >= 0:
            glb_upg = OUT_WEB_ASSETS / f"{slug}_upgraded.glb"
            glb_stk = OUT_WEB_ASSETS / f"{slug}_stock.glb"
            meta_upg = build_vehicle_variant_glb(
                veh_xobf, wheels_xobf, root0, info["front_wheel_mesh"], info["rear_wheel_mesh"], glb_upg, use_wide_rear=True
            )
            meta_stk = build_vehicle_variant_glb(
                veh_xobf, wheels_xobf, root1, info["front_wheel_mesh"], info["rear_wheel_mesh"], glb_stk, use_wide_rear=False
            )
            # Verify: if root1 actually has MORE body tris than root0 (some vehicles invert order), label clearly
            variants_meta["stock"] = {"file": f"assets/vehicles/{glb_stk.name}", **meta_stk}
            variants_meta["upgraded"] = {"file": f"assets/vehicles/{glb_upg.name}", **meta_upg}
        else:
            glb_stk = OUT_WEB_ASSETS / f"{slug}_stock.glb"
            meta_stk = build_vehicle_variant_glb(
                veh_xobf, wheels_xobf, root0, info["front_wheel_mesh"], info["rear_wheel_mesh"], glb_stk, use_wide_rear=False
            )
            variants_meta["stock"] = {"file": f"assets/vehicles/{glb_stk.name}", **meta_stk}

        entry = {
            **info,
            "textures_count": len(veh_xobf["textures"]),
            "meshes_count": len(veh_xobf["meshes"]),
            "variants": variants_meta,
        }
        manifest_vehicles.append(entry)

        s_tris = variants_meta["stock"]["total_tris"]
        u_tris = variants_meta.get("upgraded", {}).get("total_tris", 0)
        dims = variants_meta["stock"]["dimensions"]
        print(
            f"  [{vi:02d}] {info['name']:20s} ({info['driver']:20s}) "
            f"stock={s_tris:4d} tris | upgraded={u_tris:4d} tris | "
            f"tex={len(veh_xobf['textures']):2d} | size={dims['width']:.2f}x{dims['height']:.2f}x{dims['length']:.2f}m"
        )

    manifest_path = OUT_WEB_ASSETS / "manifest.json"
    manifest_path.write_text(json.dumps({"vehicles": manifest_vehicles}, indent=2), encoding="utf-8")
    print(f"\nDone! Exported {len(manifest_vehicles)} vehicles to {OUT_WEB_ASSETS}")
    print(f"Raw PNG textures exported to {OUT_TEXTURES}")


if __name__ == "__main__":
    main()
