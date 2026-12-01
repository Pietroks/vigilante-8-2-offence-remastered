#!/usr/bin/env python3
"""Inventory native special callbacks and distinguish launch from later sounds.

This is control-flow inspection, not a decompiler or a proof of damage/timing.
Offsets refer to the unrelocated retail DLL file. Event 12 is the firing path.
Only direct sound calls with a locally constant ID/bank are classified.
"""
import hashlib
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOUND_WRAPPERS = {0x1E14C: ('2d', False), 0x1E188: ('2d', False),
                  0x1E580: ('3d', False), 0x1E5D4: ('3d_2x', False), 0x1E628: ('3d', True)}


def word(data, offset):
    return struct.unpack_from('<I', data, offset)[0]


def branch_target(offset, instruction):
    signed = struct.unpack('<h', struct.pack('<H', instruction & 65535))[0]
    return offset + 4 + signed * 4


def fire_entry(data):
    callback = word(data, 20)
    for offset in range(callback, callback + 160, 4):
        if word(data, offset) == 0x00400008:  # jr v0, jump-table dispatcher
            for previous in range(offset - 4, max(callback, offset - 60) - 1, -4):
                instruction = word(data, previous)
                if instruction >> 26 == 9 and instruction >> 16 & 31 == 2 and instruction >> 21 & 31 == 2:
                    table = instruction & 65535
                    target = word(data, table + 12 * 4)
                    if callback <= target < word(data, 0):
                        return target
        if word(data, offset) == 0x2402000C:  # v0 = event 12, explicit dispatcher
            following = word(data, offset + 4)
            if following >> 26 == 4 and {following >> 21 & 31, following >> 16 & 31} == {2, 5}:
                return branch_target(offset + 4, following)
    raise ValueError('Unsupported special dispatcher')


def reachable(data, start):
    pending, visited = [start], set()
    end = word(data, 0)  # relocation records follow native code/data
    while pending:
        offset = pending.pop()
        if offset in visited or not 0 <= offset < end:
            continue
        visited.add(offset)
        instruction = word(data, offset)
        op = instruction >> 26
        if op == 0 and instruction & 63 in (8, 9):  # jr/jalr: do not invent indirect targets
            visited.add(offset + 4)
        elif op == 2:
            visited.add(offset + 4)
            pending.append((instruction & 0x3FFFFFF) << 2)
        elif op in (1, 4, 5, 6, 7):
            visited.add(offset + 4)
            pending.extend([offset + 8, branch_target(offset, instruction)])
        elif op == 3:
            visited.add(offset + 4)
            pending.append(offset + 8)
        else:
            pending.append(offset + 4)
    return visited


def sound_calls(data):
    calls = []
    for offset in range(0, word(data, 0), 4):
        instruction = word(data, offset)
        target = (instruction & 0x3FFFFFF) << 2
        if instruction >> 26 != 3 or target not in SOUND_WRAPPERS:
            continue
        sound_id, bank = None, None
        for previous in range(max(0, offset - 44), offset + 8, 4):
            value = word(data, previous)
            op, source, dest = value >> 26, value >> 21 & 31, value >> 16 & 31
            if dest == 6 and op in (9, 13) and source == 0:
                sound_id = value & 65535
            elif (dest == 6 and op in (9, 13, 35, 36)) or (op == 0 and value >> 11 & 31 == 6):
                sound_id = None
            if op == 35 and dest == 5:
                bank = 'shared' if value & 65535 == 0xB41C else 'vehicle' if value & 65535 == 12 else None
        mode, jitter = SOUND_WRAPPERS[target]
        calls.append(dict(offset=offset, wrapper=f'0x800{target:05X}', bank=bank, id=sound_id, mode=mode, jitter=jitter))
    return calls


def read_special_audit():
    exe = (ROOT / 'extracted/SLUS_008.68').read_bytes()
    records = []
    for index in range(18):
        ptr = word(exe, 0x5403C + index * 16 + 4)
        offset = ptr - 0x80010000 + 0x800
        dll = exe[offset:exe.index(b'\0', offset)].decode().upper() + '.DLL'
        data = (ROOT / 'extracted/SHARED' / dll).read_bytes()
        entry = fire_entry(data)
        launch = reachable(data, entry)
        calls = sound_calls(data)
        for call in calls:
            call['phase'] = 'fire' if call['offset'] in launch else 'other'
        records.append(dict(vehicle_index=index, source=f'SHARED/{dll}', source_sha256=hashlib.sha256(data).hexdigest(),
                            callback=word(data, 20), fire_entry=entry, sound_calls=calls,
                            # Voice [2] is handled separately. Target-lock/UI callbacks are not weapon fire sounds.
                            fire_samples=[c for c in calls if c['phase'] == 'fire' and c['bank'] == 'vehicle' and c['id'] is not None and c['id'] >= 3],
                            behavior_verified=False))
    return records


def main():
    records = read_special_audit()
    report = ROOT / 'docs/native_specials_audit.json'
    report.write_text(json.dumps(dict(scope='Direct native audio calls; damage, timing and indirect effects remain unverified', vehicles=records), indent=2), encoding='utf-8')
    path = ROOT / 'web/public/assets/audio/audio_manifest.json'
    manifest = json.loads(path.read_text())
    for vehicle, record in zip(manifest['vehicles'], records):
        vehicle['special_recipe']['fire_samples'] = record['fire_samples']
    path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(f'Audited {len(records)} native special dispatchers; updated launch audio metadata.')


if __name__ == '__main__':
    main()
