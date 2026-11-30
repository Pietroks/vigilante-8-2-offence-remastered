#!/usr/bin/env python3
"""Verify XOBF LZSS texture decoding, all face primitive types, part hierarchy, and vehicle table."""

from __future__ import annotations

import collections
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'extracted'


def get_all_xobf_bins(path: Path) -> list[bytes]:
    data = path.read_bytes()
    out = []
    pos = 0
    while True:
        idx = data.find(b"XOBFBIN ", pos)
        if idx < 0:
            break
        size = struct.unpack_from(">I", data, idx + 8)[0]
        out.append(data[idx + 12 : idx + 12 + size])
        pos = idx + 12 + size
    return out


def test_lzss_variants(comp: bytes, expected_len: int) -> list[tuple[str, int, int]]:
    """Test common 16-bit LZSS backref encodings (MSB-first flag byte, 1=literal, 0=backref)."""
    results = []
    # Backref is 2 bytes: b0, b1 (or u16 le / be).
    # Let's try standard Luxoflux / PS1 LZSS encodings:
    # Variant A: u16_le = b0 | (b1<<8); length = (val & 0xF) + 3; dist = (val >> 4) + 1 (or similar)
    # Variant B: length = (b1 & 0xF) + 3; dist = b0 | ((b1 & 0xF0) << 4)  (classic 12-bit offset / 4-bit len)
    # Variant C: big-endian 12-bit offset / 4-bit len, or 4-bit len in b0 high/low, etc.
    variants = [
        ("msb_b0_hi4_len_plus2_dist12", lambda b0, b1: (((b0 >> 4) + 2), (((b0 & 0xF) << 8) | b1))),
        ("msb_b0_hi4_len_plus3_dist12", lambda b0, b1: (((b0 >> 4) + 3), (((b0 & 0xF) << 8) | b1))),
        ("msb_b0_lo4_len_plus2_dist12", lambda b0, b1: (((b0 & 0xF) + 2), ((b1 << 4) | (b0 >> 4)))),
        ("msb_b0_lo4_len_plus3_dist12", lambda b0, b1: (((b0 & 0xF) + 3), ((b1 << 4) | (b0 >> 4)))),
        ("msb_b1_lo4_len_plus2_dist12", lambda b0, b1: (((b1 & 0xF) + 2), ((b0 << 4) | (b1 >> 4)))),
        ("msb_b1_lo4_len_plus3_dist12", lambda b0, b1: (((b1 & 0xF) + 3), ((b0 << 4) | (b1 >> 4)))),
        ("msb_b1_hi4_len_plus2_dist12", lambda b0, b1: (((b1 >> 4) + 2), (((b1 & 0xF) << 8) | b0))),
        ("msb_b1_hi4_len_plus3_dist12", lambda b0, b1: (((b1 >> 4) + 3), (((b1 & 0xF) << 8) | b0))),
        # 11-bit dist / 5-bit len or 10-bit dist / 6-bit len?
        ("msb_le_lo5_len_plus2_dist11", lambda b0, b1: ((((b0 | (b1 << 8)) & 0x1F) + 2), ((b0 | (b1 << 8)) >> 5))),
        ("msb_le_lo5_len_plus3_dist11", lambda b0, b1: ((((b0 | (b1 << 8)) & 0x1F) + 3), ((b0 | (b1 << 8)) >> 5))),
        ("msb_le_hi5_len_plus2_dist11", lambda b0, b1: ((((b0 | (b1 << 8)) >> 11) + 2), ((b0 | (b1 << 8)) & 0x7FF))),
        ("msb_le_hi5_len_plus3_dist11", lambda b0, b1: ((((b0 | (b1 << 8)) >> 11) + 3), ((b0 | (b1 << 8)) & 0x7FF))),
        ("msb_be_lo4_len_plus3_dist12", lambda b0, b1: (((b1 & 0xF) + 3), (((b0 << 4) | (b1 >> 4)) + 1))),
        ("msb_be_hi4_len_plus3_dist12_p1", lambda b0, b1: (((b0 >> 4) + 3), ((((b0 & 0xF) << 8) | b1) + 1))),
        ("msb_le_hi4_len_plus3_dist12_p1", lambda b0, b1: (((b1 >> 4) + 3), ((((b1 & 0xF) << 8) | b0) + 1))),
        ("msb_le_lo4_len_plus3_dist12_p1", lambda b0, b1: (((b0 & 0xF) + 3), (((b1 << 4) | (b0 >> 4)) + 1))),
        # Notice in tex[1]: after 8 bytes, backref is `e2 00`!
        # Wait: 0x00E2 in LE, or 0xE200 in BE!
        # In 0x00E2: binary = 0000 0000 1110 0010 -> high 3 bits of b0? Or b0=0xE2: top 3 bits = 7? Or (0xE2 >> 5) = 7, low 5 bits = 2?!
        # WAIT: 0xE2 = 1110_0010, 0xE0 = 1110_0000, 0x80 0x02!
        # Look at b0, b1 in tex[1], tex[4], tex[5]:
        # tex[1] @ out=8:  e2 00 -> b0=0xE2, b1=0x00. If signed or ring-buffer or (b0 >> 5) & (b1):
        #   Wait: (0x00E2) -> 0xE2 = -30? No!
        #   Wait: 0xE2 >> 4 = 14, 0xE2 & 0xF = 2!
        #   Wait: in 12-bit ring buffer starting at 0xFEE (standard Haruhiko Okumura LZSS!):
        #     pos starts at 0xFEE (4078) or 0x0? No, 8 bytes after 0x0 -> 0x000..0x007!
        #     WAIT A SECOND!! In `e2 00`, what if `dist` = 0x0008? No! What if it's `(b0 & 0x1F) + ...`?
        #     Look at `e0 00` @ out=8 in tex[4]: 0xE0 = 0b1110_0000!
        #     Look at `80 02` @ out=21 in tex[5]: 0x80 = 0b1000_0000, 0x02 = 2!
        #     Wait: in `tex[5]`, at out=21: 0x80=128, 0x02=2. If u16_be = 0x8002 -> bit 15..11 = 0x10, or 0x80 >> 3 = 16, or (val >> 3)...
        #     HOLD ON! Look at `0x0280` (little endian of `80 02`) = 640!
        #     Wait: `0x00E2` (LE of `e2 00`), `0x00E0` (LE of `e0 00`), `0x0121` (LE of `21 01`), `0x0000` (LE of `00 00`)!!
        #     WAIT A MINUTE!! `0x0000` IS A VALID BACKREF IN `tex[1]`!!
        #     IF `0x0000` IS A VALID BACKREF, THEN `dist = 0` CANNOT MEAN 0 (must mean dist=1 or ring buffer offset 0 or +1)!
        #     AND `len` at 0 MUST BE >= 2 or >= 3!!
    ]
    for name, fn in variants:
        i = 0
        out_len = 0
        ok = True
        while i < len(comp) and out_len < expected_len:
            flag = comp[i]
            i += 1
            for bit in range(7, -1, -1):
                if i >= len(comp) or out_len >= expected_len:
                    break
                if (flag >> bit) & 1:
                    i += 1
                    out_len += 1
                else:
                    if i + 1 >= len(comp):
                        ok = False
                        break
                    b0, b1 = comp[i], comp[i + 1]
                    i += 2
                    length, dist = fn(b0, b1)
                    if dist <= 0 or dist > out_len + 4096:
                        ok = False
                        break
                    out_len += length
            if not ok:
                break
        results.append((name, i, out_len))
    return results


