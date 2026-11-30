#!/usr/bin/env python3
"""Inspect internal binary structures of XOBF (3D models/vehicles) and TERR (level) chunks."""

from __future__ import annotations

import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'extracted'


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


def main() -> None:
    # 1) SHARED/HOTRODS.EXP XOBFs
    hotrods = (ROOT / "SHARED/HOTRODS.EXP").read_bytes()
    tree = walk_iff(hotrods)
    print("=== SHARED/HOTRODS.EXP (18 Vehicles) ===")
    for idx, (tag, size, off, children) in enumerate(tree[0][3]):
        if tag == "FORM:XOBF":
            sub_info = [(c[0], c[1]) for c in children]
            bin_c = [c for c in children if c[0] == "BIN "][0]
            b = hotrods[bin_c[2] : bin_c[2] + bin_c[1]]
            vals = struct.unpack_from("<12I", b, 0)
            # Check if TIM signatures (0x00000010 followed by 0x00000008/0x00000009/0x00000002) exist inside BIN
            tim_hits = []
            for p in range(0, len(b) - 8, 4):
                w0, w1 = struct.unpack_from("<II", b, p)
                if w0 == 0x10 and w1 in (0x08, 0x09, 0x02):
                    tim_hits.append(p)
            print(f"  XOBF[{idx:02d}] size={size:7d} children={sub_info} tim_candidates={len(tim_hits)}")
            print(f"           BIN u32[0..7]: {[hex(v) for v in vals[:8]]}")
            if idx == 3:  # First vehicle detailed dump
                print("           First 128B of BIN[0]:")
                for o in range(0, 128, 16):
                    ch = b[o : o + 16]
                    asc = "".join(chr(x) if 32 <= x < 127 else "." for x in ch)
                    print(f"             {o:04X}: {ch.hex(' '):47s}  {asc}")
                if tim_hits:
                    print(f"           First 8 TIM offsets: {[hex(x) for x in tim_hits[:8]]}")

    # 2) LEVELS/ROUTE66.EXP key chunks
    r66 = (ROOT / "LEVELS/ROUTE66.EXP").read_bytes()
    rtree = walk_iff(r66)
    print("\n=== LEVELS/ROUTE66.EXP Key Chunks ===")
    seen: set[str] = set()
    for tag, size, off, children in rtree[0][3]:
        if tag in ("HEAD", "SUNA", "COLS", "ZMAP", "ZONE", "XBMP", "XTIN", "XBGM", "XLSC", "FORM:XOBF", "FORM:OBJ ", "JUNC", "RSEG", "XWAT") and tag not in seen:
            seen.add(tag)
            sample = r66[off : off + 48]
            print(f"  {tag:10s} size={size:7d} off=0x{off:06X} hex={sample[:32].hex(' ')}")
            if children:
                print(f"             children={[(c[0], c[1]) for c in children[:6]]}")


if __name__ == "__main__":
    main()
