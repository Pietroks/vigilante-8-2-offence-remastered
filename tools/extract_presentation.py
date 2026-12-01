#!/usr/bin/env python3
"""Export complete retail pilot artwork and soundtrack labels.

POSES.TBL: 55 records, 3 poses per roster entry, then "Not Available".
Each record has u16 width/height, a compressed TIM matte, word alignment,
then an MDEC v2 color image. Exporting only the TIM loses all character color.
The soundtrack title pointers are at RAM 0x800639B0 in SLUS_008.68.
CD playback at 0x8001D884 keeps the title index and adds 2 for CD-DA playback
on the retail game disc (the alternative +1 handles an audio disc).
"""
import hashlib
import json
import struct
import shutil
import subprocess
import tempfile
import re
from pathlib import Path

from PIL import Image
from remaster_vehicles import decode_tim

ROOT = Path(__file__).resolve().parents[1]
TITLE_TABLE = 0x541B0
# Keep existing IDs and paths: saved music preferences and cached MP3s use them.
MUSIC_IDS = [
    'route66_main', 'route66_alt', 'bayou_funk', 'harbor_groove',
    'launch_pad', 'nuclear_plant', 'alaska_pipeline', 'utah_ski_rush',
    'steel_mill', 'mojave_chase', 'coyote_ambush', 'omar_overdrive',
    'vigilante_strut', 'disco_inferno', 'final_showdown', 'garage_theme',
]


def read_music_metadata():
    exe = (ROOT / 'extracted/SLUS_008.68').read_bytes()
    titles = []
    for i in range(15):
        ptr = struct.unpack_from('<I', exe, TITLE_TABLE + i * 4)[0]
        offset = ptr - 0x80010000 + 0x800
        if not 0 <= offset < len(exe):
            raise ValueError('Invalid soundtrack title pointer')
        titles.append(exe[offset:exe.index(b'\0', offset)].decode('ascii'))
    return [dict(track=i + 2, id=music_id,
                 title=f'{i + 2:02d} • {titles[i]}' if i < len(titles) else '17 • Faixa 17 (CD-DA)',
                 title_source=f'SLUS_008.68:0x{TITLE_TABLE + i * 4:X}' if i < len(titles) else None,
                 role='garage' if i == 15 else 'arena', level=0.38 if i == 15 else 0.44)
            for i, music_id in enumerate(MUSIC_IDS)]


def read_pose_records():
    data = (ROOT / 'extracted/SHELL/POSES.TBL').read_bytes()
    count = struct.unpack_from('<I', data)[0]
    if count != 55:
        raise ValueError(f'Unexpected POSES.TBL record count: {count}')
    offsets = struct.unpack_from(f'<{count + 1}I', data, 4)
    if offsets[0] < 4 + (count + 1) * 4 or offsets[-1] > len(data):
        raise ValueError('Invalid POSES.TBL offsets')
    records = []
    for start, end in zip(offsets, offsets[1:]):
        if end <= start + 4:
            raise ValueError('Invalid pose record')
        width, height = struct.unpack_from('<HH', data, start)
        tim = start + 4
        image = decode_tim(data[tim:end])
        if image.size != (width, height):
            raise ValueError('Pose dimensions do not match TIM')
        position = tim + 8
        if struct.unpack_from('<I', data, tim + 4)[0] & 8:
            position += struct.unpack_from('<I', data, position)[0]
        position += struct.unpack_from('<I', data, position)[0]
        color_offset = (position + 3) & ~3
        if color_offset + 8 > end or data[color_offset + 2:color_offset + 4] != b'\x00\x38':
            raise ValueError('Missing MDEC color layer after pose matte')
        if struct.unpack_from('<H', data, color_offset + 6)[0] != 2:
            raise ValueError('Unsupported MDEC version')
        records.append(dict(width=width, height=height, mask=image,
                            record_offset=start, mask_offset=tim, color_offset=color_offset,
                            color_data=data[color_offset:end]))
    return data, records


def decode_pose_color(record):
    ffmpeg = shutil.which('ffmpeg') or r'C:\ffmpeg\bin\ffmpeg.exe'
    workspace = ROOT / 'assets_extracted/presentation'
    workspace.mkdir(parents=True, exist_ok=True)
    # image2pipe cannot frame this raw MDEC bitstream; image2 needs one file.
    with tempfile.TemporaryDirectory(dir=workspace) as temp:
        source = Path(temp) / 'pose.bs'
        source.write_bytes(record['color_data'])
        decoded = subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-f', 'image2',
            '-c:v', 'mdec', '-video_size', f"{record['width']}x{record['height']}",
            '-i', str(source), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
            capture_output=True, check=True)
    expected = record['width'] * record['height'] * 3
    if len(decoded.stdout) != expected:
        raise ValueError(f'MDEC decoded {len(decoded.stdout)} bytes, expected {expected}')
    return Image.frombytes('RGB', (record['width'], record['height']), decoded.stdout)


def compose_pose(record):
    image = decode_pose_color(record)
    image.putalpha(record['mask'].convert('L'))
    return image


def read_poses():
    data, records = read_pose_records()
    return data, [compose_pose(record) for record in records]


