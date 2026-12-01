"""Export Meteor Crater objectives and pilot briefings from the retail QUEST.BIN."""
from __future__ import annotations

import json
import struct
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def extract_route66_quests(source: Path | None = None) -> dict:
    data = (source or PROJECT_ROOT / 'extracted' / 'QUEST.BIN').read_bytes()

    def text(offset: int) -> str:
        return data[offset:data.index(0, offset)].decode('ascii').replace('\x0c', '').strip()

    factions = []
    for index, (name, kind) in enumerate((('Vigilantes', 'briefcase'), ('Coyotes', 'bomb'), ('Drifters', 'gas'))):
        table = struct.unpack_from('<I', data, 4 + index * 4)[0]
        for stage in range(struct.unpack_from('<I', data, table)[0]):
            offset = table + 4 + stage * 20
            level, object_count, flags, required = struct.unpack_from('<4B', data, offset)
            if level != 0:  # Arizona / ROUTE66
                continue
            objects, objectives = struct.unpack_from('<2I', data, offset + 12)
            ids = struct.unpack_from(f'<{object_count}H', data, objects)
            factions.append({
                'name': name, 'kind': kind, 'required': required,
                'object_ids': list(ids[:required]), 'stage_object_ids': list(ids),
                'unmapped_object_ids': list(ids[required:]),
                'raw_flags': flags,
                'raw_secondary_bytes': list(data[offset + 4:offset + 6]),
                'raw_target_words': list(struct.unpack_from('<3H', data, offset + 6)),
                'objectives': text(objectives), 'source_offset': offset,
            })
            break
        else:
            raise ValueError(f'Missing Arizona quest for {name}')

    pilots = []
    for index in range(struct.unpack_from('<I', data)[0]):
        table = struct.unpack_from('<I', data, 16 + index * 4)[0]
        if not table:  # The three bonus pilots have no story records on this disc.
            pilots.append({'vehicle_index': index, 'briefing': '', 'source_offset': None})
            continue
        # The eight 12-byte pilot records follow the faction's stage order.
        briefing = struct.unpack_from('<I', data, table + 8)[0]
        pilots.append({'vehicle_index': index, 'briefing': text(briefing), 'source_offset': briefing})
    return {'source': 'QUEST.BIN', 'factions': factions, 'pilots': pilots}


if __name__ == '__main__':
    target = PROJECT_ROOT / 'web/public/assets/arenas/route66/arena.json'
    meta = json.loads(target.read_text(encoding='utf-8'))
    meta['quest_definitions'] = extract_route66_quests()
    target.write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print('Exported 3 faction quests and 18 pilot entries (15 retail briefings, 3 absent).')
