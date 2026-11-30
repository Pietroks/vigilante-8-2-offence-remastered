#!/usr/bin/env python3
"""
Extract files from a PlayStation 1 Mode 2 / 2352-byte sector BIN track.

Usage:
    python tools/extract_iso.py [--include-media]
"""

from __future__ import annotations

import argparse
import os
import struct
from pathlib import Path

SECTOR_RAW = 2352
USER_OFFSET_M2F1 = 24  # 12 sync + 4 header + 8 subheader
USER_SIZE_M2F1 = 2048

DEFAULT_BIN = Path(__file__).resolve().parents[1] / 'Vigilante 8 - 2nd Offense (USA)' / 'Vigilante 8 - 2nd Offense (USA) (Track 01).bin'
DEFAULT_OUT = Path(__file__).resolve().parents[1] / 'extracted'


def read_sector_m2f1(f, lba: int) -> bytes:
    f.seek(lba * SECTOR_RAW)
    raw = f.read(SECTOR_RAW)
    if len(raw) < SECTOR_RAW:
        raise EOFError(f"Unexpected EOF at LBA {lba}")
    mode = raw[15]
    if mode == 2:
        return raw[USER_OFFSET_M2F1 : USER_OFFSET_M2F1 + USER_SIZE_M2F1]
    if mode == 1:
        return raw[16 : 16 + USER_SIZE_M2F1]
    return raw[:USER_SIZE_M2F1]


def read_sector_raw(f, lba: int) -> bytes:
    f.seek(lba * SECTOR_RAW)
    raw = f.read(SECTOR_RAW)
    if len(raw) < SECTOR_RAW:
        raise EOFError(f"Unexpected EOF at LBA {lba}")
    return raw


def walk_iso_dir(f, lba: int, size: int, prefix: str = "") -> list[dict]:
    sectors = (size + USER_SIZE_M2F1 - 1) // USER_SIZE_M2F1
    data = b"".join(read_sector_m2f1(f, lba + i) for i in range(sectors))
    pos = 0
    entries = []
    while pos < size:
        rec_len = data[pos]
        if rec_len == 0:
            pos = ((pos // USER_SIZE_M2F1) + 1) * USER_SIZE_M2F1
            continue
        ext_lba = struct.unpack_from("<I", data, pos + 2)[0]
        ext_len = struct.unpack_from("<I", data, pos + 10)[0]
        flags = data[pos + 25]
        name_len = data[pos + 32]
        name_bytes = data[pos + 33 : pos + 33 + name_len]
        xa_off = pos + 33 + name_len + (1 - (name_len % 2))
        xa_sig = data[xa_off + 6 : xa_off + 8] if xa_off + 8 <= pos + rec_len else b""
        xa_attr = struct.unpack_from(">H", data, xa_off + 4)[0] if xa_sig == b"XA" else 0
        pos += rec_len

        if name_bytes in (b"\x00", b"\x01"):
            continue
        name = name_bytes.decode("ascii", "ignore").split(";")[0]
        is_dir = bool(flags & 2)
        is_form2 = bool(xa_attr & 0x2000)  # Mode 2 Form 2 (STR/XA)
        rel_path = f"{prefix}/{name}" if prefix else name
        entries.append(
            {
                "path": rel_path,
                "is_dir": is_dir,
                "lba": ext_lba,
                "size": ext_len,
                "xa_attr": xa_attr,
                "is_form2": is_form2,
            }
        )
        if is_dir:
            entries.extend(walk_iso_dir(f, ext_lba, ext_len, rel_path))
    return entries


def extract(bin_path: Path, out_dir: Path, include_media: bool = False) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    with bin_path.open("rb") as f:
        pvd = read_sector_m2f1(f, 16)
        assert pvd[1:6] == b"CD001", "Not a valid ISO9660 image"
        vol_id = pvd[40:72].decode("ascii", "ignore").strip()
        root_rec = pvd[156 : 156 + 34]
        root_lba = struct.unpack_from("<I", root_rec, 2)[0]
        root_size = struct.unpack_from("<I", root_rec, 10)[0]

        entries = walk_iso_dir(f, root_lba, root_size)
        extracted_files = 0
        skipped_media = 0
        total_bytes = 0

        for entry in entries:
            dest = out_dir / entry["path"]
            if entry["is_dir"]:
                dest.mkdir(parents=True, exist_ok=True)
                continue

            if entry["is_form2"] and not include_media:
                skipped_media += 1
                continue

            dest.parent.mkdir(parents=True, exist_ok=True)
            sectors = (entry["size"] + USER_SIZE_M2F1 - 1) // USER_SIZE_M2F1

            if entry["is_form2"]:
                # Save raw 2352-byte sectors for STR/XA files so decoders have subheaders
                with dest.open("wb") as out_f:
                    for i in range(sectors):
                        out_f.write(read_sector_raw(f, entry["lba"] + i))
                total_bytes += sectors * SECTOR_RAW
            else:
                remaining = entry["size"]
                with dest.open("wb") as out_f:
                    for i in range(sectors):
                        chunk = read_sector_m2f1(f, entry["lba"] + i)
                        to_write = min(remaining, USER_SIZE_M2F1)
                        out_f.write(chunk[:to_write])
                        remaining -= to_write
                total_bytes += entry["size"]

            extracted_files += 1

    print(f"Volume: {vol_id}")
    print(f"Extracted {extracted_files} files ({total_bytes / (1024 * 1024):.2f} MB) to {out_dir}")
    if skipped_media:
        print(f"Skipped {skipped_media} Mode 2 Form 2 media files (.STR/.XA). Pass --include-media to extract them.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract PS1 Track 01 ISO9660 files.")
    parser.add_argument("--bin", type=Path, default=DEFAULT_BIN)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--include-media", action="store_true", help="Also extract raw .STR/.XA files")
    args = parser.parse_args()
    extract(args.bin, args.out, include_media=args.include_media)


if __name__ == "__main__":
    main()
