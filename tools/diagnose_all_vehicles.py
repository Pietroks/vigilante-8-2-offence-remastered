#!/usr/bin/env python3
"""Diagnose part trees, unreferenced meshes, wheel sockets, and untextured faces across all 18 vehicles."""

from __future__ import annotations

import collections
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'extracted'
FACE_SIZES = [12, 32, 20, 32, 12, 24, 12, 24, 16, 28, 12, 28, 24, 24, 0, 24]


def extract_xobfs(path: Path) -> list[bytes]:
    raw = path.read_bytes()
    out, pos = [], 0
    while True:
        idx = raw.find(b"XOBFBIN ", pos)
        if idx < 0:
            break
        sz = struct.unpack_from(">I", raw, idx + 8)[0]
        out.append(raw[idx + 12 : idx + 12 + sz])
        pos = idx + 12 + sz
    return out


def read_roster() -> list[str]:
    exe = (ROOT / "SLUS_008.68").read_bytes()
    code = exe[0x800:]
    base = 0x80010000
    names = []
    for i in range(18):
        _, _, _, p_veh = struct.unpack_from("<4I", code, 0x8006383C - base + i * 16)
        end = code.find(b"\x00", p_veh - base)
        names.append(code[p_veh - base : end].decode("ascii"))
    return names


def main() -> None:
    names = read_roster()
    xobfs = extract_xobfs(ROOT / "SHELL/VEHICLES.EXP")

    print("=== DIAGNOSTIC ACROSS ALL 18 VEHICLES (SHELL/VEHICLES.EXP) ===")
    for vi in range(18):
        b = xobfs[vi]
        nm, om, nc, oc, nt, ot, np_, fl = struct.unpack_from("<8I", b, 0)
        parts = [struct.unpack_from("<Hhiiihhhhhh", b, 0x1C + pi * 28) for pi in range(np_)]

        # Check which part indices are reachable from part[0] and part[0].next
        def collect_tree(start_idx: int, follow_root_next: bool = False):
            reached_parts = set()
            reached_meshes = set()
            wheel_nodes = []
            def dfs(idx: int, depth: int, allow_sib: bool, under_wheel: bool):
                cur = idx
                while 0 <= cur < np_ and cur not in reached_parts:
                    reached_parts.add(cur)
                    pid, cidx, x, y, z, rx, ry, rz, ex, nxt, chd = parts[cur]
                    if pid < 0x07FF and pid < nm:
                        reached_meshes.add(pid)
                    is_w = pid in (0x8000, 0x8001, 0x8002, 0x8003)
                    if is_w:
                        wheel_nodes.append((cur, hex(pid), depth, under_wheel, (x, y, z), chd))
                    if chd >= 0:
                        dfs(chd, depth + 1, True, under_wheel or is_w)
                    if not allow_sib:
                        break
                    cur = nxt
            dfs(start_idx, 0, follow_root_next, False)
            return reached_parts, reached_meshes, wheel_nodes

        r0_p, r0_m, r0_w = collect_tree(0, False)
        r1_idx = parts[0][9]
        r1_p, r1_m, r1_w = collect_tree(r1_idx, False) if r1_idx >= 0 else (set(), set(), [])
        all_reached_parts = r0_p | r1_p
        all_reached_meshes = r0_m | r1_m
        missing_parts = sorted(set(range(np_)) - all_reached_parts)
        missing_meshes = sorted(set(range(nm)) - all_reached_meshes)

        # Count face types and untextured ratios
        moffs = struct.unpack_from(f"<{nm + 1}I", b, om)
        ft_cnt = collections.Counter()
        cmd_hi_cnt = collections.Counter()
        tex_none = 0
        tex_ok = 0
        tex_oob = 0
        for mi in range(nm):
            m = b[om + moffs[mi] : om + moffs[mi + 1]]
            nv, ov, nn, on, nf, of, sh, hi, rad = struct.unpack_from("<6IBBH", m, 0)
            fp = of
            for _ in range(nf):
                cmd = m[fp + 3]
                ft = cmd & 0xF
                ft_cnt[ft] += 1
                cmd_hi_cnt[hex(cmd & 0xF0)] += 1
                if ft == 0xA:
                    cnt = struct.unpack_from("<H", m, fp + 10)[0]
                    fp += 12 + cnt * 8
                    continue
                if ft in (1, 3, 5, 7, 9, 13, 15):
                    uoff = 16 if ft == 9 else 12
                    tid = struct.unpack_from("<H", m, fp + uoff + 10)[0] & 0x3FFF
                    if tid < nt:
                        tex_ok += 1
                    else:
                        tex_oob += 1
                else:
                    tex_none += 1
                fp += FACE_SIZES[ft]

        nested_wheels = sum(1 for w in r0_w + r1_w if w[3])
        print(
            f"[{vi:02d}] {names[vi]:20s} nm={nm:2d} np={np_:2d} | "
            f"miss_p={len(missing_parts):2d} miss_m={len(missing_meshes):2d} | "
            f"w_r0={len(r0_w)} w_r1={len(r1_w)} nested_w={nested_wheels} | "
            f"tex={tex_ok:3d} untex={tex_none:3d} oob={tex_oob} | ft={dict(sorted(ft_cnt.items()))}"
        )
        if missing_meshes:
            print(f"      MISSING MESHES: {missing_meshes}")
        if missing_parts:
            print(f"      MISSING PARTS : {missing_parts[:15]}")
        if nested_wheels:
            print(f"      NESTED WHEELS r0={r0_w[:6]}")

    # Deep dump of Dakota Stunt Cycle (index 2) and Thunderbolt (index 1) and Palomino (index 6) and Tsunami (index 10)
    for target_vi in (1, 2, 6, 10, 12, 13, 16):
        b = xobfs[target_vi]
        nm, om, nc, oc, nt, ot, np_, fl = struct.unpack_from("<8I", b, 0)
        parts = [struct.unpack_from("<Hhiiihhhhhh", b, 0x1C + pi * 28) for pi in range(np_)]
        print(f"\n=== FULL PART TREE: [{target_vi:02d}] {names[target_vi]} (nm={nm}, np={np_}) ===")
        for pi, (pid, cidx, x, y, z, rx, ry, rz, ex, nxt, chd) in enumerate(parts):
            print(f"  [{pi:02d}] id=0x{pid:04X} cidx={cidx:3d} pos=({x:7d},{y:7d},{z:7d}) rot=({rx:5d},{ry:5d},{rz:5d}) ex=0x{ex&0xFFFF:04X} nxt={nxt:3d} chd={chd:3d}")


if __name__ == "__main__":
    main()
