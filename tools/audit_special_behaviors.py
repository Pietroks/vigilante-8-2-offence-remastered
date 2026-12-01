"""Reproducible, field-level evidence from retail special callbacks.

Only claims listed in EVIDENCE are established here. A verified loop or model
selection does not prove complete collision, damage or timing parity.
"""
import json
from pathlib import Path
from audit_specials import read_special_audit, reachable, word
from mips_disasm import disasm_word

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = {
    0: [('single_projectile_factory', 0x4F8, 'jal 0x00042408'), ('projectile_part_2', 0x4EC, 'addiu a2, zr, 2 (0x2)')],
    1: [('rare_rand_mask_3', 0x548, 'andi s1, v0, 0x3')],
    2: [('three_model_copies', 0x1228, 'slti v0, s2, 3')],
    3: [('target_required', 0x9A8, 'beq v1, zr, 0x000009D8')],
    4: [('two_objects', 0x1A40, 'slti v0, s3, 2'), ('linear_expansion', 0x1580, 'addiu v0, v0, 1024 (0x400)')],
    5: [('four_objects', 0x868, 'slti v0, s1, 4'), ('ufo_part_3', 0x768, 'addiu a1, zr, 3 (0x3)')],
    6: [('fifteen_beam_segments', 0x9DC, 'slti v0, s2, 15')],
    7: [('single_model_copy_factory', 0xE44, 'jal 0x0002C17C')],
    8: [('rearward_velocity', 0x370, 'subu a0, a0, v1'), ('damping_3968_over_4096', 0xF0, 'addiu v1, zr, 3968 (0xf80)')],
    10: [('stops_car_horizontal_x', 0xB68, 'sw zr, 128(s2)'), ('blade_part_2', 0xA2C, 'addiu a1, zr, 2 (0x2)'), ('dash_phase_50_ticks', 0x728, 'addiu a1, zr, 50 (0x32)'), ('dash_phase_30_ticks', 0x754, 'addiu a1, zr, 30 (0x1e)'), ('dash_phase_15_ticks', 0x76C, 'addiu a1, zr, 15 (0xf)')],
    11: [('ball_part_4', 0x738, 'addiu a1, zr, 4 (0x4)'), ('child_every_16_ticks', 0x4A4, 'andi v0, v0, 0xf'),
         ('controller_240_ticks', 0x634, 'addiu v0, zr, 240 (0xf0)')],
    12: [('busy_gate', 0x524, 'beq v0, zr, 0x00000550'), ('capture_window_239_ticks', 0x57C, 'addiu a1, zr, 239 (0xef)'), ('single_captured_actor', 0x2DC, 'sw v1, 116(s1)')],
    13: [('busy_gate', 0x1484, 'beq v0, zr, 0x000014B0'), ('opening_15_ticks', 0x14E4, 'addiu a1, zr, 15 (0xf)'), ('crush_contact_argument', 0x1020, 'addiu a3, zr, -150 (0xff6a)')],
    14: [('busy_gate', 0xD64, 'beq v0, zr, 0x00000DA0'), ('projectile_grow_29_ticks', 0xEC8, 'addiu a1, zr, 29 (0x1d)'), ('flight_120_ticks', 0xA1C, 'addiu v0, zr, 120 (0x78)'), ('horizontal_radius_squared_100', 0x3A8, 'slti v0, s1, 100')],
    15: [('activation_phase_1', 0xD74, 'addiu v0, zr, 1 (0x1)')],
    16: [('target_or_self', 0x149C, 'bne a1, zr, 0x000014B0')],
    17: [('target_or_self', 0xC18, 'bne v0, zr, 0x00000C24')],
}
CONTROLLER_PARTIAL = {10, 12, 13, 14}
LAUNCH_CORRECTED = {0, 1, 2, 3, 4, 5, 7, 8, 11}


def audit():
    result = []
    for record in read_special_audit():
        data = (ROOT / 'extracted' / record['source']).read_bytes()
        facts = []
        for claim, offset, expected in EVIDENCE.get(record['vehicle_index'], []):
            actual = disasm_word(offset, word(data, offset))
            if actual != expected:
                raise ValueError(f"{record['source']} {offset:#x}: expected {expected!r}, got {actual!r}")
            facts.append(dict(claim=claim, file_offset=f'0x{offset:X}', instruction=actual, word=f'{word(data, offset):08X}'))
        offsets = reachable(data, record['fire_entry'])
        allocators = [f'0x{o:X}' for o in sorted(offsets) if o + 4 <= len(data)
                      and word(data, o) >> 26 == 3 and (word(data, o) & 0x3FFFFFF) << 2 in (0x2C17C, 0x42408)]
        result.append(dict(vehicle_index=record['vehicle_index'], source=record['source'], source_sha256=record['source_sha256'],
                           fire_entry=f"0x{record['fire_entry']:X}", allocation_sites=allocators, evidence=facts,
                           implementation='controller_structure_partial' if record['vehicle_index'] in CONTROLLER_PARTIAL else 'launch_structure_partial' if record['vehicle_index'] in LAUNCH_CORRECTED else 'reconstruction_pending',
                           full_behavior_verified=False, remaining=['native damage', 'native timing conversion', 'full controller/collision state machine']))
    return result


if __name__ == '__main__':
    records = audit()
    (ROOT / 'docs/native_special_behaviors.json').write_text(json.dumps({'scope': 'Field-level native evidence; no complete special is certified', 'vehicles': records}, indent=2), encoding='utf-8')
    print(f'Audited {len(records)} callbacks with instruction-checked claims; {len(LAUNCH_CORRECTED)} launch structures and {len(CONTROLLER_PARTIAL)} controllers partially ported.')
