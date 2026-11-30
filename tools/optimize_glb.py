"""Losslessly compress generated HD GLBs with EXT_texture_webp and buffer deduplication.

No mesh, material, animation, image dimensions or decoded RGBA pixels are changed.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import struct
from functools import lru_cache
from pathlib import Path

from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[1]


@lru_cache(maxsize=128)
def compress_png(payload: bytes) -> tuple[bytes, str]:
    with Image.open(io.BytesIO(payload)) as image:
        rgba = image.convert('RGBA')
        out = io.BytesIO()
        rgba.save(out, format='WEBP', lossless=True, exact=True, method=4)
        result = out.getvalue()
        # Preserve even the RGB channels of fully transparent texels.
        with Image.open(io.BytesIO(result)) as check:
            if check.convert('RGBA').tobytes() != rgba.tobytes():
                raise ValueError('Lossless WebP pixel verification failed')
    return (result, 'image/webp') if len(result) < len(payload) else (payload, 'image/png')


def read_glb(data: bytes) -> tuple[dict, bytes]:
    magic, version, size = struct.unpack_from('<3I', data)
    if magic != 0x46546C67 or version != 2 or size != len(data):
        raise ValueError('Invalid GLB header')
    length, tag = struct.unpack_from('<2I', data, 12)
    if tag != 0x4E4F534A:
        raise ValueError('Missing JSON chunk')
    doc = json.loads(data[20:20 + length])
    start = 20 + length
    bin_length, bin_tag = struct.unpack_from('<2I', data, start)
    if bin_tag != 0x004E4942:
        raise ValueError('Missing BIN chunk')
    return doc, data[start + 8:start + 8 + bin_length]


def optimize_glb_bytes(data: bytes) -> bytes:
    doc, binary = read_glb(data)
    if not doc.get('asset', {}).get('generator', '').startswith('V8-'):
        raise ValueError('Only this project\'s generated GLBs are supported')
    views = doc.get('bufferViews', [])
    replacements = {}
    for image in doc.get('images', []):
        if image.get('mimeType') != 'image/png' or 'bufferView' not in image:
            continue
        index = image['bufferView']
        view = views[index]
        start = view.get('byteOffset', 0)
        packed, mime = compress_png(binary[start:start + view['byteLength']])
        replacements[index] = packed
        image['mimeType'] = mime
    webp = {i for i, image in enumerate(doc.get('images', [])) if image.get('mimeType') == 'image/webp'}
    for texture in doc.get('textures', []):
        if texture.get('source') in webp:
            source = texture.pop('source')
            texture.setdefault('extensions', {})['EXT_texture_webp'] = {'source': source}
    if webp:
        for key in ('extensionsUsed', 'extensionsRequired'):
            doc[key] = sorted(set(doc.get(key, [])) | {'EXT_texture_webp'})
    rebuilt = bytearray()
    offsets = {}
    for index, view in enumerate(views):
        start = view.get('byteOffset', 0)
        payload = replacements.get(index, binary[start:start + view['byteLength']])
        digest = hashlib.sha256(payload).digest()
        if digest not in offsets:
            rebuilt.extend(b'\0' * (-len(rebuilt) % 4))
            offsets[digest] = len(rebuilt)
            rebuilt.extend(payload)
        view['byteOffset'] = offsets[digest]
        view['byteLength'] = len(payload)
    rebuilt.extend(b'\0' * (-len(rebuilt) % 4))
    doc['buffers'][0]['byteLength'] = len(rebuilt)
    encoded = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    encoded += b' ' * (-len(encoded) % 4)
    total = 28 + len(encoded) + len(rebuilt)
    output = (struct.pack('<3I', 0x46546C67, 2, total) + struct.pack('<2I', len(encoded), 0x4E4F534A)
              + encoded + struct.pack('<2I', len(rebuilt), 0x004E4942) + rebuilt)
    return output if len(output) < len(data) else data


def refresh_sizes(root: Path) -> None:
    def visit(value):
        if isinstance(value, dict):
            file = value.get('file')
            if file and 'file_size' in value and (root / file).is_file():
                value['file_size'] = (root / file).stat().st_size
            if all(key in value for key in ('terrain', 'roads', 'props', 'total_size')):
                value['total_size'] = sum((root / value[key]).stat().st_size for key in ('terrain', 'roads', 'props'))
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    for path in root.rglob('*.json'):
        source = path.read_text(encoding='utf-8')
        original = json.loads(source)
        before = json.dumps(original)
        visit(original)
        if before != json.dumps(original):
            options = {'indent': 2} if source.count('\n') > 1 else {'separators': (',', ':')}
            path.write_text(json.dumps(original, ensure_ascii=False, **options) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=PROJECT_ROOT / 'web/public')
    args = parser.parse_args()
    before = after = changed = 0
    for path in sorted(args.root.rglob('*.glb')):
        if 'hd' not in path.parts and not path.stem.endswith('_hd'):
            continue
        original = path.read_bytes()
        packed = optimize_glb_bytes(original)
        before += len(original)
        after += len(packed)
        if packed != original:
            temporary = path.with_suffix('.glb.tmp')
            temporary.write_bytes(packed)
            temporary.replace(path)
            changed += 1
    refresh_sizes(args.root)
    print(f'{changed} HD GLBs optimized: {before / 1048576:.2f} -> {after / 1048576:.2f} MiB')