def read_pilot_profiles():
    data = (ROOT / 'extracted/SHELL/OPTTABLE.TBL').read_bytes()
    count = struct.unpack_from('<I', data)[0]
    offsets = struct.unpack_from(f'<{count + 1}I', data, 4)
    profiles = []
    for i in range(18):
        record = 18 + i
        raw = data[offsets[record]:offsets[record + 1]].decode('ascii').rstrip('\0')
        clean = re.sub(r'\\C[0-9A-F]{3}', '', raw).replace('\r', '\n')
        special = re.search(r'^Special\s+([^\n]+)', clean, re.M)
        age = re.search(r'^Ages?\s+([^\n]+)', clean, re.M)
        if not special or not age or 'Biography' not in clean:
            raise ValueError(f'Invalid pilot biography record {record}')
        biography = clean.split('Biography', 1)[1].strip().replace(' \\ ', ' — ')
        biography = re.sub(r'\n\s*\n+', '\n\n', biography)
        profiles.append(dict(vehicle_index=i, special_name=special[1].strip(), age=age[1].strip(),
                             biography=biography, profile_source='SHELL/OPTTABLE.TBL',
                             profile_record=record, profile_offset=offsets[record]))
    return profiles


def read_pilot_icons():
    data = (ROOT / 'extracted/SHELL/OPTTABLE.TBL').read_bytes()
    count = struct.unpack_from('<I', data)[0]
    offsets = struct.unpack_from(f'<{count + 1}I', data, 4)
    frames = []
    for i in range(18):
        sheet = decode_tim(data[offsets[i]:offsets[i + 1]])
        if sheet.size != (32, 96):
            raise ValueError(f'Unexpected native pilot icon dimensions: {sheet.size}')
        frames.append([sheet.crop((0, frame * 32, 32, (frame + 1) * 32)) for frame in range(3)])
    return frames


def read_faction_panels():
    data = (ROOT / 'extracted/SHELL/CHARSEL1.TBL').read_bytes()
    offsets = struct.unpack_from('<14I', data, 4)
    panels = []
    for i in range(9, 12):
        start, end = offsets[i:i + 2]
        width, height = struct.unpack_from('<HH', data, start)
        panels.append(decode_pose_color(dict(width=width, height=height, color_data=data[start + 4:end])))
    return panels


def main():
    data, records = read_pose_records()
    output = ROOT / 'web/public/assets/presentation'
    output.mkdir(parents=True, exist_ok=True)
    for i, record in enumerate(records):
        record['mask'].save(output / f'pose_{i:02d}.png', optimize=True)
        compose_pose(record).save(output / f'portrait_{i:02d}.png', optimize=True)
    manifest = dict(source='SHELL/POSES.TBL', source_sha256=hashlib.sha256(data).hexdigest(),
                    version=2, kind='native_selection_portraits', layers='TIM matte + MDEC v2 color',
                    pilots=[dict(vehicle_index=i, faction=['Vigilantes', 'Coyotes', 'Drifters'][i // 6],
                                 poses=[f'assets/presentation/portrait_{i * 3 + p:02d}.png' for p in range(3)],
                                 masks=[f'assets/presentation/pose_{i * 3 + p:02d}.png' for p in range(3)])
                            for i in range(18)],
                    records=[dict(index=i, record_offset=r['record_offset'], mask_offset=r['mask_offset'], color_offset=r['color_offset']) for i, r in enumerate(records)],
                    unavailable='assets/presentation/portrait_54.png')
    profiles = read_pilot_profiles()
    icons = read_pilot_icons()
    for pilot, profile, frames in zip(manifest['pilots'], profiles, icons):
        pilot.update(profile)
        pilot['icons'] = []
        for frame, image in enumerate(frames):
            filename = f"pilot_{pilot['vehicle_index']:02d}_icon_{frame}.png"
            image.save(output / filename, optimize=True)
            pilot['icons'].append(f'assets/presentation/{filename}')
        pilot['background'] = f"assets/presentation/faction_{pilot['vehicle_index'] // 6}.png"
    for i, panel in enumerate(read_faction_panels()):
        panel.save(output / f'faction_{i}.png', optimize=True)
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    names_module = ROOT / 'web/src/nativeSpecialNames.js'
    names_module.write_text('// Generated from SHELL/OPTTABLE.TBL records 18..35 by tools/extract_presentation.py.\n'
                            + 'export const NATIVE_SPECIAL_NAMES = Object.freeze('
                            + json.dumps([p['special_name'] for p in profiles], indent=2) + ');\n', encoding='utf-8')
    audio_path = ROOT / 'web/public/assets/audio/audio_manifest.json'
    if audio_path.exists():
        audio = json.loads(audio_path.read_text(encoding='utf-8'))
        metadata = {t['track']: t for t in read_music_metadata()}
        for track in audio['music']:
            track.update(metadata[track['track']])
        audio_path.write_text(json.dumps(audio, indent=2), encoding='utf-8')
    print(f'Exported {len(records)} complete TIM + MDEC portraits and original mattes.')


if __name__ == '__main__':
    main()
