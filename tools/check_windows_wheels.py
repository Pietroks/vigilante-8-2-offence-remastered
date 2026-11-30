#!/usr/bin/env python3
"""Check 0x0C glass behind transparent frames, wheel-to-chassis Y alignment, and undercarriage/axle meshes."""

from __future__ import annotations

import struct
from pathlib import Path

from remaster_vehicles import (
    FACE_SIZES,
    WORLD_SCALE,
    decode_tim,
    extract_xobf_bins,
    parse_xobf,
    read_vehicle_roster_from_exe,
)

ROOT = Path(__file__).resolve().parents[1] / 'extracted'


def main() -> None:
    roster = read_vehicle_roster_from_exe()
    xobfs = extract_xobf_bins(ROOT / "SHELL/VEHICLES.EXP")
    wheels_xobf = parse_xobf(xobfs[18])

    print("=== 1) CHECKING 0x0C (0x3FFF) OVERLAPPING TRANSPARENT TEXTURES (WINDOWS!) ===")
    for info in roster:
        vi = info["index"]
        name = info["name"]
        b = xobfs[vi]
        nm, om, nc, oc, nt, ot, np_, fl = struct.unpack_from("<8I", b, 0)
        toffs = struct.unpack_from(f"<{nt + 1}I", b, ot)
        tex_has_alpha = []
        for ti in range(nt):
            im = decode_tim(b[ot + toffs[ti] : ot + toffs[ti + 1]])
            tex_has_alpha.append(im.getchannel("A").getextrema()[0] < 255)
        moffs = struct.unpack_from(f"<{nm + 1}I", b, om)
        c0c_alpha = 0
        c0c_opaque = 0
        c1c_alpha = 0
        c0c_standalone = 0
        for mi in range(nm):
            m = b[om + moffs[mi] : om + moffs[mi + 1]]
            nv, ov, nn, on, nf, of, sh, hi, rad = struct.unpack_from("<6IBBH", m, 0)
            tri_alpha: dict[tuple[int, int, int], bool] = {}
            c_list = []
            fp = of
            for _ in range(nf):
                cmd = m[fp + 3]
                ft = cmd & 0xF
                v0, v1, v2 = struct.unpack_from("<HHH", m, fp + 4)
                tri = tuple(sorted((v0, v1, v2)))
                if ft == 0xA:
                    fp += 12 + struct.unpack_from("<H", m, fp + 10)[0] * 8
                    continue
                if ft in (1, 3, 5, 7, 9, 11, 13, 15):
                    uoff = 16 if ft in (9, 11) else 12
                    tid = struct.unpack_from("<H", m, fp + uoff + 10)[0] & 0x3FFF
                    if tid < nt:
                        tri_alpha[tri] = tri_alpha.get(tri, False) or tex_has_alpha[tid]
                elif ft == 0xC:
                    tw = struct.unpack_from("<H", m, fp + 16)[0]
                    c_list.append((cmd, tw, tri))
                fp += FACE_SIZES[ft]
            for cmd, tw, tri in c_list:
                if tri in tri_alpha:
                    if cmd == 0x0C:
                        if tri_alpha[tri]:
                            c0c_alpha += 1
                        else:
                            c0c_opaque += 1
                    elif cmd == 0x1C and tri_alpha[tri]:
                        c1c_alpha += 1
                elif cmd == 0x0C:
                    c0c_standalone += 1
        print(
            f"  [{vi:02d}] {name:19s}: 0x0C_on_ALPHA={c0c_alpha:3d}  0x0C_on_OPAQUE={c0c_opaque:3d}  "
            f"0x0C_standalone={c0c_standalone:2d}  0x1C_on_ALPHA={c1c_alpha:3d}"
        )

    print("\n=== 2) BODY BOTTOM vs WHEEL CENTER & TOP (METERS, +Y UP) ===")
    for info in roster:
        vi = info["index"]
        name = info["name"]
        vx = parse_xobf(xobfs[vi])
        parts = vx["parts"]
        body_ys = []
        body_xs = []
        w_ys = []
        w_xs = []
        w_rads = []
        cur = parts[0]["child"]
        while 0 <= cur < len(parts):
            p = parts[cur]
            ny = -p["pos"][1] * WORLD_SCALE
            nx = -p["pos"][0] * WORLD_SCALE
            pid = p["id"]
            if (pid & 0x8000) == 0 and (pid & 0x07FF) != 0x07FF:
                mid = pid & 0x07FF
                if mid < len(vx["meshes"]):
                    for vx_, vy_, _ in vx["meshes"][mid]["verts"]:
                        body_ys.append(ny + vy_)
                        body_xs.append(nx + vx_)
            elif pid in (0x8000, 0x8001, 0x8002, 0x8003):
                w_ys.append(ny)
                w_xs.append(abs(nx))
                widx = info["front_wheel_mesh"] if pid in (0x8000, 0x8001) else info["rear_wheel_mesh"]
                if widx < len(wheels_xobf["meshes"]) and p["child"] < 0:
                    wy_vals = [y for _, y, _ in wheels_xobf["meshes"][widx]["verts"]]
                    w_rads.append((max(wy_vals) - min(wy_vals)) * 0.5)
            cur = p["next"]
        if body_ys and w_ys:
            bmin, bmax = min(body_ys), max(body_ys)
            bhalfx = max(abs(x) for x in body_xs)
            wy_avg = sum(w_ys) / len(w_ys)
            wx_avg = sum(w_xs) / len(w_xs)
            rad = sum(w_rads) / len(w_rads) if w_rads else 0.0
            print(
                f"  [{vi:02d}] {name:19s}: body_y=({bmin:+.2f}..{bmax:+.2f}) w_y={wy_avg:+.2f} "
                f"w_rad={rad:.2f} (body_min-w_y={bmin - wy_avg:+.2f}m) | body_halfW={bhalfx:.2f} w_X={wx_avg:.2f}"
            )

    print("\n=== 3) CHECKING SHARED/COMMON.EXP[18] FOR AXLES/SUSPENSION MESHES ===")
    common_xobfs = extract_xobf_bins(ROOT / "SHARED/COMMON.EXP")
    c18 = parse_xobf(common_xobfs[18])
    print(f"COMMON.EXP[18]: meshes={len(c18['meshes'])}, parts={len(c18['parts'])}, tex={len(c18['textures'])}")
    for mi in range(58, len(c18["meshes"])):
        m = c18["meshes"][mi]
        xs = [v[0] for v in m["verts"]]
        ys = [v[1] for v in m["verts"]]
        zs = [v[2] for v in m["verts"]]
        print(
            f"  c18 mesh[{mi:02d}] nv={len(m['verts']):3d} nf={len(m['faces']):3d} "
            f"x=({min(xs):+.2f}..{max(xs):+.2f}) y=({min(ys):+.2f}..{max(ys):+.2f}) z=({min(zs):+.2f}..{max(zs):+.2f})"
        )


if __name__ == "__main__":
    main()
