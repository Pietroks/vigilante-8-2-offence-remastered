#!/usr/bin/env python3
"""Deep binary inspection of XOBF BIN sections (parts, meshes, colliders, textures)."""

from __future__ import annotations

import re
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'extracted'


def hexdump(data: bytes, base: int = 0, limit: int = 128) -> str:
    lines = []
    for o in range(0, min(len(data), limit), 16):
        ch = data[o : o + 16]
        h = " ".join(f"{x:02x}" for x in ch)
        asc = "".join(chr(x) if 32 <= x < 127 else "." for x in ch)
        lines.append(f"  {base + o:06X}: {h:47s}  {asc}")
    return "\n".join(lines)


def get_first_xobf_bin(path: Path, index: int = 0) -> bytes:
    data = path.read_bytes()
    pos = 0
    found = 0
    while True:
        idx = data.find(b"XOBFBIN ", pos)
        if idx < 0:
            raise ValueError("XOBFBIN not found")
        size = struct.unpack_from(">I", data, idx + 8)[0]
        if found == index:
            return data[idx + 12 : idx + 12 + size]
        found += 1
        pos = idx + 12 + size


def main() -> None:
    b = get_first_xobf_bin(ROOT / "SHARED/HOTRODS.EXP", 0)
    num_meshes, off_meshes, num_cols, off_cols, num_tex, off_tex, num_parts, flags = struct.unpack_from("<8I", b, 0)
    print(f"XOBF[0]: meshes={num_meshes}@0x{off_meshes:X} cols={num_cols}@0x{off_cols:X} tex={num_tex}@0x{off_tex:X} parts={num_parts} flags=0x{flags:X}")

    # 1. Parts (28 bytes each at 0x1C)
    print("\n=== PARTS (first 12 of", num_parts, ") ===")
    for i in range(min(12, num_parts)):
        p = b[0x1C + i * 28 : 0x1C + (i + 1) * 28]
        # Try unpacking as 3x i32 + ...
        vals_i = struct.unpack_from("<4i", p, 0)
        vals_h = struct.unpack_from("<6h", p, 16)
        print(f"  part[{i:02d}]: raw={p.hex(' ')}")
        print(f"           i32[0..3]={vals_i}  h[0..5]={vals_h}")

    # 2. Sub-meshes (sec1)
    mesh_offs = struct.unpack_from(f"<{num_meshes + 1}I", b, off_meshes)
    print("\n=== SUB-MESHES (sec1) ===")
    for i in range(min(5, num_meshes)):
        mstart = off_meshes + mesh_offs[i]
        mend = off_meshes + mesh_offs[i + 1]
        m = b[mstart:mend]
        print(f"\n  mesh[{i}] rel=0x{mesh_offs[i]:X} size={len(m)}B")
        print(hexdump(m, mstart, min(len(m), 160)))
        if len(m) >= 32:
            print("    u16[0..15]:", struct.unpack_from("<16H", m, 0))
            print("    u32[0..7] :", [hex(x) for x in struct.unpack_from("<8I", m, 0)])

    # 3. Textures (sec3)
    tex_offs = struct.unpack_from(f"<{num_tex + 1}I", b, off_tex)
    print("\n=== TEXTURES (sec3) ===")
    for i in range(min(6, num_tex)):
        tstart = off_tex + tex_offs[i]
        tend = off_tex + tex_offs[i + 1]
        t = b[tstart:tend]
        print(f"\n  tex[{i}] rel=0x{tex_offs[i]:X} size={len(t)}B")
        print(hexdump(t, tstart, min(len(t), 96)))

    # 4. Also check SLUS_008.68 & SHELL/SHELL.DLL for vehicle names / DLL mapping!
    print("\n=== VEHICLE NAMES / DLL ORDER CHECK ===")
    for fname in ["SLUS_008.68", "SHELL/SHELL.DLL"]:
        raw = (ROOT / fname).read_bytes()
        hits = re.findall(rb"[A-Za-z0-9_' -]{4,32}", raw)
        veh_hits = [
            h.decode("ascii")
            for h in hits
            if any(k in h.upper() for k in (b"WONDER", b"WUNDER", b"TBOLT", b"BUS", b"CORSAIR", b"ELGUER", b"STINGER", b"TSUNAMI", b"VERTIGO", b"LUNAR", b"MARATHON", b"EXCEL", b"FRONTIER", b"TOWTRUCK", b"GARBAGE", b"MOTHB", b"WONDERW", b"WONDER", b"THUNDER", b"PALOMINO", b"STAG", b"CONVOY", b"MOLO", b"CHASSEY", b"SHEILA", b"TORQUE"))
        ]
        print(f"  {fname} ({len(veh_hits)} hits):", veh_hits[:40])


if __name__ == "__main__":
    main()
