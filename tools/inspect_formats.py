#!/usr/bin/env python3
"""Inspect extracted Vigilante 8: 2nd Offense file headers, magic tags, and structure."""

from __future__ import annotations

import collections
import math
import re
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'extracted'


def entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = collections.Counter(data)
    n = len(data)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def hexdump(data: bytes, length: int = 64) -> str:
    lines = []
    for off in range(0, min(len(data), length), 16):
        chunk = data[off : off + 16]
        asc = "".join(chr(b) if 32 <= b < 127 else "." for b in chunk)
        lines.append(f"  {off:04X}: {chunk.hex(' '):47s}  {asc}")
    return "\n".join(lines)


def main() -> None:
    print("=== SYSTEM.CNF ===")
    print((ROOT / "SYSTEM.CNF").read_text(errors="ignore").strip())

    exe = (ROOT / "SLUS_008.68").read_bytes()
    pc0, gp0, t_addr, t_size = struct.unpack_from("<IIII", exe, 0x10)
    sp_addr, sp_off = struct.unpack_from("<II", exe, 0x30)
    print("\n=== SLUS_008.68 PS-X EXE ===")
    print(f"Magic={exe[:8]!r} PC=0x{pc0:08X} GP=0x{gp0:08X} Load=0x{t_addr:08X} Size=0x{t_size:X} SP=0x{sp_addr:08X}+0x{sp_off:X}")

    # Interesting strings in SLUS_008.68 (file extensions, magic tags, SDK versions)
    strings = re.findall(rb"[ -~]{4,}", exe)
    interesting = [
        s.decode("ascii")
        for s in strings
        if any(k in s.upper() for k in (b"LUX", b"PSX", b"EXP", b"TBL", b"DLL", b"TIM", b"XOBF", b"ZMAP", b"ZONE", b"LZH", b"LZ", b"V8", b"HOTROD", b"VEHICLE", b"LIB", b"PSYQ", b"SOUND", b"CDROM"))
    ]
    print(f"\nInteresting strings in SLUS_008.68 ({len(interesting)} matches, showing first 60):")
    for s in interesting[:60]:
        print(" ", s)

    by_ext: dict[str, list[Path]] = collections.defaultdict(list)
    for p in sorted(ROOT.rglob("*")):
        if p.is_file():
            by_ext[p.suffix.upper() or "(NONE)"].append(p)

    print("\n=== File Extensions Overview ===")
    for ext, files in sorted(by_ext.items()):
        total = sum(f.stat().st_size for f in files)
        sample = files[0]
        data = sample.read_bytes()
        ent = entropy(data[:65536])
        print(f"\n[{ext}] count={len(files)} total={total:,}B sample={sample.relative_to(ROOT)} ({len(data):,}B) entropy={ent:.2f}")
        print(hexdump(data, 64))

    print("\n=== Key .EXP & .TBL & .PSX Headers ===")
    for rel in [
        "SHARED/HOTRODS.EXP",
        "SHELL/VEHICLES.EXP",
        "SHARED/COMMON.EXP",
        "LEVELS/ROUTE66.EXP",
        "LEVELS/BAYOU.EXP",
        "LEVELS/V8/WILDWEST.EXP",
        "SHARED/HUD.TBL",
        "SHELL/OPTIONS.PSX",
        "SHELL/CURSOR.PSX",
        "QUEST.BIN",
    ]:
        p = ROOT / rel
        data = p.read_bytes()
        print(f"\n--- {rel} ({len(data):,}B) entropy={entropy(data[:65536]):.2f} ---")
        print(hexdump(data, 96))


if __name__ == "__main__":
    main()