def main() -> None:
    # 1) Inspect SLUS_008.68 for the exact TIM / 0x18 decompression routine!
    exe = (ROOT / "SLUS_008.68").read_bytes()
    # Look for references to 0x18 (TIM flags) or TIM magic 0x10 or LZ decompression in MIPS code!
    # Also inspect tex[0..5] more carefully
    bins = get_all_xobf_bins(ROOT / "SHARED/HOTRODS.EXP")
    b0 = bins[0]
    num_meshes, off_meshes, num_cols, off_cols, num_tex, off_tex, num_parts, flags = struct.unpack_from("<8I", b0, 0)
    tex_offs = struct.unpack_from(f"<{num_tex + 1}I", b0, off_tex)

    print("=== CHECKING TIM FLAGS ACROSS ALL 18 VEHICLES ===")
    flag_counts = collections.Counter()
    sample_small_tex = []
    for vi, bx in enumerate(bins):
        nm, om, nc, oc, nt, ot, np_, fl = struct.unpack_from("<8I", bx, 0)
        toffs = struct.unpack_from(f"<{nt + 1}I", bx, ot)
        for ti in range(nt):
            t = bx[ot + toffs[ti] : ot + toffs[ti + 1]]
            magic, tflags = struct.unpack_from("<II", t, 0)
            flag_counts[(hex(magic), hex(tflags))] += 1
            if vi == 0 and ti < 8:
                # Parse CLUT & pixel block
                clut_sz = struct.unpack_from("<I", t, 8)[0]
                px_off = 8 + clut_sz
                px_bnum, px_x, px_y, px_w, px_h = struct.unpack_from("<IHHHH", t, px_off)
                uncomp = px_w * 2 * px_h
                comp = t[px_off + 12 : px_off + px_bnum]
                sample_small_tex.append((ti, px_w, px_h, uncomp, len(comp), comp))
    print("TIM (magic, flags) counts:", dict(flag_counts))
    for ti, w, h, uncomp, clen, comp in sample_small_tex:
        print(f"  v0 tex[{ti}]: w={w}({w*4}px) h={h} uncomp={uncomp}B comp={clen}B first24={comp[:24].hex(' ')}")

    # 2) Inspect ALL parts of vehicle 0
    print("\n=== ALL 65 PARTS OF VEHICLE 0 ===")
    for i in range(num_parts):
        p = b0[0x1C + i * 28 : 0x1C + (i + 1) * 28]
        part_id, mesh_idx, x, y, z, rx, ry, rz, extra, next_i, child_i = struct.unpack_from("<Hhiiihhhh hh", p, 0)
        print(f"  [{i:02d}] id=0x{part_id:04X} mesh={mesh_idx:3d} pos=({x:7d},{y:7d},{z:7d}) rot=({rx:5d},{ry:5d},{rz:5d}) ex=0x{extra & 0xFFFF:04X} next={next_i:3d} child={child_i:3d}")

    # 3) Inspect ALL face types across ALL meshes of ALL 18 vehicles? Wait: let's inspect mesh[0..17] of vehicle 0 first!
    print("\n=== VEHICLE 0 MESHES SUMMARY ===")
    moffs = struct.unpack_from(f"<{num_meshes + 1}I", b0, off_meshes)
    for mi in range(num_meshes):
        m = b0[off_meshes + moffs[mi] : off_meshes + moffs[mi + 1]]
        nv, ov, nn, on, nf, of, sh, rad = struct.unpack_from("<6IHH", m, 0)
        face_bytes = ov - of
        avg = face_bytes / nf if nf else 0
        # First face cmd byte
        cmd0 = m[of + 3] if nf else -1
        print(f"  mesh[{mi:02d}] sz={len(m):5d} nv={nv:3d}@0x{ov:X} nn={nn:3d}@0x{on:X} nf={nf:3d}@0x{of:X} face_bytes={face_bytes:4d} (avg={avg:.1f}) sh={sh} rad={rad} cmd0=0x{cmd0:02X}")


if __name__ == "__main__":
    main()
