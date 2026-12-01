#!/usr/bin/env python3
"""Convert retail XA/STR to browser media, preserving channel identities.

Reads raw sectors from the disc; never treats ISO 2048-byte payloads as XA.
Voice channels are demultiplexed using the actual XA subheader, not FFmpeg's
stream discovery order. Original Quest results choose 2*random(3)+outcome:
SLUS 0x80013268..0x80013290, with 0=win, 1=loss (gp+0x33).
"""
import argparse
import hashlib
import json
import shutil
import struct
import subprocess
from pathlib import Path

from extract_iso import DEFAULT_BIN, read_sector_m2f1, read_sector_raw, walk_iso_dir

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'web/public/assets/media'
FFMPEG = shutil.which('ffmpeg') or r'C:\ffmpeg\bin\ffmpeg.exe'
FFPROBE = shutil.which('ffprobe') or r'C:\ffmpeg\bin\ffprobe.exe'


def read_pilots():
    exe = (ROOT / 'extracted/SLUS_008.68').read_bytes()
    def text(ptr):
        off = ptr - 0x80010000 + 0x800
        return exe[off:exe.index(b'\0', off)].decode('ascii')
    return [dict(vehicle_index=i, stem=text(struct.unpack_from('<I', exe, 0x5403C + i * 16)[0]).upper(),
                 driver=text(struct.unpack_from('<I', exe, 0x5403C + i * 16 + 8)[0])) for i in range(18)]


def split_xa_channels(data):
    if len(data) % 2352:
        raise ValueError('Truncated XA sector')
    channels = {}
    for offset in range(0, len(data), 2352):
        sector = data[offset:offset + 2352]
        if sector[15] != 2 or sector[16:20] != sector[20:24]:
            raise ValueError('Invalid XA sector/subheader')
        file_id, channel, submode, coding = sector[16:20]
        if submode & 0x04:  # audio; excludes padding/video sectors
            channels.setdefault((file_id, channel), bytearray()).extend(sector)
    return {key: bytes(value) for key, value in channels.items()}


def probe(path):
    return json.loads(subprocess.check_output([FFPROBE, '-v', 'error', '-show_entries',
        'format=duration,size:stream=codec_name,width,height,channels,sample_rate,r_frame_rate',
        '-of', 'json', str(path)], text=True))


def encode(source, destination, video=False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if not destination.exists() or destination.stat().st_size == 0:
        # A failed encode never leaves a partially valid destination for the next run.
        pending = destination.with_suffix('.pending' + destination.suffix)
        options = (['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-profile:v', 'main',
                    '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-threads', '2',
                    '-vf', 'setsar=1', '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-movflags', '+faststart']
                   if video else ['-map', '0:a:0', '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '80k'])
        subprocess.run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'psxstr',
                        '-i', str(source), *options, str(pending)], check=True)
        pending.replace(destination)
    info = probe(destination)
    return dict(file=destination.relative_to(ROOT / 'web/public').as_posix(),
                duration=round(float(info['format']['duration']), 3), size=destination.stat().st_size,
                streams=info['streams'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--voices-only', action='store_true')
    parser.add_argument('--videos-only', action='store_true')
    args = parser.parse_args()
    if args.voices_only and args.videos_only:
        parser.error('Choose only one media subset')
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUTPUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    pilots = read_pilots()
    with DEFAULT_BIN.open('rb') as disc:
        pvd = read_sector_m2f1(disc, 16)
        entries = walk_iso_dir(disc, struct.unpack_from('<I', pvd, 158)[0], struct.unpack_from('<I', pvd, 166)[0])
        def extract(entry):
            target = ROOT / 'extracted' / entry['path']
            count = (entry['size'] + 2047) // 2048
            # Verify source even if already extracted: don't rely only on file size.
            data = b''.join(read_sector_raw(disc, entry['lba'] + i) for i in range(count))
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists() or hashlib.sha256(target.read_bytes()).digest() != hashlib.sha256(data).digest():
                target.write_bytes(data)
            return target, data

        if not args.videos_only:
            voices = []
            for pilot in pilots:
                entry = next(e for e in entries if e['path'] == f"SHARED/{pilot['stem']}.XA")
                _, data = extract(entry)
                channels = split_xa_channels(data)
                clips = []
                for (file_id, channel), payload in sorted(channels.items()):
                    # 6/7 are empty terminators in some banks; don't invent dialogue for them.
                    if len(payload) <= 2352:
                        continue
                    raw = ROOT / 'assets_extracted/media' / f"{pilot['stem']}_{channel}.xa"
                    raw.parent.mkdir(parents=True, exist_ok=True)
                    raw.write_bytes(payload)
                    media = encode(raw, OUTPUT / 'voices' / f"{pilot['stem'].lower()}_{channel}.mp3")
                    clips.append(dict(channel=channel, file_id=file_id,
                                      outcome=('win' if channel % 2 == 0 else 'loss') if channel < 6 else None,
                                      sector_count=len(payload) // 2352, **media))
                voices.append(dict(**pilot, source=entry['path'], source_sha256=hashlib.sha256(data).hexdigest(), clips=clips))
                print(f"XA {pilot['stem']}: {len(clips)} clips", flush=True)
            manifest['voices'] = voices

        if not args.voices_only:
            videos = []
            for entry in entries:
                if not entry['path'].endswith('.STR'):
                    continue
                source, data = extract(entry)
                stem = source.stem
                pilot = next((p for p in pilots if p['stem'] == stem), None)
                kind = 'ending' if pilot else 'demo' if stem.startswith('DEMO') else 'intro' if stem == 'INTRO' else 'logo'
                label = f"Final de {pilot['driver']}" if pilot else f'Demonstração {stem[4:]}' if kind == 'demo' else {'INTRO': 'Introdução', 'ACTLOGO': 'Activision', 'LUXOFLUX': 'Luxoflux'}[stem]
                media = encode(source, OUTPUT / 'videos' / f'{stem.lower()}.mp4', video=True)
                videos.append(dict(id=stem.lower(), kind=kind, label=label, vehicle_index=pilot['vehicle_index'] if pilot else None,
                                   source=entry['path'], source_sha256=hashlib.sha256(data).hexdigest(), **media))
                print(f"STR {stem}: {media['duration']}s, {media['size'] // 1024} KiB", flush=True)
            manifest['videos'] = videos
    manifest['source'] = 'Retail USA SLUS_008.68'
    manifest.setdefault('voices', [])
    manifest.setdefault('videos', [])
    manifest['voice_rule'] = dict(routine='0x80013268..0x80013290', win_channels=[0, 2, 4], loss_channels=[1, 3, 5])
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
